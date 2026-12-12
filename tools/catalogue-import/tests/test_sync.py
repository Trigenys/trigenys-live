"""Ingestion incrémentale : requêtes conditionnelles, empreintes, repli, nouvelles tentatives, rapport.

Qualifiée contre un serveur HTTP local de fixtures : aucun appel aux fournisseurs réels.
"""
from __future__ import annotations

import io
import json
import shutil
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from test_import_catalogue import FIXTURE, SCHEMA, TOOL, ic

BODY = FIXTURE.read_bytes()
LAST_MODIFIED = "Wed, 01 Dec 2027 10:00:00 GMT"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        srv = self.server
        srv.seen.append({"path": self.path, "If-None-Match": self.headers.get("If-None-Match"),
                         "If-Modified-Since": self.headers.get("If-Modified-Since")})
        if srv.delay:
            time.sleep(srv.delay)
        if srv.fail:
            srv.fail -= 1
            return self._send(srv.fail_code, b"")
        body = srv.bodies[self.path]
        etag = f'"{hash(body) & 0xffffffff:x}"' if srv.etags else None
        fresh = (etag and self.headers.get("If-None-Match") == etag) or \
                (not etag and self.headers.get("If-Modified-Since") == LAST_MODIFIED)
        if srv.conditional and fresh:
            return self._send(304, b"")
        self._send(200, body, etag)

    def _send(self, code, body, etag=None):
        try:
            self.send_response(code)
            if etag:
                self.send_header("ETag", etag)
            self.send_header("Last-Modified", LAST_MODIFIED)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:  # le client a abandonné (test du délai dépassé)
            pass

    def log_message(self, *args):
        pass


