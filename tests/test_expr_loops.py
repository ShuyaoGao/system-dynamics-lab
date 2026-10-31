# -*- coding: utf-8 -*-
"""The expression language (play/js/expr.js) and the loop finder (play/js/loops.js), run through Node.

Expressions: precedence, right-associative power, comparisons, if/min/max/clip, time functions (step/pulse/ramp),
unicode operators, and the error messages for unknown names / bad syntax / wrong arity.
Loops: a 2-node R loop, a 3-node B loop, two overlapping loops, no loop, an undetermined edge.
Also checks the engine on tiny hand-written models: smooth(), delay3(), delayfixed(), a lookup table, an algebraic
cycle error, RK4 vs Euler accuracy, and a divergence report.
"""
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from jsrun import NODE, run_js  # noqa: E402


@unittest.skipIf(NODE is None, "Node.js not installed")
class ExprTests(unittest.TestCase):
    def ev(self, src, **vars):
        t = vars.pop("t", 0)
        r = run_js({"exprs": [{"src": src, "vars": vars, "t": t, "dt": 0.5}]})["exprs"][0]
        self.assertNotIn("error", r, "%s -> %s" % (src, r))
        return r["value"]

    def err(self, src, **vars):
        r = run_js({"exprs": [{"src": src, "vars": vars}]})["exprs"][0]
        self.assertIn("error", r, src)
        return r["error"]

    def test_arithmetic_and_precedence(self):
        self.assertEqual(self.ev("1 + 2 * 3"), 7)
        self.assertEqual(self.ev("(1 + 2) * 3"), 9)
        self.assertEqual(self.ev("2 ^ 3 ^ 2"), 512)
        self.assertEqual(self.ev("-2 ^ 2"), -4)
        self.assertEqual(self.ev("10 / 4"), 2.5)
        self.assertEqual(self.ev("3 × 4 ÷ 2 − 1"), 5)
        self.assertEqual(self.ev("a * (b - c)", a=2, b=5, c=1), 8)

    def test_comparison_and_logic(self):
        self.assertEqual(self.ev("3 > 2"), 1)
        self.assertEqual(self.ev("3 <= 2"), 0)
        self.assertEqual(self.ev("x == 4 && y != 1", x=4, y=2), 1)
        self.assertEqual(self.ev("x > 1 and y > 1 or 1", x=0, y=0), 1)
        self.assertEqual(self.ev("not (1 > 0)"), 0)
        self.assertEqual(self.ev("if(x > 2, 10, 20)", x=3), 10)
        self.assertEqual(self.ev("if(x > 2, 10, 20)", x=1), 20)

    def test_functions(self):
        self.assertEqual(self.ev("min(3, 1, 2)"), 1)
        self.assertEqual(self.ev("max(3, 1, 2)"), 3)
        self.assertEqual(self.ev("clip(5, 0, 1)"), 1)
        self.assertAlmostEqual(self.ev("exp(1)"), math.e, places=12)
        self.assertAlmostEqual(self.ev("ln(e)"), 1.0, places=12)
        self.assertAlmostEqual(self.ev("log10(1000)"), 3.0, places=12)
        self.assertAlmostEqual(self.ev("sqrt(2) ^ 2"), 2.0, places=12)
        self.assertAlmostEqual(self.ev("sigmoid(0)"), 0.5, places=12)
        self.assertEqual(self.ev("abs(-3) + floor(2.7) + ceil(2.1) + round(2.5)"), 3 + 2 + 3 + 3)
        self.assertAlmostEqual(self.ev("pi"), math.pi, places=12)

    def test_time_functions(self):
        self.assertEqual(self.ev("step(10, 5)", t=4), 0)
        self.assertEqual(self.ev("step(10, 5)", t=5), 10)
        self.assertEqual(self.ev("pulse(5, 2)", t=6.5), 1)
        self.assertEqual(self.ev("pulse(5, 2)", t=7), 0)
        self.assertEqual(self.ev("ramp(2, 5, 10)", t=7), 4)
        self.assertEqual(self.ev("ramp(2, 5, 10)", t=20), 10)
        self.assertEqual(self.ev("time * 2 + dt", t=3), 6.5)

    def test_errors(self):
        self.assertIn("不认识的变量", self.err("a + zzz", a=1))
        self.assertIn("方程没写完", self.err("1 +"))
        self.assertIn("不认识的函数", self.err("foo(1)"))
        self.assertIn("参数个数", self.err("if(1, 2)"))
        self.assertIn("方程是空的", self.err("   "))
        self.assertIn("只能用在模型方程里", self.err("smooth(1, 2)"))


def tiny(elements, time=None, params=None):
    model = {"id": "t", "name": "t", "time": time or {"start": 0, "end": 10, "dt": 0.1, "method": "euler"},
             "elements": elements, "cld": {"nodes": [], "edges": []}}
    return run_js({"runs": [{"model": model, "params": params or {}}]})["runs"][0]


