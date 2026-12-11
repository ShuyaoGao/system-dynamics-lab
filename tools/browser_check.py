# -*- coding: utf-8 -*-
"""Open play/index.html in the locally installed Edge / Chrome (headless) and run the page's built-in self-test
at 1920x1080 and 1366x768; optionally take the desktop screenshots used by the README.

    python -m tools.browser_check                 # self-test, both window sizes
    python -m tools.browser_check --shots docs/img  # also write screenshots

Only an already installed Edge / Chrome is used (no browser downloads).  Two drivers:

  1. Playwright (preferred, `pip install playwright`; it uses the installed Edge through channel="msedge",
     nothing is downloaded).  The machine-wide Edge lock and free-memory guard from tools/mobile_check.py are
     used, so that only one Edge runs on the machine at a time.
  2. Fallback: launch the browser executable directly with --headless --dump-dom / --screenshot in a temporary
     --user-data-dir; only the processes started here are terminated.

The self-test (play/js/studio.js, `?selftest=1`) loads every built-in model, runs it, switches both views and all
right-panel tabs, pushes a loop, applies presets, saves a comparison run, builds a model from scratch, renames a
variable, derives a CLD from the equations, round-trips the JSON and the Markdown export, and asserts no JS errors
and no horizontal overflow; its JSON result is read back from <pre id="selftest">.  Phone sizes are checked
separately by the selftest at a 390x844 viewport.
"""

import argparse
import contextlib
import ctypes
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "play" / "index.html"
SIZES = [(1920, 1080), (1366, 768)]
CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]
SHOTS = [
    ("cld_1920x1080.png", (1920, 1080), "shot=cld"),
    ("sfd_1920x1080.png", (1920, 1080), "shot=sfd"),
    ("beer_1366x768.png", (1366, 768), "shot=beer"),
    ("phase_1366x768.png", (1366, 768), "shot=lv"),
    ("watch_1920x1080.png", (1920, 1080), "shot=watch"),
    ("practice_1366x768.png", (1366, 768), "shot=practice"),
]
READY = "window.__sdl && window.__sdl.S.run"


def find_browser():
    env = os.environ.get("BROWSER_EXE")
    if env and Path(env).exists():
        return env
    for c in CANDIDATES:
        if Path(c).exists():
            return c
    for name in ("msedge", "microsoft-edge", "google-chrome", "chromium", "chrome"):
        p = shutil.which(name)
        if p:
            return p
    return None


def free_mb():
    if sys.platform != "win32":
        return None

    class MS(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
    m = MS()
    m.dwLength = ctypes.sizeof(MS)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullAvailPhys // (1024 * 1024)


def wait_for_memory(min_mb, max_wait_s):
    t0 = time.time()
    while True:
        f = free_mb()
        if f is None or f >= min_mb:
            return f
        if time.time() - t0 > max_wait_s:
            return f
        print(f"  free memory {f} MB < {min_mb} MB, waiting...", flush=True)
        time.sleep(15)


def shared_lock():
    try:
        sys.path.insert(0, str(ROOT))
        from tools.mobile_check import EdgeLock
    except ImportError:
        return None
    return EdgeLock()


def playwright_available():
    try:
        import playwright.sync_api  # noqa: F401
        return True
    except ImportError:
        return False


def run_playwright(do_shots, shots_dir, results):
    from playwright.sync_api import sync_playwright

    ok = True
    with sync_playwright() as p:
        browser = None
        for channel in ("msedge", "chrome"):
            try:
                browser = p.chromium.launch(channel=channel, headless=True)
                print("browser: playwright channel", channel)
                break
            except Exception as e:
                print(f"  playwright channel {channel} unavailable: {str(e).splitlines()[0][:120]}")
        if browser is None:
            return None
        try:
            for size in SIZES:
                ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, locale="zh-CN")
                page = ctx.new_page()
                page.goto(INDEX.as_uri() + "?selftest=1")
                try:
                    page.wait_for_function("document.getElementById('selftest').textContent.length > 0", timeout=180000)
                    r = json.loads(page.evaluate("document.getElementById('selftest').textContent"))
                except Exception as e:
                    r = {"ok": False, "errors": [f"self-test did not finish: {e!r}"[:300]]}
                ctx.close()
                results[f"{size[0]}x{size[1]}"] = r
                good = bool(r.get("ok")) and not r.get("errors")
                ok = ok and good
                print(f"[{size[0]}x{size[1]}] {'PASS' if good else 'FAIL'}: {json.dumps(r, ensure_ascii=False)[:700]}", flush=True)
            if do_shots:
                for name, size, q in SHOTS:
                    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, locale="zh-CN")
                    page = ctx.new_page()
                    page.goto(INDEX.as_uri() + "?" + q + "&nohelp=1")
                    page.wait_for_function(READY, timeout=60000)
                    page.wait_for_timeout(900)
                    out = shots_dir / name
                    page.screenshot(path=str(out), full_page=False)
                    errs = page.evaluate("window.__errors")
                    ctx.close()
                    done = out.exists() and out.stat().st_size > 0 and not errs
                    print(f"  screenshot {name}: {'ok' if done else 'FAILED ' + str(errs)}", flush=True)
                    ok = ok and done
        finally:
            browser.close()
    return ok


