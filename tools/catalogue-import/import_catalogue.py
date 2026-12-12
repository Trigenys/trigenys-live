#!/usr/bin/env python3
"""Importe des chaînes candidates depuis des listes M3U publiques.

Le script ne touche jamais au catalogue publié : il écrit, par sélection, un
fichier de candidats (`catalogue/candidates/<sélection>.json`) au format du
catalogue, toutes les chaînes à `active: false`. La promotion vers le catalogue
publié se fait à la main, par PR, une fois les droits établis (REQ-10).

Usage :
    python import_catalogue.py                  # plan, toutes les sélections
    python import_catalogue.py cameroun dramas  # plan, sélections choisies
    python import_catalogue.py --apply cameroun # écrit les fichiers modifiés
    python import_catalogue.py --list           # liste les sélections

Sans dépendance hors bibliothèque standard.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_CONFIG = Path(__file__).with_name("config.json")
USER_AGENT = "trigenys-live-catalogue-import"
FETCH_TIMEOUT_S = 60
FETCH_RETRIES = 2  # tentatives supplémentaires sur erreur réseau, 429 ou 5xx
BACKOFF_S = 2.0  # attente doublée à chaque nouvelle tentative
MAX_WORKERS = 4  # sources lues en parallèle, au plus
SYNC_STATE = "state.json"
PALETTE = [
    "#C2410C", "#B91C1C", "#BE185D", "#7E22CE", "#4338CA", "#1D4ED8",
    "#0E7490", "#047857", "#4D7C0F", "#A16207", "#9A3412", "#334155",
]

# --- Lecture M3U -----------------------------------------------------------

_ATTR = re.compile(r'([a-zA-Z0-9-]+)="([^"]*)"')
_QUALITY = re.compile(r"\s*\((\d{3,4}[pi])\)\s*")


@dataclass
class Entry:
    attrs: dict[str, str]
    title: str
    url: str
    options: dict[str, str] = field(default_factory=dict)


def parse_m3u(text: str) -> list[Entry]:
    """Lit une liste M3U étendue : #EXTINF, #EXTVLCOPT, puis l'URL."""
    entries: list[Entry] = []
    attrs: dict[str, str] | None = None
    title = ""
    options: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#EXTM3U"):
            continue
        if line.startswith("#EXTINF"):
            head, _, title = line.partition(",")
            attrs = dict(_ATTR.findall(head))
            options = {}
        elif line.startswith("#EXTVLCOPT:"):
            key, _, value = line[len("#EXTVLCOPT:"):].partition("=")
            options[key.strip()] = value.strip()
        elif line.startswith("#"):
            continue
        elif attrs is not None:
            entries.append(Entry(attrs, title.strip(), line, options))
            attrs, options = None, {}
    return entries


# --- Normalisation ---------------------------------------------------------

