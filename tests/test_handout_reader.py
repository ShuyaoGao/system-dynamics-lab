# -*- coding: utf-8 -*-
"""The 「讲义」 mode: play/js/handout.js holds all 28 handout pages, play/js/answers.js gives every question on them a
reference answer and points only at models that exist, and nothing in either file needs the network."""
import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from jsrun import NODE  # noqa: E402

JS = r"""
var fs = require('fs'), vm = require('vm'), ctx = { console: console, Math: Math, JSON: JSON };
ctx.window = ctx; vm.createContext(ctx);
['expr', 'engine', 'loops', 'models', 'lecture', 'handout', 'answers'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(process.argv[1] + '/play/js/' + f + '.js', 'utf8'), ctx, { filename: f });
});
var H = ctx.HANDOUT, Q = ctx.HANDOUT_QA;
console.log(JSON.stringify({
  pages: H.pages.map(function (p) { return { title: p.title, part: p.part, html: p.html }; }),
  defs: H.defs.length, css: H.css.length, widgets: String(H.widgets).length,
  models: Q.models, items: Q.items,
  ids: ctx.SDModels.all.map(function (m) { return m.id; }),
  answers: ctx.SDModels.all.reduce(function (o, m) { o[m.id] = m.a || []; return o; }, {})
}));
"""


@unittest.skipIf(NODE is None, "Node.js not installed")
class HandoutReader(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run([NODE, "-e", JS, str(ROOT)], capture_output=True, text=True, encoding="utf-8", check=True)
        cls.d = json.loads(out.stdout)

    def test_all_pages_and_figures_are_there(self):
        pages = self.d["pages"]
        self.assertEqual(len(pages), 28)
        self.assertEqual([p["title"].split(" · ")[0] for p in pages[1:]], [str(i) for i in range(1, 28)])
        self.assertGreaterEqual(sum(p["html"].count("<svg") for p in pages), 24)
        self.assertGreaterEqual(sum(p["html"].count("<table") for p in pages), 18)
        self.assertTrue(self.d["defs"] > 50 and self.d["css"] > 5000 and self.d["widgets"] > 5000)
        for p in pages:
            self.assertGreater(len(re.sub(r"<[^>]+>", "", p["html"])), 200, p["title"])

    def test_nothing_needs_the_network(self):
        for f in ("handout.js", "answers.js", "reader.js"):
            src = (ROOT / "play" / "js" / f).read_text(encoding="utf-8")
            self.assertNotRegex(src, r"https?://|fetch\(|XMLHttpRequest|<script|@gmail", f)

    def test_every_question_has_an_answer(self):
        pages, items = self.d["pages"], self.d["items"]
        for i, p in enumerate(pages[1:], start=1):
            asked = p["html"].count('class="box think"') + p["html"].count('class="try"')
            here = [it for it in items if it["p"] == i]
            for kind, cls in (("think", 'class="box think"'), ("try", 'class="try"')):
                got = sorted(it.get("n", 0) for it in here if it["at"] == kind)
                self.assertEqual(got, list(range(p["html"].count(cls))), "page %d: %s boxes and answers do not match" % (i, kind))
            self.assertGreaterEqual(len(here), asked, i)
        # every page of the three parts that asks nothing still gets a worked example or a self-test on the key pages
        for must in (8, 9, 10, 12, 13, 20, 21, 22, 23, 24, 25, 26):
            self.assertTrue(any(it["p"] == must for it in items), must)

    def test_answers_are_real_and_point_at_existing_models(self):
        ids = set(self.d["ids"])
        self.assertGreaterEqual(len(self.d["items"]), 36)
        for it in self.d["items"]:
            self.assertIn(it["at"], ("think", "try", "h3", "sel", "end"), it["title"])
            paras = it.get("a") or self.d["answers"].get(it.get("from"), [])
            self.assertTrue(paras, it["title"])
            self.assertGreater(sum(len(re.sub(r"<[^>]+>", "", t)) for t in paras), 80, it["title"])
            if it["at"] == "h3":
                self.assertIn(it["find"], self.d["pages"][it["p"]]["html"], it["title"])
            for mid in it.get("models", []) + ([it["from"]] if it.get("from") else []):
                self.assertIn(mid, ids, it["title"])
        for pg, lst in self.d["models"].items():
            self.assertTrue(1 <= int(pg) <= 27 and lst)
            for mid in lst:
                self.assertIn(mid, ids, pg)


if __name__ == "__main__":
    unittest.main()