class Sync(unittest.TestCase):

    def setUp(self):
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.srv.seen, self.srv.fail, self.srv.fail_code, self.srv.delay = [], 0, 503, 0
        self.srv.bodies, self.srv.etags, self.srv.conditional = {"/a.m3u": BODY}, True, True
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: shutil.rmtree(self.tmp, ignore_errors=True))
        self.sources(["a"])
        self.candidates = self.tmp / "out" / "cameroun.json"
        self.state = self.tmp / "out" / ".sync"
        for patch in (mock.patch.object(ic, "BACKOFF_S", 0), mock.patch.object(ic, "FETCH_TIMEOUT_S", 2)):
            patch.start()
            self.addCleanup(patch.stop)

    def sources(self, names):
        config = json.loads((TOOL / "config.json").read_text(encoding="utf-8"))
        port = self.srv.server_address[1]
        config.update({
            "outputDir": "out", "schema": str(SCHEMA), "publishedCatalogue": "absent.json",
            "selections": {"cameroun": {"description": "test", "countries": ["CM"]}},
            "sources": [{"id": n, "format": "m3u", "url": f"http://127.0.0.1:{port}/{n}.m3u", "label": n}
                        for n in names],
        })
        self.config = self.tmp / "config.json"
        self.config.write_text(json.dumps(config), encoding="utf-8")

    def sync(self, apply=True):
        out = io.StringIO()
        code = ic.run(self.config, [], apply, None, out=out, report_path=self.tmp / "sync-report.json")
        return code, out.getvalue()

    def report(self):
        return json.loads((self.tmp / "sync-report.json").read_text(encoding="utf-8"))

    def mtimes(self):
        return {p: p.stat().st_mtime_ns for p in (self.tmp / "out").rglob("*")}

    def test_etag_puis_304_sans_aucune_ecriture(self):
        code, out = self.sync()
        self.assertEqual(code, 0)
        self.assertIn("source a : modifiée", out)
        self.assertTrue(self.candidates.exists())
        self.assertEqual((self.state / "a.m3u").read_bytes(), BODY)
        before = self.mtimes()
        code, out = self.sync()
        self.assertIn("source a : inchangée (304)", out)
        self.assertIn("Aucune source modifiée", out)
        self.assertIsNotNone(self.srv.seen[-1]["If-None-Match"])
        self.assertEqual(before, self.mtimes())  # second passage convergé : zéro écriture
        self.assertEqual(self.report()["sources"][0]["http"], 304)

    def test_last_modified_sans_etag(self):
        self.srv.etags = False
        self.sync()
        code, out = self.sync()
        self.assertEqual(self.srv.seen[-1]["If-Modified-Since"], LAST_MODIFIED)
        self.assertIn("inchangée (304)", out)

    def test_empreinte_quand_le_serveur_ignore_les_validateurs(self):
        self.srv.conditional = False
        self.sync()
        before = self.mtimes()
        code, out = self.sync()
        self.assertIn("inchangée (empreinte)", out)
        self.assertFalse(self.report()["sources"][0]["changed"])
        self.assertEqual(before, self.mtimes())

    def test_source_modifiee_seule_retraitee(self):
        self.sources(["a", "b"])
        self.srv.bodies["/b.m3u"] = BODY
        self.sync()
        self.srv.bodies["/b.m3u"] = BODY + b"\n"
        code, out = self.sync()
        self.assertIn("source a : inchangée (304)", out)
        self.assertIn("source b : modifiée", out)
        self.assertEqual([s["changed"] for s in self.report()["sources"]], [False, True])

    def test_indisponible_conserve_le_dernier_instantane(self):
        self.sync()
        before = self.candidates.read_bytes()
        self.srv.fail = 99
        with mock.patch.object(ic.time, "sleep") as sleep:
            ic_backoff = mock.patch.object(ic, "BACKOFF_S", 2.0)
            with ic_backoff:
                code, out = self.sync()
        self.assertEqual(code, 0)
        self.assertIn("dernier instantané conservé", out)
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [2.0, 4.0])  # backoff exponentiel borné
        self.assertEqual(self.report()["sources"][0]["attempts"], ic.FETCH_RETRIES + 1)
        self.assertEqual(self.candidates.read_bytes(), before)

    def test_indisponible_sans_instantane_ne_reecrit_rien(self):
        self.srv.fail = 99
        code, out = self.sync()
        self.assertEqual(code, 1)
        self.assertIn("candidats conservés", out)
        self.assertFalse(self.candidates.exists())
        self.assertEqual(self.report()["sources"][0]["status"], "indisponible, aucun instantané")

    def test_erreur_client_sans_nouvelle_tentative(self):
        self.srv.fail, self.srv.fail_code = 99, 404
        self.sync()
        self.assertEqual(len(self.srv.seen), 1)
        self.assertEqual(self.report()["sources"][0]["error"], "HTTP 404")

    def test_reprise_apres_erreur_transitoire(self):
        self.srv.fail = 1
        code, out = self.sync()
        self.assertIn("modifiée", out)
        self.assertEqual(self.report()["sources"][0]["attempts"], 2)

    def test_liste_vide_traitee_comme_indisponible(self):
        self.sync()
        self.srv.bodies["/a.m3u"], self.srv.conditional = b"<html>maintenance</html>", False
        code, out = self.sync()
        self.assertIn("liste vide ou illisible", out)
        self.assertIn("dernier instantané conservé", out)
        self.assertEqual((self.state / "a.m3u").read_bytes(), BODY)

    def test_delai_depasse(self):
        self.srv.delay = 0.5
        with mock.patch.object(ic, "FETCH_TIMEOUT_S", 0.1):
            code, out = self.sync()
        self.assertEqual(code, 1)
        self.assertEqual(self.report()["sources"][0]["attempts"], ic.FETCH_RETRIES + 1)

    def test_plan_n_ecrit_ni_etat_ni_rapport(self):
        code, out = self.sync(apply=False)
        self.assertIn("modifiée", out)
        self.assertFalse((self.tmp / "out").exists())
        self.assertFalse((self.tmp / "sync-report.json").exists())

    def test_concurrence_bornee(self):
        names = [f"s{i}" for i in range(6)]
        for n in names:
            self.srv.bodies[f"/{n}.m3u"] = BODY
        self.sources(names)
        self.srv.delay = 0.2
        started = time.monotonic()
        with mock.patch.object(ic, "MAX_WORKERS", 3):
            self.sync()
        elapsed = time.monotonic() - started
        self.assertEqual(len(self.report()["sources"]), 6)
        self.assertGreaterEqual(elapsed, 0.4)  # 6 sources, 3 à la fois : deux vagues au moins
        self.assertLess(elapsed, 1.1)  # mais pas l'une après l'autre (1,2 s)


if __name__ == "__main__":
    unittest.main()
