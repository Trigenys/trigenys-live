"""Catalogue versionné ADR-004 : découpage, identité par contenu, rétention, révocation, reprise, concurrence."""
from __future__ import annotations

import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from test_rights import CHANNEL_SCHEMA_PATH, REPO, URL_A, channel, catalogue, data, entry

import release
import rights

CHANNELS = ("alpha-cm", "beta-cm", "gamma-cm")


def ch(cid, *genres):
    c = channel(cid, URL_A)
    c["genres"] = list(genres)
    return c


class Release(unittest.TestCase):

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: shutil.rmtree(self.tmp, ignore_errors=True))
        self.root = self.tmp / "catalogue"
        self.registry = self.tmp / "registry.json"
        self.snapshot = self.tmp / "qualification.json"
        self.snap(*CHANNELS)
        self.config = self.tmp / "config.json"
        self.write_config(pageSize=2, keep=2, horizonDays=2)
        self.grant(*CHANNELS)

    def snap(self, *ids, path=None):
        chans = [ch(c, "info", "sport") if c == "alpha-cm" else ch(c, "info") for c in ids]
        (path or self.snapshot).write_text(json.dumps(catalogue(*chans)), encoding="utf-8")

    def write_config(self, root=None, **release_cfg):
        self.config.write_text(json.dumps({
            "schema": str(CHANNEL_SCHEMA_PATH),
            "rights": {"registry": str(self.registry),
                       "schema": str(REPO / "catalogue" / "rights" / "registry.schema.json"),
                       "publicDir": str(self.tmp / "public"),
                       "target": {"territory": "CM", "platform": "web", "mode": "live"},
                       "release": {"dir": str(root or self.root), **release_cfg}},
        }), encoding="utf-8")

    def grant(self, *ids, **kw):
        kw.setdefault("territories", ["*"])
        self.registry.write_text(json.dumps(data(*[entry(f"e-{c}", channelId=c, **kw) for c in ids])),
                                 encoding="utf-8")

    def run_release(self, apply=True, snapshot=None, *extra):
        out = io.StringIO()
        code = rights.main(["--config", str(self.config), "release", str(snapshot or self.snapshot),
                            "--monetization", "free", "--date", "2027-06-15", *extra]
                           + (["--apply"] if apply else []), out=out)
        return code, out.getvalue()

    def pointer(self):
        return json.loads((self.root / "current.json").read_text(encoding="utf-8"))

    def versions(self):
        return sorted(p.name for p in self.root.iterdir() if p.is_dir() and not p.name.startswith("."))

    def published(self, version):
        return {c["id"] for f in (self.root / version).iterdir()
                for c in json.loads(f.read_text(encoding="utf-8"))["channels"]}

    def test_decoupage_par_genre_et_par_page(self):
        self.assertEqual(self.run_release()[0], 0)
        p = self.pointer()
        v = p["version"]
        self.assertRegex(v, r"^v[0-9a-f]{16}$")
        self.assertTrue(p["digest"].startswith(v[1:]))
        self.assertEqual(p["previous"], [])
        self.assertEqual(p["genres"], [
            {"id": "info", "channels": 3, "files": [f"{v}/info-1.json", f"{v}/info-2.json"]},
            {"id": "sport", "channels": 1, "files": [f"{v}/sport-1.json"]}])
        import jsonschema
        schema = json.loads(CHANNEL_SCHEMA_PATH.read_text(encoding="utf-8"))
        for f in ("info-1", "info-2", "sport-1"):  # chaque page est un catalogue lisible tel quel
            page = json.loads((self.root / v / f"{f}.json").read_text(encoding="utf-8"))
            jsonschema.validate(page, schema)
            self.assertTrue(all("source" not in s for c in page["channels"] for s in c["streams"]))

    def test_plan_puis_idempotence(self):
        code, out = self.run_release(apply=False)
        self.assertIn("plan, aucune écriture", out)
        self.assertFalse(self.root.exists())
        self.run_release()
        before = {p: p.stat().st_mtime_ns for p in self.root.rglob("*")}
        code, out = self.run_release()
        self.assertIn(f"inchangé ({self.pointer()['version']})", out)
        self.assertEqual(before, {p: p.stat().st_mtime_ns for p in self.root.rglob("*")})

    def test_checkout_propre_jamais_meme_url_pour_un_autre_contenu(self):
        self.run_release()
        v1 = self.pointer()["version"]
        clean = self.tmp / "checkout-propre"  # aucun état local : ni dossiers, ni pointeur
        self.write_config(root=clean, pageSize=2, keep=2, horizonDays=2)
        self.run_release()
        self.assertEqual(json.loads((clean / "current.json").read_text(encoding="utf-8"))["version"], v1)
        self.grant("alpha-cm")
        self.run_release()
        self.assertNotEqual(json.loads((clean / "current.json").read_text(encoding="utf-8"))["version"], v1)

    def test_catalogue_vide_identifie_par_son_contexte(self):
        self.grant()
        ids = set()
        for territory in ("CM", "SN"):
            shutil.rmtree(self.root, ignore_errors=True)
            self.run_release(True, None, "--territory", territory)
            self.assertEqual(self.pointer()["genres"], [])
            ids.add(self.pointer()["version"])
        self.assertEqual(len(ids), 2)

    def test_retention_des_versions_publiees(self):
        self.run_release()
        published = [self.pointer()["version"]]
        extras = ("delta-cm", "epsilon-cm", "zeta-cm")
        for n in range(1, 4):  # ajouts seulement : chaque version précédente reste autorisée
            ids = CHANNELS + extras[:n]
            self.snap(*ids)
            self.grant(*ids)
            self.run_release()
            published.insert(0, self.pointer()["version"])
        self.assertEqual(self.pointer()["previous"], published[1:3])  # K = 2 précédentes, plus récente d'abord
        self.assertEqual(self.versions(), sorted(published[:3]))

    def test_revocation_retire_aussi_les_versions_precedentes(self):
        self.run_release()
        self.snap(*CHANNELS, "delta-cm")
        self.grant(*CHANNELS, "delta-cm")
        self.run_release()
        self.assertEqual(len(self.pointer()["previous"]), 1)
        self.grant("beta-cm", "gamma-cm", "delta-cm")  # alpha-cm révoqué : présent dans toutes les versions
        code, out = self.run_release()
        self.assertIn("porte un flux qui n'est plus autorisé", out)
        self.assertEqual(self.pointer()["previous"], [])
        self.assertEqual(self.versions(), [self.pointer()["version"]])
        self.assertNotIn("alpha-cm", self.published(self.pointer()["version"]))

    def test_retour_arriere_est_une_republication_refiltree(self):
        self.run_release()
        v1 = self.pointer()["version"]
        old = self.tmp / "ancien.json"
        shutil.copy(self.snapshot, old)
        self.snap("alpha-cm")
        self.run_release()
        self.grant("alpha-cm", "gamma-cm")
        self.run_release(snapshot=old)  # ancien instantané : beta-cm reste exclu par le registre en vigueur
        self.assertNotIn("beta-cm", self.published(self.pointer()["version"]))
        self.grant(*CHANNELS)
        self.run_release(snapshot=old)  # mêmes droits, même contenu : même adresse, rien de nouveau à servir
        self.assertEqual(self.pointer()["version"], v1)

    def test_interruption_avant_le_pointeur_puis_reprise(self):
        self.run_release()
        v1 = self.pointer()["version"]
        self.grant("alpha-cm", "beta-cm")
        with mock.patch.object(release, "write_atomic", side_effect=OSError("disque plein")):
            with self.assertRaises(OSError):
                self.run_release()
        self.assertEqual(self.pointer()["version"], v1)  # le pointeur vise toujours une version complète
        self.assertFalse((self.root / release.LOCK).exists())  # le verrou est rendu même en cas d'échec
        code, out = self.run_release()
        self.assertNotIn("fichier(s)", out)  # version déjà écrite et intacte : réutilisée telle quelle
        self.assertNotEqual(self.pointer()["version"], v1)
        self.assertEqual(self.versions(), [self.pointer()["version"]])  # v1 portait gamma-cm, révoqué

    def test_interruption_apres_le_pointeur_puis_reprise(self):
        self.run_release()
        self.snap(*CHANNELS, "delta-cm")
        self.grant(*CHANNELS, "delta-cm")
        self.write_config(pageSize=2, keep=0, horizonDays=2)
        with mock.patch.object(release.shutil, "rmtree", side_effect=OSError("coupure")):
            with self.assertRaises(OSError):
                self.run_release()
        self.assertEqual(len(self.versions()), 2)  # pointeur basculé, ancienne version pas encore retirée
        code, out = self.run_release()
        self.assertIn("orpheline", out)
        self.assertEqual(self.versions(), [self.pointer()["version"]])

    def test_interruption_pendant_l_ecriture(self):
        self.run_release()
        v1 = self.pointer()["version"]
        self.grant("alpha-cm", "beta-cm")
        with mock.patch.object(Path, "write_text", side_effect=OSError("coupure")):
            with self.assertRaises(OSError):
                self.run_release()
        self.assertEqual((self.pointer()["version"], self.versions()), (v1, [v1]))
        self.assertEqual(len(list(self.root.glob(".v*.tmp"))), 1)  # jamais servi : ignoré par Git
        self.run_release()
        self.assertEqual(list(self.root.glob(".v*.tmp")), [])

    def test_orphelines_hors_retention(self):
        self.run_release()
        for stray in ("v0123456789abcdef", "v7"):  # jamais publiées, dont l'ancien format numéroté
            (self.root / stray).mkdir()
            (self.root / stray / "info-1.json").write_text("{}", encoding="utf-8")
        code, out = self.run_release()
        self.assertEqual(out.count("orpheline"), 2)
        self.assertEqual(self.versions(), [self.pointer()["version"]])

    def test_fichiers_manquants_ou_alteres(self):
        self.run_release()
        v = self.pointer()["version"]
        (self.root / v / "info-2.json").unlink()
        code, out = self.run_release()
        self.assertIn("altérée, réécrite", out)
        self.assertTrue((self.root / v / "info-2.json").exists())
        self.snap(*CHANNELS, "delta-cm")
        self.grant(*CHANNELS, "delta-cm")
        self.run_release()
        (self.root / v / "info-1.json").write_text("{}", encoding="utf-8")  # précédente altérée
        self.snap(*CHANNELS, "delta-cm", "epsilon-cm")
        self.grant(*CHANNELS, "delta-cm", "epsilon-cm")
        code, out = self.run_release()
        self.assertIn(f"{v}/ retirée : altérée", out)
        self.assertNotIn(v, self.pointer()["previous"])
        (self.root / "current.json").write_text("{", encoding="utf-8")
        code, out = self.run_release()
        self.assertIn("illisible", out)
        self.assertEqual(code, 0)

    def test_publication_concurrente_refusee(self):
        self.root.mkdir()
        (self.root / release.LOCK).touch()
        code, out = self.run_release()
        self.assertEqual(code, release.LOCKED)
        self.assertFalse((self.root / "current.json").exists())
        self.assertEqual(self.run_release(apply=False)[0], 0)  # le plan ne prend pas le verrou

    def test_garanties_techniques_avant_publication(self):
        self.grant(*CHANNELS, territories=["CM"])  # contrat limité au Cameroun : Pages sert le monde entier
        code, out = self.run_release()
        self.assertIn("TERRITORY_NOT_ENFORCEABLE", out)
        self.assertEqual(self.pointer()["genres"], [])
        out = io.StringIO()
        rights.main(["--config", str(self.config), "publish", str(self.snapshot), "--monetization", "free",
                     "--date", "2027-06-15"], out=out)
        self.assertIn("3 flux publiables", out.getvalue())  # le filtre de cible seul l'aurait laissé passer
        self.grant(*CHANNELS, validUntil="2027-06-16")  # expire avant la publication suivante + marge
        code, out = self.run_release()
        self.assertIn("EXPIRED", out)
        self.assertIn("et le 2027-06-17", out)
        self.assertEqual(self.pointer()["genres"], [])

    def test_configuration_stricte(self):
        for cfg in ({"pageSize": 0, "keep": 2, "horizonDays": 2}, {"pageSize": "200", "keep": 2, "horizonDays": 2},
                    {"pageSize": 2, "keep": -1, "horizonDays": 2}, {"pageSize": True, "keep": 2, "horizonDays": 2},
                    {"keep": 2, "horizonDays": 2}, {"pageSize": 2, "keep": 2}, {"pageSize": 2, "keep": 2,
                                                                                 "horizonDays": 0}):
            self.write_config(**cfg)
            code, out = self.run_release()
            self.assertEqual(code, 2, cfg)
            self.assertFalse(self.root.exists())


if __name__ == "__main__":
    unittest.main()
