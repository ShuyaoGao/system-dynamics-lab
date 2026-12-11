/* 因果回路图（CLD）编辑器 + 「推一下」转圈动画。
 *
 *   var ed = CLD.create(canvas, { onChange(), onSelect(sel), onPush(nodeId) })
 *   ed.setModel(cld)                 cld = {nodes:[{id, name, x, y}], edges:[{from, to, sign, delay}]}
 *   ed.setTool('select'|'node'|'link'|'delete')
 *   ed.push(nodeId, amount)          给节点一个冲击，信号沿回路传播（动画由 ed.tick(dt) 推进）
 *   ed.tick(dtSec) -> bool           推进动画一步；返回是否还在动
 *   ed.reset()                       清零
 *   ed.loops() / ed.highlight(i)     闭合回路列表（Loops.find）/ 高亮第 i 条
 *   ed.addNode(name, x, y) / ed.removeSelected() / ed.toggleSign() / ed.toggleDelay() / ed.rename(name)
 *   ed.gain                          回路强度（0.3–2，默认 1）
 *   CLD.simulate(cld, nodeId, seconds, opts) -> 该节点随时间的值（给测试用，不画图）
 *
 * 动画里的「信号」是一个小的线性动力系统：每个节点 x_i，
 *   dx_i/dt = −λ·x_i + g·Σ_j sign_ji · sat(x_j(t − τ_ji))，   sat(x) = 3·tanh(x/3)
 * 普通边 τ = 0.5 s，带延迟标记的边 τ = 2 s。于是：增强回路（负号偶数）g > λ 时越转越大（直到饱和），
 * 调节回路回到原位（带轻微过冲），调节回路里加延迟就会振荡。节点随 x_i 的大小脉动、变色。
 */
