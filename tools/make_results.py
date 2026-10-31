# -*- coding: utf-8 -*-
"""Regenerate results/result.json: every number quoted in the README comes from here.

    python -m tools.make_results

Two parts:
  * "parity": the per-model maximum |JS - Python| error from the last pytest run (results/parity.json, written by
    tests/test_model_parity.py) -- rerun `python -m pytest tests/test_model_parity.py` first to refresh it;
  * "facts": a few headline numbers computed with the Python reference copies of the course demo functions
    (reference/sd_reference.py): bullwhip amplification, SIR peaks, mini-world timings, bank-run outcomes, ...
"""
import json
import platform
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from reference import sd_reference as R  # noqa: E402

OUT = ROOT / "results" / "result.json"
PARITY = ROOT / "results" / "parity.json"


def facts():
    f = {}
    # beer game (ch06): amplification per tier = (peak order - 4) / (8 - 4); info sharing
    r = R.sim_beer()
    amp = (r["orders"].max(axis=0) - R.D0) / 4.0
    f["beer_amp"] = [round(float(a), 1) for a in amp]
    f["beer_amp_info_share"] = round(float(((R.sim_beer(info_share=True)["orders"].max(axis=0) - R.D0) / 4.0)[3]), 1)
    f["beer_amp_beta1"] = round(float(((R.sim_beer(beta=1.0)["orders"].max(axis=0) - R.D0) / 4.0)[3]), 1)
    # SIR (ch05): peak infected share for R0 = 2.5 / 6 / 1.5 (beta 0.5 / 1.2 / 0.3, gamma 0.2, I0 0.1%)
    for key, beta in (("2.5", 0.5), ("6", 1.2), ("1.5", 0.3)):
        t, S, I, Rr = R.sim_sir(beta, 0.2, 0.001, 0.999, days=200.0)
        f["sir_peak_R0_" + key] = round(float(I.max()) * 100, 1)
        f["sir_attack_R0_" + key] = round(float(0.999 - S[-1]) * 100, 1)
    # mini world (ch07): alarm (welfare < 0.6), population peak, pollution peak
    h = R.mini_world()
    t = h["t"]
    f["world_t_alarm"] = float(t[np.where(h["W"] < R.W_TH)[0][0]])
    f["world_t_pop_peak"] = float(t[int(np.argmax(h["P"]))])
    f["world_t_pollution_peak"] = float(t[int(np.argmax(h["Z"]))])
    f["world_pop_peak"] = round(float(h["P"].max()), 1)
    # bank run (ch16): remaining deposits after 60 days
    f["bank_final_share_rumor_044"] = round(R.bank_run(0.44)["D"][-1] / R.D0_BANK, 3)
    f["bank_final_share_rumor_040"] = round(R.bank_run(0.40)["D"][-1] / R.D0_BANK, 3)
    f["bank_final_share_insured_050"] = round(R.bank_run(0.44, insured=0.5)["D"][-1] / R.D0_BANK, 3)
    # carbon bathtub (ch03): peak ppm with the textbook settings
    years, E, ppm = R.sim_carbon(11, 5.5, 40, 5.5)
    f["carbon_peak_ppm"] = round(float(ppm.max()), 0)
    # delay orders (ch06): weeks to reach 90% of the step for n = 1, 3, pipeline
    tt = np.arange(801) * 0.05
    for key, n in (("1", 1), ("3", 3), ("pipe", 0)):
        out = R.sim_delay_step(n, 10.0, 200.0, tt, 0.05)
        idx = np.where(out >= 100 + 0.9 * 100)[0]
        f["delay_t90_n" + key] = round(float(tt[idx[0]] - 5.0), 1) if len(idx) else None
    # economy (ch09): resource at year 200 for the five policies
    f["economy_R_end"] = {}
    for pol in (None, "param", "buffer", "structure", "goal"):
        t, Rr, K, Y = R.sim_economy(policy=pol)
        f["economy_R_end"][pol or "none"] = round(float(Rr[-1]), 0)
    # drain: dt/tau
    f["drain_dt_over_tau_default"] = round(1.0 / 0.4, 2)
    return f


def main():
    parity = json.loads(PARITY.read_text(encoding="utf-8")) if PARITY.exists() else {}
    models = []
    for key, rec in sorted(parity.items()):
        models.append({"key": key, "model": rec["model"], "method": rec["method"], "dt": rec["dt"], "steps": rec.get("steps"),
                       "cases": rec["cases"], "max_abs_err": rec["max_abs_err"], "max_rel_err": rec.get("max_rel_err"), "tolerance": rec["tolerance"], "series": rec["series"]})
    node = shutil.which("node")
    node_v = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip() if node else None
    res = {"generated": date.today().isoformat(), "versions": {"python": platform.python_version(), "numpy": np.__version__, "node": node_v},
           "parity": {"models": models, "n_models": len(models), "n_cases": sum(m["cases"] for m in models),
                      "all_within_1e-6": all((m["max_rel_err"] if m["tolerance"].startswith("rtol") else m["max_abs_err"]) < 1e-6 for m in models if not m["key"].endswith("@ivp"))},
           "facts": facts()}
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote", OUT.relative_to(ROOT).as_posix(), "models:", len(models), "cases:", res["parity"]["n_cases"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
