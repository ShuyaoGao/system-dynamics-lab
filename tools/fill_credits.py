# -*- coding: utf-8 -*-
"""Fill every double-brace placeholder from credits.json (author, series, GitHub user, repo name ...) and the
numbers from results/result.json, then rebuild play/js/credits.js.

    python -m tools.fill_credits            # render tools/templates/*.tmpl -> repository root
    python -m tools.fill_credits --release  # ... and rebuild release/*.zip

Templates live in tools/templates/ (README.md.tmpl -> README.md, ...). Re-running is safe: outputs are
always regenerated from the templates. Finally it lists any placeholder still unfilled in the repository.
"""

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "tools" / "templates"
PH = re.compile(r"\{\{([A-Z0-9_]+)\}\}")
TEXT_EXT = {".md", ".txt", ".cff", ".json", ".js", ".html", ".css", ".py", ".ini", ".tmpl", ""}

CHAPTER_NAMES = {1: "系统思维导论", 2: "因果回路图", 3: "存量与流量", 4: "用 Python 做系统动力学仿真", 5: "经典模型库", 6: "延迟与振荡",
                 7: "世界模型与增长的极限", 9: "政策实验与杠杆点", 14: "技术预测与 AI 的未来", 15: "整合建模：用系统动力学做未来预测", 16: "预测的伦理"}


def fmt_err(m):
    v = m["max_rel_err"] if m["tolerance"].startswith("rtol") else m["max_abs_err"]
    if v == 0:
        s = "0（逐位相同）"
    else:
        s = "%.1e" % v
    return s + ("（相对）" if m["tolerance"].startswith("rtol") else "")


def numbers_from_results():
    p = ROOT / "results" / "result.json"
    if not p.exists():
        return {}
    r = json.loads(p.read_text(encoding="utf-8"))
    # built-in model table: name / chapter / source / method+dt / parity error, in the order of play/js/models.js
    spec = (ROOT / "play" / "js" / "models.js").read_text(encoding="utf-8")
    order = re.findall(r"id: '([a-z_]+)', name: '([^']+)', chapter: (\d+), source: '([^']+)'", spec)
    byk = {m["key"]: m for m in r["parity"]["models"]}
    rows = ["| 模型 | 来源讲次 | 演示程序里的函数 | 方法 / 步长 | 对拍最大误差（JS vs Python） |", "|---|---|---|---|---|"]
    for mid, name, ch, src in order:
        m = byk.get(mid)
        if not m:
            continue
        fn = src.split("·", 1)[1].strip() if "·" in src else src
        extra = ""
        if mid == "lv":
            extra = "；RK4 对 scipy solve_ivp：%s" % fmt_err(byk["lv@ivp"]) if "lv@ivp" in byk else ""
        rows.append("| %s | 第 %s 讲 · %s | `%s` | %s，dt = %s | %s%s |" % (name, ch, CHAPTER_NAMES.get(int(ch), ""), fn.replace("|", "\\|"),
                                                               "RK4" if m["method"] == "rk4" else "欧拉", m["dt"], fmt_err(m), extra))
    f = r["facts"]
    return {
        "MODEL_TABLE": "\n".join(rows),
        "N_MODELS": str(len(order)), "N_PARITY_CASES": str(r["parity"]["n_cases"]),
        "PY_VERSION": r["versions"]["python"], "NUMPY_VERSION": r["versions"]["numpy"], "NODE_VERSION": r["versions"]["node"] or "—",
        "BEER_AMP": " / ".join("%.1f" % a for a in f["beer_amp"]), "BEER_AMP_INFO": "%.1f" % f["beer_amp_info_share"], "BEER_AMP_BETA1": "%.1f" % f["beer_amp_beta1"],
        "SIR_PEAK_25": "%.1f" % f["sir_peak_R0_2.5"], "SIR_PEAK_6": "%.1f" % f["sir_peak_R0_6"], "SIR_PEAK_15": "%.1f" % f["sir_peak_R0_1.5"],
        "WORLD_T_ALARM": "%g" % f["world_t_alarm"], "WORLD_T_POP": "%g" % f["world_t_pop_peak"], "WORLD_T_POLL": "%g" % f["world_t_pollution_peak"],
        "BANK_044": "%.0f" % (100 * f["bank_final_share_rumor_044"]), "BANK_040": "%.0f" % (100 * f["bank_final_share_rumor_040"]), "BANK_INS": "%.0f" % (100 * f["bank_final_share_insured_050"]),
        "CARBON_PEAK": "%.0f" % f["carbon_peak_ppm"],
        "DELAY_T90_1": "%g" % f["delay_t90_n1"], "DELAY_T90_3": "%g" % f["delay_t90_n3"], "DELAY_T90_PIPE": "%g" % f["delay_t90_npipe"],
    }


def render(values):
    written = []
    for tpl in sorted(TEMPLATES.glob("*.tmpl")):
        text = tpl.read_text(encoding="utf-8")
        text = PH.sub(lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), text)
        out = ROOT / tpl.name[:-len(".tmpl")]
        out.write_text(text, encoding="utf-8", newline="\n")
        written.append(out)
    return written


def leftover_placeholders():
    left = []
    for p in ROOT.rglob("*"):
        if not p.is_file() or ".git" in p.parts or "templates" in p.parts or p.suffix not in TEXT_EXT:
            continue
        if p.stat().st_size > 2_000_000:
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for m in PH.finditer(text):
            left.append((p.relative_to(ROOT).as_posix(), m.group(0)))
    return left


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", action="store_true")
    args = ap.parse_args(argv)
    if not TEMPLATES.is_dir():
        raise SystemExit("tools/templates/ not found (run this inside the published repository)")
    credits = json.loads((ROOT / "credits.json").read_text(encoding="utf-8"))
    values = {k: v for k, v in credits.items() if not k.startswith("_")}
    values.update(numbers_from_results())
    for p in render(values):
        print("wrote", p.relative_to(ROOT).as_posix())
    sys.path.insert(0, str(ROOT))
    from tools import build
    build.main(["--release"] if args.release else [])
    left = leftover_placeholders()
    if left:
        print("UNFILLED placeholders:")
        for f, ph in left:
            print("  ", f, ph)
    else:
        print("no unfilled placeholders")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
