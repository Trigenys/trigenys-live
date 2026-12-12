"""Qualification des flux à l'import (ADR-006) : états, concurrence bornée, mémoire à validité, retrait ciblé."""
from __future__ import annotations

import datetime as dt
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

from test_release import Release, ch
from test_rights import data

import qualify
import rights

M3U = b"#EXTM3U\n#EXT-X-VERSION:3\n"
NOW = dt.datetime(2027, 6, 15, 12, 0, tzinfo=dt.timezone.utc)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        srv = self.server
        with srv.lock:
            srv.inflight += 1
            srv.peak = max(srv.peak, srv.inflight)
            over = srv.limit is not None and srv.inflight > srv.limit
            srv.hits.append(self.path)
        try:
            if srv.delay:
                time.sleep(srv.delay)
            status, ctype, body = (429, "text/plain", b"") if over else srv.routes.get(
                self.path, (404, "text/plain", b""))
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:
            pass
        finally:
            with srv.lock:
                srv.inflight -= 1


ROUTES = {
    "/ok.m3u8": (200, "application/vnd.apple.mpegurl", M3U),
    "/ok-sans-type.m3u8": (200, "application/octet-stream", M3U),
    "/vide.m3u8": (200, "application/vnd.apple.mpegurl", b"pas une liste"),
    "/page": (200, "text/html; charset=utf-8", b"<html></html>"),
    "/gone.m3u8": (410, "text/plain", b""),
    "/busy.m3u8": (503, "text/plain", b""),
    "/limit.m3u8": (429, "text/plain", b""),
    "/geo.m3u8": (451, "text/plain", b""),
    "/forbidden.m3u8": (403, "text/plain", b""),
    "/auth.m3u8": (401, "text/plain", b""),
}


class Server:
    def __init__(self, routes=None, delay=0.0, limit=None):
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.srv.daemon_threads = True
        self.srv.routes, self.srv.delay, self.srv.limit = routes or ROUTES, delay, limit
        self.srv.lock, self.srv.inflight, self.srv.peak, self.srv.hits = threading.Lock(), 0, 0, []
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.srv.server_address[1]}"

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()


class States(unittest.TestCase):

    def setUp(self):
        self.s = Server()
        self.addCleanup(self.s.close)

    def state(self, path):
        return qualify.probe(self.s.base + path)

    def test_etats_par_reponse(self):
        expected = {"/ok.m3u8": "ok", "/ok-sans-type.m3u8": "ok", "/vide.m3u8": "incompatible",
                    "/page": "incompatible", "/gone.m3u8": "dead", "/busy.m3u8": "transient",
                    "/limit.m3u8": "transient", "/geo.m3u8": "geo", "/forbidden.m3u8": "geo",
                    "/auth.m3u8": "auth", "/absent": "dead"}
        self.assertEqual({p: self.state(p) for p in expected}, expected)

    def test_delai_depasse_et_connexion_refusee_sont_transitoires(self):
        with mock.patch.object(qualify, "TIMEOUT_S", 0.3):
            slow = Server(delay=1.0)
            self.addCleanup(slow.close)
            self.assertEqual(qualify.probe(slow.base + "/ok.m3u8"), "transient")
        port = self.s.srv.server_address[1]
        self.s.close()
        self.assertEqual(qualify.probe(f"http://127.0.0.1:{port}/ok.m3u8"), "transient")

    def test_pas_de_lecture_illimitee(self):
        big = Server({"/big.m3u8": (200, "application/vnd.apple.mpegurl", M3U + b"x" * 500_000)})
        self.addCleanup(big.close)
        self.assertEqual(qualify.probe(big.base + "/big.m3u8"), "ok")


