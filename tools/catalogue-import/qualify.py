"""Qualification technique des flux à l'import (ADR-006).

Même vocabulaire que le lecteur web : ok, dead, geo, auth, incompatible, transient. Une observation dit si
un flux répond ; elle ne dit rien des droits (ADR-005) et ne les remplace pas. Seuls les flux déjà
autorisés par le registre sont contactés.

- 429, 5xx, délai dépassé et erreur réseau donnent `transient` : jamais un retrait.
- `dead` : réponse claire (404, 410, autre 4xx). `incompatible` : page HTML ou liste sans #EXTM3U.
- `geo` et `auth` décrivent le réseau du poste qui interroge, pas celui des spectateurs : jamais un retrait.
- Seuls `dead` et `incompatible`, observés et encore valides, écartent un flux de la publication.
- Pool global de 32 avec 4 par origine (valeurs mesurées par tools/iptv-bench), sans barrière de lot.
- Les observations sont rangées à part du catalogue, par empreinte d'URL (jamais l'URL), avec une validité.
"""

from __future__ import annotations

import datetime as dt
import json
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

GLOBAL_LIMIT = 32
PER_ORIGIN_LIMIT = 4
TIMEOUT_S = 10
READ_MAX = 64 * 1024  # une liste de lecture tient largement ; le reste serait du média
USER_AGENT = "trigenys-live-catalogue-import"
STATES = ("ok", "dead", "geo", "auth", "incompatible", "transient")
EXCLUDING = ("dead", "incompatible")
TTL = {"ok": dt.timedelta(hours=24), "dead": dt.timedelta(hours=24), "geo": dt.timedelta(hours=24),
       "auth": dt.timedelta(hours=24), "incompatible": dt.timedelta(days=7), "transient": dt.timedelta(hours=1)}


def classify(status: int, content_type: str, body: bytes, url: str) -> str:
    """État d'après une réponse HTTP reçue (les erreurs réseau et délais relèvent de `probe`)."""
    if status == 401:
        return "auth"
    if status in (403, 451):
        return "geo"
    if status == 429 or status >= 500:
        return "transient"
    if not 200 <= status < 300:
        return "dead"
    ct = content_type.lower()
    if "text/html" in ct:
        return "incompatible"
    if "mpegurl" in ct or ".m3u8" in url.split("?")[0]:
        return "ok" if b"#EXTM3U" in body else "incompatible"
    return "ok"


def probe(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return classify(r.status, r.headers.get("Content-Type", ""), r.read(READ_MAX), url)
    except urllib.error.HTTPError as exc:
        return classify(exc.code, "", b"", url)
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
        return "transient"  # sans réponse claire, rien ne prouve que le flux est mort


def _origin(url: str) -> str:
    return urlsplit(url).netloc.lower()


def run_pool(urls: list[str], check=probe, global_limit: int = GLOBAL_LIMIT,
             per_origin: int = PER_ORIGIN_LIMIT) -> dict[str, str]:
    """Une vérification par URL, au plus `global_limit` en vol et `per_origin` par hôte.
    shortcut: un fil en attente de son hôte occupe une place globale ; à revoir au-delà de ~50 hôtes très
    déséquilibrés (le banc iptv-bench mesure 70 s pour 5 000 flux dans ce cas de figure)."""
    gates: dict[str, threading.BoundedSemaphore] = {}
    lock = threading.Lock()

    def one(url: str) -> tuple[str, str]:
        with lock:
            gate = gates.setdefault(_origin(url), threading.BoundedSemaphore(per_origin))
        with gate:
            try:
                return url, check(url)
            except Exception:  # une vérification qui plante n'est pas une preuve de mort
                return url, "transient"

    with ThreadPoolExecutor(max_workers=max(1, global_limit)) as pool:
        return dict(pool.map(one, urls))


def key(url: str) -> str:
    from rights import stream_id  # import tardif : rights charge ce module à la demande
    return stream_id(url)


def load_store(path: Path) -> dict[str, dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        obs = data["observations"]
        return obs if isinstance(obs, dict) else {}
    except (OSError, ValueError, KeyError, TypeError):
        return {}  # absent ou illisible : tout est à revérifier, rien n'est écarté


def fresh_state(obs: dict | None, now: dt.datetime) -> str | None:
    """État encore valide, sinon None."""
    try:
        state, at = obs["state"], dt.datetime.fromisoformat(obs["at"])
        return state if state in TTL and now - at < TTL[state] else None
    except (TypeError, KeyError, ValueError):
        return None


def streams_of(public: dict) -> list[str]:
    return [s["url"] for ch in public.get("channels", []) for s in ch.get("streams", [])]


def qualify(public: dict, store_path: Path, apply: bool, out, now: dt.datetime | None = None,
            check=None, global_limit: int = GLOBAL_LIMIT, per_origin: int = PER_ORIGIN_LIMIT) -> dict:
    """Vérifie ce qui a expiré ; sans `apply`, annonce seulement le travail (aucun appel réseau)."""
    now = now or dt.datetime.now(dt.timezone.utc)
    urls = list(dict.fromkeys(streams_of(public)))
    store = load_store(store_path)
    todo = [u for u in urls if fresh_state(store.get(key(u)), now) is None]
    report = {"streams": len(urls), "fresh": len(urls) - len(todo), "checked": 0, "states": {}}
    print(f"{len(urls)} flux autorisés : {report['fresh']} observations valides, {len(todo)} à vérifier.", file=out)
    if not apply:
        print("plan : aucun appel réseau, aucune écriture.", file=out)
        return report
    started = time.monotonic()
    seen = run_pool(todo, check or probe, global_limit, per_origin) if todo else {}
    stamp = now.isoformat()
    for u, state in seen.items():
        store[key(u)] = {"state": state, "at": stamp}
    kept = {key(u) for u in urls}  # ce qui n'est plus au catalogue sort de la mémoire
    store = {k: v for k, v in store.items() if k in kept}
    from rights import write_atomic
    write_atomic(store_path, json.dumps({"schemaVersion": 1, "observations": store}, indent=1, sort_keys=True) + "\n")
    report.update(checked=len(seen), elapsedMs=round((time.monotonic() - started) * 1000),
                  states=dict(Counter(seen.values())))
    detail = ", ".join(f"{n} {s}" for s, n in sorted(report["states"].items())) or "rien à vérifier"
    print(f"vérifiés : {detail} ({report['elapsedMs']} ms). {store_path.name} : écrit.", file=out)
    return report


def drop_unplayable(public: dict, store_path: Path, now: dt.datetime | None = None) -> tuple[dict, list[str]]:
    """Public sans les flux observés morts ou incompatibles (observation valide) ; identifiants écartés."""
    now = now or dt.datetime.now(dt.timezone.utc)
    store = load_store(store_path)
    dropped, channels = [], []
    for ch in public.get("channels", []):
        kept = []
        for s in ch.get("streams", []):
            if fresh_state(store.get(key(s["url"])), now) in EXCLUDING:
                dropped.append(key(s["url"]))
            else:
                kept.append(s)
        if kept:
            channels.append({**ch, "streams": kept})
    return {**public, "channels": channels}, dropped
