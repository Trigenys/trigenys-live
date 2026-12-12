"""Catalogue public versionné et découpé (ADR-004).

Sortie servie par Cloudflare Pages sous /catalogue/ :
  v<N>/<genre>-<page>.json   fichiers immuables, une page = un document channels.schema.json ;
  current.json               pointeur (no-cache) : version, empreinte, genres et leurs pages.

Le contenu vient de `rights.build_public` : refiltré par le registre en vigueur à chaque publication.
Un retour arrière est une republication d'un ancien instantané, donc une nouvelle version.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path

from rights import write_atomic

POINTER = "current.json"
_VERSION = re.compile(r"v(\d+)")


def _dump(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, indent=2) + "\n"


def split(public: dict, page_size: int) -> dict[str, str]:
    """Nom de fichier → texte. Une chaîne figure dans la page de chacun de ses genres."""
    head = {k: v for k, v in public.items() if k != "channels"}
    by_genre = defaultdict(list)
    for ch in public["channels"]:
        for genre in ch["genres"]:
            by_genre[genre].append(ch)
    files = {}
    for genre in sorted(by_genre):
        chs = by_genre[genre]
        for i in range(0, len(chs), page_size):
            files[f"{genre}-{i // page_size + 1}.json"] = _dump({**head, "channels": chs[i:i + page_size]})
    return files


def manifest(public: dict, files: dict[str, str], version: int) -> dict:
    """Pointeur : version, empreinte du contenu (idempotence) et, par genre, effectif et pages dans l'ordre."""
    digest = hashlib.sha256("".join(f"{n}\0{t}\0" for n, t in sorted(files.items())).encode()).hexdigest()
    counts = Counter(g for ch in public["channels"] for g in ch["genres"])
    pages = defaultdict(list)
    for name in files:  # split() range déjà par genre puis par page
        pages[name.rsplit("-", 1)[0]].append(f"v{version}/{name}")
    return {
        "schemaVersion": 1,
        "version": version,
        "digest": digest,
        "notice": public.get("notice", ""),
        "genres": [{"id": g, "channels": counts[g], "files": f} for g, f in pages.items()],
    }


def _versions(root: Path) -> list[int]:
    if not root.is_dir():
        return []
    return sorted(int(m[1]) for p in root.iterdir() if p.is_dir() and (m := _VERSION.fullmatch(p.name)))


def release(public: dict, root: Path, page_size: int, keep: int, apply: bool, out) -> int:
    """Plan par défaut ; `apply` écrit v<N>/ complet, puis le pointeur, puis retire les versions de trop.

    Ordre voulu : une publication interrompue laisse le pointeur sur la version précédente, intacte.
    """
    files = split(public, page_size)
    pointer = root / POINTER
    current = json.loads(pointer.read_text(encoding="utf-8")) if pointer.exists() else None
    versions = _versions(root)
    n = max(versions + [current["version"] if current else 0]) + 1
    new = manifest(public, files, n)
    if current and current.get("digest") == new["digest"]:
        print(f"{POINTER} : inchangé (v{current['version']})", file=out)
        return 0
    # shortcut: garde les K versions les plus récentes par numéro, orphelines comprises ; suffit tant
    # qu'une publication interrompue reste rare (sinon : historique des pointeurs dans current.json)
    drop = [v for v in versions if v not in versions[-keep:]] if keep else versions
    verb = "écrit" if apply else "serait écrit (plan, aucune écriture)"
    print(f"v{n}/ : {len(files)} fichier(s), {len(public['channels'])} chaîne(s) : {verb}", file=out)
    print(f"{POINTER} → v{n} : {verb}", file=out)
    if drop:
        print(f"versions retirées : {', '.join(f'v{v}' for v in drop)}{'' if apply else ' (plan)'}", file=out)
    if not apply:
        return 0
    for stale in root.glob(".v*.tmp"):  # reste d'une publication interrompue
        shutil.rmtree(stale)
    tmp = root / f".v{n}.tmp"
    tmp.mkdir(parents=True)
    for name, text in files.items():
        (tmp / name).write_text(text, encoding="utf-8", newline="\n")
    tmp.rename(root / f"v{n}")
    write_atomic(pointer, _dump(new))
    for v in drop:
        shutil.rmtree(root / f"v{v}")
    return 0