def slugify(text: str) -> str:
    text = re.sub(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", "-", text)
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def channel_id(entry: Entry) -> str:
    """Identifiant stable : tvg-id sans le flux (@HD…), sinon nom + pays."""
    tvg_id = entry.attrs.get("tvg-id", "").split("@")[0]
    if tvg_id:
        name, _, country = tvg_id.rpartition(".")
        return slugify(f"{name}-{country}") if name else slugify(tvg_id)
    return slugify(f"{display_name(entry)}-{entry.attrs.get('tvg-country', '')}")


def display_name(entry: Entry) -> str:
    return entry.attrs.get("tvg-name") or _QUALITY.sub(" ", entry.title).strip()


def quality(entry: Entry) -> str | None:
    match = _QUALITY.search(entry.title)
    return match.group(1) if match else None


def monogram(name: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", name)
    if not words:
        return "TV"
    if len(words) == 1 or (words[0].isupper() and len(words[0]) >= 2):
        return words[0][:3].upper()
    return "".join(w[0] for w in words[:3]).upper()


def color_for(cid: str) -> str:
    return PALETTE[int(hashlib.sha1(cid.encode()).hexdigest(), 16) % len(PALETTE)]


def country_of(entry: Entry, mappings: dict) -> str | None:
    for code in entry.attrs.get("tvg-country", "").split(";"):
        code = mappings.get("countries", {}).get(code.strip().upper(), code.strip().upper())
        if re.fullmatch(r"[A-Z]{2}", code):
            return code
    return None


def languages_of(entry: Entry, mappings: dict) -> list[str]:
    table = mappings.get("languages", {})
    out: list[str] = []
    for code in entry.attrs.get("tvg-language", "").split(";"):
        code = code.strip().lower()
        if code:
            mapped = table.get(code, code)
            if mapped not in out:
                out.append(mapped)
    return out


# --- Sélection et construction --------------------------------------------

def matches(entry: Entry, selection: dict, mappings: dict) -> bool:
    country = country_of(entry, mappings)
    if selection.get("countries") and country not in selection["countries"]:
        return False
    langs = selection.get("languages")
    if langs and not set(langs) & set(languages_of(entry, mappings)):
        return False
    group = entry.attrs.get("group-title", "")
    name = display_name(entry)
    by_group = bool(selection.get("groups")) and group in selection["groups"]
    by_name = bool(selection.get("nameMatches")) and re.search(
        selection["nameMatches"], name, re.IGNORECASE) is not None
    if selection.get("groups") or selection.get("nameMatches"):
        return by_group or by_name
    return True


def stream_problem(entry: Entry) -> str | None:
    if not entry.url.startswith("https://"):
        return "flux en http (refusé par le schéma)"
    if ".m3u8" not in entry.url.split("?")[0]:
        return "flux non HLS"
    if entry.options:
        return "flux qui exige des en-têtes (referrer, user-agent)"
    return None


def genres_for(entry: Entry, selection: dict, mappings: dict) -> list[str]:
    if selection.get("genres"):
        return list(selection["genres"])
    genre = mappings.get("genres", {}).get(entry.attrs.get("group-title", ""))
    if genre:
        return [genre]
    return list(selection.get("defaultGenres", []))


@dataclass
class Result:
    channels: list[dict]
    skipped: Counter
    unclassified: list[str]


def build(entries: list[tuple[dict, Entry]], selection: dict, mappings: dict,
          published_ids: set[str]) -> Result:
    """Regroupe les flux par chaîne et produit des entrées valides au schéma."""
    channels: dict[str, dict] = {}
    skipped: Counter = Counter()
    unclassified: set[str] = set()
    for source, entry in entries:
        if not matches(entry, selection, mappings):
            continue
        cid = channel_id(entry)
        name = display_name(entry)
        problem = stream_problem(entry)
        if cid in published_ids:
            problem = "déjà dans le catalogue publié"
        country = country_of(entry, mappings)
        languages = languages_of(entry, mappings)
        genres = genres_for(entry, selection, mappings)
        if problem is None and not country:
            problem = "pays absent"
        if problem is None and not languages:
            problem = "langue absente"
        if problem is None and not genres:
            problem = "catégorie sans genre Trigenys"
            unclassified.add(f"{name} ({entry.attrs.get('group-title') or '?'})")
        if problem:
            skipped[problem] += 1
            continue
        label = " · ".join(p for p in (source["label"], entry.attrs.get("tvg-id"), quality(entry)) if p)
        stream = {"url": entry.url, "type": "hls", "source": label}
        channel = channels.get(cid)
        if channel is None:
            channels[cid] = {
                "id": cid,
                "name": name,
                "mono": monogram(name),
                "color": color_for(cid),
                "country": country,
                "languages": languages,
                "genres": genres,
                "logo": entry.attrs.get("tvg-logo") or None,
                "streams": [stream],
                "active": False,
            }
        elif all(s["url"] != entry.url for s in channel["streams"]):
            channel["streams"].append(stream)
    ordered = [channels[k] for k in sorted(channels)]
    return Result(ordered, skipped, sorted(unclassified))


def render(selection_id: str, selection: dict, result: Result, schema_ref: str,
           sources: list[dict]) -> str:
    catalogue = {
        "$schema": schema_ref,
        "schemaVersion": 1,
        "demo": False,
        "notice": (
            f"Candidats générés par tools/catalogue-import (sélection « {selection_id} » : "
            f"{selection.get('description', '')}). Source : "
            + ", ".join(s["label"] for s in sources)
            + ". Flux joignables, droits de diffusion NON établis : ne rien publier sans accord (REQ-10)."
        ),
        "channels": result.channels,
    }
    return json.dumps(catalogue, ensure_ascii=False, indent=2) + "\n"


# --- Plan / apply ----------------------------------------------------------

def diff_ids(old_text: str | None, new_text: str) -> tuple[list[str], list[str], list[str]]:
    old = {c["id"]: c for c in json.loads(old_text)["channels"]} if old_text else {}
    new = {c["id"]: c for c in json.loads(new_text)["channels"]}
    added = sorted(new.keys() - old.keys())
    removed = sorted(old.keys() - new.keys())
    changed = sorted(k for k in new.keys() & old.keys() if new[k] != old[k])
    return added, removed, changed


class FetchError(Exception):
    pass


def fetch(url: str, etag: str | None = None, last_modified: str | None = None) -> tuple[int, bytes, dict]:
    """Requête conditionnelle : (304, b"", {}) si la source n'a pas changé, sinon (200, corps, validateurs)."""
    headers = {"User-Agent": USER_AGENT}
    if etag:
        headers["If-None-Match"] = etag
    if last_modified:
        headers["If-Modified-Since"] = last_modified
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=FETCH_TIMEOUT_S) as r:
            return r.status, r.read(), {"etag": r.headers.get("ETag"), "lastModified": r.headers.get("Last-Modified")}
    except urllib.error.HTTPError as exc:
        if exc.code == 304:
            return 304, b"", {}
        if exc.code == 429 or exc.code >= 500:
            raise FetchError(f"HTTP {exc.code}") from exc
        raise
    except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
        raise FetchError(str(getattr(exc, "reason", exc))) from exc


def sync_source(source: dict, state_dir: Path, previous: dict) -> tuple[dict, str | None]:
    """Lit une source au plus juste : requête conditionnelle, empreinte, nouvelles tentatives espacées,
    repli sur le dernier instantané valide. Ne fait aucune écriture : (rapport, texte ou None)."""
    snapshot = state_dir / f"{source['id']}.m3u"
    cached = snapshot.read_bytes().decode("utf-8", errors="replace") if snapshot.exists() else None
    prev = previous if cached is not None else {}  # sans instantané, une réponse 304 serait inutilisable
    report = {"id": source["id"], "attempts": 0, "changed": False, "error": None}
    started = time.monotonic()
    for attempt in range(FETCH_RETRIES + 1):
        report["attempts"] = attempt + 1
        try:
            status, body, validators = fetch(source["url"], prev.get("etag"), prev.get("lastModified"))
            break
        except FetchError as exc:
            report["error"] = str(exc)
            if attempt < FETCH_RETRIES:
                time.sleep(BACKOFF_S * 2 ** attempt)
        except urllib.error.HTTPError as exc:  # 4xx : réessayer ne changera rien
            report["error"] = f"HTTP {exc.code}"
            status = None
            break
    else:
        status = None
    report["elapsedMs"] = round((time.monotonic() - started) * 1000)
    report["http"] = status
    if status == 304:
        report.update(status="inchangée (304)", error=None, sha256=prev.get("sha256"), etag=prev.get("etag"),
                      lastModified=prev.get("lastModified"))
        return report, cached
    if status is not None:
        text = body.decode("utf-8", errors="replace")
        if parse_m3u(text):
            sha = hashlib.sha256(body).hexdigest()
            report.update(error=None, sha256=sha, bytes=len(body), changed=sha != prev.get("sha256"), **validators,
                          status="modifiée" if sha != prev.get("sha256") else "inchangée (empreinte)")
            return report, text
        report["error"] = "liste vide ou illisible"
    if cached is not None:
        report.update(status="indisponible : dernier instantané conservé", sha256=prev.get("sha256"),
                      etag=prev.get("etag"), lastModified=prev.get("lastModified"))
        return report, cached
    report["status"] = "indisponible, aucun instantané"
    return report, None


def _write_if_changed(path: Path, text: str) -> None:
    data = text.encode("utf-8")  # en octets : read_text normaliserait les fins de ligne CRLF des sources
    if path.exists() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)  # jamais d'instantané à moitié écrit


