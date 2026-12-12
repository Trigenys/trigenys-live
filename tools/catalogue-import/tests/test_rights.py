"""Matrice de qualification du registre des droits (ADR-005).

Fournisseurs, chaînes et preuves sont fictifs (domaines .example, RFC 2606).
Lancer : python -m unittest discover -s tools/catalogue-import/tests
"""
from __future__ import annotations

import copy
import datetime as dt
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOL = HERE.parent
REPO = TOOL.parent.parent
sys.path.insert(0, str(TOOL))

import rights  # noqa: E402

try:
    import jsonschema  # noqa: F401
except ImportError:  # la validation est obligatoire : sans elle, ces tests n'ont pas de sens
    raise unittest.SkipTest("jsonschema requis : pip install -r tools/catalogue-import/requirements.txt")

SCHEMA = json.loads((REPO / "catalogue" / "rights" / "registry.schema.json").read_text(encoding="utf-8"))
CHANNEL_SCHEMA_PATH = REPO / "android" / "data" / "schema" / "channels.schema.json"
PROVIDERS = [
    {"id": "prov-a", "name": "Fournisseur A", "streamHosts": ["*.prov-a.example"]},
    {"id": "prov-b", "name": "Fournisseur B", "streamHosts": ["edge.prov-b.example"]},
]
URL_A = "https://cdn.prov-a.example/alpha/index.m3u8"
URL_A2 = "https://cdn.prov-a.example/alpha/secours.m3u8"
URL_B = "https://edge.prov-b.example/alpha.m3u8"
URL_UNKNOWN = "https://inconnu.example/alpha.m3u8"
DAY = dt.date(2027, 6, 15)
T = rights.Target("CM", "web", "live", "free", DAY)


def entry(eid="e1", status="AUTHORIZED", **kw):
    e = {
        "id": eid, "provider": "prov-a", "channelId": "alpha-cm", "status": status,
        "rightsHolder": {"name": "Ayant droit Alpha"},
        "proof": {"kind": "contract", "ref": f"TRG-DROITS-{eid.upper()}"},
        "territories": ["CM"], "platforms": ["web", "android"], "modes": ["live"],
        "monetization": ["free", "ads"], "validFrom": "2027-01-01", "validUntil": "2027-12-31",
        "lastVerifiedAt": "2027-01-02",
        "history": [{"date": "2027-01-02", "event": "granted", "note": "accord écrit reçu et archivé"}],
    }
    if status == "RESTRICTED":
        e["restrictions"] = [{"kind": "platform", "exclude": ["android"], "note": "web seulement selon l'avenant"}]
    if status == "REVOKED":
        e["revokedAt"] = "2027-03-01"
    if status in ("UNKNOWN", "PENDING", "EXPIRED", "DENIED"):
        for k in ("rightsHolder", "proof", "monetization", "validFrom", "validUntil", "lastVerifiedAt"):
            e.pop(k)
        if status != "DENIED":
            for k in ("territories", "platforms", "modes"):
                e.pop(k)
    e.update(kw)
    return {k: v for k, v in e.items() if v is not None or k == "validUntil"}


def data(*entries, providers=PROVIDERS):
    return {"schemaVersion": 1, "providers": copy.deepcopy(providers), "entries": list(entries)}


def registry(*entries, providers=PROVIDERS):
    return rights.Registry(data(*entries, providers=providers), SCHEMA)


def decide(reg, url=URL_A, t=T, channel="alpha-cm"):
    return rights.decide(reg, channel, url, t)


def at(day, **kw):
    return rights.Target(**{**T.__dict__, "date": dt.date.fromisoformat(day), **kw})


