/* Node harness for the pytest files: loads the page's own scripts (play/js/expr.js, engine.js, loops.js, models.js)
 * into a sandbox (no copies, no browser) and answers JSON requests.
 *
 *   node tests/js/run_parity.js <request.json> <out.json>
 *
 * request = { runs: [{model: id, params: {}, time: {dt, end, method}}...],   -> runs: [{t, series:{id:[...]}, errors}]
 *             exprs: [{src, vars:{}, t, dt}...],                               -> exprs: [{value} | {error}]
 *             loops: [{nodes:[...], edges:[...]}...],                           -> loops: [[{nodes, sign, minus, label}]]
 *             derive: [{model: id, params}],                                   -> derive: [{nodes, edges}]
 *             list: true,                                                      -> list: [...]
 *             full: true, catalog: true }                                       -> full: [model...], catalog: {catalog, notes}
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '..', '..');
var ctx = { console: console, Math: Math, JSON: JSON };
ctx.window = ctx;
vm.createContext(ctx);
['play/js/expr.js', 'play/js/engine.js', 'play/js/loops.js', 'play/js/models.js', 'play/js/lecture.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
});
var req = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
var out = {};
function arr(a) { return Array.prototype.slice.call(a); }

if (req.runs) {
  out.runs = req.runs.map(function (r) {
    var model = r.model && typeof r.model === 'object' ? r.model : ctx.SDModels.get(r.model);
    if (!model) return { error: 'no such model ' + r.model };
    if (r.time) Object.assign(model.time, r.time);
    var t0 = Date.now();
    var res = ctx.SDEngine.run(model, { params: r.params || {} });
    if (!res.ok) return { error: JSON.stringify(res.errors) };
    var series = {};
    Object.keys(res.series).forEach(function (k) { if (!r.only || r.only.indexOf(k) >= 0) series[k] = arr(res.series[k]); });
    return { t: arr(res.t), series: series, errors: res.errors, ms: Date.now() - t0, n: res.n, dt: res.dt, method: res.method };
  });
}
if (req.exprs) {
  out.exprs = req.exprs.map(function (e) {
    try {
      var ast = ctx.Expr.parse(e.src);
      var vars = e.vars || {};
      var fn = ctx.Expr.compile(ast, { get: function (name) { return name in vars ? function (c) { return c.v[name]; } : undefined; } });
      return { value: fn({ v: vars, t: e.t == null ? 0 : e.t, dt: e.dt == null ? 1 : e.dt, n: 0 }), names: ctx.Expr.names(ast), text: ctx.Expr.format(ast) };
    } catch (x) { return { error: x.message || String(x), pos: x.pos }; }
  });
}
if (req.loops) {
  out.loops = req.loops.map(function (g) {
    return ctx.Loops.find(g.nodes, g.edges).map(function (c) { return { nodes: c.nodes, sign: c.sign, minus: c.minus, delays: c.delays, label: c.label }; });
  });
}
if (req.derive) {
  out.derive = req.derive.map(function (r) {
    var model = ctx.SDModels.get(r.model);
    var g = ctx.SDEngine.derive(model, { params: r.params || {} });
    var loops = ctx.Loops.find(g.nodes.map(function (n) { return n.id; }), g.edges);
    return { nodes: g.nodes, edges: g.edges, loops: loops.map(function (c) { return { nodes: c.nodes, sign: c.sign, label: c.label }; }) };
  });
}
if (req.list) out.list = ctx.SDModels.list();
if (req.specs) out.specs = ctx.SDModels.all.map(function (m) { return { id: m.id, name: m.name, time: m.time, presets: m.presets || [], elements: m.elements.map(function (e) { return { id: e.id, type: e.type, value: e.value }; }) }; });
if (req.full) out.full = ctx.SDModels.all.map(function (m) { return ctx.SDModels.get(m.id); });      // editable copies, as the page loads them
if (req.catalog) out.catalog = { catalog: ctx.SDModels.catalog || [], notes: ctx.SDModels.notes || [] };
fs.writeFileSync(process.argv[3], JSON.stringify(out));
