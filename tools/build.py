# -*- coding: utf-8 -*-
"""One command to build the static page (play/) and the release zip.

    python -m tools.build                # play/js/credits.js from credits.json (or tools/credits.default.json)
                                         # + play/sd-1-loops.html … sd-4-full.html (the four modules)
                                         # + offline/sd-1-loops.html … sd-4-full.html (each inlined into ONE file)
    python -m tools.build --release      # also write release/<repo>-v<version>.zip (play/ + root index.html)

play/ is plain HTML + JS: it runs from file:// (double-click index.html) without Python.  There is no data export
step: the built-in models live in play/js/models.js as plain JavaScript.
"""

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLAY = ROOT / "play"
RELEASE = ROOT / "release"
OFFLINE = ROOT / "offline"
# The four step-by-step modules: (key in play/js/modules.js, file name, page title, has the handout reader).
# Every module is the same program; <body data-module="..."> picks what it shows.
MODULES = [
    ("loops", "sd-1-loops.html", "模块一 · 因果回路", False),
    ("stocks", "sd-2-stocks.html", "模块二 · 存量与流量", False),
    ("behavior", "sd-3-behavior.html", "模块三 · 从结构到曲线", False),
    ("full", "sd-4-full.html", "模块四 · 综合建模（完整版）", True),
]
READER_SCRIPTS = ("js/handout.js", "js/answers.js", "js/reader.js")
SINGLES = [OFFLINE / f for _, f, _, _ in MODULES]
ZIP_LIMIT = 15 * 1024 * 1024


def load_credits():
    for p in (ROOT / "credits.json", ROOT / "tools" / "credits.default.json"):
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    raise FileNotFoundError("credits.json not found")


def write_js(path, header, var, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"/* {header} */\nwindow.{var} = " + json.dumps(obj, ensure_ascii=False, indent=1) + ";\n",
                    encoding="utf-8", newline="\n")
    return path


def make_zip(credits):
    RELEASE.mkdir(exist_ok=True)
    out = RELEASE / f"{credits['REPO_NAME']}-v{credits['VERSION']}.zip"
    files = sorted(p for p in PLAY.rglob("*") if p.is_file())
    idx = ROOT / "index.html"
    if not idx.exists():
        idx = ROOT / "tools" / "publish_templates" / "index.html"
    entries = [("play/" + p.relative_to(PLAY).as_posix(), p) for p in files]
    if idx.exists():
        entries.insert(0, ("index.html", idx))
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, p in entries:
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, p.read_bytes())
    size = out.stat().st_size
    if size > ZIP_LIMIT:
        raise SystemExit(f"release zip is {size} bytes > 15 MB limit")
    return out, size, len(entries)


def module_html(key):
    """play/index.html turned into one module page: data-module on <body>, its own title, and without the handout
    scripts in the modules that do not show the handout (studio.js checks window.Reader)."""
    _, _, title, reader = next(m for m in MODULES if m[0] == key)
    html = (PLAY / "index.html").read_text(encoding="utf-8")
    html, n = re.subn(r"<title>[^<]*</title>", f"<title>{title} · 系统动力学（离线可用）</title>", html, count=1)
    html, k = re.subn(r'<body class="v-home">', f'<body class="v-home" data-module="{key}">', html, count=1)
    if not (n and k):
        raise SystemExit("module build: <title> or <body class=\"v-home\"> not found in play/index.html")
    if not reader:
        for src in READER_SCRIPTS:
            html = html.replace(f'<script src="{src}"></script>\n', "")
    return html


def inline(html):
    """Inline every stylesheet and script: one self-contained file that can be mailed around and opened with a
    double-click (no folder next to it, no network)."""

    def css(m):
        return "<style>\n" + (PLAY / m.group(1)).read_text(encoding="utf-8").strip() + "\n</style>"

    def js(m):
        src = (PLAY / m.group(1)).read_text(encoding="utf-8").strip()
        return "<script>\n" + re.sub(r"</(script)", r"<\\/\1", src, flags=re.I) + "\n</script>"

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
    html = re.sub(r'<script src="([^"]+)"></script>', js, html)
    if re.search(r'<script src=|<link rel="stylesheet"', html):
        raise SystemExit("single-file build: an external reference was left in the page")
    return html


def single_html(key="full"):
    return inline(module_html(key))


def write_modules():
    """play/sd-*.html (need the play/ folder next to them) and offline/sd-*.html (one file each)."""
    OFFLINE.mkdir(exist_ok=True)
    out = []
    for key, name, _, _ in MODULES:
        (PLAY / name).write_text(module_html(key), encoding="utf-8", newline="\n")
        (OFFLINE / name).write_text(single_html(key), encoding="utf-8", newline="\n")
        out.append(OFFLINE / name)
    keep = {name for _, name, _, _ in MODULES}
    for old in OFFLINE.glob("*.html"):                      # e.g. the old offline/system-dynamics-lab.html
        if old.name not in keep:
            old.unlink()
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--release", action="store_true", help="also build the release zip")
    args = ap.parse_args(argv)
    credits = load_credits()
    keep = {k: v for k, v in credits.items() if not k.startswith("_")}
    print("wrote", write_js(PLAY / "js" / "credits.js", "Generated by tools/build.py from credits.json -- edit credits.json, then rebuild.",
                            "CREDITS", keep).relative_to(ROOT).as_posix())
    for one in write_modules():
        print(f"wrote {one.relative_to(ROOT).as_posix()}: {one.stat().st_size:,} bytes (single file, double-click to run)")
    total = sum(p.stat().st_size for p in PLAY.rglob("*") if p.is_file())
    print(f"play/ = {total:,} bytes")
    if args.release:
        out, size, n = make_zip(credits)
        print(f"wrote {out.relative_to(ROOT).as_posix()}: {n} files, {size:,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
