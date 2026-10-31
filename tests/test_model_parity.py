# -*- coding: utf-8 -*-
"""Every built-in model: the browser engine (play/js/engine.js + models.js, run through Node) against the Python
reference copies of the course demo functions (reference/sd_reference.py), point by point.

Default parameters, every preset of the model and a few extra parameter sets (sd_reference.ALT_PARAMS) are compared.
Same integration method and step as the Python code -> |JS - Python| < 1e-6 (most models agree to ~1e-12);
where the Python code is an analytic solution (exponential, logistic, Bass) the RK4 run must agree to 1e-6 relative;
for Lotka-Volterra the Euler run is compared with lv_euler exactly and the RK4 run with solve_ivp loosely (1e-4).

Skipped when Node.js is not installed (the page itself never needs Node).  Also writes results/parity.json
(max error per model) which tools/make_results.py turns into results/result.json for the README.
"""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

from jsrun import NODE, run_js  # noqa: E402
from reference import sd_reference as REF  # noqa: E402

ATOL = 1e-6
PARITY_OUT = ROOT / "results" / "parity.json"


def model_defaults(m):
    return {e["id"]: e["value"] for e in m["elements"] if e["type"] == "param"}


def cases_for(model, presets=True):
    """(label, params, time-overrides) for one model."""
    mid = model["id"]
    defaults = model_defaults(model)
    cases = [("default", dict(defaults), {})]
    for pr in (model.get("presets", []) if presets else []):
        p = dict(defaults); p.update(pr.get("params", {}))
        cases.append(("preset:" + pr["name"], p, pr.get("time", {})))
    for i, alt in enumerate(REF.ALT_PARAMS.get(mid, [])):
        p = dict(defaults)
        tm = {}
        for k, v in alt.items():
            if k == "_dt": tm["dt"] = v
            elif k == "_end": tm["end"] = v
            elif k == "_method": tm["method"] = v
            else: p[k] = v
        cases.append(("alt%d" % i, p, tm))
    return cases


@unittest.skipIf(NODE is None, "Node.js not installed")
class ModelParity(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.models = run_js({"list": True})["list"]
        cls.summary = {}

    @classmethod
    def tearDownClass(cls):
        PARITY_OUT.parent.mkdir(exist_ok=True)
        PARITY_OUT.write_text(json.dumps(cls.summary, ensure_ascii=False, indent=1), encoding="utf-8")

    def _compare(self, mid, ref_key, label, js, ref, model_time):
        series, head = ref["series"], ref.get("head", {})
        rtol, atol = ref.get("rtol", 0.0), ref.get("atol", ATOL)
        worst, worst_rel = 0.0, 0.0
        for sid, want in series.items():
            self.assertIn(sid, js["series"], "%s/%s: JS run has no series %s" % (mid, label, sid))
            got = np.asarray(js["series"][sid], dtype=float)
            want = np.asarray(want, dtype=float)
            h = head.get(sid)
            if h is not None:
                got = got[:h] if h > 0 else got[:h]
                want = want[:h] if h > 0 else want[:h]
            n = min(len(got), len(want))
            self.assertGreater(n, 3, "%s/%s/%s: too few points" % (mid, label, sid))
            self.assertLessEqual(abs(len(got) - len(want)), 1, "%s/%s/%s: length %d vs %d" % (mid, label, sid, len(got), len(want)))
            got, want = got[:n], want[:n]
            self.assertFalse(np.isnan(got).any(), "%s/%s/%s: NaN in JS output" % (mid, label, sid))
            err = np.abs(got - want)
            scale = atol + rtol * np.abs(want)
            bad = np.where(err > scale)[0]
            if len(bad):
                i = int(bad[0])
                self.fail("%s/%s/%s: %d points differ; first at index %d (t=%g): JS %.12g vs Python %.12g (|d|=%.3g)"
                          % (mid, label, sid, len(bad), i, js["t"][i], got[i], want[i], err[i]))
            worst = max(worst, float(err.max()))
            worst_rel = max(worst_rel, float((err / np.maximum(np.abs(want), 1e-300)).max()))
        rec = self.summary.setdefault(ref_key, {"model": mid, "method": js.get("method"), "dt": js.get("dt"), "cases": 0, "max_abs_err": 0.0, "max_rel_err": 0.0,
                                                "series": sorted(series), "tolerance": ("rtol %g" % rtol) if rtol else ("atol %g" % atol)})
        rec["cases"] += 1
        rec["max_abs_err"] = max(rec["max_abs_err"], worst)
        rec["max_rel_err"] = max(rec["max_rel_err"], worst_rel)
        rec["steps"] = js.get("n")

    def _check_model(self, mid, ref_key=None, extra_time=None, presets=True):
        ref_key = ref_key or mid
        fn = REF.REFERENCE[ref_key]
        spec = self._spec(mid)
        runs, metas = [], []
        for label, params, tm in cases_for(spec, presets):
            time = dict(extra_time or {}); time.update(tm)
            runs.append({"model": mid, "params": params, "time": time})
            p = dict(params)
            if "dt" in time: p["_dt"] = time["dt"]
            if "end" in time: p["_end"] = time["end"]
            if "method" in time: p["_method"] = time["method"]
            if "_dt" not in p: p["_dt"] = spec["time"]["dt"]
            metas.append((label, p, time))
        out = run_js({"runs": runs})["runs"]
        for js, (label, p, time) in zip(out, metas):
            self.assertNotIn("error", js, "%s/%s: %s" % (mid, label, js.get("error")))
            self.assertFalse(js.get("errors"), "%s/%s: %s" % (mid, label, js.get("errors")))
            self._compare(mid, ref_key, label, js, fn(p), time)

    _specs = None

    def _spec(self, mid):
        if ModelParity._specs is None:
            ModelParity._specs = {m["id"]: m for m in run_js({"specs": True})["specs"]}
        return ModelParity._specs[mid]


def _make(mid, ref_key=None, extra_time=None, presets=True):
    def test(self):
        self._check_model(mid, ref_key, extra_time, presets)
    test.__name__ = "test_" + (ref_key or mid).replace("@", "_")
    return test


for _mid in ["bathtub", "drain", "carbon", "pop_res", "population", "exponential", "logistic", "sir", "bass", "shower", "delay_order",
             "beer", "dde", "firm", "limits", "shifting", "commons", "success", "world", "erosion", "economy", "amara", "bank", "ai_labor"]:
    setattr(ModelParity, "test_" + _mid, _make(_mid))
setattr(ModelParity, "test_lv_euler", _make("lv", "lv", REF.RUN_TIME["lv"]))
setattr(ModelParity, "test_lv_rk4_vs_solve_ivp", _make("lv", "lv@ivp", REF.RUN_TIME["lv@ivp"], presets=False))


class ReferenceSanity(unittest.TestCase):
    def test_msy_constants_match_model(self):
        msy, xmsy = REF.msy_of(0.12)
        self.assertEqual(msy, 6.92755185408)
        self.assertEqual(xmsy, 0.68848)


if __name__ == "__main__":
    unittest.main()
