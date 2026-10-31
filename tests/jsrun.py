# -*- coding: utf-8 -*-
"""Run the page's JavaScript (expr / engine / loops / models) through Node for the tests (tests/js/run_parity.js)."""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
HARNESS = ROOT / "tests" / "js" / "run_parity.js"


def run_js(request, timeout=600):
    with tempfile.TemporaryDirectory() as td:
        req, out = Path(td) / "req.json", Path(td) / "out.json"
        req.write_text(json.dumps(request), encoding="utf-8")
        subprocess.run([NODE, str(HARNESS), str(req), str(out)], check=True, timeout=timeout,
                       env=dict(os.environ, NODE_OPTIONS="--max-old-space-size=512"))
        return json.loads(out.read_text(encoding="utf-8"))
