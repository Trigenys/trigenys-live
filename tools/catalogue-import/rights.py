#!/usr/bin/env python3
"""Registre des droits de distribution (ADR-005) : validation, décision, publication.

Le registre (`catalogue/rights/registry.json`) est la seule autorité de
publication, indépendante de la santé technique des flux. Tout ce qui n'y est
pas autorisé explicitement est refusé (fail-closed).

Usage :
    python rights.py validate                       # registre conforme ? (local et CI)
    python rights.py stream-id <url>                # identifiant d'un flux pour `streams`
    python rights.py decide <chaîne> <url> --monetization free [--date AAAA-MM-JJ]
    python rights.py publish <catalogue.json> --monetization free           # plan
    python rights.py publish <catalogue.json> --monetization free --apply   # écrit

Une republication d'un ancien instantané (retour arrière, ADR-004 point 5) est
un `publish` de cet instantané : il repasse par le registre en vigueur.

Dépendance : jsonschema (requirements.txt). Sans elle, rien n'est publié.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
import tempfile
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

DEFAULT_CONFIG = Path(__file__).with_name("config.json")

# Motif rapporté quand aucune autorisation ne s'applique : le plus grave d'abord,
# puis l'identifiant d'entrée le plus petit (décision déterministe).
DENY_PRECEDENCE = (
    "REVOKED", "EXPIRED", "NOT_YET_VALID", "RESTRICTION_APPLIES", "MONETIZATION_NOT_ALLOWED",
    "MODE_NOT_COVERED", "PLATFORM_NOT_COVERED", "TERRITORY_NOT_COVERED",
    "RIGHTS_PENDING", "RIGHTS_UNKNOWN",
)
REASONS = {
    "ALLOWED": "autorisation en vigueur pour cette cible",
    "URL_CREDENTIALS": "URL porteuse d'identifiants ou de jeton : jamais publiée",
    "UNKNOWN_SOURCE": "hôte du flux absent des fournisseurs du registre",
    "NO_RIGHTS_ENTRY": "aucune entrée pour ce fournisseur et cette chaîne : droits inconnus",
    "STREAM_NOT_COVERED": "l'autorisation de cette chaîne ne couvre pas ce flux",
    "SHARED_HOST_UNPINNED": "hôte de CDN partagé : seule une entrée qui liste ce flux dans `streams` vaut",
    "DENIED_BY_HOLDER": "refus de l'ayant droit pour cette cible",
    "REVOKED": "autorisation révoquée",
    "EXPIRED": "autorisation expirée à la date d'évaluation",
    "NOT_YET_VALID": "autorisation pas encore en vigueur à la date d'évaluation",
    "RESTRICTION_APPLIES": "restriction contractuelle incompatible avec la cible",
    "MONETIZATION_NOT_ALLOWED": "modèle de monétisation non autorisé",
    "MODE_NOT_COVERED": "mode de diffusion non couvert",
    "PLATFORM_NOT_COVERED": "plateforme non couverte",
    "TERRITORY_NOT_COVERED": "territoire non couvert",
    "RIGHTS_PENDING": "demande d'autorisation en cours",
    "RIGHTS_UNKNOWN": "droits inconnus",
    "TERRITORY_NOT_ENFORCEABLE": ("autorisation limitée à des territoires : l'hébergement statique ne peut pas "
                                  "restreindre l'accès par pays"),
}
# Règles de priorité, appliquées dans cet ordre (documentées dans ADR-005).
RULES = {
    "URL_CREDENTIALS": "R1", "UNKNOWN_SOURCE": "R2", "NO_RIGHTS_ENTRY": "R3",
    "STREAM_NOT_COVERED": "R4", "SHARED_HOST_UNPINNED": "R4", "DENIED_BY_HOLDER": "R5", "ALLOWED": "R7",
}
# shortcut: heuristique par noms de paramètres, pas une preuve d'absence de secret. Elle ne voit pas un jeton
# placé dans le chemin (/token/abc/), le fragment ou un paramètre au nom anodin ; à étendre si un fournisseur
# signe autrement. La revue humaine de chaque ajout au registre reste la garde principale (ADR-005).
_SECRET_PARAM = re.compile(r"token|key|auth|sig|password|passwd|pwd|secret|session|policy|hdnt", re.I)
PUBLIC_FIELDS = ("id", "name", "mono", "color", "country", "languages", "genres", "logo")


class RegistryInvalid(Exception):
    def __init__(self, errors: list[str]):
        super().__init__(f"registre invalide ({len(errors)} erreur(s))")
        self.errors = errors


@dataclass(frozen=True)
class Target:
    territory: str
    platform: str
    mode: str
    monetization: str
    date: dt.date


@dataclass(frozen=True)
class Decision:
    allowed: bool
    code: str
    rule: str
    entry: str | None = None

    @property
    def reason(self) -> str:
        return REASONS[self.code]


def stream_id(url: str) -> str:
    """Identifiant stable d'un flux, sans exposer son URL : 16 premiers hex du SHA-256."""
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]