class Statuts(unittest.TestCase):
    """Les sept statuts d'ADR-005."""

    def test_authorized(self):
        d = decide(registry(entry()))
        self.assertEqual((d.allowed, d.code, d.rule, d.entry), (True, "ALLOWED", "R7", "e1"))

    def test_restricted_dans_le_perimetre(self):
        self.assertTrue(decide(registry(entry(status="RESTRICTED"))).allowed)

    def test_restricted_hors_perimetre(self):
        d = decide(registry(entry(status="RESTRICTED")), t=at("2027-06-15", platform="android"))
        self.assertEqual((d.allowed, d.code), (False, "RESTRICTION_APPLIES"))

    def test_unknown(self):
        self.assertEqual(decide(registry(entry(status="UNKNOWN"))).code, "RIGHTS_UNKNOWN")

    def test_pending(self):
        self.assertEqual(decide(registry(entry(status="PENDING"))).code, "RIGHTS_PENDING")

    def test_expired(self):
        self.assertEqual(decide(registry(entry(status="EXPIRED"))).code, "EXPIRED")

    def test_revoked(self):
        d = decide(registry(entry(status="REVOKED")))
        self.assertEqual((d.allowed, d.code, d.rule), (False, "REVOKED", "R6"))

    def test_denied_prevaut_sur_une_autorisation(self):
        d = decide(registry(entry("a-grant"), entry("z-refus", status="DENIED")))
        self.assertEqual((d.allowed, d.code, d.rule, d.entry), (False, "DENIED_BY_HOLDER", "R5", "z-refus"))

    def test_denied_hors_de_sa_cible_ne_bloque_pas(self):
        reg = registry(entry("a-grant"), entry("z-refus", status="DENIED", territories=["FR"]))
        self.assertTrue(decide(reg).allowed)

    def test_absence_d_entree_vaut_unknown(self):
        d = decide(registry(entry(channelId="autre-cm")))
        self.assertEqual((d.allowed, d.code, d.rule), (False, "NO_RIGHTS_ENTRY", "R3"))


class Perimetre(unittest.TestCase):

    def test_territoire_incompatible(self):
        self.assertEqual(decide(registry(entry(territories=["SN"]))).code, "TERRITORY_NOT_COVERED")

    def test_territoire_joker(self):
        self.assertTrue(decide(registry(entry(territories=["*"]))).allowed)

    def test_plateforme_incompatible(self):
        self.assertEqual(decide(registry(entry(platforms=["android"]))).code, "PLATFORM_NOT_COVERED")

    def test_mode_incompatible(self):
        self.assertEqual(decide(registry(entry()), t=at("2027-06-15", mode="replay")).code, "MODE_NOT_COVERED")

    def test_monetisation_interdite(self):
        d = decide(registry(entry(monetization=["free"])), t=at("2027-06-15", monetization="ads"))
        self.assertEqual(d.code, "MONETIZATION_NOT_ALLOWED")

    def test_autorisation_partielle_d_une_chaine(self):
        reg = registry(entry(streams=[rights.stream_id(URL_A)]))
        self.assertTrue(decide(reg, URL_A).allowed)
        d = decide(reg, URL_A2)
        self.assertEqual((d.allowed, d.code, d.rule), (False, "STREAM_NOT_COVERED", "R4"))

    def test_flux_alternatif_d_un_autre_fournisseur(self):
        self.assertEqual(decide(registry(entry()), URL_B).code, "NO_RIGHTS_ENTRY")

    def test_source_inconnue(self):
        d = decide(registry(entry()), URL_UNKNOWN)
        self.assertEqual((d.allowed, d.code, d.rule), (False, "UNKNOWN_SOURCE", "R2"))

    def test_joker_d_hote_ne_couvre_pas_le_domaine_nu_ni_un_homonyme(self):
        reg = registry(entry())
        self.assertEqual(decide(reg, "https://prov-a.example/x.m3u8").code, "UNKNOWN_SOURCE")
        self.assertEqual(decide(reg, "https://evilprov-a.example/x.m3u8").code, "UNKNOWN_SOURCE")

    def test_url_porteuse_d_identifiants(self):
        reg = registry(entry())
        for url in ("https://u:p@cdn.prov-a.example/a.m3u8", "https://cdn.prov-a.example/a.m3u8?token=x",
                    "https://cdn.prov-a.example/a.m3u8?X-Amz-Signature=x", "https://cdn.prov-a.example/a.m3u8?hdnts=x"):
            d = decide(reg, url)
            self.assertEqual((d.allowed, d.code, d.rule), (False, "URL_CREDENTIALS", "R1"), url)
        self.assertIsNone(rights.url_secret("https://cdn.prov-a.example/a.m3u8?bitrate=3"))


