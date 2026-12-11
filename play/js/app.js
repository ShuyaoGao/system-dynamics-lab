/* 页面逻辑：三个模式（观看 / 我来建 / 练习）、两个视图（回路图 / 存量流量图）、右栏（曲线、方程表、回路、相图）、
 * 参数滑块与对比运行、保存 / 载入 / 导出、练习任务、手机布局、帮助、退出、自检。 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var QS = new URLSearchParams(location.search), CR = window.CREDITS || {};
  var LS_CUR = 'sdl_current', LS_SAVED = 'sdl_saved', LS_HELP = 'sdl_help_seen', LS_TASKS = 'sdl_tasks', LS_BOARDS = 'sdl_boards', LS_SPEED = 'sdl_speed', LS_SIDE = 'sdl_side';
  var NOSAVE = QS.has('selftest') || QS.has('shot');      // 自检和截图时不动浏览器里存的画板

  var S = { mode: 'watch', view: 'cld', model: null, run: null, runB: null, runBLabel: '', cursor: 1, cursorIdx: 0, panel: 'eq', tasks: {}, ended: false,
            errors: {}, loopHi: null, watch: { playing: true, idx: 0, phase: 0, timer: null, speed: 1 }, anim: null, restored: false, pushes: 0, phasePair: null, derived: null, needFit: {}, speed: 1, sideOpen: { board: true, big: true, answer: true } };
  var TOUCH = { touch: false, touchp: false, touchl: false };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg, ms) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, ms || 1800); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function fmt(v) { return Charts.fmt(v); }
  function copyModel(m) { return JSON.parse(JSON.stringify(m)); }

  /* ------------------------------------------------------------------ 编辑器 */
  var cld = CLD.create($('#stage-cld'), { onChange: function () { onModelEdited(); renderLoops(); renderEditor(); }, onSelect: function () { renderEditor(); }, onPush: function () { S.pushes++; checkTasks(); } });
  var sfd = SFD.create($('#stage-sfd'), { onChange: function () { onModelEdited(true); }, onSelect: function () { renderEditor(); }, onEdit: function (id) { sfd.select(id); renderEditor(); },
                                        onFlowPick: function (stage) { hint(stage === 1 ? '加流量：先点来源存量（点空白处 = 云），再点目标存量' : stage === 2 ? '再点目标存量（点空白处 = 流到云里）' : ''); } });
  cld.gain = 1.2;

  function hint(text) { var h = $('#stage-hint'); h.textContent = text; h.hidden = !text; }

  /* ------------------------------------------------------------------ 模型 */
  function paramsOf(m) { var o = {}; (m.elements || []).forEach(function (e) { if (e.type === 'param') o[e.id] = +e.value; }); return o; }
  function loadModel(m, keepView, noHist) {
    S.model = m;
    if (!noHist) S.needFit = { cld: true, sfd: true };
    m.time = m.time || { start: 0, end: 50, dt: 0.25, method: 'euler' };
    m.cld = m.cld || { nodes: [], edges: [] }; m.plots = m.plots || {}; m.elements = m.elements || [];
    S.runB = null; S.runBLabel = ''; S.loopHi = null; S.phasePair = null; S.cursor = 1;
    cld.setModel(m.cld); cld.reset(); sfd.setModel(m); sfd.setHighlight([]);
    $('#model-name').textContent = m.name || '未命名模型';
    $('#model-src').textContent = m.source ? ('来源：' + (m.chapter ? '第 ' + m.chapter + ' 讲 · ' : '') + m.source) : '自建模型';
    if (!keepView) setView(m.cld.nodes.length ? S.view : 'sfd');
    renderOpts(); renderExplain(); runModel(); renderEditor();
    fitVisible();
    if (!noHist) histReset();
    sideMark();
    S.mc = null;
    scheduleAutosave();
  }
  function fitVisible() { if (S.needFit[S.view]) { (S.view === 'cld' ? cld : sfd).fit(); S.needFit[S.view] = false; } }
  function loadBuiltin(id) { var m = SDModels.get(id); if (m) loadModel(m); return m; }

  function setStatus(h) { var el = $('#run-status'); if (el) el.innerHTML = h; }   // the status line only exists when the options area is shown (not in watch mode)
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
        '<span class="ok">' + (res.method === 'rk4' ? 'RK4' : '欧拉') + '，' + res.n + ' 步，dt = ' + fmt(res.dt) + '</span>');
    }
    if (opts.sweep && S.run) sweepCursor(opts.sweepMs || (QS.has('selftest') ? 900 : 2000 / S.speed)); else setCursor(S.cursor);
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
    $('#cursor').value = Math.round(S.cursor * 1000);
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

  function onModelEdited(fromSfd) {
    if (S.model.builtin) {                                  // 改了内置案例：自动另存成「我的画板」里的一块，原案例不动
      S.model.builtin = null; S.model.name = S.model.name.replace(/（已修改）$/, '') + '（已修改）'; $('#model-name').textContent = S.model.name;
      if (!S.model.boardId) { S.model.boardId = uid(); boardUpsert(S.model); toast('已另存到左侧「我的画板」，原案例不受影响', 2400); }
    }
    if (fromSfd) { renderOpts(); runModel(); renderEditor(); } else renderLoops();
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
  function scheduleAutosave() { clearTimeout(autosaveT); autosaveT = setTimeout(function () { if (S.model.boardId) boardUpsert(S.model); lsSet(LS_CUR, JSON.stringify(S.model)); }, 400); }

  /* ------------------------------------------------------------------ 我的画板（存在这个浏览器里；左侧目录最上面一组） */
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
    boardsSave(); if (fresh || renamed) renderSide();
    return b;
  }
  function newBoard(model, name) {
    var m = model ? copyModel(model) : SDModels.blank(), n = BOARDS.length + 1;
    m.builtin = null; m.boardId = uid(); m.name = name || ('新画板 ' + n);
    if (!model) { m.source = '自建'; }
    boardUpsert(m); loadModel(m); if (S.mode !== 'build') setMode('build');
    return m;
  }
  function boardOpen(id) { var b = boardGet(id); if (!b) return null; var m = copyModel(b.model); m.boardId = b.id; m.builtin = null; if (S.mode !== 'build') setMode('build'); loadModel(m); return m; }
  function boardRename(id, name) {
    var b = boardGet(id); if (!b || !name) return false;
    b.name = name; b.model.name = name; if (S.model.boardId === id) { S.model.name = name; $('#model-name').textContent = name; renderExplain(); }
    boardsSave(); renderSide(); return true;
  }
  function boardDelete(id) {
    var n = BOARDS.length; BOARDS = BOARDS.filter(function (b) { return b.id !== id; });
    if (BOARDS.length === n) return false;
    boardsSave();
    if (S.model.boardId === id) { clearTimeout(autosaveT); loadBuiltin(SDModels.all[0].id); }
    renderSide(); return true;
  }

  /* ------------------------------------------------------------------ 左侧目录：我的画板 + 按用途分好类的全部案例 */
  var CATS = [
    { key: 'big', title: '扩展 · 大型综合案例', tip: '课外的大模型：变量多、回路多，适合当期末作业的样板' },
    { key: 'answer', title: '讲义思考题 · 参考答案', tip: '讲义里每道「想一想 / 课堂练习」各有一个模型当答案' },
    { key: 'arch', title: '知识点 · 八个系统基模', tip: '八个常见剧本，各一张回路图加一个能跑的模型' },
    { key: 'fig', title: '知识点 · 讲义图表与模拟器', tip: '讲义上的原图和带滑块的小模拟器' },
    { key: 'case', title: '课堂案例 · 讲义点到的例子', tip: '讲义里一句话带过的例子，这里展开成完整模型' },
    { key: 'easy', title: '入门 · 简单小模型', tip: '只有三五个元素，适合第一次上手' },
    { key: 'course', title: '课程 16 讲 · 经典模型', tip: 'SIR、Bass、啤酒游戏、世界模型……' }
  ];
  function catOf(m) {
    if (m.kind === 'big') return 'big';
    if (m.q || m.kind === 'answer') return 'answer';
    if (m.kind === 'arch' || m.kind === 'fig' || m.kind === 'case') return m.kind;
    return (m.elements || []).length <= 6 ? 'easy' : 'course';
  }
  function levelOf(m) { var n = (m.elements || []).length; return m.kind === 'big' || n > 22 ? '大型' : n > 9 ? '进阶' : '入门'; }
  function renderSide() {
    var box = $('#side-list'); if (!box) return;
    var q = ($('#side-q').value || '').trim().toLowerCase(), cur = S.model ? (S.model.boardId || S.model.builtin) : null;
    var hit = function (t) { return !q || String(t).toLowerCase().indexOf(q) >= 0; };
    var sec = function (key, title, tip, items, empty) {
      var open = q ? items.length > 0 : !!S.sideOpen[key];
      return '<details class="s-sec" data-key="' + key + '"' + (open ? ' open' : '') + '><summary' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '>' + esc(title) + '<span class="n">' + items.length + '</span></summary>' +
        (items.join('') || '<div class="s-empty">' + esc(empty || '没有匹配的') + '</div>') + '</details>';
    };
    var h = sec('board', '我的画板', '你新建的、改过的、导入的模型，自动存在这个浏览器里', BOARDS.filter(function (b) { return hit(b.name); }).map(function (b) {
      return '<div class="s-item k-board' + (cur === b.id ? ' on' : '') + '" data-board="' + esc(b.id) + '" role="button" tabindex="0"><span class="dot"></span><span class="nm">' + esc(b.name) + '</span>' +
        '<span class="act"><span data-do="rename" data-tip="改名">✎</span><span data-do="copy" data-tip="复制一份">⧉</span><span data-do="del" data-tip="删除">✕</span></span></div>';
    }), q ? '没有匹配的画板' : '还没有。点上面的「新建画板」，或者打开任何一个案例动手改，它会自动存到这里。');
    var by = {}; CATS.forEach(function (c) { by[c.key] = []; });
    SDModels.all.forEach(function (m) {
      if (!hit(m.name + ' ' + (m.about || '') + ' ' + (m.q || '') + ' ' + (m.source || ''))) return;
      var k = catOf(m);
      by[k].push('<div class="s-item k-' + (m.kind || 'course') + (cur === m.id ? ' on' : '') + '" data-id="' + esc(m.id) + '" role="button" tabindex="0" data-tip="' + esc((m.q && k === 'answer' ? m.q + '　' : '') + (m.source || '')) + '"><span class="dot"></span><span class="nm">' + esc(m.name) + '</span><span class="lv">' + levelOf(m) + '</span></div>');
    });
    CATS.forEach(function (c) { h += sec(c.key, c.title, c.tip, by[c.key]); });
    box.innerHTML = h;
  }
  function sideMark() {
    var cur = S.model ? (S.model.boardId || S.model.builtin) : null, found = null;
    $$('#side-list .s-item').forEach(function (el) { var on = !!cur && (el.dataset.board === cur || el.dataset.id === cur); el.classList.toggle('on', on); if (on) found = el; });
    if (found) { var d = found.closest('details'); if (d && !d.open) { d.open = true; S.sideOpen[d.dataset.key] = true; } if (found.scrollIntoView && !QS.has('selftest')) found.scrollIntoView({ block: 'nearest' }); }
  }
  (function () {
    var box = $('#side-list'); if (!box) return;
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
      if (id) boardOpen(id); else { if (S.mode !== 'build') setMode('build'); loadBuiltin(it.dataset.id); }
    };
    box.addEventListener('click', act);
    box.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.classList.contains('s-item')) act(ev); });
    $('#side-q').addEventListener('input', renderSide);
    $('#side-new').addEventListener('click', function () { newBoard(); setView('sfd'); toast('空白画板：把上面工具栏里的「存量」「流量」拖到画布上', 2600); });
    var setSide = function (on) { document.body.classList.toggle('side-off', !on); if (!NOSAVE) lsSet(LS_SIDE, on ? '1' : '0'); setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 30); };
    $('#btn-side').addEventListener('click', function () { setSide(document.body.classList.contains('side-off')); });
    var pref = NOSAVE ? null : lsGet(LS_SIDE);
    if (pref === '0' || (pref == null && window.innerWidth < 1180)) document.body.classList.add('side-off');
  })();

  /* ------------------------------------------------------------------ 动画速度（回路图转圈、曲线扫过、自动演示） */
  function setSpeed(v, keep) {
    S.speed = [0.5, 1, 2].indexOf(+v) >= 0 ? +v : 1;
    cld.speed = NOSAVE ? 1 : 0.5 * S.speed;                 // 「中」是旧版的一半
    $('#sel-speed').value = String(S.speed); if (keep && !NOSAVE) lsSet(LS_SPEED, String(S.speed));
  }
  $('#sel-speed').addEventListener('change', function () { setSpeed(this.value, true); });
  setSpeed(NOSAVE ? 1 : lsGet(LS_SPEED) || 1);

  /* ------------------------------------------------------------------ 视图 */
  function setView(v) {
    S.view = v;
    $$('.vtab').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('#stage-cld').style.display = v === 'cld' ? 'block' : 'none';
    $('#stage-sfd').style.display = v === 'sfd' ? 'block' : 'none';
    document.body.classList.toggle('v-cld', v === 'cld'); document.body.classList.toggle('v-sfd', v === 'sfd');
    hint('');
    renderTools(); renderEditor(); renderLoops();
    fitVisible();
    if (v === 'cld') cld.render(); else sfd.render();
  }
  /* 工具栏：每个工具一个小图标；带 create 的可以直接从工具栏拖到画布上 */
  var TOOLS = {
    cld: [['select', '选择', '选中、拖动；拖空白处平移，滚轮缩放'], ['node', '变量', '拖到画布上，或点一下再点画布：放一个变量', 1], ['link', '连线', '从一个变量拖到另一个变量；点连线切换 + / −'], ['delete', '删除', '点要删除的变量或连线']],
    sfd: [['select', '选择', '选中、拖动；拖空白处平移，滚轮缩放'], ['stock', '存量', '拖到画布上：一个会累积的量（水位、人数、存款）', 1], ['flow', '流量', '拖到画布上放一条流量；或点一下，再依次点来源存量和目标存量', 1],
          ['aux', '辅助变量', '拖到画布上：一个中间算式', 1], ['param', '参数', '拖到画布上：一个常数，自动变成右边的滑块', 1], ['lookup', '查表', '拖到画布上：一条手画的 x–y 曲线，方程里写 表名(x)', 1], ['delete', '删除', '点要删除的元素']]
  };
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
    derive: '<circle cx="4" cy="4" r="2"/><circle cx="12" cy="12" r="2"/><path d="M6 4h4a2 2 0 0 1 2 2v4"/>'
  };
  function ic(k) { return '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[k] || '') + '</svg>'; }
  function renderTools() {
    var box = $('#stage-tools'), ed = S.view === 'cld' ? cld : sfd;
    document.body.classList.remove('tool-create');
    if (S.mode === 'watch') { box.innerHTML = ''; return; }
    var cur = ed.tool();
    var act = function (a, label, tip, cls) { return '<button class="tool' + (cls || '') + '" data-act="' + a + '" data-tip="' + tip + '">' + ic(a) + '<span>' + label + '</span></button>'; };
    document.body.classList.toggle('tool-create', TOOLS[S.view].some(function (t) { return t[0] === cur && t[3]; }));
    box.innerHTML = TOOLS[S.view].map(function (t) { return '<button class="tool t-' + t[0] + (cur === t[0] ? ' on' : '') + '" data-tool="' + t[0] + '"' + (t[3] ? ' data-create="1"' : '') + ' data-tip="' + t[2] + '">' + ic(t[0]) + '<span>' + t[1] + '</span></button>'; }).join('') +
      '<span class="tsep"></span>' + act('undo', '撤销', '撤销（Ctrl+Z）') + act('redo', '重做', '重做（Ctrl+Y）') + act('fit', '适应', '把整张图缩放到正好放进画布') + act('max', document.body.classList.contains('cmax') ? '还原' : '放大画布', '把画布放大到占满右边（大型案例看得清）；再点一次还原') +
      '<span class="tsep"></span>' +
      (S.view === 'cld' ? act('circle', '圆形布局', '把变量排成一个圆') + act('push', '推一下', '给选中的变量一个扰动，看信号沿回路转圈（双击变量也行）', ' go') + act('stop', '复位', '停下动画，回到原位')
                        : act('derive', '生成回路图', '按方程自动推出因果回路图'));
  }
  /* 从工具栏把元素拖到画布上：松手的地方就是位置 */
  function dropCreate(type, x, y) {
    var el;
    if (S.view === 'cld') { el = cld.dropAt(x, y); cld.setTool('select'); if (el && el.id) cld.select({ type: 'node', id: el.id }); onModelEdited(); renderLoops(); }
    else { el = sfd.dropAt(type, x, y); sfd.setTool('select'); if (el && el.id) sfd.select(el.id); onModelEdited(true); }
    renderTools(); renderEditor(); hint(''); histPush();
    return el;
  }
  (function () {
    var dg = null, ghost = null;
    $('#stage-tools').addEventListener('pointerdown', function (ev) {
      var b = ev.target.closest('.tool[data-create]'); if (!b || ev.button || ev.pointerType === 'touch') return;
      dg = { type: b.dataset.tool, x: ev.clientX, y: ev.clientY, on: false, html: b.innerHTML };
    });
    window.addEventListener('pointermove', function (ev) {
      if (!dg) return;
      if (!dg.on && Math.abs(ev.clientX - dg.x) + Math.abs(ev.clientY - dg.y) > 8) {
        dg.on = true; ghost = document.createElement('div'); ghost.id = 'drag-ghost'; ghost.innerHTML = dg.html + '<span>　松手放下</span>'; document.body.appendChild(ghost);
      }
      if (dg.on) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; ev.preventDefault(); }
    });
    window.addEventListener('pointerup', function (ev) {
      if (!dg) return; var d = dg; dg = null; if (ghost) { ghost.remove(); ghost = null; }
      if (!d.on) return;
      var r = $(S.view === 'cld' ? '#stage-cld' : '#stage-sfd').getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) dropCreate(d.type, ev.clientX, ev.clientY);
    });
  })();
  $('#stage-tools').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var ed = S.view === 'cld' ? cld : sfd;
    if (b.dataset.tool) { ed.setTool(b.dataset.tool); renderTools(); hint(b.dataset.tool === 'stock' || b.dataset.tool === 'aux' || b.dataset.tool === 'param' ? '点画布空白处放下（也可以直接从工具栏拖过来）' : b.dataset.tool === 'link' ? '连线：从一个变量拖到另一个变量（或先点起点再点终点）；点连线切换 + / −' : b.dataset.tool === 'node' ? '点画布空白处放一个变量' : b.dataset.tool === 'delete' ? '点要删除的元素' : b.dataset.tool === 'lookup' ? '点空白处放一张查表：在下面填 [[x,y],...]，方程里写 表名(x)' : ''); return; }
    if (b.dataset.act === 'undo') histGo(-1);
    if (b.dataset.act === 'redo') histGo(1);
    if (b.dataset.act === 'fit') ed.fit();
    if (b.dataset.act === 'max') setMax(!document.body.classList.contains('cmax'));
    if (b.dataset.act === 'circle') { var c = SDModels.circleLayout({ nodes: S.model.cld.nodes.map(function (n) { return { id: n.id, name: n.name }; }), edges: S.model.cld.edges }); S.model.cld.nodes = c.nodes; cld.setModel(S.model.cld); cld.fit(); scheduleAutosave(); histSoon(); }
    if (b.dataset.act === 'push') doPush();
    if (b.dataset.act === 'stop') cld.reset();
    if (b.dataset.act === 'derive') deriveCld();
  });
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
    S.model.cld = c; cld.setModel(c); cld.fit(); setView('cld'); toast('已按方程生成回路图（符号按当前数值的偏导推出）'); scheduleAutosave(); histSoon(); checkTasks();
  }

  /* ------------------------------------------------------------------ 动画循环 */
  var rafId = 0, lastT = 0;
  function startAnim() { if (!rafId) { lastT = performance.now(); rafId = requestAnimationFrame(animLoop); } }
  function animLoop(now) {
    rafId = 0;
    if (S.ended) return;
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (cld.tick(dt)) rafId = requestAnimationFrame(animLoop);
  }

  /* ------------------------------------------------------------------ 选项区（模型库、预设、参数、时间、运行） */
  function renderOpts() {
    var m = S.model, box = $('#opts');
    if (S.mode === 'watch') { box.hidden = true; return; }
    box.hidden = false;
    var lib = SDModels.list(), chapters = {}, pages = {}, bigs = [];
    lib.forEach(function (x) { if (x.kind === 'big') bigs.push(x); else if (x.page) (pages[x.page] = pages[x.page] || []).push(x); else (chapters[x.chapter] = chapters[x.chapter] || []).push(x); });
    var optOf = function (x) { return '<option value="' + x.id + '"' + (m.builtin === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; };
    var html = '<div class="opt-row"><button class="btn small lib-btn" id="b-lib">📚 案例库</button><select id="model-select">' +
      '<option value="">— 选一个内置案例 —</option>' +
      (bigs.length ? '<optgroup label="扩展 · 大型综合案例">' + bigs.map(optOf).join('') + '</optgroup>' : '') +
      Object.keys(pages).sort(function (a, b) { return a - b; }).map(function (pg) {
        return '<optgroup label="讲义第 ' + pg + ' 页">' + pages[pg].map(optOf).join('') + '</optgroup>';
      }).join('') +
      Object.keys(chapters).sort(function (a, b) { return a - b; }).map(function (ch) {
        return '<optgroup label="课程第 ' + ch + ' 讲">' + chapters[ch].map(optOf).join('') + '</optgroup>';
      }).join('') +
      (BOARDS.length ? '<optgroup label="我的画板">' + BOARDS.map(function (b) { return '<option value="board:' + esc(b.id) + '"' + (m.boardId === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</optgroup>' : '') +
      '</select><button class="btn small" id="b-new">新建画板</button><button class="btn small" id="b-rename" title="改模型的名字和说明">改名 / 说明</button></div>';
    if (m.presets && m.presets.length) {
      html += '<div class="opt-row"><span class="lab">预设</span>' + m.presets.map(function (p, i) { return '<button class="preset" data-preset="' + i + '" title="' + esc(p.note || '') + '">' + esc(p.name) + '</button>'; }).join('') + '</div>';
    }
    var params = m.elements.filter(function (e) { return e.type === 'param' && !e.fixed; });
    html += '<div id="params">' + params.map(function (p) {
      var step = p.step || 0.01, min = p.min == null ? 0 : p.min, max = p.max == null ? (p.value || 1) * 2 : p.max;
      return '<div class="prow" data-id="' + esc(p.id) + '"><label class="plab" title="' + esc(p.id) + '">' + esc(p.name || p.id) + '</label>' +
        '<input type="range" class="pr" min="' + min + '" max="' + max + '" step="' + step + '" value="' + p.value + '">' +
        '<input type="number" class="pn" step="' + step + '" value="' + p.value + '"></div>';
    }).join('') + (params.length ? '' : '<div class="desc">这个模型没有可调参数（加一个「参数」元素，它会自动变成滑块）</div>') + '</div>';
    var t = m.time, lock = !!t.lock;
    html += '<div class="opt-row time-row"><span class="lab">时间</span>' +
      '<span class="tf">起 <input type="number" id="t-start" value="' + t.start + '" step="any"></span>' +
      '<span class="tf">止 <input type="number" id="t-end" value="' + t.end + '" step="any"></span>' +
      '<span class="tf">dt <input type="number" id="t-dt" value="' + t.dt + '" step="any" min="0"' + (lock ? ' disabled' : '') + '></span>' +
      '<select id="t-method"' + (lock ? ' disabled' : '') + '><option value="euler"' + (t.method !== 'rk4' ? ' selected' : '') + '>欧拉</option><option value="rk4"' + (t.method === 'rk4' ? ' selected' : '') + '>RK4</option></select>' +
      (lock ? '<span class="desc">（这个模型按讲义是按步离散记账的，步长和方法固定）</span>' : '') + '</div>';
    html += '<div class="opt-row" id="run-row"><button class="btn go" id="b-run">运行</button>' +
      '<button class="btn" id="b-saveB" title="把当前这条曲线留作对比（虚线），再改参数看差别">存为对比 B</button>' +
      (S.runB ? '<button class="btn" id="b-clearB">清除 B</button>' : '') +
      '<span class="status" id="run-status"></span></div>';
    html += '<div class="opt-row" id="cld-row"><span class="lab">回路强度</span><input type="range" id="gain" min="0.3" max="2" step="0.05" value="' + cld.gain + '"><span class="ms" id="gain-v">' + cld.gain.toFixed(2) + '</span>' +
      '<span class="desc">推一下后：增强回路越转越大、调节回路回到原位、带延迟的调节回路振荡（双击变量也能推）</span></div>';
    html += '<div class="opt-row" id="file-row"><button class="btn small" id="b-download">下载 .json</button><button class="btn small" id="b-open">打开 .json</button>' +
      '<button class="btn small" id="b-save" title="把现在这个模型另存成左侧「我的画板」里新的一块">另存为新画板</button><button class="btn small" id="b-png">导出 PNG</button><button class="btn small" id="b-md">导出方程表 .md</button><button class="btn small" id="b-csv" title="所有变量每一步的数值，可用 Excel 打开">导出数据 .csv</button>' +
      '<span class="desc">.json 存下整个模型（两张图的位置、方程、参数、预设）；在别的电脑上「打开 .json」或把文件拖进窗口就能完整复现。</span></div>';
    box.innerHTML = html;
    $('#model-select').addEventListener('change', function () {
      var v = this.value; if (!v) return;
      if (v.indexOf('board:') === 0) boardOpen(v.slice(6));
      else loadBuiltin(v);
    });
    $('#b-lib').addEventListener('click', function () { openLib(); });
    $('#b-rename').addEventListener('click', renameModel);
    $('#b-csv').addEventListener('click', exportCsv);
    $('#b-new').addEventListener('click', function () { newBoard(); setView('sfd'); toast('空白画板：把上面工具栏里的「存量」「流量」拖到画布上', 2600); });
    $$('#opts .preset').forEach(function (b) { b.addEventListener('click', function () { applyPreset(+b.dataset.preset); }); });
    $$('#params .prow').forEach(function (row) {
      var id = row.dataset.id, r = row.querySelector('.pr'), n = row.querySelector('.pn');
      var set = function (v) { var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; if (!e) return; e.value = +v; r.value = v; n.value = v; sfd.render(); runModel(); scheduleAutosave(); histSoon(); };
      r.addEventListener('input', function () { set(r.value); });
      n.addEventListener('change', function () { set(n.value); });
    });
    ['t-start', 't-end', 't-dt'].forEach(function (id) {
      $('#' + id).addEventListener('change', function () {
        var v = +this.value; if (!isFinite(v)) return;
        if (id === 't-start') S.model.time.start = v; else if (id === 't-end') S.model.time.end = v; else S.model.time.dt = v;
        runModel({ sweep: true }); scheduleAutosave(); histSoon();
      });
    });
    $('#t-method').addEventListener('change', function () { S.model.time.method = this.value; runModel({ sweep: true }); scheduleAutosave(); histSoon(); });
    $('#b-run').addEventListener('click', function () { runModel({ sweep: true }); });
    $('#b-saveB').addEventListener('click', saveB);
    if ($('#b-clearB')) $('#b-clearB').addEventListener('click', function () { S.runB = null; S.runBLabel = ''; renderOpts(); renderChart(); renderPanel(); });
    $('#gain').addEventListener('input', function () { cld.gain = +this.value; $('#gain-v').textContent = cld.gain.toFixed(2); });
    $('#b-download').addEventListener('click', downloadJson);
    $('#b-open').addEventListener('click', function () { $('#file-open').click(); });
    $('#b-save').addEventListener('click', saveToBrowser);
    $('#b-png').addEventListener('click', exportPng);
    $('#b-md').addEventListener('click', exportMd);
    $$('#params .pn').forEach(function (n) { n.title = '直接输入数值（可以超出滑块范围）'; });
  }
  function applyPreset(i) {
    var p = S.model.presets[i]; if (!p) return;
    Object.keys(p.params || {}).forEach(function (k) { S.model.elements.forEach(function (e) { if (e.type === 'param' && e.id === k) e.value = p.params[k]; }); });
    if (p.time) Object.assign(S.model.time, p.time);
    $$('#opts .preset').forEach(function (b, j) { b.classList.toggle('on', j === i); });
    renderOpts(); $$('#opts .preset')[i].classList.add('on'); sfd.render(); runModel({ sweep: true });
    if (p.note) toast(p.name + (p.note ? '：' + p.note : ''), 3200);
    scheduleAutosave(); histSoon();
  }
  function saveB() {
    if (!S.run) { toast('先跑出一条曲线'); return; }
    S.runB = S.run;
    var ps = S.model.elements.filter(function (e) { return e.type === 'param' && !e.fixed; }).slice(0, 4).map(function (e) { return e.id + '=' + fmt(+e.value); });
    S.runBLabel = 'B：' + ps.join(' ');
    renderOpts(); renderChart(); renderPanel(); toast('已存为对比 B（虚线）：现在改参数，看 A 和 B 的差别'); checkTasks();
  }

  /* ------------------------------------------------------------------ 元素编辑器 */
  function renderEditor() {
    var box = $('#editor');
    if (S.mode === 'watch') { box.hidden = true; return; }
    if (S.view === 'cld') {
      var sel = cld.selected();
      if (!sel) { box.hidden = true; return; }
      box.hidden = false;
      if (sel.type === 'node') {
        var nd = cld.nodeById(sel.id); if (!nd) { box.hidden = true; return; }
        box.innerHTML = '<h3>变量</h3><div class="opt-row"><span class="lab">名字</span><input type="text" id="e-name" value="' + esc(nd.name) + '"><button class="btn small" id="e-apply">改名</button>' +
          '<button class="btn small go" id="e-push">推一下 +</button><button class="btn small" id="e-pushn">推一下 −</button><button class="btn small danger" id="e-del">删除</button></div>' +
          '<div class="desc">连线工具：从这个变量拖到另一个变量。双击变量 = 推一下；双击连线 = 切换 + / −。</div>';
        $('#e-apply').addEventListener('click', function () { cld.rename($('#e-name').value.trim()); });
        $('#e-name').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') cld.rename($('#e-name').value.trim()); });
        $('#e-push').addEventListener('click', function () { cld.push(nd.id, 1); startAnim(); });
        $('#e-pushn').addEventListener('click', function () { cld.push(nd.id, -1); startAnim(); });
        $('#e-del').addEventListener('click', function () { cld.removeSelected(); });
      } else {
        var e = S.model.cld.edges[sel.index]; if (!e) { box.hidden = true; return; }
        box.innerHTML = '<h3>连线 ' + esc(e.from) + ' → ' + esc(e.to) + '</h3><div class="opt-row">' +
          '<button class="btn small" id="e-sign">' + (e.sign > 0 ? '现在是 +（同向）：改成 −' : '现在是 −（反向）：改成 +') + '</button>' +
          '<button class="btn small' + (e.delay ? ' on' : '') + '" id="e-delay">' + (e.delay ? '有延迟 ‖（去掉）' : '加延迟 ‖') + '</button>' +
          '<button class="btn small danger" id="e-del">删除连线</button></div>' +
          '<div class="desc">+：原因增加，结果也增加；−：原因增加，结果减少。回路里负号个数为偶数 → 增强回路 R，奇数 → 调节回路 B。</div>';
        $('#e-sign').addEventListener('click', function () { cld.toggleSign(); renderEditor(); });
        $('#e-delay').addEventListener('click', function () { cld.toggleDelay(); renderEditor(); });
        $('#e-del').addEventListener('click', function () { cld.removeSelected(); });
      }
      return;
    }
    var id = sfd.selected(), el = id && sfd.byId(id);
    if (!el) { box.hidden = true; return; }
    box.hidden = false;
    var TN = { stock: '存量', flow: '流量', aux: '辅助变量', param: '参数', lookup: '查表' };
    var stocks = S.model.elements.filter(function (x) { return x.type === 'stock'; });
    var h = '<h3>' + TN[el.type] + '　<span class="src">' + esc(S.errors[el.id] || '') + '</span></h3>';
    h += '<div class="opt-row"><span class="lab">显示名</span><input type="text" id="f-name" value="' + esc(el.name || '') + '"><span class="lab">变量名</span><input type="text" id="f-id" value="' + esc(el.id) + '" class="mono"><span class="desc">（方程里用变量名）</span></div>';
    if (el.type === 'stock') h += '<div class="opt-row"><span class="lab">初值</span><input type="text" id="f-init" class="mono wide" value="' + esc(el.init == null ? '' : el.init) + '"><span class="lab">下限</span><input type="number" id="f-min" step="any" value="' + (el.min == null ? '' : el.min) + '"><span class="lab">上限</span><input type="number" id="f-max" step="any" value="' + (el.max == null ? '' : el.max) + '"></div>' +
      '<div class="desc">存量 = 流入 − 流出 的积分；下限 / 上限留空表示不限制（讲义里的 max(0, ·) 就是下限 0）。</div>';
    if (el.type === 'flow' || el.type === 'aux') h += '<div class="opt-row"><span class="lab">方程</span><input type="text" id="f-eq" class="mono wide" value="' + esc(el.eq || '') + '"></div>';
    if (el.type === 'flow') {
      var opt = function (cur) { return '<option value=""' + (!cur ? ' selected' : '') + '>（云）</option>' + stocks.map(function (s) { return '<option value="' + esc(s.id) + '"' + (cur === s.id ? ' selected' : '') + '>' + esc(s.name || s.id) + '</option>'; }).join(''); };
      h += '<div class="opt-row"><span class="lab">从</span><select id="f-from">' + opt(el.from) + '</select><span class="lab">到</span><select id="f-to">' + opt(el.to) + '</select></div>';
    }
    if (el.type === 'param') h += '<div class="opt-row"><span class="lab">值</span><input type="number" id="f-value" step="any" value="' + el.value + '"><span class="lab">滑块范围</span><input type="number" id="f-min" step="any" value="' + (el.min == null ? '' : el.min) + '"> ～ <input type="number" id="f-max" step="any" value="' + (el.max == null ? '' : el.max) + '"><span class="lab">步进</span><input type="number" id="f-step" step="any" value="' + (el.step == null ? '' : el.step) + '">' +
      '<label class="switch"><input type="checkbox" id="f-fixed"' + (el.fixed ? ' checked' : '') + '> 固定常数（不显示滑块）</label></div>';
    if (el.type === 'lookup') h += '<div class="opt-row"><span class="lab">点 (x,y)</span><input type="text" id="f-points" class="mono wide" value="' + esc(JSON.stringify(el.points || [])) + '"></div><div class="desc">在方程里写 ' + esc(el.id) + '(x) 或 lookup(' + esc(el.id) + ', x)，线性插值、两端截断。</div>';
    h += '<div class="opt-row"><button class="btn go small" id="f-apply">应用</button><button class="btn small danger" id="f-del">删除</button><button class="btn small" id="f-fn">函数清单</button><span class="desc" id="f-msg"></span></div>';
    h += '<div id="fn-list" class="desc" hidden>' + Expr.FUNCTION_LIST.map(esc).join('　·　') + '</div>';
    box.innerHTML = h;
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
      $('#f-msg').textContent = S.errors[el.id] ? '' : '已应用';
    };
    $('#f-apply').addEventListener('click', apply);
    $$('#editor input[type=text]').forEach(function (i) { i.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') apply(); }); });
    $('#f-del').addEventListener('click', function () { sfd.remove(el.id); });
    $('#f-fn').addEventListener('click', function () { $('#fn-list').hidden = !$('#fn-list').hidden; });
  }

  /* ------------------------------------------------------------------ 右栏 */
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
    var c = $('#chart');
    if (!S.run) { chartLayout = Charts.timeSeries(c, { t: [], series: [], empty: '方程有问题，改好后再运行' }); return; }
    chartLayout = Charts.timeSeries(c, { t: S.run.t, series: chartSeries(), cursorT: S.run.t[S.cursorIdx], cursorIdx: S.cursorIdx, xlabel: (S.model.plots && S.model.plots.xlabel) || '时间', compact: TOUCH.touchp, legendB: S.runB ? S.runBLabel + '（虚线）' : '' });
  }
  function setPanel(p) { S.panel = p; $$('.ptab').forEach(function (b) { b.classList.toggle('on', b.dataset.panel === p); }); renderPanel(); }
  function renderPanel() {
    var body = $('#panel-body');
    if (S.panel === 'eq') {
      var v = S.run ? valuesAt(S.cursorIdx) : {}, tN = { stock: '存量', flow: '流量', aux: '辅助', param: '参数', lookup: '查表' };
      var rows = S.model.elements.map(function (e) {
        var eq = e.type === 'stock' ? ('初值 ' + (e.init == null ? '' : e.init) + flowsText(e)) : e.type === 'param' ? fmt(+e.value) : e.type === 'lookup' ? JSON.stringify(e.points) : (e.eq || '');
        var val = e.type === 'param' ? '' : (v[e.id] == null ? '' : fmt(v[e.id]));
        return '<tr class="click' + (S.errors[e.id] ? ' err' : '') + '" data-id="' + esc(e.id) + '"><td>' + tN[e.type] + '</td><td>' + esc(e.name || e.id) + '<div class="src">' + esc(e.id) + '</div></td><td class="mono eqc">' + esc(eq) + (S.errors[e.id] ? '<div class="bad">' + esc(S.errors[e.id]) + '</div>' : '') + '</td><td class="num">' + val + '</td></tr>';
      }).join('');
      body.innerHTML = '<div class="desc">t = <b>' + (S.run ? fmt(S.run.t[S.cursorIdx]) : '—') + '</b>（拖曲线下的时间轴看任意时刻）· 点一行在图里定位</div><div class="tblwrap"><table class="tbl"><tr><th>类型</th><th>名称</th><th>方程</th><th>当前值</th></tr>' + rows + '</table></div>';
      $$('#panel-body tr.click').forEach(function (tr) { tr.addEventListener('click', function () { if (S.view !== 'sfd') setView('sfd'); sfd.select(tr.dataset.id); renderEditor(); }); });
    } else if (S.panel === 'loops') renderLoops();
    else if (S.panel === 'sens') renderSens();
    else renderPhase();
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
    var nameOf = function (id) { if (cur.kind === 'cld') { var n = cld.nodeById(id); return n ? n.name : id; } var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; return e ? (e.name || id) : id; };
    var h = '<div class="desc">' + (cur.kind === 'cld' ? '手画回路图里的闭合回路' : '由方程自动推出的闭合回路（边的符号按当前时刻数值的偏导判断）') + '：共 ' + loops.length + ' 条。点一条高亮。</div>';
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
  function renderPhase() {
    var body = $('#panel-body'), stocks = S.model.elements.filter(function (e) { return e.type === 'stock'; });
    var cands = S.model.elements.filter(function (e) { return (e.type === 'stock' || e.type === 'aux' || e.type === 'flow') && S.run && S.run.series[e.id]; });
    var pair = S.phasePair || (S.model.plots && S.model.plots.phase) || (stocks.length >= 2 ? [stocks[0].id, stocks[1].id] : null);
    var opt = function (cur) { return cands.map(function (e) { return '<option value="' + esc(e.id) + '"' + (cur === e.id ? ' selected' : '') + '>' + esc(e.name || e.id) + '</option>'; }).join(''); };
    body.innerHTML = '<div class="opt-row"><span class="lab">横轴</span><select id="ph-x">' + opt(pair && pair[0]) + '</select><span class="lab">纵轴</span><select id="ph-y">' + opt(pair && pair[1]) + '</select></div>' +
      '<canvas id="phase" class="mini"></canvas><div class="desc">相图把时间藏进曲线走向：绿点是起点，白点是当前时刻，箭头是方向；闭合的圈 = 周期；缩成一点 = 稳定平衡；虚线是对比运行 B。</div>';
    var draw = function () {
      var x = $('#ph-x').value, y = $('#ph-y').value; S.phasePair = [x, y];
      if (!S.run || !S.run.series[x] || !S.run.series[y]) { Charts.phase($('#phase'), {}); return; }
      Charts.phase($('#phase'), { x: S.run.series[x], y: S.run.series[y], names: [nameOfEl(x), nameOfEl(y)], cursorIdx: S.cursorIdx,
                                  xb: S.runB && S.runB.series[x], yb: S.runB && S.runB.series[y] });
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
    body.innerHTML = '<div class="opt-row"><span class="lab">方式</span>' + sel('sn-mode', [['sweep', '单参数扫描'], ['mc', '蒙特卡洛（全部参数一起抖）']], st.mode) +
      '<span class="lab">看哪个变量</span>' + sel('sn-v', cands.map(function (e) { return [e.id, e.name || e.id]; }), st.v) + '</div>' +
      '<div class="opt-row">' + (st.mode === 'sweep' ? '<span class="lab">参数</span>' + sel('sn-p', ps.map(function (e) { return [e.id, e.name || e.id]; }), st.p) : '') +
      '<span class="lab">幅度</span>' + sel('sn-r', [[0.1, '±10%'], [0.2, '±20%'], [0.3, '±30%'], [0.5, '±50%']], st.r) +
      (st.mode === 'sweep' ? '<span class="lab">条数</span>' + sel('sn-n', [[5, '5'], [7, '7'], [11, '11']], st.n) : '<button class="btn small go" id="sn-go">抽样 200 次</button>') + '</div>' +
      '<canvas id="sens" class="mini"></canvas><div class="desc" id="sn-text"></div>';
    var bind = function (id, key, num) { var el = $('#' + id); if (el) el.addEventListener('change', function () { st[key] = num ? +this.value : this.value; S.mc = null; renderSens(); }); };
    bind('sn-mode', 'mode'); bind('sn-v', 'v'); bind('sn-p', 'p'); bind('sn-r', 'r', true); bind('sn-n', 'n', true);
    var t = S.run.t, base = S.run.series[st.v], last = base.length - 1, vname = nameOfEl(st.v);
    if (st.mode === 'sweep') {
      var runs = sensSweep(st.p, st.r, st.n, st.v), cols = ['#4fc3f7', '#81c784', '#dce775', '#ffd54f', '#ff8a65', '#f06292', '#ba68c8'];
      var series = runs.map(function (r, i) { return { id: 'r' + i, name: fmt(r.value), values: r.values, color: cols[Math.round(i * (cols.length - 1) / Math.max(1, runs.length - 1))], width: 1.4 }; });
      series.push({ id: 'base', name: '当前', values: base, color: '#ffffff', width: 2.4 });
      Charts.timeSeries($('#sens'), { t: t, series: series, xlabel: (m.plots && m.plots.xlabel) || '时间' });
      var ends = runs.map(function (r) { return r.values[last]; }), lo = Math.min.apply(null, ends), hi = Math.max.apply(null, ends);
      var rel = Math.abs(base[last]) > 1e-12 ? (hi - lo) / Math.abs(base[last]) / (2 * st.r) : NaN;
      $('#sn-text').innerHTML = '「' + esc(nameOfEl(st.p)) + '」从 ' + fmt(runs[0].value) + ' 到 ' + fmt(runs[runs.length - 1].value) + '（蓝 → 紫，粗线是当前值）：末时刻的「' + esc(vname) + '」在 <b>' + fmt(lo) + ' ～ ' + fmt(hi) + '</b> 之间（当前 ' + fmt(base[last]) + '）。' +
        (isFinite(rel) ? '参数变 1%，结果大约变 <b>' + rel.toFixed(2) + '%</b>' + (rel > 1.5 ? '：很敏感，这个参数值得花力气估准。' : rel < 0.3 ? '：不敏感，粗估就够。' : '。') : '') + ' 曲线的形状变了没有，比数值变了多少更重要。';
    } else {
      var draw = function () {
        var q = S.mc;
        if (!q) { Charts.timeSeries($('#sens'), { t: t, series: [{ id: 'base', name: '当前', values: base, color: '#ffffff' }] }); $('#sn-text').textContent = '点「抽样 200 次」：所有可调参数同时在 ' + '±' + Math.round(st.r * 100) + '% 内随机取值，各跑一遍，看结果的区间有多宽。'; return; }
        Charts.timeSeries($('#sens'), { t: t, bands: [{ lo: q.p5, hi: q.p95, color: '#4fc3f7', alpha: 0.18 }, { lo: q.p25, hi: q.p75, color: '#4fc3f7', alpha: 0.3 }],
          series: [{ id: 'med', name: '中位数', values: q.p50, color: '#4fc3f7', width: 1.6 }, { id: 'base', name: '当前', values: base, color: '#ffffff', width: 2.2 }], xlabel: (m.plots && m.plots.xlabel) || '时间', legendB: '浅带 5%–95%，深带 25%–75%' });
        $('#sn-text').innerHTML = q.count + ' 次抽样（随机种子固定，结果可复现）：末时刻的「' + esc(vname) + '」中位数 <b>' + fmt(q.p50[last]) + '</b>，90% 的结果落在 <b>' + fmt(q.p5[last]) + ' ～ ' + fmt(q.p95[last]) + '</b>。给结论时报这个区间，而不是一个点。';
      };
      $('#sn-go').addEventListener('click', function () { S.mc = sensMC(st.r, 200, st.v); draw(); });
      draw();
    }
  }
  function nameOfEl(id) { var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; return e ? (e.name || id) : id; }
  $('#cursor').addEventListener('input', function () { if (S.anim) { cancelAnimationFrame(S.anim); S.anim = null; } setCursor(this.value / 1000); });
  $$('.ptab').forEach(function (b) { b.addEventListener('click', function () { setPanel(b.dataset.panel); }); });
  $('#chart').addEventListener('pointerdown', function (ev) {
    if (!S.run || !chartLayout) return;
    var move = function (e) { var r = $('#chart').getBoundingClientRect(); var t = Charts.hitX(chartLayout, e.clientX - r.left); setCursor((t - S.run.start) / (S.run.end - S.run.start)); };
    move(ev); $('#chart').setPointerCapture(ev.pointerId);
    var up = function () { $('#chart').removeEventListener('pointermove', move); $('#chart').removeEventListener('pointerup', up); };
    $('#chart').addEventListener('pointermove', move); $('#chart').addEventListener('pointerup', up);
  });

  /* ------------------------------------------------------------------ 说明区 / 观看 / 练习 */
  var KIND = { fig: '讲义图表', 'case': '讲义案例', arch: '系统基模', answer: '想一想 · 参考答案', big: '扩展 · 大型综合案例' };
  function qaHtml(m) {
    var h = '';
    if (m.tips && m.tips.length) h += '<ul class="tips">' + m.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    var qa = [];
    if (m.q) qa.push({ q: m.q, a: m.a || [] });
    (SDModels.notes || []).forEach(function (n) { if (m.kind === 'arch' && n.page === m.page) qa.push({ q: n.q, a: [].concat(n.a || []) }); });
    qa.forEach(function (x) { h += '<details class="qa"><summary>' + esc(x.q) + '<span class="src">　点开看参考答案</span></summary>' + x.a.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</details>'; });
    return h;
  }
  function renderExplain() {
    var box = $('#explain'), m = S.model;
    if (S.mode === 'watch') {
      box.innerHTML = '<div class="opt-row"><button class="btn go" id="w-play">' + (S.watch.playing ? '暂停' : '播放') + '</button><button class="btn" id="w-prev">上一个</button><button class="btn" id="w-next">下一个</button>' +
        '<span class="lab">速度</span><select id="w-speed"><option value="1"' + (S.watch.speed === 1 ? ' selected' : '') + '>1×</option><option value="2"' + (S.watch.speed === 2 ? ' selected' : '') + '>2×</option><option value="0.5"' + (S.watch.speed === 0.5 ? ' selected' : '') + '>慢</option></select>' +
        '<span class="status">' + (S.watch.idx + 1) + ' / ' + SDModels.all.length + '</span></div>' +
        '<p><b>' + esc(m.name) + '</b>　<span class="src">' + esc(m.chapter ? '第 ' + m.chapter + ' 讲 · ' + m.source : (m.kind ? m.source + ' · ' + (KIND[m.kind] || '') : '')) + '</span></p><p>' + esc(m.about || '') + '</p>' +
        (m.exercise ? '<p class="desc">推荐练习：' + esc(m.exercise) + '（切到「我来建」就能动手）</p>' : '');
      $('#w-play').addEventListener('click', function () { S.watch.playing = !S.watch.playing; if (S.watch.playing) watchStep(); else clearTimeout(S.watch.timer); renderExplain(); });
      $('#w-prev').addEventListener('click', function () { watchGo(S.watch.idx - 1); });
      $('#w-next').addEventListener('click', function () { watchGo(S.watch.idx + 1); });
      $('#w-speed').addEventListener('change', function () { S.watch.speed = +this.value; });
      return;
    }
    if (S.mode === 'practice') { renderTasks(); return; }
    box.innerHTML = '<p><b>' + esc(m.name) + '</b>' + (m.chapter ? '　<span class="src">第 ' + m.chapter + ' 讲 · ' + esc(m.source) + '</span>' : m.kind ? '　<span class="src">' + esc(m.source) + ' · ' + (KIND[m.kind] || '') + '</span>' : '') + pageLink(m) + '</p>' +
      (m.about ? '<p>' + esc(m.about) + '</p>' : '<p class="desc">自建模型：存量流量图里每个元素一个方程，参数自动变成滑块；回路图里画圈、推一下看它怎么转。</p>') +
      (m.exercise ? '<p class="desc"><b>推荐练习：</b>' + esc(m.exercise) + '</p>' : '') + qaHtml(m);
  }

  /* ------------------------------------------------------------------ 案例库 */
  function libCard(x) {
    var badge = x.kind ? (KIND[x.kind] || '讲义') : '课程模型';
    return '<button class="lib-item k-' + (x.kind || 'course') + '" data-id="' + esc(x.id) + '"><b>' + esc(x.name) + '</b><span class="badge">' + badge + '</span>' +
      '<span class="lib-about">' + esc(x.q && x.kind === 'answer' ? x.q : (x.about || '')) + '</span></button>';
  }
  function renderLib() {
    var q = ($('#lib-q').value || '').trim().toLowerCase(), by = {};
    SDModels.list().forEach(function (x) { by[x.id] = x; });
    var hit = function (x) { return !q || (x.name + ' ' + (x.about || '') + ' ' + (x.q || '') + ' ' + (x.source || '') + ' ' + (KIND[x.kind] || '')).toLowerCase().indexOf(q) >= 0; };
    var h = '', total = 0;
    (SDModels.catalog || []).forEach(function (part) {
      var ph = '';
      part.groups.forEach(function (g) {
        var items = g.items.map(function (id) { return by[id]; }).filter(function (x) { return x && (hit(x) || (q && (g.title + g.note).toLowerCase().indexOf(q) >= 0)); });
        if (!items.length) return; total += items.length;
        ph += '<div class="lib-group"><h4>' + esc(g.title) + (g.note ? '<span class="src">　' + esc(g.note) + '</span>' : '') + '</h4><div class="lib-grid">' + items.map(libCard).join('') + '</div></div>';
      });
      if (ph) h += '<h3 class="lib-part">' + esc(part.part) + '</h3>' + ph;
    });
    $('#lib-body').innerHTML = h || '<div class="desc">没有找到。换个词试试：延迟、基模、库存、想一想……</div>';
    $$('#lib-body .lib-item').forEach(function (b) { b.addEventListener('click', function () { openLib(false); if (S.mode !== 'build') setMode('build'); loadBuiltin(b.dataset.id); }); });
  }
  function openLib(show) {
    var box = $('#lib'); show = show == null ? true : show; box.hidden = !show;
    if (show) { renderLib(); if (!TOUCH.touch) $('#lib-q').focus(); }
  }
  $('#lib-q').addEventListener('input', renderLib);
  $('#lib-close').addEventListener('click', function () { openLib(false); });
  $('#lib').addEventListener('click', function (ev) { if (ev.target === $('#lib')) openLib(false); });
  $('#btn-lib').addEventListener('click', function () { openLib(); });
  $('#menu-lib').addEventListener('click', function () { openLib(); });
  function renameModel() {
    var name = window.prompt('模型的名字：', S.model.name || ''); if (name == null) return;
    var about = window.prompt('一两句话的说明（可留空）：', S.model.about || ''); if (about == null) about = S.model.about || '';
    S.model.name = name.trim() || '未命名模型'; S.model.about = about; S.model.builtin = null;
    if (!S.model.boardId) S.model.boardId = uid();
    $('#model-name').textContent = S.model.name; boardUpsert(S.model); renderSide(); renderExplain(); renderOpts(); scheduleAutosave(); histSoon();
  }
  function watchGo(i) {
    clearTimeout(S.watch.timer);
    S.watch.idx = (i + SDModels.all.length) % SDModels.all.length; S.watch.phase = 0;
    watchStep();
  }
  function dur(ms) { return QS.has('selftest') ? Math.min(ms, 150) : ms / (S.watch.speed * S.speed); }
  function watchStep() {
    if (S.mode !== 'watch' || S.ended) return;
    clearTimeout(S.watch.timer);
    var w = S.watch, m;
    if (w.phase === 0) {
      m = SDModels.get(SDModels.all[w.idx].id);
      loadModel(m, true); setView('cld'); cld.reset(); cld.fit();
      caption('① 回路图：' + m.name + '。' + (m.about || ''));
      var pushId = m.watch && m.watch.push;
      w.timer = setTimeout(function () { if (pushId && cld.nodeById(pushId)) { cld.select({ type: 'node', id: pushId }); cld.push(pushId, 1); startAnim(); caption('① 推一下「' + pushId + '」，看信号沿回路转圈：' + (m.watch.caption || '')); } }, dur(1600));
      w.phase = 1;
      w.timer2 = setTimeout(watchStep, dur(13000));
    } else if (w.phase === 1) {
      setView('sfd'); sfd.fit(); cld.reset();
      m = S.model;
      caption('② 存量流量图：同一个模型的方程，跑出曲线（右边）。' + (m.exercise ? '试试：' + m.exercise : ''));
      runModel({ sweep: true, sweepMs: dur(7000) });
      w.phase = 2;
      w.timer = setTimeout(watchStep, dur(11500));
    } else {
      w.idx = (w.idx + 1) % SDModels.all.length; w.phase = 0;
      if (w.playing) watchStep();
    }
    renderExplain();
  }
  function caption(text) { var c = $('#caption'); c.textContent = text; c.hidden = !text || S.mode !== 'watch'; }

  var TASKS = [
    { id: 'r', text: '在回路图里画一个增强回路 R（两个变量互相 + 连起来）', check: function () { return S.view === 'cld' && cld.loops().some(function (l) { return l.sign > 0; }) && !S.model.builtin; }, go: function () { setMode('build'); loadModel(SDModels.blank()); setView('cld'); cld.setTool('node'); renderTools(); } },
    { id: 'b', text: '再画一个调节回路 B（圈里有奇数个 −）', check: function () { return S.view === 'cld' && cld.loops().some(function (l) { return l.sign < 0; }) && !S.model.builtin; } },
    { id: 'push', text: '点「推一下」，看信号沿回路转圈（增强回路越转越大，调节回路回到原位）', check: function () { return S.pushes > 0; } },
    { id: 'delay', text: '给调节回路的一条连线加「延迟 ‖」，再推一下，看它开始振荡', check: function () { return S.pushes > 0 && S.view === 'cld' && cld.loops().some(function (l) { return l.sign < 0 && l.delays > 0; }); } },
    { id: 'sir', text: '打开「SIR 传染」，把 β 调到 R₀ = β/γ < 1，让疫情熄灭（感染者曲线一路下降）', check: function () { if (!S.run || !/sir/.test(S.model.builtin || S.model.id)) return false; var I = S.run.series.I; return I && I[0] > 0 && Math.max.apply(null, Array.prototype.slice.call(I)) <= I[0] * 1.0001; }, go: function () { setMode('build'); loadBuiltin('sir'); } },
    { id: 'tub', text: '打开「浴缸」，让第 4–8 分钟的水位保持平顶（进水 = 出水）', check: function () { if (!S.run || !/bathtub/.test(S.model.builtin || S.model.id)) return false; var L = S.run.series.L, i1 = Math.round(4.5 / S.run.dt), i2 = Math.round(7.5 / S.run.dt); return L && Math.abs(L[i2] - L[i1]) < 1e-9 && L[i1] > 0; }, go: function () { setMode('build'); loadBuiltin('bathtub'); } },
    { id: 'dt', text: '打开「步长 dt」，把 dt 调到 τ/4 以下，让曲线和解析解重合；再调回 1 看它发散', check: function () { if (!S.run || !/drain/.test(S.model.builtin || S.model.id)) return false; var L = S.run.series.L, E = S.run.series.exact, worst = 0; for (var i = 0; i < L.length; i++) worst = Math.max(worst, Math.abs(L[i] - E[i])); return worst < 2; }, go: function () { setMode('build'); loadBuiltin('drain'); } },
    { id: 'beer', text: '打开「啤酒游戏」，把 β（在途量记得几成）调到 1，让工厂订单峰值降到 60 以下', check: function () { if (!S.run || !/beer/.test(S.model.builtin || S.model.id)) return false; var o = S.run.series.ord_f; return o && Math.max.apply(null, Array.prototype.slice.call(o)) < 60; }, go: function () { setMode('build'); loadBuiltin('beer'); } },
    { id: 'ab', text: '任意模型：点「存为对比 B」，再改一个参数，看 A / B 两条曲线的差别', check: function () { return !!S.runB; } },
    { id: 'phase', text: '打开「捕食者–猎物」，在右栏「相图」看闭合轨道', check: function () { return S.panel === 'phase' && /lv/.test(S.model.builtin || S.model.id) && !!S.run; }, go: function () { setMode('build'); loadBuiltin('lv'); setPanel('phase'); } },
    { id: 'build', text: '新建空白模型：加一个存量、一条流入它的流量，写上方程，跑出一条曲线', check: function () { return !S.model.builtin && !!S.run && S.model.elements.some(function (e) { return e.type === 'stock'; }) && S.model.elements.some(function (e) { return e.type === 'flow' && e.to; }); } },
    { id: 'export', text: '下载 .json 或导出方程表 .md，把模型交进作业', check: function () { return S.exported; } },
  ];
  function checkTasks() {
    var changed = false;
    TASKS.forEach(function (t) { if (!S.tasks[t.id]) { var ok = false; try { ok = !!t.check(); } catch (e) { ok = false; } if (ok) { S.tasks[t.id] = true; changed = true; } } });
    if (changed) { lsSet(LS_TASKS, JSON.stringify(S.tasks)); if (S.mode === 'practice') renderTasks(); else { var n = Object.keys(S.tasks).length; toast('练习 ✓ ' + n + ' / ' + TASKS.length); } }
  }
  function renderTasks() {
    var box = $('#explain'), done = Object.keys(S.tasks).length;
    box.innerHTML = '<h3>练习任务清单　' + done + ' / ' + TASKS.length + '</h3><div class="progress"><i style="width:' + Math.round(100 * done / TASKS.length) + '%"></i></div><ul class="tasks">' +
      TASKS.map(function (t, i) { return '<li class="' + (S.tasks[t.id] ? 'done' : '') + '"><span class="box">' + (S.tasks[t.id] ? '✓' : '') + '</span><span>' + (i + 1) + '. ' + esc(t.text) + '</span>' + (t.go ? '<button class="btn small go-btn" data-task="' + t.id + '">去做</button>' : '') + '</li>'; }).join('') +
      '</ul><div class="desc">任务在你操作时自动打勾；「我来建」里的所有操作都算。<button class="btn small" id="t-reset">清空进度</button></div>';
    $$('#explain .go-btn').forEach(function (b) { b.addEventListener('click', function () { var t = TASKS.filter(function (x) { return x.id === b.dataset.task; })[0]; if (t && t.go) t.go(); }); });
    $('#t-reset').addEventListener('click', function () { S.tasks = {}; lsSet(LS_TASKS, '{}'); renderTasks(); });
  }

  /* ------------------------------------------------------------------ 讲义（reader.js） */
  var PAGE_OF = {};                                         // 模型 → 讲义页码（讲义案例自带 page；课程模型按 answers.js 的对应表）
  (function () {
    var qm = (window.HANDOUT_QA || {}).models || {};
    Object.keys(qm).forEach(function (pg) { qm[pg].forEach(function (id) { if (PAGE_OF[id] == null) PAGE_OF[id] = +pg; }); });
    SDModels.all.forEach(function (x) { if (x.page) PAGE_OF[x.id] = x.page; });
  })();
  function readerMount() {
    if (Reader.mounted()) return;
    var by = {}; SDModels.all.forEach(function (x) { by[x.id] = x; });
    Reader.mount($('#reader'), {
      openModel: function (id) { setMode('build'); loadBuiltin(id); toast('已打开：' + (by[id] ? by[id].name : id)); },
      modelName: function (id) { return by[id] ? by[id].name : ''; },
      modelAnswer: function (id) { return by[id] ? (by[id].a || []) : []; }
    });
    Reader.setTheme(Theme.get());
  }
  function openReader(page) { setMode('read'); if (page != null) Reader.show(page); }
  function pageLink(m) { var pg = PAGE_OF[m.builtin || m.id]; return pg ? '<button class="pg-link" data-page="' + pg + '" title="在「讲义」里翻到这一页">📖 讲义第 ' + pg + ' 页</button>' : ''; }
  document.addEventListener('click', function (ev) { var b = ev.target.closest && ev.target.closest('.pg-link'); if (b) openReader(+b.dataset.page); });

  /* ------------------------------------------------------------------ 模式 */
  function setMode(mode) {
    if (S.mode === 'watch' && mode !== 'watch') { clearTimeout(S.watch.timer); clearTimeout(S.watch.timer2); caption(''); }
    S.mode = mode;
    $$('.tab').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
    document.body.classList.toggle('m-watch', mode === 'watch'); document.body.classList.toggle('m-build', mode === 'build'); document.body.classList.toggle('m-practice', mode === 'practice');
    document.body.classList.toggle('m-read', mode === 'read'); $('#reader').hidden = mode !== 'read';
    if (mode === 'read') { readerMount(); hint(''); if (TOUCH.touchp) sheets.close(); return; }
    if (mode === 'watch') { S.watch.phase = 0; S.watch.playing = true; watchStep(); }
    else {
      if (!S.restored) { S.restored = true; var cur = lsGet(LS_CUR); if (cur && !QS.has('selftest')) { try { var m = JSON.parse(cur); if (m && m.elements && !m.builtin) { loadModel(m); toast('已恢复上次自动保存的模型'); } } catch (e) { /* 忽略坏数据 */ } } }
      if (S.model.builtin && S.view === 'cld' && mode === 'build') { /* 保持 */ }
      cld.reset();
    }
    renderOpts(); renderExplain(); renderTools(); renderEditor(); renderChart();
    if (TOUCH.touchp) sheets.close();
    checkTasks();
  }
  $$('.tab').forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.mode); }); });
  $$('.vtab').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.view); }); });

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
    m.cld = SDModels.circleLayout({ nodes: (m.cld && m.cld.nodes) || [], edges: (m.cld && m.cld.edges) || [] });
    var ids = {}; m.cld.nodes.forEach(function (n) { ids[n.id] = 1; });
    m.cld.edges = m.cld.edges.filter(function (e) { return e && ids[e.from] && ids[e.to]; });
    return m;
  }
  function openText(text, fname) {
    try { var m = normalizeModel(text); m.builtin = null; m.boardId = uid(); boardUpsert(m); loadModel(m); if (S.mode === 'watch') setMode('build'); toast('已打开：' + (m.name || fname || '')); return true; }
    catch (e) { toast('打不开：' + (e.message || e), 3000); return false; }
  }
  function exportCsv() {
    if (!S.run) { toast('先跑出一条曲线'); return; }
    var ids = Object.keys(S.run.series), q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    var lines = [['time'].concat(ids).join(','), [q('时间')].concat(ids.map(function (id) { return q(nameOfEl(id)); })).join(',')];
    for (var i = 0; i <= S.run.n; i++) { var row = [S.run.t[i]]; for (var k = 0; k < ids.length; k++) row.push(S.run.series[ids[k]][i]); lines.push(row.join(',')); }
    download((S.model.name || 'model').replace(/[\\/:*?"<>|]/g, '_') + '.csv', new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv' }));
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
  // 把 .json 文件直接拖进窗口也能打开
  document.addEventListener('dragover', function (ev) { if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) ev.preventDefault(); });
  document.addEventListener('drop', function (ev) {
    var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]; if (!f) return;
    ev.preventDefault();
    var rd = new FileReader(); rd.onload = function () { openText(rd.result, f.name); }; rd.readAsText(f, 'utf-8');
  });
  function exportPng() {
    var stage = S.view === 'cld' ? $('#stage-cld') : $('#stage-sfd'), chart = $('#chart');
    var W = Math.max(stage.width, chart.width), H = stage.height + chart.height + 60;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d'); ctx.fillStyle = Theme.c('#0f141b'); ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = Theme.c('#ffd54f'); ctx.font = 'bold 22px ' + StageView.FONT; ctx.fillText(S.model.name || '', 16, 32);
    ctx.fillStyle = Theme.c('#8b98a8'); ctx.font = '13px ' + StageView.FONT; ctx.fillText((S.model.source ? '来源：' + S.model.source + ' · ' : '') + '系统动力学建模台', 16, 52);
    ctx.drawImage(stage, 0, 60); ctx.drawImage(chart, 0, 60 + stage.height);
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

  /* ------------------------------------------------------------------ 帮助 / 退出 / 大屏 / 键盘 / 页脚 */
  function toggleHelp(force) {
    var h = $('#help'), show = force == null ? h.hidden : force;
    h.hidden = !show;
    if (!show) lsSet(LS_HELP, '1');
  }
  $('#btn-help').addEventListener('click', function () { toggleHelp(true); });
  $('#help-close').addEventListener('click', function () { toggleHelp(false); });
  $('#menu-help').addEventListener('click', function () { toggleHelp(true); });
  $('#ck-big').addEventListener('change', function () { document.body.classList.toggle('big', this.checked); setTimeout(function () { cld.render(); sfd.render(); renderChart(); }, 50); });
  function redrawAll() { cld.render(); sfd.render(); renderChart(); if (S.panel === 'phase' || S.panel === 'sens') renderPanel(); }
  function syncTheme() { var l = Theme.get() === 'light'; $('#btn-theme').textContent = l ? '🌙' : '☀'; $('#btn-theme').title = l ? '切换到深色背景（T）' : '切换到浅色背景（T）'; $('#menu-theme').textContent = l ? '换成深色背景' : '换成浅色背景'; }
  Theme.onChange(function () { syncTheme(); redrawAll(); Reader.setTheme(Theme.get()); });
  $('#btn-theme').addEventListener('click', function () { Theme.toggle(); });
  $('#menu-theme').addEventListener('click', function () { Theme.toggle(); });
  syncTheme();
  function doExit() {
    S.ended = true; clearTimeout(S.watch.timer); clearTimeout(S.watch.timer2); clearTimeout(autosaveT);
    if (S.anim) cancelAnimationFrame(S.anim); if (rafId) cancelAnimationFrame(rafId);
    try { cld.destroy(); sfd.destroy(); MobileUI.destroy(); } catch (e) { /* 已释放 */ }
    S.run = null; S.runB = null;
    try { window.close(); } catch (e) { /* 浏览器不允许 */ }
    setTimeout(function () { document.body.className = ''; document.body.innerHTML = '<div class="ended">已停止运行，所有计算和动画都已结束，可以直接关闭这个标签页。</div>'; }, 150);
  }
  $('#btn-exit').addEventListener('click', doExit); $('#menu-exit').addEventListener('click', doExit);
  document.addEventListener('keydown', function (ev) {
    if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      var k = ev.key.toLowerCase();
      if (k === 'z' && S.mode !== 'watch') { ev.preventDefault(); histGo(ev.shiftKey ? 1 : -1); }
      else if (k === 'y' && S.mode !== 'watch') { ev.preventDefault(); histGo(1); }
      else if (k === 's') { ev.preventDefault(); downloadJson(); }
      else if (k === 'o') { ev.preventDefault(); $('#file-open').click(); }
      return;
    }
    if (!$('#lib').hidden) { if (ev.key === 'Escape') openLib(false); return; }
    if (ev.key === '1') setMode('watch'); else if (ev.key === '2') setMode('build'); else if (ev.key === '3') setMode('practice'); else if (ev.key === '4') setMode('read');
    if (S.mode === 'read') { if (ev.key === 'ArrowRight') Reader.show(Reader.page() + 1); else if (ev.key === 'ArrowLeft') Reader.show(Reader.page() - 1); if (ev.key !== 'h' && ev.key !== 'H' && ev.key !== 't' && ev.key !== 'T' && ev.key !== 'Escape') return; }
    else if (ev.key === ' ' && S.mode === 'watch') { ev.preventDefault(); $('#w-play') && $('#w-play').click(); }
    else if (ev.key === 'b' || ev.key === 'B') { $('#ck-big').checked = !$('#ck-big').checked; $('#ck-big').dispatchEvent(new Event('change')); }
    else if (ev.key === 'h' || ev.key === 'H' || ev.key === '?') toggleHelp();
    else if (ev.key === 't' || ev.key === 'T') Theme.toggle();
    else if (ev.key === 'l' || ev.key === 'L') openLib();
    else if (ev.key === 'Escape') { if (!$('#help').hidden) toggleHelp(false); else { (S.view === 'cld' ? cld : sfd).setTool('select'); renderTools(); hint(''); } }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { if (S.mode !== 'watch') { if (S.view === 'cld') cld.removeSelected(); else if (sfd.selected()) sfd.remove(sfd.selected()); } }
    else if (ev.key === 'p' || ev.key === 'P') { if (S.view === 'cld') doPush(); }
    else if (ev.key === 'Enter' && S.mode !== 'watch') runModel({ sweep: true });
  });
  (function () {
    var t = '作者 ' + (CR.AUTHOR || 'Shuyao Gao') + (CR.AUTHOR_EMAIL ? '（' + CR.AUTHOR_EMAIL + '）' : '') + ' · ' + (CR.UNIVERSITY_EN || '') + ' · ' + (CR.UNIVERSITY_KO || '') +
      ' · 代码 MIT，文档 CC BY 4.0 · 属于 ' + (CR.SERIES_NAME || 'AI 教学演示案例') + '系列 · 课程模型的方程与参数来自课程配套演示程序；讲义案例是为说明结构而写的示意模型，数字不是实证估计';
    $('#foot').textContent = t; $('#foot').title = t;
  })();
  // 简单的鼠标提示
  var tip = $('#tip'), tipEl = null;
  document.addEventListener('mouseover', function (ev) {
    var el = ev.target.closest('[data-tip]'); if (el === tipEl) return; tipEl = el;
    if (!el || TOUCH.touch) { tip.hidden = true; return; }
    tip.textContent = el.getAttribute('data-tip'); tip.hidden = false;
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2)), y = r.bottom + 8;
    if (y + th > window.innerHeight - 8) y = r.top - th - 8;
    tip.style.left = x + 'px'; tip.style.top = Math.max(8, y) + 'px';
  });

  /* ------------------------------------------------------------------ 手机 */
  var sheets = MobileUI.sheets($('#panel-close'), function (cur) { document.body.classList.toggle('sheet-open', !!cur); if (cur) setTimeout(function () { renderChart(); renderPanel(); }, 60); });
  MobileUI.detect({ onChange: function (st) { TOUCH = st; setTimeout(function () { cld.render(); sfd.render(); renderChart(); }, 80); } });
  TOUCH = MobileUI.state();
  MobileUI.menu($('#menu-btn'), $('#menu'));
  MobileUI.rotateHint($('#rotate-hint'), $('#rot-ok'));
  MobileUI.guard(document.body, { onReset: function () { } });
  MobileUI.pressFeedback(document.body, '.btn, .tab, .preset, .tool, .mbtn, #menu button');
  $('#menu-chart').addEventListener('click', function () { sheets.open('panel'); });
  $('#menu-eq').addEventListener('click', function () { setPanel('eq'); sheets.open('panel'); });
  $('#mb-run').addEventListener('click', function () { runModel({ sweep: true }); });
  $('#mb-push').addEventListener('click', function () { if (S.view !== 'cld') setView('cld'); doPush(); });
  $('#mb-chart').addEventListener('click', function () { sheets.open('panel'); });
  $('#mb-eq').addEventListener('click', function () { setPanel('eq'); sheets.open('panel'); });
  window.addEventListener('resize', function () { clearTimeout(window.__rs); window.__rs = setTimeout(function () { cld.render(); sfd.render(); renderChart(); if (S.panel === 'phase') renderPanel(); }, 80); });

  /* ------------------------------------------------------------------ 启动 */
  try { S.tasks = JSON.parse(lsGet(LS_TASKS) || '{}') || {}; } catch (e) { S.tasks = {}; }
  if (QS.has('selftest')) { S.tasks = {}; }
  renderSide();
  loadBuiltin(SDModels.all[0].id);
  var startMode = QS.get('mode') || 'watch';
  if (QS.get('model')) loadBuiltin(QS.get('model'));
  setMode(startMode);
  if (QS.get('view')) setView(QS.get('view'));
  if (QS.get('panel')) setPanel(QS.get('panel'));
  if (!QS.has('nohelp') && !QS.has('selftest') && !lsGet(LS_HELP)) toggleHelp(true);

  window.__sdl = { S: S, cld: cld, sfd: sfd, setMode: setMode, setView: setView, setPanel: setPanel, loadBuiltin: loadBuiltin, loadModel: loadModel, runModel: runModel, doPush: doPush,
                   applyPreset: applyPreset, saveB: saveB, mdTable: mdTable, modelFile: modelFile, boards: function () { return BOARDS; }, newBoard: newBoard, boardOpen: boardOpen, boardRename: boardRename, boardDelete: boardDelete, renderSide: renderSide, dropCreate: dropCreate, setMax: setMax, openReader: openReader, setSpeed: setSpeed, catOf: catOf, CATS: CATS, normalizeModel: normalizeModel, openText: openText, histGo: histGo, histPush: histPush, openLib: openLib, sensSweep: sensSweep, sensMC: sensMC, deriveCld: deriveCld, TASKS: TASKS, checkTasks: checkTasks, TOUCH: function () { return TOUCH; }, watchStep: watchStep, sheets: sheets };

  /* ------------------------------------------------------------------ 截图场景 / 自检 */
  var shot = QS.get('shot');
  if (shot) {
    clearTimeout(S.watch.timer); clearTimeout(S.watch.timer2);
    if (shot === 'cld') { setMode('build'); loadBuiltin('sir'); setView('cld'); setPanel('loops'); cld.push('感染者', 1); for (var i = 0; i < 150; i++) cld.tick(1 / 60); cld.highlight(0); renderLoops(); }
    if (shot === 'sfd') { setMode('build'); loadBuiltin('world'); setView('sfd'); setPanel('eq'); setCursor(0.42); }
    if (shot === 'beer') { setMode('build'); loadBuiltin('beer'); setView('sfd'); applyPreset(0); saveB(); applyPreset(1); setPanel('eq'); }
    if (shot === 'lv') { setMode('build'); loadBuiltin('lv'); setView('sfd'); setPanel('phase'); setCursor(0.6); }
    if (shot === 'watch') { setMode('watch'); S.watch.playing = false; clearTimeout(S.watch.timer); clearTimeout(S.watch.timer2); loadModel(SDModels.get('pop_res'), true); setView('cld'); cld.push('种群', 1); for (var j = 0; j < 120; j++) cld.tick(1 / 60); caption('① 推一下「种群」，看信号沿回路转圈：圈给方向，存量流量给答案。'); }
    if (shot === 'practice') { setMode('practice'); S.tasks = { r: 1, b: 1, push: 1, sir: 1 }; renderTasks(); loadBuiltin('sir'); setView('cld'); }
  }
  function overflow() {
    var out = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('page horizontal overflow');
    ['#left', '#right'].forEach(function (s) { var el = $(s); if (el && el.scrollWidth > el.clientWidth + 1) out.push(s + ' horizontal overflow'); });
    return out;
  }
  if (QS.has('selftest')) {
    var log = [], t0 = performance.now(), wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var p = Promise.resolve();
    p = p.then(function () { return wait(400); }).then(function () {
      // 观看模式跑过两个模型
      return wait(900);
    }).then(function () {
      setMode('build');
      var bad = [];
      SDModels.all.forEach(function (m) {
        loadBuiltin(m.id);
        if (!S.run) bad.push(m.id + ': no run ' + JSON.stringify(S.errors));
        else if (S.run.blowup >= 0) bad.push(m.id + ': blowup');
        setView('cld'); setPanel('loops'); renderLoops(); setView('sfd'); setPanel('eq'); renderPanel(); setPanel('phase'); renderPanel();
        var lp = currentLoops().loops;
        log.push(m.id + ' n=' + S.run.n + ' loops=' + lp.length);
      });
      if (bad.length) throw new Error(bad.join('; '));
      log.push('all ' + SDModels.all.length + ' models ran');
      // 推一下 + 动画
      loadBuiltin('sir'); setView('cld'); doPush(); for (var i = 0; i < 200; i++) cld.tick(1 / 60);
      var vals = cld.values(); log.push('push ok: ' + Object.keys(vals).length);
      // 预设、对比 B、参数、时间
      loadBuiltin('beer'); applyPreset(0); saveB(); applyPreset(1);
      var pk = Math.max.apply(null, Array.prototype.slice.call(S.run.series.ord_f)); log.push('beer beta=1 peak ord_f ' + pk.toFixed(2));
      if (!(pk < 60)) throw new Error('beer preset did not change the result');
      // 自建模型：加存量、流量、辅助、参数
      loadModel(SDModels.blank());
      var st = sfd.addElement('stock', 300, 300); st.init = '10';
      var pa = sfd.addElement('param', 300, 450); pa.value = 0.1;
      var fl = sfd.addFlow(null, st.id, 150, 300); fl.eq = pa.id + ' * ' + st.id;
      onModelEdited(true);
      if (!S.run || !(S.run.series[st.id][S.run.n] > 10)) throw new Error('custom model did not grow');
      log.push('custom model ok: ' + S.run.series[st.id][S.run.n].toFixed(3));
      sfd.rename(st.id, 'Pop', '人口');
      if (!S.model.elements.some(function (e) { return e.id === 'Pop'; }) || !/Pop/.test(fl.eq)) throw new Error('rename did not propagate');
      deriveCld(); if (!cld.loops().length) throw new Error('derived CLD has no loop');
      // CLD 编辑
      loadModel(SDModels.blank()); setView('cld');
      var a = cld.addNode('A', 300, 200), b = cld.addNode('B', 600, 200); cld.addEdge('A', 'B', 1); cld.addEdge('B', 'A', 1);
      if (cld.loops().length !== 1 || cld.loops()[0].sign !== 1) throw new Error('CLD R loop not found');
      cld.select({ type: 'edge', index: 1 }); cld.toggleSign(); if (cld.loops()[0].sign !== -1) throw new Error('toggle sign failed');
      cld.toggleDelay(); doPush(); for (i = 0; i < 100; i++) cld.tick(1 / 60);
      // 保存 / 载入往返
      var json = JSON.stringify(S.model); var back = JSON.parse(json); loadModel(back);
      if (S.model.cld.edges.length !== 2) throw new Error('json roundtrip lost edges');
      var md = mdTable(); if (md.indexOf('| 从 | 到 |') < 0) throw new Error('md export missing CLD');
      S.exported = true;
      // 新功能：导出 → 导入完整复现、撤销 / 重做、敏感性、案例库、主题
      loadBuiltin('lec_pig'); applyPreset(4);
      var f1 = JSON.stringify(modelFile()), r1 = Array.prototype.slice.call(S.run.series.Pr), pos1 = JSON.stringify(S.model.elements.map(function (e) { return [e.id, e.x, e.y]; }).concat(S.model.cld.nodes.map(function (n) { return [n.id, n.x, n.y]; })));
      loadModel(SDModels.blank()); if (!openText(f1)) throw new Error('reimport failed');
      var r2 = S.run.series.Pr, pos2 = JSON.stringify(S.model.elements.map(function (e) { return [e.id, e.x, e.y]; }).concat(S.model.cld.nodes.map(function (n) { return [n.id, n.x, n.y]; })));
      for (i = 0; i < r1.length; i++) if (r1[i] !== r2[i]) throw new Error('reimported model gives different numbers');
      if (pos1 !== pos2) throw new Error('reimported model lost positions');
      log.push('json export/import reproduces ' + r1.length + ' points and all positions');
      if (!openText(JSON.stringify({ elements: [{ type: 'stock', id: 'X', init: '1' }, { type: 'flow', id: 'g', eq: '0.1 * X', to: 'X' }], cld: { nodes: ['a', 'b'], edges: [['a', 'b', 1], ['b', 'a', -1]] } }))) throw new Error('minimal json rejected');
      if (!S.run || S.model.cld.edges.length !== 2 || S.model.elements[0].x == null) throw new Error('minimal json not normalised');
      loadBuiltin('lec_bathtub'); var n0 = S.model.elements.length; sfd.addElement('aux', 500, 100); onModelEdited(true); histPush();
      if (S.model.elements.length !== n0 + 1) throw new Error('add failed'); histGo(-1);
      if (S.model.elements.length !== n0) throw new Error('undo failed'); histGo(1);
      if (S.model.elements.length !== n0 + 1) throw new Error('redo failed');
      log.push('undo/redo ok');
      loadBuiltin('lec_bass'); setPanel('sens'); renderPanel();
      var sw = sensSweep('q', 0.2, 5, 'adopt'), mc = sensMC(0.2, 30, 'adopt');
      if (sw.length !== 5 || !mc || !(mc.p95[100] >= mc.p5[100])) throw new Error('sensitivity failed');
      S.sens.mode = 'mc'; S.mc = mc; renderPanel(); S.sens.mode = 'sweep';
      log.push('sensitivity ok');
      openLib(); var nlib = $$('#lib-body .lib-item').length; if (nlib < 40) throw new Error('library too small: ' + nlib);
      $('#lib-q').value = '基模'; renderLib(); if ($$('#lib-body .lib-item').length < 8) throw new Error('library search failed'); $('#lib-q').value = ''; openLib(false);
      log.push('library items ' + nlib);
      var th0 = Theme.get(); Theme.toggle(); if (Theme.get() === th0 || document.documentElement.getAttribute('data-theme') !== Theme.get()) throw new Error('theme toggle failed'); Theme.set(th0);
      log.push('theme ok');
      // 左侧目录、我的画板、从工具栏拖出元素、动画速度
      var nside = $$('#side-list .s-item[data-id]').length; if (nside !== SDModels.all.length) throw new Error('sidebar lists ' + nside + ' of ' + SDModels.all.length);
      SDModels.all.forEach(function (x) { if (!CATS.some(function (c) { return c.key === catOf(x); })) throw new Error('no category for ' + x.id); });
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
      setSpeed(0.5); if (S.speed !== 0.5) throw new Error('speed'); setSpeed(1);
      ['big_master', 'big_grad'].forEach(function (id) { var bm = loadBuiltin(id); if (!S.run || bm.elements.length < 40 || !(bm.cld.notes || []).length) throw new Error('big case broken: ' + id); setView('cld'); if (cld.loops().length < 5) throw new Error('too few loops in ' + id); setView('sfd'); });
      log.push('sidebar ' + nside + ', boards, drag-create, big cases ok');
      // 讲义：28 页都在，图都画出来了，每道题都有答案，每个「打开模型」按钮都指向存在的模型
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
      rr.querySelector('[data-open="lec_pig"]').click(); if (S.mode !== 'build' || S.model.builtin !== 'lec_pig') throw new Error('reader: open model failed');
      var pl = $('#explain .pg-link'); if (!pl) throw new Error('no handout link in the explain box'); pl.click(); if (S.mode !== 'read' || Reader.page() !== 4) throw new Error('page link failed');
      setMode('build');
      log.push('reader 28 pages, ' + nfig + ' figures, ' + nans + ' answers, ' + nopen + ' model links');
      loadBuiltin('lv'); setPanel('phase'); renderPanel();
      setMode('practice'); checkTasks(); log.push('tasks ' + Object.keys(S.tasks).length);
      document.body.classList.add('big'); renderChart();
      return wait(100);
    }).then(function () {
      var errs = (window.__errors || []).slice(), ov = overflow();
      var out = { ok: !errs.length && !ov.length, errors: errs.concat(ov), log: log, tasks: Object.keys(S.tasks), size: [window.innerWidth, window.innerHeight], ms: Math.round(performance.now() - t0) };
      $('#selftest').textContent = JSON.stringify(out);
    }).catch(function (e) { $('#selftest').textContent = JSON.stringify({ ok: false, errors: [String(e && e.stack || e)], log: log }); });
  }
})();
