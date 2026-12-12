"""Catalogue public versionné et découpé (ADR-004).

Sortie servie par Cloudflare Pages sous /catalogue/ :
  v<empreinte>/<genre>-<page>.json   une page = un document channels.schema.json ;
  current.json                       pointeur (no-cache) : version, empreinte, versions précédentes, pages.

Le nom d'une version est un préfixe de l'empreinte de son contenu, contexte de publication compris
(la notice porte la cible) : une même URL ne sert jamais deux contenus différents, même depuis un
checkout propre, sans compteur à persister. Le contenu vient de `rights.build_public`, refiltré par
le registre en vigueur ; une version précédente n'est gardée que si tous ses flux le sont encore.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from collections import Counter, defaultdict
from contextlib import contextmanager
from pathlib import Path

from rights import write_atomic

POINTER = "current.json"
LOCK = ".release.lock"
_VERSION = re.compile(r"v(\d+|[0-9a-f]{16})")  # v<N> : ancien format, nettoyé comme orphelin
LOCKED = 3


class Locked(Exception):
    pass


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


def digest(notice: str, files: dict[str, str]) -> str:
    """Empreinte du contenu publié et de son contexte : un catalogue vide a aussi une identité."""
    return hashlib.sha256((notice + "\0" + "".join(f"{n}\0{t}\0" for n, t in sorted(files.items()))).encode()).hexdigest()


def manifest(public: dict, files: dict[str, str], previous: list[str]) -> dict:
    """Pointeur : version, empreinte, versions précédentes gardées et, par genre, effectif et pages."""
    full = digest(public.get("notice", ""), files)
    version = f"v{full[:16]}"
    counts = Counter(g for ch in public["channels"] for g in ch["genres"])
    pages = defaultdict(list)
    for name in files:  # split() range déjà par genre puis par page
        pages[name.rsplit("-", 1)[0]].append(f"{version}/{name}")
    return {
        "schemaVersion": 1,
        "version": version,
        "digest": full,
        "previous": previous,
        "notice": public.get("notice", ""),
        "genres": [{"id": g, "channels": counts[g], "files": f} for g, f in pages.items()],
    }


def _pairs(texts) -> set[tuple[str, str]]:
    """(chaîne, flux) publiés : l'autorisation porte sur le couple, pas sur l'URL seule."""
    return {(c["id"], s["url"]) for t in texts for c in json.loads(t)["channels"] for s in c["streams"]}


def _read(folder: Path) -> dict[str, str] | None:
    if not folder.is_dir():
        return None
    return {p.name: p.read_text(encoding="utf-8") for p in folder.iterdir() if p.is_file()}


def _intact(name: str, files: dict[str, str]) -> bool:
    """Le contenu d'une version correspond à son nom (fichier manquant, ajouté ou altéré : non)."""
    if not files:  # version vide : rien à servir, rien à altérer
        return True
    try:
        notice = json.loads(next(iter(files.values())))["notice"]
    except (ValueError, KeyError):
        return False
    return f"v{digest(notice, files)[:16]}" == name


def _load_pointer(path: Path, out) -> dict | None:
    if not path.exists():
        return None
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        doc["version"] = doc["version"] if isinstance(doc["version"], str) else f"v{doc['version']}"
        return doc
    except (ValueError, KeyError, TypeError):
        print(f"{POINTER} illisible : republication complète", file=out)
        return None


@contextmanager
def _lock(root: Path):
    """Une seule publication à la fois sur un même dossier ; le workflow a aussi son groupe de concurrence."""
    root.mkdir(parents=True, exist_ok=True)
    path = root / LOCK
    try:
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        raise Locked(path) from None
    try:
        yield
    finally:
        path.unlink(missing_ok=True)


def release(public: dict, root: Path, page_size: int, keep: int, apply: bool, out) -> int:
    """Plan par défaut ; `apply` écrit la version (si absente ou altérée), puis le pointeur, puis retire
    les versions non gardées. Une publication interrompue laisse le pointeur sur une version complète."""
    if not apply:
        return _release(public, root, page_size, keep, False, out)
    try:
        with _lock(root):
            return _release(public, root, page_size, keep, True, out)
    except Locked as exc:
        print(f"Publication concurrente en cours ({exc}) : rien n'est écrit. Verrou laissé par une "
              f"publication tuée : vérifier qu'aucune ne tourne, puis supprimer le fichier.", file=out)
        return LOCKED


def _release(public: dict, root: Path, page_size: int, keep: int, apply: bool, out) -> int:
    files = split(public, page_size)
    allowed = _pairs(files.values())
    current = _load_pointer(root / POINTER, out)
    vid = manifest(public, files, [])["version"]
    history = ([current["version"]] + current.get("previous", [])) if current else []
    previous, dropped = [], {}
    for v in dict.fromkeys(history):  # plus récente d'abord, sans doublon
        if v == vid:
            continue
        content = _read(root / v)
        if len(previous) >= keep:
            reason = "au-delà de keep"
        elif content is None:
            reason = "absente"
        elif not _intact(v, content):
            reason = "altérée"
        elif _pairs(content.values()) - allowed:
            reason = "porte un flux qui n'est plus autorisé"
        else:
            previous.append(v)
            continue
        dropped[v] = reason
    new = manifest(public, files, previous)
    existing = _read(root / vid)
    repair = existing is not None and existing != files
    orphans = sorted(p.name for p in root.iterdir() if p.is_dir() and _VERSION.fullmatch(p.name)
                     and p.name not in {vid, *previous, *dropped}) if root.is_dir() else []
    leftovers = sorted(root.glob(".v*.tmp")) + sorted(root.glob(".v*.bad")) if root.is_dir() else []
    pointer_changes = current != new
    if existing == files and not pointer_changes and not orphans and not leftovers:
        print(f"{POINTER} : inchangé ({vid})", file=out)
        return 0
    verb = "écrit" if apply else "serait écrit (plan, aucune écriture)"
    if existing != files:
        state = "altérée, réécrite" if repair else verb
        print(f"{vid}/ : {len(files)} fichier(s), {len(public['channels'])} chaîne(s) : {state}", file=out)
    if pointer_changes:
        print(f"{POINTER} → {vid}, précédentes : {', '.join(previous) or 'aucune'} : {verb}", file=out)
    removed = [v for v in dropped if (root / v).is_dir()] + orphans
    for v in removed:
        print(f"{v}/ retirée : {dropped.get(v, 'orpheline, jamais publiée')}{'' if apply else ' (plan)'}", file=out)
    if not apply:
        return 0
    for stale in leftovers:  # reste d'une publication interrompue, jamais servi
        shutil.rmtree(stale)
    if existing != files:
        tmp = root / f".{vid}.tmp"
        tmp.mkdir(parents=True)
        for name, text in files.items():
            (tmp / name).write_text(text, encoding="utf-8", newline="\n")
        if existing is not None:  # renommer par-dessus un dossier échoue sous Windows
            (root / vid).rename(root / f".{vid}.bad")
        tmp.rename(root / vid)
        if existing is not None:
            shutil.rmtree(root / f".{vid}.bad")
    if pointer_changes:
        write_atomic(root / POINTER, _dump(new))
    for v in removed:
        shutil.rmtree(root / v)
    return 0
