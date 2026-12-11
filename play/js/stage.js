/* 画布视口：虚拟坐标 1000×560 → 画布；平移 / 缩放（滚轮、双指）；指针事件统一成虚拟坐标。
 *   var v = StageView.create(canvas, {
 *       onDown(p, ev) -> true 表示元素接住了（之后 onDrag / onUp 收到），false 表示在空白处（视口平移）
 *       onDrag(p, dp, ev), onUp(p, ev), onTap(p, ev), onDblTap(p, ev), onMove(p, ev), onLongPress(p, ev),
 *       draw(ctx, view) 在已应用变换的 ctx 上画 });
 *   v.render(); v.fit(); v.zoomBy(k); v.toVirtual(clientX, clientY); v.view = {zoom, px, py}; v.destroy()
 */
(function (root) {
  'use strict';
  function TC(c) { return root.Theme ? root.Theme.c(c) : c; }
  var VW = 1000, VH = 560;

  function create(canvas, h) {
    h = h || {};
    var self = { canvas: canvas, view: { zoom: 1, px: 0, py: 0 }, VW: VW, VH: VH, dpr: 1, w: 0, hgt: 0 };
    var pointers = {}, nPointers = 0, drag = null, pinch = null, lastTap = null, longTimer = null, bound = [];
    function on(el, ev, fn, opt) { el.addEventListener(ev, fn, opt); bound.push([el, ev, fn, opt]); }

    function measure() {
      var dpr = Math.min(2, root.devicePixelRatio || 1);
      var w = canvas.clientWidth || 600, hh = canvas.clientHeight || Math.round(w * VH / VW);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
      self.dpr = dpr; self.w = w; self.hgt = hh;
    }
    function transform() {
      var base = Math.min(self.w / VW, self.hgt / VH), s = base * self.view.zoom;
      return { s: s, tx: (self.w - VW * s) / 2 + self.view.px, ty: (self.hgt - VH * s) / 2 + self.view.py };
    }
    self.transform = transform;
    self.toVirtual = function (cx, cy) {
      var r = canvas.getBoundingClientRect(), T = transform();
      return { x: (cx - r.left - T.tx) / T.s, y: (cy - r.top - T.ty) / T.s };
    };
    self.toScreen = function (x, y) { var T = transform(); return { x: x * T.s + T.tx, y: y * T.s + T.ty }; };
    self.render = function () {
      measure();
      var ctx = canvas.getContext('2d'), T = transform();
      ctx.setTransform(self.dpr, 0, 0, self.dpr, 0, 0);
      ctx.clearRect(0, 0, self.w, self.hgt);
      var lt = root.Theme && root.Theme.get() === 'light';
      ctx.fillStyle = lt ? '#fbfcfe' : '#0d111a'; ctx.fillRect(0, 0, self.w, self.hgt);
      // 点阵底纹（跟着平移 / 缩放走）
      var step = 25 * T.s; while (step < 14) step *= 2;
      ctx.fillStyle = lt ? '#dfe4ee' : '#1d2536';
      for (var gx = ((T.tx % step) + step) % step; gx < self.w; gx += step) for (var gy = ((T.ty % step) + step) % step; gy < self.hgt; gy += step) ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
      ctx.save(); ctx.translate(T.tx, T.ty); ctx.scale(T.s, T.s);
      if (h.draw) h.draw(ctx, self);
      ctx.restore();
    };
    /* 适应视图：把内容的包围盒放大 / 缩小到正好占满画布（留边），内容少的时候不超过 1.6 倍。 */
    self.fit = function () {
      measure();
      var b = h.bounds ? h.bounds() : null;
      if (!b || !(b.x1 > b.x0)) { self.view.zoom = 1; self.view.px = 0; self.view.py = 0; self.render(); return; }
      var pad = 30, bw = Math.max(260, b.x1 - b.x0 + 2 * pad), bh = Math.max(150, b.y1 - b.y0 + 2 * pad);
      var base = Math.min(self.w / VW, self.hgt / VH), sc = Math.min(self.w / bw, self.hgt / bh, base * 1.6);
      var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      self.view.zoom = sc / base;
      self.view.px = self.w / 2 - cx * sc - (self.w - VW * sc) / 2;
      self.view.py = self.hgt / 2 - cy * sc - (self.hgt - VH * sc) / 2;
      self.render();
    };
    self.zoomBy = function (k, cx, cy) {
      var T = transform(); var z = Math.max(0.2, Math.min(5, self.view.zoom * k)); k = z / self.view.zoom;
      if (cx == null) { cx = self.w / 2; cy = self.hgt / 2; }
      // 以 (cx, cy) 为中心缩放
      self.view.px = cx - (cx - T.tx) * k - (self.w - VW * T.s * k) / 2;
      self.view.py = cy - (cy - T.ty) * k - (self.hgt - VH * T.s * k) / 2;
      self.view.zoom = z; self.render();
    };

    function local(ev) { var r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    function clearLong() { if (longTimer) { clearTimeout(longTimer); longTimer = null; } }

    on(canvas, 'pointerdown', function (ev) {
      if (ev.button != null && ev.button !== 0 && ev.pointerType === 'mouse') return;
      canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
      pointers[ev.pointerId] = local(ev); nPointers = Object.keys(pointers).length;
      if (nPointers === 2) {   // 双指：取消单指拖动，开始捏合
        if (drag && drag.handled && h.onUp) h.onUp(drag.last, ev);
        drag = null; clearLong();
        var ids = Object.keys(pointers), a = pointers[ids[0]], b = pointers[ids[1]];
        pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view0: Object.assign({}, self.view), T0: transform() };
        return;
      }
      if (nPointers > 2) return;
      var p = self.toVirtual(ev.clientX, ev.clientY);
      var handled = h.onDown ? !!h.onDown(p, ev) : false;
      drag = { id: ev.pointerId, start: local(ev), last: p, handled: handled, moved: false, view0: Object.assign({}, self.view) };
      clearLong();
      if (h.onLongPress && ev.pointerType !== 'mouse') longTimer = setTimeout(function () { if (drag && !drag.moved) { h.onLongPress(p, ev); drag.long = true; } }, 550);
      ev.preventDefault();
    });
    on(canvas, 'pointermove', function (ev) {
      if (pointers[ev.pointerId]) pointers[ev.pointerId] = local(ev);
      if (pinch && nPointers === 2) {
        var ids = Object.keys(pointers), a = pointers[ids[0]], b = pointers[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        var k = Math.max(0.3, Math.min(5, pinch.view0.zoom * (d / Math.max(1, pinch.d0)))) / pinch.view0.zoom;
        var T0 = pinch.T0, s = T0.s * k;
        // 捏合中点保持在手指中间
        var tx = mid.x - (pinch.mid0.x - T0.tx) * k, ty = mid.y - (pinch.mid0.y - T0.ty) * k;
        self.view.zoom = pinch.view0.zoom * k; self.view.px = tx - (self.w - VW * s) / 2; self.view.py = ty - (self.hgt - VH * s) / 2;
        self.render(); ev.preventDefault(); return;
      }
      if (!drag || drag.id !== ev.pointerId) { if (h.onMove && ev.pointerType === 'mouse') h.onMove(self.toVirtual(ev.clientX, ev.clientY), ev); return; }
      var l = local(ev);
      if (!drag.moved && Math.hypot(l.x - drag.start.x, l.y - drag.start.y) > 4) { drag.moved = true; clearLong(); }
      if (!drag.moved) return;
      var p = self.toVirtual(ev.clientX, ev.clientY);
      if (drag.handled) { if (h.onDrag) h.onDrag(p, { x: p.x - drag.last.x, y: p.y - drag.last.y }, ev); }
      else { self.view.px = drag.view0.px + (l.x - drag.start.x); self.view.py = drag.view0.py + (l.y - drag.start.y); self.render(); }
      drag.last = p; ev.preventDefault();
    });
    function end(ev) {
      delete pointers[ev.pointerId]; nPointers = Object.keys(pointers).length;
      if (pinch) { if (nPointers < 2) pinch = null; drag = null; clearLong(); return; }
      if (!drag || drag.id !== ev.pointerId) return;
      clearLong();
      var p = self.toVirtual(ev.clientX, ev.clientY), d = drag; drag = null;
      if (d.long) return;
      if (!d.moved) {
        var now = Date.now();
        if (lastTap && now - lastTap.t < 350 && Math.hypot(lastTap.x - p.x, lastTap.y - p.y) < 20) { lastTap = null; if (h.onDblTap) h.onDblTap(p, ev); return; }
        lastTap = { t: now, x: p.x, y: p.y };
        if (h.onTap) h.onTap(p, ev);
      } else if (d.handled && h.onUp) h.onUp(p, ev);
    }
    on(canvas, 'pointerup', end);
    on(canvas, 'pointercancel', end);
    on(canvas, 'lostpointercapture', function (ev) { if (pointers[ev.pointerId]) end(ev); });
    on(canvas, 'wheel', function (ev) { var l = local(ev); self.zoomBy(ev.deltaY < 0 ? 1.12 : 1 / 1.12, l.x, l.y); ev.preventDefault(); }, { passive: false });
    on(canvas, 'contextmenu', function (ev) { ev.preventDefault(); });
    on(root, 'blur', function () { drag = null; pinch = null; pointers = {}; nPointers = 0; clearLong(); });

    self.destroy = function () { bound.forEach(function (b) { b[0].removeEventListener(b[1], b[2], b[3]); }); bound = []; };
    self.isDragging = function () { return !!(drag && drag.moved); };
    return self;
  }

  /* 文字测量（虚拟坐标系；各编辑器共用） */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function arrowHead(ctx, x, y, ang, size, color) {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x - size * Math.cos(ang - 0.45), y - size * Math.sin(ang - 0.45));
    ctx.lineTo(x - size * Math.cos(ang + 0.45), y - size * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
  }
  root.StageView = { create: create, VW: VW, VH: VH, roundRect: roundRect, arrowHead: arrowHead,
                     FONT: '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif' };
})(typeof window !== 'undefined' ? window : this);
