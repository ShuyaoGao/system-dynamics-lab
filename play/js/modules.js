/* 四个循序渐进的模块。每个模块是一个独立的 HTML（sd-1-loops.html …），用 <body data-module="..."> 选这里的一项。
 * 同一套程序，按模块收起用不到的部分：
 *   views   可用的画布（cld 回路图 / sfd 存量流量图）
 *   chart   是否显示曲线；dock 画布下面显示哪些东西；panels 右栏页签
 *   reader  是否带课程讲义；groups 左侧目录里的分组和案例（null = 全部案例按类别）
 *   tasks   练习任务（TASKS 里的 id）
 * 案例 id 来自 models.js、lecture.js（课程与讲义案例）和 lessons.js（模块一的入门小课）。 */
(function (root) {
  'use strict';
  var MODULES = {
    loops: {
      n: 1, file: 'sd-1-loops.html', title: '因果回路', full: '模块一 · 因果回路',
      tagline: '先把「圈」弄明白：箭头和 + / −、增强回路 R、调节回路 B、延迟为什么让人来回摆、几个回路怎么换班。这一模块只有回路图，没有方程和曲线。',
      learn: ['读懂因果箭头和 + / −', '数负号判断 R 还是 B', '「推一下」看回路怎么转', '延迟让调节回路振荡', '在真实问题里找回路'],
      views: ['cld'], chart: false, dock: { gain: true, files: true }, panels: ['about', 'loops', 'quiz'], reader: false,
      tasks: ['r', 'b', 'push', 'delay', 'quiz', 'export'],
      groups: [
        { key: 'm1_steps', title: '入门 · 七步学会回路', short: '七步入门', color: '#22d3ee', icon: 'spark', tip: '按顺序做：箭头 → R → B → 数负号 → 延迟 → 两个回路', items: ['loop_chain', 'loop_r_money', 'loop_r_vicious', 'loop_b_thermo', 'loop_count', 'loop_delay', 'loop_two'] },
        { key: 'm1_class', title: '课堂上的回路图', short: '课堂回路图', color: '#fb923c', icon: 'loop', tip: '讲义里出现过的回路图：先自己数负号，再看右栏的答案', items: ['lec_deposit', 'lec_thermostat', 'lec_icecream', 'lec_milktea', 'ans_shortvideo', 'ans_phd', 'lec_traffic', 'lec_costcut', 'lec_pig', 'lec_shower'] },
        { key: 'm1_arch', title: '八个系统基模（只看回路）', short: '系统基模', color: '#a78bfa', icon: 'layers', tip: '八个常见的回路组合：先认出它们的形状', items: ['arc_limits', 'arc_shifting', 'arc_fixes', 'arc_commons', 'arc_success', 'arc_eroding', 'arc_escalation', 'arc_underinvest'] },
        { key: 'm1_big', title: '挑战 · 大型回路图', short: '大型回路图', color: '#fbbf24', icon: 'max', tip: '变量多、回路多：用右栏「回路」页一条条点着看', items: ['lec_urban', 'lec_rework', 'big_master', 'big_grad'] }
      ]
    },
    stocks: {
      n: 2, file: 'sd-2-stocks.html', title: '存量与流量', full: '模块二 · 存量与流量',
      tagline: '开闸放水：存量像浴缸里的水，流量像水龙头和下水口。先只看「积累」——进得多出得少就涨，反过来就降；再看流量怎么写成方程。',
      learn: ['分清存量和流量', '浴缸三条铁律', '流入、流出与净流量', '给流量写方程', '自己搭一个存量流量图'],
      views: ['sfd'], chart: true, dock: { presets: true, params: true, time: true, run: true, compare: true, files: true }, panels: ['about', 'eq'], reader: false,
      tasks: ['tub', 'build', 'ab', 'export'],
      groups: [
        { key: 'm2_tub', title: '开闸放水 · 一个浴缸', short: '一个浴缸', color: '#38bdf8', icon: 'stock', tip: '一个存量、一进一出：拖滑块看水位怎么变', items: ['lec_bathtub', 'bathtub', 'carbon', 'lec_hospital'] },
        { key: 'm2_flows', title: '生活里的存量和流量', short: '生活中的存量', color: '#34d399', icon: 'flow', tip: '失业人数、员工、知识、信任、人口：都是在「记账」', items: ['ans_unemployment', 'lec_workforce', 'lec_knowledge', 'lec_trust', 'population'] },
        { key: 'm2_eq', title: '流量的方程', short: '流量方程', color: '#a78bfa', icon: 'aux', tip: '流量取决于存量时会发生什么；步长 dt 为什么重要', items: ['lec_deposit', 'exponential', 'drain', 'lec_functions'] }
      ]
    },
    behavior: {
      n: 3, file: 'sd-3-behavior.html', title: '回路 + 存量 → 曲线', full: '模块三 · 从结构到曲线',
      tagline: '把前两步合起来：同一个系统既有回路图又有存量流量图，跑出来的曲线形状由回路决定——R 主导指数增长，B 主导趋向目标，R→B 换班是 S 形，B 加延迟是振荡。',
      learn: ['指数增长：R 主导', '趋向目标：B 主导', 'S 形：主导回路换班', '振荡：调节回路 + 延迟', '过冲与崩溃'],
      views: ['cld', 'sfd'], chart: true, dock: { presets: true, params: true, time: true, run: true, compare: true, gain: true, files: true }, panels: ['about', 'eq', 'loops', 'phase'], reader: false,
      tasks: ['push', 'sir', 'dt', 'beer', 'ab', 'phase'],
      groups: [
        { key: 'm3_all4', title: '四种曲线一览', short: '四种曲线', color: '#22d3ee', icon: 'grid', tip: '先看全貌：四种形状各对应什么回路', items: ['lec_modes4'] },
        { key: 'm3_exp', title: '指数增长 · R 主导', short: '指数增长', color: '#fb923c', icon: 'spark', tip: '越多长得越快', items: ['exponential', 'lec_deposit', 'ans_shortvideo'] },
        { key: 'm3_goal', title: '趋向目标 · B 主导', short: '趋向目标', color: '#60a5fa', icon: 'aux', tip: '离目标越远，修正越猛', items: ['lec_thermostat', 'drain', 'lec_knowledge'] },
        { key: 'm3_s', title: 'S 形 · R 和 B 换班', short: 'S 形增长', color: '#34d399', icon: 'loop', tip: '先快后停', items: ['logistic', 'lec_bass', 'bass', 'lec_scurves', 'sir'] },
        { key: 'm3_osc', title: '振荡 · B + 延迟', short: '振荡', color: '#f472b6', icon: 'stop', tip: '调过头、再调回来', items: ['lec_shower', 'shower', 'delay_order', 'dde', 'lec_pig', 'lec_inventory', 'beer', 'lv'] },
        { key: 'm3_over', title: '过冲与崩溃', short: '过冲与崩溃', color: '#fbbf24', icon: 'max', tip: '增长吃掉了承载力', items: ['pop_res', 'erosion', 'world'] }
      ]
    },
    full: {
      n: 4, file: 'sd-4-full.html', title: '综合建模（完整版）', full: '模块四 · 综合建模',
      tagline: '全部工具和全部案例：八个系统基模的完整模型、两个大型综合案例、敏感性分析、28 页课程讲义和参考答案。',
      learn: ['八个系统基模', '大型综合案例', '敏感性分析', '课程讲义与参考答案', '完整的建模与导出'],
      views: ['cld', 'sfd'], chart: true, dock: { presets: true, params: true, time: true, run: true, compare: true, gain: true, files: true }, panels: ['about', 'eq', 'loops', 'phase', 'sens'], reader: true,
      tasks: null, groups: null
    }
  };
  root.SDL_MODULES = MODULES;
  root.SDL_MODULE_ORDER = ['loops', 'stocks', 'behavior', 'full'];
})(typeof window !== 'undefined' ? window : this);
