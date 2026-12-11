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

KINDS = {"fig", "case", "arch", "answer", "big"}
BIG = ["big_master", "big_grad"]
ARCHETYPES = ["arc_limits", "arc_shifting", "arc_fixes", "arc_commons", "arc_success", "arc_eroding", "arc_escalation", "arc_underinvest"]


@unittest.skipIf(NODE is None, "Node.js not installed")
class LectureLibrary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = run_js({"full": True, "catalog": True})
        cls.models = out["full"]
        cls.byid = {m["id"]: m for m in cls.models}
        cls.lec = [m for m in cls.models if m.get("page") or m.get("kind") == "big"]
        cls.catalog = out["catalog"]

    def test_cases_are_complete(self):
        self.assertGreaterEqual(len(self.lec), 30)
        for m in self.lec:
            self.assertIn(m["kind"], KINDS, m["id"])
            big = m["kind"] == "big"
            self.assertTrue(m["source"].startswith("扩展" if big else "讲义第"), m["id"])
            xmax, ymax = (1700, 1200) if big else (1000, 560)          # the large cases use a larger board
            for e in m["elements"]:
                self.assertTrue(isinstance(e.get("x"), (int, float)) and isinstance(e.get("y"), (int, float)), (m["id"], e["id"]))
                self.assertTrue(0 <= e["x"] <= xmax and 0 <= e["y"] <= ymax, (m["id"], e["id"]))
                self.assertTrue(e.get("name"), (m["id"], e["id"]))
            nodes = {n["id"] for n in m["cld"]["nodes"]}
            self.assertGreaterEqual(len(nodes), 2, m["id"])
            for e in m["cld"]["edges"]:
                self.assertTrue(e["from"] in nodes and e["to"] in nodes and e["sign"] in (1, -1), (m["id"], e))
            for n in m["cld"]["nodes"]:
                self.assertTrue(0 <= n["x"] <= xmax and 0 <= n["y"] <= ymax, (m["id"], n["id"]))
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
        picks = [m for m in self.lec if m["id"] in ("lec_pig", "lec_bass", "arc_commons", "lec_rework", "lec_shower", "lec_brier", "ans_oai", "big_master", "lec_minrule")]
        self.assertEqual(len(picks), 9)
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
        # 木桶短板：四项是 1、第五项是 0 时，平均 0.8，最小值 0
        r = run("lec_minrule", {}, ["avg", "task"])
        self.assertAlmostEqual(r["series"]["avg"][0], 0.8)
        self.assertEqual(r["series"]["task"][0], 0)

    def test_large_cases(self):
        """The two large out-of-class cases: big enough, annotated, and telling the stories their text claims."""
        def run(mid, preset, only):
            return run_js({"runs": [{"model": mid, "params": self.byid[mid]["presets"][preset]["params"], "only": only}]})["runs"][0]["series"]
        for mid in BIG:
            m = self.byid[mid]
            self.assertEqual(m["kind"], "big")
            self.assertGreaterEqual(len(m["elements"]), 40, mid)
            self.assertGreaterEqual(len([e for e in m["elements"] if e["type"] == "stock"]), 7, mid)
            self.assertGreaterEqual(len(m["cld"]["edges"]), 30, mid)
            self.assertGreaterEqual(len(m["cld"].get("notes", [])), 7, mid)
            self.assertGreaterEqual(len(m["presets"]), 8, mid)
            self.assertGreaterEqual(len(m["tips"]), 5, mid)
        # 师徒：倾囊相授 > 传统 > 留一手（师傅一辈子的累计收入）；倾囊相授才有青出于蓝；留一手情分最薄
        base, hide, give = (run("big_master", i, ["Cum", "legacy", "Trust"]) for i in (0, 1, 2))
        self.assertGreater(give["Cum"][-1], base["Cum"][-1] * 1.3)
        self.assertGreater(base["Cum"][-1], hide["Cum"][-1] * 1.1)
        self.assertGreater(give["legacy"][-1], 100)
        self.assertLess(hide["legacy"][-1], give["legacy"][-1])
        self.assertLess(hide["Trust"][-1], 20)
        lazy = run("big_master", 5, ["legacy"])
        self.assertLess(lazy["legacy"][-1], 80)
        # 大学生就业：基准下越来越挤；没有 AI 冲击或打组合拳都明显缓解；只放宽经验要求不增加岗位
        crowd = lambda i: run("big_grad", i, ["crowd"])["crowd"]
        b, noai, combo = crowd(0), crowd(1), crowd(7)
        mid_i = len(b) // 2
        self.assertGreater(b[mid_i], b[0] * 2)
        self.assertLess(noai[mid_i], b[mid_i] / 2)
        self.assertLess(combo[mid_i], b[mid_i] * 0.6)
        self.assertEqual(run("big_grad", 0, ["Jun"])["Jun"][-1], run("big_grad", 3, ["Jun"])["Jun"][-1])


class SingleFile(unittest.TestCase):
    def test_module_files_are_current_and_self_contained(self):
        from tools import build
        mods = (build.PLAY / "js" / "modules.js").read_text(encoding="utf-8")
        for key, name, _, reader in build.MODULES:
            self.assertIn("file: '%s'" % name, mods, name)
            page, one = build.PLAY / name, build.OFFLINE / name
            self.assertTrue(page.exists() and one.exists(), "run: python -m tools.build")
            self.assertEqual(page.read_text(encoding="utf-8"), build.module_html(key), "play/%s is stale: run python -m tools.build" % name)
            html = one.read_text(encoding="utf-8")
            self.assertEqual(html, build.single_html(key), "offline/%s is stale: run python -m tools.build" % name)
            self.assertNotRegex(html, r'<script[^>]+src=|<link[^>]+href=|url\(http|@import')
            self.assertNotRegex(html, r"https?://(?!www\.w3\.org)")
            self.assertEqual(len(re.findall(r"</script>", html)), 1 + len(re.findall(r"<script src=", build.module_html(key))))
            self.assertIn('data-module="%s"' % key, html)
            for must in ("SDModels", "SDLessons", "SDL_MODULES", "lec_pig", "data-theme=light", "sd-lab-model", "side-list"):
                self.assertIn(must, html, name)
            self.assertEqual("root.HANDOUT_QA =" in html and "root.Reader =" in html, reader, name)
        self.assertEqual(sorted(p.name for p in build.OFFLINE.glob("*.html")), sorted(n for _, n, _, _ in build.MODULES))


if __name__ == "__main__":
    unittest.main()
