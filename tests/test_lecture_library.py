# -*- coding: utf-8 -*-
"""The handout case library (play/js/lecture.js): every case is complete (diagram positions, CLD, presets, text),
every preset runs to finite numbers, the catalogue only points at models that exist, every handout question has an
answer, a model saved as JSON and loaded again reproduces the same numbers and the same picture, and the committed
single-file build is up to date and self-contained."""
import json
import math
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT))
from jsrun import NODE, run_js  # noqa: E402

KINDS = {"fig", "case", "arch", "answer"}
ARCHETYPES = ["arc_limits", "arc_shifting", "arc_fixes", "arc_commons", "arc_success", "arc_eroding", "arc_escalation", "arc_underinvest"]


@unittest.skipIf(NODE is None, "Node.js not installed")
class LectureLibrary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = run_js({"full": True, "catalog": True})
        cls.models = out["full"]
        cls.byid = {m["id"]: m for m in cls.models}
        cls.lec = [m for m in cls.models if m.get("page")]
        cls.catalog = out["catalog"]

    def test_cases_are_complete(self):
        self.assertGreaterEqual(len(self.lec), 30)
        for m in self.lec:
            self.assertIn(m["kind"], KINDS, m["id"])
            self.assertTrue(m["source"].startswith("讲义第"), m["id"])
            for e in m["elements"]:
                self.assertTrue(isinstance(e.get("x"), (int, float)) and isinstance(e.get("y"), (int, float)), (m["id"], e["id"]))
                self.assertTrue(0 <= e["x"] <= 1000 and 0 <= e["y"] <= 560, (m["id"], e["id"]))
                self.assertTrue(e.get("name"), (m["id"], e["id"]))
            nodes = {n["id"] for n in m["cld"]["nodes"]}
            self.assertGreaterEqual(len(nodes), 2, m["id"])
            for e in m["cld"]["edges"]:
                self.assertTrue(e["from"] in nodes and e["to"] in nodes and e["sign"] in (1, -1), (m["id"], e))
            for n in m["cld"]["nodes"]:
                self.assertTrue(0 <= n["x"] <= 1000 and 0 <= n["y"] <= 560, (m["id"], n["id"]))
            eids = {e["id"] for e in m["elements"]}
            for sid in m["plots"]["series"]:
                self.assertIn(sid, eids, m["id"])
            if m.get("watch", {}).get("push"):
                self.assertIn(m["watch"]["push"], nodes, m["id"])

    def test_every_question_has_an_answer(self):
        with_q = [m for m in self.lec if m.get("q")]
        self.assertGreaterEqual(len(with_q), 8)
        for m in with_q:
            self.assertTrue(m.get("a") and all(len(t) > 20 for t in m["a"]), m["id"])
        for m in self.lec:
            if m["kind"] == "answer":
                self.assertTrue(m.get("q"), m["id"])
        for n in self.catalog["notes"]:
            self.assertTrue(n["q"] and n["a"])

    def test_all_eight_archetypes_are_drawn(self):
        for mid in ARCHETYPES:
            m = self.byid[mid]
            self.assertEqual(m["kind"], "arch")
            self.assertTrue(any(e["type"] == "stock" for e in m["elements"]), mid)
            self.assertGreaterEqual(len(m["cld"]["edges"]), 4, mid)

    def test_catalog_points_at_existing_models_and_covers_all_cases(self):
        seen = set()
        for part in self.catalog["catalog"]:
            for g in part["groups"]:
                self.assertTrue(g["items"], g["title"])
                for mid in g["items"]:
                    self.assertIn(mid, self.byid, g["title"])
                    seen.add(mid)
        for m in self.models:
            self.assertIn(m["id"], seen, "not in the catalogue: " + m["id"])

    def test_every_preset_runs_to_finite_numbers(self):
        runs, tags = [], []
        for m in self.lec:
            for p in m["presets"]:
                runs.append({"model": m["id"], "params": p["params"], "only": m["plots"]["series"]})
                tags.append((m["id"], p["name"]))
        for tag, r in zip(tags, run_js({"runs": runs})["runs"]):
            self.assertNotIn("error", r, tag)
            self.assertFalse(r["errors"], (tag, r["errors"]))
            for sid, vals in r["series"].items():
                self.assertTrue(all(v is not None and math.isfinite(v) and abs(v) < 1e9 for v in vals), (tag, sid))

    def test_json_roundtrip_reproduces_numbers_and_layout(self):
        picks = [m for m in self.lec if m["id"] in ("lec_pig", "lec_bass", "arc_commons", "lec_rework", "lec_shower", "lec_brier", "ans_oai")]
        self.assertEqual(len(picks), 7)
        saved = [json.loads(json.dumps(m, ensure_ascii=False)) for m in picks]          # what "下载 .json" writes
        for m in saved:
            m.pop("builtin", None)
        a = run_js({"runs": [{"model": m["id"], "params": {}} for m in picks]})["runs"]
        b = run_js({"runs": [{"model": m, "params": {}} for m in saved]})["runs"]
        for m, s, ra, rb in zip(picks, saved, a, b):
            self.assertEqual(ra["series"], rb["series"], m["id"])
            self.assertEqual([(e["id"], e["x"], e["y"]) for e in m["elements"]], [(e["id"], e["x"], e["y"]) for e in s["elements"]])
            self.assertEqual(m["cld"], s["cld"])

    def test_headline_behaviours(self):
        """A few of the stories the cases tell, checked on the numbers (so a later edit cannot silently break them)."""
        def run(mid, params, only):
            return run_js({"runs": [{"model": mid, "params": params, "only": only}]})["runs"][0]
        # 浴缸：进水每分钟减 0.2，水位仍在涨，直到进水 = 出水
        r = run("lec_bathtub", self.byid["lec_bathtub"]["presets"][1]["params"], None)
        stock = [e["id"] for e in self.byid["lec_bathtub"]["elements"] if e["type"] == "stock"][0]
        v = r["series"][stock]
        self.assertGreater(max(v), v[0] + 1)
        self.assertLess(v.index(max(v)), len(v) - 1)
        # 公地悲剧：不设配额鱼掉到一半以下；配额 60 稳在七成以上
        free = run("arc_commons", {"greed": 0.3, "quota": 0}, ["Fish"])["series"]["Fish"]
        capped = run("arc_commons", {"greed": 0.3, "quota": 60}, ["Fish"])["series"]["Fish"]
        self.assertLess(min(free), 500)
        self.assertGreater(min(capped), 700)
        # 裁员螺旋：不裁员的累计利润最高
        keep = run("lec_costcut", {"cutk": 0}, ["Cum"])["series"]["Cum"][-1]
        cut = run("lec_costcut", {"cutk": 1.5}, ["Cum"])["series"]["Cum"][-1]
        self.assertGreater(keep, cut * 1.3)
        # 返工循环：全部一次做对正好 10 个月，常见项目明显更晚
        ideal = run("lec_rework", {"q0": 1, "rush": 0}, ["Fin"])
        usual = run("lec_rework", {}, ["Fin"])
        t_done = lambda r: next(t for t, f in zip(r["t"], r["series"]["Fin"]) if f >= 990)
        self.assertLess(t_done(ideal), 10.5)
        self.assertGreater(t_done(usual), 14)
        # 库存：把在途的货算进去，库存的最低点更浅
        ig = run("lec_inventory", self.byid["lec_inventory"]["presets"][0]["params"], ["Inv"])["series"]["Inv"]
        ok = run("lec_inventory", self.byid["lec_inventory"]["presets"][1]["params"], ["Inv"])["series"]["Inv"]
        self.assertGreater(max(ig) - min(ig), (max(ok) - min(ok)) * 1.5)


class SingleFile(unittest.TestCase):
    def test_single_file_is_current_and_self_contained(self):
        from tools import build
        self.assertTrue(build.SINGLE.exists(), "run: python -m tools.build")
        html = build.SINGLE.read_text(encoding="utf-8")
        self.assertEqual(html, build.single_html(), "offline/system-dynamics-lab.html is stale: run python -m tools.build")
        self.assertNotRegex(html, r'<script[^>]+src=|<link[^>]+href=|url\(http|@import')
        self.assertNotRegex(html, r"https?://(?!www\.w3\.org)")
        self.assertEqual(len(re.findall(r"</script>", html)), 1 + len(re.findall(r"<script src=", (build.PLAY / "index.html").read_text(encoding="utf-8"))))
        for must in ("SDModels", "lec_pig", "arc_underinvest", "data-theme=light", "sd-lab-model"):
            self.assertIn(must, html)


if __name__ == "__main__":
    unittest.main()
