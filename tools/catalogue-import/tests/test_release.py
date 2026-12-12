"""Catalogue versionné ADR-004 : découpage, pointeur, idempotence, rétention, publication interrompue."""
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
        # trois chaînes du même fournisseur, toutes autorisées par une entrée chacune
        self.snapshot.write_text(json.dumps(catalogue(ch("alpha-cm", "info", "sport"), ch("beta-cm", "info"),
                                                      ch("gamma-cm", "info"))), encoding="utf-8")
        self.config = self.tmp / "config.json"
        self.write_config(pageSize=2, keep=2)
        self.grant()

    def write_config(self, **release_cfg):
        self.config.write_text(json.dumps({
            "schema": str(CHANNEL_SCHEMA_PATH),
            "rights": {"registry": str(self.registry),
                       "schema": str(REPO / "catalogue" / "rights" / "registry.schema.json"),
                       "publicDir": str(self.tmp / "public"),
                       "target": {"territory": "CM", "platform": "web", "mode": "live"},
                       "release": {"dir": str(self.root), **release_cfg}},
        }), encoding="utf-8")

    def grant(self, *revoked):
        entries = [entry(f"e-{c}", channelId=c) for c in ("alpha-cm", "beta-cm", "gamma-cm") if c not in revoked]
        self.registry.write_text(json.dumps(data(*entries)), encoding="utf-8")

    def run_release(self, apply=True, snapshot=None):
        out = io.StringIO()
        code = rights.main(["--config", str(self.config), "release", str(snapshot or self.snapshot),
                            "--monetization", "free", "--date", "2027-06-15"] + (["--apply"] if apply else []), out=out)
        return code, out.getvalue()

    def pointer(self):
        return json.loads((self.root / "current.json").read_text(encoding="utf-8"))

    def versions(self):
        return sorted(p.name for p in self.root.iterdir() if p.is_dir() and not p.name.startswith("."))

    def test_decoupage_par_genre_et_par_page(self):
        self.assertEqual(self.run_release()[0], 0)
        p = self.pointer()
        self.assertEqual(p["version"], 1)
        self.assertEqual(p["genres"], [
            {"id": "info", "channels": 3, "files": ["v1/info-1.json", "v1/info-2.json"]},
            {"id": "sport", "channels": 1, "files": ["v1/sport-1.json"]}])
        import jsonschema
        schema = json.loads(CHANNEL_SCHEMA_PATH.read_text(encoding="utf-8"))
        for f in ("info-1", "info-2", "sport-1"):  # chaque page est un catalogue lisible tel quel
            page = json.loads((self.root / "v1" / f"{f}.json").read_text(encoding="utf-8"))
            jsonschema.validate(page, schema)
            self.assertTrue(all("source" not in s for c in page["channels"] for s in c["streams"]))

    def test_plan_puis_idempotence(self):
        code, out = self.run_release(apply=False)
        self.assertIn("plan, aucune écriture", out)
        self.assertFalse(self.root.exists())
        self.run_release()
        before = {p: p.stat().st_mtime_ns for p in self.root.rglob("*")}
        code, out = self.run_release()
        self.assertIn("inchangé (v1)", out)
        self.assertEqual(before, {p: p.stat().st_mtime_ns for p in self.root.rglob("*")})

    def test_revocation_nouvelle_version_et_retention(self):
        self.run_release()
        for revoked in (("gamma-cm",), ("gamma-cm", "beta-cm"), ("gamma-cm", "beta-cm", "alpha-cm")):
            self.grant(*revoked)
            self.run_release()
        self.assertEqual(self.pointer()["version"], 4)
        self.assertEqual(self.pointer()["genres"], [])
        self.assertEqual(self.versions(), ["v2", "v3", "v4"])  # la courante et K = 2 précédentes

    def test_retour_arriere_est_une_republication_refiltree(self):
        self.run_release()
        old = self.tmp / "ancien.json"
        shutil.copy(self.snapshot, old)
        self.grant("beta-cm")
        self.run_release()
        self.run_release(snapshot=old)  # ancien instantané : beta-cm reste exclu par le registre en vigueur
        ids = {c["id"] for f in ("info-1",) for c in json.loads(
            (self.root / "v2" / f"{f}.json").read_text(encoding="utf-8"))["channels"]}
        self.assertNotIn("beta-cm", ids)
        self.assertEqual(self.pointer()["version"], 2)  # même contenu : pas de version de plus

    def test_publication_interrompue_avant_le_pointeur(self):
        self.run_release()
        self.grant("gamma-cm")
        with mock.patch.object(release, "write_atomic", side_effect=OSError("disque plein")):
            with self.assertRaises(OSError):
                self.run_release()
        self.assertEqual(self.pointer()["version"], 1)  # le pointeur vise toujours une version complète
        self.assertTrue((self.root / "v1" / "info-2.json").exists())
        self.run_release()
        self.assertEqual(self.pointer()["version"], 3)  # v2 orpheline n'est jamais réutilisée

    def test_publication_interrompue_pendant_l_ecriture(self):
        self.run_release()
        self.grant("gamma-cm")
        with mock.patch.object(Path, "write_text", side_effect=OSError("coupure")):
            with self.assertRaises(OSError):
                self.run_release()
        self.assertEqual((self.pointer()["version"], self.versions()), (1, ["v1"]))
        self.assertTrue((self.root / ".v2.tmp").is_dir())  # jamais servi : ignoré par Git, nettoyé au passage suivant
        self.run_release()
        self.assertEqual(self.versions(), ["v1", "v2"])  # un dossier .tmp n'a jamais été une version
        self.assertEqual(list(self.root.glob(".v*.tmp")), [])

    def test_configuration_stricte(self):
        for cfg in ({"pageSize": 0, "keep": 2}, {"pageSize": "200", "keep": 2}, {"pageSize": 2, "keep": -1},
                    {"pageSize": True, "keep": 2}, {"keep": 2}):
            self.write_config(**cfg)
            code, out = self.run_release()
            self.assertEqual(code, 2, cfg)
            self.assertFalse(self.root.exists())


if __name__ == "__main__":
    unittest.main()
