/* 内置模型库：方程与参数来自《系统动力学与未来预测》16 讲的配套演示程序（ch01…ch16 的 sim_* 函数），
 * 每个模型都注明来源讲次与函数名；tests/test_model_parity.py 用 Node 跑这里的 JS 引擎，和 Python 参考逐点对拍。
 *
 * 每个模型：{ id, name, chapter, source, about, exercise, time, elements, cld, plots, presets, watch }
 *   elements  见 engine.js；没有 x/y 的元素由 SDModels.autoLayout 自动排
 *   cld       {nodes:[名字...], edges:[[from, to, sign, delay?]...]}：手画的因果回路图（圆形布局）
 *   presets   3–4 档参数预设 [{name, params:{}, time:{}?, note}]
 *   watch     观看模式的脚本 {push: 回路图里先「推一下」的节点, caption: 一句解说}
 */
(function (root) {
  'use strict';

  function S(id, name, init, o) { return Object.assign({ type: 'stock', id: id, name: name, init: String(init) }, o || {}); }
  function F(id, name, eq, from, to, o) { return Object.assign({ type: 'flow', id: id, name: name, eq: eq, from: from || null, to: to || null }, o || {}); }
  function A(id, name, eq, o) { return Object.assign({ type: 'aux', id: id, name: name, eq: eq }, o || {}); }
  function P(id, name, value, min, max, step, o) { return Object.assign({ type: 'param', id: id, name: name, value: value, min: min, max: max, step: step }, o || {}); }
  function K(id, name, value) { return { type: 'param', id: id, name: name, value: value, min: value, max: value, step: 0, fixed: true }; }   // 固定常数
  function E(from, to, sign, delay) { return [from, to, sign, !!delay]; }

  var M = [];

  /* ------------------------------------------------------------ 第 3 讲 · 浴缸 */
  M.push({
    id: 'bathtub', name: '浴缸：存量就是记账', chapter: 3, source: 'ch03_stock_flow.py · sim_bathtub',
    about: '水位是存量，进水出水是流量：水位怎么变，只看净流量的正负——进水 = 出水时水位就平顶，和进水多大无关。',
    exercise: '把「第 4–8 分钟进水」拖到和出水一样大，看第二段水位变成平的；再拖到比出水小，看它下降。',
    time: { start: 0, end: 16, dt: 0.05, method: 'euler' },
    elements: [
      S('L', '水位 L（升）', 'L0', { min: 0 }),
      F('inflow', '进水', 'if(time < 4, in1, if(time < 8, in2, 0))', null, 'L'),
      F('outflow', '出水', 'out_rate', 'L', null),
      P('in1', '第 0–4 分钟进水（升/分）', 10, 0, 15, 0.5), P('in2', '第 4–8 分钟进水（升/分）', 4, 0, 15, 0.5),
      P('out_rate', '出水（升/分，全程恒定）', 4, 0, 15, 0.5), P('L0', '初始水位（升）', 40, 0, 100, 5),
      A('net', '净流量', 'inflow - outflow'),
    ],
    cld: { nodes: ['进水', '水位', '出水'], edges: [E('进水', '水位', 1), E('出水', '水位', -1)] },
    plots: { series: ['L', 'inflow', 'outflow'] },
    presets: [
      { name: '教材那组', params: { in1: 10, in2: 4, out_rate: 4, L0: 40 }, note: '先涨、再平、后降' },
      { name: '一直猛放水', params: { in1: 12, in2: 12, out_rate: 4, L0: 40 }, note: '净流量恒正，水位一直涨' },
      { name: '只出不进', params: { in1: 0, in2: 0, out_rate: 4, L0: 80 }, note: '水位匀速下降到 0 为止' },
      { name: '出水比进水大', params: { in1: 10, in2: 4, out_rate: 8, L0: 40 }, note: '第一段进水 10 > 8 还能涨一点' },
    ],
    watch: { push: '进水', caption: '浴缸没有回路：水位只是把净流量一点点攒起来。' },
  });

  /* ------------------------------------------------------------ 第 3 讲 · 步长 */
  M.push({
    id: 'drain', name: '步长 dt：方程没错，曲线却撒谎', chapter: 3, source: 'ch03_stock_flow.py · sim_drain',
    about: '线性排水 dL/dt = −L/τ 的欧拉积分：dt/τ 超过 2 就发散——方程一个字没改，只是步子迈太大。',
    exercise: '把右边时间设置里的 dt 从 1 调到 0.1（或把 τ 拖大），看曲线从乱跳变回光滑的指数衰减；对比「解析解」。',
    time: { start: 0, end: 6, dt: 1.0, method: 'euler' },
    elements: [
      S('L', '水位 L', 'L0', { min: -1e12, max: 1e12 }),
      F('drain', '排水', 'L / tau', 'L', null),
      P('tau', '排水时间常数 τ（分钟）', 0.4, 0.1, 2.0, 0.05), P('L0', '初始水位（升）', 50, 10, 100, 5),
      A('exact', '解析解 L0·e^(−t/τ)', 'L0 * exp(-time / tau)'),
    ],
    cld: { nodes: ['水位', '排水'], edges: [E('水位', '排水', 1), E('排水', '水位', -1)] },
    plots: { series: ['L', 'exact'] },
    presets: [
      { name: 'dt = 1（教材：爆炸）', params: { tau: 0.4, L0: 50 }, time: { dt: 1.0 }, note: 'dt/τ = 2.5 > 2，越算越大' },
      { name: 'dt = 0.5（震荡衰减）', params: { tau: 0.4, L0: 50 }, time: { dt: 0.5 }, note: '1 < dt/τ < 2：正负交替' },
      { name: 'dt = 0.1（基本准确）', params: { tau: 0.4, L0: 50 }, time: { dt: 0.1 }, note: 'dt ≤ τ/4 的经验法则' },
      { name: 'dt = 0.01（和解析解重合）', params: { tau: 0.4, L0: 50 }, time: { dt: 0.01 }, note: '' },
    ],
    watch: { push: '水位', caption: '一条调节回路，但步长太大时欧拉法会跨过平衡点，曲线正负乱跳。' },
  });

  /* ------------------------------------------------------------ 第 3 讲 · 碳浴缸 */
  M.push({
    id: 'carbon', name: '碳浴缸：排放减半，浓度为何还在涨', chapter: 3, source: 'ch03_stock_flow.py · sim_carbon',
    about: '排放是进水、自然吸收是出水：只要排放仍高于吸收，大气里的碳存量就继续涨；减排目标要低于吸收线，浓度才会回落。',
    exercise: '把「减排目标」拖到吸收线（5.5）以下，看浓度曲线什么时候封顶、什么时候开始下降。',
    time: { start: 2025, end: 2100, dt: 1, method: 'euler', lock: true },
    elements: [
      S('added', '累计净流入（GtC）', '0'),
      F('emission', '排放', 'E0 + (target - E0) * clip((time - 2025) / max(yrs, 1), 0, 1)', null, 'added'),
      F('absorb_f', '自然净吸收', 'absorb', 'added', null),
      P('E0', '2025 年排放（GtC/年）', 11, 5, 20, 0.5), P('target', '减排目标排放（GtC/年）', 5.5, 0, 12, 0.5),
      P('yrs', '用多少年减到目标', 40, 5, 75, 1), P('absorb', '自然净吸收（GtC/年）', 5.5, 0, 12, 0.5),
      A('ppm', '浓度（ppm）', '420 + added / 2.13'),
    ],
    cld: { nodes: ['排放', '大气碳存量', '吸收'], edges: [E('排放', '大气碳存量', 1), E('吸收', '大气碳存量', -1)] },
    plots: { series: ['ppm', 'emission', 'absorb_f'] },
    presets: [
      { name: '教材那组（减到吸收线）', params: { E0: 11, target: 5.5, yrs: 40, absorb: 5.5 }, note: '浓度涨到 473 ppm 后封顶' },
      { name: '减排慢一倍', params: { E0: 11, target: 5.5, yrs: 75, absorb: 5.5 }, note: '峰值浓度更高' },
      { name: '负排放', params: { E0: 11, target: 2.0, yrs: 40, absorb: 5.5 }, note: '目标低于吸收线，浓度才回落' },
      { name: '不减排', params: { E0: 11, target: 11, yrs: 40, absorb: 5.5 }, note: '' },
    ],
    watch: { push: '排放', caption: '碳浓度是存量：排放减半不等于浓度减半，只是涨得慢一点。' },
  });

  /* ------------------------------------------------------------ 第 3 讲 · 同一张图两种命运 */
  M.push({
    id: 'pop_res', name: '种群–资源：同一张回路图，两种命运', chapter: 3, source: 'ch03_stock_flow.py · sim_pop_res',
    about: '种群靠资源增长（R 回路），资源被消耗又会再生（两条 B 回路）：回路图完全一样，只差再生速率 ρ，结局却是共存或崩溃。',
    exercise: '把 ρ 从 0.15 拖到 0.004（化石地下水），看 S 型繁荣翻成过冲崩溃；再试 0.03 看震荡逼近。',
    time: { start: 0, end: 300, dt: 0.1, method: 'euler' },
    elements: [
      S('X', '种群 X', 'X0', { min: 0, max: 1e6 }), S('R', '资源 R', 'R0', { min: 0 }),
      F('births', '出生', 'g * X * (R / R0)', null, 'X'), F('deaths', '死亡', 'd * X', 'X', null),
      F('regen', '资源再生', 'rho * (R0 - R)', null, 'R'), F('consume', '消耗', 'c * X', 'R', null),
      P('rho', '资源再生速率 ρ', 0.15, 0.001, 0.3, 0.001), P('c', '单位种群的资源消耗率 c', 0.05, 0.01, 0.2, 0.005),
      P('g', '种群毛增长率 g', 0.08, 0.035, 0.2, 0.005), K('d', '自然死亡率 d', 0.03), K('X0', '初始种群', 2), K('R0', '资源上限 R0', 100),
    ],
    cld: { nodes: ['种群', '出生', '资源', '消耗', '再生'],
           edges: [E('种群', '出生', 1), E('出生', '种群', 1), E('资源', '出生', 1), E('种群', '消耗', 1), E('消耗', '资源', -1), E('资源', '再生', -1), E('再生', '资源', 1)] },
    plots: { series: ['X', 'R'], phase: ['X', 'R'] },
    presets: [
      { name: '命运 A：ρ = 0.15 共存', params: { rho: 0.15, c: 0.05, g: 0.08 }, note: '管理良好的渔场' },
      { name: '命运 B：ρ = 0.004 过冲崩溃', params: { rho: 0.004, c: 0.05, g: 0.08 }, note: '近乎不可再生' },
      { name: 'ρ = 0.03 震荡逼近', params: { rho: 0.03, c: 0.05, g: 0.08 }, note: '' },
      { name: '消耗翻倍', params: { rho: 0.15, c: 0.1, g: 0.08 }, note: '' },
    ],
    watch: { push: '种群', caption: '圈给方向，存量流量给答案：同一张图，参数不同，命运不同。' },
  });

  /* ------------------------------------------------------------ 第 4 讲 · 人口 */
  M.push({
    id: 'population', name: '人口：出生、死亡、迁入', chapter: 4, source: 'ch04_sd_python.py · simulate / population_flows / crowded_flows',
    about: '三十行引擎跑的第一个模型：出生是 R 回路，死亡是 B 回路，净迁入是外生流量；r = b − d 的正负决定三种命运。',
    exercise: '把出生率拖到 2.5%，再把 dt 调到 10 年，对比欧拉和 RK4（右边「方法」切换）：欧拉低估约 12%，RK4 几乎不受影响。',
    time: { start: 0, end: 100, dt: 0.5, method: 'euler' },
    elements: [
      S('P', '人口 P（百万）', 'P0'),
      F('births', '出生', 'if(crowd > 0, b * (1 - P / Kc), b) * P', null, 'P'),
      F('deaths', '死亡', 'd * P', 'P', null),
      F('migration', '净迁入', 'M', null, 'P'),
      P('b', '出生率 b（1/年）', 0.017, 0, 0.05, 0.001), P('d', '死亡率 d（1/年）', 0.008, 0, 0.05, 0.001),
      P('M', '净迁入 M（百万人/年）', 0.2, -2, 3, 0.1), P('P0', '初始人口（百万）', 100, 10, 500, 10),
      P('crowd', '拥挤版（出生率随 P/K 下降）0/1', 0, 0, 1, 1), P('Kc', '拥挤上限 K', 800, 200, 2000, 50),
    ],
    cld: { nodes: ['人口', '出生', '死亡'], edges: [E('人口', '出生', 1), E('出生', '人口', 1), E('人口', '死亡', 1), E('死亡', '人口', -1)] },
    plots: { series: ['P', 'births', 'deaths'] },
    presets: [
      { name: '教材中生育', params: { b: 0.017, d: 0.008, M: 0.2, P0: 100, crowd: 0 }, note: 'r = 0.9%，指数增长' },
      { name: '高生育 b = 2.5%', params: { b: 0.025, d: 0.008, M: 0.2, P0: 100, crowd: 0 }, note: '' },
      { name: '低生育 b = 0.5%', params: { b: 0.005, d: 0.008, M: 0.2, P0: 100, crowd: 0 }, note: '迁入托底' },
      { name: '拥挤版 K = 800', params: { b: 0.025, d: 0.008, M: 0.2, P0: 100, crowd: 1, Kc: 800 }, time: { end: 800 }, note: '跑 800 年看平台' },
    ],
    watch: { push: '人口', caption: '出生的 R 回路和死亡的 B 回路同时在转，谁强谁说了算。' },
  });

  /* ------------------------------------------------------------ 第 5 讲 · 指数 / logistic */
  M.push({
    id: 'exponential', name: '指数增长：纯增强回路', chapter: 5, source: 'ch05_classic_models.py · sim_exponential',
    about: 'dX/dt = rX：存量越大增得越快，倍增时间 = ln2/r，与起点无关。',
    exercise: '把 r 翻倍，看倍增时间减半；把时长拉到 120 以后，纵轴会被末段撑爆——这就是线性直觉失效的原因。',
    time: { start: 0, end: 120, dt: 0.1, method: 'rk4' },
    elements: [
      S('X', '存量 X', 'X0'), F('growth', '增长', 'r * X', null, 'X'),
      P('r', '增长率 r', 0.10, 0.01, 0.5, 0.01), P('X0', '初始存量', 1, 0.1, 50, 0.1),
      A('doubling', '倍增时间 ln2/r', 'ln(2) / r'),
    ],
    cld: { nodes: ['存量', '增长'], edges: [E('存量', '增长', 1), E('增长', '存量', 1)] },
    plots: { series: ['X', 'growth'] },
    presets: [
      { name: '教材 r = 0.10', params: { r: 0.1, X0: 1 }, note: '倍增 6.9' },
      { name: 'r = 0.05', params: { r: 0.05, X0: 1 }, note: '' },
      { name: 'r = 0.20', params: { r: 0.2, X0: 1 }, note: '' },
    ],
    watch: { push: '存量', caption: '增强回路：推一下，信号越转越大。' },
  });
  M.push({
    id: 'logistic', name: 'Logistic：R 与 B 争夺同一个流量', chapter: 5, source: 'ch05_classic_models.py · sim_logistic',
    about: 'dX/dt = rX(1 − X/K)：早期像指数（R 占上风），接近承载力 K 时拥挤的 B 回路接管；拐点永远在 K/2，增速峰值 rK/4。',
    exercise: '把 K 从 100 拖到 300，看拐点跟着移到 150；在相图里看增速在 K/2 处最高。',
    time: { start: 0, end: 120, dt: 0.1, method: 'rk4' },
    elements: [
      S('X', '存量 X', 'X0'),
      A('crowding', '拥挤程度 X/K', 'X / Kcap'),
      F('growth', '净增长', 'r * X * (1 - crowding)', null, 'X'),
      P('r', '增长率 r', 0.10, 0.01, 0.5, 0.01), P('Kcap', '承载力 K', 100, 20, 300, 5), P('X0', '初始存量', 1, 0.1, 50, 0.1),
    ],
    cld: { nodes: ['存量', '净增长', '拥挤程度'], edges: [E('存量', '净增长', 1), E('净增长', '存量', 1), E('存量', '拥挤程度', 1), E('拥挤程度', '净增长', -1)] },
    plots: { series: ['X', 'growth'], phase: ['X', 'growth'] },
    presets: [
      { name: '教材 r = 0.10, K = 100', params: { r: 0.1, Kcap: 100, X0: 1 }, note: '' },
      { name: 'K = 300', params: { r: 0.1, Kcap: 300, X0: 1 }, note: '拐点移到 150' },
      { name: 'r = 0.3', params: { r: 0.3, Kcap: 100, X0: 1 }, note: '更早饱和' },
      { name: '从 K 之上开始', params: { r: 0.1, Kcap: 100, X0: 50 }, note: '' },
    ],
    watch: { push: '存量', caption: 'R 和 B 共用一个流量：谁占上风由存量和 K 的距离决定。' },
  });

  /* ------------------------------------------------------------ 第 5 讲 · SIR */
  M.push({
    id: 'sir', name: 'SIR 传染：R₀ 跨过 1 的那一刻', chapter: 5, source: 'ch05_classic_models.py · sim_sir / exp_sir_r0',
    about: '感染是 R 回路（感染者越多传得越快），康复是 B 回路；R₀ = β/γ < 1 时疫情自灭，> 1 时先冲过群体免疫阈值再回落。',
    exercise: '把 β 从 0.5 拖到 0.15（R₀ = 0.75），看感染曲线塌掉；再拖「接种覆盖率」看有效再生数 Rₑ 怎么降到 1 以下。',
    time: { start: 0, end: 200, dt: 0.1, method: 'euler' },
    elements: [
      S('S', '易感者 S', '(1 - vacc) * (1 - I0_pct / 100)', { min: 0 }),
      S('I', '感染者 I', 'I0_pct / 100', { min: 0 }),
      S('R', '康复者 R', 'max(0, 1 - (1 - vacc) * (1 - I0_pct / 100) - I0_pct / 100)'),
      F('infection', '感染', 'beta * S * I', 'S', 'I'),
      F('recovery', '康复', 'gamma * I', 'I', 'R'),
      P('beta', '传染率 β（每天每个感染者传染几人）', 0.5, 0.02, 1.5, 0.01), P('gamma', '康复率 γ（1/感染天数）', 0.2, 0.02, 1.0, 0.01),
      P('vacc', '事前接种覆盖率', 0, 0, 0.95, 0.05), P('I0_pct', '初始感染者占比（%）', 0.1, 0.001, 5, 0.001),
      A('R0', '基本再生数 R₀ = β/γ', 'beta / gamma'), A('Re', '有效再生数 Rₑ = R₀·S', 'beta / gamma * S'),
    ],
    cld: { nodes: ['易感者', '感染', '感染者', '康复'],
           edges: [E('易感者', '感染', 1), E('感染', '易感者', -1), E('感染', '感染者', 1), E('感染者', '感染', 1), E('感染者', '康复', 1), E('康复', '感染者', -1)] },
    plots: { series: ['S', 'I', 'R'], phase: ['S', 'I'] },
    presets: [
      { name: '教材 R₀ = 2.5', params: { beta: 0.5, gamma: 0.2, vacc: 0, I0_pct: 0.1 }, note: '' },
      { name: 'R₀ = 6（β = 1.2）', params: { beta: 1.2, gamma: 0.2, vacc: 0, I0_pct: 0.1 }, note: '峰值约 54%' },
      { name: 'R₀ = 1.5（β = 0.3）', params: { beta: 0.3, gamma: 0.2, vacc: 0, I0_pct: 0.1 }, note: '峰值约 6%' },
      { name: 'R₀ < 1：疫情熄灭', params: { beta: 0.15, gamma: 0.2, vacc: 0, I0_pct: 0.1 }, note: '' },
    ],
    watch: { push: '感染者', caption: '感染者越多传得越快（R），同时康复在把人搬走（B）。' },
  });

  /* ------------------------------------------------------------ 第 5 讲 · Bass */
  M.push({
    id: 'bass', name: 'Bass 扩散：广告拉来的和口碑劝来的', chapter: 5, source: 'ch05_classic_models.py · bass_cum（解析解）',
    about: '采用率 = (p + q·A/m)(m − A)：p 是创新系数（广告/媒体），q 是模仿系数（口碑，R 回路），市场总量 m 封顶（B 回路）。',
    exercise: '把 q 拖到 0 看纯广告的指数饱和曲线；把 p 拖到 0 看口碑起步要多久；对比「创新者」和「模仿者」两条流量。',
    time: { start: 0, end: 20, dt: 0.05, method: 'rk4' },
    elements: [
      S('A', '累计采用者 A（百万台）', '0'),
      A('innovators', '创新者（广告拉来的）', 'p * (m - A)'), A('imitators', '模仿者（口碑劝来的）', 'q * A / m * (m - A)'),
      F('adoption', '采用', 'innovators + imitators', null, 'A'),
      P('p', '创新系数 p', 0.02, 0.001, 0.2, 0.001), P('q', '模仿系数 q', 0.60, 0.05, 1.5, 0.01), P('m', '市场总量 m（百万台）', 39, 10, 120, 0.5),
    ],
    cld: { nodes: ['累计采用者', '模仿者', '采用', '剩余市场', '创新者'],
           edges: [E('累计采用者', '模仿者', 1), E('模仿者', '采用', 1), E('采用', '累计采用者', 1), E('累计采用者', '剩余市场', -1), E('剩余市场', '模仿者', 1), E('剩余市场', '创新者', 1), E('创新者', '采用', 1)] },
    plots: { series: ['A', 'innovators', 'imitators'] },
    presets: [
      { name: '教材 p=0.02, q=0.60, m=39', params: { p: 0.02, q: 0.6, m: 39 }, note: '美国彩电 1963–1970' },
      { name: '只有广告（q = 0.05）', params: { p: 0.02, q: 0.05, m: 39 }, note: '' },
      { name: '只靠口碑（p = 0.001）', params: { p: 0.001, q: 0.6, m: 39 }, note: '起步极慢' },
      { name: '市场更大 m = 80', params: { p: 0.02, q: 0.6, m: 80 }, note: '' },
    ],
    watch: { push: '累计采用者', caption: '口碑是增强回路，剩余市场是调节回路：S 曲线由此而来。' },
  });

  /* ------------------------------------------------------------ 第 5 讲 · Lotka-Volterra */
  M.push({
    id: 'lv', name: '捕食者–猎物：一圈永不收敛的轨道', chapter: 5, source: 'ch05_classic_models.py · sim_lv / lv_euler',
    about: 'dx/dt = αx − βxy，dy/dt = δxy − γy：平衡点 (γ/δ, α/β) 被轨道包围却永不到达；用欧拉法会把闭环推成外旋螺线。',
    exercise: '打开右边的相图看闭合轨道；把方法切成「欧拉」并把 dt 调到 0.1，看轨道外旋（第 3 讲步长问题的 LV 版）。',
    time: { start: 0, end: 40, dt: 0.02, method: 'rk4' },
    elements: [
      S('x', '猎物 x', '0.5 * gamma / delta', { min: 0, max: 1e9 }), S('y', '捕食者 y', '0.5 * alpha / beta', { min: 0, max: 1e9 }),
      F('prey_births', '猎物繁殖', 'alpha * x', null, 'x'), F('predation', '被捕食', 'beta * x * y', 'x', null),
      F('pred_births', '捕食者繁殖', 'delta * x * y', null, 'y'), F('pred_deaths', '捕食者死亡', 'gamma * y', 'y', null),
      P('alpha', 'α 猎物繁殖率', 1.0, 0.2, 3.0, 0.05), P('beta', 'β 被捕食速率', 0.10, 0.02, 0.4, 0.01),
      P('delta', 'δ 捕食者从猎物获得的增长率', 0.075, 0.01, 0.3, 0.005), P('gamma', 'γ 捕食者死亡率', 1.5, 0.2, 4.0, 0.05),
    ],
    cld: { nodes: ['猎物', '被捕食', '捕食者', '捕食者繁殖'],
           edges: [E('猎物', '被捕食', 1), E('被捕食', '猎物', -1), E('捕食者', '被捕食', 1), E('猎物', '捕食者繁殖', 1), E('捕食者繁殖', '捕食者', 1), E('捕食者', '捕食者繁殖', 1)] },
    plots: { series: ['x', 'y'], phase: ['x', 'y'] },
    presets: [
      { name: '教材那组', params: { alpha: 1, beta: 0.1, delta: 0.075, gamma: 1.5 }, note: '平衡点 (20, 10)' },
      { name: '猎物繁殖更快', params: { alpha: 2, beta: 0.1, delta: 0.075, gamma: 1.5 }, note: '' },
      { name: '捕食更凶', params: { alpha: 1, beta: 0.3, delta: 0.075, gamma: 1.5 }, note: '' },
      { name: '欧拉外旋（方法改欧拉）', params: { alpha: 1, beta: 0.1, delta: 0.075, gamma: 1.5 }, time: { method: 'euler', dt: 0.1 }, note: '数值方法选错的假螺线' },
    ],
    watch: { push: '猎物', caption: '两条回路相互追逐、相位错开：捕食者峰值滞后猎物约四分之一周期。' },
  });

  /* ------------------------------------------------------------ 第 1 讲 · 淋浴 */
  M.push({
    id: 'shower', name: '淋浴调温：延迟导致过冲', chapter: 1, source: 'ch01_systems_thinking.py · sim_shower',
    about: '皮肤感到的水温是几秒前拧出来的：管道延迟 + 调节力度 = 冷了加、热了减、来回过冲。',
    exercise: '把管道延迟拖到 0 看一次到位；拖到 12 秒看震荡越来越大；再把调节力度减到 0.4 看它怎么稳下来。',
    time: { start: 0, end: 120, dt: 0.1, method: 'euler', lock: true },
    elements: [
      S('u', '把手开度 u（0–100）', '0', { min: 0, max: 100 }),
      A('u_eff', '到达的开度（延迟后）', 'delayfixed(u, delay_s, 0)'),
      A('T_out', '出水温度', 'T_cold + sens * u_eff'),
      F('adjust', '调节', 'gain * (T_goal - T_out)', null, 'u'),
      P('delay_s', '管道延迟（秒）', 6, 0, 15, 0.5), P('gain', '调节力度', 1.2, 0.1, 3, 0.1), P('T_goal', '目标水温（度）', 38, 25, 50, 1),
      K('T_cold', '冷水温度', 20), K('sens', '每单位开度升温（度）', 0.35),
    ],
    cld: { nodes: ['把手开度', '出水温度', '温差', '调节'],
           edges: [E('把手开度', '出水温度', 1, true), E('出水温度', '温差', -1), E('温差', '调节', 1), E('调节', '把手开度', 1)] },
    plots: { series: ['T_out', 'u'] },
    presets: [
      { name: '教材：延迟 6 秒', params: { delay_s: 6, gain: 1.2, T_goal: 38 }, note: '来回过冲几次才稳' },
      { name: '没有延迟', params: { delay_s: 0, gain: 1.2, T_goal: 38 }, note: '一次到位' },
      { name: '延迟 12 秒', params: { delay_s: 12, gain: 1.2, T_goal: 38 }, note: '越摆越大' },
      { name: '延迟 12 秒 + 轻手', params: { delay_s: 12, gain: 0.4, T_goal: 38 }, note: '慢慢来反而更快稳' },
    ],
    watch: { push: '出水温度', caption: '调节回路里加了延迟：信号晚到，动作过头，于是震荡。' },
  });

  /* ------------------------------------------------------------ 第 6 讲 · 延迟阶数 */
  M.push({
    id: 'delay_order', name: '延迟的阶数：同一个阶跃，三种响应', chapter: 6, source: 'ch06_delays.py · sim_delay_step',
    about: '平均延迟都是 τ，一阶延迟立刻动、三阶延迟先静默再 S 型、管道延迟整齐跳变：阶数就是通道里串了几个水池。',
    exercise: '把 n 从 1 拖到 12，看指数曲线一点点长出 S 形的肩膀；对比三条曲线到 90% 的时间。',
    time: { start: 0, end: 40, dt: 0.05, method: 'euler', lock: true },
    elements: [
      A('u', '入流（第 5 周阶跃）', 'if(time < 5, 100, u1)'),
      A('out1', '一阶延迟的出流', 'delay1(u, tau)'), A('out3', '三阶延迟的出流', 'delay3(u, tau)'),
      A('outn', 'n 阶延迟的出流', 'delayn(u, tau, n)'), A('outpipe', '管道延迟的出流', 'delayfixed(u, tau)'),
      P('tau', '平均延迟 τ（周）', 10, 2, 30, 0.5), P('u1', '阶跃后的入流（件/周）', 200, 0, 400, 10), P('n', '延迟阶数 n', 3, 1, 12, 1),
    ],
    cld: { nodes: ['入流', '在途量', '出流'], edges: [E('入流', '在途量', 1), E('在途量', '出流', 1, true), E('出流', '在途量', -1)] },
    plots: { series: ['u', 'out1', 'out3', 'outn', 'outpipe'] },
    presets: [
      { name: '教材：τ = 10，n = 3', params: { tau: 10, u1: 200, n: 3 }, note: '一阶到 90% 要 23 周、三阶 18 周、管道 10 周' },
      { name: 'n = 1', params: { tau: 10, u1: 200, n: 1 }, note: '' },
      { name: 'n = 12', params: { tau: 10, u1: 200, n: 12 }, note: '接近管道' },
      { name: 'τ = 20', params: { tau: 20, u1: 200, n: 3 }, note: '' },
    ],
    watch: { push: '入流', caption: '延迟不是一个数字，是一串水池：阶数决定前期有多静默。' },
  });

  /* ------------------------------------------------------------ 第 6 讲 · 啤酒游戏 */
  (function () {
    var tiers = [['r', '零售商'], ['w', '批发商'], ['d', '分销商'], ['f', '工厂']];
    var els = [
      A('demand', '终端需求', 'if(time >= 5, d1, d0)', { x: 60, y: 40 }),
      P('d1', '第 5 周起的终端需求（箱/周）', 8, 4, 20, 0.5), P('alpha', 'α 补库存的反应强度', 0.20, 0.02, 0.6, 0.01),
      P('beta', 'β 在途量记得几成', 0.30, 0, 1, 0.05), P('theta', 'θ 需求预测的平滑系数', 0.25, 0.05, 1, 0.05),
      P('info', '信息共享（各级直接看终端需求）0/1', 0, 0, 1, 1), K('d0', '原来的需求', 4), K('cover', '期望库存周数', 4),
    ];
    tiers.forEach(function (tr, i) {
      var k = tr[0], nm = tr[1], y0 = 110 + i * 120;
      var up = i < 3 ? tiers[i + 1][0] : null;
      var inc = i === 0 ? 'demand' : 'delayfixed(ord_' + tiers[i - 1][0] + ', 1, d0)';
      var arr = i < 3 ? 'delayfixed(ship_' + up + ', 2, d0)' : 'delayfixed(ord_f, 3, d0)';
      els.push(
        S('inv_' + k, nm + '库存', 'cover * d0', { x: 180, y: y0 }),
        S('back_' + k, nm + '缺货', '0', { x: 420, y: y0 }),
        S('fc_' + k, nm + '需求预测', 'd0', { x: 640, y: y0 }),
        S('sl_' + k, nm + '在途量', '3 * d0', { x: 880, y: y0 }),
        A('inc_' + k, nm + '收到的订单', inc, { x: 300, y: y0 - 48 }),
        F('arr_' + k, nm + '到货', arr, null, 'inv_' + k, { x: 90, y: y0 }),
        A('due_' + k, nm + '应发', 'back_' + k + ' + inc_' + k, { x: 420, y: y0 - 48 }),
        F('ship_' + k, nm + '发货', 'min(inv_' + k + ' + arr_' + k + ', due_' + k + ')', 'inv_' + k, null, { x: 270, y: y0 }),
        F('newo_' + k, nm + '新订单入账', 'inc_' + k, null, 'back_' + k, { x: 360, y: y0 + 40 }),
        F('fill_' + k, nm + '补发', 'ship_' + k, 'back_' + k, null, { x: 500, y: y0 + 40 }),
        A('sig_' + k, nm + '预测用的信号', 'if(info > 0, demand, inc_' + k + ')', { x: 560, y: y0 - 48 }),
        F('adj_' + k, nm + '预测修正', 'theta * (sig_' + k + ' - fc_' + k + ')', null, 'fc_' + k, { x: 560, y: y0 }),
        A('fcn_' + k, nm + '更新后预测', 'fc_' + k + ' + adj_' + k, { x: 720, y: y0 - 48 }),
        A('invn_' + k, nm + '发货后库存', 'inv_' + k + ' + arr_' + k + ' - ship_' + k, { x: 180, y: y0 + 48 }),
        A('backn_' + k, nm + '发货后缺货', 'back_' + k + ' + inc_' + k + ' - ship_' + k, { x: 420, y: y0 + 88 }),
        A('slm_' + k, nm + '到货后在途', 'sl_' + k + ' - arr_' + k, { x: 880, y: y0 + 48 }),
        A('ord_' + k, nm + '下单', 'max(0, fcn_' + k + ' + alpha * (cover * fcn_' + k + ' - invn_' + k + ' + backn_' + k + ') + alpha * beta * (fcn_' + k + ' * 3 - slm_' + k + '))', { x: 760, y: y0 + 60 }),
        F('sl_in_' + k, nm + '订单进入在途', 'ord_' + k, null, 'sl_' + k, { x: 800, y: y0 }),
        F('sl_out_' + k, nm + '到货离开在途', 'arr_' + k, 'sl_' + k, null, { x: 960, y: y0 }),
        A('net_' + k, nm + '净库存', 'invn_' + k + ' - backn_' + k, { x: 60, y: y0 + 48 })
      );
    });
    M.push({
      id: 'beer', name: '啤酒游戏：四级供应链的牛鞭效应', chapter: 6, source: 'ch06_delays.py · sim_beer',
      about: '终端需求从 4 箱涨到 8 箱，四级供应链逐级放大订单：零售 1.9 倍、批发 3.8、分销 7.8、工厂 13.3——链上没有一个反派，只有延迟和「忘了在途量」。',
      exercise: '把 β（在途量记得几成）从 0.3 拖到 1.0，看工厂订单峰值降多少；再打开「信息共享」看放大倍数降到约 2.8。',
      time: { start: 0, end: 70, dt: 1, method: 'euler', lock: true },
      elements: els,
      cld: { nodes: ['库存', '库存缺口', '订单', '在途量', '到货', '上游订单'],
             edges: [E('库存', '库存缺口', -1), E('库存缺口', '订单', 1), E('订单', '在途量', 1), E('在途量', '到货', 1, true), E('到货', '库存', 1), E('到货', '在途量', -1), E('订单', '上游订单', 1, true)] },
      plots: { series: ['demand', 'ord_r', 'ord_w', 'ord_d', 'ord_f'] },
      presets: [
        { name: '教材那组', params: { d1: 8, alpha: 0.2, beta: 0.3, theta: 0.25, info: 0 }, note: '工厂订单放大 13.3 倍' },
        { name: '记住在途量 β = 1', params: { d1: 8, alpha: 0.2, beta: 1.0, theta: 0.25, info: 0 }, note: '' },
        { name: '轻手 α = 0.08', params: { d1: 8, alpha: 0.08, beta: 0.3, theta: 0.25, info: 0 }, note: '' },
        { name: '信息共享', params: { d1: 8, alpha: 0.2, beta: 0.3, theta: 0.25, info: 1 }, note: '放大倍数约 2.8' },
      ],
      watch: { push: '库存缺口', caption: '每一级都在「看到缺货就多订」，延迟让它们一起矫枉过正。' },
    });
  })();

  /* ------------------------------------------------------------ 第 6 讲 · 延迟负反馈相图 */
  M.push({
    id: 'dde', name: '反应强度 × 延迟：稳、摆、炸三分天下', chapter: 6, source: 'ch06_delays.py · sim_dde',
    about: 'dx/dt = −α[φ·x(t) + (1−φ)·x(t−τ)]：α·τ 小于 1/e 单调回零，介于 1/e 和 π/2 之间衰减振荡，超过 π/2 发散；φ 是「预判在途量」的比例。',
    exercise: '教材那组 α = 0.15、τ = 13（α·τ ≈ 1.95 > π/2）是发散的；把 τ 拖到 6 看衰减振荡，拖到 2 看单调回零；再把 φ 拖到 0.5 看预判怎么救场。',
    time: { start: 0, end: 120, dt: 0.05, method: 'euler', lock: true },
    elements: [
      S('x', '偏差 x', '1', { min: -1e120, max: 1e120 }),
      A('xd', '看到的偏差（τ 之前）', 'delayfixed(x, tau, 1)'),
      A('inpipe', '已下达、尚未显形的修正量', 'x - xd'),
      F('correct', '修正', '-alpha * (xd + phi * inpipe)', null, 'x'),
      P('alpha', '反应强度 α', 0.15, 0.02, 1.2, 0.01), P('tau', '延迟长度 τ（周）', 13, 0.5, 14, 0.5), P('phi', 'φ 预判在途量的比例', 0, 0, 1, 0.05),
      A('alpha_tau', 'α·τ', 'alpha * tau'),
    ],
    cld: { nodes: ['偏差', '看到的偏差', '修正'], edges: [E('偏差', '看到的偏差', 1, true), E('看到的偏差', '修正', -1), E('修正', '偏差', 1)] },
    plots: { series: ['x', 'xd'] },
    presets: [
      { name: '教材：α·τ ≈ 1.95 发散', params: { alpha: 0.15, tau: 13, phi: 0 }, note: '' },
      { name: 'α·τ = 0.9 衰减振荡', params: { alpha: 0.15, tau: 6, phi: 0 }, note: '' },
      { name: 'α·τ = 0.3 单调回零', params: { alpha: 0.15, tau: 2, phi: 0 }, note: '' },
      { name: '预判在途量 φ = 0.5', params: { alpha: 0.15, tau: 13, phi: 0.5 }, note: '同样的延迟，不再发散' },
    ],
    watch: { push: '偏差', caption: '最小的「调节回路 + 延迟」模型：α·τ 决定它是稳、是摆、还是炸。' },
  });

  /* ------------------------------------------------------------ 第 1 讲 · 头痛医头 */
  M.push({
    id: 'firm', name: '加班还是改流程：症状解与根本解', chapter: 1, source: 'ch01_systems_thinking.py · sim_firm',
    about: '需求上台阶后，症状解（加班）立刻见效却悄悄侵蚀团队能力；根本解（抽工时改进）先更痛、后更好。',
    exercise: '先看「症状解」积压怎么先降后升；切到「根本解」看前几周积压更高但之后彻底解决；把开始周拖到 30 看拖延的代价。',
    time: { start: 0, end: 104, dt: 0.25, method: 'euler' },
    elements: [
      S('B', '积压 B（件）', '40', { min: 0 }), S('Cap', '团队能力 C（正常 = 1）', '1', { min: 0.2 }),
      A('arrival', '到达的需求', 'if(time < 10, 100, demand)'),
      A('pressure', '积压压力', 'max(0, (B - 40) / 40)'),
      A('overtime', '加班比例', 'if(policy == 0, min(overtime_cap, 0.6 * pressure), 0)'),
      A('imp', '抽出改进的工时比例', 'if(policy == 1 && time >= start_week && Cap < 1.35, improve, 0)'),
      A('completion', '每周完成量', '100 * Cap * (1 + overtime) * (1 - imp)'),
      A('recovery', '倦怠恢复', '0.05 * max(0, 1 - Cap)'),
      F('arrival_f', '需求到达', 'arrival', null, 'B'), F('done', '完成', 'completion', 'B', null),
      F('cap_up', '能力提升', '0.30 * imp * (1.6 - Cap) + recovery', null, 'Cap'), F('cap_down', '加班消耗能力', '0.30 * overtime * Cap', 'Cap', null),
      P('policy', '方案：0 = 症状解（加班），1 = 根本解（改进）', 0, 0, 1, 1), P('improve', '根本解：抽出多少工时改进', 0.2, 0, 0.6, 0.05),
      P('start_week', '根本解：第几周开始', 0, 0, 60, 1), P('demand', '第 10 周起的需求（件/周）', 120, 100, 160, 5), P('overtime_cap', '症状解：加班上限', 0.35, 0, 0.6, 0.05),
    ],
    cld: { nodes: ['积压', '加班', '完成量', '团队能力'],
           edges: [E('积压', '加班', 1), E('加班', '完成量', 1), E('完成量', '积压', -1), E('加班', '团队能力', -1, true), E('团队能力', '完成量', 1)] },
    plots: { series: ['B', 'Cap', 'completion'] },
    presets: [
      { name: '症状解：加班', params: { policy: 0, improve: 0.2, start_week: 0, demand: 120, overtime_cap: 0.35 }, note: '先好后坏' },
      { name: '根本解：改进', params: { policy: 1, improve: 0.2, start_week: 0, demand: 120, overtime_cap: 0.35 }, note: '先坏后好' },
      { name: '根本解拖到第 30 周', params: { policy: 1, improve: 0.2, start_week: 30, demand: 120, overtime_cap: 0.35 }, note: '' },
      { name: '需求涨到 150', params: { policy: 0, improve: 0.2, start_week: 0, demand: 150, overtime_cap: 0.35 }, note: '' },
    ],
    watch: { push: '积压', caption: '加班的 B 回路马上见效，但它顺手启动了一条慢慢侵蚀能力的 R 回路。' },
  });

  /* ------------------------------------------------------------ 第 2 讲 · 四大基模 */
  M.push({
    id: 'limits', name: '基模 · 增长上限', chapter: 2, source: 'ch02_cld.py · sim_limits',
    about: '增长引擎（R）撞上承载极限（B）：引擎越猛，撞墙越早，上限本身不变。',
    exercise: '把 g 拖大，看两条曲线（温和引擎 g 和猛引擎 1.8g）谁先到一半：上限 K 一个字都没变。',
    time: { start: 0, end: 100, dt: 0.25, method: 'euler' },
    elements: [
      S('X', '温和引擎', '2'), S('X2', '猛引擎（1.8g）', '2'),
      F('g1', '温和增长', 'g * X * (1 - X / Kc)', null, 'X'), F('g2', '猛增长', '1.8 * g * X2 * (1 - X2 / Kc)', null, 'X2'),
      P('g', '增长引擎强度 g', 0.10, 0.02, 0.4, 0.01), P('Kc', '上限 K', 100, 20, 300, 5),
    ],
    cld: { nodes: ['成果', '增长行动', '限制因素'], edges: [E('成果', '增长行动', 1), E('增长行动', '成果', 1), E('成果', '限制因素', 1), E('限制因素', '成果', -1)] },
    plots: { series: ['X', 'X2'] },
    presets: [
      { name: '教材 g = 0.10', params: { g: 0.1, Kc: 100 }, note: '' },
      { name: 'g = 0.3', params: { g: 0.3, Kc: 100 }, note: '' },
      { name: '上限翻倍', params: { g: 0.1, Kc: 200 }, note: '' },
    ],
    watch: { push: '成果', caption: '增长上限：R 回路推，B 回路拉，杠杆在 B 回路那一边。' },
  });
  M.push({
    id: 'shifting', name: '基模 · 舍本逐末', chapter: 2, source: 'ch02_cld.py · sim_shifting',
    about: '症状解（止痛）见效快，却悄悄侵蚀根本能力；能力越差新问题越多，对症状解越依赖。',
    exercise: '把侵蚀速率拖到 0（止痛药无副作用），看依赖加深消失；拖到 0.002 看能力塌到底。',
    time: { start: 0, end: 104, dt: 0.25, method: 'euler' },
    elements: [
      S('Sx', '症状 S', '30', { min: 0, max: 400 }), S('Cap', '根本能力', '1', { min: 0.2 }),
      A('u', '症状解投入（止痛）', '0.5 * Sx'), A('inflow', '新问题', '10 + 20 * (1 - Cap)'),
      F('s_in', '新问题产生', 'inflow', null, 'Sx'), F('s_out', '症状消解', '0.35 * u + 7 * Cap', 'Sx', null),
      F('cap_up', '能力自然恢复', '0.0016 * (1 - Cap)', null, 'Cap'), F('cap_down', '症状解侵蚀能力', 'erode * u', 'Cap', null),
      P('erode', '症状解侵蚀能力的速率', 0.0004, 0, 0.002, 0.0001),
    ],
    cld: { nodes: ['问题症状', '症状解', '根本解', '根本能力', '副作用'],
           edges: [E('问题症状', '症状解', 1), E('症状解', '问题症状', -1), E('问题症状', '根本解', 1, true), E('根本解', '根本能力', 1), E('根本能力', '问题症状', -1), E('症状解', '副作用', 1, true), E('副作用', '根本能力', -1)] },
    plots: { series: ['Sx', 'Cap', 'u'] },
    presets: [
      { name: '教材 0.0004', params: { erode: 0.0004 }, note: '' },
      { name: '无副作用 0', params: { erode: 0 }, note: '' },
      { name: '重度依赖 0.002', params: { erode: 0.002 }, note: '' },
    ],
    watch: { push: '问题症状', caption: '舍本逐末：快的 B 回路赢了当下，慢的 R 回路输了未来。' },
  });
  M.push({
    id: 'commons', name: '基模 · 公地悲剧', chapter: 2, source: 'ch02_cld.py · sim_commons',
    about: '每条船都按自己的利润扩张（R），资源有临界密度 A，跌破后再生为负：总收获先冲高、再崩盘。',
    exercise: '把逐利扩张速度拖到 0.01，看资源来不来得及再生；拖到 0.15 看崩得多快。',
    time: { start: 0, end: 90, dt: 0.1, method: 'euler' },
    elements: [
      S('R', '资源 R', '90', { min: 0 }), S('Ef', '捕捞努力 E', '1', { min: 0.5, max: 60 }),
      A('regen', '再生（带临界密度）', 'r * R * (1 - R / Kc) * (R - Ac) / (Kc - Ac)'),
      A('harvest', '总收获', 'q * Ef * R'), A('profit', '单船利润', 'q * R - cost'),
      F('regen_f', '资源再生', 'regen', null, 'R'), F('harvest_f', '捕捞', 'harvest', 'R', null),
      F('expand', '逐利扩张', 'greed * Ef * profit', null, 'Ef'),
      P('greed', '逐利扩张速度', 0.05, 0, 0.15, 0.005),
      K('r', '再生率 r', 0.25), K('Kc', '承载量 K', 100), K('Ac', '临界密度 A', 15), K('q', '捕捞效率 q', 0.02), K('cost', '单船成本', 0.5),
    ],
    cld: { nodes: ['资源', '单船利润', '捕捞努力', '总收获'],
           edges: [E('资源', '单船利润', 1), E('单船利润', '捕捞努力', 1), E('捕捞努力', '总收获', 1), E('总收获', '资源', -1), E('资源', '总收获', 1)] },
    plots: { series: ['R', 'Ef', 'harvest'] },
    presets: [
      { name: '教材 0.05', params: { greed: 0.05 }, note: '' },
      { name: '克制 0.01', params: { greed: 0.01 }, note: '' },
      { name: '疯狂 0.15', params: { greed: 0.15 }, note: '' },
    ],
    watch: { push: '捕捞努力', caption: '公地悲剧：每个人的 R 回路合起来，把共享的存量推过临界点。' },
  });
  M.push({
    id: 'success', name: '基模 · 富者愈富', chapter: 2, source: 'ch02_cld.py · sim_success',
    about: '资源按绩效^α 分配：初始差距只有 8%，α 越大，赢家通吃越快。',
    exercise: '把 α 拖到 0（平均分配），看两条线重合；拖到 4 看差距多快拉开。',
    time: { start: 0, end: 30, dt: 0.1, method: 'euler' },
    elements: [
      S('PA', 'A 的绩效', '1.04', { min: 0 }), S('PB', 'B 的绩效', '0.96', { min: 0 }),
      A('wa', 'A 的权重', 'max(PA, 1e-6) ^ alpha'), A('wb', 'B 的权重', 'max(PB, 1e-6) ^ alpha'), A('sA', 'A 分到的份额', 'wa / (wa + wb)'),
      F('a_in', 'A 得到资源', '0.6 * sA', null, 'PA'), F('a_out', 'A 的损耗', '0.3 * PA', 'PA', null),
      F('b_in', 'B 得到资源', '0.6 * (1 - sA)', null, 'PB'), F('b_out', 'B 的损耗', '0.3 * PB', 'PB', null),
      P('alpha', '资源分配对绩效的敏感度 α', 2, 0, 4, 0.25),
    ],
    cld: { nodes: ['A 的绩效', '分给 A 的资源', '分给 B 的资源', 'B 的绩效'],
           edges: [E('A 的绩效', '分给 A 的资源', 1), E('分给 A 的资源', 'A 的绩效', 1), E('分给 A 的资源', '分给 B 的资源', -1), E('分给 B 的资源', 'B 的绩效', 1), E('B 的绩效', '分给 B 的资源', 1)] },
    plots: { series: ['PA', 'PB', 'sA'] },
    presets: [
      { name: '教材 α = 2', params: { alpha: 2 }, note: '' },
      { name: '平均分配 α = 0', params: { alpha: 0 }, note: '' },
      { name: '赢家通吃 α = 4', params: { alpha: 4 }, note: '' },
    ],
    watch: { push: 'A 的绩效', caption: '两条 R 回路争同一份资源：一个转起来，另一个就被抽空。' },
  });

  /* ------------------------------------------------------------ 第 7 讲 · 迷你世界模型 */
  M.push({
    id: 'world', name: '迷你世界模型：过冲与崩溃', chapter: 7, source: 'ch07_world_models.py · mini_world',
    about: '三存量教学模型（不是 World3）：资源只减不增、人口靠资源增长、污染滞后累积并压低福利——标准运行里警报 t≈74、人口峰 t≈84、污染峰 t≈100。',
    exercise: '把「政策启动时点」从 999 拖到 20，看节流 + 治污 + 稳人口的政策包能不能软着陆；再拖到 80 看窗口关闭。',
    time: { start: 0, end: 200, dt: 0.25, method: 'euler' },
    elements: [
      S('P', '人口 P', '1', { min: 1e-6 }), S('R', '资源 R', 'R0', { min: 0 }), S('Z', '污染 Z', '0', { min: 0 }),
      A('eff', '技术效率倍数', 'min(eff_cap, (1 + eff_g) ^ max(0, time - eff_start))'),
      A('active', '政策已启动', 'time >= t_policy'),
      A('c', '人均资源需求', 'if(active, c0 * pol_c, c0)'), A('pzz', '单位开采的污染', 'if(active, pz * pol_p, pz)'), A('b', '出生率', 'if(active, pol_b, b0)'),
      A('ease', '资源可得性', 'R / (R + Rh)'), A('ext', '开采', 'P * (c / eff) * ease'),
      A('w', '人均福利', 'ease * max(0, 1 - dmg * Z / Zc)'),
      A('birth', '出生率（含拥挤）', 'b * max(0, 1 - P / Pmax)'), A('death', '死亡率（含福利阈值）', 'd0 + min(kd * max(0, w_th - w), d_extra_max)'),
      F('births', '出生', 'birth * P', null, 'P'), F('deaths', '死亡', 'death * P', 'P', null),
      F('extraction', '开采', 'ext', 'R', null),
      F('pollute', '排污', 'pzz * ext', null, 'Z'), F('cleanup', '自净', 'Z / tau', 'Z', null),
      P('R0', '初始资源存量 R0', 1000, 200, 3000, 50), P('c0', '人均资源需求 c', 2.0, 0.3, 5, 0.1), P('tau', '污染自净时间常数 τ（年）', 40, 5, 150, 5),
      P('b0', '基础出生率 b0', 0.040, 0.015, 0.06, 0.002),
      P('t_policy', '政策启动时点（999 = 不干预）', 999, 0, 999, 1), P('pol_c', '节流：人均需求保留比例', 0.55, 0.2, 1, 0.05),
      P('pol_p', '治污：单位污染保留比例', 0.4, 0.1, 1, 0.05), P('pol_b', '稳人口：政策后的出生率', 0.012, 0.005, 0.045, 0.001),
      P('eff_g', '资源效率年进步率 g', 0, 0, 0.06, 0.002), P('eff_start', '技术启动延迟（年）', 0, 0, 100, 5), P('eff_cap', '效率天花板（倍）', 1000, 1.5, 1000, 0.5),
      K('Rh', '可得性半饱和点', 50), K('d0', '基础死亡率', 0.01), K('Pmax', '拥挤上限', 80), K('w_th', '福利温饱线', 0.6), K('kd', '死亡率对福利的敏感度', 0.25),
      K('d_extra_max', '额外死亡率封顶', 0.05), K('pz', '单位开采污染', 0.1), K('Zc', '污染参考量', 50), K('dmg', '污染对福利的折损', 0.6),
    ],
    cld: { nodes: ['人口', '开采', '资源', '资源可得性', '福利', '死亡率', '污染'],
           edges: [E('人口', '开采', 1), E('开采', '资源', -1), E('资源', '资源可得性', 1), E('资源可得性', '开采', 1), E('资源可得性', '福利', 1),
                   E('福利', '死亡率', -1), E('死亡率', '人口', -1), E('开采', '污染', 1, true), E('污染', '福利', -1)] },
    plots: { series: ['P', 'R', 'Z', 'w'] },
    presets: [
      { name: '标准运行（不干预）', params: { R0: 1000, c0: 2, tau: 40, b0: 0.04, t_policy: 999, eff_g: 0 }, note: '过冲—崩溃' },
      { name: '政策包 t = 20', params: { R0: 1000, c0: 2, tau: 40, b0: 0.04, t_policy: 20, pol_c: 0.55, pol_p: 0.4, pol_b: 0.012, eff_g: 0 }, note: '' },
      { name: '只靠技术 g = 1%', params: { R0: 1000, c0: 2, tau: 40, b0: 0.04, t_policy: 999, eff_g: 0.01, eff_start: 0, eff_cap: 1000 }, note: '' },
      { name: '资源翻倍', params: { R0: 2000, c0: 2, tau: 40, b0: 0.04, t_policy: 999, eff_g: 0 }, note: '只是推迟' },
    ],
    watch: { push: '人口', caption: '人口的 R 回路、资源耗竭的 B 回路、滞后的污染回路：三条转速不同的回路叠出过冲与崩溃。' },
  });

  /* ------------------------------------------------------------ 第 7 讲 · 承载力侵蚀 */
  M.push({
    id: 'erosion', name: '承载力侵蚀：从软着陆到硬崩溃', chapter: 7, source: 'ch07_world_models.py · carrying',
    about: 'dP/dt = gP(1 − P/K)，dK/dt = ρK(1 − K/K0) − εP：承载力自己能再生，也会被人口侵蚀；ε ≥ ρ 时不再有正平衡。',
    exercise: '把侵蚀率 ε 从 0 拖到 0.05（越过 ρ = 0.02），看平衡从 K* = K0(1 − ε/ρ) 一路掉到 0。',
    time: { start: 0, end: 300, dt: 0.25, method: 'euler' },
    elements: [
      S('P', '人口 P', '5', { min: 1e-6 }), S('Kc', '承载力 K', '100', { min: 0 }),
      F('growth', '人口增长', 'g * P * (1 - P / max(Kc, 1e-6))', null, 'P'),
      F('regen', '承载力再生', 'rho * Kc * (1 - Kc / K0)', null, 'Kc'), F('erode', '侵蚀', 'eps * P', 'Kc', null),
      P('eps', '侵蚀率 ε', 0.02, 0, 0.05, 0.001), P('rho', '承载力再生率 ρ', 0.02, 0.005, 0.06, 0.001), P('g', '人口增长率 g', 0.08, 0.02, 0.2, 0.01), K('K0', '承载力上限 K0', 100),
      A('Kstar', '解析平衡 K*', 'K0 * max(0, 1 - eps / max(rho, 1e-9))'),
    ],
    cld: { nodes: ['人口', '人口增长', '承载力', '侵蚀'],
           edges: [E('人口', '人口增长', 1), E('人口增长', '人口', 1), E('承载力', '人口增长', 1), E('人口', '侵蚀', 1), E('侵蚀', '承载力', -1)] },
    plots: { series: ['P', 'Kc', 'Kstar'], phase: ['P', 'Kc'] },
    presets: [
      { name: '教材 ε = 0.02', params: { eps: 0.02, rho: 0.02, g: 0.08 }, note: 'ε = ρ：归零' },
      { name: '软着陆 ε = 0.005', params: { eps: 0.005, rho: 0.02, g: 0.08 }, note: 'K* = 75' },
      { name: '硬崩溃 ε = 0.05', params: { eps: 0.05, rho: 0.02, g: 0.08 }, note: '' },
      { name: '不侵蚀 ε = 0', params: { eps: 0, rho: 0.02, g: 0.08 }, note: '' },
    ],
    watch: { push: '人口', caption: '人口越多侵蚀越重，承载力越低增长越慢：一条慢 B 回路决定落地软硬。' },
  });

  /* ------------------------------------------------------------ 第 9 讲 · 杠杆点 */
  M.push({
    id: 'economy', name: '资源经济：四个旋钮，四级杠杆', chapter: 9, source: 'ch09_leverage.py · sim_economy / msy_of',
    about: '采收产能 K 投资扩张（R），资源 R 再生带临界阈值（B）：不干预会过冲崩溃；参数（征税）、缓冲（注入储备）、结构（配额回路）、目标（停止扩张）四种干预效果差一个量级。',
    exercise: '把「干预类型」从 0 拨到 4 逐个试，固定 t = 20 动手；再把动手年份推迟到 70，看同样的配额还救不救得回来。',
    time: { start: 0, end: 200, dt: 0.1, method: 'euler', lock: true },
    elements: [
      S('R', '资源 R', 'R0', { min: 0 }), S('Kc', '采收产能 K', 'K0', { min: 0 }),
      A('active', '干预已启动', 'policy > 0 && time >= t_policy'),
      A('x', '资源占比 x = R/RMAX', 'R / RMAX'),
      A('e_now', '采收效率（参数干预：征税）', 'if(active && policy == 1, e * (1 - tax_pct / 100), e)'),
      A('ext0', '不设配额的采收', 'e_now * Kc * x'),
      A('quota', '可持续配额（结构干预）', 'quota_frac * msy * clip((x - allee) / max(xmsy - allee, 1e-9), 0, 1)'),
      A('extraction', '实际采收 Y', 'if(active && policy == 3, min(ext0, quota), ext0)'),
      A('inject', '注入储备（缓冲干预）', 'if(policy == 2, pulse(t_policy, dt) * (buffer_pct / 100) * RMAX / dt, 0)'),
      A('regen', '净再生（带临界阈值）', 'RCOEF * R * (x - allee) / (1 - allee) * (1 - x)'),
      A('s_now', '再投资率（目标干预：到 K_target 就只补折旧）', 'if(active && policy == 4 && Kc >= K_target, min(s, delta * Kc / max(extraction, 1e-9)), s)'),
      F('regen_f', '资源再生', 'regen', null, 'R'), F('extraction_f', '采收', 'extraction', 'R', null), F('inject_f', '注入储备', 'inject', null, 'R'),
      F('invest', '投资扩产', 's_now * extraction', null, 'Kc'), F('deprec', '折旧', 'delta * Kc', 'Kc', null),
      P('policy', '干预类型：0 不干预 1 征税 2 注入储备 3 配额 4 停止扩张', 0, 0, 4, 1), P('t_policy', '动手年份', 20, 5, 120, 5),
      P('tax_pct', '参数干预：采收税率（%）', 15, 0, 80, 5), P('buffer_pct', '缓冲干预：一次性注入储备（% 承载量）', 15, 0, 100, 5),
      P('quota_frac', '结构干预：配额松紧（× MSY）', 0.95, 0.5, 1.6, 0.05), P('K_target', '目标干预：产能停止扩张的水平', 19, 5, 60, 1),
      K('e', '采收效率 e', 0.5), K('s', '再投资率 s', 0.25), K('delta', '折旧率 δ', 0.05), K('R0', '初始资源', 950), K('K0', '初始产能', 3),
      K('RMAX', '资源承载上限', 1000), K('RCOEF', '再生速率系数', 0.05), K('allee', '临界阈值（占比）', 0.12), K('msy', '最大可持续产量 MSY', 6.92755185408), K('xmsy', 'MSY 对应的资源占比', 0.68848),
    ],
    cld: { nodes: ['采收产能', '采收', '资源', '再生', '投资'],
           edges: [E('采收产能', '采收', 1), E('采收', '资源', -1), E('资源', '采收', 1), E('资源', '再生', 1), E('再生', '资源', 1), E('采收', '投资', 1), E('投资', '采收产能', 1)] },
    plots: { series: ['R', 'Kc', 'extraction'] },
    presets: [
      { name: '不干预', params: { policy: 0, t_policy: 20 }, note: '过冲与崩溃' },
      { name: '参数：征税 15%', params: { policy: 1, t_policy: 20, tax_pct: 15 }, note: '只是推迟' },
      { name: '结构：配额 0.95 MSY', params: { policy: 3, t_policy: 20, quota_frac: 0.95 }, note: '' },
      { name: '目标：K 到 19 停止扩张', params: { policy: 4, t_policy: 20, K_target: 19 }, note: '' },
    ],
    watch: { push: '采收产能', caption: '投资—产能—采收的 R 回路追着资源的 B 回路跑；杠杆高低看你改的是数字还是回路。' },
  });

  /* ------------------------------------------------------------ 第 14 讲 · Amara */
  M.push({
    id: 'amara', name: 'Amara 定律：炒作快，能力慢', chapter: 14, source: 'ch14_ai_futures.py · amara',
    about: '预期 E 由炒作（R，强度随新奇度衰减）推高、被失望（B）拉回、再慢慢追上现实能力 K：短期高估、长期低估。',
    exercise: '把炒作强度 a 拖到 0 看预期只跟着能力慢慢爬；把失望强度 b 拖到 4 看幻灭谷有多深。',
    time: { start: 0, end: 30, dt: 0.005, method: 'euler' },
    elements: [
      S('Ex', '预期 E', '0.02', { min: 1e-4, max: 1 }), S('Kc', '真实能力 K', '0.02', { max: 1 }),
      A('nov', '新奇度 e^(−t/τ)', 'exp(-time / max(tau, 1e-6))'),
      F('hype', '炒作', 'a * nov * Ex * (1 - Ex)', null, 'Ex'), F('disappoint', '失望', 'b * max(0, Ex - Kc)', 'Ex', null),
      F('catchup', '认知追赶', 'c * (Kc - Ex)', null, 'Ex'), F('k_growth', '能力累积', 'r * Kc * (1 - Kc)', null, 'Kc'),
      P('a', '炒作强度 a', 6.0, 0, 12, 0.5), P('b', '失望强度 b', 1.4, 0, 4, 0.1), P('tau', '新奇度衰减常数 τ（年）', 2.5, 0.5, 10, 0.25),
      P('r', '能力累积速度 r', 0.30, 0.05, 1, 0.05), P('c', '认知追赶系数 c', 0.08, 0, 0.6, 0.02),
    ],
    cld: { nodes: ['预期', '炒作', '失望', '真实能力'],
           edges: [E('预期', '炒作', 1), E('炒作', '预期', 1), E('预期', '失望', 1), E('失望', '预期', -1), E('真实能力', '失望', -1), E('真实能力', '预期', 1, true)] },
    plots: { series: ['Ex', 'Kc'] },
    presets: [
      { name: '教材那组', params: { a: 6, b: 1.4, tau: 2.5, r: 0.3, c: 0.08 }, note: '先高估后低估' },
      { name: '没有炒作 a = 0', params: { a: 0, b: 1.4, tau: 2.5, r: 0.3, c: 0.08 }, note: '' },
      { name: '幻灭更深 b = 4', params: { a: 6, b: 4, tau: 2.5, r: 0.3, c: 0.08 }, note: '' },
      { name: '能力更快 r = 0.8', params: { a: 6, b: 1.4, tau: 2.5, r: 0.8, c: 0.08 }, note: '' },
    ],
    watch: { push: '预期', caption: '快的 R 回路（炒作）和慢的存量（能力）：错位就是 Amara 定律。' },
  });

  /* ------------------------------------------------------------ 第 16 讲 · 银行挤兑 */
  M.push({
    id: 'bank', name: '银行挤兑：预期接进增强回路', chapter: 16, source: 'ch16_ethics_futures.py · bank_run',
    about: '基本面健康的银行，谣言抬高感知风险 → 取款 → 排队与折价变现 → 风险看起来更高：自我实现的预言；存款保险把这条 R 回路剪断。',
    exercise: '把谣言强度从 0.44 一点点拖低，找到挤兑不再发生的临界点（约 0.35–0.38 之间）；把受保存款比例拖到 0.5 看同样的谣言为什么掀不起浪。',
    time: { start: 0, end: 60, dt: 1, method: 'euler', lock: true },
    elements: [
      S('D', '存款 D', 'D0', { min: 1e-9 }), S('L', '流动储备 L', 'liq * D0'), S('I', '非流动资产 I（贷款）', 'cover * D0 - liq * D0'), S('P', '感知风险 P', 'rumor', { min: 0, max: 1 }),
      A('gap', '储备缺口', 'liq * D - L'), A('move', '补充储备（按面值转换）', 'if(gap > 0, min(gap, refill * D0, I), 0)'),
      A('L1', '补充后的储备', 'L + move'), A('I1', '转换后的贷款', 'I - move'),
      A('w', '取款比例 w', 'w_base + (w_max - w_base) * (1 - insured) * sigmoid(bet * (P - theta))'),
      A('W', '当日取款需求', 'w * D'), A('cash', '现金兑付', 'min(L1, W)'), A('need', '储备不够的部分', 'W - cash'),
      A('book', '折价卖出的资产（账面）', 'if(need > 1e-12, min(need / max(1 - fire_sale, 1e-6), I1), 0)'),
      A('paid', '实际付出', 'cash + book * (1 - fire_sale)'), A('delay', '未能即时兑付的比例', 'if(W > 1e-12, need / W, 0)'),
      A('Dn', '付完后的存款', 'max(D - paid, 1e-9)'), A('Sr', '偿付能力比', '((L1 - cash) + (I1 - book)) / Dn'),
      A('queue', '排队信号', 'clip((w - w_base) / max(w_max - w_base, 1e-9), 0, 1)'), A('s_gap', '偿付能力缺口信号', 'clip((1.05 - Sr) / 0.15, 0, 1)'),
      A('rumor_t', '衰减中的谣言', 'rumor * exp(-(time + 1) / tau)'),
      A('target', '目标感知风险', 'clip(rumor_t + a_queue * queue + a_delay * clip(delay, 0, 1) + b_solv * s_gap, 0, 1)'),
      F('withdraw', '取款', 'paid', 'D', null), F('refill_f', '补充储备', 'move', null, 'L'), F('payout', '兑付', 'cash', 'L', null),
      F('transfer', '贷款转储备', 'move', 'I', null), F('sell', '折价变现', 'book', 'I', null), F('perceive', '风险感知更新', 'k * (target - P)', null, 'P'),
      P('rumor', '谣言强度（初始感知风险）', 0.44, 0, 1, 0.02), P('liq', '流动储备 / 存款', 0.20, 0.04, 0.6, 0.02), P('theta', '取款函数的拐点 θ', 0.45, 0.2, 0.8, 0.01),
      P('insured', '受保存款比例', 0, 0, 1, 0.05), P('fire_sale', '折价变现的折扣', 0.30, 0, 0.6, 0.05),
      K('D0', '初始存款', 100), K('cover', '总资产 / 存款', 1.1), K('k', '感知更新步长', 0.5), K('tau', '谣言衰减天数', 4), K('a_queue', '排队对风险的影响', 0.25),
      K('a_delay', '兑付延迟对风险的影响', 0.65), K('b_solv', '偿付缺口对风险的影响', 0.8), K('w_base', '日常取款比例', 0.002), K('w_max', '恐慌取款比例上限', 0.35),
      K('bet', '取款函数陡峭度', 14), K('refill', '每日补充储备上限（占 D0）', 0.015),
    ],
    cld: { nodes: ['感知风险', '取款', '排队与延迟', '折价变现', '偿付能力'],
           edges: [E('感知风险', '取款', 1), E('取款', '排队与延迟', 1), E('排队与延迟', '感知风险', 1), E('取款', '折价变现', 1), E('折价变现', '偿付能力', -1), E('偿付能力', '感知风险', -1)] },
    plots: { series: ['D', 'P', 'Sr'] },
    presets: [
      { name: '教材：谣言 0.44', params: { rumor: 0.44, liq: 0.2, theta: 0.45, insured: 0, fire_sale: 0.3 }, note: '挤兑发生' },
      { name: '谣言 0.35', params: { rumor: 0.35, liq: 0.2, theta: 0.45, insured: 0, fire_sale: 0.3 }, note: '临界点之下：挤兑不发生' },
      { name: '存款保险 50%', params: { rumor: 0.44, liq: 0.2, theta: 0.45, insured: 0.5, fire_sale: 0.3 }, note: '' },
      { name: '储备翻倍', params: { rumor: 0.44, liq: 0.4, theta: 0.45, insured: 0, fire_sale: 0.3 }, note: '' },
    ],
    watch: { push: '感知风险', caption: '两条 R 回路把「以为会倒」变成「真的倒了」：预测本身改变了被预测的系统。' },
  });

  /* ------------------------------------------------------------ 第 15 讲 · SD 外推预测 */
  M.push({
    id: 'ai_labor', name: 'AI 采用 → 任务自动化 → 岗位 → 再培训', chapter: 15, source: 'ch15_sd_forecasting.py · sim（六存量五回路）',
    about: '技术快（R1、R2）、制度中（B1 监管刹车）、人力慢（B2 再培训、R3 技能贬值）：技能谷、失业峰、自动化见顶不在同一年。⚠ 参数未做真实校准，只保证量级合理，用来回答方向与机理，不回答「哪年失业率多少」。',
    exercise: '把培训周期 τ_tr 从 6 年拖到 12 年看痛感深多少，拖回 2 年看错位怎么收窄；把 β 提到 6 看监管回路的回摆放大。',
    time: { start: 0, end: 20, dt: 0.02, method: 'euler' },
    elements: [
      S('A', 'AI 技术能力 A', '0.12', { min: 0, max: 1 }), S('I', '制度接纳度 I', '0.85', { min: 0, max: 1 }), S('Fa', '已自动化任务份额 F', '0.02', { min: 0, max: 1 }),
      S('L', '在岗劳动力 L', '97', { min: 0, max: 100 }), S('Sk', '技能存量 S', '0.55', { min: 0.02, max: 1 }), S('Pr', '社会与监管压力 P', '3 / 100', { min: 0 }),
      A('U', '待再培训劳动力 U', 'N0 - L'), A('u', '失业率 u', 'U / N0'),
      F('dP', '压力形成', '(u - Pr) / tau_P', null, 'Pr'),
      A('I_star', '目标接纳度（B1）', 'clip(I_cap - bet * Pr, 0.05, 1)'),
      F('dI', '制度调整', '(I_star - I) / tau_I', null, 'I'),
      F('dA', '能力增长（R2 利润再投资）', '(gA + rho * Fa) * A * (1 - A)', null, 'A'),
      A('Phi', '可自动化上限 Φ', 'cap * A * I * (1 - omega * 2 * Pr)'),
      F('dF', '部署（R1 规模经济）', '(1 + lam1 * Fa) / tau_F * (Phi - Fa)', null, 'Fa'),
      A('Dd', '岗位需求 D', 'N0 * (1 - sigma * Fa * (1 - eta * Sk))'),
      F('lay', '裁员', 'max(0, L - Dd) / tau_lay', 'L', null),
      A('vac', '空缺', 'max(0, Dd - L)'),
      F('rehire', '再就业（要技能）', 'hire * min(vac, U) * Sk', null, 'L'),
      A('Tr', '再培训投入（B2）', 'tr_base + tr_gain * Pr + omega * 1.5 * Fa'),
      F('training', '技能提升', 'Tr * (1 - Sk) / tau_tr', null, 'Sk'),
      F('skill_loss', '技能贬值（R3）', 'dep * Sk * u + obs * Sk * max(0, dF)', 'Sk', null),
      P('gA', '技术侧：AI 能力自增速率 g_A', 0.27, 0.1, 0.6, 0.01), P('tau_I', '制度侧：接纳时间常数 τ_I（年）', 4.0, 0.5, 12, 0.5),
      P('tau_tr', '人力侧：培训周期 τ_tr（年）', 6.0, 1.5, 12, 0.5), P('sigma', '任务侵蚀 → 岗位消减的传导系数 σ', 0.55, 0.1, 1, 0.05),
      P('bet', 'B1 社会压力对接纳度的压制强度 β', 2.0, 1, 8, 0.2), P('I_cap', '合规门槛 θ', 0.90, 0.3, 0.9, 0.05),
      P('tr_base', '基础再培训投入', 0.30, 0.3, 1.5, 0.05), P('omega', '目标杠杆：再培训纳入企业考核的权重 ω', 0, 0, 2, 0.1), P('cap', '技术可及上界 c', 1.0, 0.05, 1, 0.05),
      K('N0', '劳动力总量', 100), K('rho', '利润再投资加成', 0.3), K('tau_F', '部署时间常数', 1.2), K('lam1', '规模经济加成', 0.8), K('tau_P', '压力形成时间', 1.5),
      K('eta', '新岗位可吸收上限', 0.95), K('tau_lay', '裁员响应时间', 0.6), K('hire', '招聘速度系数', 0.9), K('tr_gain', '压力驱动的再培训投入', 2.5),
      K('dep', '失业造成的技能贬值率', 0.3), K('obs', '技术更迭造成的技能淘汰率', 2.5),
    ],
    cld: { nodes: ['AI 能力', '自动化份额', '岗位需求', '失业', '社会压力', '制度接纳度', '再培训投入', '技能'],
           edges: [E('AI 能力', '自动化份额', 1), E('自动化份额', 'AI 能力', 1), E('自动化份额', '岗位需求', -1), E('岗位需求', '失业', -1), E('失业', '社会压力', 1, true),
                   E('社会压力', '制度接纳度', -1, true), E('制度接纳度', '自动化份额', 1), E('社会压力', '再培训投入', 1), E('再培训投入', '技能', 1, true), E('技能', '岗位需求', 1), E('失业', '技能', -1)] },
    plots: { series: ['A', 'Fa', 'u', 'Sk', 'I'] },
    presets: [
      { name: '基准', params: { gA: 0.27, tau_I: 4, tau_tr: 6, sigma: 0.55, bet: 2, I_cap: 0.9, tr_base: 0.3, omega: 0, cap: 1 }, note: '' },
      { name: '培训周期 12 年', params: { gA: 0.27, tau_I: 4, tau_tr: 12, sigma: 0.55, bet: 2, I_cap: 0.9, tr_base: 0.3, omega: 0, cap: 1 }, note: '技能谷更深' },
      { name: '监管反应 β = 6', params: { gA: 0.27, tau_I: 4, tau_tr: 6, sigma: 0.55, bet: 6, I_cap: 0.9, tr_base: 0.3, omega: 0, cap: 1 }, note: '回摆放大' },
      { name: '目标杠杆 ω = 1', params: { gA: 0.27, tau_I: 4, tau_tr: 6, sigma: 0.55, bet: 2, I_cap: 0.9, tr_base: 0.3, omega: 1, cap: 1 }, note: '' },
    ],
    watch: { push: 'AI 能力', caption: '五条回路转速不同：技术快、制度中、人力慢，三个拐点因此错开。' },
  });

  /* ------------------------------------------------------------ 布局与工具 */
  function autoLayout(model) {
    var W = 1000, H = 560;
    var els = model.elements || [];
    var need = els.filter(function (e) { return e.x == null || e.y == null; });
    if (!need.length) return model;
    var stocks = els.filter(function (e) { return e.type === 'stock' }), flows = els.filter(function (e) { return e.type === 'flow' });
    var aux = els.filter(function (e) { return e.type === 'aux' }), params = els.filter(function (e) { return e.type === 'param' && !e.fixed });
    var consts = els.filter(function (e) { return e.type === 'param' && e.fixed }).concat(els.filter(function (e) { return e.type === 'lookup'; }));
    var byId = {}; els.forEach(function (e) { byId[e.id] = e; });
    var n = stocks.length, gapX = n ? W / (n + 1) : W / 2;
    stocks.forEach(function (s, i) { if (s.x == null) { s.x = Math.round(gapX * (i + 1)); s.y = 300; } });
    flows.forEach(function (f, i) {
      if (f.x != null) return;
      var a = f.from && byId[f.from], b = f.to && byId[f.to];
      if (a && b) { f.x = Math.round((a.x + b.x) / 2); f.y = Math.round((a.y + b.y) / 2); }
      else if (a) { f.x = a.x + 120; f.y = a.y + ((i % 2) ? 40 : -40); }
      else if (b) { f.x = b.x - 120; f.y = b.y + ((i % 2) ? 40 : -40); }
      else { f.x = 100 + i * 80; f.y = 420; }
    });
    // 流量在同一位置重叠时错开
    var used = {};
    flows.forEach(function (f) { var k = f.x + ',' + f.y; if (used[k]) { f.y += 56 * used[k]; } used[k] = (used[k] || 0) + 1; });
    var ax = aux.filter(function (e) { return e.x == null; });
    ax.forEach(function (e, i) { var cols = Math.max(1, Math.min(ax.length, 6)); e.x = Math.round(W / (cols + 1) * ((i % cols) + 1)); e.y = 110 + Math.floor(i / cols) * 70; });
    var px = params.filter(function (e) { return e.x == null; });
    px.forEach(function (e, i) { var cols = Math.max(1, Math.min(px.length, 7)); e.x = Math.round(W / (cols + 1) * ((i % cols) + 1)); e.y = 450 + Math.floor(i / cols) * 44; });
    var cx = consts.filter(function (e) { return e.x == null; });
    cx.forEach(function (e, i) { var cols = Math.max(1, Math.min(cx.length, 8)); e.x = Math.round(W / (cols + 1) * ((i % cols) + 1)); e.y = 520 + Math.floor(i / cols) * 30; });
    return model;
  }

  function circleLayout(cld) {
    var W = 1000, H = 560, names = cld.nodes.map(function (n) { return typeof n === 'string' ? n : n.id; });
    var nodes = cld.nodes.map(function (n, i) {
      if (typeof n !== 'string' && n.x != null) return n;
      var k = names.length, ang = -Math.PI / 2 + i * 2 * Math.PI / k;
      var rx = Math.min(360, 120 + 40 * k), ry = Math.min(200, 70 + 22 * k);
      return { id: typeof n === 'string' ? n : n.id, name: typeof n === 'string' ? n : (n.name || n.id), x: Math.round(W / 2 + rx * Math.cos(ang)), y: Math.round(H / 2 + ry * Math.sin(ang)) };
    });
    var edges = cld.edges.map(function (e) {
      if (!Array.isArray(e)) return e;
      return { from: e[0], to: e[1], sign: e[2] == null ? 1 : e[2], delay: !!e[3] };
    });
    var out = { nodes: nodes, edges: edges };
    if (cld.notes) out.notes = cld.notes;         // 写在图上的便签原样带走
    return out;
  }

  function deepCopy(o) { return JSON.parse(JSON.stringify(o)); }

  /* 取一个可直接编辑的模型副本（带布局、CLD 展开） */
  function get(id) {
    var src = M.filter(function (m) { return m.id === id; })[0];
    if (!src) return null;
    var m = deepCopy(src);
    autoLayout(m);
    m.cld = circleLayout(m.cld || { nodes: [], edges: [] });
    m.builtin = id;
    return m;
  }
  function list() { return M.map(function (m) { return { id: m.id, name: m.name, chapter: m.chapter, page: m.page || null, kind: m.kind || null, source: m.source, about: m.about, exercise: m.exercise, q: m.q || null }; }); }

  function blank() {
    return { id: 'custom', name: '我的模型', chapter: null, source: '自建', about: '', exercise: '',
             time: { start: 0, end: 50, dt: 0.25, method: 'euler' }, elements: [], cld: { nodes: [], edges: [] }, plots: { series: [] }, presets: [] };
  }

  root.SDModels = { all: M, get: get, list: list, blank: blank, autoLayout: autoLayout, circleLayout: circleLayout, deepCopy: deepCopy };
})(typeof window !== 'undefined' ? window : this);
