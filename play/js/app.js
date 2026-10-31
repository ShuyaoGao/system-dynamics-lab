/* 页面逻辑：三个模式（观看 / 我来建 / 练习）、两个视图（回路图 / 存量流量图）、右栏（曲线、方程表、回路、相图）、
 * 参数滑块与对比运行、保存 / 载入 / 导出、练习任务、手机布局、帮助、退出、自检。 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var QS = new URLSearchParams(location.search), CR = window.CREDITS || {};
  var LS_CUR = 'sdl_current', LS_SAVED = 'sdl_saved', LS_HELP = 'sdl_help_seen', LS_TASKS = 'sdl_tasks';

  var S = { mode: 'watch', view: 'cld', model: null, run: null, runB: null, runBLabel: '', cursor: 1, cursorIdx: 0, panel: 'eq', tasks: {}, ended: false,
            errors: {}, loopHi: null, watch: { playing: true, idx: 0, phase: 0, timer: null, speed: 1 }, anim: null, restored: false, pushes: 0, phasePair: null, derived: null };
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
  function loadModel(m, keepView) {
    S.model = m;
    m.time = m.time || { start: 0, end: 50, dt: 0.25, method: 'euler' };
    m.cld = m.cld || { nodes: [], edges: [] }; m.plots = m.plots || {}; m.elements = m.elements || [];
    S.runB = null; S.runBLabel = ''; S.loopHi = null; S.phasePair = null; S.cursor = 1;
    cld.setModel(m.cld); cld.reset(); sfd.setModel(m); sfd.setHighlight([]);
    $('#model-name').textContent = m.name || '未命名模型';
    $('#model-src').textContent = m.source ? ('来源：' + (m.chapter ? '第 ' + m.chapter + ' 讲 · ' : '') + m.source) : '自建模型';
    if (!keepView) setView(m.cld.nodes.length ? S.view : 'sfd');
    renderOpts(); renderExplain(); runModel(); renderEditor();
    cld.fit(); sfd.fit();
    scheduleAutosave();
  }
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
    if (opts.sweep && S.run) sweepCursor(opts.sweepMs || 900); else setCursor(S.cursor);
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
    if (S.model.builtin) { S.model.builtin = null; S.model.name = S.model.name.replace(/（已修改）$/, '') + '（已修改）'; $('#model-name').textContent = S.model.name; }
    if (fromSfd) { renderOpts(); runModel(); renderEditor(); } else renderLoops();
    scheduleAutosave(); checkTasks();
  }
  var autosaveT = null;
  function scheduleAutosave() { clearTimeout(autosaveT); autosaveT = setTimeout(function () { lsSet(LS_CUR, JSON.stringify(S.model)); }, 400); }

  /* ------------------------------------------------------------------ 视图 */
  function setView(v) {
    S.view = v;
    $$('.vtab').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('#stage-cld').style.display = v === 'cld' ? 'block' : 'none';
    $('#stage-sfd').style.display = v === 'sfd' ? 'block' : 'none';
    document.body.classList.toggle('v-cld', v === 'cld'); document.body.classList.toggle('v-sfd', v === 'sfd');
    hint('');
    renderTools(); renderEditor(); renderLoops();
    if (v === 'cld') cld.render(); else sfd.render();
  }
  var TOOLS = {
    cld: [['select', '选择 / 拖动'], ['node', '加变量'], ['link', '连线'], ['delete', '删除']],
    sfd: [['select', '选择 / 拖动'], ['stock', '加存量'], ['flow', '加流量'], ['aux', '加辅助变量'], ['param', '加参数'], ['delete', '删除']]
  };
  function renderTools() {
    var box = $('#stage-tools'), ed = S.view === 'cld' ? cld : sfd;
    if (S.mode === 'watch') { box.innerHTML = ''; return; }
    var cur = ed.tool();
    box.innerHTML = TOOLS[S.view].map(function (t) { return '<button class="tool' + (cur === t[0] ? ' on' : '') + '" data-tool="' + t[0] + '">' + t[1] + '</button>'; }).join('') +
      '<button class="tool" data-act="fit">适应视图</button>' +
      (S.view === 'cld' ? '<button class="tool" data-act="circle">圆形布局</button><button class="tool go" data-act="push">推一下</button><button class="tool" data-act="stop">复位</button>'
                        : '<button class="tool" data-act="derive">从方程生成回路图</button>');
  }
  $('#stage-tools').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var ed = S.view === 'cld' ? cld : sfd;
    if (b.dataset.tool) { ed.setTool(b.dataset.tool); renderTools(); hint(b.dataset.tool === 'link' ? '连线：从一个变量拖到另一个变量（或先点起点再点终点）；点连线切换 + / −' : b.dataset.tool === 'node' ? '点画布空白处放一个变量' : b.dataset.tool === 'delete' ? '点要删除的元素' : ''); return; }
    if (b.dataset.act === 'fit') ed.fit();
    if (b.dataset.act === 'circle') { var c = SDModels.circleLayout({ nodes: S.model.cld.nodes.map(function (n) { return { id: n.id, name: n.name }; }), edges: S.model.cld.edges }); S.model.cld.nodes = c.nodes; cld.setModel(S.model.cld); cld.fit(); scheduleAutosave(); }
    if (b.dataset.act === 'push') doPush();
    if (b.dataset.act === 'stop') cld.reset();
    if (b.dataset.act === 'derive') deriveCld();
  });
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
    S.model.cld = c; cld.setModel(c); cld.fit(); setView('cld'); toast('已按方程生成回路图（符号按当前数值的偏导推出）'); scheduleAutosave(); checkTasks();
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
    var lib = SDModels.list(), chapters = {};
    lib.forEach(function (x) { (chapters[x.chapter] = chapters[x.chapter] || []).push(x); });
    var saved = savedList();
    var html = '<div class="opt-row"><span class="lab">内置模型</span><select id="model-select">' +
      '<option value="">— 选一个内置模型 —</option>' +
      Object.keys(chapters).sort(function (a, b) { return a - b; }).map(function (ch) {
        return '<optgroup label="第 ' + ch + ' 讲">' + chapters[ch].map(function (x) { return '<option value="' + x.id + '"' + (m.builtin === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</optgroup>';
      }).join('') +
      (saved.length ? '<optgroup label="我保存的">' + saved.map(function (s, i) { return '<option value="saved:' + i + '">' + esc(s.name) + '</option>'; }).join('') + '</optgroup>' : '') +
      '</select><button class="btn small" id="b-new">新建空白</button></div>';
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
      '<button class="btn small" id="b-save">保存到浏览器</button><button class="btn small" id="b-png">导出 PNG</button><button class="btn small" id="b-md">导出方程表 .md</button></div>';
    box.innerHTML = html;
    $('#model-select').addEventListener('change', function () {
      var v = this.value; if (!v) return;
      if (v.indexOf('saved:') === 0) { var s = saved[+v.slice(6)]; if (s) loadModel(copyModel(s.model)); }
      else loadBuiltin(v);
    });
    $('#b-new').addEventListener('click', function () { loadModel(SDModels.blank()); setView('cld'); toast('空白模型：左上角切「回路图 / 存量流量图」，用工具栏加元素'); });
    $$('#opts .preset').forEach(function (b) { b.addEventListener('click', function () { applyPreset(+b.dataset.preset); }); });
    $$('#params .prow').forEach(function (row) {
      var id = row.dataset.id, r = row.querySelector('.pr'), n = row.querySelector('.pn');
      var set = function (v) { var e = S.model.elements.filter(function (x) { return x.id === id; })[0]; if (!e) return; e.value = +v; r.value = v; n.value = v; sfd.render(); runModel(); scheduleAutosave(); };
      r.addEventListener('input', function () { set(r.value); });
      n.addEventListener('change', function () { set(n.value); });
    });
    ['t-start', 't-end', 't-dt'].forEach(function (id) {
      $('#' + id).addEventListener('change', function () {
        var v = +this.value; if (!isFinite(v)) return;
        if (id === 't-start') S.model.time.start = v; else if (id === 't-end') S.model.time.end = v; else S.model.time.dt = v;
        runModel({ sweep: true }); scheduleAutosave();
      });
    });
    $('#t-method').addEventListener('change', function () { S.model.time.method = this.value; runModel({ sweep: true }); scheduleAutosave(); });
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
    if (p.note) toast(p.name + (p.note ? '：' + p.note : ''), 2500);
    scheduleAutosave();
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
    chartLayout = Charts.timeSeries(c, { t: S.run.t, series: chartSeries(), cursorT: S.run.t[S.cursorIdx], cursorIdx: S.cursorIdx, xlabel: '时间', compact: TOUCH.touchp, legendB: S.runB ? S.runBLabel + '（虚线）' : '' });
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
  function renderExplain() {
    var box = $('#explain'), m = S.model;
    if (S.mode === 'watch') {
      box.innerHTML = '<div class="opt-row"><button class="btn go" id="w-play">' + (S.watch.playing ? '暂停' : '播放') + '</button><button class="btn" id="w-prev">上一个</button><button class="btn" id="w-next">下一个</button>' +
        '<span class="lab">速度</span><select id="w-speed"><option value="1"' + (S.watch.speed === 1 ? ' selected' : '') + '>1×</option><option value="2"' + (S.watch.speed === 2 ? ' selected' : '') + '>2×</option><option value="0.5"' + (S.watch.speed === 0.5 ? ' selected' : '') + '>慢</option></select>' +
        '<span class="status">' + (S.watch.idx + 1) + ' / ' + SDModels.all.length + '</span></div>' +
        '<p><b>' + esc(m.name) + '</b>　<span class="src">' + esc(m.chapter ? '第 ' + m.chapter + ' 讲 · ' + m.source : '') + '</span></p><p>' + esc(m.about || '') + '</p>' +
        (m.exercise ? '<p class="desc">推荐练习：' + esc(m.exercise) + '（切到「我来建」就能动手）</p>' : '');
      $('#w-play').addEventListener('click', function () { S.watch.playing = !S.watch.playing; if (S.watch.playing) watchStep(); else clearTimeout(S.watch.timer); renderExplain(); });
      $('#w-prev').addEventListener('click', function () { watchGo(S.watch.idx - 1); });
      $('#w-next').addEventListener('click', function () { watchGo(S.watch.idx + 1); });
      $('#w-speed').addEventListener('change', function () { S.watch.speed = +this.value; });
      return;
    }
    if (S.mode === 'practice') { renderTasks(); return; }
    box.innerHTML = '<p><b>' + esc(m.name) + '</b>' + (m.chapter ? '　<span class="src">第 ' + m.chapter + ' 讲 · ' + esc(m.source) + '</span>' : '') + '</p>' +
      (m.about ? '<p>' + esc(m.about) + '</p>' : '<p class="desc">自建模型：存量流量图里每个元素一个方程，参数自动变成滑块；回路图里画圈、推一下看它怎么转。</p>') +
      (m.exercise ? '<p class="desc"><b>推荐练习：</b>' + esc(m.exercise) + '</p>' : '');
  }
  function watchGo(i) {
    clearTimeout(S.watch.timer);
    S.watch.idx = (i + SDModels.all.length) % SDModels.all.length; S.watch.phase = 0;
    watchStep();
  }
  function dur(ms) { return QS.has('selftest') ? Math.min(ms, 150) : ms / S.watch.speed; }
  function watchStep() {
    if (S.mode !== 'watch' || S.ended) return;
    clearTimeout(S.watch.timer);
    var w = S.watch, m;
    if (w.phase === 0) {
      m = SDModels.get(SDModels.all[w.idx].id);
      loadModel(m, true); setView('cld'); cld.reset(); cld.fit();
      caption('① 回路图：' + m.name + '。' + (m.about || ''));
      var pushId = m.watch && m.watch.push;
      w.timer = setTimeout(function () { if (pushId && cld.nodeById(pushId)) { cld.select({ type: 'node', id: pushId }); cld.push(pushId, 1); startAnim(); caption('① 推一下「' + pushId + '」，看信号沿回路转圈：' + (m.watch.caption || '')); } }, dur(900));
      w.phase = 1;
      w.timer2 = setTimeout(watchStep, dur(7500));
    } else if (w.phase === 1) {
      setView('sfd'); sfd.fit(); cld.reset();
      m = S.model;
      caption('② 存量流量图：同一个模型的方程，跑出曲线（右边）。' + (m.exercise ? '试试：' + m.exercise : ''));
      runModel({ sweep: true, sweepMs: dur(4000) });
      w.phase = 2;
      w.timer = setTimeout(watchStep, dur(6500));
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

  /* ------------------------------------------------------------------ 模式 */
  function setMode(mode) {
    if (S.mode === 'watch' && mode !== 'watch') { clearTimeout(S.watch.timer); clearTimeout(S.watch.timer2); caption(''); }
    S.mode = mode;
    $$('.tab').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
    document.body.classList.toggle('m-watch', mode === 'watch'); document.body.classList.toggle('m-build', mode === 'build'); document.body.classList.toggle('m-practice', mode === 'practice');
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
  function savedList() { try { return JSON.parse(lsGet(LS_SAVED) || '[]'); } catch (e) { return []; } }
  function saveToBrowser() {
    var name = window.prompt('给这个模型起个名字：', S.model.name || '我的模型');
    if (!name) return;
    var list = savedList().filter(function (s) { return s.name !== name; });
    var m = copyModel(S.model); m.name = name; m.builtin = null;
    list.unshift({ name: name, model: m, at: new Date().toISOString() });
    if (!lsSet(LS_SAVED, JSON.stringify(list.slice(0, 30)))) { toast('浏览器不允许保存（隐私模式？），请用「下载 .json」'); return; }
    S.model.name = name; $('#model-name').textContent = name; renderOpts(); toast('已保存到这个浏览器：' + name);
  }
  function download(name, blob) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function downloadJson() {
    var m = copyModel(S.model); delete m.builtin;
    download((m.name || 'model').replace(/[\\/:*?"<>|]/g, '_') + '.json', new Blob([JSON.stringify(m, null, 1)], { type: 'application/json' }));
    S.exported = true; checkTasks();
  }
  $('#file-open').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var m = JSON.parse(rd.result);
        if (!m || !Array.isArray(m.elements)) throw new Error('不是本工具的模型文件');
        m.builtin = null; loadModel(SDModels.autoLayout(m)); toast('已打开：' + (m.name || f.name));
      } catch (e) { toast('打不开：' + (e.message || e)); }
    };
    rd.readAsText(f, 'utf-8'); this.value = '';
  });
  function exportPng() {
    var stage = S.view === 'cld' ? $('#stage-cld') : $('#stage-sfd'), chart = $('#chart');
    var W = Math.max(stage.width, chart.width), H = stage.height + chart.height + 60;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d'); ctx.fillStyle = '#0f141b'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffd54f'; ctx.font = 'bold 22px ' + StageView.FONT; ctx.fillText(S.model.name || '', 16, 32);
    ctx.fillStyle = '#8b98a8'; ctx.font = '13px ' + StageView.FONT; ctx.fillText((S.model.source ? '来源：' + S.model.source + ' · ' : '') + '系统动力学建模台', 16, 52);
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
    if (ev.key === '1') setMode('watch'); else if (ev.key === '2') setMode('build'); else if (ev.key === '3') setMode('practice');
    else if (ev.key === ' ' && S.mode === 'watch') { ev.preventDefault(); $('#w-play') && $('#w-play').click(); }
    else if (ev.key === 'b' || ev.key === 'B') { $('#ck-big').checked = !$('#ck-big').checked; $('#ck-big').dispatchEvent(new Event('change')); }
    else if (ev.key === 'h' || ev.key === 'H' || ev.key === '?') toggleHelp();
    else if (ev.key === 'Escape') { if (!$('#help').hidden) toggleHelp(false); else { (S.view === 'cld' ? cld : sfd).setTool('select'); renderTools(); hint(''); } }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { if (S.mode !== 'watch') { if (S.view === 'cld') cld.removeSelected(); else if (sfd.selected()) sfd.remove(sfd.selected()); } }
    else if (ev.key === 'p' || ev.key === 'P') { if (S.view === 'cld') doPush(); }
    else if (ev.key === 'Enter' && S.mode !== 'watch') runModel({ sweep: true });
  });
  (function () {
    var t = '作者 ' + (CR.AUTHOR || 'Shuyao Gao') + (CR.AUTHOR_EMAIL ? '（' + CR.AUTHOR_EMAIL + '）' : '') + ' · ' + (CR.UNIVERSITY_EN || '') + ' · ' + (CR.UNIVERSITY_KO || '') +
      ' · 代码 MIT，文档 CC BY 4.0 · 属于 ' + (CR.SERIES_NAME || 'AI 教学演示案例') + '系列 · 内置模型的方程与参数来自课程配套演示程序';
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
  loadBuiltin(SDModels.all[0].id);
  var startMode = QS.get('mode') || 'watch';
  if (QS.get('model')) loadBuiltin(QS.get('model'));
  setMode(startMode);
  if (QS.get('view')) setView(QS.get('view'));
  if (QS.get('panel')) setPanel(QS.get('panel'));
  if (!QS.has('nohelp') && !QS.has('selftest') && !lsGet(LS_HELP)) toggleHelp(true);

  window.__sdl = { S: S, cld: cld, sfd: sfd, setMode: setMode, setView: setView, setPanel: setPanel, loadBuiltin: loadBuiltin, loadModel: loadModel, runModel: runModel, doPush: doPush,
                   applyPreset: applyPreset, saveB: saveB, mdTable: mdTable, deriveCld: deriveCld, TASKS: TASKS, checkTasks: checkTasks, TOUCH: function () { return TOUCH; }, watchStep: watchStep, sheets: sheets };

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