def run_browser(exe, url, size, extra, timeout=120):
    prof = tempfile.mkdtemp(prefix="sdl_edge_")
    args = [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
            "--disable-extensions", "--disable-sync", "--mute-audio", "--hide-scrollbars",
            f"--user-data-dir={prof}", f"--window-size={size[0]},{size[1]}"] + extra + [url]
    p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        out, _ = p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
        else:
            p.kill()
        out, _ = p.communicate()
        raise RuntimeError(f"browser timed out after {timeout}s")
    finally:
        time.sleep(0.5)
        shutil.rmtree(prof, ignore_errors=True)
    return out.decode("utf-8", "replace")


def selftest_raw(exe, size):
    dom = run_browser(exe, INDEX.as_uri() + "?selftest=1", size, ["--virtual-time-budget=60000", "--dump-dom"])
    m = re.search(r'<pre id="selftest"[^>]*>(.*?)</pre>', dom, re.S)
    if not m or not m.group(1).strip():
        return {"ok": False, "errors": ["self-test result not found in DOM"]}
    return json.loads(html.unescape(m.group(1)))


def screenshot_raw(exe, size, query, path):
    path = Path(path).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    run_browser(exe, INDEX.as_uri() + "?" + query, size, ["--virtual-time-budget=20000", f"--screenshot={path}"])
    return path.exists() and path.stat().st_size > 0


def run_raw(exe, do_shots, shots_dir, results, min_free_mb, max_wait):
    print("browser:", exe)
    ok = True
    for size in SIZES:
        f = wait_for_memory(min_free_mb, max_wait)
        print(f"[{size[0]}x{size[1]}] free memory: {f} MB", flush=True)
        r = selftest_raw(exe, size)
        results[f"{size[0]}x{size[1]}"] = r
        good = bool(r.get("ok")) and not r.get("errors")
        ok = ok and good
        print(f"  {'PASS' if good else 'FAIL'}: {json.dumps(r, ensure_ascii=False)[:600]}", flush=True)
    if do_shots:
        for name, size, q in SHOTS:
            wait_for_memory(min_free_mb, max_wait)
            done = screenshot_raw(exe, size, q + "&nohelp=1", shots_dir / name)
            print(f"  screenshot {name}: {'ok' if done else 'FAILED'}", flush=True)
            ok = ok and done
    return ok


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", help="directory for screenshots")
    ap.add_argument("--min-free-mb", type=int, default=1000)
    ap.add_argument("--max-wait", type=int, default=600, help="seconds to wait for free memory")
    ap.add_argument("--raw", action="store_true", help="skip Playwright, launch the browser executable directly")
    args = ap.parse_args(argv)
    shots_dir = None
    if args.shots:
        shots_dir = Path(args.shots)
        if not shots_dir.is_absolute():
            shots_dir = ROOT / shots_dir
        shots_dir.mkdir(parents=True, exist_ok=True)
    results = {}
    lock = shared_lock()
    with (lock if lock is not None else contextlib.nullcontext()):
        if lock is None:
            wait_for_memory(args.min_free_mb, args.max_wait)
        ok = None
        if not args.raw and playwright_available():
            ok = run_playwright(bool(shots_dir), shots_dir, results)
        if ok is None:
            exe = find_browser()
            if not exe:
                print("no Edge / Chrome found: browser check NOT run")
                return 2
            ok = run_raw(exe, bool(shots_dir), shots_dir, results, args.min_free_mb, args.max_wait)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