def url_secret(url: str) -> str | None:
    """Motif de refus si l'URL porte des identifiants (sans jamais en recopier la valeur)."""
    parts = urlsplit(url)
    if parts.username or parts.password:
        return "identifiants dans l'URL"
    for name, _ in parse_qsl(parts.query, keep_blank_values=True):
        if _SECRET_PARAM.search(name):
            return f"paramètre sensible « {name} »"
    return None


# --- Validation ------------------------------------------------------------

def _under(host: str, domain: str) -> bool:
    """`host` est `domain` ou l'un de ses sous-domaines."""
    return host == domain or host.endswith("." + domain)


def _host_conflicts(data: dict, shared_cdn: tuple[str, ...]) -> list[str]:
    """Hôtes dont l'attribution à un fournisseur serait ambiguë ou non probante."""
    errors = []
    owned = [(h, p["id"]) for p in data["providers"] for h in p["streamHosts"]]
    for i, (h1, p1) in enumerate(owned):
        if h1.startswith("*.") and any(_under(h1[2:], d) for d in shared_cdn):
            errors.append(f"{h1} ({p1}) : joker sur un CDN partagé, déclarer des hôtes exacts")
        for h2, p2 in owned[i + 1:]:
            if p1 == p2:
                continue
            a, b = h1.removeprefix("*."), h2.removeprefix("*.")
            # même hôte, hôte exact couvert par le joker d'un autre, ou deux jokers emboîtés
            if (h1 == h2 or (h2.startswith("*.") and a.endswith("." + b))
                    or (h1.startswith("*.") and b.endswith("." + a))
                    or (h1.startswith("*.") and h2.startswith("*.") and (_under(a, b) or _under(b, a)))):
                errors.append(f"hôte {h1} ({p1}) et {h2} ({p2}) se recouvrent : attribution ambiguë")
    return errors


def validate(data: dict, schema: dict, shared_cdn: tuple[str, ...] = ()) -> list[str]:
    """Schéma JSON puis règles que le schéma ne sait pas exprimer. Liste vide : conforme."""
    try:
        import jsonschema
    except ImportError:
        return ["jsonschema absent : pip install -r tools/catalogue-import/requirements.txt "
                "(validation obligatoire, rien n'est publié sans elle)"]
    validator = jsonschema.Draft202012Validator(
        schema, format_checker=jsonschema.Draft202012Validator.FORMAT_CHECKER)
    errors = [f"{'/'.join(map(str, e.absolute_path)) or '(racine)'} : {e.message}"
              for e in sorted(validator.iter_errors(data), key=lambda e: [str(p) for p in e.absolute_path])]
    if errors:
        return errors
    providers: dict[str, str] = {}
    for p in data["providers"]:
        if p["id"] in providers:
            errors.append(f"fournisseur en double : {p['id']}")
        providers[p["id"]] = p["name"]
    errors += _host_conflicts(data, shared_cdn)
    seen: set[str] = set()
    for e in data["entries"]:
        where = f"entrée {e['id']}"
        if e["id"] in seen:
            errors.append(f"{where} : identifiant en double")
        seen.add(e["id"])
        if e["provider"] not in providers:
            errors.append(f"{where} : fournisseur inconnu {e['provider']}")
        if e.get("validFrom") and e.get("validUntil") and e["validFrom"] > e["validUntil"]:
            errors.append(f"{where} : validFrom postérieur à validUntil")
    return errors