@unittest.skipIf(NODE is None, "Node.js not installed")
class EngineTests(unittest.TestCase):
    def test_smooth_is_first_order(self):
        r = tiny([{"type": "aux", "id": "u", "name": "u", "eq": "step(1, 0)"}, {"type": "aux", "id": "s", "name": "s", "eq": "smooth(u, 2, 0)"},
                  {"type": "stock", "id": "x", "name": "x", "init": "0"}, {"type": "flow", "id": "f", "name": "f", "eq": "(u - x) / 2", "to": "x"}])
        self.assertNotIn("error", r, r)
        for a, b in zip(r["series"]["s"], r["series"]["x"]):
            self.assertAlmostEqual(a, b, places=12)

    def test_delay3_conserves_material_and_delayfixed_shifts(self):
        r = tiny([{"type": "aux", "id": "u", "name": "u", "eq": "if(time < 1, 0, 100)"}, {"type": "aux", "id": "d", "name": "d", "eq": "delay3(u, 2, 0)"},
                  {"type": "aux", "id": "p", "name": "p", "eq": "delayfixed(u, 2, 0)"}], time={"start": 0, "end": 30, "dt": 0.05, "method": "euler"})
        self.assertNotIn("error", r, r)
        d, p, t = r["series"]["d"], r["series"]["p"], r["t"]
        self.assertLess(d[int(1.2 / 0.05)], 5)                     # third-order: quiet at first
        self.assertAlmostEqual(d[-1], 100, delta=0.5)              # ... and reaches the input eventually
        self.assertEqual(p[int(2.9 / 0.05)], 0); self.assertEqual(p[int(3.05 / 0.05)], 100)   # pipeline: exact shift by 2

    def test_lookup_table(self):
        r = tiny([{"type": "lookup", "id": "tbl", "name": "tbl", "points": [[0, 0], [1, 10], [2, 0]]},
                  {"type": "aux", "id": "a", "name": "a", "eq": "tbl(time)"}, {"type": "aux", "id": "b", "name": "b", "eq": "lookup(tbl, 0.5)"}],
                 time={"start": 0, "end": 3, "dt": 0.5, "method": "euler"})
        self.assertNotIn("error", r, r)
        self.assertEqual(r["series"]["a"], [0, 5, 10, 5, 0, 0, 0])
        self.assertEqual(r["series"]["b"][0], 5)

    def test_algebraic_cycle_is_reported(self):
        r = tiny([{"type": "aux", "id": "a", "name": "a", "eq": "b + 1"}, {"type": "aux", "id": "b", "name": "b", "eq": "a * 2"}])
        self.assertIn("error", r); self.assertIn("死循环", r["error"])

    def test_rk4_more_accurate_than_euler(self):
        els = [{"type": "stock", "id": "x", "name": "x", "init": "1"}, {"type": "flow", "id": "g", "name": "g", "eq": "x", "to": "x"}]
        e = tiny(els, time={"start": 0, "end": 5, "dt": 0.1, "method": "euler"})["series"]["x"][-1]
        k = tiny(els, time={"start": 0, "end": 5, "dt": 0.1, "method": "rk4"})["series"]["x"][-1]
        self.assertGreater(abs(e - math.exp(5)), 1.0)
        self.assertLess(abs(k - math.exp(5)), 1e-3)

    def test_divergence_reported(self):
        r = tiny([{"type": "stock", "id": "x", "name": "x", "init": "1"}, {"type": "flow", "id": "g", "name": "g", "eq": "x * x * 100", "to": "x"}],
                 time={"start": 0, "end": 50, "dt": 0.5, "method": "euler"})
        self.assertNotIn("error", r)
        self.assertTrue(r["errors"] and "发散" in r["errors"][0]["message"], r["errors"])

    def test_derived_graph_finds_sir_loops(self):
        d = run_js({"derive": [{"model": "sir"}]})["derive"][0]
        labels = sorted(c["label"][0] for c in d["loops"])
        self.assertEqual(labels, ["B", "B", "R"])      # infection R, susceptible depletion B, recovery B


@unittest.skipIf(NODE is None, "Node.js not installed")
class LoopTests(unittest.TestCase):
    def find(self, nodes, edges):
        return run_js({"loops": [{"nodes": nodes, "edges": [{"from": a, "to": b, "sign": s, "delay": False} for a, b, s in edges]}]})["loops"][0]

    def test_r_and_b(self):
        r = self.find(["a", "b"], [("a", "b", 1), ("b", "a", 1)])
        self.assertEqual([(c["label"], c["minus"]) for c in r], [("R1", 0)])
        b = self.find(["a", "b", "c"], [("a", "b", 1), ("b", "c", -1), ("c", "a", 1)])
        self.assertEqual([(c["label"], c["minus"]) for c in b], [("B1", 1)])
        self.assertEqual(self.find(["a", "b", "c"], [("a", "b", 1), ("b", "c", 1), ("c", "a", -1)])[0]["sign"], -1)
        self.assertEqual(self.find(["a", "b"], [("a", "b", -1), ("b", "a", -1)])[0]["sign"], 1)

    def test_overlapping_and_none(self):
        r = self.find(["a", "b", "c"], [("a", "b", 1), ("b", "a", 1), ("b", "c", 1), ("c", "a", -1)])
        self.assertEqual(sorted(c["label"][0] for c in r), ["B", "R"])
        self.assertEqual(self.find(["a", "b", "c"], [("a", "b", 1), ("b", "c", 1)]), [])
        q = self.find(["a", "b"], [("a", "b", 0), ("b", "a", 1)])
        self.assertEqual(q[0]["sign"], 0); self.assertTrue(q[0]["label"].startswith("?"))


if __name__ == "__main__":
    unittest.main()