class Dates(unittest.TestCase):

    def test_bornes_de_validite_incluses(self):
        reg = registry(entry())
        self.assertEqual(decide(reg, t=at("2026-12-31")).code, "NOT_YET_VALID")
        self.assertTrue(decide(reg, t=at("2027-01-01")).allowed)
        self.assertTrue(decide(reg, t=at("2027-12-31")).allowed)
        self.assertEqual(decide(reg, t=at("2028-01-01")).code, "EXPIRED")

    def test_sans_date_de_fin(self):
        self.assertTrue(decide(registry(entry(validUntil=None)), t=at("2040-01-01")).allowed)


class Revocation(unittest.TestCase):

    def test_revocation_eteint_une_autorisation_anterieure(self):
        d = decide(registry(entry("a-ancienne"), entry("b-revoquee", status="REVOKED")))
        self.assertEqual((d.allowed, d.code, d.entry), (False, "REVOKED", "b-revoquee"))

    def test_renouvellement_posterieur_a_la_revocation(self):
        reg = registry(entry("a-revoquee", status="REVOKED"), entry("b-renouvelee", validFrom="2027-04-01"))
        self.assertEqual(decide(reg).entry, "b-renouvelee")

    def test_revocation_limitee_a_son_territoire(self):
        reg = registry(entry("a", territories=["CM", "SN"]), entry("b", status="REVOKED", territories=["SN"]))
        self.assertTrue(decide(reg).allowed)
        self.assertEqual(decide(reg, t=at("2027-06-15", territory="SN")).code, "REVOKED")


class Conflits(unittest.TestCase):

    def test_une_autorisation_effective_suffit(self):
        reg = registry(entry("a-senegal", territories=["SN"]), entry("b-cameroun"))
        self.assertEqual(decide(reg).entry, "b-cameroun")

    def test_motif_le_plus_grave_puis_identifiant(self):
        reg = registry(entry("a-senegal", territories=["SN"]), entry("b-echue", validUntil="2027-02-01"))
        self.assertEqual((decide(reg).code, decide(reg).entry), ("EXPIRED", "b-echue"))
        reg = registry(entry("b", territories=["SN"]), entry("a", territories=["GA"]))
        self.assertEqual(decide(reg).entry, "a")

    def test_ordre_du_registre_sans_effet(self):
        a, b = entry("a", territories=["SN"]), entry("b")
        self.assertEqual(decide(registry(a, b)), decide(registry(b, a)))


class RegistreInvalide(unittest.TestCase):
    """Un registre invalide ne produit aucune décision : rien n'est publié."""

    def refuse(self, d):
        with self.assertRaises(rights.RegistryInvalid) as ctx:
            rights.Registry(d, SCHEMA)
        return ctx.exception.errors

    def test_preuve_absente(self):
        e = entry()
        del e["proof"]
        self.assertTrue(any("proof" in m for m in self.refuse(data(e))))

    def test_preuve_sous_forme_d_url(self):
        self.refuse(data(entry(proof={"kind": "contract", "ref": "https://drive.example/contrat.pdf"})))

    def test_nature_de_preuve_inconnue(self):
        self.refuse(data(entry(proof={"kind": "verbal", "ref": "TRG-1234"})))

    def test_coherence(self):
        cases = {
            "fournisseur inconnu": data(entry(provider="prov-z")),
            "identifiant en double": data(entry("a"), entry("a")),
            "validFrom postérieur": data(entry(validFrom="2028-01-01")),
            "déclaré par": data(entry(), providers=PROVIDERS + [{"id": "prov-c", "name": "C",
                                                                   "streamHosts": ["edge.prov-b.example"]}]),
        }
        for expected, d in cases.items():
            self.assertTrue(any(expected in m for m in self.refuse(d)), expected)

    def test_formes(self):
        revoked_sans_date = entry(status="REVOKED")
        del revoked_sans_date["revokedAt"]
        restricted_sans_restriction = entry(status="RESTRICTED", restrictions=[])
        for d in (data(revoked_sans_date), data(restricted_sans_restriction),
                  data(entry(revokedAt="2027-03-01")), data(entry(validFrom="2027-02-30")),
                  data(entry(champInconnu=True)), data(entry(history=[])),
                  data(entry(territories=["cm"])), {"schemaVersion": 1, "providers": []}):
            self.refuse(d)

    def test_registre_du_depot_conforme(self):
        out = io.StringIO()
        self.assertEqual(rights.main(["validate"], out=out), 0, out.getvalue())


