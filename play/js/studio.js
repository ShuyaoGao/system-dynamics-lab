/* SD Studio 的页面逻辑。
 *   左侧目录（常驻，可收起；窄屏是抽屉）：首页 / 导览 / 讲义 / 练习 + 我的画板 + 按类别或按讲义页码分好的全部案例
 *   四个页面：首页、建模台（回路图 / 存量流量图 + 参数区 + 曲线 + 说明·方程·回路·相图·敏感性）、讲义、练习
 *   导览：逐个播放一个分类里的案例（回路图推一下 → 存量流量图跑曲线），播放条可暂停、上一个 / 下一个、调速度、关掉自动下一个
 *   保存 / 载入 / 导出、撤销 / 重做、键盘、自检（?selftest=1）。 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var QS = new URLSearchParams(location.search), CR = window.CREDITS || {};
  var LS_CUR = 'sdl_current', LS_SAVED = 'sdl_saved', LS_HELP = 'sdl_help_seen', LS_TASKS = 'sdl_tasks', LS_BOARDS = 'sdl_boards', LS_SPEED = 'sdl_speed', LS_NAV = 'sdl_nav', LS_TOUR = 'sdl_tour_auto';
  var NOSAVE = QS.has('selftest') || QS.has('shot');      // 自检和截图时不动浏览器里存的东西
  var TEST = QS.has('selftest');

  var S = { page: 'home', view: 'cld', model: null, run: null, runB: null, runBLabel: '', cursor: 1, cursorIdx: 0, panel: 'about', tasks: {}, ended: false,
            errors: {}, loopHi: null, anim: null, restored: false, pushes: 0, phasePair: null, derived: null, needFit: {}, speed: 1, group: 'cat',
            sideOpen: { board: true, easy: true, arch: true, m1_steps: true, m2_tub: true, m3_all4: true, m3_exp: true } };

  /* 模块：<body data-module="loops|stocks|behavior|full">，见 js/modules.js；没有这个属性就是完整版 */
  var MODS = window.SDL_MODULES || {}, MOD_ID = document.body.getAttribute('data-module') || 'full';
  if (!MODS[MOD_ID]) MOD_ID = 'full';
  if (MOD_ID !== 'full') LS_CUR += '_' + MOD_ID;            // 每个模块记住自己上次打开的模型；画板和练习进度各模块共用
  var CFG = MODS[MOD_ID] || { n: 4, views: ['cld', 'sfd'], chart: true, dock: { presets: true, params: true, time: true, run: true, compare: true, gain: true, files: true }, panels: ['about', 'eq', 'loops', 'phase', 'sens'], reader: true, groups: null, tasks: null, full: '完整版', title: '完整版' };
  var FULL = !CFG.groups, HAS_READER = !!CFG.reader && !!window.Reader;
  function hasView(v) { return CFG.views.indexOf(v) >= 0; }
  function hasPanel(p) { return CFG.panels.indexOf(p) >= 0; }
  var RAW = {}; SDModels.all.forEach(function (m) { RAW[m.id] = m; }); ((window.SDLessons || {}).list || []).forEach(function (m) { RAW[m.id] = m; });
  function getModel(id) { return SDModels.get(id) || (window.SDLessons ? SDLessons.get(id) : null); }
  var ALL = FULL ? SDModels.all : (function () { var seen = {}, out = []; CFG.groups.forEach(function (g) { g.items.forEach(function (id) { if (!seen[id] && RAW[id]) { seen[id] = 1; out.push(RAW[id]); } }); }); return out; })();
  S.view = CFG.views[0];
  (function moduleUi() {                                   // 按模块收起用不到的部分
    document.body.classList.add('mod-' + MOD_ID);
    var hide = function (el, h) { if (el) { el.hidden = !!h; el.style.display = h ? 'none' : ''; } };
    hide($('#view-tabs'), CFG.views.length < 2);
    $$('#view-tabs button').forEach(function (b) { hide(b, !hasView(b.dataset.view)); });
    hide($('.chart-card'), !CFG.chart);
    $$('#ptabs button').forEach(function (b) { hide(b, !hasPanel(b.dataset.panel)); });
    $$('.nav-link[data-go="read"]').forEach(function (b) { hide(b, !HAS_READER); });
    hide($('#side-group'), !FULL);
    var sm = $('.brand-t small'); if (sm) sm.textContent = CFG.full || '系统动力学建模台';
  })();

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg, ms) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, ms || 1900); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function fmt(v) { return Charts.fmt(v); }
  function copyModel(m) { return JSON.parse(JSON.stringify(m)); }
  function narrow() { return window.matchMedia ? window.matchMedia('(max-width: 900px)').matches : window.innerWidth <= 900; }
  function fillRange(el) { var lo = +el.min || 0, hi = el.max === '' ? 100 : +el.max, p = hi > lo ? (el.value - lo) / (hi - lo) * 100 : 0; el.style.setProperty('--fill', Math.max(0, Math.min(100, p)) + '%'); }
  function fillRanges(root) { Array.prototype.forEach.call((root || document).querySelectorAll('input[type=range]'), fillRange); }
  document.addEventListener('input', function (ev) { if (ev.target && ev.target.type === 'range') fillRange(ev.target); });

  /* ------------------------------------------------------------------ 图标 */
  var IC = {
    select: '<path d="M3.5 2.5l8.5 4-3.4 1.2 2 3.6-1.6.9-2.1-3.6L4.4 11z" fill="currentColor" stroke="none"/>',
    stock: '<rect x="2" y="4" width="12" height="8" rx="2"/><path d="M2 6.5h12" opacity=".55"/>',
    flow: '<path d="M1 8h3.5M11.5 8H15M13 6l2 2-2 2"/><path d="M5 5.2l6 5.6V5.2l-6 5.6z"/>',
    aux: '<circle cx="8" cy="8" r="5"/>',
    param: '<path d="M8 2.5L13.5 8 8 13.5 2.5 8z"/>',
    lookup: '<path d="M2.5 2.5v11h11"/><path d="M4 11.5c3.2-.2 3.6-6.2 8.8-7"/>',
    'delete': '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
    node: '<rect x="1.5" y="5" width="13" height="6" rx="3"/>',
    link: '<path d="M3 12.5C3.5 6 8.5 3.5 13 4.5"/><path d="M10.4 2.6L13.2 4.5l-2 2.6"/>',
    undo: '<path d="M5.5 3.5l-3 3 3 3"/><path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7"/>',
    redo: '<path d="M10.5 3.5l3 3-3 3"/><path d="M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9"/>',
    fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
    circle: '<circle cx="8" cy="8" r="5.5" stroke-dasharray="2.3 2.3"/>',
    push: '<path d="M5 3l8 5-8 5z" fill="currentColor"/>',
    max: '<path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/>',
    stop: '<path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.2"/><path d="M3 2.3v3.2h3.2"/>',
    derive: '<circle cx="4" cy="4" r="2"/><circle cx="12" cy="12" r="2"/><path d="M6 4h4a2 2 0 0 1 2 2v4"/>',
    play: '<path d="M5 3l8 5-8 5z" fill="currentColor"/>',
    pause: '<path d="M5 3v10M11 3v10" stroke-width="2.4"/>',
    book: '<path d="M8 4.2C6.5 3 4.5 2.7 2.5 3v9.5c2-.3 4 0 5.5 1.2 1.5-1.2 3.5-1.5 5.5-1.2V3c-2-.3-4 0-5.5 1.2zM8 4.2v9.5"/>',
    plus: '<path d="M8 3v10M3 8h10" stroke-width="2"/>',
    check: '<rect x="2.5" y="2.5" width="11" height="11" rx="3"/><path d="M5.3 8.2l1.9 1.9 3.6-4"/>',
    sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>',
    moon: '<path d="M13 9.6A5.5 5.5 0 1 1 6.4 3a4.5 4.5 0 0 0 6.6 6.6z"/>',
    grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
    loop: '<path d="M3.5 8a4.5 4.5 0 0 1 7.9-2.9M12.5 8a4.5 4.5 0 0 1-7.9 2.9"/><path d="M11.6 2.6v2.7H8.9M4.4 13.4v-2.7h2.7"/>',
    spark: '<path d="M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z"/>',
    layers: '<path d="M8 2l6 3.2-6 3.2-6-3.2z"/><path d="M2 8.2l6 3.2 6-3.2M2 11.2l6 3.2 6-3.2" opacity=".6"/>'
  };
  function ic(k, size) { var z = size || 15; return '<svg viewBox="0 0 16 16" width="' + z + '" height="' + z + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[k] || '') + '</svg>'; }

  /* ------------------------------------------------------------------ 编辑器 */
  var cld = CLD.create($('#stage-cld'), { onChange: function () { onModelEdited(); renderLoops(); renderEditor(); }, onSelect: function () { renderEditor(); }, onPush: function () { S.pushes++; startAnim(); checkTasks(); } });
  var sfd = SFD.create($('#stage-sfd'), { onChange: function () { onModelEdited(true); }, onSelect: function () { renderEditor(); }, onEdit: function (id) { sfd.select(id); renderEditor(); },
                                        onFlowPick: function (stage) { hint(stage === 1 ? '加流量：先点来源存量（点空白处 = 云），再点目标存量' : stage === 2 ? '再点目标存量（点空白处 = 流到云里）' : ''); } });
  cld.gain = 1.2;
  function hint(text) { var h = $('#stage-hint'); h.textContent = text; h.hidden = !text; }

  /* ------------------------------------------------------------------ 模型 */
  function loadModel(m, keepView, noHist) {
    S.model = m;
    if (!noHist) S.needFit = { cld: true, sfd: true };
    m.time = m.time || { start: 0, end: 50, dt: 0.25, method: 'euler' };
    m.cld = m.cld || { nodes: [], edges: [] }; m.plots = m.plots || {}; m.elements = m.elements || [];
    S.runB = null; S.runBLabel = ''; S.loopHi = null; S.quiz = null; S.phasePair = null; S.cursor = 1; S.mc = null;
    cld.setModel(m.cld); cld.reset(); sfd.setModel(m); sfd.setHighlight([]);
    $('#model-name').textContent = m.name || '未命名模型';
    $('#model-src').textContent = m.source ? ((m.chapter ? '第 ' + m.chapter + ' 讲 · ' : '') + m.source) : '自建模型';
    if (!keepView) setView(m.cld.nodes.length ? S.view : 'sfd');
    renderDock(); runModel(); renderEditor();
    fitVisible();
    if (!noHist) histReset();
    sideMark(); renderCrumb();
    scheduleAutosave();
  }
  function fitVisible() { if (S.page !== 'studio') return; if (S.needFit[S.view]) { (S.view === 'cld' ? cld : sfd).fit(); S.needFit[S.view] = false; } }
  function loadBuiltin(id) { var m = getModel(id); if (m) loadModel(m); return m; }

  function setStatus(h) { var el = $('#run-status'); if (el) el.innerHTML = h; }
  function runModel(opts) {
    opts = opts || {};
    var res = SDEngine.run(S.model, {});
    S.errors = {};
    if (!res.ok) {
      S.run = null; res.errors.forEach(function (e) { if (e.id) S.errors[e.id] = e.message; });
      sfd.setErrors(S.errors); sfd.setValues(null);
      setStatus('<span class="bad">方程有问题：</span>' + esc(res.errors.map(function (e) { return (e.id ? e.id + '：' : '') + e.message; }).join('；')));
    } else {
      S.run = res; sfd.setErrors({});
      setStatus((res.errors.length ? '<span class="bad">' + esc(res.errors[0].message) + '</span> ' : '') +
        '<span class="ok">● ' + (res.method === 'rk4' ? 'RK4' : '欧拉') + ' · ' + res.n + ' 步 · dt = ' + fmt(res.dt) + '</span>');
    }
    if (opts.sweep && S.run) sweepCursor(opts.sweepMs || (TEST ? 300 : 2400 / S.speed)); else setCursor(S.cursor);
    S.derived = null;
    renderChart(); renderPanel(); checkTasks();
    return res;
  }
  function valuesAt(idx) {
    var v = {}; if (!S.run) return v;
    Object.keys(S.run.series).forEach(function (k) { v[k] = S.run.series[k][idx]; });
    (S.model.elements || []).forEach(function (e) { if (e.type === 'param') v[e.id] = +e.value; });
    return v;
  }
  function setCursor(frac) {
    S.cursor = Math.max(0, Math.min(1, frac));
    if (S.run) { S.cursorIdx = Math.round(S.cursor * S.run.n); sfd.setValues(valuesAt(S.cursorIdx)); }
    var c = $('#cursor'); c.value = Math.round(S.cursor * 1000); fillRange(c);
    renderChart(); if (S.panel === 'eq' || S.panel === 'phase') renderPanel();
  }
  function sweepCursor(ms) {
    if (S.anim) cancelAnimationFrame(S.anim);
    var t0 = performance.now();
    (function step(now) {
      var f = Math.min(1, (now - t0) / ms);
      setCursor(f);
      if (f < 1 && !S.ended) S.anim = requestAnimationFrame(step); else S.anim = null;
    })(t0);
  }
  function stopSweep() { if (S.anim) { cancelAnimationFrame(S.anim); S.anim = null; } }

  function onModelEdited(fromSfd) {
    if (S.model.builtin) {                                  // 改了内置案例：自动另存成「我的画板」里的一块，原案例不动
      S.model.builtin = null; S.model.name = S.model.name.replace(/（已修改）$/, '') + '（已修改）'; $('#model-name').textContent = S.model.name;
      if (!S.model.boardId) { S.model.boardId = uid(); boardUpsert(S.model); toast('已另存到左侧「我的画板」，原案例不受影响', 2600); }
      renderCrumb();
    }
    if (fromSfd) { renderDock(); runModel(); renderEditor(); } else renderLoops();
    scheduleAutosave(); histSoon(); checkTasks();
  }
  /* 撤销 / 重做：每次改动后把整个模型存一份快照（连续拖动合并成一步） */
  var HI = { stack: [], pos: -1, t: null };
  function histReset() { clearTimeout(HI.t); HI.t = null; HI.stack = [JSON.stringify(S.model)]; HI.pos = 0; }
  function histPush() {
    clearTimeout(HI.t); HI.t = null;
    var j = JSON.stringify(S.model); if (j === HI.stack[HI.pos]) return;
    HI.stack = HI.stack.slice(0, HI.pos + 1); HI.stack.push(j);
    if (HI.stack.length > 80) HI.stack.shift();
    HI.pos = HI.stack.length - 1;
  }
  function histSoon() { clearTimeout(HI.t); HI.t = setTimeout(histPush, 450); }
  function histGo(d) {
    if (HI.t) histPush();
    var np = HI.pos + d;
    if (np < 0 || np >= HI.stack.length) { toast(d < 0 ? '没有可以撤销的了' : '没有可以重做的了'); return false; }
    HI.pos = np; loadModel(JSON.parse(HI.stack[np]), true, true);
    toast(d < 0 ? '已撤销' : '已重做', 900); return true;
  }
  var autosaveT = null;
  function scheduleAutosave() { clearTimeout(autosaveT); autosaveT = setTimeout(function () { if (S.model.boardId) boardUpsert(S.model); if (!NOSAVE) lsSet(LS_CUR, JSON.stringify(S.model)); }, 400); }

  /* ------------------------------------------------------------------ 我的画板（存在这个浏览器里） */
  function uid() { return 'b' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }
  var BOARDS = (function () {
    var b = null;
    if (!NOSAVE) {
      try { b = JSON.parse(lsGet(LS_BOARDS) || 'null'); } catch (e) { b = null; }
      if (!Array.isArray(b)) {                              // 旧版「保存到浏览器」的模型搬过来
        b = [];
        try { JSON.parse(lsGet(LS_SAVED) || '[]').forEach(function (x) { if (x && x.model) { var id = uid() + b.length; x.model.boardId = id; b.push({ id: id, name: x.name || x.model.name, model: x.model, at: x.at }); } }); } catch (e2) { b = []; }
      }
    }
    return b || [];
  })();
  function boardsSave() { if (NOSAVE) return true; var ok = lsSet(LS_BOARDS, JSON.stringify(BOARDS)); if (!ok && !boardsSave.warned) { boardsSave.warned = true; toast('浏览器不允许保存（隐私模式或空间满了），请用「下载 .json」', 3200); } return ok; }
  function boardGet(id) { return BOARDS.filter(function (b) { return b.id === id; })[0] || null; }
  function boardUpsert(m) {
    var b = boardGet(m.boardId), fresh = !b, renamed = b && b.name !== m.name;
    if (!b) { b = { id: m.boardId }; BOARDS.unshift(b); }
    b.name = m.name || '未命名画板'; b.model = copyModel(m); b.at = new Date().toISOString();
    boardsSave(); if (fresh || renamed) { renderSide(); if (S.page === 'home') renderHome(); }
    return b;
  }
  function newBoard(model, name) {
    var m = model ? copyModel(model) : SDModels.blank(), n = BOARDS.length + 1;
    m.builtin = null; m.boardId = uid(); m.name = name || ('新画板 ' + n);
    if (!model) { m.source = '自建'; }
    tourStop(true);
    boardUpsert(m); setPage('studio'); loadModel(m);
    return m;
  }
  function boardOpen(id) { var b = boardGet(id); if (!b) return null; var m = copyModel(b.model); m.boardId = b.id; m.builtin = null; tourStop(true); setPage('studio'); loadModel(m); return m; }
  function boardRename(id, name) {
    var b = boardGet(id); if (!b || !name) return false;
    b.name = name; b.model.name = name; if (S.model.boardId === id) { S.model.name = name; $('#model-name').textContent = name; renderPanel(); renderCrumb(); }
    boardsSave(); renderSide(); return true;
  }
  function boardDelete(id) {
    var n = BOARDS.length; BOARDS = BOARDS.filter(function (b) { return b.id !== id; });
    if (BOARDS.length === n) return false;
    boardsSave();
    if (S.model.boardId === id) { clearTimeout(autosaveT); loadBuiltin(ALL[0].id); }
    renderSide(); if (S.page === 'home') renderHome(); return true;
  }

  /* ------------------------------------------------------------------ 分类 */
  var CATS = [
    { key: 'easy', title: '入门 · 简单小模型', short: '入门', color: '#34d399', icon: 'spark', tip: '只有三五个元素，适合第一次上手' },
    { key: 'arch', title: '知识点 · 八个系统基模', short: '系统基模', color: '#a78bfa', icon: 'loop', tip: '八个常见剧本，各一张回路图加一个能跑的模型' },
    { key: 'fig', title: '知识点 · 讲义图表与模拟器', short: '讲义图表', color: '#38bdf8', icon: 'grid', tip: '讲义上的原图和带滑块的小模拟器' },
    { key: 'case', title: '课堂案例 · 讲义点到的例子', short: '课堂案例', color: '#fb923c', icon: 'layers', tip: '讲义里一句话带过的例子，这里展开成完整模型' },
    { key: 'course', title: '课程 16 讲 · 经典模型', short: '经典模型', color: '#60a5fa', icon: 'stock', tip: 'SIR、Bass、啤酒游戏、世界模型……' },
    { key: 'answer', title: '课后题 · 讲义思考题参考答案', short: '思考题答案', color: '#f472b6', icon: 'check', tip: '讲义里每道「想一想 / 课堂练习」各有一个模型当答案' },
    { key: 'big', title: '扩展 · 大型综合案例', short: '大型案例', color: '#fbbf24', icon: 'max', tip: '课外的大模型：变量多、回路多，适合当期末作业的样板' }
  ];
  if (!FULL) CATS = CFG.groups;
  var CAT = {}; CATS.forEach(function (c) { CAT[c.key] = c; });
  function catOf(m) {
    if (!FULL) { var id = m.builtin || m.id, g = CATS.filter(function (c) { return c.items.indexOf(id) >= 0; })[0]; return g ? g.key : CATS[0].key; }
    if (m.kind === 'big') return 'big';
    if (m.q || m.kind === 'answer') return 'answer';
    if (m.kind === 'arch' || m.kind === 'fig' || m.kind === 'case') return m.kind;
    return (m.elements || []).length <= 6 ? 'easy' : 'course';
  }
  function levelOf(m) { var n = (m.elements || []).length; return m.kind === 'big' || n > 22 ? 3 : n > 9 ? 2 : 1; }
  var LEVEL = ['', '入门', '进阶', '大型'];
  function catModels(key) {                                // 「全部」按分类顺序排：先入门，最后是大型案例
    if (key === 'all') return CATS.reduce(function (acc, c) { return acc.concat(catModels(c.key)); }, []);
    if (!FULL) return (CAT[key] ? CAT[key].items : []).map(function (id) { return RAW[id]; }).filter(Boolean);
    return SDModels.all.filter(function (m) { return catOf(m) === key; });
  }

  /* ------------------------------------------------------------------ 左侧目录 */
  function renderSide() {
    var box = $('#side-list'); if (!box) return;
    var q = ($('#side-q').value || '').trim().toLowerCase(), cur = S.model ? (S.model.boardId || S.model.builtin) : null;
    var hit = function (t) { return !q || String(t).toLowerCase().indexOf(q) >= 0; };
    var sec = function (key, title, color, tip, items, empty) {
      var open = q ? items.length > 0 : !!S.sideOpen[key];
      return '<details class="s-sec" data-key="' + key + '"' + (open ? ' open' : '') + '><summary' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><span class="sw" style="background:' + color + ';box-shadow:0 0 8px ' + color + '"></span><span class="t">' + esc(title) + '</span><span class="n">' + items.length + '</span></summary>' +
        (items.join('') || '<div class="s-empty">' + esc(empty || '没有匹配的') + '</div>') + '</details>';
    };
    var item = function (m, color) {
      var k = catOf(m), lv = levelOf(m);
      return '<div class="s-item' + (cur === m.id ? ' on' : '') + '" data-id="' + esc(m.id) + '" role="button" tabindex="0" style="--c:' + color + '" data-tip="' + esc((m.q && k === 'answer' ? m.q + '　' : '') + (m.source || '')) + '"><span class="dot"></span><span class="nm">' + esc(m.name) + '</span><span class="lv l' + lv + '">' + LEVEL[lv] + '</span></div>';
    };
    var h = sec('board', '我的画板', '#22d3ee', '你新建的、改过的、导入的模型，自动存在这个浏览器里', BOARDS.filter(function (b) { return hit(b.name); }).map(function (b) {
      return '<div class="s-item' + (cur === b.id ? ' on' : '') + '" data-board="' + esc(b.id) + '" role="button" tabindex="0" style="--c:#22d3ee"><span class="dot"></span><span class="nm">' + esc(b.name) + '</span>' +
        '<span class="act"><span data-do="rename" data-tip="改名">✎</span><span data-do="copy" data-tip="复制一份">⧉</span><span data-do="del" data-tip="删除">✕</span></span></div>';
    }), q ? '没有匹配的画板' : '还没有。点下面的「新建画板」，或者打开任何一个案例动手改，它会自动存到这里。');
    var mhit = function (m) { return hit(m.name + ' ' + (m.about || '') + ' ' + (m.q || '') + ' ' + (m.source || '')); };
    if (S.group === 'page') {
      var by = {}, seen = {}; SDModels.all.forEach(function (m) { by[m.id] = m; });
      (SDModels.catalog || []).forEach(function (part, pi) {
        part.groups.forEach(function (g, gi) {
          var ms = g.items.map(function (id) { return by[id]; }).filter(function (m) { return m && mhit(m); });
          g.items.forEach(function (id) { seen[id] = 1; });
          var key = 'p' + pi + '_' + gi;
          if (q && !ms.length) return;
          h += sec(key, g.title, '#6366f1', (part.part || '') + (g.note ? ' · ' + g.note : ''), ms.map(function (m) { return item(m, CAT[catOf(m)].color); }));
        });
      });
      var rest = SDModels.all.filter(function (m) { return !seen[m.id] && mhit(m); });
      if (rest.length) h += sec('p_rest', '课程模型（讲义之外）', '#60a5fa', '课程 16 讲的配套模型', rest.map(function (m) { return item(m, CAT[catOf(m)].color); }));
    } else {
      var byc = {}; CATS.forEach(function (c) { byc[c.key] = []; });
      if (FULL) { SDModels.all.forEach(function (m) { if (mhit(m)) byc[catOf(m)].push(item(m, CAT[catOf(m)].color)); }); }
      else CATS.forEach(function (c) { catModels(c.key).forEach(function (m) { if (mhit(m)) byc[c.key].push(item(m, c.color)); }); });
      CATS.forEach(function (c) { h += sec(c.key, c.title, c.color, c.tip, byc[c.key]); });
    }
    box.innerHTML = h;
  }
  function sideMark() {
    var cur = S.model ? (S.model.boardId || S.model.builtin) : null, found = null;
    $$('#side-list .s-item').forEach(function (el) { var on = !!cur && (el.dataset.board === cur || el.dataset.id === cur); el.classList.toggle('on', on); if (on && !found) found = el; });
    if (found) { var d = found.closest('details'); if (d && !d.open) { d.open = true; S.sideOpen[d.dataset.key] = true; } if (found.scrollIntoView && !TEST && S.page === 'studio') found.scrollIntoView({ block: 'nearest' }); }
  }
  function setGroup(g) { S.group = g; $$('#side-group button').forEach(function (b) { b.classList.toggle('on', b.dataset.g === g); }); renderSide(); sideMark(); }
  function openCase(id) {
    if (TOUR.on) { tourJump(id); return; }
    setPage('studio'); loadBuiltin(id);
  }
  (function () {
    var box = $('#side-list');
    box.addEventListener('toggle', function (ev) { var d = ev.target; if (d && d.dataset && d.dataset.key && !$('#side-q').value) S.sideOpen[d.dataset.key] = d.open; }, true);
    var act = function (ev) {
      var it = ev.target.closest('.s-item'); if (!it) return;
      var doIt = ev.target.closest('[data-do]'), id = it.dataset.board;
      if (doIt && id) {
        var b = boardGet(id), k = doIt.dataset.do; if (!b) return;
        if (k === 'rename') { var nm = window.prompt('画板的名字：', b.name); if (nm && nm.trim()) boardRename(id, nm.trim()); }
        if (k === 'copy') newBoard(b.model, b.name + ' 副本');
        if (k === 'del' && window.confirm('删除画板「' + b.name + '」？删了就找不回来了（可以先「下载 .json」留个底）。')) boardDelete(id);
        return;
      }
      if (id) boardOpen(id); else openCase(it.dataset.id);
      if (narrow()) setNav(false);
    };
    box.addEventListener('click', act);
    box.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.classList.contains('s-item')) act(ev); });
    $('#side-q').addEventListener('input', renderSide);
    $$('#side-group button').forEach(function (b) { b.addEventListener('click', function () { setGroup(b.dataset.g); }); });
    $('#side-new').addEventListener('click', function () { newBoard(); setView('sfd'); if (narrow()) setNav(false); toast('空白画板：把工具栏里的「存量」「流量」直接拖到画布上', 2800); });
    $('#side-open').addEventListener('click', function () { $('#file-open').click(); });
    $$('.nav-link').forEach(function (b) { b.addEventListener('click', function () { go(b.dataset.go); if (narrow()) setNav(false); }); });
  })();
  /* 目录开关：宽屏是常驻侧栏（收起后顶栏左边的「目录」按钮一直在），窄屏是抽屉 */
  function navShown() { return narrow() ? document.body.classList.contains('nav-on') : !document.body.classList.contains('nav-off'); }
  function setNav(on, keep) {
    if (narrow()) { document.body.classList.toggle('nav-on', !!on); }
    else { document.body.classList.toggle('nav-off', !on); if (keep && !NOSAVE) lsSet(LS_NAV, on ? '1' : '0'); setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 320); }
  }
  $('#btn-side').addEventListener('click', function () { setNav(!navShown(), true); });
  $('#nav-close').addEventListener('click', function () { setNav(false, true); });
  $('#scrim').addEventListener('click', function () { setNav(false); });
  if (!NOSAVE && lsGet(LS_NAV) === '0') document.body.classList.add('nav-off');

  /* ------------------------------------------------------------------ 页面 */
  function go(where) {
    if (where === 'tour') { tourStart(); return; }
    if (where === 'studio' || where === 'build') { setPage('studio'); return; }
    setPage(where);
  }
  function setPage(p) {
    if (p === 'build') p = 'studio';
    if (p !== 'studio' && TOUR.on) tourStop(true);
    S.page = p;
    ['home', 'studio', 'read', 'practice'].forEach(function (k) { $('#v-' + k).hidden = k !== p; document.body.classList.toggle('v-' + k, k === p); });
    $$('.nav-link').forEach(function (b) { b.classList.toggle('on', b.dataset.go === p || (b.dataset.go === 'tour' && TOUR.on)); });
    if (p === 'home') renderHome();
    if (p === 'practice') renderTasks();
    if (p === 'read') { if (!HAS_READER) { p = 'home'; } else { readerMount(); hint(''); } }
    if (p === 'studio') {
      if (!S.restored && !TEST && !QS.get('model')) {           // 第一次进建模台时恢复上次自动保存的自建模型
        S.restored = true; var cur = lsGet(LS_CUR);
        if (cur && S.model && S.model.builtin) { try { var m = JSON.parse(cur); if (m && m.elements && !m.builtin) { loadModel(m); toast('已恢复上次自动保存的模型'); } } catch (e) { /* 忽略坏数据 */ } }
      }
      S.restored = true;
      cld.render(); sfd.render(); fitVisible(); renderChart(); renderTools(); if (S.panel === 'phase' || S.panel === 'sens') renderPanel();
    }
    renderCrumb();
  }
  function renderCrumb() {
    var c = $('#crumb'), m = S.model;
    if (S.page === 'home') c.innerHTML = '<b>首页</b>';
    else if (S.page === 'read') c.innerHTML = '<b>课程讲义</b><span class="sep">·</span><span>28 页全文、示意图、参考答案</span>';
    else if (S.page === 'practice') c.innerHTML = '<b>练习任务</b>';
    else if (m) {
      var k = m.builtin ? CAT[catOf(m)] : null;
      c.innerHTML = (TOUR.on ? '<span class="tag" style="color:var(--acc);border-color:var(--acc)">导览中</span>' : '') +
        '<span>' + (k ? esc(k.short) : '我的画板') + '</span><span class="sep">›</span><b>' + esc(m.name || '') + '</b>';
    }
  }

  /* ------------------------------------------------------------------ 首页 */
  function renderHome() {
    var all = ALL, nAns = ((window.HANDOUT_QA || {}).items || []).length;
    var stat = function (n, t) { return '<div class="stat"><b>' + n + '</b><span>' + t + '</span></div>'; };
    var entry = function (attrs, color, icon, title, tag, text, ex) {
      return '<button class="entry" type="button" ' + attrs + ' style="--c:' + color + '"><div class="ei">' + ic(icon, 18) + '</div><h3>' + esc(title) + (tag ? '<small>' + esc(tag) + '</small>' : '') + '</h3><p>' + esc(text) + '</p>' +
        (ex && ex.length ? '<div class="ex">' + ex.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>' : '') + '</button>';
    };
    var order = window.SDL_MODULE_ORDER || [];
    var route = order.length ? '<div class="route">' + order.map(function (k) {
      var md = MODS[k], cur = k === MOD_ID;
      return '<a class="r-step' + (cur ? ' on' : '') + '" href="' + esc(md.file) + '"' + (cur ? ' aria-current="page"' : '') + '><span class="r-n">' + md.n + '</span><span class="r-t"><b>' + esc(md.title) + '</b><small>' + (cur ? '你在这里' : esc(md.file)) + '</small></span></a>';
    }).join('<span class="r-arr">›</span>') + '</div>' : '';
    var first = CATS[0] ? catModels(CATS[0].key)[0] : null;
    var h = '<div class="home"><div class="hero"><span class="eyebrow"><i></i>System Dynamics · 模块 ' + CFG.n + ' / 4 · 离线可用</span>' +
      '<h1>' + esc((CFG.full || '').split('·')[0]) + '· <span>' + esc(CFG.title || '') + '</span></h1>' +
      '<p>' + esc(CFG.tagline || '') + '</p>' +
      (CFG.learn ? '<div class="learn">' + CFG.learn.map(function (x, i) { return '<span><i>' + (i + 1) + '</i>' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="hero-actions">' + (first ? '<button class="btn grad big" type="button" data-first="' + esc(first.id) + '">' + ic('spark', 14) + '从第一课开始</button>' : '') +
      '<button class="btn big" type="button" data-home="tour">' + ic('play', 14) + '自动导览</button><button class="btn big" type="button" data-home="new">' + ic('plus', 14) + '新建画板</button>' +
      (HAS_READER ? '<button class="btn big" type="button" data-home="read">' + ic('book', 14) + '读讲义</button>' : '') + '</div>' +
      '<div class="stats">' + stat(all.length, '个案例') + stat(CATS.length, '组') + stat(TASKS_M.length, '个练习任务') + (HAS_READER ? stat(28, '页课程讲义') + stat(nAns, '条讲义参考答案') : '') + '</div></div>';
    h += '<div class="h-sec"><h2>学习路线</h2><span>四个文件，按顺序学；每个文件都能单独双击打开</span></div>' + route;
    if (BOARDS.length) {
      h += '<div class="h-sec"><h2>我的画板</h2><span>自动保存在这个浏览器里</span></div><div class="entry-grid">' +
        BOARDS.slice(0, 8).map(function (b) { return entry('data-board="' + esc(b.id) + '"', '#22d3ee', 'layers', b.name, (b.model.elements || []).length ? (b.model.elements || []).length + ' 个元素' : (b.model.cld.nodes || []).length + ' 个变量', b.at ? '上次修改：' + b.at.slice(0, 16).replace('T', ' ') : ''); }).join('') + '</div>';
    }
    h += '<div class="h-sec"><h2>' + (FULL ? '案例分类' : '本模块的内容') + '</h2><span>' + (FULL ? '点一个分类从第一个案例开始' : '从上到下按顺序学；点一组从它的第一个开始') + '</span></div><div class="entry-grid">' +
      CATS.map(function (c, i) { var ms = catModels(c.key); return entry('data-cat="' + c.key + '"', c.color, c.icon, (FULL ? '' : (i + 1) + '. ') + c.title, ms.length + ' 个', c.tip, ms.slice(0, 4).map(function (m) { return m.name; })); }).join('') + '</div>';
    h += '<div class="h-sec"><h2>怎么用</h2><span>' + (HAS_READER ? '四件事' : '三件事') + '</span></div><div class="entry-grid">' +
      entry('data-home="tour"', '#22d3ee', 'play', '自动导览', '可调速度', MOD_ID === 'loops' ? '逐个播放回路图：先停一会儿让你读图，再「推一下」看信号沿回路转圈。底部播放条能暂停、换上一个 / 下一个、拖速度。' : MOD_ID === 'stocks' ? '逐个播放存量流量图：时间从头走到尾，水位曲线一点点画出来。底部播放条能暂停、换上一个 / 下一个、拖速度。' : '自动逐个播放：先在回路图上推一下看信号转圈，再跑存量流量图的曲线。底部播放条能暂停、换上一个 / 下一个、拖速度，也能关掉「自动下一个」。') +
      entry('data-home="new"', '#818cf8', hasView('sfd') ? 'stock' : 'node', '自己画', '拖拽', hasView('sfd') ? '把工具栏里的存量、流量、变量、参数直接拖到画布上，选中后在浮窗里写方程；参数自动变成滑块。' : '把「变量」拖到画布上，再用「连线」从一个变量拖到另一个；点连线切换 + / −，右栏自动找出所有回路并标出 R / B。') +
      (HAS_READER ? entry('data-home="read"', '#f472b6', 'book', '课程讲义', '28 页', '讲义全文、示意图和小模拟器；每道「想一想」后面有参考答案，每页能直接打开对应的模型。') : '') +
      entry('data-home="practice"', '#34d399', 'check', '练习任务', Object.keys(S.tasks).filter(function (k) { return TASKS_M.some(function (t) { return t.id === k; }); }).length + ' / ' + TASKS_M.length, TASKS_M.slice(0, 3).map(function (t) { return t.text.replace(/（.*?）/g, ''); }).join('；') + '……做完自动打勾。') + '</div></div>';
    $('#v-home').innerHTML = h;
  }
  $('#v-home').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.board) boardOpen(b.dataset.board);
    else if (b.dataset.cat) { S.sideOpen[b.dataset.cat] = true; renderSide(); openCase(catModels(b.dataset.cat)[0].id); }
    else if (b.dataset.first) openCase(b.dataset.first);
    else if (b.dataset.home === 'new') { newBoard(); setView(hasView('sfd') ? 'sfd' : 'cld'); toast(hasView('sfd') ? '空白画板：把工具栏里的「存量」「流量」直接拖到画布上' : '空白画板：把「变量」拖到画布上，再用「连线」连起来', 2800); }
    else if (b.dataset.home) go(b.dataset.home);
  });

  /* ------------------------------------------------------------------ 速度（回路图转圈、曲线扫过、导览） */
  function setSpeed(v, keep) {
    v = Math.round((+v || 1) * 4) / 4; S.speed = Math.max(0.25, Math.min(2, v));
    cld.speed = 0.5 * S.speed;
    ['#speed', '#tb-speed'].forEach(function (s) { var el = $(s); el.value = String(S.speed); fillRange(el); });
    $('#speed-v').textContent = $('#tb-speed-v').textContent = S.speed + '×';
    if (keep && !NOSAVE) lsSet(LS_SPEED, String(S.speed));
    tourUi();
  }
  $('#speed').addEventListener('input', function () { setSpeed(this.value, true); });
  $('#tb-speed').addEventListener('input', function () { setSpeed(this.value, true); });
  setSpeed(NOSAVE ? 1 : lsGet(LS_SPEED) || 1);

  /* ------------------------------------------------------------------ 视图与工具栏 */
  function setView(v) {
    if (!hasView(v)) v = CFG.views[0];
    S.view = v;
    $$('#view-tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('#stage-cld').style.display = v === 'cld' ? 'block' : 'none';
    $('#stage-sfd').style.display = v === 'sfd' ? 'block' : 'none';
    document.body.classList.toggle('w-cld', v === 'cld'); document.body.classList.toggle('w-sfd', v === 'sfd');
    hint('');
    renderTools(); renderEditor(); renderLoops(); renderDock();
    fitVisible();
    if (v === 'cld') cld.render(); else sfd.render();
  }
  var TOOLS = {
    cld: [['select', '选择', '选中、拖动；拖空白处平移，滚轮缩放'], ['node', '变量', '拖到画布上，或点一下再点画布：放一个变量', 1], ['link', '连线', '从一个变量拖到另一个变量；点连线切换 + / −'], ['delete', '删除', '点要删除的变量或连线']],
    sfd: [['select', '选择', '选中、拖动；拖空白处平移，滚轮缩放'], ['stock', '存量', '拖到画布上：一个会累积的量（水位、人数、存款）', 1], ['flow', '流量', '拖到画布上放一条流量；或点一下，再依次点来源存量和目标存量', 1],
          ['aux', '辅助变量', '拖到画布上：一个中间算式', 1], ['param', '参数', '拖到画布上：一个常数，自动变成下面的滑块', 1], ['lookup', '查表', '拖到画布上：一条手画的 x–y 曲线，方程里写 表名(x)', 1], ['delete', '删除', '点要删除的元素']]
  };
  function renderTools() {
    var box = $('#stage-tools'), ed = S.view === 'cld' ? cld : sfd, cur = ed.tool();
    var act = function (a, label, tip, cls) { return '<button class="tool' + (cls || '') + '" type="button" data-act="' + a + '" data-tip="' + tip + '">' + ic(a) + '<span>' + label + '</span></button>'; };
    document.body.classList.toggle('tool-create', TOOLS[S.view].some(function (t) { return t[0] === cur && t[3]; }));
    box.innerHTML = TOOLS[S.view].map(function (t) { return '<button class="tool t-' + t[0] + (cur === t[0] ? ' on' : '') + '" type="button" data-tool="' + t[0] + '"' + (t[3] ? ' data-create="1"' : '') + ' data-tip="' + t[2] + '">' + ic(t[0]) + '<span>' + t[1] + '</span></button>'; }).join('') +
      '<span class="tsep"></span>' + act('undo', '撤销', '撤销（Ctrl+Z）', ' ic-only') + act('redo', '重做', '重做（Ctrl+Y）', ' ic-only') + act('fit', '适应', '适应画布：把整张图缩放到正好放进画布', ' ic-only') + act('max', document.body.classList.contains('cmax') ? '还原' : '放大画布', (document.body.classList.contains('cmax') ? '还原：' : '放大画布：') + '把画布放大到占满整个工作区（大型案例看得清，快捷键 B）；再点一次还原', ' ic-only') +
      '<span class="tsep"></span>' +
      (S.view === 'cld' ? act('circle', '圆形布局', '圆形布局：把变量排成一个圆', ' ic-only') + act('push', '推一下', '给选中的变量一个扰动，看信号沿回路转圈（双击变量也行，快捷键 P）', ' go') + act('stop', '复位', '复位：停下动画，回到原位', ' ic-only')
                        : (hasView('cld') ? act('derive', '生成回路图', '按方程自动推出因果回路图') : ''));
  }
  function dropCreate(type, x, y) {
    var el;
    if (S.view === 'cld') { el = cld.dropAt(x, y); cld.setTool('select'); if (el && el.id) cld.select({ type: 'node', id: el.id }); onModelEdited(); renderLoops(); }
    else { el = sfd.dropAt(type, x, y); sfd.setTool('select'); if (el && el.id) sfd.select(el.id); onModelEdited(true); }
    renderTools(); renderEditor(); hint(''); histPush();
    return el;
  }
  (function () {                                            // 从工具栏把元素拖到画布上：松手的地方就是位置
    var dg = null, ghost = null;
    $('#stage-tools').addEventListener('pointerdown', function (ev) {
      var b = ev.target.closest('.tool[data-create]'); if (!b || ev.button) return;
      dg = { type: b.dataset.tool, x: ev.clientX, y: ev.clientY, on: false, html: b.innerHTML };
    });
    window.addEventListener('pointermove', function (ev) {
      if (!dg) return;
      if (!dg.on && Math.abs(ev.clientX - dg.x) + Math.abs(ev.clientY - dg.y) > 8) {
        dg.on = true; ghost = document.createElement('div'); ghost.id = 'drag-ghost'; ghost.innerHTML = dg.html + '<span class="muted">　松手放下</span>'; document.body.appendChild(ghost);
      }
      if (dg.on) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; ev.preventDefault(); }
    });
    var end = function (ev) {
      if (!dg) return; var d = dg; dg = null; if (ghost) { ghost.remove(); ghost = null; }
      if (!d.on || ev.type === 'pointercancel') return;
      var r = $(S.view === 'cld' ? '#stage-cld' : '#stage-sfd').getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) dropCreate(d.type, ev.clientX, ev.clientY);
    };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  })();
  $('#stage-tools').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var ed = S.view === 'cld' ? cld : sfd;
    if (b.dataset.tool) {
      ed.setTool(b.dataset.tool); renderTools();
      var t = b.dataset.tool;
      hint(t === 'stock' || t === 'aux' || t === 'param' ? '点画布空白处放下（也可以直接从工具栏拖过来）' : t === 'link' ? '连线：从一个变量拖到另一个变量；点连线切换 + / −' : t === 'node' ? '点画布空白处放一个变量' : t === 'delete' ? '点要删除的元素' : t === 'lookup' ? '点空白处放一张查表：在浮窗里填 [[x,y],...]，方程里写 表名(x)' : '');
      return;
    }
    var a = b.dataset.act;
    if (a === 'undo') histGo(-1);
    if (a === 'redo') histGo(1);
    if (a === 'fit') ed.fit();
    if (a === 'max') setMax(!document.body.classList.contains('cmax'));
    if (a === 'circle') { var c = SDModels.circleLayout({ nodes: S.model.cld.nodes.map(function (n) { return { id: n.id, name: n.name }; }), edges: S.model.cld.edges, notes: S.model.cld.notes }); S.model.cld.nodes = c.nodes; cld.setModel(S.model.cld); cld.fit(); scheduleAutosave(); histSoon(); }
    if (a === 'push') doPush();
    if (a === 'stop') cld.reset();
    if (a === 'derive') deriveCld();
  });
  $$('#view-tabs button').forEach(function (b) { b.addEventListener('click', function () { if (TOUR.on) tourPause(); setView(b.dataset.view); }); });
  function setMax(on) {
    document.body.classList.toggle('cmax', !!on); renderTools();
    setTimeout(function () { S.needFit = { cld: true, sfd: true }; fitVisible(); window.dispatchEvent(new Event('resize')); }, 40);
  }
  function doPush() {
    var sel = cld.selected(), id = sel && sel.type === 'node' ? sel.id : (S.model.cld.nodes[0] && S.model.cld.nodes[0].id);
    if (!id) { toast('回路图里还没有变量'); return false; }
    cld.push(id, 1); startAnim(); return true;
  }
  function deriveCld() {
    var g = SDEngine.derive(S.model);
    var nodes = g.nodes.filter(function (n) { return n.type !== 'param'; });
    var ids = {}; nodes.forEach(function (n) { ids[n.id] = 1; });
    var c = SDModels.circleLayout({ nodes: nodes.map(function (n) { return { id: n.id, name: n.name }; }), edges: g.edges.filter(function (e) { return ids[e.from] && ids[e.to]; }) });
    S.model.cld = c; cld.setModel(c); S.needFit.cld = true; setView('cld'); toast('已按方程生成回路图（符号按当前数值的偏导推出）'); scheduleAutosave(); histSoon(); checkTasks();
  }
  /* 在画布上动手：导览先停下来，免得它把你的改动换掉 */
  ['#stage-cld', '#stage-sfd'].forEach(function (s) { $(s).addEventListener('pointerdown', function () { if (TOUR.on && TOUR.playing) { tourPause(); toast('导览已暂停：点播放条上的 ▶ 继续', 2200); } }); });

  /* ------------------------------------------------------------------ 动画循环（回路图转圈） */
  var rafId = 0, lastT = 0;
  function startAnim() { if (!rafId && !S.ended) { lastT = performance.now(); rafId = requestAnimationFrame(animLoop); } }
  function animLoop(now) {
    rafId = 0;
    if (S.ended || (TOUR.on && !TOUR.playing)) return;      // 导览暂停时，转圈也停
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (cld.tick(dt)) rafId = requestAnimationFrame(animLoop);
  }

  /* ------------------------------------------------------------------ 画布下面：预设、参数、时间、运行、文件 */
  function renderDock() {
    var m = S.model, box = $('#dock'); if (!m) return;
    var D = CFG.dock || {}, html = '';
    if (D.presets && m.presets && m.presets.length) html += '<div class="d-row"><span class="d-lab">预设</span>' + m.presets.map(function (p, i) { return '<button class="chip" type="button" data-preset="' + i + '" data-tip="' + esc(p.note || p.name) + '">' + esc(p.name) + '</button>'; }).join('') + '</div>';
    if (D.params) {
      var params = m.elements.filter(function (e) { return e.type === 'param' && !e.fixed; });
      html += '<div id="params">' + params.map(function (p) {
        var step = p.step || 0.01, min = p.min == null ? 0 : p.min, max = p.max == null ? (p.value || 1) * 2 : p.max;
        return '<div class="prow" data-id="' + esc(p.id) + '"><label class="plab" title="' + esc((p.name || p.id) + '（' + p.id + '）') + '">' + esc(p.name || p.id) + '</label>' +
          '<input type="range" class="pr" min="' + min + '" max="' + max + '" step="' + step + '" value="' + p.value + '" aria-label="' + esc(p.name || p.id) + '">' +
          '<input type="number" class="pn" step="' + step + '" value="' + p.value + '" title="直接输入数值（可以超出滑块范围）"></div>';
      }).join('') + '</div>' + (params.length ? '' : '<div class="desc">这个模型没有可调参数。用工具栏的「参数」拖一个到存量流量图上，它会自动变成这里的滑块。</div>');
    }
    if (D.run) {
      var t = m.time, lock = !!t.lock;
      html += '<div class="d-row"><button class="btn go" type="button" id="b-run">' + ic('play', 12) + '运行</button>' +
        (D.compare ? '<button class="btn" type="button" id="b-saveB" data-tip="把当前这条曲线留作对比（虚线），再改参数看差别">存为对比 B</button>' + (S.runB ? '<button class="btn" type="button" id="b-clearB">清除 B</button>' : '') : '') +
        (D.time ? '<span class="tf">起 <input type="number" id="t-start" value="' + t.start + '" step="any"></span>' +
        '<span class="tf">止 <input type="number" id="t-end" value="' + t.end + '" step="any"></span>' +
        '<span class="tf">dt <input type="number" id="t-dt" value="' + t.dt + '" step="any" min="0"' + (lock ? ' disabled' : '') + '></span>' +
        '<select id="t-method"' + (lock ? ' disabled' : '') + ' aria-label="积分方法"><option value="euler"' + (t.method !== 'rk4' ? ' selected' : '') + '>欧拉</option><option value="rk4"' + (t.method === 'rk4' ? ' selected' : '') + '>RK4</option></select>' : '') +
        '<span class="status" id="run-status"></span></div>' + (lock && D.time ? '<div class="desc">这个模型按讲义是按步离散记账的，步长和方法固定。</div>' : '');
    }
    if (D.gain && S.view === 'cld') html += '<div class="d-row"><span class="d-lab">回路强度</span><input type="range" id="gain" min="0.3" max="2" step="0.05" value="' + cld.gain + '" style="width:160px"><output id="gain-v">' + cld.gain.toFixed(2) + '</output>' +
      '<span class="desc">推一下后：增强回路越转越大、调节回路回到原位、带延迟的调节回路振荡。转圈快慢用右上角的速度滑块。</span></div>';
    if (D.files) html += '<div class="d-row d-files"><button class="btn small" type="button" id="b-download">下载 .json</button><button class="btn small" type="button" id="b-open">打开 .json</button>' +
      '<button class="btn small" type="button" id="b-save" data-tip="把现在这个模型另存成「我的画板」里新的一块">另存为新画板</button><button class="btn small" type="button" id="b-rename">改名 / 说明</button>' +
      '<button class="btn small" type="button" id="b-png">导出 PNG</button>' +
      (D.run ? '<button class="btn small" type="button" id="b-md">方程表 .md</button><button class="btn small" type="button" id="b-csv" data-tip="所有变量每一步的数值，可用 Excel 打开">数据 .csv</button>' : '') +
      '<span class="desc">.json 存下整个模型，换台电脑打开就能完整复现。</span></div>';
    box.innerHTML = html;
    var on = function (sel, ev, fn) { var el = $(sel); if (el) el.addEventListener(ev, fn); };
    $$('#dock [data-preset]').forEach(function (b) { b.addEventListener('click', function () { applyPreset(+b.dataset.preset); }); });
    $$('#params .prow').forEach(function (row) {
      var id = row.dataset.id, r = row.querySelector('.pr'), n = row.querySelector('.pn');
      var set = function (v) { var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; if (!e) return; e.value = +v; r.value = v; n.value = v; fillRange(r); sfd.render(); stopSweep(); S.cursor = 1; runModel(); scheduleAutosave(); histSoon(); if (TOUR.on && TOUR.playing) tourPause(); };
      r.addEventListener('input', function () { set(r.value); });
      n.addEventListener('change', function () { set(n.value); });
    });
    ['t-start', 't-end', 't-dt'].forEach(function (id) {
      on('#' + id, 'change', function () {
        var v = +this.value; if (!isFinite(v)) return;
        if (id === 't-start') S.model.time.start = v; else if (id === 't-end') S.model.time.end = v; else S.model.time.dt = v;
        runModel({ sweep: true }); scheduleAutosave(); histSoon();
      });
    });
    on('#t-method', 'change', function () { S.model.time.method = this.value; runModel({ sweep: true }); scheduleAutosave(); histSoon(); });
    on('#b-run', 'click', function () { runModel({ sweep: true }); });
    on('#b-saveB', 'click', saveB);
    on('#b-clearB', 'click', function () { S.runB = null; S.runBLabel = ''; renderDock(); renderChart(); renderPanel(); });
    on('#gain', 'input', function () { cld.gain = +this.value; $('#gain-v').textContent = cld.gain.toFixed(2); });
    on('#b-download', 'click', downloadJson);
    on('#b-open', 'click', function () { $('#file-open').click(); });
    on('#b-save', 'click', saveToBrowser);
    on('#b-rename', 'click', renameModel);
    on('#b-png', 'click', exportPng);
    on('#b-md', 'click', exportMd);
    on('#b-csv', 'click', exportCsv);
    fillRanges(box);
    if (D.run && (S.run || S.errors)) runStatusRefresh();
  }
  function runStatusRefresh() {
    if (!$('#run-status')) return;
    if (!S.run) { if (Object.keys(S.errors).length) setStatus('<span class="bad">方程有问题：</span>' + esc(Object.keys(S.errors).map(function (k) { return k + '：' + S.errors[k]; }).join('；'))); return; }
    setStatus('<span class="ok">● ' + (S.run.method === 'rk4' ? 'RK4' : '欧拉') + ' · ' + S.run.n + ' 步 · dt = ' + fmt(S.run.dt) + '</span>');
  }
  function applyPreset(i) {
    var p = S.model.presets[i]; if (!p) return;
    Object.keys(p.params || {}).forEach(function (k) { S.model.elements.forEach(function (e) { if (e.type === 'param' && e.id === k) e.value = p.params[k]; }); });
    if (p.time) Object.assign(S.model.time, p.time);
    renderDock(); $$('#dock [data-preset]').forEach(function (b, j) { b.classList.toggle('on', j === i); }); sfd.render(); runModel({ sweep: true });
    if (p.note) toast(p.name + '：' + p.note, 3200);
    scheduleAutosave(); histSoon();
  }
  function saveB() {
    if (!S.run) { toast('先跑出一条曲线'); return; }
    S.runB = S.run;
    var ps = S.model.elements.filter(function (e) { return e.type === 'param' && !e.fixed; }).slice(0, 4).map(function (e) { return e.id + '=' + fmt(+e.value); });
    S.runBLabel = 'B：' + ps.join(' ');
    renderDock(); renderChart(); renderPanel(); toast('已存为对比 B（虚线）：现在改参数，看 A 和 B 的差别'); checkTasks();
  }

  /* ------------------------------------------------------------------ 元素编辑浮窗 */
  var TN = { stock: '存量', flow: '流量', aux: '辅助变量', param: '参数', lookup: '查表' }, TC = { stock: '#6366f1', flow: '#14b8a6', aux: '#0ea5e9', param: '#d97706', lookup: '#10b981' };
  function closeBtn() { return '<button class="x" type="button" id="i-close" aria-label="关闭">✕</button>'; }
  function renderEditor() {
    var box = $('#inspector');
    var deselect = function () { if (S.view === 'cld') cld.select(null); else sfd.select(null); box.hidden = true; };
    if (TOUR && TOUR.on) { box.hidden = true; return; }                // 导览时不弹编辑窗，免得挡住回路图
    if (S.view === 'cld') {
      var sel = cld.selected();
      if (!sel) { box.hidden = true; return; }
      if (sel.type === 'node') {
        var nd = cld.nodeById(sel.id); if (!nd) { box.hidden = true; return; }
        box.innerHTML = '<h3><span class="typetag" style="--c:#8b5cf6">变量</span>' + closeBtn() + '</h3><div class="f-row"><label>名字</label><input type="text" id="e-name" value="' + esc(nd.name) + '"><button class="btn small" type="button" id="e-apply">改名</button></div>' +
          '<div class="f-row"><button class="btn small go" type="button" id="e-push">推一下 +</button><button class="btn small" type="button" id="e-pushn">推一下 −</button><button class="btn small danger" type="button" id="e-del">删除</button></div>' +
          '<div class="f-note">连线工具：从这个变量拖到另一个变量。双击变量 = 推一下；双击连线 = 切换 + / −。</div>';
        $('#e-apply').addEventListener('click', function () { cld.rename($('#e-name').value.trim()); });
        $('#e-name').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') cld.rename($('#e-name').value.trim()); });
        $('#e-push').addEventListener('click', function () { cld.push(nd.id, 1); startAnim(); });
        $('#e-pushn').addEventListener('click', function () { cld.push(nd.id, -1); startAnim(); });
        $('#e-del').addEventListener('click', function () { cld.removeSelected(); });
      } else {
        var e = S.model.cld.edges[sel.index]; if (!e) { box.hidden = true; return; }
        var nm = function (id) { var n = cld.nodeById(id); return n ? n.name : id; };
        box.innerHTML = '<h3><span class="typetag" style="--c:' + (e.sign > 0 ? 'var(--r-col)' : 'var(--b-col)') + '">连线 ' + (e.sign > 0 ? '+' : '−') + '</span>' + esc(nm(e.from)) + ' → ' + esc(nm(e.to)) + closeBtn() + '</h3><div class="f-row">' +
          '<button class="btn small" type="button" id="e-sign">' + (e.sign > 0 ? '现在是 +（同向）：改成 −' : '现在是 −（反向）：改成 +') + '</button>' +
          '<button class="btn small' + (e.delay ? ' on' : '') + '" type="button" id="e-delay">' + (e.delay ? '有延迟 ‖（去掉）' : '加延迟 ‖') + '</button>' +
          '<button class="btn small danger" type="button" id="e-del">删除连线</button></div>' +
          '<div class="f-note">+：原因增加，结果也增加；−：原因增加，结果减少。回路里负号个数为偶数 → 增强回路 R，奇数 → 调节回路 B。</div>';
        $('#e-sign').addEventListener('click', function () { cld.toggleSign(); renderEditor(); });
        $('#e-delay').addEventListener('click', function () { cld.toggleDelay(); renderEditor(); });
        $('#e-del').addEventListener('click', function () { cld.removeSelected(); });
      }
      box.hidden = false; $('#i-close').addEventListener('click', deselect);
      return;
    }
    var id = sfd.selected(), el = id && sfd.byId(id);
    if (!el) { box.hidden = true; return; }
    var stocks = S.model.elements.filter(function (x) { return x.type === 'stock'; });
    var h = '<h3><span class="typetag" style="--c:' + TC[el.type] + '">' + TN[el.type] + '</span><span class="err">' + esc(S.errors[el.id] || '') + '</span>' + closeBtn() + '</h3>';
    h += '<div class="f-row"><label>显示名</label><input type="text" id="f-name" value="' + esc(el.name || '') + '"></div><div class="f-row"><label>变量名</label><input type="text" id="f-id" value="' + esc(el.id) + '" class="mono"><span class="desc">方程里用它</span></div>';
    if (el.type === 'stock') h += '<div class="f-row"><label>初值</label><input type="text" id="f-init" class="mono" value="' + esc(el.init == null ? '' : el.init) + '"></div><div class="f-row"><label>下限</label><input type="number" id="f-min" step="any" value="' + (el.min == null ? '' : el.min) + '"><label>上限</label><input type="number" id="f-max" step="any" value="' + (el.max == null ? '' : el.max) + '"></div>' +
      '<div class="f-note">存量 = 流入 − 流出 的积分；下限 / 上限留空表示不限制（讲义里的 max(0, ·) 就是下限 0）。</div>';
    if (el.type === 'flow' || el.type === 'aux') h += '<div class="f-row"><label>方程</label><input type="text" id="f-eq" class="mono" value="' + esc(el.eq || '') + '"></div>';
    if (el.type === 'flow') {
      var opt = function (cur) { return '<option value=""' + (!cur ? ' selected' : '') + '>（云）</option>' + stocks.map(function (s) { return '<option value="' + esc(s.id) + '"' + (cur === s.id ? ' selected' : '') + '>' + esc(s.name || s.id) + '</option>'; }).join(''); };
      h += '<div class="f-row"><label>从</label><select id="f-from">' + opt(el.from) + '</select><label>到</label><select id="f-to">' + opt(el.to) + '</select></div>';
    }
    if (el.type === 'param') h += '<div class="f-row"><label>值</label><input type="number" id="f-value" step="any" value="' + el.value + '"><label>步进</label><input type="number" id="f-step" step="any" value="' + (el.step == null ? '' : el.step) + '"></div>' +
      '<div class="f-row"><label>滑块</label><input type="number" id="f-min" step="any" value="' + (el.min == null ? '' : el.min) + '"> ～ <input type="number" id="f-max" step="any" value="' + (el.max == null ? '' : el.max) + '"></div>' +
      '<div class="f-row"><label class="chk"><input type="checkbox" id="f-fixed"' + (el.fixed ? ' checked' : '') + '> 固定常数（不显示滑块）</label></div>';
    if (el.type === 'lookup') h += '<div class="f-row"><label>点 (x,y)</label><input type="text" id="f-points" class="mono" value="' + esc(JSON.stringify(el.points || [])) + '"></div><div class="f-note">在方程里写 ' + esc(el.id) + '(x) 或 lookup(' + esc(el.id) + ', x)，线性插值、两端截断。</div>';
    h += '<div class="f-row"><button class="btn go small" type="button" id="f-apply">应用</button><button class="btn small danger" type="button" id="f-del">删除</button><button class="btn small" type="button" id="f-fn">函数清单</button><span class="desc" id="f-msg"></span></div>';
    h += '<div id="fn-list" class="f-note mono" hidden>' + Expr.FUNCTION_LIST.map(esc).join('　·　') + '</div>';
    box.innerHTML = h; box.hidden = false;
    $('#i-close').addEventListener('click', deselect);
    var apply = function () {
      var nid = $('#f-id').value.trim(), nm = $('#f-name').value.trim();
      if (nid !== el.id || nm !== el.name) { if (!sfd.rename(el.id, nid, nm)) { $('#f-msg').textContent = '变量名不合法或已被占用'; return; } el = sfd.byId(nid); }
      if ($('#f-init')) el.init = $('#f-init').value;
      if ($('#f-eq')) el.eq = $('#f-eq').value;
      if ($('#f-from')) { el.from = $('#f-from').value || null; el.to = $('#f-to').value || null; }
      if ($('#f-value')) { el.value = +$('#f-value').value; el.step = $('#f-step').value === '' ? null : +$('#f-step').value; el.fixed = $('#f-fixed').checked; }
      if ($('#f-min')) { el.min = $('#f-min').value === '' ? null : +$('#f-min').value; el.max = $('#f-max').value === '' ? null : +$('#f-max').value; if (el.min == null) delete el.min; if (el.max == null) delete el.max; }
      if ($('#f-points')) { try { el.points = JSON.parse($('#f-points').value); } catch (x) { $('#f-msg').textContent = '点的格式应是 [[x,y],[x,y],...]'; return; } }
      onModelEdited(true); sfd.render();
      if ($('#f-msg')) $('#f-msg').textContent = S.errors[el.id] ? '' : '已应用';
    };
    $('#f-apply').addEventListener('click', apply);
    $$('#inspector input[type=text]').forEach(function (i) { i.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') apply(); }); });
    $('#f-del').addEventListener('click', function () { sfd.remove(el.id); });
    $('#f-fn').addEventListener('click', function () { $('#fn-list').hidden = !$('#fn-list').hidden; });
  }

  /* ------------------------------------------------------------------ 右栏：曲线 */
  function chartSeries() {
    var m = S.model, ids = (m.plots && m.plots.series && m.plots.series.length) ? m.plots.series : m.elements.filter(function (e) { return e.type === 'stock'; }).map(function (e) { return e.id; });
    ids = ids.filter(function (id) { return S.run && S.run.series[id]; }).slice(0, 8);
    if (!ids.length && S.run) ids = Object.keys(S.run.series).slice(0, 6);
    return ids.map(function (id, i) {
      var e = m.elements.filter(function (x) { return x.id === id; })[0];
      return { id: id, name: e ? (e.name || id) : id, values: S.run ? S.run.series[id] : null, valuesB: S.runB && S.runB.series[id] && S.runB.n === S.run.n ? S.runB.series[id] : null, color: Charts.COLORS[i % Charts.COLORS.length] };
    });
  }
  var chartLayout = null;
  function renderChart() {
    var c = $('#chart'); if (!CFG.chart || (S.page !== 'studio' && !TEST)) return;
    if (!S.run) { chartLayout = Charts.timeSeries(c, { t: [], series: [], empty: '方程有问题，改好后再运行' }); return; }
    chartLayout = Charts.timeSeries(c, { t: S.run.t, series: chartSeries(), cursorT: S.run.t[S.cursorIdx], cursorIdx: S.cursorIdx, xlabel: (S.model.plots && S.model.plots.xlabel) || '时间', compact: window.innerWidth < 600, legendB: S.runB ? S.runBLabel + '（虚线）' : '' });
  }
  $('#cursor').addEventListener('input', function () { stopSweep(); if (TOUR.on && TOUR.playing) tourPause(); setCursor(this.value / 1000); });
  $('#chart').addEventListener('pointerdown', function (ev) {
    if (!S.run || !chartLayout) return;
    stopSweep(); if (TOUR.on && TOUR.playing) tourPause();
    var cv = $('#chart'), move = function (e) { var r = cv.getBoundingClientRect(); var t = Charts.hitX(chartLayout, e.clientX - r.left); setCursor((t - S.run.start) / (S.run.end - S.run.start)); };
    move(ev); cv.setPointerCapture(ev.pointerId);
    var up = function () { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); };
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
  });

  /* ------------------------------------------------------------------ 右栏：说明与答案 / 方程 / 回路 / 相图 / 敏感性 */
  function setPanel(p) {
    if (!hasPanel(p)) p = 'about';
    if (p !== 'quiz' && cld.quiz) { cld.quiz = false; cld.highlight(null); }
    S.panel = p; $$('#ptabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.panel === p); }); renderPanel(); }
  $$('#ptabs button').forEach(function (b) { b.addEventListener('click', function () { setPanel(b.dataset.panel); }); });
  function renderPanel() {
    var body = $('#panel-body'); if (!S.model) return;
    if (S.panel === 'about') renderAbout();
    else if (S.panel === 'quiz') renderQuiz();
    else if (S.panel === 'eq') {
      var v = S.run ? valuesAt(S.cursorIdx) : {}, tN = { stock: '存量', flow: '流量', aux: '辅助', param: '参数', lookup: '查表' };
      var rows = S.model.elements.map(function (e) {
        var eq = e.type === 'stock' ? ('初值 ' + (e.init == null ? '' : e.init) + flowsText(e)) : e.type === 'param' ? fmt(+e.value) : e.type === 'lookup' ? JSON.stringify(e.points) : (e.eq || '');
        var val = e.type === 'param' ? '' : (v[e.id] == null ? '' : fmt(v[e.id]));
        return '<tr class="click' + (S.errors[e.id] ? ' err' : '') + '" data-id="' + esc(e.id) + '"><td>' + tN[e.type] + '</td><td>' + esc(e.name || e.id) + '<div class="src">' + esc(e.id) + '</div></td><td class="eqc">' + esc(eq) + (S.errors[e.id] ? '<div class="bad">' + esc(S.errors[e.id]) + '</div>' : '') + '</td><td class="num">' + val + '</td></tr>';
      }).join('');
      body.innerHTML = '<div class="desc">t = <b>' + (S.run ? fmt(S.run.t[S.cursorIdx]) : '—') + '</b>（拖曲线下的时间轴看任意时刻）· 点一行在存量流量图里定位</div><div class="tblwrap"><table class="tbl"><tr><th>类型</th><th>名称</th><th>方程</th><th>当前值</th></tr>' + rows + '</table></div>';
      $$('#panel-body tr.click').forEach(function (tr) { tr.addEventListener('click', function () { if (S.view !== 'sfd') setView('sfd'); sfd.select(tr.dataset.id); renderEditor(); }); });
    } else if (S.panel === 'loops') renderLoops();
    else if (S.panel === 'sens') renderSens();
    else renderPhase();
  }
  var KIND = { fig: '讲义图表', 'case': '讲义案例', arch: '系统基模', answer: '思考题 · 参考答案', big: '扩展 · 大型综合案例' };
  var PAGE_OF = {};                                         // 模型 → 讲义页码（讲义案例自带 page；课程模型按 answers.js 的对应表）
  (function () {
    var qm = (window.HANDOUT_QA || {}).models || {};
    Object.keys(qm).forEach(function (pg) { qm[pg].forEach(function (id) { if (PAGE_OF[id] == null) PAGE_OF[id] = +pg; }); });
    SDModels.all.forEach(function (x) { if (x.page) PAGE_OF[x.id] = x.page; });
  })();
  function pageLink(m) { if (!HAS_READER) return ''; var pg = PAGE_OF[m.builtin || m.id]; return pg ? '<button class="pg-link" type="button" data-page="' + pg + '" data-tip="在「课程讲义」里翻到这一页">' + ic('book', 12) + ' 讲义第 ' + pg + ' 页</button>' : ''; }
  document.addEventListener('click', function (ev) { var b = ev.target.closest && ev.target.closest('.pg-link'); if (b) openReader(+b.dataset.page); });
  function qaHtml(m) {
    var h = '';
    if (m.tips && m.tips.length) h += '<ul class="tips">' + m.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    var qa = [];
    if (m.q) qa.push({ q: m.q, a: m.a || [] });
    (SDModels.notes || []).forEach(function (n) { if (m.kind === 'arch' && n.page === m.page) qa.push({ q: n.q, a: [].concat(n.a || []) }); });
    qa.forEach(function (x) { h += '<details class="qa"><summary>' + esc(x.q) + '</summary>' + x.a.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</details>'; });
    return h;
  }
  function renderAbout() {
    var m = S.model, k = m.builtin ? CAT[catOf(m)] : null;
    $('#panel-body').innerHTML = '<div class="about-h"><b>' + esc(m.name) + '</b>' + (k ? '<span class="kind" style="--c:' + k.color + '">' + esc(k.short) + '</span>' : '<span class="kind" style="--c:#0891b2">我的画板</span>') + pageLink(m) + '</div>' +
      '<p class="desc">' + esc(m.chapter ? '课程第 ' + m.chapter + ' 讲 · ' + (m.source || '') : (m.source || '自建') + (KIND[m.kind] ? ' · ' + KIND[m.kind] : '')) + '</p>' +
      (m.about ? '<p>' + esc(m.about) + '</p>' : '<p class="desc">自建模型：存量流量图里每个元素一个方程，参数自动变成滑块；回路图里画圈、推一下看它怎么转。</p>') +
      (m.exercise ? '<div class="exercise"><b>推荐练习：</b>' + esc(m.exercise) + '</div>' : '') + qaHtml(m);
  }
  function flowsText(stock) {
    var ins = [], outs = [];
    S.model.elements.forEach(function (f) { if (f.type !== 'flow') return; if (f.to === stock.id) ins.push(f.id); if (f.from === stock.id) outs.push(f.id); });
    return (ins.length || outs.length) ? ('；d/dt = ' + (ins.join(' + ') || '0') + (outs.length ? ' − ' + outs.join(' − ') : '')) : '';
  }
  function currentLoops() {
    if (S.view === 'cld') return { loops: cld.loops(), kind: 'cld' };
    if (!S.derived) {
      var g = SDEngine.derive(S.model, { values: S.run ? valuesAt(S.cursorIdx) : null });
      S.derived = { graph: g, loops: Loops.find(g.nodes.map(function (n) { return n.id; }), g.edges, 60) };
    }
    return { loops: S.derived.loops, kind: 'sfd', graph: S.derived.graph };
  }
  function renderLoops() {
    if (S.panel !== 'loops') return;
    var body = $('#panel-body'), cur = currentLoops(), loops = cur.loops;
    var nameOf = function (id) { if (cur.kind === 'cld') { var n = cld.nodeById(id); return n ? n.name : id; } return nameOfEl(id); };
    var nR = loops.filter(function (l) { return l.sign > 0; }).length, nB = loops.filter(function (l) { return l.sign < 0; }).length;
    var h = '<div class="desc">' + (cur.kind === 'cld' ? '手画回路图里的闭合回路' : '由方程自动推出的闭合回路（边的符号按当前时刻数值的偏导判断）') + '：共 <b>' + loops.length + '</b> 条（增强 R ' + nR + '，调节 B ' + nB + '）。点一条在图上高亮。</div>';
    if (!loops.length) h += '<div class="desc">没有闭合回路。' + (cur.kind === 'cld' ? '用「连线」把变量连成一圈试试。' : '') + '</div>';
    h += '<ul class="loops">' + loops.map(function (lp, i) {
      return '<li class="' + (lp.sign > 0 ? 'r' : lp.sign < 0 ? 'b' : 'q') + (S.loopHi === i ? ' on' : '') + '" data-i="' + i + '"><b>' + lp.label + '</b> ' +
        (lp.sign > 0 ? '增强' : lp.sign < 0 ? '调节' : '未定') + ' · 负号 ' + lp.minus + ' 个' + (lp.delays ? ' · 延迟 ' + lp.delays + ' 处' : '') + '<div class="path">' + lp.nodes.map(nameOf).map(esc).join(' → ') + ' → …</div></li>';
    }).join('') + '</ul>';
    body.innerHTML = h;
    $$('#panel-body li[data-i]').forEach(function (li) {
      li.addEventListener('click', function () {
        var i = +li.dataset.i; S.loopHi = S.loopHi === i ? null : i;
        if (cur.kind === 'cld') cld.highlight(S.loopHi); else sfd.setHighlight(S.loopHi == null ? [] : loops[S.loopHi].nodes);
        renderLoops();
      });
    });
  }
  /* 判断练习（模块一）：图上只高亮一条回路、标签换成「?」，让学生自己数负号判断 R / B */
  function quizSig(loops) { return (S.model.boardId || S.model.builtin || '') + '|' + loops.map(function (l) { return l.nodes.join('>') + l.sign; }).join(';'); }
  function renderQuiz() {
    var body = $('#panel-body'), loops = cld.loops(), sig = quizSig(loops);
    if (!S.quiz || S.quiz.sig !== sig) {
      var idx = []; loops.forEach(function (l, i) { if (l.sign) idx.push(i); });
      for (var k = idx.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), tmp = idx[k]; idx[k] = idx[j]; idx[j] = tmp; }
      S.quiz = { sig: sig, order: idx.slice(0, 6), at: 0, ans: null };
    }
    var Q = S.quiz, nameOf = function (id) { var n = cld.nodeById(id); return n ? n.name : id; };
    var score = '<div class="q-score">本次累计：答对 <b>' + (S.quizRight || 0) + '</b> / ' + (S.quizTotal || 0) + '</div>';
    if (!Q.order.length) {
      cld.quiz = false; cld.highlight(null);
      body.innerHTML = '<div class="desc">这张图里没有闭合回路，没法出题。</div>' + score + '<div class="q-acts"><button class="btn grad" type="button" id="q-next-map">换一张有回路的图 →</button></div>';
      $('#q-next-map').addEventListener('click', quizNextMap); return;
    }
    if (Q.at >= Q.order.length) {
      cld.quiz = false; cld.highlight(null); cld.render();
      body.innerHTML = '<div class="q-done"><b>这张图的 ' + Q.order.length + ' 条回路都判断完了。</b></div>' + score +
        '<div class="q-acts"><button class="btn" type="button" id="q-again">这张图再来一遍</button><button class="btn grad" type="button" id="q-next-map">换一张图 →</button></div>';
      $('#q-again').addEventListener('click', function () { S.quiz = null; renderQuiz(); });
      $('#q-next-map').addEventListener('click', quizNextMap); return;
    }
    var li = Q.order[Q.at], lp = loops[li];
    cld.quiz = Q.ans == null; cld.highlight(li); cld.render();
    var h = '<div class="q-head">第 ' + (Q.at + 1) + ' / ' + Q.order.length + ' 题 · 图上高亮的这条回路是？</div>' +
      '<div class="q-path">' + lp.nodes.map(nameOf).map(esc).join(' → ') + ' → 回到「' + esc(nameOf(lp.nodes[0])) + '」</div>' +
      '<div class="q-tip">沿着高亮的箭头走一圈，数一数有几个「−」：偶数个（包括 0 个）是增强 R，奇数个是调节 B。</div>';
    if (Q.ans == null) {
      h += '<div class="q-acts"><button class="btn q-r" type="button" data-q="1">增强回路 R</button><button class="btn q-b" type="button" data-q="-1">调节回路 B</button></div>';
    } else {
      var ok = Q.ans === lp.sign;
      h += '<div class="q-fb ' + (ok ? 'is-ok' : 'is-bad') + '"><b>' + (ok ? '✓ 对了' : '✗ 不对') + '</b>　这条回路上有 ' + lp.minus + ' 个「−」，' + (lp.minus % 2 ? '奇数' : '偶数') + '个，所以是' + (lp.sign > 0 ? '<b>增强回路 R</b>：变化会被一圈圈放大。' : '<b>调节回路 B</b>：变化会被一圈圈抵消，系统往回拉。') + (lp.delays ? '它上面有 ' + lp.delays + ' 处延迟，调节起来容易过头、来回摆。' : '') + '</div>' +
        '<div class="q-acts"><button class="btn grad" type="button" id="q-next">' + (Q.at + 1 < Q.order.length ? '下一题 →' : '看结果') + '</button></div>';
    }
    body.innerHTML = h + score;
    $$('#panel-body [data-q]').forEach(function (b) {
      b.addEventListener('click', function () {
        Q.ans = +b.dataset.q; S.quizTotal = (S.quizTotal || 0) + 1; if (Q.ans === lp.sign) S.quizRight = (S.quizRight || 0) + 1;
        checkTasks(); renderQuiz();
      });
    });
    if ($('#q-next')) $('#q-next').addEventListener('click', function () { Q.at++; Q.ans = null; renderQuiz(); });
  }
  function quizNextMap() {
    var ids = ALL.map(function (m) { return m.id; }), cur = S.model.builtin, i = ids.indexOf(cur);
    for (var k = 1; k <= ids.length; k++) {
      var id = ids[(i + k + ids.length) % ids.length], m = RAW[id];
      if (m && m.cld && m.cld.nodes.length && Loops.find(m.cld.nodes.map(function (n) { return n.id; }), m.cld.edges, 50).some(function (l) { return l.sign; })) { S.quiz = null; loadBuiltin(id); setPanel('quiz'); return; }
    }
  }
  function renderPhase() {
    var body = $('#panel-body'), stocks = S.model.elements.filter(function (e) { return e.type === 'stock'; });
    var cands = S.model.elements.filter(function (e) { return (e.type === 'stock' || e.type === 'aux' || e.type === 'flow') && S.run && S.run.series[e.id]; });
    var pair = S.phasePair || (S.model.plots && S.model.plots.phase) || (stocks.length >= 2 ? [stocks[0].id, stocks[1].id] : cands.length >= 2 ? [cands[0].id, cands[1].id] : null);
    var opt = function (cur) { return cands.map(function (e) { return '<option value="' + esc(e.id) + '"' + (cur === e.id ? ' selected' : '') + '>' + esc(e.name || e.id) + '</option>'; }).join(''); };
    body.innerHTML = '<div class="p-row"><span class="lab">横轴</span><select id="ph-x">' + opt(pair && pair[0]) + '</select><span class="lab">纵轴</span><select id="ph-y">' + opt(pair && pair[1]) + '</select></div>' +
      '<canvas id="phase" class="mini"></canvas><div class="desc">相图把时间藏进曲线走向：绿点是起点，白点是当前时刻，箭头是方向；闭合的圈 = 周期；缩成一点 = 稳定平衡；虚线是对比运行 B。</div>';
    var draw = function () {
      var x = $('#ph-x').value, y = $('#ph-y').value; S.phasePair = [x, y];
      if (!S.run || !S.run.series[x] || !S.run.series[y]) { Charts.phase($('#phase'), {}); return; }
      Charts.phase($('#phase'), { x: S.run.series[x], y: S.run.series[y], names: [nameOfEl(x), nameOfEl(y)], cursorIdx: S.cursorIdx, xb: S.runB && S.runB.series[x], yb: S.runB && S.runB.series[y] });
      checkTasks();
    };
    $('#ph-x').addEventListener('change', draw); $('#ph-y').addEventListener('change', draw);
    if (cands.length >= 2) draw(); else Charts.phase($('#phase'), { empty: '至少要两个变量才能画相图' });
  }
  /* 敏感性分析：① 单参数扫描——一个参数在 ±r 范围内取若干个值，各跑一遍；② 蒙特卡洛——所有可调参数同时在 ±r 内随机取值，跑 N 遍，画区间带。 */
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function sensSweep(pid, r, n, vid) {
    var p = S.model.elements.filter(function (e) { return e.id === pid; })[0], base = +p.value, out = [];
    for (var k = 0; k < n; k++) {
      var val = base * (1 - r + 2 * r * k / (n - 1)); if (base === 0) val = (p.max == null ? 1 : p.max) * r * k / (n - 1);
      var o = {}; o[pid] = val;
      var res = SDEngine.run(S.model, { params: o });
      if (res.ok && res.series[vid]) out.push({ value: val, values: res.series[vid] });
    }
    return out;
  }
  function sensMC(r, n, vid, seed) {
    var ps = S.model.elements.filter(function (e) { return e.type === 'param' && !e.fixed; }), rnd = rng(seed || 20240607), runs = [];
    for (var k = 0; k < n; k++) {
      var o = {}; ps.forEach(function (p) { o[p.id] = +p.value * (1 + r * (2 * rnd() - 1)); });
      var res = SDEngine.run(S.model, { params: o });
      if (res.ok && res.series[vid]) runs.push(res.series[vid]);
    }
    if (!runs.length) return null;
    var N = runs[0].length, q = { p5: [], p25: [], p50: [], p75: [], p95: [] }, col = new Array(runs.length);
    for (var i = 0; i < N; i++) {
      for (var j = 0; j < runs.length; j++) col[j] = runs[j][i];
      var sorted = col.slice().sort(function (a, b) { return a - b; }), at = function (f) { return sorted[Math.min(sorted.length - 1, Math.round(f * (sorted.length - 1)))]; };
      q.p5.push(at(0.05)); q.p25.push(at(0.25)); q.p50.push(at(0.5)); q.p75.push(at(0.75)); q.p95.push(at(0.95));
    }
    q.count = runs.length; return q;
  }
  function renderSens() {
    var body = $('#panel-body'), m = S.model;
    var ps = m.elements.filter(function (e) { return e.type === 'param' && !e.fixed; });
    var cands = m.elements.filter(function (e) { return e.type !== 'param' && e.type !== 'lookup' && S.run && S.run.series[e.id]; });
    if (!S.run || !ps.length || !cands.length) { body.innerHTML = '<div class="desc">敏感性分析需要：模型能跑通，并且至少有一个可调参数（滑块）。</div>'; return; }
    var st = S.sens = S.sens || { mode: 'sweep', r: 0.2, n: 7 };
    if (!cands.some(function (e) { return e.id === st.v; })) st.v = (chartSeries()[0] || {}).id || cands[0].id;
    if (!ps.some(function (e) { return e.id === st.p; })) st.p = ps[0].id;
    var sel = function (id, arr, cur) { return '<select id="' + id + '">' + arr.map(function (e) { return '<option value="' + esc(e[0]) + '"' + (String(cur) === String(e[0]) ? ' selected' : '') + '>' + esc(e[1]) + '</option>'; }).join('') + '</select>'; };
    body.innerHTML = '<div class="p-row"><span class="lab">方式</span>' + sel('sn-mode', [['sweep', '单参数扫描'], ['mc', '蒙特卡洛（全部参数一起抖）']], st.mode) +
      '<span class="lab">看</span>' + sel('sn-v', cands.map(function (e) { return [e.id, e.name || e.id]; }), st.v) + '</div>' +
      '<div class="p-row">' + (st.mode === 'sweep' ? '<span class="lab">参数</span>' + sel('sn-p', ps.map(function (e) { return [e.id, e.name || e.id]; }), st.p) : '') +
      '<span class="lab">幅度</span>' + sel('sn-r', [[0.1, '±10%'], [0.2, '±20%'], [0.3, '±30%'], [0.5, '±50%']], st.r) +
      (st.mode === 'sweep' ? '<span class="lab">条数</span>' + sel('sn-n', [[5, '5'], [7, '7'], [11, '11']], st.n) : '<button class="btn small go" type="button" id="sn-go">抽样 200 次</button>') + '</div>' +
      '<canvas id="sens" class="mini"></canvas><div class="desc" id="sn-text"></div>';
    var bind = function (id, key, num) { var el = $('#' + id); if (el) el.addEventListener('change', function () { st[key] = num ? +this.value : this.value; S.mc = null; renderSens(); }); };
    bind('sn-mode', 'mode'); bind('sn-v', 'v'); bind('sn-p', 'p'); bind('sn-r', 'r', true); bind('sn-n', 'n', true);
    var t = S.run.t, base = S.run.series[st.v], last = base.length - 1, vname = nameOfEl(st.v);
    if (st.mode === 'sweep') {
      var runs = sensSweep(st.p, st.r, st.n, st.v), cols = ['#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc', '#e879f9'];
      var series = runs.map(function (r, i) { return { id: 'r' + i, name: fmt(r.value), values: r.values, color: cols[Math.round(i * (cols.length - 1) / Math.max(1, runs.length - 1))], width: 1.4 }; });
      series.push({ id: 'base', name: '当前', values: base, color: '#ffffff', width: 2.4 });
      Charts.timeSeries($('#sens'), { t: t, series: series, xlabel: (m.plots && m.plots.xlabel) || '时间' });
      var ends = runs.map(function (r) { return r.values[last]; }), lo = Math.min.apply(null, ends), hi = Math.max.apply(null, ends);
      var rel = Math.abs(base[last]) > 1e-12 ? (hi - lo) / Math.abs(base[last]) / (2 * st.r) : NaN;
      $('#sn-text').innerHTML = '「' + esc(nameOfEl(st.p)) + '」从 ' + fmt(runs[0].value) + ' 到 ' + fmt(runs[runs.length - 1].value) + '（青 → 紫，粗线是当前值）：末时刻的「' + esc(vname) + '」在 <b>' + fmt(lo) + ' ～ ' + fmt(hi) + '</b> 之间（当前 ' + fmt(base[last]) + '）。' +
        (isFinite(rel) ? '参数变 1%，结果大约变 <b>' + rel.toFixed(2) + '%</b>' + (rel > 1.5 ? '：很敏感，这个参数值得花力气估准。' : rel < 0.3 ? '：不敏感，粗估就够。' : '。') : '') + ' 曲线的形状变了没有，比数值变了多少更重要。';
    } else {
      var draw = function () {
        var q = S.mc;
        if (!q) { Charts.timeSeries($('#sens'), { t: t, series: [{ id: 'base', name: '当前', values: base, color: '#ffffff' }] }); $('#sn-text').textContent = '点「抽样 200 次」：所有可调参数同时在 ±' + Math.round(st.r * 100) + '% 内随机取值，各跑一遍，看结果的区间有多宽。'; return; }
        Charts.timeSeries($('#sens'), { t: t, bands: [{ lo: q.p5, hi: q.p95, color: '#4fc3f7', alpha: 0.18 }, { lo: q.p25, hi: q.p75, color: '#4fc3f7', alpha: 0.3 }],
          series: [{ id: 'med', name: '中位数', values: q.p50, color: '#4fc3f7', width: 1.6 }, { id: 'base', name: '当前', values: base, color: '#ffffff', width: 2.2 }], xlabel: (m.plots && m.plots.xlabel) || '时间', legendB: '浅带 5%–95%，深带 25%–75%' });
        $('#sn-text').innerHTML = q.count + ' 次抽样（随机种子固定，结果可复现）：末时刻的「' + esc(vname) + '」中位数 <b>' + fmt(q.p50[last]) + '</b>，90% 的结果落在 <b>' + fmt(q.p5[last]) + ' ～ ' + fmt(q.p95[last]) + '</b>。给结论时报这个区间，而不是一个点。';
      };
      $('#sn-go').addEventListener('click', function () { S.mc = sensMC(st.r, 200, st.v); draw(); });
      draw();
    }
  }
  function nameOfEl(id) { var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; return e ? (e.name || id) : id; }
  function renameModel() {
    var name = window.prompt('模型的名字：', S.model.name || ''); if (name == null) return;
    var about = window.prompt('一两句话的说明（可留空）：', S.model.about || ''); if (about == null) about = S.model.about || '';
    S.model.name = name.trim() || '未命名模型'; S.model.about = about; S.model.builtin = null;
    if (!S.model.boardId) S.model.boardId = uid();
    $('#model-name').textContent = S.model.name; boardUpsert(S.model); renderSide(); renderPanel(); renderCrumb(); scheduleAutosave(); histSoon();
  }

  /* ------------------------------------------------------------------ 导览：逐个播放一个分类里的案例
   * 每个案例两段：① 回路图（停一会儿 → 推一下 → 看信号转圈）；② 存量流量图（时间轴从头扫到尾，曲线一点点画出来）。
   * 时间按「速度」缩放，随时可调；暂停时一切停住（包括转圈）；关掉「自动下一个」则每个案例播完就停。 */
  var STEP = { cld: MOD_ID === 'loops' ? 20000 : 15000, push: MOD_ID === 'loops' ? 4000 : 2500, sfd: 15000, sweep: 10000 };
  var TOUR = { on: false, playing: false, list: [], key: 'all', idx: 0, step: 0, t: 0, dur: 1, pushed: false, done: false, auto: lsGet(LS_TOUR) !== '0', last: 0, raf: 0 };
  if (NOSAVE) TOUR.auto = true;
  (function () {
    $('#tb-list').innerHTML = '<option value="all">全部案例（' + ALL.length + '）</option>' + CATS.map(function (c) { return '<option value="' + c.key + '">' + esc(c.short) + '（' + catModels(c.key).length + '）</option>'; }).join('');
    $('#tb-auto').checked = TOUR.auto;
  })();
  function tourStart(key, id) {
    if (!key) { var m = S.model; key = S.page === 'studio' && m && m.builtin ? catOf(m) : 'all'; id = id || (S.page === 'studio' && m && m.builtin ? m.builtin : null); }
    TOUR.key = key; TOUR.list = catModels(key).map(function (x) { return x.id; });
    TOUR.idx = Math.max(0, id ? TOUR.list.indexOf(id) : 0);
    TOUR.on = true; document.body.classList.add('touring'); $('#tour-bar').hidden = false; $('#tb-list').value = key;
    setPage('studio'); setMax(false);
    tourLoad(); tourPlay(true);
    $$('.nav-link').forEach(function (b) { b.classList.toggle('on', b.dataset.go === 'tour'); });
  }
  function tourStop(quiet) {
    if (!TOUR.on) return;
    TOUR.on = false; cld.select(null); TOUR.playing = false; cancelAnimationFrame(TOUR.raf); TOUR.raf = 0;
    document.body.classList.remove('touring'); $('#tour-bar').hidden = true; $('#tour-cap').hidden = true;
    $$('.nav-link').forEach(function (b) { b.classList.toggle('on', b.dataset.go === S.page); });
    renderCrumb();
    if (!quiet) toast('已退出导览，现在可以自由编辑这个案例', 2200);
  }
  function tourLoad() {
    var m = getModel(TOUR.list[TOUR.idx]); if (!m) return;
    stopSweep(); loadModel(m, true);
    TOUR.step = tourHasCld() ? 0 : 1; TOUR.done = false;
    tourEnter();
  }
  function tourHasCld() { return hasView('cld') && !!S.model && S.model.cld.nodes.length > 0; }
  function tourHasSfd() { return hasView('sfd') && CFG.chart && !!S.model && (S.model.elements || []).length > 0; }
  function tourEnter() {
    var m = S.model; TOUR.t = 0; TOUR.pushed = false;
    if (TOUR.step === 0) {
      setView('cld'); cld.reset(); cld.fit(); TOUR.dur = STEP.cld;
      tourCap('<b>① 回路图</b>　' + esc(m.about || m.name));
    } else if (TOUR.step === 1) {
      if (!S.run || !tourHasSfd()) { TOUR.step = 2; tourEnter(); return; }
      cld.reset(); setView('sfd'); sfd.fit(); S.cursor = 0; setCursor(0); TOUR.dur = STEP.sfd;
      tourCap('<b>' + (tourHasCld() ? '② ' : '') + '存量流量图</b>　同一个模型的方程，曲线随时间一点点画出来（右边）。' + (m.exercise ? '试试：' + esc(m.exercise) : ''));
    } else {
      TOUR.done = true;
      if (TOUR.auto && TOUR.idx < TOUR.list.length - 1) { TOUR.idx++; tourLoad(); return; }
      if (TOUR.auto && TOUR.idx >= TOUR.list.length - 1) { TOUR.idx = 0; tourLoad(); return; }
      tourPlay(false); TOUR.t = TOUR.dur;
      tourCap('<b>这个案例播完了</b>　点 ⏭ 看下一个，或者直接在画布上动手改。');
    }
    tourUi(); renderCrumb();
  }
  function tourCap(html) { var c = $('#tour-cap'); c.innerHTML = html; c.hidden = !html; }
  function tourPlay(on) {
    if (TOUR.done && on) { tourNext(); return; }
    TOUR.playing = !!on; tourUi();
    if (on) { TOUR.last = performance.now(); if (!TOUR.raf) TOUR.raf = requestAnimationFrame(tourFrame); startAnim(); }
  }
  function tourPause() { if (TOUR.on && TOUR.playing) tourPlay(false); }
  function tourFrame(now) {
    TOUR.raf = 0;
    if (!TOUR.on || S.ended) return;
    var dt = Math.min(250, now - TOUR.last); TOUR.last = now;
    if (TOUR.playing) tourAdvance(dt);
    if (TOUR.on && TOUR.playing) TOUR.raf = requestAnimationFrame(tourFrame);
  }
  /* 往前走 ms 毫秒（墙上时间），按速度缩放 */
  function tourAdvance(ms) {
    var left = ms * S.speed, guard = 0;
    while (TOUR.on && !TOUR.done && left > 0 && guard++ < 50) {
      var take = Math.min(left, TOUR.dur - TOUR.t), m = S.model;
      TOUR.t += take; left -= take;
      if (TOUR.step === 0 && !TOUR.pushed && TOUR.t >= STEP.push) {
        TOUR.pushed = true;
        var pid = (m.watch && m.watch.push && cld.nodeById(m.watch.push)) ? m.watch.push : (m.cld.nodes[0] && m.cld.nodes[0].id);
        if (pid) { cld.select({ type: 'node', id: pid }); cld.push(pid, 1); startAnim(); var nd = cld.nodeById(pid); tourCap('<b>① 推一下「' + esc(nd ? nd.name : pid) + '」</b>　看信号沿回路转圈。' + esc((m.watch && m.watch.caption) || '增强回路越转越大，调节回路回到原位，带延迟的会振荡。')); }
        renderEditor();
      }
      if (TOUR.step === 1) setCursor(Math.min(1, TOUR.t / STEP.sweep));
      if (TOUR.t >= TOUR.dur) { TOUR.step++; tourEnter(); }
    }
    tourUi();
  }
  function tourNext() { if (!TOUR.on) return; TOUR.idx = (TOUR.idx + 1) % TOUR.list.length; tourLoad(); if (!TOUR.playing) tourPlay(true); }
  function tourPrev() { if (!TOUR.on) return; TOUR.idx = (TOUR.idx - 1 + TOUR.list.length) % TOUR.list.length; tourLoad(); if (!TOUR.playing) tourPlay(true); }
  function tourJump(id) {
    var i = TOUR.list.indexOf(id);
    if (i < 0) { var m = getModel(id); TOUR.key = m ? catOf(m) : 'all'; TOUR.list = catModels(TOUR.key).map(function (x) { return x.id; }); $('#tb-list').value = TOUR.key; i = Math.max(0, TOUR.list.indexOf(id)); }
    TOUR.idx = i; tourLoad(); tourPlay(true);
  }
  function tourUi() {
    if (!TOUR || !TOUR.on) return;
    var hc = tourHasCld(), hs = tourHasSfd() && !!S.run, nSteps = Math.max(1, (hc ? 1 : 0) + (hs ? 1 : 0)), stepNo = TOUR.step >= 2 ? nSteps : (hc && TOUR.step === 1 ? 1 : 0);
    var frac = TOUR.done ? 1 : (stepNo + Math.min(1, TOUR.t / TOUR.dur)) / nSteps;
    $('#tb-fill').style.width = (frac * 100).toFixed(1) + '%';
    $('#tb-play').innerHTML = ic(TOUR.playing ? 'pause' : 'play', 18);
    $('#tb-play').setAttribute('aria-label', TOUR.playing ? '暂停' : '播放');
    $('#tb-title').textContent = S.model ? S.model.name : '';
    var left = TOUR.done ? 0 : Math.max(0, Math.ceil((TOUR.dur - TOUR.t) / 1000 / S.speed));
    $('#tb-step').textContent = (TOUR.idx + 1) + ' / ' + TOUR.list.length + '　·　' + (TOUR.done ? '播完了' : TOUR.step === 0 ? '① 回路图' : (hc ? '② 曲线' : '曲线')) + (TOUR.done ? '' : '　·　这一段还剩 ' + left + ' 秒') + (TOUR.playing ? '' : '　·　已暂停');
  }
  $('#btn-tour').addEventListener('click', function () { if (TOUR.on) tourStop(); else tourStart(); });
  $('#tb-play').addEventListener('click', function () { tourPlay(!TOUR.playing); });
  $('#tb-next').addEventListener('click', tourNext);
  $('#tb-prev').addEventListener('click', tourPrev);
  $('#tb-stop').addEventListener('click', function () { tourStop(); });
  $('#tb-auto').addEventListener('change', function () { TOUR.auto = this.checked; if (!NOSAVE) lsSet(LS_TOUR, TOUR.auto ? '1' : '0'); toast(TOUR.auto ? '每个案例播完自动换下一个' : '每个案例播完就停住，点 ⏭ 再换'); });
  $('#tb-list').addEventListener('change', function () { TOUR.key = this.value; TOUR.list = catModels(TOUR.key).map(function (x) { return x.id; }); TOUR.idx = 0; tourLoad(); tourPlay(true); });

  /* ------------------------------------------------------------------ 练习 */
  var TASKS = [
    { id: 'r', text: '在回路图里画一个增强回路 R（两个变量互相 + 连起来）', check: function () { return S.view === 'cld' && cld.loops().some(function (l) { return l.sign > 0; }) && !S.model.builtin; }, go: function () { newBoard(); setView('cld'); cld.setTool('node'); renderTools(); } },
    { id: 'b', text: '再画一个调节回路 B（圈里有奇数个 −）', check: function () { return S.view === 'cld' && cld.loops().some(function (l) { return l.sign < 0; }) && !S.model.builtin; } },
    { id: 'push', text: '点「推一下」，看信号沿回路转圈（增强回路越转越大，调节回路回到原位）', check: function () { return S.pushes > 0; } },
    { id: 'delay', text: '给调节回路的一条连线加「延迟 ‖」，再推一下，看它开始振荡', check: function () { return S.pushes > 0 && S.view === 'cld' && cld.loops().some(function (l) { return l.sign < 0 && l.delays > 0; }); } },
    { id: 'sir', text: '打开「SIR 传染」，把 β 调到 R₀ = β/γ < 1，让疫情熄灭（感染者曲线一路下降）', check: function () { if (!S.run || !/sir/.test(S.model.builtin || S.model.id)) return false; var I = S.run.series.I; return I && I[0] > 0 && Math.max.apply(null, Array.prototype.slice.call(I)) <= I[0] * 1.0001; }, go: function () { setPage('studio'); loadBuiltin('sir'); } },
    { id: 'tub', text: '打开「浴缸」，让第 4–8 分钟的水位保持平顶（进水 = 出水）', check: function () { if (!S.run || !/bathtub/.test(S.model.builtin || S.model.id)) return false; var L = S.run.series.L, i1 = Math.round(4.5 / S.run.dt), i2 = Math.round(7.5 / S.run.dt); return L && Math.abs(L[i2] - L[i1]) < 1e-9 && L[i1] > 0; }, go: function () { setPage('studio'); loadBuiltin('bathtub'); } },
    { id: 'dt', text: '打开「步长 dt」，把 dt 调到 τ/4 以下，让曲线和解析解重合；再调回 1 看它发散', check: function () { if (!S.run || !/drain/.test(S.model.builtin || S.model.id)) return false; var L = S.run.series.L, E = S.run.series.exact, worst = 0; for (var i = 0; i < L.length; i++) worst = Math.max(worst, Math.abs(L[i] - E[i])); return worst < 2; }, go: function () { setPage('studio'); loadBuiltin('drain'); } },
    { id: 'beer', text: '打开「啤酒游戏」，把 β（在途量记得几成）调到 1，让工厂订单峰值降到 60 以下', check: function () { if (!S.run || !/beer/.test(S.model.builtin || S.model.id)) return false; var o = S.run.series.ord_f; return o && Math.max.apply(null, Array.prototype.slice.call(o)) < 60; }, go: function () { setPage('studio'); loadBuiltin('beer'); } },
    { id: 'ab', text: '任意模型：点「存为对比 B」，再改一个参数，看 A / B 两条曲线的差别', check: function () { return !!S.runB; } },
    { id: 'phase', text: '打开「捕食者–猎物」，在右栏「相图」看闭合轨道', check: function () { return S.panel === 'phase' && /lv/.test(S.model.builtin || S.model.id) && !!S.run; }, go: function () { setPage('studio'); loadBuiltin('lv'); setPanel('phase'); } },
    { id: 'build', text: '新建空白画板：加一个存量、一条流入它的流量，写上方程，跑出一条曲线', check: function () { return !S.model.builtin && !!S.run && S.model.elements.some(function (e) { return e.type === 'stock'; }) && S.model.elements.some(function (e) { return e.type === 'flow' && e.to; }); }, go: function () { newBoard(); setView('sfd'); } },
    { id: 'export', text: '下载 .json 或导出方程表 .md，把模型交进作业', check: function () { return S.exported; } },
    { id: 'quiz', only: 'loops', text: '在右栏「判断练习」里答对 5 道「这个回路是 R 还是 B」', check: function () { return (S.quizRight || 0) >= 5; }, go: function () { setPage('studio'); loadBuiltin('loop_count'); setPanel('quiz'); } }
  ];
  TASKS_M = TASKS.filter(function (t) { return CFG.tasks ? CFG.tasks.indexOf(t.id) >= 0 : !t.only; });
  var TASKS_M;
  function checkTasks() {
    var changed = false;
    TASKS_M.forEach(function (t) { if (!S.tasks[t.id]) { var ok = false; try { ok = !!t.check(); } catch (e) { ok = false; } if (ok) { S.tasks[t.id] = true; changed = true; } } });
    var n = TASKS_M.filter(function (t) { return S.tasks[t.id]; }).length; $('#nav-tasks').textContent = n + ' / ' + TASKS_M.length;
    if (changed) { if (!NOSAVE) lsSet(LS_TASKS, JSON.stringify(S.tasks)); if (S.page === 'practice') renderTasks(); else toast('练习 ✓ ' + n + ' / ' + TASKS_M.length); }
  }
  function renderTasks() {
    var done = TASKS_M.filter(function (t) { return S.tasks[t.id]; }).length, pct = Math.round(100 * done / TASKS_M.length);
    $('#v-practice').innerHTML = '<div class="practice"><div class="card pr-head"><div class="ring" style="--p:' + pct + '"><b>' + done + '/' + TASKS_M.length + '</b></div><div><h2>练习任务</h2><p>' + TASKS_M.length + ' 个小任务。你在建模台里操作时自动打勾，进度存在这个浏览器里。</p></div></div>' +
      '<ul class="tasks">' + TASKS_M.map(function (t, i) { return '<li class="' + (S.tasks[t.id] ? 'done' : '') + '"><span class="box">' + (S.tasks[t.id] ? '✓' : '') + '</span><span class="no">' + (i < 9 ? '0' : '') + (i + 1) + '</span><span class="tx">' + esc(t.text) + '</span>' + (t.go ? '<button class="btn small" type="button" data-task="' + t.id + '">去做 →</button>' : '') + '</li>'; }).join('') +
      '</ul><p class="desc" style="margin-top:14px"><button class="btn small" type="button" id="t-reset">清空进度</button></p></div>';
    $$('#v-practice [data-task]').forEach(function (b) { b.addEventListener('click', function () { var t = TASKS_M.filter(function (x) { return x.id === b.dataset.task; })[0]; if (t && t.go) t.go(); }); });
    $('#t-reset').addEventListener('click', function () { S.tasks = {}; lsSet(LS_TASKS, '{}'); renderTasks(); checkTasks(); });
  }

  /* ------------------------------------------------------------------ 讲义（reader.js） */
  function readerMount() {
    if (!HAS_READER || Reader.mounted()) return;
    var by = {}; SDModels.all.forEach(function (x) { by[x.id] = x; });
    Reader.mount($('#reader'), {
      openModel: function (id) { setPage('studio'); loadBuiltin(id); setPanel('about'); toast('已打开：' + (by[id] ? by[id].name : id)); },
      modelName: function (id) { return by[id] ? by[id].name : ''; },
      modelAnswer: function (id) { return by[id] ? (by[id].a || []) : []; }
    });
    Reader.setTheme(Theme.get());
  }
  function openReader(page) { if (!HAS_READER) return; setPage('read'); if (page != null) Reader.show(page); }

  /* ------------------------------------------------------------------ 保存 / 载入 / 导出 */
  function saveToBrowser() {
    var name = window.prompt('给新画板起个名字：', (S.model.name || '我的模型').replace(/（已修改）$/, ''));
    if (!name) return;
    newBoard(S.model, name.trim()); toast('已另存为新画板：' + name.trim());
  }
  function download(name, blob) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  var FORMAT = 'sd-lab-model';
  /* 导出：整个模型加一个格式标记。导入时不依赖标记，只要有 elements 数组就认。 */
  function modelFile() {
    var m = copyModel(S.model), out = { format: FORMAT, formatVersion: 1, app: '系统动力学建模台 ' + (CR.VERSION || ''), savedAt: new Date().toISOString() };
    delete m.builtin; Object.keys(m).forEach(function (k) { out[k] = m[k]; });
    return out;
  }
  /* 导入：补齐缺的字段和位置（手写的 / 旧版的 / 别的工具转出来的 json 也能打开），已有的位置原样保留。 */
  function normalizeModel(m) {
    if (typeof m === 'string') m = JSON.parse(m);
    if (m && m.model && Array.isArray(m.model.elements)) m = m.model;
    if (!m || !Array.isArray(m.elements)) throw new Error('不是本工具的模型文件（缺少 elements）');
    m = copyModel(m); delete m.format; delete m.formatVersion; delete m.app; delete m.savedAt;
    m.builtin = null; m.name = m.name || '导入的模型'; m.source = m.source || '自建';
    m.time = m.time || { start: 0, end: 50, dt: 0.25, method: 'euler' };
    m.plots = m.plots || { series: [] }; m.presets = m.presets || [];
    m.elements = m.elements.filter(function (e) { return e && e.id && /^(stock|flow|aux|param|lookup)$/.test(e.type); });
    SDModels.autoLayout(m);
    m.cld = SDModels.circleLayout({ nodes: (m.cld && m.cld.nodes) || [], edges: (m.cld && m.cld.edges) || [], notes: m.cld && m.cld.notes });
    var ids = {}; m.cld.nodes.forEach(function (n) { ids[n.id] = 1; });
    m.cld.edges = m.cld.edges.filter(function (e) { return e && ids[e.from] && ids[e.to]; });
    return m;
  }
  function openText(text, fname) {
    try { var m = normalizeModel(text); m.builtin = null; m.boardId = uid(); tourStop(true); boardUpsert(m); setPage('studio'); loadModel(m); toast('已打开：' + (m.name || fname || '')); return true; }
    catch (e) { toast('打不开：' + (e.message || e), 3000); return false; }
  }
  function exportCsv() {
    if (!S.run) { toast('先跑出一条曲线'); return; }
    var ids = Object.keys(S.run.series), q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    var lines = [['time'].concat(ids).join(','), [q('时间')].concat(ids.map(function (id) { return q(nameOfEl(id)); })).join(',')];
    for (var i = 0; i <= S.run.n; i++) { var row = [S.run.t[i]]; for (var k = 0; k < ids.length; k++) row.push(S.run.series[ids[k]][i]); lines.push(row.join(',')); }
    download((S.model.name || 'model').replace(/[\\/:*?"<>|]/g, '_') + '.csv', new Blob(['﻿' + lines.join('\r\n') + '\r\n'], { type: 'text/csv' }));
    S.exported = true; checkTasks();
  }
  function downloadJson() {
    var m = modelFile();
    download((m.name || 'model').replace(/[\\/:*?"<>|]/g, '_') + '.json', new Blob([JSON.stringify(m, null, 1)], { type: 'application/json' }));
    S.exported = true; checkTasks();
  }
  $('#file-open').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { openText(rd.result, f.name); };
    rd.readAsText(f, 'utf-8'); this.value = '';
  });
  document.addEventListener('dragover', function (ev) { if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) ev.preventDefault(); });
  document.addEventListener('drop', function (ev) {
    var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]; if (!f) return;
    ev.preventDefault();
    var rd = new FileReader(); rd.onload = function () { openText(rd.result, f.name); }; rd.readAsText(f, 'utf-8');
  });
  function exportPng() {
    var stage = S.view === 'cld' ? $('#stage-cld') : $('#stage-sfd'), chart = CFG.chart ? $('#chart') : null;
    var W = Math.max(stage.width, chart ? chart.width : 0), H = stage.height + (chart ? chart.height : 0) + 60;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d'); ctx.fillStyle = Theme.c('#0b1016'); ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = Theme.c('#4fc3f7'); ctx.font = 'bold 22px ' + StageView.FONT; ctx.fillText(S.model.name || '', 16, 32);
    ctx.fillStyle = Theme.c('#8b98a8'); ctx.font = '13px ' + StageView.FONT; ctx.fillText((S.model.source ? '来源：' + S.model.source + ' · ' : '') + '系统动力学建模台', 16, 52);
    ctx.drawImage(stage, 0, 60); if (chart) ctx.drawImage(chart, 0, 60 + stage.height);
    c.toBlob(function (b) { if (b) download((S.model.name || 'model') + '.png', b); S.exported = true; checkTasks(); }, 'image/png');
  }
  function mdTable() {
    var tN = { stock: '存量', flow: '流量', aux: '辅助变量', param: '参数', lookup: '查表' }, v = S.run ? valuesAt(S.run.n) : {};
    var lines = ['# ' + (S.model.name || '模型') + ' · 方程表', '', (S.model.source ? '来源：' + S.model.source + '  ' : '') + '时间 ' + S.model.time.start + '–' + S.model.time.end + '，dt = ' + S.model.time.dt + '，' + (S.model.time.method === 'rk4' ? 'RK4' : '欧拉'), '',
                 '| 类型 | 名称 | 变量名 | 方程 / 值 | 末时刻的值 |', '|---|---|---|---|---|'];
    S.model.elements.forEach(function (e) {
      var eq = e.type === 'stock' ? ('初值 ' + (e.init == null ? '' : e.init) + flowsText(e)) : e.type === 'param' ? String(e.value) : e.type === 'lookup' ? JSON.stringify(e.points) : (e.eq || '');
      lines.push('| ' + tN[e.type] + ' | ' + (e.name || e.id) + ' | `' + e.id + '` | `' + eq.replace(/\|/g, '\\|') + '` | ' + (e.type === 'param' ? '' : (v[e.id] == null ? '' : fmt(v[e.id]))) + ' |');
    });
    if (S.model.cld && S.model.cld.edges.length) {
      lines.push('', '## 因果回路图', '', '| 从 | 到 | 符号 | 延迟 |', '|---|---|---|---|');
      S.model.cld.edges.forEach(function (e) { lines.push('| ' + e.from + ' | ' + e.to + ' | ' + (e.sign > 0 ? '+' : '−') + ' | ' + (e.delay ? '‖' : '') + ' |'); });
      var lps = Loops.find(S.model.cld.nodes.map(function (n) { return n.id; }), S.model.cld.edges, 100);
      if (lps.length) { lines.push('', '回路：'); lps.forEach(function (l) { lines.push('- ' + l.label + '（' + (l.sign > 0 ? '增强' : '调节') + '，负号 ' + l.minus + ' 个）：' + l.nodes.join(' → ') + ' → …'); }); }
    }
    return lines.join('\n') + '\n';
  }
  function exportMd() { download((S.model.name || 'model') + '.md', new Blob([mdTable()], { type: 'text/markdown' })); S.exported = true; checkTasks(); }

  /* ------------------------------------------------------------------ 帮助 / 主题 / 退出 / 键盘 / 页脚 / 提示 */
  function toggleHelp(force) {
    var h = $('#help'), show = force == null ? h.hidden : force;
    h.hidden = !show;
    if (!show && !NOSAVE) lsSet(LS_HELP, '1');
  }
  $('#btn-help').addEventListener('click', function () { toggleHelp(true); });
  $('#help-close').addEventListener('click', function () { toggleHelp(false); });
  $('#help').addEventListener('click', function (ev) { if (ev.target === $('#help')) toggleHelp(false); });
  function redrawAll() { if (S.page !== 'studio') return; cld.render(); sfd.render(); renderChart(); if (S.panel === 'phase' || S.panel === 'sens') renderPanel(); }
  function syncTheme() { var l = Theme.get() === 'light'; $('#btn-theme').innerHTML = ic(l ? 'moon' : 'sun', 16); $('#btn-theme').setAttribute('data-tip', l ? '切换到深色（T）' : '切换到浅色（T）'); }
  Theme.onChange(function () { syncTheme(); redrawAll(); if (window.Reader) Reader.setTheme(Theme.get()); });
  $('#btn-theme').addEventListener('click', function () { Theme.toggle(); });
  syncTheme();
  function doExit() {
    S.ended = true; tourStop(true); clearTimeout(autosaveT);
    if (S.anim) cancelAnimationFrame(S.anim); if (rafId) cancelAnimationFrame(rafId);
    try { cld.destroy(); sfd.destroy(); } catch (e) { /* 已释放 */ }
    S.run = null; S.runB = null;
    try { window.close(); } catch (e) { /* 浏览器不允许 */ }
    setTimeout(function () { document.body.className = ''; document.body.innerHTML = '<div class="ended">已停止运行，所有计算和动画都已结束，可以直接关闭这个标签页。</div>'; }, 150);
  }
  $('#btn-exit').addEventListener('click', doExit);
  document.addEventListener('keydown', function (ev) {
    var tg = ev.target, soft = tg && (tg.type === 'range' || tg.type === 'checkbox') && !/^(Arrow|Home|End|Page| $)/.test(ev.key);
    if (tg && /INPUT|SELECT|TEXTAREA/.test(tg.tagName) && !soft) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      var k = ev.key.toLowerCase();
      if (k === 'z' && S.page === 'studio') { ev.preventDefault(); histGo(ev.shiftKey ? 1 : -1); }
      else if (k === 'y' && S.page === 'studio') { ev.preventDefault(); histGo(1); }
      else if (k === 's') { ev.preventDefault(); downloadJson(); }
      else if (k === 'o') { ev.preventDefault(); $('#file-open').click(); }
      return;
    }
    if (ev.altKey) return;
    var key = ev.key;
    if (key === '\\') { setNav(!navShown(), true); return; }
    if (key === 'g' || key === 'G') { if (TOUR.on) tourStop(); else tourStart(); return; }
    if (key === '[') { setSpeed(S.speed - 0.25, true); return; }
    if (key === ']') { setSpeed(S.speed + 0.25, true); return; }
    if (key === 'h' || key === 'H' || key === '?') { toggleHelp(); return; }
    if (key === 't' || key === 'T') { Theme.toggle(); return; }
    if (key === 'Escape') { if (!$('#help').hidden) toggleHelp(false); else if (narrow() && navShown()) setNav(false); else if (S.page === 'studio') { (S.view === 'cld' ? cld : sfd).setTool('select'); renderTools(); hint(''); } return; }
    if (key === '1') { setPage('home'); return; } if (key === '2') { setPage('studio'); return; } if (key === '3') { setPage('practice'); return; } if (key === '4' && HAS_READER) { setPage('read'); return; }
    if (S.page === 'read') { if (key === 'ArrowRight') Reader.show(Reader.page() + 1); else if (key === 'ArrowLeft') Reader.show(Reader.page() - 1); return; }
    if (S.page !== 'studio') return;
    if (key === ' ' && TOUR.on) { ev.preventDefault(); tourPlay(!TOUR.playing); }
    else if (TOUR.on && key === 'ArrowRight') tourNext();
    else if (TOUR.on && key === 'ArrowLeft') tourPrev();
    else if (key === 'b' || key === 'B') setMax(!document.body.classList.contains('cmax'));
    else if (key === 'Delete' || key === 'Backspace') { if (S.view === 'cld') cld.removeSelected(); else if (sfd.selected()) sfd.remove(sfd.selected()); }
    else if (key === 'p' || key === 'P') { if (S.view === 'cld') doPush(); }
    else if (key === 'Enter') runModel({ sweep: true });
  });
  (function () {
    var t = '作者 ' + (CR.AUTHOR || 'Shuyao Gao') + (CR.AUTHOR_EMAIL ? '（' + CR.AUTHOR_EMAIL + '）' : '') + ' · ' + (CR.UNIVERSITY_EN || '') + ' · ' + (CR.UNIVERSITY_KO || '') +
      ' · 代码 MIT，文档 CC BY 4.0 · 属于 ' + (CR.SERIES_NAME || 'AI 教学演示案例') + '系列 · 课程模型的方程与参数来自课程配套演示程序；讲义案例是为说明结构而写的示意模型，数字不是实证估计';
    $('#foot').textContent = t; $('#foot').title = t;
  })();
  var tip = $('#tip'), tipEl = null, coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  document.addEventListener('mouseover', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-tip]'); if (el === tipEl) return; tipEl = el;
    if (!el || coarse) { tip.hidden = true; return; }
    tip.textContent = el.getAttribute('data-tip'); tip.hidden = false;
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2)), y = r.bottom + 8;
    if (y + th > window.innerHeight - 8) y = r.top - th - 8;
    tip.style.left = x + 'px'; tip.style.top = Math.max(8, y) + 'px';
  });
  document.addEventListener('pointerdown', function () { tip.hidden = true; tipEl = null; });
  var wasNarrow = narrow();
  window.addEventListener('resize', function () {
    var n = narrow(); if (n !== wasNarrow) { wasNarrow = n; document.body.classList.remove('nav-on'); }
    clearTimeout(window.__rs); window.__rs = setTimeout(redrawAll, 80);
  });

  /* ------------------------------------------------------------------ 启动 */
  try { S.tasks = JSON.parse(lsGet(LS_TASKS) || '{}') || {}; } catch (e) { S.tasks = {}; }
  if (NOSAVE) S.tasks = {};
  renderSide();
  loadBuiltin(ALL[0].id);
  setView('cld');
  var qMode = QS.get('mode'), qModel = QS.get('model');
  if (qModel && getModel(qModel) && RAW[qModel] && ALL.indexOf(RAW[qModel]) >= 0) loadBuiltin(qModel);
  if (qMode === 'watch' || qMode === 'tour') tourStart(qModel && RAW[qModel] ? catOf(RAW[qModel]) : 'all', qModel);
  else if (qMode === 'read') setPage('read');
  else if (qMode === 'practice') setPage('practice');
  else if (qMode === 'build' || qMode === 'studio' || qModel) setPage('studio');
  else setPage('home');
  if (QS.get('view')) setView(QS.get('view'));
  if (QS.get('panel')) setPanel(QS.get('panel'));
  checkTasks();
  if (!QS.has('nohelp') && !NOSAVE && !lsGet(LS_HELP)) toggleHelp(true);

  window.__sdl = { S: S, TOUR: TOUR, STEP: STEP, cld: cld, sfd: sfd, setPage: setPage, setMode: go, setView: setView, setPanel: setPanel, loadBuiltin: loadBuiltin, loadModel: loadModel, runModel: runModel, doPush: doPush,
                   applyPreset: applyPreset, saveB: saveB, mdTable: mdTable, modelFile: modelFile, boards: function () { return BOARDS; }, newBoard: newBoard, boardOpen: boardOpen, boardRename: boardRename, boardDelete: boardDelete,
                   renderSide: renderSide, setGroup: setGroup, setNav: setNav, navShown: navShown, dropCreate: dropCreate, setMax: setMax, openReader: openReader, setSpeed: setSpeed, catOf: catOf, CATS: CATS, normalizeModel: normalizeModel,
                   openText: openText, histGo: histGo, histPush: histPush, sensSweep: sensSweep, sensMC: sensMC, deriveCld: deriveCld, TASKS: TASKS, checkTasks: checkTasks, setCursor: setCursor,
                   tourStart: tourStart, tourStop: tourStop, tourPlay: tourPlay, tourNext: tourNext, tourPrev: tourPrev, tourAdvance: tourAdvance, toggleHelp: toggleHelp };

  /* ------------------------------------------------------------------ 截图场景 */
  var shot = QS.get('shot');
  if (shot) {
    if (shot === 'cld') { setPage('studio'); loadBuiltin('sir'); setView('cld'); setPanel('loops'); cld.push('感染者', 1); for (var i = 0; i < 150; i++) cld.tick(1 / 60); cld.highlight(0); renderLoops(); }
    if (shot === 'sfd') { setPage('studio'); loadBuiltin('world'); setView('sfd'); setPanel('eq'); setCursor(0.42); }
    if (shot === 'beer') { setPage('studio'); loadBuiltin('beer'); setView('sfd'); applyPreset(0); saveB(); applyPreset(1); setPanel('eq'); }
    if (shot === 'lv') { setPage('studio'); loadBuiltin('lv'); setView('sfd'); setPanel('phase'); setCursor(0.6); }
    if (shot === 'watch' || shot === 'tour') { tourStart('course', 'pop_res'); tourAdvance(STEP.push + 10); tourPlay(false); for (var j = 0; j < 120; j++) cld.tick(1 / 60); }
    if (shot === 'practice') { S.tasks = { r: 1, b: 1, push: 1, sir: 1 }; checkTasks(); setPage('practice'); }
  }

  /* ------------------------------------------------------------------ 自检 */
  function overflow() {
    var out = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('page horizontal overflow');
    ['#v-studio', '#v-home', '#bar'].forEach(function (s) { var el = $(s); if (el && !el.hidden && el.scrollWidth > el.clientWidth + 1) out.push(s + ' horizontal overflow ' + el.scrollWidth + '>' + el.clientWidth); });
    return out;
  }
  /* 分模块的自检（模块一、二、三）：界面收起得对、案例都在、能新建能拖、导览能播、模块自己的功能 */
  function moduleChecks() {
    var shown = function (el) { return !!el && !el.hidden && el.getBoundingClientRect().width > 0; };
    setPage('home');
    if ($$('#v-home .r-step').length !== 4 || !$('#v-home .r-step.on[href="' + CFG.file + '"]')) throw new Error('route strip');
    if (!HAS_READER && $('#v-home [data-home="read"]')) throw new Error('reader button in a module without reader');
    setPage('studio');
    var nside = $$('#side-list .s-item[data-id]').length; if (nside !== ALL.length) throw new Error('sidebar lists ' + nside + ' of ' + ALL.length);
    ALL.forEach(function (x) { if (!CAT[catOf(x)]) throw new Error('no group for ' + x.id); });
    ['cld', 'sfd'].forEach(function (v) { setView(v); if (!hasView(S.view)) throw new Error('view not clamped: ' + v); });
    setPanel('sens'); if (S.panel !== 'about') throw new Error('panel not clamped');
    if (!CFG.chart && shown($('.chart-card'))) throw new Error('chart shown in a module without curves');
    if (CFG.views.length < 2 && shown($('#view-tabs'))) throw new Error('view tabs shown with one view');
    if (!HAS_READER && shown($('.nav-link[data-go="read"]'))) throw new Error('reader link shown');
    $$('#ptabs button').forEach(function (b) { if (shown(b) !== hasPanel(b.dataset.panel)) throw new Error('panel tab ' + b.dataset.panel); });
    if (!!$('#b-run') !== !!CFG.dock.run) throw new Error('run button');
    log.push('module ui: views ' + CFG.views.join('+') + ', panels ' + CFG.panels.join('+') + ', chart ' + !!CFG.chart);
    // 新建画板 + 从工具栏拖出元素
    var nb0 = BOARDS.length, nbm = newBoard(); setView(CFG.views[0]);
    var cr = $(S.view === 'cld' ? '#stage-cld' : '#stage-sfd').getBoundingClientRect();
    var d1 = dropCreate(S.view === 'cld' ? 'node' : 'stock', cr.left + cr.width * 0.4, cr.top + cr.height * 0.5);
    var cnt = S.view === 'cld' ? S.model.cld.nodes.length : S.model.elements.length;
    if (!d1 || cnt !== 1 || BOARDS.length !== nb0 + 1) throw new Error('drag-create in module: ' + cnt);
    boardDelete(nbm.boardId); if (BOARDS.length !== nb0) throw new Error('board delete');
    var back = JSON.parse(JSON.stringify(getModel(ALL[ALL.length - 1].id))); loadModel(back);
    if (S.model.cld.edges.length !== RAW[ALL[ALL.length - 1].id].cld.edges.length) throw new Error('json roundtrip');
    var sp = $('#speed'); sp.value = '0.5'; sp.dispatchEvent(new Event('input', { bubbles: true })); if (S.speed !== 0.5) throw new Error('speed'); setSpeed(1);
    log.push('boards, drag-create, json, speed ok');
    if (MOD_ID === 'loops') {
      loadBuiltin('loop_count'); setPanel('quiz');
      if (!cld.quiz || !$('#panel-body [data-q]')) throw new Error('quiz did not start');
      var right0 = S.quizRight || 0, asked = 0, guard = 0;
      while ((S.quizRight || 0) - right0 < 5 && guard++ < 40) {
        if ($('#panel-body [data-q]')) {
          var lp = cld.loops()[S.quiz.order[S.quiz.at]];
          if (!lp || !cld.quiz) throw new Error('quiz state');
          $('#panel-body [data-q="' + lp.sign + '"]').click(); asked++;
          if (cld.quiz || !$('#panel-body .q-fb.is-ok')) throw new Error('quiz feedback');
          $('#q-next').click();
        } else if ($('#q-next-map')) $('#q-next-map').click();
        else throw new Error('quiz stuck');
      }
      if (!S.tasks.quiz) throw new Error('quiz task not ticked: ' + S.quizRight);
      setPanel('about'); if (cld.quiz) throw new Error('quiz flag left on');
      log.push('quiz: ' + asked + ' answers across maps, task ticked');
      loadBuiltin('loop_delay'); doPush(); for (var i = 0; i < 120; i++) cld.tick(1 / 60);
      if (!cld.loops().some(function (l) { return l.sign < 0 && l.delays; })) throw new Error('delay lesson');
    }
    if (MOD_ID === 'stocks') {
      loadBuiltin('lec_bathtub'); if (!S.run || !$('#params .prow')) throw new Error('bathtub');
      saveB(); if (!S.runB) throw new Error('compare B');
    }
    if (MOD_ID === 'behavior') {
      loadBuiltin('logistic'); setView('cld'); if (!cld.loops().length) throw new Error('logistic loops'); setView('sfd'); setPanel('phase'); setPanel('loops');
      if (!S.run) throw new Error('logistic run');
    }
    // 导览：第一组的头两个
    tourStart(CATS[0].key); if (!TOUR.on || S.model.builtin !== TOUR.list[0]) throw new Error('tour start');
    tourPlay(false); TOUR.auto = true;
    var hc = tourHasCld();
    if (hc) { tourAdvance(STEP.push + 1); if (!TOUR.pushed) throw new Error('tour push'); }
    var id0 = TOUR.idx, len = TOUR.list.length;
    tourAdvance((TOUR.step === 0 ? STEP.cld - TOUR.t + (tourHasSfd() && S.run ? STEP.sfd : 0) : STEP.sfd - TOUR.t) + 10);
    if (len > 1 && TOUR.idx !== id0 + 1) throw new Error('tour did not advance: ' + TOUR.idx + ' step ' + TOUR.step);
    if (!hasView('sfd') && S.view !== 'cld') throw new Error('tour left the CLD');
    tourStop(true); if (TOUR.on) throw new Error('tour stop');
    log.push('tour ok (' + (hc ? 'loop' : 'curve') + ' first)');
    var th0 = Theme.get(); Theme.toggle(); Theme.set(th0);
    setPage('practice'); checkTasks(); if ($$('#v-practice .tasks li').length !== TASKS_M.length) throw new Error('practice page');
    log.push('tasks ' + TASKS_M.length);
    setPage('studio');
    return wait(60);
  }
  if (TEST) {
    var log = [], t0 = performance.now(), wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var visible = function (el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 4 && r.left < window.innerWidth - 4; };
    var homeOverflow = [];
    wait(300).then(function () {
      // 首页 + 目录看得见、打得开
      if (S.page !== 'home' || !$('#v-home .hero')) throw new Error('home page not shown');
      if ($$('#v-home [data-cat]').length !== CATS.length) throw new Error('home categories');
      homeOverflow = overflow();
      if (!visible($('#btn-side'))) throw new Error('the 目录 button is not visible');
      if (narrow()) { if (navShown()) throw new Error('drawer open on start'); $('#btn-side').click(); }
      else if (!navShown()) throw new Error('sidebar hidden on a wide screen');
      return wait(380);
    }).then(function () {
      if (!navShown() || !visible($('#nav')) || !visible($('#side-list .s-item[data-id]'))) throw new Error('sidebar not visible after opening');
      $('#btn-side').click();
      return wait(380);
    }).then(function () {
      if (navShown()) throw new Error('sidebar did not close');
      if (!visible($('#btn-side'))) throw new Error('目录 button gone after closing the sidebar');
      $('#btn-side').click();
      return wait(380);
    }).then(function () {
      if (!navShown()) throw new Error('sidebar did not reopen');
      log.push('sidebar toggles (' + (narrow() ? 'drawer' : 'docked') + ')');
      if (narrow()) setNav(false);
      setPage('studio');
      var bad = [];
      ALL.forEach(function (m) {
        loadBuiltin(m.id);
        if (!S.run) bad.push(m.id + ': no run ' + JSON.stringify(S.errors));
        else if (S.run.blowup >= 0) bad.push(m.id + ': blowup');
        setView('cld'); setPanel('loops'); setView('sfd'); setPanel('eq'); setPanel('phase'); setPanel('about');
        log.push(m.id + ' n=' + (S.run && S.run.n) + ' loops=' + currentLoops().loops.length);
      });
      if (bad.length) throw new Error(bad.join('; '));
      log.push('all ' + ALL.length + ' models ran (module ' + MOD_ID + ')');
      if (!FULL) return moduleChecks().then(function () { return 'MOD'; });
      loadBuiltin('sir'); setView('cld'); doPush(); for (var i = 0; i < 200; i++) cld.tick(1 / 60);
      log.push('push ok: ' + Object.keys(cld.values()).length);
      loadBuiltin('beer'); applyPreset(0); saveB(); applyPreset(1);
      var pk = Math.max.apply(null, Array.prototype.slice.call(S.run.series.ord_f)); log.push('beer beta=1 peak ord_f ' + pk.toFixed(2));
      if (!(pk < 60)) throw new Error('beer preset did not change the result');
      loadModel(SDModels.blank());
      var st = sfd.addElement('stock', 300, 300); st.init = '10';
      var pa = sfd.addElement('param', 300, 450); pa.value = 0.1;
      var fl = sfd.addFlow(null, st.id, 150, 300); fl.eq = pa.id + ' * ' + st.id;
      onModelEdited(true);
      if (!S.run || !(S.run.series[st.id][S.run.n] > 10)) throw new Error('custom model did not grow');
      if (!$('#params .prow')) throw new Error('param slider missing');
      sfd.select(st.id); renderEditor(); if ($('#inspector').hidden || !$('#f-init')) throw new Error('inspector not shown'); $('#i-close').click(); if (!$('#inspector').hidden) throw new Error('inspector close');
      log.push('custom model ok: ' + S.run.series[st.id][S.run.n].toFixed(3));
      sfd.rename(st.id, 'Pop', '人口');
      if (!S.model.elements.some(function (e) { return e.id === 'Pop'; }) || !/Pop/.test(fl.eq)) throw new Error('rename did not propagate');
      deriveCld(); if (!cld.loops().length) throw new Error('derived CLD has no loop');
      loadModel(SDModels.blank()); setView('cld');
      cld.addNode('A', 300, 200); cld.addNode('B', 600, 200); cld.addEdge('A', 'B', 1); cld.addEdge('B', 'A', 1);
      if (cld.loops().length !== 1 || cld.loops()[0].sign !== 1) throw new Error('CLD R loop not found');
      cld.select({ type: 'edge', index: 1 }); cld.toggleSign(); if (cld.loops()[0].sign !== -1) throw new Error('toggle sign failed');
      cld.toggleDelay(); doPush(); for (i = 0; i < 100; i++) cld.tick(1 / 60);
      var back = JSON.parse(JSON.stringify(S.model)); loadModel(back);
      if (S.model.cld.edges.length !== 2) throw new Error('json roundtrip lost edges');
      if (mdTable().indexOf('| 从 | 到 |') < 0) throw new Error('md export missing CLD');
      S.exported = true;
      loadBuiltin('lec_pig'); applyPreset(4);
      var f1 = JSON.stringify(modelFile()), r1 = Array.prototype.slice.call(S.run.series.Pr), posOf = function () { return JSON.stringify(S.model.elements.map(function (e) { return [e.id, e.x, e.y]; }).concat(S.model.cld.nodes.map(function (n) { return [n.id, n.x, n.y]; }))); }, pos1 = posOf();
      loadModel(SDModels.blank()); if (!openText(f1)) throw new Error('reimport failed');
      var r2 = S.run.series.Pr;
      for (i = 0; i < r1.length; i++) if (r1[i] !== r2[i]) throw new Error('reimported model gives different numbers');
      if (pos1 !== posOf()) throw new Error('reimported model lost positions');
      log.push('json export/import reproduces ' + r1.length + ' points and all positions');
      boardDelete(S.model.boardId);
      if (!openText(JSON.stringify({ elements: [{ type: 'stock', id: 'X', init: '1' }, { type: 'flow', id: 'g', eq: '0.1 * X', to: 'X' }], cld: { nodes: ['a', 'b'], edges: [['a', 'b', 1], ['b', 'a', -1]] } }))) throw new Error('minimal json rejected');
      if (!S.run || S.model.cld.edges.length !== 2 || S.model.elements[0].x == null) throw new Error('minimal json not normalised');
      boardDelete(S.model.boardId);
      loadBuiltin('lec_bathtub'); var n0 = S.model.elements.length; sfd.addElement('aux', 500, 100); onModelEdited(true); histPush();
      if (S.model.elements.length !== n0 + 1) throw new Error('add failed'); histGo(-1);
      if (S.model.elements.length !== n0) throw new Error('undo failed'); histGo(1);
      if (S.model.elements.length !== n0 + 1) throw new Error('redo failed');
      boardDelete(S.model.boardId);
      log.push('undo/redo ok');
      loadBuiltin('lec_bass'); setPanel('sens');
      var sw = sensSweep('q', 0.2, 5, 'adopt'), mc = sensMC(0.2, 30, 'adopt');
      if (sw.length !== 5 || !mc || !(mc.p95[100] >= mc.p5[100])) throw new Error('sensitivity failed');
      S.sens.mode = 'mc'; S.mc = mc; renderPanel(); S.sens.mode = 'sweep';
      log.push('sensitivity ok');
      var th0 = Theme.get(); Theme.toggle(); if (Theme.get() === th0 || document.documentElement.getAttribute('data-theme') !== Theme.get()) throw new Error('theme toggle failed'); Theme.set(th0);
      log.push('theme ok');
      // 目录：每个案例都在、分类齐全、按页码也都能找到；我的画板；拖出元素；速度
      var nside = $$('#side-list .s-item[data-id]').length; if (nside !== SDModels.all.length) throw new Error('sidebar lists ' + nside + ' of ' + SDModels.all.length);
      SDModels.all.forEach(function (x) { if (!CAT[catOf(x)]) throw new Error('no category for ' + x.id); });
      setGroup('page'); var ids = {}; $$('#side-list .s-item[data-id]').forEach(function (el) { ids[el.dataset.id] = 1; }); setGroup('cat');
      if (Object.keys(ids).length !== SDModels.all.length) throw new Error('page grouping lists ' + Object.keys(ids).length);
      var nb0 = BOARDS.length, nbm = newBoard(); setView('sfd');
      if (BOARDS.length !== nb0 + 1 || !$('#side-list .s-item.on[data-board="' + nbm.boardId + '"]')) throw new Error('new board not listed / not marked');
      var cr = $('#stage-sfd').getBoundingClientRect(), d1 = dropCreate('stock', cr.left + cr.width * 0.4, cr.top + cr.height * 0.5), d2 = dropCreate('flow', cr.left + cr.width * 0.6, cr.top + cr.height * 0.5);
      if (!d1 || S.model.elements.length !== 2 || !d2) throw new Error('drag-create failed: ' + S.model.elements.length);
      clearTimeout(autosaveT); boardUpsert(S.model); if (boardGet(nbm.boardId).model.elements.length !== 2) throw new Error('board not saved');
      boardRename(nbm.boardId, '自检画板'); if (S.model.name !== '自检画板') throw new Error('board rename failed');
      loadBuiltin('lec_bathtub'); sfd.addElement('aux', 500, 100); onModelEdited(true);
      if (!S.model.boardId || BOARDS.length !== nb0 + 2) throw new Error('editing a built-in case did not fork a board');
      var fork = S.model.boardId; boardOpen(nbm.boardId); if (S.model.elements.length !== 2) throw new Error('board reopen failed');
      boardDelete(nbm.boardId); boardDelete(fork); if (BOARDS.length !== nb0 || S.model.boardId) throw new Error('board delete failed');
      $('#side-q').value = '师傅'; renderSide(); var nhit = $$('#side-list .s-item[data-id]').length; $('#side-q').value = ''; renderSide(); if (nhit < 1 || nhit > 6) throw new Error('sidebar search: ' + nhit);
      var sp = $('#speed'); sp.value = '0.25'; sp.dispatchEvent(new Event('input', { bubbles: true }));
      if (S.speed !== 0.25 || $('#tb-speed').value !== '0.25' || Math.abs(cld.speed - 0.125) > 1e-9) throw new Error('speed slider');
      setSpeed(1);
      ['big_master', 'big_grad'].forEach(function (id) { var bm = loadBuiltin(id); if (!S.run || bm.elements.length < 40 || !(bm.cld.notes || []).length) throw new Error('big case broken: ' + id); setView('cld'); if (cld.loops().length < 5) throw new Error('too few loops in ' + id); setView('sfd'); });
      log.push('sidebar ' + nside + ', page grouping, boards, drag-create, speed, big cases ok');
      // 导览：播放、暂停、调速、上一个 / 下一个、关掉自动下一个
      tourStart('arch');
      if (!TOUR.on || $('#tour-bar').hidden || TOUR.list.length < 8 || S.model.builtin !== TOUR.list[0]) throw new Error('tour did not start');
      tourPlay(false); var tPaused = TOUR.t; return wait(300).then(function () { return tPaused; });
    }).then(function (tPaused) {
      if (tPaused === 'MOD') return wait(120);
      if (TOUR.t !== tPaused) throw new Error('tour moves while paused');
      tourAdvance(STEP.push + 1); if (!TOUR.pushed) throw new Error('tour did not push');
      setSpeed(0.5); var before = TOUR.t; tourAdvance(1000); if (Math.abs(TOUR.t - before - 500) > 1e-6) throw new Error('tour ignores speed'); setSpeed(1);
      tourAdvance(STEP.cld - TOUR.t); if (TOUR.step !== 1 || S.view !== 'sfd') throw new Error('tour did not move to the curves');
      tourAdvance(STEP.sweep / 2); if (!(S.cursor > 0.3 && S.cursor < 0.7)) throw new Error('tour sweep ' + S.cursor);
      TOUR.auto = false; var idx0 = TOUR.idx; tourAdvance(STEP.sfd);
      if (TOUR.idx !== idx0 || !TOUR.done || TOUR.playing) throw new Error('auto-next off still advanced');
      TOUR.auto = true; tourNext(); if (TOUR.idx !== idx0 + 1 || !TOUR.playing) throw new Error('tour next');
      tourAdvance(STEP.cld + STEP.sfd + 10); if (TOUR.idx !== idx0 + 2) throw new Error('auto-next on did not advance');
      tourPrev(); if (TOUR.idx !== idx0 + 1) throw new Error('tour prev');
      $('#tb-list').value = 'easy'; $('#tb-list').dispatchEvent(new Event('change')); if (TOUR.key !== 'easy' || catOf(S.model) !== 'easy') throw new Error('tour list');
      openCase('big_grad'); if (!TOUR.on || S.model.builtin !== 'big_grad' || TOUR.key !== 'big') throw new Error('sidebar click during tour');
      tourStop(true); if (TOUR.on || !$('#tour-bar').hidden) throw new Error('tour stop');
      log.push('tour: pause, speed, prev/next, auto-next on/off, playlist ok');
      // 讲义
      openReader(0); var au = Reader.audit(), nfig = 0, nans = 0, nopen = 0;
      if (au.pages.length !== 28) throw new Error('reader pages: ' + au.pages.length);
      if (au.misses.length) throw new Error('reader: answers without a place: ' + au.misses.join('; '));
      au.pages.forEach(function (pg) {
        nfig += pg.svg; nans += pg.ans; nopen += pg.open.length;
        if (pg.emptySvg) throw new Error('reader: empty figure on page ' + pg.i);
        if (pg.emptyAns) throw new Error('reader: empty answer on page ' + pg.i);
        if (pg.i > 0 && pg.ans < pg.think + pg.tries) throw new Error('reader: unanswered question on page ' + pg.i);
        pg.open.forEach(function (id) { if (!SDModels.get(id)) throw new Error('reader: no such model ' + id); });
      });
      if (nfig < 24 || nans < 30) throw new Error('reader: figures ' + nfig + ', answers ' + nans);
      for (var ri = 0; ri < Reader.count(); ri++) Reader.show(ri);
      var rr = Reader.root(), slope = rr.querySelector('#tub-slope'); slope.value = '-0.2'; slope.dispatchEvent(new Event('input'));
      if (rr.querySelector('#tub-txt').textContent.indexOf('最高点') < 0) throw new Error('reader: bathtub simulator is not live');
      rr.querySelector('#mx button').click(); if (!rr.querySelector('#mx-txt').textContent) throw new Error('reader: matrix is not live');
      rr.querySelector('[data-open="lec_pig"]').click(); if (S.page !== 'studio' || S.model.builtin !== 'lec_pig') throw new Error('reader: open model failed');
      var pl = $('#panel-body .pg-link'); if (!pl) throw new Error('no handout link in the about panel'); pl.click(); if (S.page !== 'read' || Reader.page() !== 4) throw new Error('page link failed');
      log.push('reader 28 pages, ' + nfig + ' figures, ' + nans + ' answers, ' + nopen + ' model links');
      setPage('studio'); loadBuiltin('lv'); setPanel('phase');
      setPage('practice'); checkTasks(); if ($$('#v-practice .tasks li').length !== TASKS_M.length) throw new Error('practice page');
      log.push('tasks ' + Object.keys(S.tasks).length);
      setPage('studio'); setMax(true); setMax(false);
      return wait(120);
    }).then(function () {
      var errs = (window.__errors || []).slice(), ov = homeOverflow.concat(overflow());
      var out = { ok: !errs.length && !ov.length, errors: errs.concat(ov), log: log, tasks: Object.keys(S.tasks), size: [window.innerWidth, window.innerHeight], ms: Math.round(performance.now() - t0) };
      $('#selftest').textContent = JSON.stringify(out);
    }).catch(function (e) { $('#selftest').textContent = JSON.stringify({ ok: false, errors: [String(e && e.stack || e)].concat(window.__errors || []), log: log }); });
  }
})();