class Registry:
    """Registre validé et indexé. Ne se construit pas à partir de données invalides."""

    def __init__(self, data: dict, schema: dict, shared_cdn: tuple[str, ...] = ()):
        errors = validate(data, schema, shared_cdn)
        if errors:
            raise RegistryInvalid(errors)
        self.data = data
        self.schema = schema
        self.shared_cdn = tuple(shared_cdn)
        self._exact: dict[str, str] = {}
        self._suffix: list[tuple[str, str]] = []
        for p in data["providers"]:
            for host in p["streamHosts"]:
                if host.startswith("*."):
                    self._suffix.append((host[1:], p["id"]))
                else:
                    self._exact[host] = p["id"]
        self._suffix.sort(key=lambda s: -len(s[0]))  # le suffixe le plus long l'emporte
        self._entries: dict[tuple[str, str], list[dict]] = {}
        for e in sorted(data["entries"], key=lambda e: e["id"]):
            self._entries.setdefault((e["provider"], e["channelId"]), []).append(e)

    @classmethod
    def load(cls, path: Path, schema_path: Path, shared_cdn: tuple[str, ...] = ()) -> "Registry":
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            schema = json.loads(schema_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise RegistryInvalid([f"lecture impossible : {exc}"]) from exc
        return cls(data, schema, shared_cdn)

    def is_shared(self, url: str) -> bool:
        """L'hôte est sur un CDN partagé : il ne prouve pas à lui seul le fournisseur."""
        host = (urlsplit(url).hostname or "").lower().rstrip(".")
        return any(_under(host, d) for d in self.shared_cdn)

    def provider_of(self, url: str) -> str | None:
        host = (urlsplit(url).hostname or "").lower().rstrip(".")
        if host in self._exact:
            return self._exact[host]
        for suffix, provider in self._suffix:
            if host.endswith(suffix):
                return provider
        return None

    def entries_for(self, provider: str, channel: str) -> list[dict]:
        return self._entries.get((provider, channel), [])

    def worldwide(self, entry_id: str) -> bool:
        """L'entrée autorise tous les territoires, sans exclusion territoriale."""
        e = next(e for e in self.data["entries"] if e["id"] == entry_id)
        return "*" in e["territories"] and not any(r["kind"] == "territory" for r in e.get("restrictions", []))

    def confidential(self) -> list[tuple[str, str]]:
        """Valeurs qui ne doivent jamais sortir du registre : (étiquette, valeur)."""
        out = []
        for e in self.data["entries"]:
            if "proof" in e:
                out.append((f"proof.ref de {e['id']}", e["proof"]["ref"]))
            legal = e.get("rightsHolder", {}).get("legalId")
            if legal:
                out.append((f"rightsHolder.legalId de {e['id']}", legal))
            notes = [r.get("note") for r in e.get("restrictions", [])] + [h.get("note") for h in e["history"]]
            out.extend((f"note de {e['id']}", n) for n in notes if n and len(n) >= 8)
        return out


# --- Moteur de décision -----------------------------------------------------

def _in_scope(entry: dict, t: Target) -> bool:
    """La cible est dans le périmètre de l'entrée (territoire, plateforme, mode, monétisation).

    Un champ absent couvre tout : un refus sans monétisation vaut pour tous les modèles.
    Les dates d'une entrée DENIED ou REVOKED ne bornent pas son effet (fail-closed).
    """
    territories = entry.get("territories")
    return ((territories is None or "*" in territories or t.territory in territories)
            and t.platform in entry.get("platforms", [t.platform])
            and t.mode in entry.get("modes", [t.mode])
            and t.monetization in entry.get("monetization", [t.monetization]))


def _grant_failure(e: dict, t: Target, revocations: list[dict]) -> tuple[str, str] | None:
    """Pourquoi l'entrée n'autorise pas la cible ; None si elle l'autorise."""
    status = e["status"]
    if status == "REVOKED":
        return "REVOKED", e["id"]
    if status == "EXPIRED":
        return "EXPIRED", e["id"]
    if status == "PENDING":
        return "RIGHTS_PENDING", e["id"]
    if status in ("UNKNOWN", "DENIED"):  # DENIED hors de sa cible : n'autorise rien non plus
        return "RIGHTS_UNKNOWN", e["id"]
    for r in revocations:  # R6 : une révocation éteint les autorisations accordées avant elle
        if e["validFrom"] <= r["revokedAt"]:
            return "REVOKED", r["id"]
    day = t.date.isoformat()
    if day < e["validFrom"]:
        return "NOT_YET_VALID", e["id"]
    if e["validUntil"] is not None and day > e["validUntil"]:
        return "EXPIRED", e["id"]
    if "*" not in e["territories"] and t.territory not in e["territories"]:
        return "TERRITORY_NOT_COVERED", e["id"]
    if t.platform not in e["platforms"]:
        return "PLATFORM_NOT_COVERED", e["id"]
    if t.mode not in e["modes"]:
        return "MODE_NOT_COVERED", e["id"]
    if t.monetization not in e["monetization"]:
        return "MONETIZATION_NOT_ALLOWED", e["id"]
    for r in e.get("restrictions", []):
        if getattr(t, r["kind"]) in r["exclude"]:
            return "RESTRICTION_APPLIES", e["id"]
    return None


def decide(registry: Registry, channel: str, url: str, t: Target) -> Decision:
    """Décision déterministe pour un flux d'une chaîne et une cible. Règles R1 à R8, dans l'ordre."""
    if url_secret(url):
        return Decision(False, "URL_CREDENTIALS", "R1")
    provider = registry.provider_of(url)
    if provider is None:
        return Decision(False, "UNKNOWN_SOURCE", "R2")
    entries = registry.entries_for(provider, channel)
    if not entries:
        return Decision(False, "NO_RIGHTS_ENTRY", "R3")
    sid = stream_id(url)
    if registry.is_shared(url):  # un hôte partagé n'identifie pas le fournisseur : flux épinglé exigé
        scoped = [e for e in entries if sid in e.get("streams", ())]
        if not scoped:
            return Decision(False, "SHARED_HOST_UNPINNED", "R4")
    else:
        scoped = [e for e in entries if "streams" not in e or sid in e["streams"]]
    if not scoped:
        return Decision(False, "STREAM_NOT_COVERED", "R4")
    for e in scoped:  # R5 : un refus de l'ayant droit prévaut sur toute autorisation
        if e["status"] == "DENIED" and _in_scope(e, t):
            return Decision(False, "DENIED_BY_HOLDER", "R5", e["id"])
    revocations = [e for e in scoped if e["status"] == "REVOKED" and _in_scope(e, t)]
    failures = []
    for e in scoped:
        failure = _grant_failure(e, t, revocations)
        if failure is None:  # R7 : la première autorisation effective (ordre des identifiants)
            return Decision(True, "ALLOWED", "R7", e["id"])
        failures.append(failure)
    code, entry = min(failures, key=lambda f: (DENY_PRECEDENCE.index(f[0]), f[1]))
    return Decision(False, code, "R6" if code == "REVOKED" else "R8", entry)


# --- Publication ------------------------------------------------------------

def filter_catalogue(catalogue: dict, registry: Registry, t: Target, until: dt.date | None = None,
                     worldwide_only: bool = False) -> tuple[dict, list[dict]]:
    """Catalogue public (flux autorisés seulement, champs de lecture seulement) et décisions.

    `until` : le flux doit rester autorisé jusqu'à cette date (fichier servi jusqu'à la publication suivante).
    `worldwide_only` : l'hébergement ne sait pas restreindre par pays (R9).
    """
    channels, decisions = [], []
    for ch in catalogue.get("channels", []):
        kept = []
        for s in ch.get("streams", []):
            d = decide(registry, ch["id"], s["url"], t)
            if d.allowed and until:
                later = decide(registry, ch["id"], s["url"], replace(t, date=until))
                d = d if later.allowed else Decision(False, later.code, "R9", later.entry)
            if d.allowed and worldwide_only and not registry.worldwide(d.entry):
                d = Decision(False, "TERRITORY_NOT_ENFORCEABLE", "R9", d.entry)
            decisions.append({"channel": ch["id"], "stream": stream_id(s["url"]), "allowed": d.allowed,
                              "code": d.code, "rule": d.rule, "entry": d.entry})
            if d.allowed:
                kept.append({"url": s["url"], "type": s.get("type", "hls")})
        if kept:
            public = {k: ch[k] for k in PUBLIC_FIELDS if k in ch}
            if public.get("logo") and url_secret(public["logo"]):
                public["logo"] = None  # un logo signé ne sort pas ; la chaîne reste publiable
            public.update(streams=kept, active=True)
            channels.append(public)
    channels.sort(key=lambda c: c["id"])
    public = {
        "schemaVersion": 1,
        "demo": False,
        "notice": (f"Catalogue public filtré par le registre des droits (ADR-005) : "
                   f"{t.territory} · {t.platform} · {t.mode} · {t.monetization}."),
        "channels": channels,
    }
    return public, decisions


def leaks(text: str, registry: Registry) -> list[str]:
    """Ce qui, dans un artefact public, viendrait du registre ou porterait des identifiants."""
    found = [label for label, value in registry.confidential() if value in text]

    def walk(node, where):  # toute URL de l'artefact (flux, logo, champ futur), pas seulement les flux
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{where}.{k}")
        elif isinstance(node, list):
            for i, v in enumerate(node):
                walk(v, f"{where}[{i}]")
        elif isinstance(node, str) and "://" in node and url_secret(node):
            found.append(f"{where} : {url_secret(node)}")

    walk(json.loads(text), "catalogue")
    return found


def write_atomic(path: Path, text: str) -> None:
    """Jamais de fichier à moitié écrit : fichier temporaire puis renommage."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


# --- Interface en ligne de commande -----------------------------------------

def _paths(config_path: Path) -> dict:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    base, rights = config_path.parent, config["rights"]
    return {
        "registry": (base / rights["registry"]).resolve(),
        "schema": (base / rights["schema"]).resolve(),
        "catalogueSchema": (base / config["schema"]).resolve(),
        "publicDir": (base / rights["publicDir"]).resolve(),
        "target": rights.get("target", {}),
        "sharedCdn": tuple(rights.get("sharedCdnDomains", [])),
        "release": rights.get("release", {}),
        "healthStore": (base / rights["health"]["store"]).resolve() if rights.get("health", {}).get("store") else None,
    }


class TargetInvalid(ValueError):
    pass


def check_target(t: Target, schema: dict) -> None:
    """Cible conforme aux valeurs du schéma du registre (une seule source de vérité), sinon TargetInvalid.

    Le territoire est un code pays précis : le joker « * » ne désigne pas un public réel.
    """
    defs = schema["$defs"]
    errors = []
    if not isinstance(t.territory, str) or not re.fullmatch(r"[A-Z]{2}", t.territory):
        errors.append(f"territoire {t.territory!r} : code pays ISO à deux majuscules attendu")
    for field in ("platform", "mode", "monetization"):
        allowed = defs[field]["enum"]
        if getattr(t, field) not in allowed:
            errors.append(f"{field} {getattr(t, field)!r} : valeurs admises {', '.join(allowed)}")
    if not isinstance(t.date, dt.date):
        errors.append("date d'évaluation invalide")
    if errors:
        raise TargetInvalid("; ".join(errors))


def _target(args, defaults: dict) -> Target:
    def pick(key):
        return getattr(args, key) or defaults.get(key)
    return Target(
        territory=pick("territory"),
        platform=pick("platform"),
        mode=pick("mode"),
        monetization=args.monetization,
        date=args.date or dt.datetime.now(dt.timezone.utc).date(),
    )


def _load_registry(paths: dict, out) -> Registry | None:
    try:
        return Registry.load(paths["registry"], paths["schema"], paths["sharedCdn"])
    except RegistryInvalid as exc:
        print(f"Registre refusé ({paths['registry'].name}) : rien n'est publié.", file=out)
        for error in exc.errors:
            print(f"  - {error}", file=out)
        return None


def cmd_validate(paths: dict, out) -> int:
    registry = _load_registry(paths, out)
    if registry is None:
        return 1
    entries = registry.data["entries"]
    statuses = Counter(e["status"] for e in entries)
    detail = ", ".join(f"{k} {v}" for k, v in sorted(statuses.items())) or "aucune entrée"
    print(f"Registre conforme : {len(registry.data['providers'])} fournisseur(s), "
          f"{len(entries)} entrée(s) ({detail}).", file=out)
    return 0


def build_public(paths: dict, args, out, until_days: int | None = None,
                 worldwide_only: bool = False) -> tuple[dict, str, Target] | int:
    """Catalogue public filtré, contrôlé (fuites, schéma) et résumé ; sinon le code de sortie (1, 2)."""
    registry = _load_registry(paths, out)
    if registry is None:
        return 1
    t = _target(args, paths["target"])
    try:
        check_target(t, registry.schema)
    except TargetInvalid as exc:
        print(f"Cible refusée : {exc}. Rien n'est écrit.", file=out)
        return 2
    catalogue = json.loads(Path(args.catalogue).read_text(encoding="utf-8"))
    until = t.date + dt.timedelta(days=until_days) if until_days else None
    public, decisions = filter_catalogue(catalogue, registry, t, until, worldwide_only)
    text = json.dumps(public, ensure_ascii=False, indent=2) + "\n"
    problems = leaks(text, registry)
    schema_errors = validate_catalogue(public, json.loads(paths["catalogueSchema"].read_text(encoding="utf-8")))
    if problems or schema_errors:
        print("Artefact public refusé : rien n'est écrit.", file=out)
        for p in problems + schema_errors:
            print(f"  - {p}", file=out)
        return 1
    codes = Counter(d["code"] for d in decisions)
    print(f"Cible {t.territory} · {t.platform} · {t.mode} · {t.monetization}, évaluée le {t.date}"
          f"{f' et le {until}' if until else ''}.", file=out)
    print(f"{len(catalogue.get('channels', []))} chaînes, {len(decisions)} flux examinés → "
          f"{len(public['channels'])} chaînes, {codes['ALLOWED']} flux publiables.", file=out)
    for code, count in codes.most_common():
        print(f"  {count:>6} × {code} ({REASONS[code]})", file=out)
    if args.report:  # plan : aucune écriture, rapport compris ; --apply écrit le rapport demandé
        if args.apply:
            report = {"target": {**t.__dict__, "date": t.date.isoformat()}, "decisions": decisions}
            write_atomic(Path(args.report), json.dumps(report, ensure_ascii=False, indent=2) + "\n")
            print(f"rapport {Path(args.report).name} : écrit", file=out)
        else:
            print(f"rapport {Path(args.report).name} : serait écrit (plan, aucune écriture)", file=out)
    return public, text, t


def cmd_publish(paths: dict, args, out) -> int:
    built = build_public(paths, args, out)
    if isinstance(built, int):
        return built
    public, text, t = built
    target = Path(args.out) if args.out else paths["publicDir"] / (
        f"{t.territory}-{t.platform}-{t.mode}-{t.monetization}.json".lower())
    old = target.read_text(encoding="utf-8") if target.exists() else None
    if old == text:
        print(f"{target.name} : inchangé", file=out)
    elif args.apply:
        write_atomic(target, text)
        print(f"{target.name} : écrit", file=out)
    else:
        print(f"{target.name} : serait {'créé' if old is None else 'mis à jour'} (plan, aucune écriture)", file=out)
    return 0


def cmd_release(paths: dict, args, out) -> int:
    """Sortie versionnée (ADR-004), refiltrée par le registre en vigueur ; plan sans --apply."""
    import release
    cfg = paths["release"]
    page_size, keep, horizon = cfg.get("pageSize"), cfg.get("keep"), cfg.get("horizonDays")
    if (not cfg.get("dir") or type(page_size) is not int or page_size < 1 or type(keep) is not int or keep < 0
            or type(horizon) is not int or horizon < 1):
        print("Configuration refusée : rights.release attend dir, pageSize (entier ≥ 1), keep (entier ≥ 0) "
              "et horizonDays (entier ≥ 1). Rien n'est écrit.", file=out)
        return 2
    # Pages sert tout fichier au monde entier jusqu'à la publication suivante : horizon et R9 (ADR-004).
    built = build_public(paths, args, out, until_days=horizon, worldwide_only=True)
    if isinstance(built, int):
        return built
    if args.health:
        store = paths["healthStore"]
        if store is None:
            print("Configuration refusée : --health demande rights.health.store. Rien n'est écrit.", file=out)
            return 2
        import qualify
        public, dropped = qualify.drop_unplayable(built[0], store)
        built = (public, *built[1:])
        print(f"qualification : {len(dropped)} flux écartés (observés morts ou incompatibles).", file=out)
    root = Path(args.out) if args.out else (args.config.parent / cfg["dir"]).resolve()
    return release.release(built[0], root, page_size, keep, args.apply, out)


def cmd_qualify(paths: dict, args, out) -> int:
    """Vérifie la santé des flux déjà autorisés (ADR-006) ; plan sans --apply, donc sans appel réseau."""
    if paths["healthStore"] is None:
        print("Configuration refusée : rights.health.store est absent. Rien n'est écrit.", file=out)
        return 2
    # --report est ici celui de la vérification, pas le rapport des décisions de droits
    built = build_public(paths, argparse.Namespace(**{**vars(args), "report": None}), out,
                         until_days=(paths["release"] or {}).get("horizonDays"), worldwide_only=True)
    if isinstance(built, int):
        return built
    import qualify
    report = qualify.qualify(built[0], paths["healthStore"], args.apply, out)
    if args.report and args.apply:
        write_atomic(Path(args.report), json.dumps(report, indent=2) + "\n")
    return 0


def validate_catalogue(catalogue: dict, schema: dict) -> list[str]:
    try:
        import jsonschema
    except ImportError:
        return ["jsonschema absent : pip install -r tools/catalogue-import/requirements.txt"]
    return [f"catalogue public : {e.message}" for e in jsonschema.Draft202012Validator(schema).iter_errors(catalogue)]


def main(argv: list[str] | None = None, out=None) -> int:
    out = out or sys.stdout
    if hasattr(out, "reconfigure"):
        out.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("validate", help="valider le registre (schéma et cohérence)")
    sid = sub.add_parser("stream-id", help="identifiant d'un flux, à reporter dans `streams`")
    sid.add_argument("url")
    targets = argparse.ArgumentParser(add_help=False)
    targets.add_argument("--territory")
    targets.add_argument("--platform")
    targets.add_argument("--mode")
    targets.add_argument("--monetization", required=True, choices=["free", "ads", "subscription"])
    targets.add_argument("--date", type=dt.date.fromisoformat, help="date d'évaluation (défaut : aujourd'hui, UTC)")
    one = sub.add_parser("decide", parents=[targets], help="décision pour un flux")
    one.add_argument("channel")
    one.add_argument("url")
    pub = sub.add_parser("publish", parents=[targets], help="produire le catalogue public filtré")
    pub.add_argument("catalogue", help="catalogue de qualification (format channels.schema.json)")
    pub.add_argument("--out", help="fichier de sortie (défaut : catalogue/public/<cible>.json)")
    pub.add_argument("--report", help="rapport interne des décisions (identifiants de flux, sans URL), "
                     "écrit seulement avec --apply")
    pub.add_argument("--apply", action="store_true",
                     help="écrire le catalogue public et, si demandé, le rapport (sinon : plan, aucune écriture)")
    qual = sub.add_parser("qualify", parents=[targets], help="vérifier la santé des flux autorisés (ADR-006)")
    qual.add_argument("catalogue", help="instantané de qualification (format channels.schema.json)")
    qual.add_argument("--report", help="résumé de la vérification, écrit seulement avec --apply")
    qual.add_argument("--apply", action="store_true", help="interroger les flux puis écrire les observations (sinon : plan)")
    rel = sub.add_parser("release", parents=[targets], help="publier la version suivante du catalogue découpé (ADR-004)")
    rel.add_argument("catalogue", help="instantané de qualification (format channels.schema.json)")
    rel.add_argument("--out", help="dossier servi sous /catalogue/ (défaut : rights.release.dir)")
    rel.add_argument("--report", help="rapport interne des décisions, écrit seulement avec --apply")
    rel.add_argument("--health", action="store_true",
                     help="écarter les flux observés morts ou incompatibles (qualify ; observations valides seulement)")
    rel.add_argument("--apply", action="store_true", help="écrire la version puis current.json (sinon : plan)")
    args = parser.parse_args(argv)

    if args.command == "stream-id":
        print(stream_id(args.url), file=out)
        return 0
    paths = _paths(args.config)
    if args.command == "validate":
        return cmd_validate(paths, out)
    if args.command == "publish":
        return cmd_publish(paths, args, out)
    if args.command == "release":
        return cmd_release(paths, args, out)
    if args.command == "qualify":
        return cmd_qualify(paths, args, out)
    registry = _load_registry(paths, out)
    if registry is None:
        return 1
    t = _target(args, paths["target"])
    try:
        check_target(t, registry.schema)
    except TargetInvalid as exc:
        print(f"Cible refusée : {exc}.", file=out)
        return 2
    d = decide(registry, args.channel, args.url, t)
    print(f"{'AUTORISÉ' if d.allowed else 'REFUSÉ'} {d.code} ({d.reason}) · règle {d.rule}"
          + (f" · entrée {d.entry}" if d.entry else ""), file=out)
    return 0 if d.allowed else 3


if __name__ == "__main__":
    sys.exit(main())