def catalogue(*channels):
    return {"schemaVersion": 1, "demo": False, "notice": "qualification interne", "channels": list(channels)}


def channel(cid="alpha-cm", *urls):
    return {"id": cid, "name": cid.title(), "mono": "ALP", "color": "#1D4ED8", "country": "CM",
            "languages": ["fr"], "genres": ["info"], "logo": None, "active": False, "nowPlaying": "interne",
            "streams": [{"url": u, "type": "hls", "source": "liste interne · tvg"} for u in (urls or (URL_A,))]}


class Publication(unittest.TestCase):

    def test_filtre_flux_et_champs(self):
        reg = registry(entry(streams=[rights.stream_id(URL_A)]))
        public, decisions = rights.filter_catalogue(
            catalogue(channel("alpha-cm", URL_A, URL_A2, URL_B), channel("beta-cm", URL_UNKNOWN)), reg, T)
        self.assertEqual([c["id"] for c in public["channels"]], ["alpha-cm"])
        alpha = public["channels"][0]
        self.assertEqual(alpha["streams"], [{"url": URL_A, "type": "hls"}])
        self.assertTrue(alpha["active"])
        self.assertNotIn("nowPlaying", alpha)
        self.assertEqual([d["code"] for d in decisions],
                         ["ALLOWED", "STREAM_NOT_COVERED", "NO_RIGHTS_ENTRY", "UNKNOWN_SOURCE"])
        self.assertNotIn(URL_A2, json.dumps(decisions))  # le rapport ne contient pas d'URL
        schema = json.loads(CHANNEL_SCHEMA_PATH.read_text(encoding="utf-8"))
        self.assertEqual(rights.validate_catalogue(public, schema), [])

    def test_registre_vide_catalogue_vide(self):
        public, _ = rights.filter_catalogue(catalogue(channel()), registry(), T)
        self.assertEqual(public["channels"], [])

    def test_confidentialite_des_preuves(self):
        reg = registry(entry(rightsHolder={"name": "Ayant droit", "legalId": "RC-DLA-2027-B-0001"}))
        public, _ = rights.filter_catalogue(catalogue(channel()), reg, T)
        text = json.dumps(public, ensure_ascii=False)
        self.assertEqual(rights.leaks(text, reg), [])
        for secret in ("TRG-DROITS-E1", "RC-DLA-2027-B-0001", "accord écrit", "contract", "Ayant droit"):
            self.assertNotIn(secret, text)
        tampered = json.dumps({**public, "notice": "TRG-DROITS-E1"})
        self.assertEqual(rights.leaks(tampered, reg), ["proof.ref de e1"])


