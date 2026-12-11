/* 存量流量图（SFD）编辑器：存量（方框）、流量（阀门 + 云）、辅助变量（圆）、参数（小药丸）、常数、查表。
 * 连接线（谁出现在谁的方程里）由方程自动推出，不用手连。
 *
 *   var ed = SFD.create(canvas, { onChange(), onSelect(id|null), onFlowPick(stage) })
 *   ed.setModel(model); ed.setValues(valuesById | null); ed.setErrors({id: msg}); ed.setHighlight([ids])
 *   ed.setTool('select'|'stock'|'aux'|'param'|'flow'|'delete'); ed.addElement(type, x, y); ed.remove(id)
 *   ed.select(id); ed.selected(); ed.render(); ed.fit(); ed.destroy()
 */
(function (root) {
  'use strict';
  function TC(c) { return root.Theme ? root.Theme.c(c) : c; }
  var SV = root.StageView, Expr = root.Expr;
  var STOCK_W = 128, STOCK_H = 56, AUX_R = 17, VALVE_R = 14, MONO = 'Consolas, Menlo, "SF Mono", monospace';
  var GHOST = { stock: 1, aux: 1, param: 1, lookup: 1 };
  var PAL = {
    dark: { hint: '#8a94a8', pipe: '#4a5b86', pipeIn: '#111724', cloud: '#161c2b', cloudS: '#56678f', link: 'rgba(140,155,255,.55)', linkP: 'rgba(217,166,58,.34)', hi: '#ffc857', sel: '#ffffff', err: '#ff6b6b',
            stockA: '#27325f', stockB: '#1a2242', stockS: '#8493ff', text: '#f1f3fa', sub: '#c7cedc', val: '#ffc857',
            valve: '#10212b', valveS: '#3ad6c2', aux: '#11202f', auxS: '#52c7f2', par: '#2b2412', parS: '#d9a63a', parT: '#ffe2a0', fix: '#161c28', fixS: '#3a4560', fixT: '#8a94a8',
            look: '#13261f', lookS: '#4fd39a', lookT: '#bfead3', shadow: 'rgba(0,0,0,.5)', hiFill: '#3d3312' },
    light: { hint: '#667085', pipe: '#9aa8c7', pipeIn: '#ffffff', cloud: '#f1f4f9', cloudS: '#9aa8c7', link: 'rgba(71,85,224,.5)', linkP: 'rgba(176,111,0,.38)', hi: '#e08a00', sel: '#1b2333', err: '#d32f2f',
             stockA: '#eef0ff', stockB: '#dfe3ff', stockS: '#4755e0', text: '#1b2333', sub: '#3b4558', val: '#b45f00',
             valve: '#e6fbf7', valveS: '#0e9f8e', aux: '#e9f6fd', auxS: '#0b84c4', par: '#fff6df', parS: '#c98a10', parT: '#7a5200', fix: '#f1f3f7', fixS: '#b9c2d0', fixT: '#667085',
             look: '#e7f8ef', lookS: '#1b8a52', lookT: '#14663c', shadow: 'rgba(30,40,80,.16)', hiFill: '#fff0c2' }
  };

  function create(canvas, h) {
    h = h || {};
    var model = { elements: [] }, values = null, errors = {}, hi = {}, tool = 'select', sel = null, dragEl = null, flowPick = null, hover = null;
    var measureCtx = canvas.getContext('2d');
    var self = {};

    function els() { return model.elements || []; }
    function byId(id) { for (var i = 0; i < els().length; i++) if (els()[i].id === id) return els()[i]; return null; }
    function label(e) { return e.name || e.id; }
    function fmt(v) { return root.Charts ? root.Charts.fmt(v) : String(v); }
    function refsOf(e) {
      var out = [];
      if (e.type !== 'flow' && e.type !== 'aux') return out;
      try { Expr.names(Expr.parse(e.eq)).forEach(function (nm) { var t = byId(nm); if (t && t !== e) out.push(t); }); } catch (x) { /* 方程有错时不画连线 */ }
      return out;
    }
    function textW(s, font) { measureCtx.font = font; return measureCtx.measureText(s).width; }
    function box(e) {   // 命中区域（虚拟坐标）
      if (e.type === 'stock') return { x: e.x - STOCK_W / 2, y: e.y - STOCK_H / 2, w: STOCK_W, h: STOCK_H };
      if (e.type === 'flow') return { x: e.x - VALVE_R - 2, y: e.y - VALVE_R - 2, w: VALVE_R * 2 + 4, h: VALVE_R * 2 + 4 };
      if (e.type === 'aux') return { x: e.x - AUX_R - 4, y: e.y - AUX_R - 4, w: AUX_R * 2 + 8, h: AUX_R * 2 + 8 };
      var w = Math.max(50, textW(label(e), '12px ' + SV.FONT) + 18);
      return { x: e.x - w / 2, y: e.y - 13, w: w, h: 26 };
    }
    function anchor(e, toward) {   // 从元素边框出发的点
      var b = box(e), cx = e.x, cy = e.y, vx = toward.x - cx, vy = toward.y - cy, l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l;
      if (e.type === 'aux') return { x: cx + vx * (AUX_R + 2), y: cy + vy * (AUX_R + 2) };
      if (e.type === 'flow') return { x: cx + vx * (VALVE_R + 2), y: cy + vy * (VALVE_R + 2) };
      var hw = b.w / 2, hh = b.h / 2, r = Math.min(Math.abs(hw / (vx || 1e-9)), Math.abs(hh / (vy || 1e-9)));
      return { x: cx + vx * (r + 2), y: cy + vy * (r + 2) };
    }
    function hit(p) {
      var list = els();
      for (var i = list.length - 1; i >= 0; i--) {
        var e = list[i]; if (e.x == null) continue;
        var b = box(e);
        if (p.x >= b.x - 3 && p.x <= b.x + b.w + 3 && p.y >= b.y - 3 && p.y <= b.y + b.h + 3) return e;
      }
      return null;
    }
    function cloudPoint(flow, other) {   // 云的位置：从阀门沿着远离另一端的方向
      var vx = flow.x - other.x, vy = flow.y - other.y, l = Math.hypot(vx, vy);
      if (l < 1) { vx = 1; vy = 0; l = 1; }
      return { x: flow.x + vx / l * 80, y: flow.y + vy / l * 80 };
    }
    function flowEnds(f) {
      var a = f.from && byId(f.from), b = f.to && byId(f.to);
      var pa = a ? { x: a.x, y: a.y } : null, pb = b ? { x: b.x, y: b.y } : null;
      if (!pa && !pb) { pa = { x: f.x - 80, y: f.y }; pb = { x: f.x + 80, y: f.y }; }
      else if (!pa) pa = cloudPoint(f, pb);
      else if (!pb) pb = cloudPoint(f, pa);
      return { a: a, b: b, pa: pa, pb: pb };
    }

    function P() { return PAL[root.Theme && root.Theme.get() === 'light' ? 'light' : 'dark']; }
    function shadow(ctx, on) { var c = P(); ctx.shadowColor = on ? c.shadow : 'transparent'; ctx.shadowBlur = on ? 10 : 0; ctx.shadowOffsetY = on ? 3 : 0; }
    function drawCloud(ctx, x, y) {
      var c = P(); ctx.fillStyle = c.cloud; ctx.strokeStyle = c.cloudS; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x - 9, y + 3, 8, Math.PI * 0.5, Math.PI * 1.5); ctx.arc(x - 3, y - 5, 8, Math.PI, Math.PI * 1.9); ctx.arc(x + 7, y - 3, 7, Math.PI * 1.3, Math.PI * 0.3); ctx.arc(x + 6, y + 5, 6, -Math.PI * 0.4, Math.PI * 0.5); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    function valueText(e) {
      if (!values || values[e.id] == null || !isFinite(values[e.id])) return null;
      return fmt(values[e.id]);
    }
    /* 一个元素的外形（画元素本身、工具的预览影子、工具栏图标都用它）*/
    function shape(ctx, type, x, y, w) {
      if (type === 'stock') SV.roundRect(ctx, x - STOCK_W / 2, y - STOCK_H / 2, STOCK_W, STOCK_H, 9);
      else if (type === 'flow') { ctx.beginPath(); ctx.arc(x, y, VALVE_R, 0, Math.PI * 2); }
      else if (type === 'aux') { ctx.beginPath(); ctx.arc(x, y, AUX_R, 0, Math.PI * 2); }
      else if (type === 'lookup') SV.roundRect(ctx, x - (w || 70) / 2, y - 13, w || 70, 26, 6);
      else SV.roundRect(ctx, x - (w || 70) / 2, y - 13, w || 70, 26, 13);
    }
    function bowtie(ctx, x, y, r) { ctx.beginPath(); ctx.moveTo(x - r, y - r * 0.8); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x + r, y - r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }

    function draw(ctx) {
      var list = els(), c = P();
      if (!list.length && !(hover && GHOST[tool])) {
        ctx.fillStyle = c.hint; ctx.font = '16px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('空白画板：从上面的工具栏把「存量」拖进来，再用「流量」把它接上', SV.VW / 2, SV.VH / 2);
        return;
      }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // 1. 流量管道
      list.forEach(function (f) {
        if (f.type !== 'flow' || f.x == null) return;
        var en = flowEnds(f);
        var p0 = en.a ? anchor(en.a, { x: f.x, y: f.y }) : en.pa, p1 = en.b ? anchor(en.b, { x: f.x, y: f.y }) : en.pb;
        var col = hi[f.id] ? c.hi : c.pipe;
        var ang = Math.atan2(p1.y - f.y, p1.x - f.x), tip = { x: p1.x - 9 * Math.cos(ang), y: p1.y - 9 * Math.sin(ang) };
        ctx.strokeStyle = col; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(f.x, f.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
        ctx.strokeStyle = c.pipeIn; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(f.x, f.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
        SV.arrowHead(ctx, p1.x + 2 * Math.cos(ang), p1.y + 2 * Math.sin(ang), ang, 17, col);
        if (!en.a) drawCloud(ctx, en.pa.x, en.pa.y);
        if (!en.b) drawCloud(ctx, en.pb.x, en.pb.y);
      });
      // 2. 信息连线（方程引用）
      list.forEach(function (e) {
        if (e.x == null) return;
        refsOf(e).forEach(function (src) {
          if (src.x == null) return;
          var isHi = hi[e.id] && hi[src.id];
          var p0 = anchor(src, { x: e.x, y: e.y }), p1 = anchor(e, { x: src.x, y: src.y });
          var dx = p1.x - p0.x, dy = p1.y - p0.y, L = Math.hypot(dx, dy) || 1;
          var cc = { x: (p0.x + p1.x) / 2 - dy / L * 0.14 * L, y: (p0.y + p1.y) / 2 + dx / L * 0.14 * L };
          ctx.strokeStyle = isHi ? c.hi : (src.type === 'param' || src.type === 'lookup' ? c.linkP : c.link); ctx.lineWidth = isHi ? 2.4 : 1.3;
          ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.quadraticCurveTo(cc.x, cc.y, p1.x, p1.y); ctx.stroke();
          var ang = Math.atan2(p1.y - cc.y, p1.x - cc.x);
          SV.arrowHead(ctx, p1.x, p1.y, ang, 8, ctx.strokeStyle);
        });
      });
      // 正在选流量端点
      if (flowPick && hover) { ctx.strokeStyle = c.hi; ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(flowPick.p.x, flowPick.p.y); ctx.lineTo(hover.x, hover.y); ctx.stroke(); ctx.setLineDash([]); }
      // 3. 元素
      list.forEach(function (e) {
        if (e.x == null) return;
        var isSel = sel === e.id, err = errors[e.id], isHi = hi[e.id];
        var border = err ? c.err : isHi ? c.hi : null;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var vt = valueText(e), b = box(e);
        if (isSel) {   // 选中：外面一圈光晕
          ctx.save(); ctx.strokeStyle = c.sel; ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
          SV.roundRect(ctx, b.x - 6, b.y - 6, b.w + 12, b.h + 12, 12); ctx.stroke(); ctx.restore();
        }
        if (e.type === 'stock') {
          var g = ctx.createLinearGradient(0, e.y - STOCK_H / 2, 0, e.y + STOCK_H / 2); g.addColorStop(0, isHi ? c.hiFill : c.stockA); g.addColorStop(1, isHi ? c.hiFill : c.stockB);
          shadow(ctx, true); ctx.fillStyle = g; shape(ctx, 'stock', e.x, e.y); ctx.fill(); shadow(ctx, false);
          ctx.strokeStyle = border || c.stockS; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = border || c.stockS; SV.roundRect(ctx, e.x - STOCK_W / 2 + 5, e.y - STOCK_H / 2 + 8, 4, STOCK_H - 16, 2); ctx.fill();
          ctx.fillStyle = c.text; ctx.font = 'bold 13.5px ' + SV.FONT; ctx.fillText(fitText(ctx, label(e), STOCK_W - 22), e.x + 3, e.y - (vt ? 9 : 0));
          if (vt) { ctx.fillStyle = c.val; ctx.font = 'bold 13px ' + MONO; ctx.fillText(vt, e.x + 3, e.y + 11); }
        } else if (e.type === 'flow') {
          shadow(ctx, true); ctx.fillStyle = isHi ? c.hiFill : c.valve; shape(ctx, 'flow', e.x, e.y); ctx.fill(); shadow(ctx, false);
          ctx.strokeStyle = border || c.valveS; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = border || c.valveS; bowtie(ctx, e.x, e.y, 7); ctx.fill();
          ctx.fillStyle = c.sub; ctx.font = '12.5px ' + SV.FONT; ctx.fillText(label(e), e.x, e.y - VALVE_R - 10);
          if (vt) { ctx.fillStyle = c.val; ctx.font = '11.5px ' + MONO; ctx.fillText(vt, e.x, e.y + VALVE_R + 10); }
        } else if (e.type === 'aux') {
          shadow(ctx, true); ctx.fillStyle = isHi ? c.hiFill : c.aux; shape(ctx, 'aux', e.x, e.y); ctx.fill(); shadow(ctx, false);
          ctx.strokeStyle = border || c.auxS; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = c.sub; ctx.font = '12.5px ' + SV.FONT; ctx.fillText(label(e), e.x, e.y + AUX_R + 11);
          if (vt) { ctx.fillStyle = c.val; ctx.font = '10.5px ' + MONO; ctx.fillText(vt.length > 5 ? vt.slice(0, 5) : vt, e.x, e.y + 0.5); }
        } else if (e.type === 'param') {
          ctx.fillStyle = e.fixed ? c.fix : c.par; shape(ctx, 'param', e.x, e.y, b.w); ctx.fill();
          ctx.strokeStyle = border || (e.fixed ? c.fixS : c.parS); ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = e.fixed ? c.fixT : c.parT; ctx.font = '12px ' + SV.FONT;
          ctx.fillText(fitText(ctx, label(e), b.w - 14), e.x, e.y - 0.5);
          ctx.fillStyle = e.fixed ? c.fixT : c.val; ctx.font = '11px ' + MONO; ctx.fillText(fmt(+e.value), e.x, e.y + 21);
        } else if (e.type === 'lookup') {
          ctx.fillStyle = c.look; shape(ctx, 'lookup', e.x, e.y, b.w); ctx.fill(); ctx.strokeStyle = border || c.lookS; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = c.lookT; ctx.font = '12px ' + SV.FONT; ctx.fillText('▦ ' + fitText(ctx, label(e), b.w - 30), e.x, e.y);
        }
        if (err) { ctx.fillStyle = c.err; ctx.font = 'bold 14px ' + SV.FONT; ctx.fillText('!', b.x + b.w + 8, b.y); }
      });
      // 4. 工具的预览影子：鼠标所在位置将要放下什么
      if (hover && GHOST[tool] && !hit(hover)) {
        ctx.save(); ctx.globalAlpha = 0.55; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
        var gc = { stock: c.stockS, aux: c.auxS, param: c.parS, lookup: c.lookS }[tool];
        ctx.strokeStyle = gc; ctx.fillStyle = { stock: c.stockB, aux: c.aux, param: c.par, lookup: c.look }[tool];
        shape(ctx, tool, hover.x, hover.y); ctx.fill(); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 0.9; ctx.fillStyle = gc; ctx.font = '12px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('点一下放在这里', hover.x, hover.y + (tool === 'stock' ? STOCK_H / 2 : 20) + 12);
        ctx.restore();
      }
    }
    function bounds() {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
      function add(x, y, rx, ry) { any = true; x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); y0 = Math.min(y0, y - ry); y1 = Math.max(y1, y + ry); }
      els().forEach(function (e) {
        if (e.x == null) return;
        var b = box(e); add(e.x, e.y, b.w / 2 + 4, b.h / 2 + 16);
        if (e.type === 'aux') add(e.x, e.y + 20, textW(label(e), '12.5px ' + SV.FONT) / 2, 10);
        if (e.type === 'flow') { add(e.x, e.y - 24, textW(label(e), '12.5px ' + SV.FONT) / 2, 10); var en = flowEnds(e); if (!en.a) add(en.pa.x, en.pa.y, 18, 16); if (!en.b) add(en.pb.x, en.pb.y, 18, 16); }
      });
      return any ? { x0: x0, y0: y0, x1: x1, y1: y1 } : null;
    }
    function fitText(ctx, s, maxW) {
      if (ctx.measureText(s).width <= maxW) return s;
      while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
      return s + '…';
    }

    var view = SV.create(canvas, {
      draw: draw, bounds: bounds,
      onDown: function (p) {
        var e = hit(p);
        if (tool === 'select' && e) { dragEl = e; select(e.id); view.render(); return true; }
        return false;
      },
      onDrag: function (p) { if (dragEl) { dragEl.x = Math.round(p.x); dragEl.y = Math.round(p.y); view.render(); } },
      onUp: function () { if (dragEl) { dragEl = null; if (h.onChange) h.onChange(); } },
      onTap: function (p) {
        var e = hit(p);
        if (tool === 'stock' || tool === 'aux' || tool === 'param' || tool === 'lookup') { if (!e) self.addElement(tool, p.x, p.y); else select(e.id); view.render(); return; }
        if (tool === 'delete') { if (e) self.remove(e.id); return; }
        if (tool === 'flow') {
          var stock = e && e.type === 'stock' ? e : null;
          if (!flowPick) { flowPick = { from: stock ? stock.id : null, p: stock ? { x: stock.x, y: stock.y } : p }; hover = p; if (h.onFlowPick) h.onFlowPick(2); }
          else {
            var to = stock ? stock.id : null, q = stock ? { x: stock.x, y: stock.y } : p;
            if (flowPick.from && flowPick.from === to) { flowPick = null; hover = null; view.render(); return; }
            self.addFlow(flowPick.from, to, (flowPick.p.x + q.x) / 2, (flowPick.p.y + q.y) / 2);
            flowPick = null; hover = null; if (h.onFlowPick) h.onFlowPick(0);
          }
          view.render(); return;
        }
        select(e ? e.id : null); view.render();
      },
      onDblTap: function (p) { var e = hit(p); if (e && h.onEdit) h.onEdit(e.id); },
      onMove: function (p) { if (flowPick || GHOST[tool]) { hover = p; view.render(); } }
    });

    function select(id) { sel = id; if (h.onSelect) h.onSelect(sel); }
    function changed() { if (h.onChange) h.onChange(); }
    function newId(base) {
      var id = base.replace(/[^A-Za-z0-9_一-鿿]/g, '_') || 'x', k = 2, cand = id;
      while (byId(cand) || root.SDEngine.RESERVED[cand]) cand = id + k++;
      return cand;
    }

    self.setModel = function (m) { model = m; sel = null; dragEl = null; flowPick = null; view.render(); };
    self.setValues = function (v) { values = v; view.render(); };
    self.setErrors = function (e) { errors = e || {}; view.render(); };
    self.setHighlight = function (ids) { hi = {}; (ids || []).forEach(function (id) { hi[id] = 1; }); view.render(); };
    self.setTool = function (t) { tool = t; flowPick = null; hover = null; if (h.onFlowPick) h.onFlowPick(t === 'flow' ? 1 : 0); if (t !== 'select') select(null); view.render(); };
    self.tool = function () { return tool; };
    self.selected = function () { return sel; };
    self.select = function (id) { select(id); view.render(); };
    self.addElement = function (type, x, y, props) {
      var n = els().filter(function (e) { return e.type === type; }).length + 1;
      var base = { stock: ['存量', 'S'], aux: ['辅助变量', 'a'], param: ['参数', 'p'], lookup: ['查表', 'tbl'] }[type] || ['变量', 'v'];
      var e = { type: type, id: newId(base[1] + n), name: base[0] + n, x: Math.round(x == null ? SV.VW / 2 : x), y: Math.round(y == null ? SV.VH / 2 : y) };
      if (type === 'stock') { e.init = '10'; }
      else if (type === 'aux') { e.eq = '0'; }
      else if (type === 'param') { e.value = 1; e.min = 0; e.max = 10; e.step = 0.1; }
      else if (type === 'lookup') { e.points = [[0, 0], [1, 1]]; }
      Object.assign(e, props || {});
      model.elements.push(e); changed(); select(e.id); view.render(); return e;
    };
    self.addFlow = function (from, to, x, y) {
      var n = els().filter(function (e) { return e.type === 'flow'; }).length + 1;
      var e = { type: 'flow', id: newId('f' + n), name: '流量' + n, eq: '1', from: from || null, to: to || null, x: Math.round(x), y: Math.round(y) };
      model.elements.push(e); changed(); select(e.id); view.render(); return e;
    };
    self.remove = function (id) {
      model.elements = model.elements.filter(function (e) { return e.id !== id; });
      model.elements.forEach(function (e) { if (e.type === 'flow') { if (e.from === id) e.from = null; if (e.to === id) e.to = null; } });
      if (sel === id) select(null);
      changed(); view.render();
    };
    self.rename = function (id, newIdv, newName) {   // 改变量名：同步替换所有方程里的引用（整词）
      var e = byId(id); if (!e) return false;
      if (newIdv && newIdv !== id) {
        if (byId(newIdv) || root.SDEngine.RESERVED[newIdv] || !/^[A-Za-z_À-￿][A-Za-z0-9_À-￿]*$/.test(newIdv)) return false;
        var re = new RegExp('(^|[^A-Za-z0-9_\\u00C0-\\uFFFF])' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_\\u00C0-\\uFFFF])', 'g');
        els().forEach(function (o) {
          ['eq', 'init'].forEach(function (k) { if (typeof o[k] === 'string') o[k] = o[k].replace(re, '$1' + newIdv); });
          if (o.type === 'flow') { if (o.from === id) o.from = newIdv; if (o.to === id) o.to = newIdv; }
        });
        if (model.plots) { ['series', 'phase'].forEach(function (k) { if (model.plots[k]) model.plots[k] = model.plots[k].map(function (s) { return s === id ? newIdv : s; }); }); }
        e.id = newIdv; if (sel === id) sel = newIdv;
      }
      if (newName != null) e.name = newName;
      changed(); view.render(); return true;
    };
    self.byId = byId;
    self.render = function () { view.render(); };
    self.fit = function () { view.fit(); };
    self.bounds = bounds;
    /* 把屏幕坐标换成图上的坐标后放一个元素（从工具栏拖出来用）*/
    self.dropAt = function (type, clientX, clientY) { var p = view.toVirtual(clientX, clientY); return type === 'flow' ? self.addFlow(null, null, p.x, p.y) : self.addElement(type, p.x, p.y); };
    self.view = view;
    self.destroy = function () { view.destroy(); };
    return self;
  }

  root.SFD = { create: create };
})(typeof window !== 'undefined' ? window : this);
