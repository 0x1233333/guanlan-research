# DMCharts 绘图交互研究

核对日期：2026-12-04。范围是公开部署包的静态 JavaScript，未登录、未交易、未运行其代码；浏览器实测由主任务另行完成。以下描述是实现行为规范，不是复制第三方实现。

## 来源与复查方法

- 产品入口：[DMCharts chart](https://dmcharts.com/chart/)。下载的 HTML 引用 `/assets/index-nPGlYhgN.js`，该启动脚本再动态导入 `./main-DGG_ZyQN.js`，对应公开资源 URL 为 `https://dmcharts.com/assets/main-DGG_ZyQN.js`。
- 本次主要证据：`/tmp/tradingapp-public-assets/dmcharts-app.js`，7,314,862 字节、7,302,628 个 Unicode 字符；SHA-256：`f735dfed4616ae794f1a9d3e916b7dd7123c93cc5fd3ad1d7c4786dcb219ddfa`。
- 下文 `@数字` 为 Python `str` **零起始字符位置**，不是字节偏移、行号或 sourcemap。可用 `Path(...).read_text()[起点:终点]` 定位；变量名来自此版本压缩包，换版不能沿用偏移。
- REA 的限定单文件静态入口已经使用。证据 ID：`ev_952f6905d6e54104afc04d18bed11a7e7460585560ad2c0924feea579bfd1e2f`。文件可解析，但语义分析达到约 1 GB heap 上限，图结果为 partial；本文依据下面列出的直接源码片段，不把部分语义图当完整分析。
- 官方对照：[Vela Core drawing tools](https://github.com/LuxAlgo/Vela/blob/main/docs/user/drawing-tools.md)、[Vela Pro drawing UI](https://vela.dev/docs/pro/charts/drawings/tools/)。官方文档会随 main 更新，不能代替本次部署包；工具数也不一致。Pro 文档明确交互绘图属于开源 Core，增强搜索菜单、描述卡、径向工具轮属于 Pro。

## Shift：准确的角度约束

部署包常量 `TLe = π/4` 和工具集合在 `@1359970–1360100`，核心函数 `resolveAngleSnapped` 在 `@1362149`，`angleLock` 在 `@1362460`。

适用工具仅包括 `trendline`、`ray`、`extendedline`、`infoline`、`trendangle`、`arrow`。即趋势线、射线、延长线、信息线、趋势角、箭头。没有证据表明所有形状、通道、Fib 都有相同约束。

1. 创建中，以已经放下的最后一个锚点为圆心。拖动既有二锚点线的端点时，以另一端点为圆心。
2. 把圆心的 time/price 投影到当前图表的 **屏幕像素**。按鼠标相对圆心的 `atan2` 角度取最近的 45°倍数，保留原来的屏幕欧氏半径，再反投影为 time/price。
3. 所以可得到水平、垂直及正负 45°等八方向；不是按 price/time 数值斜率取整，也不是仅锁水平/垂直。缩放比例变化后，既有数据锚点仍保持，但视觉角度会随坐标比例变化。
4. Shift 按下或常驻 `Snap angles` 开启，任一条件成立就生效。小于 1 px 的位移或无法投影圆心时走普通反投影。
5. 角度约束分支清除磁吸标记并绕过普通磁吸路径。因此 **角度优先于 Ctrl/Cmd 强磁吸**。直接先磁吸、再改角度或先改角度、再磁吸都可能破坏这个行为。
6. modifier keydown/keyup 会触发 pointer move 重算（`@1598290` 附近），所以鼠标不移动时按下/松开 Shift 也应更新预览。

端点分支证据：`move` 在 `@1367680`，其角度条件要求工具在上述集合且恰好有两个锚点。普通 body 拖动在 `@1367000`，未发现 Shift 将整个对象的平移锁到某一轴的规则。

Shift 在非绘制状态还有上下文含义：命中图形时增减多选；空白数据区开始量尺（事件分派 `@1601200–1602900`）；方向键微移时变为 10 px。不要用全局统一的“Shift锁角度”吞掉这些动作。

## 磁吸与 Ctrl/Cmd

事件层 `snapMode` 在 `@1613738`，Ctrl 或 Meta 任意按下时强制 `strong`，否则使用工具栏保存的 `off / weak / strong`。

行情吸附函数 `snapToCandle` 在 `@2019076` 附近：

- 先将鼠标时间转 logical bar index，四舍五入并夹到当前已有 bar 范围，取得最近的一根 K 线。
- 在 price pane，从该 bar 的 open/high/low/close 中选与鼠标 price 数值差最小者；同距离时遍历中先出现的值保留。
- `strong` 始终使用该候选；`weak` 仅当候选投影到屏幕后与鼠标的欧氏距离不大于 **8 px** 时使用。阈值 `csn=8` 在 `@1922942`。
- 非 price pane 只改时间到 bar.time，保持鼠标 price/y 对应值；没有把主图 OHLC 强塞入副图。
- `off` 只关闭 OHLC 磁吸。部分普通工具仍通过 crosshair/barTime 对齐 bar 时间；brush/freehand 保留连续指针轨迹（`resolve/onBar/onCrosshairBar` 在 `@1361200–1362149`）。

Ctrl/Cmd 不是任何场景都磁吸：新锚点/端点拖动时临时强磁吸；拖动 body 时是复制拖动；空白区拖动时是累加框选；仅点击对象时增减选择。事件分派在 `@1601200–1602900`，复制行为在 `@1367000–1371000`。

## 放置、选择与编辑生命周期

| 行为 | 部署包实现依据与要求 |
|---|---|
| 普通工具 | `down @1364599` 按工具 schema 收集锚点，达到 max 后完成；有实时 ghost。大多数是点击、移动、再点击，也支持足够距离的按下拖动释放。 |
| 可变点数工具 | `finishPlacing @1372671` 只对 click 模式且 max 大于 min 的工具成立；Enter 完成，双击完成时去掉多算的尾点。允许同点结束的工具还在距末锚点小于 5 px 时结束。 |
| Brush/Highlighter | 自由手势按移动轨迹采样；不复用折线点选逻辑。Highlighter 单点释放有特殊补点。 |
| 连续绘图 | `tool-finished @1274900` 附近：keep drawing 开启则工具继续 armed；关闭时通常回选择。Freehand/highlighter 即使关闭也继续 armed。 |
| 拖端点 | `move @1367680` 修改相应锚点，尊重 schema 的 both/x/y 自由度；工具可以实现自身的像素拖动和约束。不能所有手柄一律自由拖。 |
| 拖 body | `dragBody @1367000` 平移所有锚点；已多选时还移动可见、未锁定的其他选中对象。对数价格轴有投影空间处理，不能只给所有 price 加相同差值。 |
| Ctrl/Cmd 拖 body | 首次实际移动才克隆；原件不动；释放产生 clone intent；Escape 中途取消不留下副本。多选可整组复制。 |
| 拖拽阈值 | 点下后 x、y 变化都不超过 3 px 时不认作 drag。普通 body 点击释放打开设置。 |
| 框选 | 空白 Ctrl/Cmd 拖动；对象 bounds 与框相交即加入已有选择，不要求完全包住。隐藏对象和 pricealert 不纳入此路径。 |
| Escape | 取消正在放置的对象、恢复正在拖动对象的原锚点、退出量尺或清选择，具体取决于当前状态；编辑文字时先处理文本编辑。 |

证据集中在 `@1364463–1374460`、`handleKey @1864650`。选择状态不应和对象文档的 locked/visible 混为一个字段。

## 历史、锁定与隐藏

- 历史类 `wjt @1263129` 保存文档快照，默认容量 100；新编辑清空 redo。`begin/markDirty/commit` 合并批量操作。整组移动或批量样式只应形成一次撤销。
- 快捷键解析 `Non @1835800` 附近：Ctrl/Cmd+Z 撤销，Shift+Z 或 Y 重做，C/V/D 复制/粘贴/复制对象，Delete/Backspace 删除，方向键 1 px、Shift+方向键 10 px。文本输入有焦点时普通绘图快捷键让路。
- `nudgeSelection @1865910` 用投影/反投影移动像素，跳过 locked。锁定对象也不能鼠标拖动，组平移中的 locked 成员留在原处。
- 隐藏对象既不绘制也不命中。`kM @1359548` 跳过 visible=false；显示时间周期另有 intervals 过滤（`shownDrawings @1873839`）。
- **锁定不等于所有路径不可删除。** `Yrt @1359767` 在多选时过滤 locked，但单选 ID 会保留；键盘单选删除可删除锁定对象。擦除/鼠标中键的单对象命中通过 `cJt @1359890` 拒绝 locked。底层 `deleteMany @1271641` 本身不检查 lock。不要从“locked”名字推断全局删除保护。
- `setLocked / setVisible / bringToFront / sendToBack @1268800–1270000` 都记录历史，并产生编辑事件。

## 工具目录与高价值范围

菜单定义 `vXt @1218680` 附近有七组：Lines、Fibonacci、Patterns、Measurements、Shapes、Text、Icons。目录以注册表加类型清单生成，可被配置筛选。`yt({type,group,label...})` 的直接静态形式至少抓到 **95 条注册**，另有11条共享group的静态注册，完整注册数106，详见本报告追加对照；这不等于菜单当前可见工具总数。官网列表的 79 也不能直接写成此部署包的准确总数。

| 菜单 | 已确认的代表工具 |
|---|---|
| Lines | 趋势/水平/垂直/射线/延长/交叉/信息线/趋势角；平行、非平行、平顶底、线性回归通道；普通、Schiff、Modified Schiff、Inside pitchfork、Pitchfan。 |
| Fibonacci | 回撤、扩展、趋势扩展、扇形、时区、通道、阻速扇、趋势时间、圆、弧、楔、螺旋；Gann box/square/fan；五个 geometry 类型。 |
| Patterns | XABCD、ABCD、Cypher、头肩、三角、Three Drives、Elliott各类、Gartley/Bat/Butterfly/Crab/Shark。 |
| Measurements | 多空仓位图、预测、投影、日期/价格/组合区间、Magnifier、周期线/时间周期/正弦、Bars Pattern/Ghost Feed；Anchored VWAP、Volume Profile、Fixed Range TPO 类型也在注册目录中。 |
| Shapes | Brush、Highlighter、箭头/箭头标记、矩形、椭圆、三角形、折线、圆、旋转矩形、Path、Arc、Curve、Double Curve。 |
| Text | 文字、锚定文字、Callout、Note、锚定Note、Price Note、Comment、Price Label、Signpost、Table、Image、Post。 |
| Icons | Emoji、Icon；flag 等标记被分配到 Shapes/Arrows。 |

注册证据主要在 `@625722–652590`，菜单类型列表在 `@1217543–1219500`。出现类型只证明包内注册/目录存在，不证明市场数据、Pro权益或该工具所有计算路径可免费使用；尤其 Volume Profile/TPO 不应仅凭注册就判断开源许可与功能完整性。

## 通道、Fib、样式和对象树

**平行通道**：`zce @391497` 是三个锚点，前两个自由，第三个 offset 仅 y 自由（schema `@392910`）。第三次放置会把时间重定位到前两点中点，并保留相对基线的垂直偏移（`placementAnchor @1371780` 附近）。支持 levels、左右延伸、背景填充；level 有系数、显示、颜色、线型和线宽。不能用两个任意矩形边假装通道。

**Fib**：回撤 `Wce @542599`、基类 `Zg @537868` 支持 level ratio、价格计算和正价格对数插值；reverse 决定方向。趋势扩展 `Gce @543200` 附近需要三锚点。Fib channel `$H @549899` 也是三点，但第三点的 time 和 price 都可改变；各 level 按第三点相对基点的偏移缩放，和普通平行通道的 y-only offset 不同。默认 levels 初始化有兼容路径，不宜只把一个常量数组写成所有 Fib 的统一默认。

**样式**：浮动设置是由工具 schema 生成，按工具提供颜色、粗细、虚实线、填充、文字、专属输入；多选取共有属性。`@1380805` 开始可见 Templates 和各类线宽控件；`templatesButton @1400275` 提供保存绘图模板、恢复默认及按类型的模板列表。`@1403955` 有复制、置前、置后、重置设置。应把外观保存和锚点保存分别处理，避免套样式时移动图形。

**对象树**：`qrn @2190650` 附近支持 chart/pane 层级、绘图与指标、选择同步、分组、折叠、重命名、排序，以及组批量 lock/visible/remove。组行实现 `@2197000`；makeGroup/rename/remove/setMembers 在 `@2200519`。分组状态存入以 chart 为 key 的 WeakMap，不能未经额外持久化核对就承诺刷新后分组仍在。

## 原型验收建议

接入决策已由本报告末尾的官方发布包核对更新：直接启用 Core 的完整 79 项原生目录与交互系统，再逐项处理 DM 的 30 项差异；不再把少数基础工具作为用户要求的完整交付。选择/端点/body、多选、屏幕 45°、三态磁吸、连续绘制、撤销重做、锁定隐藏、样式和对象树也应一并接入。工具按钮数量不能代替交互完整性。

必要验收情景：

1. 拉伸图表宽高比后新画 Shift 对角线仍为屏幕 45°；松按 Shift 不移动鼠标，预览立即变化。
2. Shift+Ctrl 同按的线端点仍严格保角；移开 Shift 后立即恢复强磁吸。
3. 两条选中线一起移动只撤销一次；拖其中一条端点只改它；锁定的组成员不移动。
4. Ctrl/Cmd body 拖动产生副本，Escape 不残留；Ctrl/Cmd 空白拖动改为框选。
5. 弱磁吸在 8 px 内外切换；副图只吸时间；自由手绘不强制每点对齐 K 线。
6. 三点平行通道与三点 Fib channel 展示不同的第三手柄自由度；Fib level 关闭后既不绘制也不命中该线。
7. 完成绘图后根据 keep drawing 状态决定是否继续；Enter/双击结束折线；刷新后保存的锚点仍跟随数据坐标。

尚未完成：逐个工具运行测试、触屏手势回归、所有工具模板的持久化范围、DM 当前可见工具过滤配置、与官方特定 Git commit 的逐函数对应。本文不据此声称原型已经实现这些能力，也不把公开部署包当作整个 DMCharts 的开源许可证明。

## 完整目录与官方发布包对照（追加核对）

**结论：应直接集成 Vela Core 0.11.0 的全部原生绘图系统，不应手写 95 个工具。** 但 Core 并非覆盖 DM 的所有扩展。原先“95条”只是 type/group/label 连续出现的注册形式；另有11条通过共享对象继承 group。完整静态注册实为 **106个**。官方包 API 实测79个，其中与 DM 同 type 的76个、DM缺口30个；Core额外提供3个价格行为工具。

机器可读目录：[dmcharts-drawing-catalog.json](./dmcharts-drawing-catalog.json)。`dmTools`包含106项及来源字符位置，`coreTools`包含79项、中文名、锚点schema、放置方式、官方源码链接。中文名为本文译名。`coreAvailable`才是当前可传入原生工具选择器的判断，不能因为有DM目录项就认为能运行。

### 发布包、来源、许可和API

- npm包：`@luxalgo/vela@0.11.0`，发布于2026-12-02T15:59:33.627Z；[npm registry版本信息](https://registry.npmjs.org/@luxalgo%2fvela/0.11.0)。从[官方tarball](https://registry.npmjs.org/@luxalgo/vela/-/vela-0.11.0.tgz)下载到`/tmp/tradingapp-public-assets/vela-core-audit/`，SHA-512与registry integrity一致；没有执行安装脚本。
- npm的gitHead与官方main本次快照相同：`c960d3f2e5e5e8786a1193a7aad3d30eace502ff`。[固定版本注册表](https://github.com/LuxAlgo/Vela/blob/c960d3f2e5e5e8786a1193a7aad3d30eace502ff/src/core/drawings/registry.ts)、[插件公开入口](https://github.com/LuxAlgo/Vela/blob/c960d3f2e5e5e8786a1193a7aad3d30eace502ff/src/plugin.ts)。
- 已在父任务安装的同版本包运行`drawingTypes()`，实际得到79项；`createDrawing(type,{paneId:"price"})`对79项均成功构造。这验证目录和构造能力，不代替79项绘图UI回归。
- 许可是Apache-2.0，分发应携带LICENSE与NOTICE；项目NOTICE要求每个显示图表的页面/屏幕有可见Vela归属链接。保留默认水印即可；如关闭内建水印，应显示等价可见归属。[固定版本NOTICE](https://github.com/LuxAlgo/Vela/blob/c960d3f2e5e5e8786a1193a7aad3d30eace502ff/NOTICE)。不需要PineTS插件来使用这些手工绘图工具。
- 公开API：从`@luxalgo/vela`或`@luxalgo/vela/plugin`读`drawingTypes()`；使用`chart.drawings.setTool(type)`激活；`add/update/select/undo/redo/toJSON/fromJSON`控制对象与历史。工具可使用Core的原生工具栏，或让本项目搜索目录驱动相同API。
- 0.11.0公开`defineDrawing`、`registerDrawingType`、`registerDrawingGroup`；`DrawingTypeKey`允许自定义字符串。插件可声明anchors、placement、angleSnap、props、schema、shapes，复用Core的编辑/历史/持久化。官网Pro的custom-tools页面仍有“不能动态注册、闭合union”的旧描述，与已发布包及固定commit代码不符，以包为准。
- DM的常驻`setAngleSnap`扩展不在0.11.0公开DrawingsControl中；原生Shift角度约束存在。接入时不要无条件调用DM私有的同名控制方法。

### 95条直接静态注册

各行来源为本报告开头指定的DM包与字符偏移。Core列“有”表示0.11.0同type已注册；“缺”不等于确定属于Pro或DM私有。

| type | 中文名 | 英文名 | registry group | DM字符位置 | Core 0.11.0 |
|---|---|---|---|---:|---|
| `trendline` | 趋势线 | Trend Line | `lines` | 625722 | 有 |
| `hline` | 水平线 | Horizontal Line | `lines` | 625865 | 有 |
| `ray` | 射线 | Ray | `lines` | 626212 | 有 |
| `extendedline` | 延长线 | Extended Line | `lines` | 626859 | 有 |
| `vline` | 垂直线 | Vertical Line | `lines` | 627009 | 有 |
| `hray` | 水平射线 | Horizontal Ray | `lines` | 627152 | 有 |
| `crossline` | 十字线 | Cross Line | `lines` | 627295 | 有 |
| `infoline` | 信息线 | Info Line | `lines` | 627439 | 有 |
| `trendangle` | 趋势角 | Trend Angle | `lines` | 627581 | 有 |
| `box` | 矩形 | Rectangle | `shapes` | 627726 | 有 |
| `text` | 文字 | Text | `annotations` | 627893 | 有 |
| `callout` | 引线标注 | Callout | `annotations` | 628155 | 有 |
| `note` | 便笺 | Note | `annotations` | 628958 | 有 |
| `pricenote` | 价格便笺 | Price Note | `annotations` | 629132 | 有 |
| `comment` | 评论框 | Comment | `annotations` | 629310 | 有 |
| `pricelabel` | 价格标签 | Price Label | `annotations` | 629491 | 有 |
| `signpost` | 路标 | Signpost | `annotations` | 629671 | 有 |
| `parallelchannel` | 平行通道 | Parallel Channel | `channels` | 630283 | 有 |
| `disjointchannel` | 非平行通道 | Disjoint Channel | `channels` | 630462 | 有 |
| `flattopbottom` | 平顶或平底通道 | Flat Top/Bottom | `channels` | 630739 | 有 |
| `regressionchannel` | 线性回归通道 | Linear Regression | `channels` | 631073 | 有 |
| `pitchfork` | 安德鲁斯分叉线 | Pitchfork | `pitchforks` | 631234 | 有 |
| `schiffpitchfork` | Schiff分叉线 | Schiff Pitchfork | `pitchforks` | 632092 | 有 |
| `modifiedschiffpitchfork` | 修正Schiff分叉线 | Modified Schiff Pitchfork | `pitchforks` | 632253 | 有 |
| `insidepitchfork` | 内部分叉线 | Inside Pitchfork | `pitchforks` | 632431 | 有 |
| `pitchfan` | 分叉扇形 | Pitchfan | `pitchforks` | 632810 | 缺 |
| `arrow` | 箭头 | Arrow | `shapes` | 633106 | 有 |
| `ellipse` | 椭圆 | Ellipse | `shapes` | 633256 | 有 |
| `triangle` | 三角形 | Triangle | `shapes` | 633424 | 有 |
| `polyline` | 折线 | Polyline | `shapes` | 633910 | 有 |
| `freehand` | 画笔 | Brush | `shapes` | 634081 | 有 |
| `highlighter` | 荧光笔 | Highlighter | `shapes` | 634248 | 有 |
| `circle` | 圆形 | Circle | `shapes` | 634815 | 有 |
| `rotatedrect` | 旋转矩形 | Rotated Rectangle | `shapes` | 634981 | 有 |
| `path` | 路径 | Path | `shapes` | 635163 | 有 |
| `arc` | 圆弧 | Arc | `shapes` | 635297 | 有 |
| `curve` | 曲线 | Curve | `shapes` | 635458 | 有 |
| `arrowmarkup` | 向上箭头标记 | Arrow Mark Up | `shapes` | 635614 | 有 |
| `arrowmarkdown` | 向下箭头标记 | Arrow Mark Down | `shapes` | 635764 | 有 |
| `flagmark` | 旗帜 | Flag | `stamps` | 636247 | 有 |
| `iconstamp` | 图标印章 | Icon | `stamps` | 636384 | 有 |
| `emoji` | 表情符号 | Emoji | `stamps` | 636523 | 缺 |
| `icon` | 图标 | Icon | `stamps` | 636675 | 缺 |
| `fibretracement` | 斐波那契回撤 | Fib Retracement | `fibonacci` | 637112 | 有 |
| `fibextension` | 斐波那契扩展 | Fib Extension | `fibonacci` | 637270 | 有 |
| `fibextensiontrend` | 趋势斐波那契扩展 | Trend-Based Fib Extension | `fibonacci` | 637499 | 有 |
| `fibfan` | 斐波那契扇形 | Fib Fan | `fibonacci` | 637793 | 有 |
| `fibtimezones` | 斐波那契时间区 | Fib Time Zones | `fibonacci` | 637935 | 有 |
| `fibchannel` | 斐波那契通道 | Fib Channel | `fibonacci` | 638288 | 有 |
| `fibspeedfan` | 斐波那契速度阻力扇 | Fib Speed Resistance Fan | `fibonacci` | 638437 | 有 |
| `trendfibtime` | 趋势斐波那契时间 | Trend-Based Fib Time | `fibonacci` | 638600 | 有 |
| `fibcircles` | 斐波那契圆 | Fib Circles | `fibonacci` | 639235 | 有 |
| `fibarcs` | 斐波那契速度阻力弧 | Fib Speed Resistance Arcs | `fibonacci` | 639385 | 有 |
| `fibwedge` | 斐波那契楔形 | Fib Wedge | `fibonacci` | 639546 | 有 |
| `fibspiral` | 斐波那契螺旋 | Fib Spiral | `fibonacci` | 639692 | 有 |
| `gannfan` | 江恩扇形 | Gann Fan | `fibonacci` | 640046 | 有 |
| `gannbox` | 江恩箱 | Gann Box | `fibonacci` | 640189 | 有 |
| `gannsquare` | 江恩方形 | Gann Square | `fibonacci` | 640502 | 有 |
| `gannsquarefixed` | 固定江恩方形 | Gann Square Fixed | `fibonacci` | 640825 | 缺 |
| `dedekind` | 戴德金镶嵌 | Dedekind Tessellation | `geometry` | 641212 | 有 |
| `sonic` | 声速图形 | Sonic | `geometry` | 641700 | 有 |
| `supersonic` | 超声速图形 | Supersonic | `geometry` | 641838 | 有 |
| `goldensonic` | 黄金声速图形 | Golden Sonic | `geometry` | 642368 | 有 |
| `goldensupersonic` | 黄金超声速图形 | Golden Supersonic | `geometry` | 642519 | 有 |
| `xabcd` | XABCD形态 | XABCD Pattern | `patterns` | 643102 | 有 |
| `abcd` | ABCD形态 | ABCD Pattern | `patterns` | 643293 | 有 |
| `elliottimpulse` | 艾略特推动浪1–5 | Elliott Impulse Wave (1-5) | `patterns` | 643460 | 有 |
| `elliottcorrection` | 艾略特调整浪ABC | Elliott Correction Wave (ABC) | `patterns` | 643651 | 有 |
| `headshoulders` | 头肩形态 | Head & Shoulders | `patterns` | 643848 | 有 |
| `datepricerange` | 日期与价格区间 | Date & Price Range | `measure` | 644801 | 有 |
| `long-position` | 多头仓位图 | Long Position | `measure` | 645375 | 缺 |
| `short-position` | 空头仓位图 | Short Position | `measure` | 645545 | 缺 |
| `position` | 多空仓位图 | Long/Short Position | `measure` | 645717 | 有 |
| `magnifier` | 局部放大器 | Magnifier | `measure` | 646015 | 有 |
| `anchoredvwap` | 锚定VWAP | Anchored VWAP | `measure` | 646337 | 有 |
| `fixedrangevp` | 固定区间成交量分布 | Fixed Range Volume Profile | `measure` | 646604 | 有 |
| `anchoredvp` | 锚定成交量分布 | Anchored Volume Profile | `measure` | 646768 | 缺 |
| `pricealert` | 价格告警线 | Price Alert | `measure` | 647068 | 缺 |
| `fixedrangetpo` | 固定区间TPO分布 | Fixed Range TPO Profile | `measure` | 647363 | 缺 |
| `cycliclines` | 周期线 | Cyclic Lines | `measure` | 648169 | 缺 |
| `timecycles` | 时间周期 | Time Cycles | `measure` | 648326 | 缺 |
| `sineline` | 正弦线 | Sine Line | `measure` | 648503 | 缺 |
| `daterange` | 日期区间 | Date Range | `measure` | 648654 | 缺 |
| `pricerange` | 价格区间 | Price Range | `measure` | 648820 | 缺 |
| `arrowmarker` | 箭头指示标记 | Arrow Marker | `shapes` | 648987 | 缺 |
| `projection` | 投影 | Projection | `measure` | 650288 | 缺 |
| `forecast` | 预测 | Forecast | `measure` | 650454 | 缺 |
| `barspattern` | K线形态复制 | Bars Pattern | `measure` | 650699 | 缺 |
| `ghostfeed` | 模拟K线路径 | Ghost Feed | `measure` | 650997 | 缺 |
| `anchoredtext` | 固定位置文字 | Anchored Text | `annotations` | 651416 | 缺 |
| `anchorednote` | 固定位置便笺 | Anchored Note | `annotations` | 651588 | 缺 |
| `table` | 表格 | Table | `annotations` | 651869 | 缺 |
| `image` | 图片 | Image | `annotations` | 652156 | 缺 |
| `xpost` | 社交帖子 | Post | `annotations` | 652379 | 缺 |
| `doublecurve` | 双曲线 | Double Curve | `shapes` | 652590 | 缺 |

### 另外11条共享group注册

这些不是动态推测：压缩包中仍是明确的type与label，只是group继承自`C3`或`PI`；两者均为`patterns`。

| type | 中文名 | 英文名 | registry group | DM字符位置 | Core 0.11.0 |
|---|---|---|---|---:|---|
| `gartley` | 加特利形态 | Gartley | `patterns` | 644246 | 有 |
| `bat` | 蝙蝠形态 | Bat | `patterns` | 644310 | 有 |
| `butterfly` | 蝴蝶形态 | Butterfly | `patterns` | 644366 | 有 |
| `crab` | 螃蟹形态 | Crab | `patterns` | 644434 | 有 |
| `shark` | 鲨鱼形态 | Shark | `patterns` | 644492 | 有 |
| `cypher` | 赛福形态 | Cypher | `patterns` | 644552 | 有 |
| `threedrives` | 三驱动形态 | Three Drives Pattern | `patterns` | 649278 | 缺 |
| `trianglepattern` | 三角形态 | Triangle Pattern | `patterns` | 649433 | 缺 |
| `elliotttriangle` | 艾略特三角浪ABCDE | Elliott Triangle Wave (ABCDE) | `patterns` | 649610 | 缺 |
| `elliottdoublecombo` | 艾略特双重组合浪WXY | Elliott Double Combo Wave (WXY) | `patterns` | 649778 | 缺 |
| `elliotttriplecombo` | 艾略特三重组合浪WXYXZ | Elliott Triple Combo Wave (WXYXZ) | `patterns` | 649951 | 缺 |

### 缺口与复用决策

用户指出的斐波那契、ABC形态和Arc都在Core中：12种Fib、ABCD/XABCD、Elliott ABC、6种谐波，以及Arc/Curve/Path。因此当前应直接启用完整原生Core目录、编辑系统和对象管理，不能继续仅靠手写18个近似按钮。

**30个DM同名缺口**：`pitchfan`, `emoji`, `icon`, `gannsquarefixed`, `long-position`, `short-position`, `anchoredvp`, `pricealert`, `fixedrangetpo`, `cycliclines`, `timecycles`, `sineline`, `daterange`, `pricerange`, `arrowmarker`, `threedrives`, `trianglepattern`, `elliotttriangle`, `elliottdoublecombo`, `elliotttriplecombo`, `projection`, `forecast`, `barspattern`, `ghostfeed`, `anchoredtext`, `anchorednote`, `table`, `image`, `xpost`, `doublecurve`。

这些type在官方0.11.0 runtime注册表和对应gitHead注册表中均没有。不能据缺失推断它们全是付费Pro，也不能从DM公开可下载JS推断许可允许搬运。官方当前Pro文档把交互绘图归在Core，把增强搜索菜单、描述卡、Alt轮盘归为Pro；未找到这30项逐一对应的公开许可/发布说明。先称为“DM部署扩展、来源许可未证实”，通过Core插件独立实现真正需要的差异，或等待上游公开支持。

可以减少重复工作，但不可无声冒充等价：`long-position`/`short-position`应评估映射到Core统一`position`的方向设置；`emoji`/`icon`可评估`iconstamp`的glyph；单轴范围可评估`datepricerange`的显示设置。先验证交互与序列化，不能只改type字符串。

另外，Core自带`fixedrangevp`、`anchoredvwap`绘图，不能把所有成交量相关工具都误列Pro。`fixedrangetpo`/`anchoredvp`同名绘图仍在缺口中；完整Footprint/TPO图表、DOM等订单流能力与手工绘图目录是不同层，不由此目录的存在推导。

Pro边界来源：[官方drawing tools](https://vela.dev/docs/pro/charts/drawings/tools/)。版本API判定以已经校验的npm包和固定Git commit优先，不把网站文档的历史工具数量当代码事实。

## 独立扩展实现（本地模块，2026-12-04）

新增 `prototype/vela-extra-tools.js`，只使用官方公开 Plugin SDK：`defineDrawing`、`getDrawingType`、`registerDrawingType`。未复制 DMCharts 代码。调用 `registerExtraDrawingTools()` 后增加 **21项**，连同Core的79项共100个已注册工具；与DM106项同type覆盖97项，仍有9项未注册。数字不能表述成“DM全部功能已复刻”。

模块导出 `EXTRA_TOOL_CATALOG` 与 `UNIMPLEMENTED_TOOLS`；前者仅包含有实际几何/原生行为的工具，后者包含原因，不能传给setTool。应在构造workspace和读取drawingTypes之前调用注册函数；该函数幂等。构建系统将它和Vela一起打包，必须共用同一个registry实例。

### 已实现的明确行为

| type | 实际行为与边界 |
|---|---|
| `elliotttriangle` | 6点折线，0/A/B/C/D/E标签；手动标注，不自动认定符合波浪理论。 |
| `elliottdoublecombo` | 4点折线，0/W/X/Y标签。 |
| `elliotttriplecombo` | 6点折线，0/W/X/Y/X/Z标签。 |
| `threedrives` | 7个可编辑坐标，X/A/1/B/2/C/3标签；显示后两段驱动相对前一回撤的幅度比，不做自动成功判定。 |
| `trianglepattern` | 4个转折点A/B/C/D、上下边界延伸线与内部填充；用户自己决定是否形成收敛三角，不伪造形态识别结果。 |
| `pitchfan` | 3点，原点加两个边界参考点；以可编辑Fib比例在两参考点之间插值并生成射线。 |
| `doublecurve` | 两端点和两个控制柄的三次贝塞尔曲线；放置未完成时有线段/二次曲线预览。 |
| `arrowmarker` | 两点实心箭头，箭杆宽度和箭头大小可改；启用官方45° angleSnap。 |
| `cycliclines` | 两点确定周期，沿整个可见区重复垂线；有密度上限防止退化尺度阻塞页面。 |
| `timecycles` | 两点确定周期宽度，重复半椭圆；高度/宽度比可调。 |
| `sineline` | 三点定义基线、完整周期和振幅，绘制连续正弦线。 |
| `daterange` | 水平时间测量；终点仅沿x移动，显示时长和可用的bar数。 |
| `pricerange` | 垂直价格测量；终点仅沿y移动，显示价差和百分比。 |
| `emoji`、`icon` | 真正的字符/emoji绘图，尺寸和字符可在设置中编辑；未实现DM原版图标选择网格。 |
| `long-position`、`short-position` | 继承Core原生PositionTool行为，通过公开注册表取得构造器；保留原生风险收益计算、止损/目标、仓位设置及编辑，分别固定多/空方向；不下单。 |
| `gannsquarefixed` | 继承Core原生GannSquare的网格、扇线、弧和设置；创建与拖端点时约束为屏幕正方形，然后保存time/price锚点。后续坐标轴比例变化时按数据锚点绘制。这是独立定义的固定方形交互，不声明与DM所有参数一致。 |
| `forecast` | 两点定义起始价、目标价和截止时间；用实际提供的OHLC验证目标是否触达。只用起点之后、截止之前结束的完整K线；跨截止的K线不能证明及时触达。缺少后续bar时为待验证，显示措辞为完整K线内触达/未触达。 |
| `barspattern` | 两点选择历史区间，在放置确认时保存OHLC副本，复制后可平移、横向伸缩、上下镜像；后续源数据更新不会改写副本。最多240根，超限在绘图文字中标明。 |
| `ghostfeed` | 用户定义折线路径，生成有确定种子的情景K线；数量、振幅、扰动可调；支持连续多点、Enter/双击结束。图上明确显示“情景模拟·非真实行情”，不宣称预测概率或历史数据。 |

公开定义对照仅用于确认产品含义，代码为独立实现：[Three drives工具](https://www.tradingview.com/support/solutions/43000570172-three-drives-pattern-drawing-tool/)、[Pitchfan工具](https://www.tradingview.com/support/solutions/43000518143-pitchfan-drawing-tool/)、[固定江恩方形](https://www.tradingview.com/support/solutions/43000791675-gann-square-fixed-drawing-tool/)、[目标价格预测](https://www.tradingview.com/support/solutions/43000517004-position-forecast-drawing-tool/)、[Ghost feed](https://www.tradingview.com/support/solutions/43000748168-ghost-feed-drawing-tool/)。其中Three drives官方说明文本描述5个关键点，但坐标面板列7个坐标；本实现明确采用7坐标的可编辑标注，不声称全部谐波校验规则已实现。

### 9项仍未注册

| type | 所缺的真实能力 |
|---|---|
| `projection` | DM投影工具的公开几何规范仍不清楚；不能把任意扇区或测量波段工具改名冒充。 |
| `anchoredvp` | 分价成交量来源、分箱及延续更新语义。不能把均分OHLCV直方图默认为真实成交量分布。 |
| `fixedrangetpo` | TPO时段、价格格、会话和历史数据粒度。 |
| `anchoredtext`、`anchorednote` | 屏幕坐标锚定的放置、拖动、缩放及保存闭环。 |
| `table` | 真正的单元格编辑、行列管理。 |
| `image` | 图片选择、资源持久化、缩放编辑。 |
| `xpost` | 外部帖子内容载入和嵌入/离线保存机制。 |
| `pricealert` | 告警执行、运行状态与持久化，而不是只有一根线。 |

### 验证与未验证

`node --test tests/vela-extra-tools.test.mjs`：37项测试通过。包括21个工具逐一创建、放置、序列化/恢复、有效bounds与shape校验；未完成放置及重合点；关键标签/控制柄；固定方向和轴约束；历史快照隔离；预测时间窗；情景OHLC不变量。native行为继承类保留原生类身份，使用原生绘制路径。

这些是Node与几何层验证。实际画布渲染、浏览器放置体验、布局变化及每个工具的设置界面仍由主任务验收，不能把37个测试通过说成所有交互已完成浏览器回归。


## 主界面验收记录

本地浏览器已验证：圆弧三点放置；Shift 将斜向点击约束到水平线；斐波那契回撤显示比例线与价格；ABCD 显示转折标签及比率；扩展 WXY 的四点放置；圆弧与趋势线保存后刷新仍在对象树；RSI 添加后刷新仍在指标列表。

面板关闭、侧栏宽度和图表比例调整后刷新恢复。原生工具分组菜单在四图模式下曾被宿主裁切，已调整为基于浏览器可见范围定位，复查可展开与滚动。全部工程测试57项通过。该记录不表示100项工具的全部设置组合都经过人工验收。