class Pool(unittest.TestCase):

    def test_limites_globale_et_par_origine_sans_429(self):
        # le serveur répond 429 au-delà de 4 requêtes simultanées, comme le mock du banc
        a, b = Server(delay=0.05, limit=4), Server(delay=0.05, limit=4)
        self.addCleanup(a.close)
        self.addCleanup(b.close)
        for srv in (a, b):
            srv.srv.routes = {f"/{i}.m3u8": (200, "application/vnd.apple.mpegurl", M3U) for i in range(40)}
        urls = [f"{s.base}/{i}.m3u8" for i in range(40) for s in (a, b)]
        states = qualify.run_pool(urls)
        self.assertEqual(set(states.values()), {"ok"})
        self.assertLessEqual(a.srv.peak, qualify.PER_ORIGIN_LIMIT)
        self.assertLessEqual(b.srv.peak, qualify.PER_ORIGIN_LIMIT)
        self.assertGreater(a.srv.peak, 1)  # le parallélisme existe bel et bien

    def test_limite_globale(self):
        live, peak, lock = 0, 0, threading.Lock()

        def check(url):
            nonlocal live, peak
            with lock:
                live += 1
                peak = max(peak, live)
            time.sleep(0.02)
            with lock:
                live -= 1
            return "ok"

        qualify.run_pool([f"https://h{i}.example/x.m3u8" for i in range(60)], check, global_limit=8)
        self.assertLessEqual(peak, 8)
        self.assertGreater(peak, 4)

    def test_une_verification_qui_plante_est_transitoire(self):
        def check(url):
            raise RuntimeError("boom")
        self.assertEqual(qualify.run_pool(["https://h.example/x.m3u8"], check), {"https://h.example/x.m3u8": "transient"})


class Store(unittest.TestCase):

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: shutil.rmtree(self.tmp, ignore_errors=True))
        self.path = self.tmp / "health.json"
        self.urls = [f"https://h{i}.example/x.m3u8" for i in range(4)]
        self.public = {"channels": [{"id": f"c{i}", "streams": [{"url": u, "type": "hls"}]}
                                    for i, u in enumerate(self.urls)]}
        self.calls = []

    def check(self, url):
        self.calls.append(url)
        return ["ok", "dead", "transient", "incompatible"][self.urls.index(url)]

    def run_q(self, now=NOW, apply=True):
        return qualify.qualify(self.public, self.path, apply, io.StringIO(), now, self.check)

    def test_plan_sans_appel_ni_ecriture(self):
        report = self.run_q(apply=False)
        self.assertEqual((self.calls, self.path.exists(), report["checked"]), ([], False, 0))

    def test_observations_a_validite_et_rechargement_incremental(self):
        self.run_q()
        self.assertEqual(len(self.calls), 4)
        self.run_q(NOW + dt.timedelta(minutes=30))
        self.assertEqual(len(self.calls), 4)  # tout est encore valide
        self.run_q(NOW + dt.timedelta(hours=2))  # seul `transient` (1 h) a expiré
        self.assertEqual(self.calls[4:], [self.urls[2]])
        self.run_q(NOW + dt.timedelta(hours=30))  # ok et dead (24 h) ont expiré, incompatible (7 j) non
        self.assertEqual(sorted(self.calls[5:]), sorted(self.urls[:3]))

    def test_memoire_sans_url_et_purgee(self):
        self.run_q()
        text = self.path.read_text(encoding="utf-8")
        self.assertNotIn("example", text)
        self.public["channels"] = self.public["channels"][:2]
        self.run_q(NOW + dt.timedelta(minutes=1))
        self.assertEqual(len(json.loads(self.path.read_text(encoding="utf-8"))["observations"]), 2)

    def test_retrait_seulement_mort_ou_incompatible_et_valide(self):
        self.run_q()
        kept, dropped = qualify.drop_unplayable(self.public, self.path, NOW + dt.timedelta(minutes=1))
        self.assertEqual([c["id"] for c in kept["channels"]], ["c0", "c2"])  # ok et transient restent
        self.assertEqual(len(dropped), 2)
        kept, dropped = qualify.drop_unplayable(self.public, self.path, NOW + dt.timedelta(hours=30))
        self.assertEqual(len(dropped), 1)  # dead a expiré : sans observation valide, on ne retire pas
        self.assertEqual(qualify.drop_unplayable(self.public, self.tmp / "absent.json", NOW)[1], [])

    def test_geo_et_auth_ne_retirent_jamais(self):
        self.check = lambda url: "geo" if url == self.urls[0] else "auth"
        self.run_q()
        self.assertEqual(qualify.drop_unplayable(self.public, self.path, NOW)[1], [])

    def test_memoire_illisible_ou_alteree_ne_retire_rien(self):
        for text in ("{pas du json", '{"observations": 3}', '{"observations": {"x": {"state": "dead", "at": "?"}}}'):
            self.path.write_text(text, encoding="utf-8")
            self.assertEqual(qualify.drop_unplayable(self.public, self.path, NOW)[1], [])


