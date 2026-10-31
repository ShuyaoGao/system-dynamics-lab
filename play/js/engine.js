/* 存量流量仿真引擎（欧拉 / RK4），纯 JavaScript，不用 eval。
 *
 * 模型 JSON：
 *   { time: {start, end, dt, method: 'euler'|'rk4'},
 *     elements: [
 *       {type:'stock', id, name, init:'表达式', min?, max?, x, y},
 *       {type:'flow',  id, name, eq:'表达式', from: 存量id|null, to: 存量id|null, x, y},
 *       {type:'aux',   id, name, eq:'表达式', x, y},
 *       {type:'param', id, name, value, min, max, step, unit?, x, y},
 *       {type:'lookup',id, name, points:[[x,y],...]} ] }
 *
 *   SDEngine.compile(model, opts)  -> {ok, errors:[{id, message}], order, ...}
 *   SDEngine.run(model, opts)      -> {ok, t: Float64Array, series:{id: Float64Array}, n, dt, method, errors, blowup}
 *       opts.params   覆盖参数值 {id: value}；opts.dt / opts.end / opts.method 覆盖时间设置
 *   SDEngine.derive(model, opts)   -> 由方程自动推出的带符号因果图 {nodes:[{id,name,type}], edges:[{from,to,sign,delay}]}
 *   SDEngine.validate(model)       -> errors（给编辑器实时提示）
 *
 * 带状态的函数：smooth / delay1 / delay3 / delayn 展开成隐藏存量（和可见存量一起积分）；
 * delayfixed 用按步长的历史缓冲（管道延迟）。lookup 表线性插值、两端截断。
 */
