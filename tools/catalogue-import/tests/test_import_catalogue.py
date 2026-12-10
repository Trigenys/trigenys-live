"""Tests de l'import de chaînes candidates. Lancer : python -m unittest discover -s tools/catalogue-import/tests"""
from __future__ import annotations

import io
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOL = HERE.parent
REPO = TOOL.parent.parent
sys.path.insert(0, str(TOOL))

import import_catalogue as ic  # noqa: E402

FIXTURE = HERE / "fixture.m3u"
SCHEMA = REPO / "android" / "data" / "schema" / "channels.schema.json"
MAPPINGS = json.loads((TOOL / "config.json").read_text(encoding="utf-8"))["mappings"]
SOURCE = {"id": "fixture", "label": "fixture"}


def entries():
    return [(SOURCE, e) for e in ic.parse_m3u(FIXTURE.read_text(encoding="utf-8"))]


def build(selection, published=frozenset()):
    return ic.build(entries(), selection, MAPPINGS, set(published))


class ParseTest(unittest.TestCase):
    def test_reads_attributes_title_url_and_vlc_options(self):
        parsed = ic.parse_m3u(FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual(len(parsed), 10)
        first = parsed[0]
        self.assertEqual(first.attrs["tvg-id"], "CRTVNews.cm")
        self.assertEqual(first.title, "CRTV News (1080p)")
        self.assertEqual(first.url, "https://example.invalid/crtv/news.m3u8")
        referer = next(e for e in parsed if e.attrs["tvg-id"] == "RefererTV.cm")
        self.assertEqual(referer.options, {"http-referrer": "https://example.invalid/"})


class NormaliseTest(unittest.TestCase):
    def test_channel_id_drops_feed_and_is_schema_safe(self):
        parsed = ic.parse_m3u(FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual(ic.channel_id(parsed[0]), "crtv-news-cm")
        self.assertEqual(ic.channel_id(parsed[1]), "crtv-news-cm")

    def test_monogram_and_colour_are_deterministic(self):
        self.assertEqual(ic.monogram("CRTV News"), "CRT")
        self.assertEqual(ic.monogram("Tlnovelas Mexico"), "TM")
        self.assertEqual(ic.color_for("crtv-news-cm"), ic.color_for("crtv-news-cm"))

    def test_uk_becomes_gb_and_languages_are_mapped(self):
        bbc = next(e for _, e in entries() if e.attrs["tvg-id"] == "BBCDrama.uk")
        self.assertEqual(ic.country_of(bbc, MAPPINGS), "GB")
        crtv = entries()[0][1]
        self.assertEqual(ic.languages_of(crtv, MAPPINGS), ["fr", "en"])


class BuildTest(unittest.TestCase):
    def test_country_selection_merges_feeds_and_reports_skips(self):
        result = build({"countries": ["CM"]}, published={"sport-direct-cm"})
        self.assertEqual([c["id"] for c in result.channels], ["cam10-tv-cm", "crtv-news-cm"])
        cam10, crtv = result.channels
        self.assertEqual(len(crtv["streams"]), 2)
        self.assertFalse(crtv["active"])
        self.assertEqual(crtv["genres"], ["info"])
        self.assertEqual(cam10["genres"], ["generaliste"])
        self.assertEqual(result.skipped["flux en http (refusé par le schéma)"], 1)
        self.assertEqual(result.skipped["flux qui exige des en-têtes (referrer, user-agent)"], 1)
        self.assertEqual(result.skipped["déjà dans le catalogue publié"], 1)
        self.assertEqual(result.unclassified, [])

    def test_category_without_genre_is_listed_for_manual_review(self):
        result = build({"countries": ["MX"]})
        self.assertEqual(result.channels, [])
        self.assertEqual(result.skipped["catégorie sans genre Trigenys"], 1)
        self.assertEqual(result.unclassified, ["Tlnovelas Mexico (Undefined)"])

    def test_name_selection_forces_genre(self):
        result = build({"nameMatches": "novela|drama", "genres": ["series"]})
        # L'identifiant suit le tvg-id amont (.uk), stable même si le mapping des pays change.
        self.assertEqual([c["id"] for c in result.channels], ["bbc-drama-uk", "tlnovelas-mexico-mx"])
        self.assertEqual(result.channels[0]["country"], "GB")
        self.assertTrue(all(c["genres"] == ["series"] for c in result.channels))

    def test_animes_selection_matches_whole_words_only(self):
        pattern = json.loads((TOOL / "config.json").read_text(encoding="utf-8"))["selections"]["animes"]["nameMatches"]
        for name in ("Crunchyroll", "Pluto TV Anime", "MAX Anime (1080p)", "Mangas (720p)", "Animax Asia"):
            self.assertRegex(name, re.compile(pattern, re.I))
        for name in ("Mangalmay TV", "Animal Planet", "Animation Station"):
            self.assertNotRegex(name, re.compile(pattern, re.I))

    def test_non_hls_and_missing_language_are_skipped(self):
        uk = build({"countries": ["GB"]})
        self.assertEqual(uk.skipped["flux non HLS"], 1)
        fr = build({"countries": ["FR"]})
        self.assertEqual(fr.skipped["langue absente"], 1)

    @unittest.skipUnless(__import__("importlib").util.find_spec("jsonschema"), "jsonschema absent")
    def test_output_is_valid_against_catalogue_schema(self):
        import jsonschema
        schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
        for selection in ({"countries": ["CM"]}, {"nameMatches": "novela|drama", "genres": ["series"]}):
            text = ic.render("t", selection, build(selection), "schema.json", [SOURCE])
            jsonschema.validate(json.loads(text), schema)


class RunTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        config = json.loads((TOOL / "config.json").read_text(encoding="utf-8"))
        config.update({
            "outputDir": "out",
            "schema": str(SCHEMA),
            "publishedCatalogue": "absent.json",
            "selections": {"cameroun": {"description": "test", "countries": ["CM"]}},
        })
        self.config = self.tmp / "config.json"
        self.config.write_text(json.dumps(config), encoding="utf-8")
        self.target = self.tmp / "out" / "cameroun.json"

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_tool(self, apply):
        out = io.StringIO()
        code = ic.run(self.config, [], apply, FIXTURE, out=out)
        return code, out.getvalue()

    def test_plan_writes_nothing(self):
        code, out = self.run_tool(apply=False)
        self.assertEqual(code, 0)
        self.assertIn("serait créé", out)
        self.assertFalse(self.target.exists())

    def test_second_apply_is_a_no_op(self):
        self.run_tool(apply=True)
        first = self.target.read_bytes()
        mtime = self.target.stat().st_mtime_ns
        _, out = self.run_tool(apply=True)
        self.assertIn("inchangé", out)
        self.assertIn("+0 -0 ~0", out)
        self.assertEqual(self.target.read_bytes(), first)
        self.assertEqual(self.target.stat().st_mtime_ns, mtime)

    def test_unknown_selection_is_an_error(self):
        out = io.StringIO()
        self.assertEqual(ic.run(self.config, ["mars"], False, FIXTURE, out=out), 2)
        self.assertIn("Sélection inconnue", out.getvalue())


if __name__ == "__main__":
    unittest.main()
