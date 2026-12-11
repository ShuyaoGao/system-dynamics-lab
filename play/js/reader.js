/* 「讲义」模式的外壳：把 handout.js 里的 28 页放进一个 shadow root（样式和 id 都不外泄），加上目录、翻页、
 * 每页「对应的可运行模型」，并把 answers.js 里的参考答案插到相应的题目后面。讲义自带的小模拟器照常能拖。
 *   Reader.mount(host, { openModel(id), modelName(id), modelAnswer(id) })   建好（只建一次）
 *   Reader.show(i) / Reader.page() / Reader.count()                          翻到第 i 页（0 = 封面）
 *   Reader.audit()                                                           自检用：每页的图、题、答案、模型按钮数 */
(function (root) {
  'use strict';
  var H = root.HANDOUT, QA = root.HANDOUT_QA || { models: {}, items: [] };
  var sh = null, host = null, api = null, cur = 0, pages = [], misses = [];
  var KEY = 'sdl_reader_page', FSK = 'sdl_reader_fs';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 隐私模式 */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function $(s) { return sh.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(sh.querySelectorAll(s)); }

  var SHELL_CSS = [
    ':host{height:100%;overflow:hidden;border-radius:14px;border:1px solid var(--line)}',
    '.shell{display:grid;grid-template-columns:250px minmax(0,1fr);height:100%}',
    '.rtoc{overflow-y:auto;border-right:1px solid var(--line);background:var(--paper);padding:10px 8px 30px;scrollbar-width:thin}',
    '.rtoc .part{font-size:.72em;color:var(--muted);margin:14px 0 4px 8px;font-weight:700;letter-spacing:.05em}',
    '.rtoc a{display:flex;gap:8px;align-items:baseline;padding:6px 10px;border-radius:8px;color:var(--ink);text-decoration:none;font-size:.84em;line-height:1.45;cursor:pointer}',
    '.rtoc a:hover{background:var(--accent-bg)}',
    '.rtoc a.cur{background:var(--accent-bg);color:var(--accent);font-weight:700;box-shadow:inset 3px 0 0 var(--accent)}',
    '.rtoc a small{margin-left:auto;flex:none;color:var(--muted);font-weight:400;font-size:.7em}',
    '.fig svg{max-height:380px}',
    '.rmain{overflow-y:auto;scrollbar-width:thin;position:relative}',
    '.rbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;padding:8px 16px;background:var(--paper);border-bottom:1px solid var(--line)}',
    '.rbar .ttl{flex:1;min-width:0;font-weight:700;font-size:.9em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.rbar button,.rbar select{border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:9px;height:32px;padding:0 11px;font-size:13px;cursor:pointer;white-space:nowrap;flex:none}',
    '.rbar button:hover{border-color:var(--accent);color:var(--accent)}',
    '.rbar button:disabled{opacity:.35;cursor:default}',
    '.rbar select{display:none;max-width:46vw}',
    '.rbar .pn{font-size:.78em;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.rprog{height:3px;background:var(--line)}.rprog i{display:block;height:3px;width:0;background:var(--accent);transition:width .25s}',
    '.rbody{padding:10px 20px 60px}',
    '.page{display:none}.page.active{display:block}',
    '.cta{display:none}',
    '.xl{color:var(--accent)}',
    /* 这一页对应的模型 */
    '.mods{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:9px 12px;margin:12px 0 4px;font-size:.82em}',
    '.mods b{display:block;font-size:.76em;color:var(--muted);letter-spacing:.04em;margin-bottom:5px}',
    '.mb{display:inline-flex;align-items:center;gap:5px;margin:3px 6px 3px 0;padding:5px 11px;border-radius:99px;border:1px solid var(--accent);background:var(--accent-bg);color:var(--accent);font-size:.8em;font-weight:600;cursor:pointer;line-height:1.3}',
    '.mb:hover{background:var(--accent);color:var(--on-accent)}',
    '.mb::before{content:"▶";font-size:.62em}',
    /* 参考答案 */
    'details.ans{margin:10px 0 16px;border:1px solid var(--green);border-left-width:4px;border-radius:12px;background:var(--paper);overflow:hidden}',
    'details.ans>summary{cursor:pointer;padding:9px 14px;font-weight:700;font-size:.9em;color:var(--green);list-style:none;display:flex;gap:8px;align-items:center}',
    'details.ans>summary::-webkit-details-marker{display:none}',
    'details.ans>summary::before{content:"▸";transition:transform .15s}',
    'details.ans[open]>summary::before{transform:rotate(90deg)}',
    'details.ans>summary small{margin-left:auto;font-weight:400;color:var(--muted);font-size:.74em}',
    'details.ans .ab{padding:2px 14px 12px;font-size:.93em}',
    'details.ans .ab p{margin:.5em 0}',
    'details.ans .go{margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)}',
    '.rfoot{display:flex;justify-content:space-between;gap:10px;margin:26px auto 0;max-width:800px}',
    '.rfoot button{flex:1;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:12px;padding:11px 14px;font-size:.9em;cursor:pointer;text-align:left}',
    '.rfoot button.nx{text-align:right;background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:700}',
    '.rfoot button:disabled{visibility:hidden}',
    '.rfoot small{display:block;font-weight:400;opacity:.75;font-size:.72em}',
    '@media (max-width:820px){.shell{grid-template-columns:1fr}.rtoc{display:none}.rbar select{display:block}.rbar .ttl,.rbar .pn,.rbar .fs,.rbar .lbl{display:none}.rbar{padding:6px 8px;gap:6px}.rbar select{flex:1;min-width:0;max-width:none}.rbody{padding:8px 12px 90px}}'
  ].join('\n');

  function modsHtml(ids, label) {
    var bs = (ids || []).filter(function (id) { return api.modelName(id); }).map(function (id) { return '<button class="mb" data-open="' + esc(id) + '">' + esc(api.modelName(id)) + '</button>'; }).join('');
    return bs ? (label ? '<b>' + esc(label) + '</b>' : '') + bs : '';
  }
  function ansEl(it) {
    var paras = (it.a || []).slice();
    if (!paras.length && it.from) paras = (api.modelAnswer(it.from) || []).map(esc);
    var d = document.createElement('details'); d.className = 'ans';
    d.innerHTML = '<summary>' + esc(it.title) + '<small>点开看</small></summary><div class="ab">' + paras.map(function (t) { return '<p>' + t + '</p>'; }).join('') +
      (it.models && it.models.length ? '<div class="go">' + modsHtml(it.models, '') + '</div>' : '') + '</div>';
    return d;
  }
  function place(pageEl, it) {
    var d = ansEl(it), t = null;
    if (it.at === 'think') t = pageEl.querySelectorAll('.box.think')[it.n || 0];
    else if (it.at === 'try') { t = pageEl.querySelectorAll('.try')[it.n || 0]; if (t && t.closest('.sim')) t = t.closest('.sim'); }
    else if (it.at === 'sel') t = pageEl.querySelectorAll(it.sel)[it.n || 0];
    else if (it.at === 'h3') {
      var hs = Array.prototype.slice.call(pageEl.querySelectorAll('h3')), h = hs.filter(function (x) { return x.textContent.indexOf(it.find) >= 0; })[0];
      if (h) { t = h; while (t.nextElementSibling && t.nextElementSibling.tagName !== 'H3' && !t.nextElementSibling.classList.contains('rfoot')) t = t.nextElementSibling; }
    }
    if (it.at !== 'end' && !t) misses.push('p' + it.p + ' ' + it.at + ' ' + (it.find || it.n || 0));
    if (t) t.insertAdjacentElement('afterend', d); else pageEl.insertBefore(d, pageEl.querySelector('.rfoot'));
  }

  function mount(h, a) {
    if (sh) return;
    host = h; api = a; sh = host.attachShadow({ mode: 'open' });
    var toc = '', last = null, opts = '';
    H.pages.forEach(function (p, i) {
      if (p.part !== last) { toc += '<div class="part">' + esc(p.part) + '</div>'; last = p.part; }
      var n = (QA.models[i] || []).length;
      toc += '<a data-i="' + i + '">' + esc(p.title) + (n ? '<small>' + n + ' 个模型</small>' : '') + '</a>';
      opts += '<option value="' + i + '">' + esc(p.title) + '</option>';
    });
    sh.innerHTML = '<style>' + H.css + '\n' + SHELL_CSS + '</style>' + H.defs +
      '<div class="shell"><nav class="rtoc" aria-label="讲义目录">' + toc + '</nav><div class="rmain">' +
      '<div class="rbar"><button class="pv" title="上一页（←）">←<span class="lbl"> 上一页</span></button><span class="ttl"></span><select aria-label="跳到某一页">' + opts + '</select><span class="pn"></span>' +
      '<button class="fs" data-d="-1" title="字小一点">A−</button><button class="fs" data-d="1" title="字大一点">A+</button><button class="nx" title="下一页（→）"><span class="lbl">下一页 </span>→</button></div>' +
      '<div class="rprog"><i></i></div><div class="rbody">' +
      H.pages.map(function (p) { return '<section class="page">' + p.html + '</section>'; }).join('') + '</div></div></div>';
    pages = $$('.page');
    H.widgets($, $$);                                              // 讲义自带的画图和小模拟器
    pages.forEach(function (pg, i) {
      var first = pg.querySelector('h2, h1');
      var mh = modsHtml(QA.models[i], '这一页对应的可运行模型（点一下，在建模台里打开）');
      if (mh && first) { var box = document.createElement('div'); box.className = 'mods'; box.innerHTML = mh; first.insertAdjacentElement('afterend', box); }
      var f = document.createElement('div'); f.className = 'rfoot';
      f.innerHTML = '<button class="pv"' + (i ? '' : ' disabled') + '><small>上一页</small>' + esc(i ? H.pages[i - 1].title : '') + '</button>' +
        '<button class="nx"' + (i < pages.length - 1 ? '' : ' disabled') + '><small>下一页</small>' + esc(i < pages.length - 1 ? H.pages[i + 1].title : '') + '</button>';
      pg.appendChild(f);
    });
    QA.items.forEach(function (it) { if (pages[it.p]) place(pages[it.p], it); });
    sh.addEventListener('click', function (ev) {
      var t = ev.target, x;
      if ((x = t.closest('[data-open]'))) { api.openModel(x.getAttribute('data-open')); return; }
      if ((x = t.closest('[data-go]'))) { ev.preventDefault(); show(+x.getAttribute('data-go')); return; }
      if ((x = t.closest('.rtoc a'))) { show(+x.getAttribute('data-i')); return; }
      if ((x = t.closest('.cta'))) { show(1); return; }
      if (t.closest('.pv')) { show(cur - 1); return; }
      if (t.closest('.nx')) { show(cur + 1); return; }
      if ((x = t.closest('.fs'))) { setFs(fs + 0.1 * +x.getAttribute('data-d')); }
    });
    $('.rbar select').addEventListener('change', function () { show(+this.value); });
    setFs(parseFloat(lsGet(FSK)) || 1);
    var sv = parseInt(lsGet(KEY), 10);
    show(isNaN(sv) ? 0 : sv, true);
  }
  var fs = 1;
  function setFs(v) { fs = Math.max(0.8, Math.min(1.4, v)); host.style.setProperty('--fs', fs.toFixed(2)); lsSet(FSK, fs.toFixed(2)); }
  function show(i, quiet) {
    if (!sh) return;
    i = Math.max(0, Math.min(pages.length - 1, i | 0));
    pages[cur].classList.remove('active'); cur = i; pages[cur].classList.add('active');
    $('.rbar .ttl').textContent = H.pages[cur].title;
    $('.rbar .pn').textContent = cur === 0 ? '封面' : cur + ' / ' + (pages.length - 1);
    $('.rbar select').value = String(cur);
    $('.rbar .pv').disabled = cur === 0; $('.rbar .nx').disabled = cur === pages.length - 1;
    $('.rprog i').style.width = (cur / (pages.length - 1) * 100) + '%';
    $$('.rtoc a').forEach(function (a, j) { a.classList.toggle('cur', j === cur); if (j === cur && a.scrollIntoView && !quiet) a.scrollIntoView({ block: 'nearest' }); });
    $('.rmain').scrollTop = 0;
    if (!quiet) lsSet(KEY, String(cur));
  }
  function setTheme(t) { if (host) host.setAttribute('data-theme', t === 'light' ? 'light' : 'dark'); }
  function audit() {
    return { misses: misses.slice(), pages: pages.map(function (pg, i) {
      var svgs = Array.prototype.slice.call(pg.querySelectorAll('svg'));
      return { i: i, title: H.pages[i].title, svg: svgs.length, emptySvg: svgs.filter(function (s) { return !s.childNodes.length; }).length,
               think: pg.querySelectorAll('.box.think').length, tries: pg.querySelectorAll('.try').length, ans: pg.querySelectorAll('details.ans').length,
               emptyAns: Array.prototype.slice.call(pg.querySelectorAll('details.ans')).filter(function (d) { return d.querySelectorAll('.ab p').length < 1; }).length,
               open: Array.prototype.slice.call(pg.querySelectorAll('[data-open]')).map(function (b) { return b.getAttribute('data-open'); }) };
    }) };
  }

  root.Reader = { mount: mount, show: show, page: function () { return cur; }, count: function () { return H.pages.length; }, setTheme: setTheme, audit: audit,
                  mounted: function () { return !!sh; }, root: function () { return sh; } };
})(typeof window !== 'undefined' ? window : this);