(function (root) {
  'use strict';
  var Expr = root.Expr;
  var RESERVED = { time: 1, t: 1, dt: 1, inf: 1 };   // e / pi 可以被同名参数覆盖

  function err(id, message, pos) { return { id: id, message: message, pos: pos }; }

  function lookupFn(points) {
    var pts = points.slice().sort(function (a, b) { return a[0] - b[0]; });
    return function (x) {
      var n = pts.length;
      if (!n) return 0;
      if (x <= pts[0][0]) return pts[0][1];
      if (x >= pts[n - 1][0]) return pts[n - 1][1];
      var lo = 0, hi = n - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (pts[mid][0] <= x) lo = mid; else hi = mid; }
      var a = pts[lo], b = pts[hi];
      if (b[0] === a[0]) return a[1];
      return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    };
  }

  /* ---------------------------------------------------------------- compile */
  function compile(model, opts) {
    opts = opts || {};
    var time = Object.assign({ start: 0, end: 100, dt: 0.25, method: 'euler' }, model.time || {});
    if (opts.dt != null) time.dt = opts.dt;
    if (opts.end != null) time.end = opts.end;
    if (opts.method) time.method = opts.method;
    var dt = +time.dt;
    var errors = [];
    if (!(dt > 0)) errors.push(err(null, '步长 dt 必须大于 0'));
    if (!(time.end > time.start)) errors.push(err(null, '结束时间必须大于开始时间'));

    var els = (model.elements || []).filter(function (e) { return e && e.id; });
    var byId = {}, stocks = [], computed = [], params = {}, lookups = {};
    els.forEach(function (e) {
      if (byId[e.id]) errors.push(err(e.id, '变量名重复：' + e.id));
      if (RESERVED[e.id]) errors.push(err(e.id, '「' + e.id + '」是保留字，不能当变量名'));
      byId[e.id] = e;
      if (e.type === 'stock') stocks.push(e);
      else if (e.type === 'flow' || e.type === 'aux') computed.push(e);
      else if (e.type === 'param') params[e.id] = +e.value;
      else if (e.type === 'lookup') lookups[e.id] = lookupFn(e.points || []);
    });
    if (opts.params) Object.keys(opts.params).forEach(function (k) { if (k in params) params[k] = +opts.params[k]; });

    // 状态向量：可见存量在前，隐藏存量在后
    var stateIds = stocks.map(function (s) { return s.id; });
    var hidden = [];        // {id, deriv: fn(ctx)->number, init: fn(ctx)->number}
    var fixedSites = [];    // delayfixed：{k, xFn, initFn, hist: []}
    var asts = {}, fns = {}, staticFns = {}, deps = {}, delayedRefs = {};

    function parseOf(e, src, what) {
      try { return Expr.parse(src); }
      catch (x) { errors.push(err(e.id, (what || '方程') + '：' + (x.message || x), x.pos)); return null; }
    }

    function makeEnv(e, mode) {   // mode: 'dyn' | 'static'
      return {
        get: function (name) {
          if (name === 'time' || name === 'dt') return undefined;   // 由 Expr 内置处理
          if (name in params) { return function (ctx) { return ctx.v[name]; }; }
          if (byId[name] && (byId[name].type === 'stock' || byId[name].type === 'flow' || byId[name].type === 'aux')) {
            return function (ctx) { return ctx.v[name]; };
          }
          return undefined;
        },
        func: function (name, argFns, node, argAsts) {
          // lookup 表：lookup(表, x) 或 表(x)
          if (name === 'lookup') {
            var tn = argAsts[0];
            if (!tn || tn.k !== 'id' || !lookups[tn.name]) throw { message: 'lookup 的第一个参数要是查表名', pos: node.pos };
            var lf = lookups[tn.name], xf = argFns[1];
            return function (ctx) { return lf(xf(ctx)); };
          }
          if (lookups[name]) {
            if (argFns.length !== 1) throw { message: '查表 ' + name + '(x) 只接受一个参数', pos: node.pos };
            var lf2 = lookups[name], xf2 = argFns[0];
            return function (ctx) { return lf2(xf2(ctx)); };
          }
          if (!Expr.STATEFUL[name]) return undefined;
          Expr.names(argAsts[0]).forEach(function (nm) { (delayedRefs[e.id] = delayedRefs[e.id] || {})[nm] = 1; });
          var xFn = argFns[0];
          if (mode === 'static') return xFn;     // 推因果图时：延迟函数 = 它的输入
          if (name === 'delayfixed') {
            var dFn = argFns[1], initFn = argFns[2] || null;
            var dval = dFn({ v: params, t: time.start, dt: dt, n: 0 });
            var k = Math.round(dval / dt);
            if (!(k >= 1)) return xFn;          // 延迟不足一步：等于当前值
            var site = { k: k, xFn: xFn, initFn: initFn, hist: null, init: 0 };
            fixedSites.push(site);
            return function (ctx) {
              var j = ctx.n - site.k;
              return j >= 0 ? site.hist[j] : site.init;
            };
          }
          var tauFn = argFns[1], nStages, initF;
          if (name === 'delayn') { nStages = Math.max(1, Math.round(argFns[2]({ v: params, t: time.start, dt: dt, n: 0 }))); initF = argFns[3] || null; }
          else { nStages = name === 'delay3' ? 3 : 1; initF = argFns[2] || null; }
          var base = '__h' + hidden.length + '_';
          if (name === 'smooth') {
            var hid = base + 's';
            hidden.push({ id: hid, initX: xFn, initFn: initF, deriv: (function (h) { return function (ctx) { return (xFn(ctx) - ctx.v[h]) / tauFn(ctx); }; })(hid) });
            return function (ctx) { return ctx.v[hid]; };
          }
          // n 阶物质延迟：n 个串联存量，每段 τ/n，出流 = 末段 / (τ/n)
          var ids = [];
          for (var j = 0; j < nStages; j++) ids.push(base + j);
          ids.forEach(function (hid2, j) {
            hidden.push({
              id: hid2, initX: xFn, initFn: initF, stage: j, nStages: nStages, tauFn: tauFn,
              deriv: function (ctx) {
                var tk = tauFn(ctx) / nStages;
                var inflow = j === 0 ? xFn(ctx) : ctx.v[ids[j - 1]] / tk;
                return inflow - ctx.v[hid2] / tk;
              }
            });
          });
          var last = ids[nStages - 1];
          return function (ctx) { return ctx.v[last] / (tauFn(ctx) / nStages); };
        }
      };
    }

    computed.forEach(function (e) {
      var ast = parseOf(e, e.eq, null);
      if (!ast) return;
      asts[e.id] = ast;
      try { fns[e.id] = Expr.compile(ast, makeEnv(e, 'dyn')); staticFns[e.id] = Expr.compile(ast, makeEnv(e, 'static')); }
      catch (x) { errors.push(err(e.id, x.message || String(x), x.pos)); return; }
      var d = {};
      Expr.names(ast).forEach(function (nm) {
        var t = byId[nm];
        if (t && (t.type === 'flow' || t.type === 'aux')) {
          var dr = delayedRefs[e.id] && delayedRefs[e.id][nm];
          var onlyDelayed = dr && !directRef(ast, nm);
          if (!onlyDelayed) d[nm] = 1;
        }
      });
      deps[e.id] = d;
    });

    function directRef(ast, nm) {   // 名字是否在延迟函数的第一个参数之外出现
      var found = false;
      (function w(n, inside) {
        if (found) return;
        if (n.k === 'id') { if (n.name === nm && !inside) found = true; return; }
        if (n.k === 'bin') { w(n.a, inside); w(n.b, inside); }
        else if (n.k === 'un') w(n.a, inside);
        else if (n.k === 'call') {
          var st = Expr.STATEFUL[n.name];
          var k0 = n.name === 'delayfixed' && fixedK0(n);   // 延迟不足一步：输入是实时依赖
          n.args.forEach(function (a, i) { w(a, inside || (st && i === 0 && !k0)); });
        }
      })(ast, false);
      return found;
    }
    function fixedK0(n) {   // delayfixed 延迟不足一步时，输入是实时依赖
      try { var dv = Expr.compile(n.args[1], makeEnv({ id: '' }, 'static'))({ v: params, t: time.start, dt: dt, n: 0 }); return Math.round(dv / dt) < 1; }
      catch (x) { return false; }
    }

    // 存量初值
    var initFns = {};
    stocks.forEach(function (s) {
      var ast = parseOf(s, s.init == null ? '0' : s.init, '初值');
      if (!ast) return;
      try { initFns[s.id] = Expr.compile(ast, makeEnv(s, 'static')); }
      catch (x) { errors.push(err(s.id, '初值：' + (x.message || x), x.pos)); }
      if (s.from || s.to) { /* 存量不该有 from/to */ }
    });
    // 流量端点检查
    computed.forEach(function (e) {
      if (e.type !== 'flow') return;
      ['from', 'to'].forEach(function (k) {
        if (e[k] && !(byId[e[k]] && byId[e[k]].type === 'stock')) errors.push(err(e.id, '流量的 ' + k + ' 指向的不是存量：' + e[k]));
      });
    });

    // 拓扑排序（流量 / 辅助变量）
    var order = [], state = {};
    function visit(id, stack) {
      if (state[id] === 2) return;
      if (state[id] === 1) { errors.push(err(id, '方程互相引用形成死循环：' + stack.concat(id).join(' → ') + '（中间要隔一个存量或延迟）')); return; }
      state[id] = 1;
      Object.keys(deps[id] || {}).forEach(function (d) { visit(d, stack.concat(id)); });
      state[id] = 2;
      order.push(id);
    }
    computed.forEach(function (e) { if (fns[e.id]) visit(e.id, []); });

    var compiled = {
      ok: errors.length === 0, errors: errors, time: time, dt: dt, model: model, byId: byId, stocks: stocks, computed: computed,
      params: params, lookups: lookups, stateIds: stateIds, hidden: hidden, fixedSites: fixedSites, fns: fns, staticFns: staticFns,
      asts: asts, order: order, initFns: initFns, deps: deps, delayedRefs: delayedRefs
    };
    return compiled;
  }

  /* ---------------------------------------------------------------- run */
  function run(model, opts) {
    opts = opts || {};
    var c = opts.compiled && opts.compiled.model === model ? opts.compiled : compile(model, opts);
    if (!c.ok) return { ok: false, errors: c.errors, compiled: c };
    var time = c.time, dt = c.dt, start = +time.start, end = +time.end;
    var N = Math.max(1, Math.round((end - start) / dt));
    if (N > 400000) return { ok: false, errors: [err(null, '步数太多（' + N + '）：把 dt 调大或时长调短')], compiled: c };
    var stocks = c.stocks, hidden = c.hidden, nS = stocks.length, nH = hidden.length, nState = nS + nH;
    var ids = c.stateIds.concat(hidden.map(function (h) { return h.id; }));
    var ctx = { v: {}, t: start, dt: dt, n: 0 };
    Object.keys(c.params).forEach(function (k) { ctx.v[k] = c.params[k]; });
    var stateArr = new Float64Array(nState), deriv = new Float64Array(nState);
    var order = c.order, fns = c.fns;

    function loadState(arr) { for (var i = 0; i < nState; i++) ctx.v[ids[i]] = arr[i]; }
    function evalComputed() { for (var i = 0; i < order.length; i++) { var id = order[i]; ctx.v[id] = fns[id](ctx); } }
    function derivs(out) {
      for (var i = 0; i < nS; i++) out[i] = 0;
      var comp = c.computed;
      for (var j = 0; j < comp.length; j++) {
        var f = comp[j];
        if (f.type !== 'flow') continue;
        var val = ctx.v[f.id];
        if (f.from) out[stockIndex[f.from]] -= val;
        if (f.to) out[stockIndex[f.to]] += val;
      }
      for (var h = 0; h < nH; h++) out[nS + h] = hidden[h].deriv(ctx);
    }
    var stockIndex = {};
    stocks.forEach(function (s, i) { stockIndex[s.id] = i; });

    // 初值：先算存量初值；隐藏存量先置 0 跑一遍方程，再按输入值定初值；delayfixed 同理
    for (var i = 0; i < nS; i++) stateArr[i] = c.initFns[stocks[i].id] ? c.initFns[stocks[i].id](ctx) : 0;
    for (var h0 = 0; h0 < nH; h0++) stateArr[nS + h0] = 0;
    ctx.t = start; ctx.n = 0;
    c.fixedSites.forEach(function (s) { s.hist = new Float64Array(N + 1); s.init = 0; });
    loadState(stateArr);
    try { evalComputed(); } catch (x) { return { ok: false, errors: [err(null, '方程求值出错：' + (x.message || x))], compiled: c }; }
    for (var h1 = 0; h1 < nH; h1++) {
      var hh = hidden[h1];
      var x0 = hh.initFn ? hh.initFn(ctx) : hh.initX(ctx);
      if (hh.nStages) stateArr[nS + h1] = x0 * (hh.tauFn(ctx) / hh.nStages);
      else stateArr[nS + h1] = x0;
    }
    c.fixedSites.forEach(function (s) { s.init = s.initFn ? s.initFn(ctx) : s.xFn(ctx); });
    loadState(stateArr);

    // 记录
    var recIds = stocks.map(function (s) { return s.id; }).concat(c.computed.map(function (e) { return e.id; }));
    var series = {};
    recIds.forEach(function (id) { series[id] = new Float64Array(N + 1); });
    var t = new Float64Array(N + 1);
    var blowup = -1, rk4 = (time.method === 'rk4');
    var k1 = new Float64Array(nState), k2 = new Float64Array(nState), k3 = new Float64Array(nState), k4 = new Float64Array(nState);
    var tmp = new Float64Array(nState);

    function record(n) {
      t[n] = start + n * dt;
      for (var i = 0; i < recIds.length; i++) series[recIds[i]][n] = ctx.v[recIds[i]];
      var fs = c.fixedSites;
      for (var j = 0; j < fs.length; j++) fs[j].hist[n] = fs[j].xFn(ctx);
    }
    function clamp() {
      for (var i = 0; i < nS; i++) {
        var s = stocks[i], v = stateArr[i];
        if (s.min != null && v < +s.min) stateArr[i] = +s.min;
        if (s.max != null && v > +s.max) stateArr[i] = +s.max;
      }
    }
    function finite() {
      for (var i = 0; i < nState; i++) if (!isFinite(stateArr[i])) return false;
      return true;
    }

    try {
      for (var n = 0; n < N; n++) {
        ctx.t = start + n * dt; ctx.n = n;
        loadState(stateArr);
        evalComputed();
        record(n);
        derivs(k1);
        if (!rk4) {
          for (var i = 0; i < nState; i++) stateArr[i] += dt * k1[i];
        } else {
          for (i = 0; i < nState; i++) tmp[i] = stateArr[i] + 0.5 * dt * k1[i];
          ctx.t = start + n * dt + 0.5 * dt; loadState(tmp); evalComputed(); derivs(k2);
          for (i = 0; i < nState; i++) tmp[i] = stateArr[i] + 0.5 * dt * k2[i];
          loadState(tmp); evalComputed(); derivs(k3);
          for (i = 0; i < nState; i++) tmp[i] = stateArr[i] + dt * k3[i];
          ctx.t = start + (n + 1) * dt; loadState(tmp); evalComputed(); derivs(k4);
          for (i = 0; i < nState; i++) stateArr[i] += dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
        }
        clamp();
        if (!finite()) { blowup = n + 1; break; }
      }
      if (blowup < 0) {
        ctx.t = start + N * dt; ctx.n = N;
        loadState(stateArr); evalComputed(); record(N);
      } else {
        for (var m = blowup; m <= N; m++) { t[m] = start + m * dt; recIds.forEach(function (id) { series[id][m] = NaN; }); }
      }
    } catch (x) {
      return { ok: false, errors: [err(null, '仿真出错：' + (x.message || x))], compiled: c };
    }
    var errs = [];
    if (blowup >= 0) errs.push(err(null, '第 ' + (start + blowup * dt).toPrecision(4) + ' 时刻数值发散（变成无穷大）：把 dt 调小，或检查方程'));
    return { ok: true, t: t, series: series, n: N, dt: dt, start: start, end: end, method: time.method, blowup: blowup, errors: errs, compiled: c };
  }

  /* ---------------------------------------------------------------- validate */
  function validate(model) {
    var c = compile(model);
    return c.errors;
  }

  /* ---------------------------------------------------------------- derive causal graph */
  function derive(model, opts) {
    opts = opts || {};
    var c = opts.compiled || compile(model, opts);
    var values = opts.values || null;
    var ctx = { v: {}, t: c.time.start, dt: c.dt, n: 0 };
    Object.keys(c.params).forEach(function (k) { ctx.v[k] = c.params[k]; });
    var nodeTypes = {};
    c.stocks.forEach(function (s) { nodeTypes[s.id] = 'stock'; });
    c.computed.forEach(function (e) { nodeTypes[e.id] = e.type; });
    // 当前值：优先用传入的（例如某一时刻的仿真值），否则用初值 + 方程
    if (values) Object.keys(values).forEach(function (k) { ctx.v[k] = values[k]; });
    else {
      c.stocks.forEach(function (s) { ctx.v[s.id] = c.initFns[s.id] ? c.initFns[s.id](ctx) : 0; });
      c.order.forEach(function (id) { try { ctx.v[id] = c.staticFns[id](ctx); } catch (x) { ctx.v[id] = 0; } });
    }
    var edges = [];
    c.computed.forEach(function (e) {
      var f = c.staticFns[e.id], ast = c.asts[e.id];
      if (!f || !ast) return;
      Expr.names(ast).forEach(function (nm) {
        if (!nodeTypes[nm]) return;
        var v0 = ctx.v[nm], h = Math.max(1e-6, Math.abs(v0) * 1e-6), sign = 0;
        try {
          ctx.v[nm] = v0 + h; var up = f(ctx);
          ctx.v[nm] = v0 - h; var dn = f(ctx);
          ctx.v[nm] = v0;
          var d = up - dn;
          if (isFinite(d)) sign = d > 1e-12 ? 1 : d < -1e-12 ? -1 : 0;
          if (sign === 0) {   // 可能卡在 max(0,·) 一类的平坦段：换个大一点的扰动再试
            var H = Math.max(0.1, Math.abs(v0) * 0.1);
            ctx.v[nm] = v0 + H; up = f(ctx); ctx.v[nm] = v0 - H; dn = f(ctx); ctx.v[nm] = v0;
            d = up - dn; if (isFinite(d)) sign = d > 1e-9 ? 1 : d < -1e-9 ? -1 : 0;
          }
        } catch (x) { ctx.v[nm] = v0; sign = 0; }
        var delayed = !!(c.delayedRefs[e.id] && c.delayedRefs[e.id][nm]);
        edges.push({ from: nm, to: e.id, sign: sign, delay: delayed });
      });
      if (e.type === 'flow') {
        if (e.from) edges.push({ from: e.id, to: e.from, sign: -1, delay: false });
        if (e.to) edges.push({ from: e.id, to: e.to, sign: 1, delay: false });
      }
    });
    var nodes = Object.keys(nodeTypes).map(function (id) { return { id: id, name: (c.byId[id] && c.byId[id].name) || id, type: nodeTypes[id] }; });
    return { nodes: nodes, edges: edges };
  }

  root.SDEngine = { compile: compile, run: run, validate: validate, derive: derive, lookupFn: lookupFn, RESERVED: RESERVED };
})(typeof window !== 'undefined' ? window : this);
