> **AI 教学演示案例 / AI Teaching Demos** 系列

# 系统动力学建模台 · 画回路、设参数、跑仿真

**Shuyao Gao**（gaoshuyao.mk@gmail.com）· aSSIST University (Seoul School of Integrated Sciences and Technologies) · 서울과학종합대학원대학교
代码 MIT · 文档与教学素材 CC BY 4.0

一个打开就能用的系统动力学（System Dynamics）建模工具：在浏览器里画**因果回路图**，看信号沿着回路**转圈**传播（增强回路越转越大、调节回路回到原位、有延迟就来回摆）；再搭**存量流量图**、写方程、拖滑块，曲线实时重画。内置 25 个来自课程 16 讲的经典模型（浴缸、人口、SIR 传染、捕食者–猎物、啤酒游戏、公地悲剧、迷你世界模型、银行挤兑……）。不用安装、不用联网，手机电脑都能用。

**English summary.** *System Dynamics Lab* is a browser-only modelling tool for teaching (AI Teaching Demos). Draw causal loop diagrams and watch a signal travel around each loop (reinforcing loops grow, balancing loops settle, delays oscillate); build stock-and-flow models with a small hand-written expression language (no `eval`), get parameter sliders automatically and re-simulate live (Euler or RK4, run comparison, phase plots, time scrubbing). 25 built-in models reproduce the course's Python demos; 153 parameter cases are checked point by point against the Python reference. Models save as JSON, export as PNG and Markdown equation tables. Works on phones (portrait layout) and desktops; UI in Chinese.

![观看模式：回路图上信号转圈，右边曲线实时变化](docs/img/watch_1920x1080.png)

## 怎么打开（不用安装，也不用联网）

