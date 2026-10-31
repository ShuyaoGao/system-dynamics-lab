# -*- coding: utf-8 -*-
"""Phone-portrait and desktop acceptance for play/index.html (series rule "section 8", v2).

    python -m tools.mobile_check_sdl                 # run all 6 sizes, screenshots to a temp dir
    python -m tools.mobile_check_sdl --shots docs/img  # also copy the 390x844 shot to docs/img/mobile_390x844.png

Drives the locally installed Edge through Playwright (channel "msedge") and emulates the devices through the
DevTools protocol (viewport, DPR, mobile, touch) -- not through --window-size.  Sizes: 390x844, 414x896,
360x780 (DPR 3), 768x1024 (DPR 2) with touch, plus desktop 1920x1080 and 1366x768.

Scenario (phone sizes): body gets class touchp; first-visit help overlay shows the touch illustration (no keyboard
list) with the start button inside the viewport; header is one row; the build mode is one screen (no page scroll);
tabs / buttons / sliders have >= 44 px touch targets and labels >= 14 px; a preset tap changes the simulation result;
a touch drag moves a node of the causal loop diagram; "push" starts the loop animation; the full-screen panel
(curves / equations) opens and closes; the menu opens the help; no horizontal overflow; no JS errors.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "play" / "index.html"
JS_READY = "window.__sdl && window.__sdl.S.run"


def _targets(page, sel, min_h):
    return page.evaluate("""([sel, minH]) => {
      const out = [];
      document.querySelectorAll(sel).forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        if (r.height < minH - 0.5) out.push(sel + '#' + i + ' h=' + r.height.toFixed(1));
      });
      return out; }""", [sel, min_h])


def _font_min(page, sel):
    return page.evaluate("""(sel) => {
      let m = 1e9;
      document.querySelectorAll(sel).forEach(el => {
        const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return;
        m = Math.min(m, parseFloat(getComputedStyle(el).fontSize)); });
      return m; }""", sel)


def _overflow(page, w):
    return page.evaluate("""(w) => {
      const d = document.documentElement, out = [];
      if (d.scrollWidth > w + 1) out.push('document scrollWidth ' + d.scrollWidth + ' > ' + w);
      ['#left', '#right', '#top', '#opts'].forEach(s => { const el = document.querySelector(s);
        if (el && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'auto') out.push(s + ' scrollWidth ' + el.scrollWidth + ' > ' + el.clientWidth); });
      return out; }""", w)


def _touch_drag(page, x0, y0, x1, y1, steps=6):
    """A one-finger drag through the DevTools protocol (Chrome turns it into pointer events)."""
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
    for i in range(1, steps + 1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * i / steps, "y": y0 + (y1 - y0) * i / steps}]})
        page.wait_for_timeout(30)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()


def scenario(page, size):
    fails = []
    mobile = size["kind"] == "mobile"
    w, h = size["w"], size["h"]
    page.wait_for_function(JS_READY, timeout=120000)
    page.wait_for_timeout(300)
    if not mobile:
        if not page.evaluate("document.getElementById('help').hidden"):
            page.click("#help-close"); page.wait_for_timeout(150)
        if page.evaluate("document.body.classList.contains('touchp') || document.body.classList.contains('touchl')"):
            fails.append("desktop size got body.touchp / touchl (touch misdetected)")
        if page.evaluate("getComputedStyle(document.getElementById('menu-btn')).display") != "none":
            fails.append("menu button visible on desktop")
        if page.evaluate("document.getElementById('right').getBoundingClientRect().width") < 300:
            fails.append("right panel not visible inline on desktop")
        page.click(".tab[data-mode=build]"); page.wait_for_timeout(300)
        if page.evaluate("window.__sdl.S.mode") != "build" or page.evaluate("document.getElementById('opts').hidden"):
            fails.append("click on tab did not switch to build mode / options hidden")
        st = page.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
          return {chart: q('#chart'), stage: q('#stage-cld').height || q('#stage-sfd').height, run: q('#b-run').height, ih: innerHeight}; }""")
        if st["chart"]["height"] < 150 or st["chart"]["bottom"] > st["ih"] + 1:
            fails.append("chart not fully visible on desktop: %r" % (st["chart"],))
        # the first built-in model (bathtub) has no feedback loop by design; check the derived list on Logistic (R + B)
        page.evaluate("window.__sdl.loadBuiltin('logistic')"); page.wait_for_timeout(200)
        page.click(".vtab[data-view=sfd]"); page.wait_for_timeout(200)
        page.click(".ptab[data-panel=loops]"); page.wait_for_timeout(200)
        if page.evaluate("document.querySelectorAll('#panel-body li').length") < 1:
            fails.append("derived loop list empty for the logistic model")
        page.click(".tab[data-mode=watch]"); page.wait_for_timeout(400)
        fails += _overflow(page, w)
        return fails

    # ---- phone / tablet portrait
    if not page.evaluate("document.body.classList.contains('touchp')"):
        fails.append("body has no class touchp"); return fails
    if page.evaluate("document.getElementById('help').hidden"):
        fails.append("help overlay not shown on first visit")
    else:
        st = page.evaluate("""() => ({
          touch: getComputedStyle(document.querySelector('.help-touch')).display !== 'none',
          kbd: getComputedStyle(document.querySelector('.help-kbd')).display === 'none',
          scroll: getComputedStyle(document.querySelector('.help-body')).overflowY === 'auto' })""")
        if not st["touch"]: fails.append("help: touch illustration hidden")
        if not st["kbd"]: fails.append("help: keyboard list visible on touch device")
        if not st["scroll"]: fails.append("help: body not scrollable")
        bb = page.locator("#help-close").bounding_box()
        if not bb or bb["y"] + bb["height"] > h + 0.5 or bb["height"] < 44:
            fails.append("help: start button not fixed inside viewport / too small: %r" % (bb,))
        page.tap("#help-close"); page.wait_for_timeout(150)
        if not page.evaluate("document.getElementById('help').hidden"):
            fails.append("help: tap on start did not close it")
    hd = page.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
      const b = q('.brand'), t = q('#tabs'), m = q('#menu-btn'), top = q('#top');
      return {b, t, m, top: {h: top.height, bottom: top.bottom, right: top.right}}; }""")
    for k in ("b", "t", "m"):
        r = hd[k]
        if r["height"] == 0 or r["bottom"] > hd["top"]["bottom"] + 0.5 or r["right"] > w + 0.5:
            fails.append("header element %s not in the single header row: %r" % (k, r))
    if hd["top"]["h"] > 64:
        fails.append("header taller than one row: %.0f px" % hd["top"]["h"])
    # watch mode: chart shown compact under the stage, page scrolls
    if page.evaluate("document.getElementById('right').getBoundingClientRect().height") < 100:
        fails.append("watch mode: compact chart not shown under the stage")
    # build mode: one screen, no page scroll
    page.tap(".tab[data-mode=build]"); page.wait_for_timeout(400)
    if page.evaluate("window.__sdl.S.mode") != "build": fails.append("tap on tab did not switch to build")
    if page.evaluate("document.documentElement.scrollHeight > innerHeight + 1 || document.body.scrollHeight > innerHeight + 1"):
        fails.append("build mode: page still scrolls (scrollHeight %s > %s)" % (page.evaluate("document.body.scrollHeight"), h))
    st = page.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
      const c = document.querySelector('#stage-cld').style.display !== 'none' ? q('#stage-cld') : q('#stage-sfd');
      return {stage: c, bar: q('#mob-bar'), ih: innerHeight, right: q('#right').width}; }""")
    if st["stage"]["height"] < 120 or st["stage"]["bottom"] > st["ih"] + 1: fails.append("build: stage not in viewport: %r" % (st["stage"],))
    if st["bar"]["height"] < 44 or st["bar"]["bottom"] > st["ih"] + 1: fails.append("build: bottom bar not in viewport: %r" % (st["bar"],))
    if st["right"] != 0: fails.append("build: right panel should be collapsed")
    for sel, mh in ((".tab", 44), ("#menu-btn", 44), (".mbtn", 44), ("#opts .preset", 44), ("#opts .btn", 44), (".vtab", 40), (".tool", 40)):
        bad = _targets(page, sel, mh)
        if bad: fails.append("touch target < %d px: %s" % (mh, ", ".join(bad[:4])))
    fm = _font_min(page, "#opts .lab, #opts .preset, #opts .btn, #explain, .plab, .mbtn, .tab")
    if fm < 14: fails.append("label font-size %.1f px < 14 px" % fm)
    sl = page.locator("#params .pr").first.bounding_box()
    if not sl or sl["height"] < 44: fails.append("slider touch area < 44 px: %r" % (sl,))
    # preset tap changes the result
    before = page.evaluate("window.__sdl.S.run.series.L[window.__sdl.S.run.n]")
    page.tap("#opts .preset[data-preset='1']"); page.wait_for_timeout(400)
    after = page.evaluate("window.__sdl.S.run.series.L[window.__sdl.S.run.n]")
    if before == after: fails.append("preset tap did not change the result (%s)" % before)
    # touch drag moves a CLD node
    page.evaluate("window.__sdl.setView('cld')"); page.wait_for_timeout(200)
    pos = page.evaluate("""() => { const n = window.__sdl.S.model.cld.nodes[0]; const p = window.__sdl.cld.view.toScreen(n.x, n.y);
      const r = document.getElementById('stage-cld').getBoundingClientRect(); return {id: n.id, x: n.x, y: n.y, sx: r.left + p.x, sy: r.top + p.y}; }""")
    _touch_drag(page, pos["sx"], pos["sy"], pos["sx"] + 50, pos["sy"] + 30)
    page.wait_for_timeout(300)
    moved = page.evaluate("(function(){ const n = window.__sdl.S.model.cld.nodes[0]; return [n.x, n.y]; })()")
    if abs(moved[0] - pos["x"]) < 10: fails.append("touch drag did not move the CLD node: %r -> %r" % ((pos["x"], pos["y"]), moved))
    # push through the big button
    page.tap("#mb-push"); page.wait_for_timeout(300)
    if not page.evaluate("window.__sdl.S.pushes > 0 && window.__sdl.cld.active()"): fails.append("push button did not start the loop animation")
    # full-screen panel: curves, then equations
    page.tap("#mb-chart"); page.wait_for_timeout(300)
    rb = page.evaluate("""() => { const r = document.getElementById('right').getBoundingClientRect(); const c = document.getElementById('panel-close').getBoundingClientRect();
      return {sheet: document.body.classList.contains('sheet-panel'), pos: getComputedStyle(document.getElementById('right')).position, w: r.width, h: r.height, cy: c.bottom, ch: c.height,
              chart: document.getElementById('chart').getBoundingClientRect().height}; }""")
    if not rb["sheet"] or rb["pos"] != "fixed" or rb["w"] < w - 1 or rb["h"] < h - 1 or rb["chart"] < 150 or rb["cy"] > h + 0.5 or rb["ch"] < 44:
        fails.append("panel sheet did not open full screen: %r" % (rb,))
    page.tap("#panel-close"); page.wait_for_timeout(200)
    if page.evaluate("document.body.classList.contains('sheet-panel')"): fails.append("panel sheet did not close")
    page.tap("#mb-eq"); page.wait_for_timeout(300)
    if not page.evaluate("document.body.classList.contains('sheet-panel') && window.__sdl.S.panel === 'eq' && document.querySelectorAll('#panel-body tr').length > 2"):
        fails.append("equation sheet did not open with the table")
    page.tap("#panel-close"); page.wait_for_timeout(200)
    # menu -> help -> close
    page.tap("#menu-btn"); page.wait_for_timeout(150)
    if page.evaluate("document.getElementById('menu').hidden"): fails.append("menu did not open")
    page.tap("#menu-help"); page.wait_for_timeout(150)
    if page.evaluate("document.getElementById('help').hidden") or not page.evaluate("document.getElementById('menu').hidden"):
        fails.append("menu -> help did not open help / close menu")
    page.tap("#help-close"); page.wait_for_timeout(150)
    # practice: one screen too
    page.tap(".tab[data-mode=practice]"); page.wait_for_timeout(300)
    if page.evaluate("document.body.scrollHeight > innerHeight + 1"): fails.append("practice mode: page scrolls")
    if page.evaluate("document.querySelectorAll('#explain .tasks li').length") < 10: fails.append("practice: task list missing")
    fails += _overflow(page, w)
    # back to watch for the screenshot
    page.tap(".tab[data-mode=watch]"); page.wait_for_timeout(600)
    page.evaluate("window.scrollTo(0, 0); document.getElementById('toast').classList.remove('show')")
    page.wait_for_timeout(300)
    fails += _overflow(page, w)
    return fails


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", help="copy the phone screenshot (390x844) into this directory as mobile_390x844.png")
    ap.add_argument("--out", help="directory for all screenshots + mobile_check.json (default: a temp dir)")
    args = ap.parse_args(argv)
    sys.path.insert(0, str(ROOT))
    from tools.mobile_check import run  # noqa: E402

    out = Path(args.out) if args.out else Path(tempfile.mkdtemp(prefix="sdl_mobile_"))
    rep = run(INDEX.as_uri() + "?mode=watch", out, scenario=scenario, settle_ms=800)
    for s in rep["sizes"]:
        print("%-11s %4dx%-4d dpr%d %s" % (s["name"], s["w"], s["h"], s["dpr"], "PASS" if not s["fails"] else "FAIL: " + " | ".join(s["fails"])))
    print("screenshots:", out)
    if args.shots:
        d = Path(args.shots)
        if not d.is_absolute():
            d = ROOT / d
        d.mkdir(parents=True, exist_ok=True)
        src = out / "m390x844.png"
        if src.exists():
            shutil.copy2(src, d / "mobile_390x844.png")
            print("wrote", (d / "mobile_390x844.png").as_posix())
    print(json.dumps({"ok": rep["ok"], "sizes": [(s["name"], not s["fails"]) for s in rep["sizes"]]}))
    return 0 if rep["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
