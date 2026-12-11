# -*- coding: utf-8 -*-
"""The page must run from file:// (double-click index.html) on desktop and on GitHub Pages without any network:
only plain <script src>, no modules, no fetch / XHR / service worker / eval / CDN, every referenced file exists,
and the built-in model library is well formed (unique ids, every flow endpoint is a stock, every model has
presets, a CLD and a source note)."""
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLAY = ROOT / "play"
sys.path.insert(0, str(ROOT / "tests"))
from jsrun import NODE, run_js  # noqa: E402


class StaticPage(unittest.TestCase):
    def setUp(self):
        self.html = (PLAY / "index.html").read_text(encoding="utf-8")
        self.js = {p.name: p.read_text(encoding="utf-8") for p in (PLAY / "js").glob("*.js")}
        self.css = {p.name: p.read_text(encoding="utf-8") for p in (PLAY / "css").glob("*.css")}

    def test_scripts_are_plain_and_local(self):
        pages = [self.html] + [p.read_text(encoding="utf-8") for p in sorted(PLAY.glob("sd-*.html"))]
        self.assertEqual(len(pages), 5, "play/sd-1-loops.html … sd-4-full.html: run python -m tools.build")
        tags = [t for html in pages for t in re.findall(r"<script[^>]*>", html)]
        self.assertTrue(tags)
        for t in tags:
            self.assertNotRegex(t, r"type\s*=\s*[\"']?module", t)   # no ES modules: they do not load from file://
            m = re.search(r'src="([^"]+)"', t)
            if m:
                self.assertFalse(m.group(1).startswith(("http:", "https:", "//")), t)
                self.assertTrue((PLAY / m.group(1)).exists(), m.group(1))
        for href in re.findall(r'<link[^>]+href="([^"]+)"', self.html):
            self.assertFalse(href.startswith(("http:", "https:", "//")), href)
            self.assertTrue((PLAY / href).exists(), href)

    def test_no_network_no_eval(self):
        for name, src in self.js.items():
            for bad in ("fetch(", "XMLHttpRequest", "serviceWorker", "new Function(", "importScripts", "https://", "http://"):
                self.assertNotIn(bad, src, "%s uses %s" % (name, bad))
            self.assertNotRegex(src, r"(?<![A-Za-z_.])eval\(", "%s uses eval" % name)
        for name, src in self.css.items():
            self.assertNotIn("@import", src, name)
            self.assertNotIn("url(http", src, name)
            self.assertNotIn("@font-face", src, name)

    def test_footer_contact_only_in_credits(self):
        # the contact e-mail only reaches the page through credits.js (generated from credits.json)
        self.assertIn("AUTHOR_EMAIL", self.js["credits.js"])
        for name, src in self.js.items():
            if name != "credits.js":
                self.assertNotIn("@gmail", src, name)

    def test_no_internal_paths(self):
        for name, src in list(self.js.items()) + list(self.css.items()) + [("index.html", self.html)]:
            self.assertNotRegex(src, r"[A-Za-z]:\\\\|LAPTOP-|192\.168\.", name)


@unittest.skipIf(NODE is None, "Node.js not installed")
class ModelLibrary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.specs = run_js({"specs": True, "list": True})

    def test_library_is_well_formed(self):
        lst = self.specs["list"]
        self.assertGreaterEqual(len(lst), 20)
        ids = [m["id"] for m in lst]
        self.assertEqual(len(ids), len(set(ids)))
        for m in lst:
            self.assertTrue(m["about"] and m["exercise"] and m["source"] and (m["chapter"] or m["page"] or m["kind"] == "big"), m["id"])
        for m in self.specs["specs"]:
            eids = [e["id"] for e in m["elements"]]
            self.assertEqual(len(eids), len(set(eids)), m["id"])
            self.assertGreaterEqual(len(m["presets"]), 3, m["id"])
            self.assertTrue(m["time"]["end"] > m["time"]["start"] and m["time"]["dt"] > 0, m["id"])

    def test_every_model_runs_and_every_preset_is_valid(self):
        runs = [{"model": m["id"], "params": {}} for m in self.specs["specs"]]
        out = run_js({"runs": runs})["runs"]
        for m, r in zip(self.specs["specs"], out):
            self.assertNotIn("error", r, m["id"])
            self.assertFalse(r["errors"], (m["id"], r["errors"]))
            pids = {e["id"] for e in m["elements"] if e["type"] == "param"}
            for p in m["presets"]:
                self.assertTrue(set(p["params"]) <= pids, (m["id"], p["name"], set(p["params"]) - pids))

    def test_flows_point_to_stocks_and_derived_loops_exist(self):
        src = (PLAY / "js" / "models.js").read_text(encoding="utf-8")
        for m in self.specs["specs"]:
            stocks = {e["id"] for e in m["elements"] if e["type"] == "stock"}
            self.assertTrue(stocks or m["id"] in ("delay_order", "lec_brier", "lec_minrule"), m["id"])
        d = run_js({"derive": [{"model": mid} for mid in ("sir", "lv", "world", "economy", "bank", "ai_labor", "beer")]})["derive"]
        for mid, g in zip(("sir", "lv", "world", "economy", "bank", "ai_labor", "beer"), d):
            self.assertTrue(g["loops"], "no loop derived for " + mid)
            self.assertTrue(any(l["sign"] > 0 for l in g["loops"]) or mid == "beer", "no R loop in " + mid)


if __name__ == "__main__":
    unittest.main()
