# 第三方组件与来源说明 / Third-party notices

| 内容 | 说明 |
|---|---|
| 第三方 JavaScript 库 | **没有**。表达式解析、仿真、绘图全部是本仓库手写的代码（`play/js/`） |
| 字体 | 不内嵌字体，只按名字引用操作系统自带字体（Microsoft YaHei / PingFang SC / system-ui） |
| 图片、音效 | 没有；所有图形由代码实时绘制 |
| 网络请求 | 没有。不用 CDN、fetch、XHR、service worker，`file://` 下即可运行 |
| 内置模型的方程与参数 | 来自作者自己编写的课程配套演示程序（系统动力学课程 16 讲）；`reference/sd_reference.py` 是这些函数的逐字副本，只用于测试对拍，许可证同代码（MIT） |

## Python（只在跑测试 / 重新生成结果时需要，不随仓库分发）

| 包 | 用途 | 许可证 |
|---|---|---|
| NumPy | 参考实现 | BSD-3-Clause |
| SciPy | Lotka–Volterra 的 `solve_ivp` 对照 | BSD-3-Clause |
| pytest | 测试 | MIT |

## 测试工具（不随仓库分发）

- Node.js：在 Node 里运行 `play/js/*.js`，与 Python 参考逐点比较。
- 本机已安装的 Microsoft Edge（Playwright `channel="msedge"`）：浏览器验收；不下载任何浏览器。

## 代码来源

全部代码为作者原创（由 Claude Code 辅助编写，经作者审阅）；没有复制任何建模软件或开源项目的代码。经典模型（Logistic、SIR、Bass、Lotka–Volterra、啤酒游戏等）只用了公开的数学形式。