class Cli(Release):
    """qualify et release --health, branchés sur le registre des droits."""

    def setUp(self):
        super().setUp()
        self.store = self.tmp / "health.json"
        cfg = json.loads(self.config.read_text(encoding="utf-8"))
        cfg["rights"]["health"] = {"store": str(self.store)}
        self.config.write_text(json.dumps(cfg), encoding="utf-8")
        chans = [ch(c, "info") for c in CHANNELS_]
        for i, c in enumerate(chans):
            c["streams"][0]["url"] = f"https://h{i}.prov-a.example/live.m3u8"
        self.snapshot.write_text(json.dumps({"schemaVersion": 1, "demo": False, "notice": "n", "channels": chans}),
                                 encoding="utf-8")
        self.grant(*CHANNELS_)

    def qualify_cmd(self, *extra):
        out = io.StringIO()
        code = rights.main(["--config", str(self.config), "qualify", str(self.snapshot), "--monetization", "free",
                            "--date", "2027-06-15", *extra], out=out)
        return code, out.getvalue()

    def test_plan_ne_contacte_personne(self):
        with mock.patch.object(qualify, "probe", side_effect=AssertionError("appel réseau")):
            code, out = self.qualify_cmd()
        self.assertEqual(code, 0)
        self.assertIn("3 à vérifier", out)
        self.assertFalse(self.store.exists())

    def test_sans_droit_aucun_appel(self):
        self.registry.write_text(json.dumps(data()), encoding="utf-8")
        with mock.patch.object(qualify, "probe", side_effect=AssertionError("appel réseau")):
            code, out = self.qualify_cmd("--apply")
        self.assertEqual(code, 0)
        self.assertIn("0 flux autorisés", out)

    def test_qualify_puis_release_ecarte_les_morts(self):
        verdict = {"https://h0.prov-a.example/live.m3u8": "ok", "https://h1.prov-a.example/live.m3u8": "dead",
                   "https://h2.prov-a.example/live.m3u8": "transient"}
        report = self.tmp / "q.json"
        with mock.patch.object(qualify, "probe", side_effect=verdict.__getitem__):
            code, out = self.qualify_cmd("--apply", "--report", str(report))
        self.assertEqual(code, 0, out)
        self.assertEqual(json.loads(report.read_text(encoding="utf-8"))["states"], {"ok": 1, "dead": 1, "transient": 1})
        code, out = self.run_release(True, None, "--health")
        self.assertEqual(code, 0, out)
        self.assertIn("1 flux écartés", out)
        self.assertEqual(self.published(self.pointer()["version"]), {"alpha-cm", "gamma-cm"})

    def test_release_sans_health_ne_filtre_pas(self):
        self.store.write_text(json.dumps({"observations": {}}), encoding="utf-8")
        code, out = self.run_release(True)
        self.assertEqual(self.published(self.pointer()["version"]), set(CHANNELS_))

    def test_health_sans_configuration_refuse(self):
        cfg = json.loads(self.config.read_text(encoding="utf-8"))
        del cfg["rights"]["health"]
        self.config.write_text(json.dumps(cfg), encoding="utf-8")
        code, out = self.run_release(True, None, "--health")
        self.assertEqual(code, 2)
        self.assertFalse(self.root.exists() and (self.root / "current.json").exists())


CHANNELS_ = ("alpha-cm", "beta-cm", "gamma-cm")
for _name in [n for n in dir(Release) if n.startswith("test_") and n not in vars(Cli)]:
    setattr(Cli, _name, None)  # on réutilise l'outillage de Release, pas ses tests

if __name__ == "__main__":
    unittest.main()
