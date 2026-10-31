/* 因果回路图的闭合回路搜索与 R / B 判定。
 *
 *   Loops.find(nodeIds, edges, limit) -> [{nodes:[id...], edges:[edgeIndex...], sign:+1|-1|0, minus:n, delays:n, label:'R1'|'B1'}]
 *       edges: [{from, to, sign (+1 / -1 / 0=未定), delay(bool)}]
 *       只列简单回路（节点不重复），按回路长度排序；最多 limit 条（默认 200）。
 *   负号个数为偶数 → 增强回路 R（sign=+1）；奇数 → 调节回路 B（sign=-1）；含未定边 → sign=0（标「?」）。
 */
(function (root) {
  'use strict';

  function find(nodeIds, edges, limit) {
    limit = limit || 200;
    var index = {}; nodeIds.forEach(function (id, i) { index[id] = i; });
    var out = {};                       // 用于去重：同一回路的不同起点
    edges.forEach(function (e, i) { if (index[e.from] != null && index[e.to] != null) (out[e.from] = out[e.from] || []).push(i); });
    var cycles = [];
    var maxLen = Math.min(nodeIds.length, 14);

    function dfs(startIdx, curId, path, pathEdges, onPath) {
      if (cycles.length >= limit) return;
      var outs = out[curId] || [];
      for (var k = 0; k < outs.length; k++) {
        var ei = outs[k], e = edges[ei], nxt = e.to, ni = index[nxt];
        if (ni === startIdx) { cycles.push({ nodes: path.slice(), edges: pathEdges.concat(ei) }); if (cycles.length >= limit) return; continue; }
        if (ni < startIdx || onPath[nxt] || path.length >= maxLen) continue;
        onPath[nxt] = 1; path.push(nxt); pathEdges.push(ei);
        dfs(startIdx, nxt, path, pathEdges, onPath);
        path.pop(); pathEdges.pop(); onPath[nxt] = 0;
      }
    }
    for (var s = 0; s < nodeIds.length && cycles.length < limit; s++) {
      var onPath = {}; onPath[nodeIds[s]] = 1;
      dfs(s, nodeIds[s], [nodeIds[s]], [], onPath);
    }
    // 平行边（A→B 两条）会产生节点序列相同的回路：保留，但按边集合去重
    var seen = {}, uniq = [];
    cycles.forEach(function (c) {
      var key = c.edges.slice().sort(function (a, b) { return a - b; }).join(',');
      if (seen[key]) return; seen[key] = 1; uniq.push(c);
    });
    uniq.forEach(function (c) {
      var minus = 0, unknown = 0, delays = 0;
      c.edges.forEach(function (ei) { var e = edges[ei]; if (e.sign < 0) minus++; else if (!e.sign) unknown++; if (e.delay) delays++; });
      c.minus = minus; c.delays = delays; c.unknown = unknown;
      c.sign = unknown ? 0 : (minus % 2 === 0 ? 1 : -1);
    });
    uniq.sort(function (a, b) { return a.nodes.length - b.nodes.length || (b.sign - a.sign); });
    var nr = 0, nb = 0, nq = 0;
    uniq.forEach(function (c) { c.label = c.sign > 0 ? 'R' + (++nr) : c.sign < 0 ? 'B' + (++nb) : '?' + (++nq); });
    return uniq;
  }

  root.Loops = { find: find };
})(typeof window !== 'undefined' ? window : this);