def load_entries(sources: list[dict], local_input: Path | None, state_dir: Path | None = None,
                 apply: bool = False) -> tuple[list[tuple[dict, Entry]] | None, list[dict]]:
    """(flux, rapport par source). Flux à None si une source manque sans instantané de repli."""
    for source in sources:
        if source.get("format", "m3u") != "m3u":
            raise SystemExit(f"Format de source non pris en charge : {source['format']}")
    if local_input:
        text = local_input.read_text(encoding="utf-8")
        report = [{"id": s["id"], "status": "fichier local", "changed": True} for s in sources]
        return [(s, e) for s in sources for e in parse_m3u(text)], report
    state_path = state_dir / SYNC_STATE
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
    with ThreadPoolExecutor(max_workers=max(1, min(MAX_WORKERS, len(sources)))) as pool:
        results = list(pool.map(lambda s: sync_source(s, state_dir, state.get(s["id"], {})), sources))
    reports = [r for r, _ in results]
    if apply:  # l'instantané d'abord, l'état ensuite : un état ne pointe jamais vers un texte absent
        for source, (r, text) in zip(sources, results):
            if r["changed"] or r["status"] == "inchangée (empreinte)":
                _write_if_changed(state_dir / f"{source['id']}.m3u", text)
        new_state = {r["id"]: {k: r.get(k) for k in ("etag", "lastModified", "sha256")} for r in reports
                     if r.get("sha256")}
        _write_if_changed(state_path, json.dumps(new_state, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    if any(text is None for _, text in results):
        return None, reports
    return [(s, e) for s, (_, text) in zip(sources, results) for e in parse_m3u(text)], reports


def published_ids(path: Path) -> set[str]:
    if not path.exists():
        return set()
    return {c["id"] for c in json.loads(path.read_text(encoding="utf-8"))["channels"]}


def run(config_path: Path, names: list[str], apply: bool, local_input: Path | None,
        out=sys.stdout, report_path: Path | None = None) -> int:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    base = config_path.parent
    selections = config["selections"]
    unknown = [n for n in names if n not in selections]
    if unknown:
        print(f"Sélection inconnue : {', '.join(unknown)}. Voir --list.", file=out)
        return 2
    output_dir = (base / config["outputDir"]).resolve()
    schema = (base / config["schema"]).resolve()
    published = published_ids((base / config["publishedCatalogue"]).resolve())
    entries, sources = load_entries(config["sources"], local_input, output_dir / ".sync", apply)
    report = {"sources": sources, "selections": []}
    for r in sources:
        detail = [f"HTTP {r['http']}" if r.get("http") else None,
                  f"{r['bytes']} octets" if r.get("bytes") else None,
                  f"sha {r['sha256'][:12]}" if r.get("sha256") else None,
                  f"{r['attempts']} tentative(s)" if r.get("attempts") else None,
                  f"{r['elapsedMs']} ms" if "elapsedMs" in r else None,
                  r.get("error")]
        detail = " · ".join(d for d in detail if d)
        print(f"source {r['id']} : {r['status']}{f' ({detail})' if detail else ''}", file=out)
    if entries is None:
        print("Source indisponible sans instantané : candidats conservés tels quels, rien n'est réécrit.", file=out)
        _write_report(report_path, report, apply, out)
        return 1
    if not any(r["changed"] for r in sources):
        print("Aucune source modifiée : rien à télécharger de plus ; les candidats ne changent que si la "
              "configuration a changé.", file=out)
    print(f"{len(entries)} flux lus. Mode : {'apply' if apply else 'plan (aucune écriture)'}.", file=out)
    for name in names or list(selections):
        selection = selections[name]
        result = build(entries, selection, config["mappings"], published)
        target = output_dir / f"{name}.json"
        schema_ref = Path(_relpath(schema, target.parent)).as_posix()
        text = render(name, selection, result, schema_ref, config["sources"])
        old = target.read_text(encoding="utf-8") if target.exists() else None
        added, removed, changed = diff_ids(old, text)
        streams = sum(len(c["streams"]) for c in result.channels)
        print(f"\n[{name}] {len(result.channels)} chaînes, {streams} flux : "
              f"+{len(added)} -{len(removed)} ~{len(changed)}", file=out)
        for reason, count in result.skipped.most_common():
            print(f"  écartés : {count} × {reason}", file=out)
        if result.unclassified:
            shown = ", ".join(result.unclassified[:10])
            more = f" (+{len(result.unclassified) - 10})" if len(result.unclassified) > 10 else ""
            print(f"  à classer à la main : {shown}{more}", file=out)
        report["selections"].append({"id": name, "channels": len(result.channels), "streams": streams,
                                     "added": len(added), "removed": len(removed), "changed": len(changed),
                                     "written": old != text and apply})
        if old == text:
            print(f"  {target.name} : inchangé", file=out)
        elif apply:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8", newline="\n")
            print(f"  {target.name} : écrit", file=out)
        else:
            print(f"  {target.name} : serait {'créé' if old is None else 'mis à jour'}", file=out)
    _write_report(report_path, report, apply, out)
    return 0


def _write_report(path: Path | None, report: dict, apply: bool, out) -> None:
    """Rapport de synchronisation JSON (sources, sélections) ; écrit avec --apply seulement, comme le reste."""
    if not path:
        return
    if apply:
        _write_if_changed(path, json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(f"rapport {path.name} : écrit", file=out)
    else:
        print(f"rapport {path.name} : serait écrit (plan, aucune écriture)", file=out)


def _relpath(path: Path, start: Path) -> str:
    return os.path.relpath(path, start)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("selections", nargs="*", help="sélections à traiter (toutes par défaut)")
    parser.add_argument("--apply", action="store_true", help="écrire les fichiers (sinon : plan)")
    parser.add_argument("--list", action="store_true", help="lister les sélections")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--input", type=Path, help="liste M3U locale à la place des sources")
    parser.add_argument("--report", type=Path, help="rapport de synchronisation JSON (avec --apply)")
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if args.list:
        config = json.loads(args.config.read_text(encoding="utf-8"))
        for key, sel in config["selections"].items():
            print(f"{key:20} {sel.get('description', '')}")
        return 0
    return run(args.config, args.selections, args.apply, args.input, report_path=args.report)


if __name__ == "__main__":
    sys.exit(main())