- **手机**：点在线链接 <https://ShuyaoGao.github.io/system-dynamics-lab/>（竖屏打开）。
- **电脑**：点在线链接；或在 [Releases](https://github.com/ShuyaoGao/system-dynamics-lab/releases) 下载 `system-dynamics-lab-v1.1.zip`，**解压后**双击 `index.html`；或仓库首页 **Code → Download ZIP**，解压后双击 `index.html`。

Windows 用自带的 Edge 打开，Mac 用 Safari 打开。**一定要先解压**，不要在压缩包里直接双击。

## v1.1 新增：按模块拆开的四个单文件版本（`studio/`）

在线首页 <https://ShuyaoGao.github.io/system-dynamics-lab/> 可以直接点进去。每个模块就是一个 HTML 文件，所有代码都打包在里面，单独拷走也能双击打开、不用联网。

| 文件 | 模块 | 内容 |
|---|---|---|
| [`studio/sd-1-loops.html`](studio/sd-1-loops.html) | 模块一 · 因果回路 | 只有回路图：画变量和箭头，点「推一下」看信号转圈，数负号判断 R / B |
| [`studio/sd-2-stocks.html`](studio/sd-2-stocks.html) | 模块二 · 存量与流量 | 浴缸三条铁律、流入流出与净流量、给流量写方程 |
| [`studio/sd-3-behavior.html`](studio/sd-3-behavior.html) | 模块三 · 从结构到曲线 | 指数增长、趋向目标、S 形、振荡、过冲与崩溃分别对应什么回路 |
| [`studio/sd-4-full.html`](studio/sd-4-full.html) | 模块四 · 综合建模（完整版） | 八个系统基模、两个大型综合案例、敏感性分析、28 页课程讲义和参考答案 |

这一版的界面改进：

- 回路图里每条连线中点有一个小圆点，拖动它可以调这条线的弧度；双击小圆点恢复自动弧度。调好的弧度会随模型一起保存。
- 回路高亮：回路图左上角有一排回路按钮（全部 / R1 / B1 …），点一个只看这一条回路：它的连线和变量亮起来，其余变暗，左下角写出完整路径；直接点图上的 R / B 标记也行。R / B 标记会自动错开，不再叠在一起。
- 模块一的画布：工具栏有「放大」「缩小」按钮（键盘 + / −），鼠标滚轮不再缩放；「全屏」按钮（键盘 F，Esc 退出）让画布占满屏幕，投影时用；画布按至少 2 倍清晰度绘制。
- 「推一下」后节点下面的数字是信号强度（没有单位）：正数表示这个变量比原来高，负数表示比原来低。增强回路会一直涨到上限（回路强度为 1 时约 3.75），调节回路回到 0，带延迟的会在正负之间来回摆。

## 怎么用

下面是 v1.0 完整建模台（`play/index.html`）的用法。页面顶部三个模式，打开时默认是「观看」：

| 模式 | 你能做什么 |
|---|---|
| **观看** | 自动演示：逐个内置模型，先在回路图上“推一下”某个变量看信号转圈，再跑存量流量图的曲线，每个模型配一句解说 |
| **我来建** | 自己建模：加变量、拖连线、点连线切 + / −，自动找出闭合回路并标 R（增强）/ B（调节）；加存量、流量、辅助变量、参数，写方程，参数自动变成滑块 |
| **练习** | 任务清单：画一个 R 回路、加延迟让它振荡、把 SIR 的 β 调到 R₀ < 1 让疫情熄灭……做完自动打勾 |

- **因果回路图**：点「推一下」，信号沿回路传播，节点跟着脉动；回路列表里点一个回路会高亮，并显示负号个数（偶数 = 增强 R，奇数 = 调节 B）。
- **存量流量图**：存量是方框、流量是阀门、辅助变量是圆；每个元素一行方程。方程支持四则、幂、`min / max / exp / log / if / step / pulse / smooth / delay1 / delay3 / lookup`。
- **仿真**：欧拉或 RK4，dt 和时长可调；拖滑块立即重算；「运行 A / 运行 B」叠加对比；时间轴可拖动看任意时刻；两个存量可以画相图。
- **保存**：自动存在浏览器里；也可以「下载 .json」「打开 .json」「导出 PNG」「导出 Markdown 方程表」（方便写进作业）。
- **手机竖屏**：上面是图（单指拖动、双指缩放），下面是参数滑块和「运行」「推一下」大按钮；「看方程 / 看曲线」全屏打开；☰ 菜单里有说明和退出。

![存量流量图与方程表](docs/img/sfd_1920x1080.png)

![手机竖屏（390×844）](docs/img/mobile_390x844.png)

## 内置模型（方程与参数来自课程配套的 Python 演示程序）

| 模型 | 来源讲次 | 演示程序里的函数 | 方法 / 步长 | 对拍最大误差（JS vs Python） |
|---|---|---|---|---|
| 浴缸：存量就是记账 | 第 3 讲 · 存量与流量 | `sim_bathtub` | 欧拉，dt = 0.05 | 0（逐位相同） |
| 步长 dt：方程没错，曲线却撒谎 | 第 3 讲 · 存量与流量 | `sim_drain` | 欧拉，dt = 1 | 7.1e-15 |
| 碳浴缸：排放减半，浓度为何还在涨 | 第 3 讲 · 存量与流量 | `sim_carbon` | 欧拉，dt = 1 | 0（逐位相同） |
| 种群–资源：同一张回路图，两种命运 | 第 3 讲 · 存量与流量 | `sim_pop_res` | 欧拉，dt = 0.1 | 0（逐位相同） |
| 人口：出生、死亡、迁入 | 第 4 讲 · 用 Python 做系统动力学仿真 | `simulate / population_flows / crowded_flows` | 欧拉，dt = 0.5 | 0（逐位相同） |
| 指数增长：纯增强回路 | 第 5 讲 · 经典模型库 | `sim_exponential` | RK4，dt = 0.1 | 3.1e-08（相对） |
| Logistic：R 与 B 争夺同一个流量 | 第 5 讲 · 经典模型库 | `sim_logistic` | RK4，dt = 0.1 | 1.2e-08（相对） |
| SIR 传染：R₀ 跨过 1 的那一刻 | 第 5 讲 · 经典模型库 | `sim_sir / exp_sir_r0` | 欧拉，dt = 0.1 | 0（逐位相同） |
| Bass 扩散：广告拉来的和口碑劝来的 | 第 5 讲 · 经典模型库 | `bass_cum（解析解）` | RK4，dt = 0.05 | 2.3e-08（相对） |
| 捕食者–猎物：一圈永不收敛的轨道 | 第 5 讲 · 经典模型库 | `sim_lv / lv_euler` | 欧拉，dt = 0.1 | 0（逐位相同）；RK4 对 scipy solve_ivp：4.5e-07（相对） |
| 淋浴调温：延迟导致过冲 | 第 1 讲 · 系统思维导论 | `sim_shower` | 欧拉，dt = 0.1 | 0（逐位相同） |
| 延迟的阶数：同一个阶跃，三种响应 | 第 6 讲 · 延迟与振荡 | `sim_delay_step` | 欧拉，dt = 0.05 | 0（逐位相同） |
| 啤酒游戏：四级供应链的牛鞭效应 | 第 6 讲 · 延迟与振荡 | `sim_beer` | 欧拉，dt = 1 | 9.9e-14 |
| 反应强度 × 延迟：稳、摆、炸三分天下 | 第 6 讲 · 延迟与振荡 | `sim_dde` | 欧拉，dt = 0.05 | 0（逐位相同） |
| 加班还是改流程：症状解与根本解 | 第 1 讲 · 系统思维导论 | `sim_firm` | 欧拉，dt = 0.25 | 0（逐位相同） |
| 基模 · 增长上限 | 第 2 讲 · 因果回路图 | `sim_limits` | 欧拉，dt = 0.25 | 0（逐位相同） |
| 基模 · 舍本逐末 | 第 2 讲 · 因果回路图 | `sim_shifting` | 欧拉，dt = 0.25 | 5.7e-14 |
| 基模 · 公地悲剧 | 第 2 讲 · 因果回路图 | `sim_commons` | 欧拉，dt = 0.1 | 0（逐位相同） |
| 基模 · 富者愈富 | 第 2 讲 · 因果回路图 | `sim_success` | 欧拉，dt = 0.1 | 0（逐位相同） |
| 迷你世界模型：过冲与崩溃 | 第 7 讲 · 世界模型与增长的极限 | `mini_world` | 欧拉，dt = 0.25 | 3.4e-13 |
| 承载力侵蚀：从软着陆到硬崩溃 | 第 7 讲 · 世界模型与增长的极限 | `carrying` | 欧拉，dt = 0.25 | 0（逐位相同） |
| 资源经济：四个旋钮，四级杠杆 | 第 9 讲 · 政策实验与杠杆点 | `sim_economy / msy_of` | 欧拉，dt = 0.1 | 0（逐位相同） |
| Amara 定律：炒作快，能力慢 | 第 14 讲 · 技术预测与 AI 的未来 | `amara` | 欧拉，dt = 0.005 | 5.6e-17 |
| 银行挤兑：预期接进增强回路 | 第 16 讲 · 预测的伦理 | `bank_run` | 欧拉，dt = 1 | 1.8e-15 |
| AI 采用 → 任务自动化 → 岗位 → 再培训 | 第 15 讲 · 整合建模：用系统动力学做未来预测 | `sim（六存量五回路）` | 欧拉，dt = 0.02 | 1.4e-14 |

“对拍最大误差”：同一组参数下，浏览器里的 JavaScript 引擎和 Python 参考实现（`reference/sd_reference.py`，逐字复制自课程演示程序）逐时间点比较的最大差值；一共 153 组参数（`results/result.json`，`python -m tools.make_results` 重新生成；Python 3.11.9、NumPy 2.4.6、Node v26.1.0）。

## 课堂上怎么用（几个现成的“看图说话”）

都来自 `results/result.json`，可以现场拖滑块复现：

- **啤酒游戏的牛鞭效应**：从零售到工厂，订单波动一级级放大，四级分别是 1.9 / 3.8 / 7.8 / 13.3 倍；四级共享零售端真实需求后，最上游只放大 2.8 倍。
- **SIR 传染**：R₀ = 1.5、2.5、6 时，同时生病的人最多分别占 6.4%、23.5%、54.2%。把 β 调小到 R₀ < 1，疫情直接熄灭。
- **碳浴缸**：排放减到和吸收一样多以前，浓度一直在涨，峰值约 473 ppm——“排放减少”不等于“浓度下降”。
- **延迟的阶数**：同一个阶跃输入，到达 90% 所需时间：一阶延迟 23，三阶延迟 17.7，管道延迟 10。
- **迷你世界模型**：资源告急在第 74.5 年，人口在第 84.25 年见顶，污染在第 100 年见顶——前后差了几十年。
- **银行挤兑**：传言强度 0.40 和 0.44 时，最后还留在银行的存款分别约 14% 和 15%；加了存款保险，约 69% 留下。

讨论题：

1. 为什么“推一下”之后，有的回路越转越大，有的转一圈就回到原位？负号的个数和这有什么关系？
2. 淋浴调温里，为什么手越急、水温反而越来回过冲？延迟在哪里？
3. 公地悲剧里，单个渔民的“理性”加起来为什么会把渔场拖垮？杠杆点在哪？

## 它是怎么做的

- `play/js/expr.js`：自己写的表达式解析器（不使用 `eval`），把方程编译成函数。
- `play/js/engine.js`：存量流量仿真（欧拉 / RK4，延迟、平滑、查表函数）；`loops.js` 找闭合回路并按负号奇偶判 R / B。
- `play/js/cld.js`、`sfd.js`、`charts.js`、`stage.js`：回路图、存量流量图、曲线和相图的绘制与交互；`mobile.js` 是手机竖屏布局。
- `play/js/models.js`：内置模型库，每个模型注明来自哪一讲、哪个演示函数。
- 全部是普通 `<script>`，不用模块、不用 CDN、不用 fetch，所以 `file://` 双击就能运行。

## 测试

- `tests/test_model_parity.py`：用 Node 跑浏览器里的 JS 引擎，和 Python 参考实现逐点比较（153 组参数）。
- `tests/test_expr_loops.py`：表达式解析器、回路查找、R / B 判定。
- `tests/test_static_constraints.py`：页面不联网、不用模块、路径都是 ASCII、体积不超标。
- 浏览器验收（可选，需本机 Edge + `pip install playwright`）：`python -m tools.browser_check`（电脑 1920×1080、1366×768）和 `python -m tools.mobile_check_sdl`（手机 390×844、414×896、360×780，平板 768×1024，加两个电脑尺寸）。

## 想自己运行测试或修改

```bash
pip install -r requirements.txt
python -m pytest                       # 需要 Node.js
python -m tools.make_results           # 重新生成 results/result.json
python -m tools.build --release        # 重新生成 play/js/credits.js 和发布 zip
```

署名、系列名、仓库名都在 `credits.json`；改完运行 `python -m tools.fill_credits --release`。

## 目录结构

```
index.html            根目录入口：四个模块和 v1.0 建模台的链接
.nojekyll             让 GitHub Pages 原样发布
studio/               v1.1 按模块拆开的四个单文件版本
play/                 v1.0 完整建模台（双击 index.html）
reference/            Python 参考实现（逐字复制自课程演示程序，只用于对拍）
results/              对拍结果与 README 里的数字
tools/                构建、结果生成、浏览器验收、署名填充
tests/                一致性测试与页面检查
docs/img/             截图
```

## 常见问题

- **关掉页面后还有程序在跑吗？** 没有。纯静态网页，关掉标签页就全部结束，不留后台进程。
- **我建的模型存在哪？** 存在你这台电脑的浏览器里（换电脑、清缓存就没了）；要长期保存请「下载 .json」。
- **双击后是空白？** 先把整个 zip 解压，再双击解压出来的 `index.html`。
- **能读别的建模软件的文件吗？** 不能。这里只用自己的 JSON 格式。

## 测试情况与已知限制

- Microsoft Edge（Windows）：电脑两种窗口大小、手机三种尺寸和平板一种尺寸都跑过场景检查，没有 JS 报错、没有横向溢出。
- Chrome 与 Edge 内核相同，但没有单独测；Firefox 未测；**Safari / iPhone 需要在真实设备上确认**。

## 许可证与引用

代码 MIT（见 `LICENSE`），文档与教学素材 CC BY 4.0（见 `LICENSE-docs`），使用请注明出处。引用信息见 `CITATION.cff`。联系作者：gaoshuyao.mk@gmail.com。

## AI 辅助开发声明

代码由 Claude Code 辅助编写，经作者审阅。