(function (root) {
  'use strict';
  function TC(c) { return root.Theme ? root.Theme.c(c) : c; }
  var SV = root.StageView, Loops = root.Loops;
  var H = 1 / 60, TAU_N = 0.5, TAU_D = 2.0, LAMBDA = 0.8, HIST = Math.ceil(TAU_D / H) + 4;
  var NODE_H = 36, FONT = 15;

  function sat(x) { return 3 * Math.tanh(x / 3); }

  function makeState(cld) {
    var n = cld.nodes.length, idx = {};
    cld.nodes.forEach(function (nd, i) { idx[nd.id] = i; });
    return { x: new Float64Array(n), hist: cld.nodes.map(function () { var a = new Float64Array(HIST); return a; }), hp: 0, idx: idx, active: false, t: 0,
             dots: cld.edges.map(function () { return []; }), emit: cld.edges.map(function () { return 0; }) };
  }

  /* 一步动力学（纯函数部分，测试和动画共用） */
  function stepDynamics(cld, st, gain) {
    var n = cld.nodes.length, dx = new Float64Array(n);
    for (var i = 0; i < n; i++) dx[i] = -LAMBDA * st.x[i];
    for (var e = 0; e < cld.edges.length; e++) {
      var ed = cld.edges[e], j = st.idx[ed.from], k = st.idx[ed.to];
      if (j == null || k == null || !ed.sign) continue;
      var back = Math.round((ed.delay ? TAU_D : TAU_N) / H);
      var xj = st.hist[j][(st.hp - back + HIST * 4) % HIST];
      dx[k] += gain * ed.sign * sat(xj);
    }
    var maxAbs = 0;
    for (i = 0; i < n; i++) { st.x[i] += H * dx[i]; if (Math.abs(st.x[i]) > maxAbs) maxAbs = Math.abs(st.x[i]); }
    st.hp = (st.hp + 1) % HIST;
    for (i = 0; i < n; i++) st.hist[i][st.hp] = st.x[i];
    st.t += H;
    return maxAbs;
  }

  function simulate(cld, nodeId, seconds, opts) {
    opts = opts || {};
    var st = makeState(cld), out = [], every = Math.round((opts.every || 0.25) / H), gain = opts.gain || 1.0;
    var i0 = st.idx[nodeId];
    st.x[i0] += (opts.amount || 1); st.hist[i0][st.hp] = st.x[i0];
    var steps = Math.round(seconds / H);
    for (var s = 0; s <= steps; s++) { if (s % every === 0) out.push(st.x[i0]); stepDynamics(cld, st, gain); }
    return out;
  }

  function create(canvas, h) {
    h = h || {};
    var cld = { nodes: [], edges: [] }, st = makeState(cld), loopsCache = null, hiLoop = null;
    var tool = 'select', sel = null, linkFrom = null, hover = null, dragNode = null, measureCtx = canvas.getContext('2d');
    var self = { gain: 1.0, cld: cld };

    function nodeById(id) { for (var i = 0; i < cld.nodes.length; i++) if (cld.nodes[i].id === id) return cld.nodes[i]; return null; }
    function nodeW(nd) {
      measureCtx.font = 'bold ' + FONT + 'px ' + SV.FONT;
      return Math.max(60, measureCtx.measureText(nd.name || nd.id).width + 26);
    }
    function nodeScale(i) { var v = st.x[i] || 0; return 1 + 0.35 * Math.abs(Math.tanh(v)); }
    function edgeGeom(ed) {
      var a = nodeById(ed.from), b = nodeById(ed.to); if (!a || !b) return null;
      var ia = st.idx[a.id], ib = st.idx[b.id];
      if (a === b) {   // 自环：画在节点上方
        var w = nodeW(a) / 2, c = { x: a.x, y: a.y - NODE_H - 30 };
        return { p0: { x: a.x - w * 0.5, y: a.y - NODE_H / 2 }, p1: { x: a.x + w * 0.5, y: a.y - NODE_H / 2 }, c: c, self: true };
      }
      var dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      // 弯曲量：相反方向也有边时弯得更明显，这样 A→B 和 B→A 不重叠
      var opposite = cld.edges.some(function (o) { return o.from === ed.to && o.to === ed.from; });
      var bend = (opposite ? 0.22 : 0.10) * L, nx = -uy, ny = ux;
      var c = { x: (a.x + b.x) / 2 + nx * bend, y: (a.y + b.y) / 2 + ny * bend };
      // 起止点：从节点边框出发 / 到边框结束（按椭圆近似）
      function border(nd, i, toward) {
        var w = nodeW(nd) * nodeScale(i) / 2, hh = NODE_H * nodeScale(i) / 2;
        var vx = toward.x - nd.x, vy = toward.y - nd.y, l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l;
        var r = 1 / Math.sqrt((vx * vx) / (w * w) + (vy * vy) / (hh * hh));
        return { x: nd.x + vx * (r + 3), y: nd.y + vy * (r + 3) };
      }
      return { p0: border(a, ia, c), p1: border(b, ib, c), c: c, self: false };
    }
    function bez(g, t) {
      var mt = 1 - t;
      return { x: mt * mt * g.p0.x + 2 * mt * t * g.c.x + t * t * g.p1.x, y: mt * mt * g.p0.y + 2 * mt * t * g.c.y + t * t * g.p1.y };
    }
    function bezTan(g, t) { return { x: 2 * (1 - t) * (g.c.x - g.p0.x) + 2 * t * (g.p1.x - g.c.x), y: 2 * (1 - t) * (g.c.y - g.p0.y) + 2 * t * (g.p1.y - g.c.y) }; }

    function hitNode(p) {
      for (var i = cld.nodes.length - 1; i >= 0; i--) {
        var nd = cld.nodes[i], w = nodeW(nd) * nodeScale(i) / 2 + 4, hh = NODE_H * nodeScale(i) / 2 + 4;
        if (Math.abs(p.x - nd.x) <= w && Math.abs(p.y - nd.y) <= hh) return nd;
      }
      return null;
    }
    function hitEdge(p) {
      var best = null, bd = 12;
      cld.edges.forEach(function (ed, i) {
        var g = edgeGeom(ed); if (!g) return;
        for (var t = 0; t <= 1; t += 0.05) { var q = bez(g, t), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = i; } }
      });
      return best;
    }

    function invalidate() { loopsCache = null; hiLoop = null; }
    function changed() { invalidate(); if (h.onChange) h.onChange(); }
    function select(s) { sel = s; if (h.onSelect) h.onSelect(sel); }

    self.loops = function () {
      if (!loopsCache) loopsCache = Loops.find(cld.nodes.map(function (n) { return n.id; }), cld.edges, 100);
      return loopsCache;
    };
    self.highlight = function (i) { hiLoop = i == null ? null : i; view.render(); };
    self.highlighted = function () { return hiLoop; };

    /* ------------------------------------------------------------ 绘制 */
    function draw(ctx) {
      var loops = self.loops();
      var hiEdges = {};
      if (hiLoop != null && loops[hiLoop]) loops[hiLoop].edges.forEach(function (ei) { hiEdges[ei] = 1; });
      ctx.lineCap = 'round';
      // 边
      cld.edges.forEach(function (ed, ei) {
        var g = edgeGeom(ed); if (!g) return;
        var hi = hiEdges[ei], isSel = sel && sel.type === 'edge' && sel.index === ei;
        ctx.strokeStyle = hi ? TC('#ffd54f') : isSel ? TC('#ffffff') : ed.sign < 0 ? TC('#7fb3ff') : ed.sign > 0 ? TC('#ffb199') : TC('#8b98a8');
        ctx.lineWidth = hi || isSel ? 3.5 : 2.2;
        ctx.setLineDash(ed.sign ? [] : [4, 4]);
        ctx.beginPath(); ctx.moveTo(g.p0.x, g.p0.y); ctx.quadraticCurveTo(g.c.x, g.c.y, g.p1.x, g.p1.y); ctx.stroke(); ctx.setLineDash([]);
        var tn = bezTan(g, 1), ang = Math.atan2(tn.y, tn.x);
        SV.arrowHead(ctx, g.p1.x, g.p1.y, ang, 12, ctx.strokeStyle);
        // 符号
        var q = bez(g, 0.82), t2 = bezTan(g, 0.82), tl = Math.hypot(t2.x, t2.y) || 1, nx = -t2.y / tl, ny = t2.x / tl;
        var side = g.self ? -1 : 1;
        var sx = q.x + nx * 14 * side, sy = q.y + ny * 14 * side;
        ctx.font = 'bold 16px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = TC('#0b1016'); ctx.beginPath(); ctx.arc(sx, sy, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ed.sign < 0 ? TC('#7fb3ff') : ed.sign > 0 ? TC('#ffb199') : TC('#8b98a8');
        ctx.fillText(ed.sign < 0 ? '−' : ed.sign > 0 ? '+' : '?', sx, sy + 0.5);
        // 延迟标记 ||
        if (ed.delay) {
          var m = bez(g, 0.5), tm = bezTan(g, 0.5), ml = Math.hypot(tm.x, tm.y) || 1, mx = -tm.y / ml, my = tm.x / ml;
          ctx.strokeStyle = TC('#ffffff'); ctx.lineWidth = 2.5;
          [-4, 4].forEach(function (off) {
            var ox = m.x + tm.x / ml * off, oy = m.y + tm.y / ml * off;
            ctx.beginPath(); ctx.moveTo(ox - mx * 8, oy - my * 8); ctx.lineTo(ox + mx * 8, oy + my * 8); ctx.stroke();
          });
        }
        // 信号点
        st.dots[ei].forEach(function (d) {
          var pt = bez(g, d.pos);
          ctx.globalAlpha = Math.min(1, 0.35 + d.amp);
          ctx.fillStyle = d.sign < 0 ? TC('#4fc3f7') : TC('#ff6b6b');
          ctx.beginPath(); ctx.arc(pt.x, pt.y, 5 + 3 * Math.min(1, d.amp), 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        });
      });
      // 正在连线的预览
      if (linkFrom && hover) { var a = nodeById(linkFrom); if (a) { ctx.strokeStyle = TC('#ffd54f'); ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(hover.x, hover.y); ctx.stroke(); ctx.setLineDash([]); } }
      // 回路标签
      loops.forEach(function (lp, i) {
        var cx = 0, cy = 0, n = 0;
        lp.nodes.forEach(function (id) { var nd = nodeById(id); if (nd) { cx += nd.x; cy += nd.y; n++; } });
        if (n < 2) { var nd0 = nodeById(lp.nodes[0]); if (!nd0) return; cx = nd0.x; cy = nd0.y - NODE_H - 30; n = 1; } else { cx /= n; cy /= n; }
        if (n === 2) { var a2 = nodeById(lp.nodes[0]), b2 = nodeById(lp.nodes[1]); if (a2 && b2) { var dx = b2.x - a2.x, dy = b2.y - a2.y, L = Math.hypot(dx, dy) || 1; cx += -dy / L * 0; cy += dx / L * 0; } }
        var r = hiLoop === i ? 19 : 15;
        ctx.fillStyle = hiLoop === i ? TC('#ffd54f') : lp.sign > 0 ? 'rgba(255,138,101,.18)' : lp.sign < 0 ? 'rgba(79,195,247,.18)' : 'rgba(139,152,168,.2)';
        ctx.strokeStyle = lp.sign > 0 ? TC('#ff8a65') : lp.sign < 0 ? TC('#4fc3f7') : TC('#8b98a8'); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // 环形箭头
        ctx.beginPath(); ctx.arc(cx, cy, r + 5, -Math.PI * 0.2, Math.PI * 1.3); ctx.stroke();
        var ea = Math.PI * 1.3; SV.arrowHead(ctx, cx + (r + 5) * Math.cos(ea), cy + (r + 5) * Math.sin(ea), ea + Math.PI / 2, 7, ctx.strokeStyle);
        ctx.fillStyle = hiLoop === i ? TC('#1a1400') : ctx.strokeStyle; ctx.font = 'bold 13px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(lp.label, cx, cy + 0.5);
      });
      // 节点
      cld.nodes.forEach(function (nd, i) {
        var s = nodeScale(i), w = nodeW(nd) * s, hh = NODE_H * s, v = Math.tanh(st.x[i] || 0);
        var isSel = sel && sel.type === 'node' && sel.id === nd.id, isLink = linkFrom === nd.id;
        var lt = root.Theme && root.Theme.get() === 'light';
        var base = lt ? [233, 238, 245] : [30, 40, 56], pos = lt ? [255, 150, 130] : [230, 80, 70], neg = lt ? [120, 185, 255] : [40, 130, 230];
        var col = v >= 0 ? pos : neg, k = Math.abs(v);
        var rgb = base.map(function (b, j) { return Math.round(b + (col[j] - b) * k); });
        ctx.fillStyle = 'rgb(' + rgb.join(',') + ')';
        ctx.strokeStyle = isSel || isLink ? TC('#ffd54f') : TC('#5c6f8a'); ctx.lineWidth = isSel || isLink ? 3 : 1.5;
        SV.roundRect(ctx, nd.x - w / 2, nd.y - hh / 2, w, hh, hh / 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = TC('#eef3f8'); ctx.font = 'bold ' + Math.round(FONT * (0.9 + 0.1 * s)) + 'px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(nd.name || nd.id, nd.x, nd.y + 1);
        if (k > 0.03) {   // 当前信号值
          ctx.font = '11px ' + SV.FONT; ctx.fillStyle = v >= 0 ? TC('#ffb3a7') : TC('#9ad5ff');
          ctx.fillText((st.x[i] >= 0 ? '+' : '') + st.x[i].toFixed(2), nd.x, nd.y + hh / 2 + 10);
        }
      });
      if (!cld.nodes.length) {
        ctx.fillStyle = TC('#8b98a8'); ctx.font = '16px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('空白回路图：点「加变量」放第一个变量，再用「连线」把它们连成圈', SV.VW / 2, SV.VH / 2);
      }
    }

    /* ------------------------------------------------------------ 交互 */
    var view = SV.create(canvas, {
      draw: draw,
      onDown: function (p) {
        var nd = hitNode(p);
        if (tool === 'select' && nd) { dragNode = nd; select({ type: 'node', id: nd.id }); view.render(); return true; }
        if (tool === 'link' && nd) { linkFrom = nd.id; hover = p; view.render(); return true; }
        return false;
      },
      onDrag: function (p, dp) {
        if (dragNode) { dragNode.x = Math.round(p.x); dragNode.y = Math.round(p.y); view.render(); }
        else if (linkFrom) { hover = p; view.render(); }
      },
      onUp: function (p) {
        if (dragNode) { dragNode = null; if (h.onChange) h.onChange(); }
        if (linkFrom) { var nd = hitNode(p); if (nd) self.addEdge(linkFrom, nd.id); linkFrom = null; hover = null; view.render(); }
      },
      onTap: function (p) {
        var nd = hitNode(p), ei = nd ? null : hitEdge(p);
        if (tool === 'node') { if (!nd) { self.addNode(null, p.x, p.y); } else select({ type: 'node', id: nd.id }); return; }
        if (tool === 'delete') { if (nd) self.removeNode(nd.id); else if (ei != null) self.removeEdge(ei); return; }
        if (tool === 'link') {
          if (nd) { if (!linkFrom) { linkFrom = nd.id; hover = p; } else { self.addEdge(linkFrom, nd.id); linkFrom = null; hover = null; } view.render(); }
          else { linkFrom = null; hover = null; view.render(); }
          return;
        }
        if (nd) select({ type: 'node', id: nd.id });
        else if (ei != null) select({ type: 'edge', index: ei });
        else select(null);
        view.render();
      },
      onDblTap: function (p) {
        var nd = hitNode(p), ei = nd ? null : hitEdge(p);
        if (nd) { self.push(nd.id, 1); return; }
        if (ei != null) { select({ type: 'edge', index: ei }); self.toggleSign(); }
      },
      onLongPress: function (p) { var nd = hitNode(p); if (nd) { select({ type: 'node', id: nd.id }); self.push(nd.id, 1); } },
      onMove: function (p) { if (linkFrom) { hover = p; view.render(); } }
    });
    self.view = view;

    /* ------------------------------------------------------------ 编辑 */
    function newId(base) { var id = base, k = 2; while (nodeById(id)) id = base + k++; return id; }
    self.setModel = function (c) {
      cld = c; cld.nodes = cld.nodes || []; cld.edges = cld.edges || [];
      cld.edges.forEach(function (e) { if (e.sign == null) e.sign = 1; e.delay = !!e.delay; });
      self.cld = cld; st = makeState(cld); invalidate(); sel = null; linkFrom = null; view.render();
    };
    self.addNode = function (name, x, y) {
      var nm = name || ('变量' + (cld.nodes.length + 1));
      var nd = { id: newId(nm), name: nm, x: Math.round(x == null ? SV.VW / 2 + (Math.random() - 0.5) * 200 : x), y: Math.round(y == null ? SV.VH / 2 + (Math.random() - 0.5) * 160 : y) };
      cld.nodes.push(nd); st = makeState(cld); changed(); select({ type: 'node', id: nd.id }); view.render(); return nd;
    };
    self.addEdge = function (from, to, sign, delay) {
      if (cld.edges.some(function (e) { return e.from === from && e.to === to; })) { select({ type: 'edge', index: cld.edges.findIndex(function (e) { return e.from === from && e.to === to; }) }); return null; }
      var e = { from: from, to: to, sign: sign == null ? 1 : sign, delay: !!delay };
      cld.edges.push(e); st = makeState(cld); changed(); select({ type: 'edge', index: cld.edges.length - 1 }); view.render(); return e;
    };
    self.removeNode = function (id) {
      cld.nodes = cld.nodes.filter(function (n) { return n.id !== id; });
      cld.edges = cld.edges.filter(function (e) { return e.from !== id && e.to !== id; });
      cld.nodes.length ? 0 : 0; st = makeState(cld); changed(); select(null); view.render();
    };
    self.removeEdge = function (i) { cld.edges.splice(i, 1); st = makeState(cld); changed(); select(null); view.render(); };
    self.removeSelected = function () { if (!sel) return; if (sel.type === 'node') self.removeNode(sel.id); else self.removeEdge(sel.index); };
    self.toggleSign = function () { if (!sel || sel.type !== 'edge') return; var e = cld.edges[sel.index]; e.sign = e.sign > 0 ? -1 : 1; changed(); view.render(); };
    self.toggleDelay = function () { if (!sel || sel.type !== 'edge') return; var e = cld.edges[sel.index]; e.delay = !e.delay; changed(); view.render(); };
    self.rename = function (name) {
      if (!sel || sel.type !== 'node' || !name) return;
      var nd = nodeById(sel.id); if (!nd) return;
      var old = nd.id, nid = name;
      if (nid !== old && nodeById(nid)) nid = newId(name);
      nd.name = name; nd.id = nid;
      cld.edges.forEach(function (e) { if (e.from === old) e.from = nid; if (e.to === old) e.to = nid; });
      st = makeState(cld); sel = { type: 'node', id: nid }; changed(); view.render();
    };
    self.setTool = function (t) { tool = t; linkFrom = null; hover = null; if (t !== 'select') select(null); view.render(); };
    self.tool = function () { return tool; };
    self.selected = function () { return sel; };
    self.select = function (s) { select(s); view.render(); };
    self.nodeById = nodeById;

    /* ------------------------------------------------------------ 动画 */
    self.push = function (id, amount) {
      var i = st.idx[id]; if (i == null) return false;
      st.x[i] += (amount == null ? 1 : amount); st.hist[i][st.hp] = st.x[i]; st.active = true;
      if (h.onPush) h.onPush(id);
      view.render(); return true;
    };
    self.reset = function () { st = makeState(cld); view.render(); };
    self.active = function () { return st.active; };
    self.tick = function (dtSec) {
      if (!st.active) return false;
      var steps = Math.max(1, Math.min(4, Math.round((dtSec || H) / H))), maxAbs = 0;
      for (var s = 0; s < steps; s++) {
        maxAbs = stepDynamics(cld, st, self.gain);
        // 信号点：按边发射
        cld.edges.forEach(function (ed, ei) {
          var j = st.idx[ed.from]; if (j == null) return;
          var tau = ed.delay ? TAU_D : TAU_N, v = sat(st.x[j]);
          st.emit[ei] += H;
          if (Math.abs(v) > 0.04 && st.emit[ei] >= 0.22) { st.emit[ei] = 0; st.dots[ei].push({ pos: 0, sign: ed.sign * (v >= 0 ? 1 : -1), amp: Math.min(1, Math.abs(v)) }); }
          st.dots[ei] = st.dots[ei].filter(function (d) { d.pos += H / tau; return d.pos < 1; });
        });
      }
      var anyDots = st.dots.some(function (a) { return a.length; });
      if (maxAbs < 0.005 && !anyDots) { st.active = false; for (var i = 0; i < st.x.length; i++) st.x[i] = 0; }
      if (st.t > 90) st.active = false;   // 最长转 90 秒
      view.render();
      return st.active;
    };
    self.values = function () { var o = {}; cld.nodes.forEach(function (n, i) { o[n.id] = st.x[i]; }); return o; };
    self.render = function () { view.render(); };
    self.fit = function () { view.fit(); };
    self.destroy = function () { view.destroy(); };
    return self;
  }

  root.CLD = { create: create, simulate: simulate, H: H, TAU_N: TAU_N, TAU_D: TAU_D, LAMBDA: LAMBDA };
})(typeof window !== 'undefined' ? window : this);