class CycleDeVie(unittest.TestCase):
    """Bout en bout par la ligne de commande, avec un registre et un catalogue temporaires."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp, ignore_errors=True))
        self.registry = self.tmp / "registry.json"
        self.snapshot = self.tmp / "qualification.json"
        self.out = self.tmp / "public" / "cm.json"
        self.snapshot.write_text(json.dumps(catalogue(channel())), encoding="utf-8")
        self.config = self.tmp / "config.json"
        self.config.write_text(json.dumps({
            "schema": str(CHANNEL_SCHEMA_PATH),
            "rights": {"registry": str(self.registry),
                       "schema": str(REPO / "catalogue" / "rights" / "registry.schema.json"),
                       "publicDir": str(self.tmp / "public"),
                       "target": {"territory": "CM", "platform": "web", "mode": "live"}},
        }), encoding="utf-8")

    def publish(self, *entries, day="2027-06-15", snapshot=None, apply=True, raw=None):
        self.registry.write_text(raw if raw is not None else json.dumps(data(*entries)), encoding="utf-8")
        out = io.StringIO()
        args = ["--config", str(self.config), "publish", str(snapshot or self.snapshot),
                "--monetization", "free", "--date", day, "--out", str(self.out)] + (["--apply"] if apply else [])
        code = rights.main(args, out=out)
        return code, out.getvalue()

    def published(self):
        return [c["id"] for c in json.loads(self.out.read_text(encoding="utf-8"))["channels"]]

    def test_acquisition_puis_idempotence(self):
        self.publish(entry(status="PENDING"))
        self.assertEqual(self.published(), [])
        code, log = self.publish(entry(), apply=False)
        self.assertIn("serait mis à jour", log)
        self.assertEqual(self.published(), [])
        self.publish(entry())
        self.assertEqual(self.published(), ["alpha-cm"])
        before = self.out.stat().st_mtime_ns
        code, log = self.publish(entry())
        self.assertEqual((code, self.out.stat().st_mtime_ns), (0, before))
        self.assertIn("inchangé", log)

    def test_modification_du_perimetre(self):
        self.publish(entry())
        self.publish(entry(territories=["SN"], history=[{"date": "2027-05-01", "event": "modified"}]))
        self.assertEqual(self.published(), [])

    def test_expiration_automatique_sans_modifier_le_registre(self):
        self.publish(entry(), day="2027-12-31")
        self.assertEqual(self.published(), ["alpha-cm"])
        self.publish(entry(), day="2028-01-01")
        self.assertEqual(self.published(), [])

    def test_revocation_puis_renouvellement(self):
        self.publish(entry("a"))
        self.publish(entry("a", status="REVOKED"))
        self.assertEqual(self.published(), [])
        self.publish(entry("a", status="REVOKED"), entry("b", validFrom="2027-06-01"))
        self.assertEqual(self.published(), ["alpha-cm"])

    def test_republication_d_un_ancien_instantane(self):
        self.publish(entry())
        old = self.tmp / "ancien-public.json"
        old.write_text(self.out.read_text(encoding="utf-8"), encoding="utf-8")
        self.publish(entry(status="REVOKED"), snapshot=old)  # retour arrière : registre en vigueur
        self.assertEqual(self.published(), [])

    def test_registre_invalide_rien_n_est_ecrit(self):
        self.publish(entry())
        before = self.out.read_text(encoding="utf-8")
        for raw in ("{pas du json", json.dumps(data(entry(proof=None)))):
            code, log = self.publish(raw=raw)
            self.assertEqual(code, 1)
            self.assertIn("Registre refusé", log)
            self.assertEqual(self.out.read_text(encoding="utf-8"), before)
        self.assertEqual(sorted(p.name for p in self.out.parent.iterdir()), ["cm.json"])  # aucun temporaire

    def test_decide_en_ligne_de_commande(self):
        self.registry.write_text(json.dumps(data(entry())), encoding="utf-8")
        out = io.StringIO()
        code = rights.main(["--config", str(self.config), "decide", "alpha-cm", URL_B,
                            "--monetization", "free", "--date", "2027-06-15"], out=out)
        self.assertEqual(code, 3)
        self.assertIn("NO_RIGHTS_ENTRY", out.getvalue())


if __name__ == "__main__":
    unittest.main()
