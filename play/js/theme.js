/* 深色 / 浅色主题。画布（回路图、存量流量图、曲线）里的颜色都写成深色主题下的值，画的时候经过 Theme.c()：
 * 深色主题原样返回；浅色主题按同一条规则换成对应的浅色主题颜色（中性色反转明度，彩色压到白底上看得清的明度）。
 * 界面（CSS）用同一条规则生成的变量表，见 css/studio.css 里的变量表。
 *   Theme.get() -> 'dark' | 'light'；Theme.set(name)；Theme.toggle()；Theme.c('#rrggbb') -> 当前主题下的颜色
 *   Theme.onChange(fn)；Theme.light('#rrggbb') -> 浅色主题下的对应色（给生成 CSS 用）
 */
(function (root) {
  'use strict';
  var KEY = 'sdl_theme', cur = 'dark', cache = {}, subs = [];
  var FIX = { '#ffffff': '#1b2430', '#fff': '#1b2430', '#ffd54f': '#b06f00', '#eef3f8': '#141b24', '#0b1016': '#ffffff', '#0f141b': '#f1f3f8', '#1d2634': '#e6eaf1', '#1a1400': '#ffffff',
              '#4fc3f7': '#0277bd', '#ff8a65': '#d84315', '#81c784': '#2e7d32', '#ba68c8': '#8e24aa', '#f06292': '#c2185b', '#a1887f': '#6d4c41',
              '#90a4ae': '#546e7a', '#dce775': '#8d8c1c', '#4db6ac': '#00897b', '#7fb3ff': '#1565c0', '#ffb199': '#c62828', '#ff6b6b': '#d32f2f', '#5fd39a': '#1b8a52' };

  function hex2hsl(h) {
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    var r = parseInt(h.substr(1, 2), 16) / 255, g = parseInt(h.substr(3, 2), 16) / 255, b = parseInt(h.substr(5, 2), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, s = 0, hue = 0, d = mx - mn;
    if (d > 1e-9) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hue = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? ((b - r) / d + 2) : ((r - g) / d + 4);
      hue /= 6;
    }
    return [hue, s, l];
  }
  function hsl2hex(h, s, l) {
    function f(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return '#' + [f(p, q, h + 1 / 3), f(p, q, h), f(p, q, h - 1 / 3)].map(function (v) { var x = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
  }
  function light(hex) {
    var k = String(hex).toLowerCase();
    if (FIX[k]) return FIX[k];
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(k)) return hex;
    var c = hex2hsl(k), h = c[0], s = c[1], l = c[2];
    if (l < 0.3) return hsl2hex(h, Math.min(s, 0.45), 1 - l * 0.62);            // 深色底 → 浅色底（保留一点色相）
    if (s < 0.25) return hsl2hex(h, s, Math.max(0.12, 1 - l));                  // 中性的字 / 线：反转明度
    return hsl2hex(h, Math.min(1, s * 1.05), Math.max(0.30, Math.min(0.46, 1 - l)));   // 彩色：压暗到白底上看得清
  }
  var DARK = { '#0b1016': '#0b0f1c', '#1d2634': '#19213a', '#ffd54f': '#fbbf24', '#0f141b': '#080b16', '#c3cdd9': '#c9d0e6', '#8b98a8': '#8d96b2' };
  function c(hex) { if (cur === 'dark') return DARK[hex] || hex; return cache[hex] || (cache[hex] = light(hex)); }
  function get() { return cur; }
  function set(name, silent) {
    cur = name === 'light' ? 'light' : 'dark';
    if (root.document && root.document.documentElement) root.document.documentElement.setAttribute('data-theme', cur);
    try { root.localStorage.setItem(KEY, cur); } catch (e) { /* 隐私模式 */ }
    if (!silent) subs.forEach(function (fn) { fn(cur); });
  }
  function toggle() { set(cur === 'dark' ? 'light' : 'dark'); return cur; }
  function onChange(fn) { subs.push(fn); }

  try {
    var qs = root.location && /[?&]theme=(light|dark)/.exec(root.location.search || '');
    var saved = qs ? qs[1] : root.localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') { cur = saved; }
    if (root.document) root.document.documentElement.setAttribute('data-theme', cur);
  } catch (e) { /* 没有 localStorage 也能用 */ }

  root.Theme = { get: get, set: set, toggle: toggle, c: c, light: light, onChange: onChange };
})(typeof window !== 'undefined' ? window : this);
