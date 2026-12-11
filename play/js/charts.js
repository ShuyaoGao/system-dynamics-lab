/* 曲线图与相图（Canvas，自己画，不用任何库）。
 *   Charts.timeSeries(canvas, {t, series:[{id, name, values, color, dashed}], cursorT, upTo, xlabel, ylabel, compact})
 *   Charts.phase(canvas, {x, y, names, cursorIdx, color, xb, yb})   x / y 为数组；xb / yb 为对比运行
 *     另可传 bands:[{lo, hi, color, alpha}] 画区间带；series 里可带 alpha / nolegend
 *   Charts.COLORS 调色板；Charts.fit(canvas) 按 CSS 尺寸与 devicePixelRatio 设置像素尺寸
 *   Charts.hitX(canvas, layout, px) 把像素 x 换算成时间（给时间轴拖动用）
 */
(function (root) {
  'use strict';
  function TC(c) { return root.Theme ? root.Theme.c(c) : c; }
  var COLORS = ['#22d3ee', '#a78bfa', '#fb923c', '#34d399', '#f472b6', '#fbbf24', '#60a5fa', '#e879f9', '#a3e635', '#2dd4bf'];

  function fit(canvas) {
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var w = canvas.clientWidth || 300, h = canvas.clientHeight || 160;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function niceStep(span, n) {
    if (!(span > 0)) return 1;
    var raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / p;
    return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p;
  }
  function fmt(v) {
    if (!isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 1e6 || (a > 0 && a < 1e-3)) return v.toExponential(1);
    if (a >= 100) return v.toFixed(0);
    if (a >= 10) return v.toFixed(1);
    if (a >= 1) return v.toFixed(2);
    return v.toFixed(3);
  }

  function range(arrs, upTo) {
    var lo = Infinity, hi = -Infinity;
    arrs.forEach(function (a) {
      if (!a) return;
      var n = upTo == null ? a.length : Math.min(a.length, upTo + 1);
      for (var i = 0; i < n; i++) { var v = a[i]; if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    });
    if (lo === Infinity) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { var m = Math.abs(hi) || 1; lo -= m * 0.1; hi += m * 0.1; }
    var pad = (hi - lo) * 0.06;
    return [lo - pad, hi + pad];
  }

  function timeSeries(canvas, o) {
    var f = fit(canvas), ctx = f.ctx, W = f.w, H = f.h;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = TC('#0b1016'); ctx.fillRect(0, 0, W, H);
    var t = o.t || [], series = (o.series || []).filter(function (s) { return s.values; });
    var compact = !!o.compact;
    var padL = compact ? 40 : 52, padR = 10, padT = compact ? 8 : 10, padB = compact ? 20 : 26;
    var font = (compact ? 10 : 11) + 'px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
    ctx.font = font;
    // 图例排成几行（窄的时候自动换行，不再互相压住）
    var lineH = compact ? 14 : 16, lines = [[]], lxw = padL, maxLines = 3;
    series.forEach(function (s, i) {
      if (s.nolegend) return;
      var w = ctx.measureText(s.name || s.id).width + 28;
      if (lxw + w - 6 > W - padR && lines[lines.length - 1].length) { lines.push([]); lxw = padL; }
      lines[lines.length - 1].push({ s: s, i: i, x: lxw }); lxw += w;
    });
    if (o.legendB && series.length) { var wB = ctx.measureText(o.legendB).width; if (lxw + wB + 10 > W - padR) lines.push([]); }
    if (lines.length > maxLines) lines = lines.slice(0, maxLines);
    var legendH = series.length ? lines.length * lineH + 2 : 0;
    padT += legendH;
    var pw = W - padL - padR, ph = H - padT - padB;
    var layout = { padL: padL, padT: padT, pw: pw, ph: ph, t0: t.length ? t[0] : 0, t1: t.length ? t[t.length - 1] : 1 };
    if (!t.length || !series.length) { ctx.fillStyle = TC('#8b98a8'); ctx.fillText(o.empty || '还没有曲线：点「运行」', padL + 8, padT + 24); return layout; }
    var bands = o.bands || [];
    var yr = o.yrange || range(series.map(function (s) { return s.values; }).concat(series.map(function (s) { return s.valuesB; }), bands.map(function (b) { return b.lo; }), bands.map(function (b) { return b.hi; })), o.upTo);
    var y0 = yr[0], y1 = yr[1];
    function X(tt) { return padL + (tt - layout.t0) / (layout.t1 - layout.t0 || 1) * pw; }
    function Y(v) { return padT + (y1 - v) / (y1 - y0) * ph; }
    // 网格
    ctx.strokeStyle = TC('#1d2634'); ctx.lineWidth = 1; ctx.fillStyle = TC('#8b98a8'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    var ys = niceStep(y1 - y0, compact ? 3 : 5);
    for (var v = Math.ceil(y0 / ys) * ys; v <= y1 + 1e-9; v += ys) {
      var yy = Y(v); ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
      ctx.fillText(fmt(v), padL - 4, yy);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    var xlabLeft = o.xlabel ? W - padR - ctx.measureText(o.xlabel).width - 22 : W;      // 末尾的刻度数字不要和横轴名字叠在一起
    var xs = niceStep(layout.t1 - layout.t0, compact ? 4 : 7);
    for (var tt = Math.ceil(layout.t0 / xs) * xs; tt <= layout.t1 + 1e-9; tt += xs) {
      var xx = X(tt); ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, padT + ph); ctx.stroke();
      if (!o.xlabel || xx < xlabLeft) ctx.fillText(fmt(tt), xx, padT + ph + 4);
    }
    if (o.xlabel) { ctx.textAlign = 'right'; ctx.fillText(o.xlabel, W - padR, padT + ph + 4); }
    // 曲线
    var upTo = o.upTo == null ? t.length - 1 : Math.min(t.length - 1, o.upTo);
    function drawLine(vals, color, dashed, width) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath(); var on = false;
      for (var i = 0; i <= upTo && i < vals.length; i++) {
        var vv = vals[i];
        if (!isFinite(vv)) { on = false; continue; }
        var px = X(t[i]), py = Math.max(padT - 2, Math.min(padT + ph + 2, Y(vv)));
        if (!on) { ctx.moveTo(px, py); on = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    // 区间带（敏感性分析）
    bands.forEach(function (b) {
      ctx.fillStyle = TC(b.color || '#4fc3f7'); ctx.globalAlpha = b.alpha || 0.2; ctx.beginPath();
      var i, cy = function (v) { return Math.max(padT - 2, Math.min(padT + ph + 2, Y(v))); };
      for (i = 0; i < b.lo.length; i++) { if (i) ctx.lineTo(X(t[i]), cy(b.hi[i])); else ctx.moveTo(X(t[i]), cy(b.hi[i])); }
      for (i = b.lo.length - 1; i >= 0; i--) ctx.lineTo(X(t[i]), cy(b.lo[i]));
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    });
    series.forEach(function (s, i) {
      var color = TC(s.color || COLORS[i % COLORS.length]);
      if (s.valuesB) drawLine(s.valuesB, color, true, 1.5);
      if (s.alpha) ctx.globalAlpha = s.alpha;
      drawLine(s.values, color, !!s.dashed, s.width || 2);
      ctx.globalAlpha = 1;
    });
    // 时间光标
    if (o.cursorT != null && isFinite(o.cursorT)) {
      var cx = X(o.cursorT);
      ctx.strokeStyle = TC('#ffffff'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + ph); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = TC('#ffffff'); ctx.textAlign = cx > W - 60 ? 'right' : 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('t = ' + fmt(o.cursorT), cx + (cx > W - 60 ? -3 : 3), padT + ph - 2);
      if (o.cursorIdx != null) series.forEach(function (s, i) {
        var vv = s.values[o.cursorIdx]; if (!isFinite(vv)) return;
        ctx.fillStyle = TC(s.color || COLORS[i % COLORS.length]); ctx.beginPath(); ctx.arc(cx, Y(vv), 3.5, 0, Math.PI * 2); ctx.fill();
      });
    }
    // 图例
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    var ly0 = compact ? 8 : 9;
    lines.forEach(function (line, k) {
      line.forEach(function (it) {
        var ly = ly0 + k * lineH, color = TC(it.s.color || COLORS[it.i % COLORS.length]);
        ctx.fillStyle = color; ctx.fillRect(it.x, ly - 2, 12, 4);
        ctx.fillStyle = TC('#c3cdd9'); ctx.fillText(it.s.name || it.s.id, it.x + 16, ly);
      });
    });
    if (o.legendB) { ctx.fillStyle = TC('#8b98a8'); ctx.textAlign = 'right'; ctx.fillText(o.legendB, W - padR, ly0 + (series.length ? (lines.length - 1) * lineH : 0)); }
    return layout;
  }

  function phase(canvas, o) {
    var f = fit(canvas), ctx = f.ctx, W = f.w, H = f.h;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = TC('#0b1016'); ctx.fillRect(0, 0, W, H);
    var padL = 50, padR = 12, padT = 12, padB = 28, pw = W - padL - padR, ph = H - padT - padB;
    ctx.font = '11px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
    if (!o.x || !o.y || !o.x.length) { ctx.fillStyle = TC('#8b98a8'); ctx.fillText(o.empty || '选两个存量看相图', padL + 8, padT + 24); return; }
    var xr = range([o.x, o.xb]), yr = range([o.y, o.yb]);
    function X(v) { return padL + (v - xr[0]) / (xr[1] - xr[0]) * pw; }
    function Y(v) { return padT + (yr[1] - v) / (yr[1] - yr[0]) * ph; }
    ctx.strokeStyle = TC('#1d2634'); ctx.fillStyle = TC('#8b98a8'); ctx.lineWidth = 1;
    var xs = niceStep(xr[1] - xr[0], 5), ys = niceStep(yr[1] - yr[0], 4);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var v = Math.ceil(xr[0] / xs) * xs; v <= xr[1] + 1e-9; v += xs) { var xx = X(v); ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, padT + ph); ctx.stroke(); ctx.fillText(fmt(v), xx, padT + ph + 4); }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (v = Math.ceil(yr[0] / ys) * ys; v <= yr[1] + 1e-9; v += ys) { var yy = Y(v); ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke(); ctx.fillText(fmt(v), padL - 4, yy); }
    ctx.fillStyle = TC('#c3cdd9'); ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText((o.names && o.names[0]) || 'x', W - padR, padT + ph + 4);
    ctx.textAlign = 'left'; ctx.fillText((o.names && o.names[1]) || 'y', padL + 4, padT + 2);
    function trace(xa, ya, color, dashed, upTo) {
      ctx.strokeStyle = color; ctx.lineWidth = dashed ? 1.3 : 2; ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath(); var on = false, n = upTo == null ? xa.length : Math.min(xa.length, upTo + 1);
      for (var i = 0; i < n; i++) { if (!isFinite(xa[i]) || !isFinite(ya[i])) { on = false; continue; } var px = X(xa[i]), py = Y(ya[i]); if (!on) { ctx.moveTo(px, py); on = true; } else ctx.lineTo(px, py); }
      ctx.stroke(); ctx.setLineDash([]);
    }
    if (o.xb && o.yb) trace(o.xb, o.yb, TC('#8b98a8'), true);
    var color = o.color || TC('#ffd54f');
    trace(o.x, o.y, color, false, o.cursorIdx);
    // 起点、当前点、方向箭头
    ctx.fillStyle = TC('#5fd39a'); ctx.beginPath(); ctx.arc(X(o.x[0]), Y(o.y[0]), 4, 0, Math.PI * 2); ctx.fill();
    var ci = o.cursorIdx == null ? o.x.length - 1 : Math.min(o.x.length - 1, o.cursorIdx);
    if (isFinite(o.x[ci]) && isFinite(o.y[ci])) {
      ctx.fillStyle = TC('#ffffff'); ctx.beginPath(); ctx.arc(X(o.x[ci]), Y(o.y[ci]), 4.5, 0, Math.PI * 2); ctx.fill();
      var j = Math.max(0, ci - Math.max(1, Math.floor(o.x.length / 50)));
      var dx = X(o.x[ci]) - X(o.x[j]), dy = Y(o.y[ci]) - Y(o.y[j]), L = Math.hypot(dx, dy);
      if (L > 2) {
        var ux = dx / L, uy = dy / L, hx = X(o.x[ci]), hy = Y(o.y[ci]);
        ctx.strokeStyle = TC('#ffffff'); ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(hx - ux * 10 - uy * 5, hy - uy * 10 + ux * 5); ctx.lineTo(hx, hy); ctx.lineTo(hx - ux * 10 + uy * 5, hy - uy * 10 - ux * 5); ctx.stroke();
      }
    }
  }

  function hitX(layout, px) {
    if (!layout) return null;
    var fr = (px - layout.padL) / layout.pw;
    fr = Math.max(0, Math.min(1, fr));
    return layout.t0 + fr * (layout.t1 - layout.t0);
  }

  root.Charts = { timeSeries: timeSeries, phase: phase, fit: fit, hitX: hitX, COLORS: COLORS, fmt: fmt };
})(typeof window !== 'undefined' ? window : this);
