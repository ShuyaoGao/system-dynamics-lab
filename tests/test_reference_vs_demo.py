# -*- coding: utf-8 -*-
"""reference/sd_reference.py must be a verbatim copy of the course demo functions: every function is run with the
same arguments as the original (the demo scripts of the course, located through SD_DEMO_DIR or ../../SD/demo
relative to this repository) and the arrays must be bit-for-bit equal.

Skipped when the demo directory is not present (it is not part of the public repository).
"""
import os
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from reference import sd_reference as R  # noqa: E402

DEMO = Path(os.environ.get("SD_DEMO_DIR", ROOT.parents[1] / "SD" / "demo"))
HAVE = (DEMO / "demo_kit.py").exists() and (DEMO / "ch05_classic_models.py").exists()


def same(a, b, msg=""):
    a, b = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    assert a.shape == b.shape, msg + " shape %s vs %s" % (a.shape, b.shape)
    assert np.array_equal(a, b, equal_nan=True), msg + " values differ (max |d| = %g)" % np.nanmax(np.abs(a - b))


@unittest.skipUnless(HAVE, "course demo directory not present")
class ReferenceEqualsDemo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(DEMO))
        os.environ.setdefault("MPLBACKEND", "Agg")
        import importlib
        cls.m = {k: importlib.import_module(k) for k in
                 ["ch01_systems_thinking", "ch02_cld", "ch03_stock_flow", "ch04_sd_python", "ch05_classic_models", "ch06_delays",
                  "ch07_world_models", "ch09_leverage", "ch14_ai_futures", "ch15_sd_forecasting", "ch16_ethics_futures"]}

    def test_ch03(self):
        d = self.m["ch03_stock_flow"]
        for args in [(10, 4, 4, 40), (12, 2, 6, 10)]:
            same(R.sim_bathtub(*args)[1], d.sim_bathtub(*args)[1], "bathtub")
        for args in [(1.0, 0.4, 50), (0.1, 0.4, 50), (0.25, 1.0, 20)]:
            same(R.sim_drain(*args)[1], d.sim_drain(*args)[1], "drain")
        for args in [(11, 5.5, 40, 5.5), (11, 2.0, 40, 5.5)]:
            a, b = R.sim_carbon(*args), d.sim_carbon(*args)
            same(a[1], b[1], "carbon E"); same(a[2], b[2], "carbon ppm")
        for args in [(0.15, 0.05, 0.08), (0.004, 0.05, 0.08)]:
            a, b = R.sim_pop_res(*args), d.sim_pop_res(*args)
            same(a[1], b[1], "pop_res X"); same(a[2], b[2], "pop_res R")

    def test_ch04(self):
        d = self.m["ch04_sd_python"]
        for kw in [dict(b=0.017, d=0.008, M=0.2), dict(b=0.025, d=0.008, M=0.2, dt=10.0), dict(b=0.025, d=0.008, M=0.2, dt=10.0, rk4=True)]:
            same(R.run_pop(**kw)[1], d.run_pop(**kw)[1], "population")
        same(R.run_pop(0.025, 0.008, 0.2, years=800.0, flows=R.crowded_flows, K=800.0)[1],
             d.run_pop(0.025, 0.008, 0.2, years=800.0, flows=d.crowded_flows, K=800.0)[1], "crowded")

    def test_ch05(self):
        d = self.m["ch05_classic_models"]
        same(R.sim_exponential(0.1, 1.0, 120.0)[1], d.sim_exponential(0.1, 1.0, 120.0)[1], "exp")
        same(R.sim_logistic(0.1, 100.0, 1.0, 120.0)[1], d.sim_logistic(0.1, 100.0, 1.0, 120.0)[1], "logistic")
        a, b = R.sim_sir(0.5, 0.2, 0.001, 0.999, 200.0), d.sim_sir(0.5, 0.2, 0.001, 0.999, 200.0)
        for i in (1, 2, 3):
            same(a[i], b[i], "sir")
        t = np.arange(401) * 0.05
        same(R.bass_cum(t, 0.02, 0.6, 39.0), d.bass_cum(t, 0.02, 0.6, 39.0), "bass")
        a, b = R.lv_euler(1.0, 0.1, 0.075, 1.5, 10.0, 5.0, 40.0, 0.1), d.lv_euler(1.0, 0.1, 0.075, 1.5, 10.0, 5.0, 40.0, 0.1)
        same(a[0], b[0], "lv x"); same(a[1], b[1], "lv y")
        a, b = R.sim_lv(1.0, 0.1, 0.075, 1.5, 10.0, 5.0, 40.0), d.sim_lv(1.0, 0.1, 0.075, 1.5, 10.0, 5.0, 40.0)
        same(a[1], b[1], "lv ivp x"); same(a[2], b[2], "lv ivp y")

    def test_ch01(self):
        d = self.m["ch01_systems_thinking"]
        for args in [(6, 1.2, 38), (0, 1.2, 38), (12, 0.4, 38)]:
            same(R.sim_shower(*args)[1], d.sim_shower(*args)[1], "shower")
        for args in [("symptomatic",), ("structural",), ("structural", 0.2, 30)]:
            a, b = R.sim_firm(*args), d.sim_firm(*args)
            same(a["B"], b["B"], "firm B"); same(a["C"], b["C"], "firm C")

    def test_ch06(self):
        d = self.m["ch06_delays"]
        t, dt, T = d._grid(10.0, 3)
        for n in (0, 1, 3, 12):
            same(R.sim_delay_step(n, 10.0, 200.0, t, dt), d.sim_delay_step(n, 10.0, 200.0, t, dt), "delay n=%d" % n)
        for kw in [dict(), dict(beta=1.0), dict(d1=12, alpha=0.3, theta=0.5, info_share=True)]:
            a, b = R.sim_beer(**kw), d.sim_beer(**kw)
            same(a["orders"], b["orders"], "beer orders"); same(a["net"], b["net"], "beer net")
        for args in [([0.15], 13.0, 0.0), ([0.15], 6.0, 0.0), ([0.15], 13.0, 0.5)]:
            same(R.sim_dde(*args, want_traj=True)[1], d.sim_dde(*args, want_traj=True)[1], "dde")

    def test_ch02(self):
        d = self.m["ch02_cld"]
        a, b = R.sim_limits(0.1), d.sim_limits(0.1); same(a[1], b[1], "limits"); same(a[2], b[2], "limits 1.8g")
        a, b = R.sim_shifting(0.0004), d.sim_shifting(0.0004)
        for i in (1, 2, 3): same(a[i], b[i], "shifting")
        a, b = R.sim_commons(0.05), d.sim_commons(0.05)
        for i in (1, 2, 3): same(a[i], b[i], "commons")
        a, b = R.sim_success(2.0), d.sim_success(2.0)
        for i in (1, 2): same(a[i], b[i], "success")

    def test_ch07(self):
        d = self.m["ch07_world_models"]
        for kw in [dict(), dict(t_policy=20.0), dict(eff_g=0.01, eff_start=10.0, eff_cap=3.0), dict(R0=2000.0)]:
            a, b = R.mini_world(**kw), d.mini_world(**kw)
            for k in ("P", "R", "Z", "W", "birth", "death"): same(a[k], b[k], "world " + k)
        for args in [(0.02,), (0.005,), (0.05,)]:
            a, b = R.carrying(*args), d.carrying(*args)
            same(a[1], b[1], "carrying P"); same(a[2], b[2], "carrying K")

    def test_ch09(self):
        d = self.m["ch09_leverage"]
        self.assertEqual(R.msy_of(0.12), d.msy_of(0.12))
        for kw in [dict(), dict(policy="param"), dict(policy="buffer"), dict(policy="structure"), dict(policy="goal"), dict(policy="structure", t_policy=70.0)]:
            a, b = R.sim_economy(**kw), d.sim_economy(**kw)
            for i in (1, 2, 3): same(a[i], b[i], "economy %s" % kw)

    def test_ch14_ch15_ch16(self):
        d14, d15, d16 = self.m["ch14_ai_futures"], self.m["ch15_sd_forecasting"], self.m["ch16_ethics_futures"]
        for kw in [dict(), dict(a=0.0), dict(b=4.0)]:
            a, b = R.amara(**kw), d14.amara(**kw)
            same(a[1], b[1], "amara E"); same(a[2], b[2], "amara K")
        for kw in [dict(), dict(tau_tr=12.0), dict(beta=6.0), dict(omega=1.0)]:
            a, b = R.run1(**kw), d15.run1(**kw)
            for k in ("A", "I", "F", "L", "U", "S", "P", "D"): same(a[k], b[k], "labor " + k)
        for args in [(0.44,), (0.40,)]:
            a, b = R.bank_run(*args), d16.bank_run(*args)
            for k in "DPSwL": same(a[k], b[k], "bank " + k)
        a, b = R.bank_run(0.44, insured=0.5), d16.bank_run(0.44, insured=0.5)
        for k in "DPSwL": same(a[k], b[k], "bank insured " + k)


if __name__ == "__main__":
    unittest.main()
