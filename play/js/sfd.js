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
  var STOCK_W = 124, STOCK_H = 54, AUX_R = 17;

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
      if (e.type === 'flow') return { x: e.x - 22, y: e.y - 18, w: 44, h: 36 };
      if (e.type === 'aux') return { x: e.x - AUX_R - 4, y: e.y - AUX_R - 4, w: AUX_R * 2 + 8, h: AUX_R * 2 + 8 };
      var w = Math.max(50, textW(label(e), '12px ' + SV.FONT) + 18);
      return { x: e.x - w / 2, y: e.y - 13, w: w, h: 26 };
    }
    function anchor(e, toward) {   // 从元素边框出发的点
      var b = box(e), cx = e.x, cy = e.y, vx = toward.x - cx, vy = toward.y - cy, l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l;
      if (e.type === 'aux') return { x: cx + vx * (AUX_R + 2), y: cy + vy * (AUX_R + 2) };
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

    function drawCloud(ctx, x, y) {
      ctx.fillStyle = TC('#18222e'); ctx.strokeStyle = TC('#4a5a70'); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x - 10, y + 2, 9, 0, Math.PI * 2); ctx.arc(x, y - 6, 11, 0, Math.PI * 2); ctx.arc(x + 11, y + 1, 9, 0, Math.PI * 2); ctx.arc(x, y + 6, 10, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
    function valueText(e) {
      if (!values || values[e.id] == null || !isFinite(values[e.id])) return null;
      return fmt(values[e.id]);
    }

    function draw(ctx) {
      var list = els();
      if (!list.length) {
        ctx.fillStyle = TC('#8b98a8'); ctx.font = '16px ' + SV.FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('空白模型：先「加存量」，再「加流量」连进来，给每个元素写一个方程', SV.VW / 2, SV.VH / 2);
        return;
      }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // 1. 流量管道
      list.forEach(function (f) {
        if (f.type !== 'flow' || f.x == null) return;
        var en = flowEnds(f);
        var p0 = en.a ? anchor(en.a, { x: f.x, y: f.y }) : en.pa, p1 = en.b ? anchor(en.b, { x: f.x, y: f.y }) : en.pb;
        ctx.strokeStyle = hi[f.id] ? TC('#ffd54f') : TC('#3f5168'); ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(f.x, f.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
        ctx.strokeStyle = TC('#0b1016'); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(f.x, f.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
        var ang = Math.atan2(p1.y - f.y, p1.x - f.x);
        SV.arrowHead(ctx, p1.x, p1.y, ang, 14, hi[f.id] ? TC('#ffd54f') : TC('#3f5168'));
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
          var c = { x: (p0.x + p1.x) / 2 - dy / L * 0.14 * L, y: (p0.y + p1.y) / 2 + dx / L * 0.14 * L };
          ctx.strokeStyle = isHi ? TC('#ffd54f') : (src.type === 'param' ? 'rgba(139,152,168,.45)' : 'rgba(120,160,210,.75)'); ctx.lineWidth = isHi ? 2.2 : 1.2;
          ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.quadraticCurveTo(c.x, c.y, p1.x, p1.y); ctx.stroke();
          var ang = Math.atan2(p1.y - c.y, p1.x - c.x);
          SV.arrowHead(ctx, p1.x, p1.y, ang, 8, ctx.strokeStyle);
        });
      });
      // 正在选流量端点
      if (flowPick && hover) { ctx.strokeStyle = TC('#ffd54f'); ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(flowPick.p.x, flowPick.p.y); ctx.lineTo(hover.x, hover.y); ctx.stroke(); ctx.setLineDash([]); }
      // 3. 元素
      list.forEach(function (e) {
        if (e.x == null) return;
        var isSel = sel === e.id, err = errors[e.id], isHi = hi[e.id];
        var border = isSel ? TC('#ffd54f') : err ? TC('#ff6b6b') : isHi ? TC('#ffd54f') : null;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var vt = valueText(e);
        if (e.type === 'stock') {
          ctx.fillStyle = isHi ? TC('#2a3a2a') : TC('#1b2a3a'); ctx.strokeStyle = border || TC('#6b85a8'); ctx.lineWidth = isSel ? 3 : 2;
          ctx.fillRect(e.x - STOCK_W / 2, e.y - STOCK_H / 2, STOCK_W, STOCK_H); ctx.strokeRect(e.x - STOCK_W / 2, e.y - STOCK_H / 2, STOCK_W, STOCK_H);
          ctx.fillStyle = TC('#eef3f8'); ctx.font = 'bold 13px ' + SV.FONT; ctx.fillText(fitText(ctx, label(e), STOCK_W - 10), e.x, e.y - (vt ? 8 : 0));
          if (vt) { ctx.fillStyle = TC('#ffd54f'); ctx.font = '13px Consolas, Menlo, monospace'; ctx.fillText(vt, e.x, e.y + 11); }
        } else if (e.type === 'flow') {
          ctx.fillStyle = isHi ? TC('#4a4a20') : TC('#263244'); ctx.strokeStyle = border || TC('#8ea2bd'); ctx.lineWidth = isSel ? 3 : 1.8;
          ctx.beginPath(); ctx.moveTo(e.x - 11, e.y - 12); ctx.lineTo(e.x + 11, e.y + 12); ctx.lineTo(e.x + 11, e.y - 12); ctx.lineTo(e.x - 11, e.y + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = TC('#dde5ee'); ctx.font = '12px ' + SV.FONT; ctx.fillText(label(e), e.x, e.y - 22);
          if (vt) { ctx.fillStyle = TC('#ffd54f'); ctx.font = '11px Consolas, Menlo, monospace'; ctx.fillText(vt, e.x, e.y + 24); }
        } else if (e.type === 'aux') {
          ctx.fillStyle = isHi ? TC('#4a4a20') : TC('#1e2834'); ctx.strokeStyle = border || TC('#7fb3ff'); ctx.lineWidth = isSel ? 3 : 1.8;
          ctx.beginPath(); ctx.arc(e.x, e.y, AUX_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = TC('#dde5ee'); ctx.font = '12px ' + SV.FONT; ctx.fillText(label(e), e.x, e.y + AUX_R + 10);
          if (vt) { ctx.fillStyle = TC('#ffd54f'); ctx.font = '11px Consolas, Menlo, monospace'; ctx.fillText(vt, e.x, e.y + 1); }
        } else if (e.type === 'param') {
          var b = box(e);
          ctx.fillStyle = e.fixed ? TC('#151b24') : TC('#2a2a1c'); ctx.strokeStyle = border || (e.fixed ? TC('#3a4552') : TC('#b8a24a')); ctx.lineWidth = isSel ? 3 : 1.4;
          SV.roundRect(ctx, b.x, b.y, b.w, b.h, 13); ctx.fill(); ctx.stroke();
          ctx.fillStyle = e.fixed ? TC('#8b98a8') : TC('#ffe9a3'); ctx.font = '12px ' + SV.FONT;
          var txt = fitText(ctx, label(e), b.w - 12);
          ctx.fillText(txt, e.x, e.y - 0.5);
          ctx.fillStyle = e.fixed ? TC('#6b7784') : TC('#ffd54f'); ctx.font = '11px Consolas, Menlo, monospace'; ctx.fillText(fmt(+e.value), e.x, e.y + 20);
        } else if (e.type === 'lookup') {
          var b2 = box(e);
          ctx.fillStyle = TC('#1c2a24'); ctx.strokeStyle = border || TC('#5fd39a'); ctx.lineWidth = isSel ? 3 : 1.4;
          SV.roundRect(ctx, b2.x, b2.y, b2.w, b2.h, 6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = TC('#bfead3'); ctx.font = '12px ' + SV.FONT; ctx.fillText('表 ' + label(e), e.x, e.y);
        }
        if (err) { ctx.fillStyle = TC('#ff6b6b'); ctx.font = 'bold 13px ' + SV.FONT; var bb = box(e); ctx.fillText('!', bb.x + bb.w + 8, bb.y); }
      });
    }
    function fitText(ctx, s, maxW) {
      if (ctx.measureText(s).width <= maxW) return s;
      while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
      return s + '…';
    }

    var view = SV.create(canvas, {
      draw: draw,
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
      onMove: function (p) { if (flowPick) { hover = p; view.render(); } }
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
    self.view = view;
    self.destroy = function () { view.destroy(); };
    return self;
  }

  root.SFD = { create: create };
})(typeof window !== 'undefined' ? window : this);
