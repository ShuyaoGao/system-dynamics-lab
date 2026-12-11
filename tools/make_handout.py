# -*- coding: utf-8 -*-
"""Turn the course handout (one self-contained HTML file with 28 paged <section>s) into play/js/handout.js,
the data behind the 「讲义」 mode of the modelling page.

    python -m tools.make_handout path/to/handout.html

What is kept: every page's text, tables and figures, the handout's own stylesheet, and the part of its script that
draws the causal loop diagrams and runs the small simulators (bathtub, shower, Bass, Brier, T x R matrix, min rule).
What is dropped: the handout's page shell (top bar, drawer, bottom navigation, swipe handling, storage), because the
modelling page supplies its own; links to web sites become plain text, because the page must work offline and makes
no network requests.  The result is rendered inside a shadow root, so neither the styles nor the ids leak.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "play" / "js" / "handout.js"

# the handout's palette, moved to the modelling page's ink-and-indigo look (light is the :host default)
LIGHT = ("--fs:1;--bg:#f1f3f8;--paper:#ffffff;--ink:#1b2333;--muted:#5d6678;--line:#dfe3ec;"
         "--accent:#4755e0;--accent-bg:#e9ebfd;--warm:#c0622f;--warm-bg:#fcf0e7;--green:#1f8a5b;--green-bg:#e6f4ec;"
         "--red:#c23b3b;--red-bg:#fbecec;--purple:#6a48b0;--purple-bg:#f1ecf9;--gold:#a67c00;--gold-bg:#fbf4dd;"
         "--shadow:0 1px 2px rgba(20,30,60,.05),0 6px 20px rgba(20,30,60,.06);--on-accent:#ffffff;")
DARK = ("--bg:#0a0d13;--paper:#121722;--ink:#e8ebf2;--muted:#98a2b5;--line:#262e3f;"
        "--accent:#93a0ff;--accent-bg:#1b2140;--warm:#f0a071;--warm-bg:#2e2118;--green:#62cf9c;--green-bg:#14271f;"
        "--red:#ee8585;--red-bg:#301b1d;--purple:#b9a0ee;--purple-bg:#231d36;--gold:#e6c45c;--gold-bg:#2b2614;"
        "--shadow:none;--on-accent:#0a0d13;")


def css_of(src):
    css = re.search(r"<style>([\s\S]*?)</style>", src).group(1)
    css = css[css.index("*{box-sizing"):]                                   # drop the three palette blocks
    css = css[:css.index("@media print")]
    css = re.sub(r"html\{[^}]*\}", "", css, count=1)
    css = re.sub(r"body\{[^}]*\}", "", css, count=1)
    css = css.replace(".page{display:none}", ".page{display:none;max-width:800px;margin:0 auto}")
    css = re.sub(r"(\d)rem\b", r"\1em", css)                                # the shadow host carries the font size
    head = (":host{" + LIGHT + "display:block;color:var(--ink);background:var(--bg);font-size:calc(16.5px * var(--fs));line-height:1.75;"
            "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC',sans-serif}\n"
            ":host([data-theme=dark]){" + DARK + "}\n")
    return head + css.strip()


def page_html(sec):
    body = re.sub(r"^<section[^>]*>|</section>$", "", sec.strip())
    body = re.sub(r'\sxmlns(:\w+)?="[^"]*"', "", body)
    # links to web sites -> plain text (address without the scheme when the text does not already show it)
    def unlink(m):
        url, text = re.sub(r"^https?://(www\.)?", "", m.group(1)).rstrip("/"), m.group(2)
        plain = re.sub(r"<[^>]+>", "", text)
        return '<span class="xl">%s%s</span>' % (text, "" if url.split("/")[0] in plain else "（%s）" % url)
    body = re.sub(r'<a\b[^>]*href="(https?://[^"]+)"[^>]*>([\s\S]*?)</a>', unlink, body)
    body = re.sub(r"https?://", "", body)
    return body.strip()


def widgets_of(src):
    js = re.search(r"<script>([\s\S]*?)</script>", src).group(1)
    a, b = js.index("/* ---------- SVG helpers"), js.index("/* ---------- start")
    js = js[a:b]
    js = js.replace("var NS='http://www.w3.org/2000/svg';", "var NS='http:'+'//www.w3.org/2000/svg';")
    js = js.replace("document.querySelector(", "$(")
    assert "http" + "s://" not in js and "document." in js          # only document.createElement* is left
    return js.strip()


def main(path):
    src = Path(path).read_text(encoding="utf-8")
    secs = re.findall(r'<section class="page"[^>]*>[\s\S]*?</section>', src)
    pages = []
    for s in secs:
        head = re.match(r"<section[^>]*>", s).group(0)
        pages.append({"part": re.search(r'data-part="([^"]*)"', head).group(1),
                      "title": re.search(r'data-title="([^"]*)"', head).group(1), "html": page_html(s)})
    defs = re.search(r'<svg[^>]*>\s*<defs>[\s\S]*?</defs>\s*</svg>', src)
    defs = re.sub(r'\sxmlns(:\w+)?="[^"]*"', "", defs.group(0)) if defs else ""
    out = ("/* 课程讲义《系统动力学与未来预测》的全部页面（文字、表格、示意图、小模拟器），由 tools/make_handout.py 从讲义 HTML 生成。\n"
           " * 不要手改这个文件：改讲义，再重新生成。参考答案和「打开对应模型」的按钮在 answers.js，外壳在 reader.js。 */\n"
           "(function (root) {\n  'use strict';\n  root.HANDOUT = {\n"
           "    pages: " + json.dumps(pages, ensure_ascii=False, separators=(",", ":")) + ",\n"
           "    defs: " + json.dumps(defs, ensure_ascii=False) + ",\n"
           "    css: " + json.dumps(css_of(src), ensure_ascii=False) + ",\n"
           "    /* 讲义自带的画图和小模拟器代码；$ / $$ 在讲义所在的 shadow root 里查找 */\n"
           "    widgets: function ($, $$) {\n" + widgets_of(src) + "\n    }\n  };\n})(typeof window !== 'undefined' ? window : this);\n")
    assert "</script" not in out.lower() and "@gmail" not in out
    assert not re.search(r"https?://", out), re.findall(r".{30}https?://.{30}", out)[:3]
    OUT.write_text(out, encoding="utf-8")
    print("wrote %s: %d pages, %d figures, %s bytes" % (OUT.relative_to(ROOT), len(pages), out.count("<svg"), format(len(out.encode("utf-8")), ",")))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
