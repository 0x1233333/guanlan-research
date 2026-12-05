# 真实行情后端：来源核对与验证记录

核对日期：2026-12-04–05。范围为本机真实网络请求、源码只读研究和后端自动测试。没有使用用户账户登录，没有读取或迁移 OpenChart 已保存的密码/令牌，没有修改 内部采集服务器 的文件、任务或服务。

## 实现与接口

- `market-data.mjs` 导出 `fetchMarketBars({asset,timeframe,limit,source,allowProxy,from,to})`、`handleMarketRequest(req,res,url)`、`setTradingViewSessionProvider(fn)`、`clearMarketCache()`。
- HTTP：`GET /api/market/catalog`，`GET /api/market/bars`，`GET /api/embed/x-post?url=…`。
- `source` 枚举为 `auto | tradingview | binance | yahoo | eastmoney`。沪深 300 的 auto 顺序为 Eastmoney → TradingView → Yahoo；Eastmoney 只适配 `asset=sh`，其他品种明确返回 SOURCE_UNSUPPORTED，不替换为其他指数。
- 支持周期：1m、5m、15m、30m、1h、4h、1d、1w。单次请求本地上限 1000 根；实际返回条数由来源决定，不能保证所有标的都有同样历史深度。
- OHLCV `time`、`quote.time`、`fetchedAt`、`asOf`、`coverage.from/to` 均为 Unix 秒。成交量缺失保留 `null`。指数源所有 volume=0 时按缺失哨兵处理，并记录警告；不把缺失量补为 0。
- `source` 包含真实供应商、精确 symbol、URL、标的描述、代理标记、公开/账户访问方式、时区/交易时段和成交量口径。`delay` 区分实时、延迟、未知；`warnings` 包含容量、缺失量和代理标的限制。
- `coverage` 给出本次实际首尾柱时间和条数。**目前仅取最近 limit 根，不支持任意 from/to 历史分页**；传入范围会返回明确警告和 `rangeRequestSupported:false`，不会生成缺口。前端低周期统计必须检查是否覆盖锚点范围，不能把部分覆盖当完整历史。
- TradingView 的 `sessionFormat:'tradingview'` 表示返回的是供应商原始复杂会话语法，不能按普通 `09:30-16:00` 字符串解析。未知 sessionDays 保留 null，不默认股票全天交易。`volumeKind:null` 表示源未说明口径；`tick` 不能当集中市场成交量。
- 真实请求以 4 个并发为上限，相同请求合并，成功响应缓存 20 秒。响应保存原始抓取时间；错误不返回过期成功数据或模拟数据。
- 缓存失效使用 generation：登录/退出清理后，新请求不会复用旧的 pending 请求；旧请求仍可给原调用方返回它实际使用的来源，但不能重新写入新缓存，也不能删除新 generation 的 pending 项。
- 源选择 `auto` 只尝试相同标的。Yahoo 的 GC=F、CL=F、BTC-USD、ETH-USD 在对应现货/连续期货映射下明确标为代理；必须显式 `allowProxy:true`，否则 HTTP 409。没有静默把现货黄金改成黄金期货。

## 为什么采用这些来源

### DMCharts

已由同任务的 DMCharts 源码研究核对公开部署包 `/tmp/tradingapp-public-assets/dmcharts-main.js` 和 `dmcharts-app.js`。入口将 dmcharts.com 映射到 live.dmcharts.com；其 broker 目录把 Pepperstone/BlackBull 路由至 cTrader，把 IC Markets/Exness/FOREX.com/Vantage 路由至 MT5，并使用自己的同源 relay 路径。公开入口：<https://dmcharts.com/chart/>；本次主包：<https://dmcharts.com/assets/main-DGG_ZyQN.js>。

这些证据说明 DMCharts 使用其服务端行情/券商通道；它们不构成一个已验证、允许其他本机应用直接使用的免费公共 OHLCV 服务合同。本实现没有调用其私有 broker relay、借用其账户或把 DMCharts 的网页可见报价宣称为我们的已接入数据源。DMCharts 的可借鉴点是图表和来源组织方式；可独立验证的行情继续使用公开供应商接口。

### 内部采集服务器 财经日报采集器

通过既有 SSH 主机配置 `hermes-server` 只读访问。主机实际是 Windows。先找到 2026-08 迁移 staging 副本，随后继续定位到较新的实际工作目录：

`<collector source>/nextgen`

以下是该目录中的代码证据，不是把旧 staging 副本当作当前系统：

- `market_system/collectors.py:67` 的 `yahoo_history` 使用 `query1.finance.yahoo.com/v8/finance/chart/`，按日线请求；标记 `source='yahoo_chart'`、`source_priority=20`（约 92 行）。其中 79–90 行优先取 adjusted close，但 open/high/low 取原始字段。这种用于收益序列的混合口径不能直接搬到蜡烛图；本机后端统一取原始 OHLC，不把复权 close 与原始 high/low 混用。
- 同文件 `115` 行 `eastmoney_history` 使用 `push2his.eastmoney.com/api/qt/stock/kline/get`，优先级 10。
- 同文件 `134` 行 `tradingview_history` 调用 `scripts/tradingview_history.js`，保留真实 bar 字段，标记 `source='tradingview'`、优先级 30（约 155 行）。
- `scripts/tradingview_history.js:15` 默认 1D，28 行列出 1/3/5/15/30/45/60/120/180/240/1D/1W/1M；80 行调用 `chart.setMarket`，使用第三方 TradingView socket adapter。代码支持参数与当前本机网络能否使用是两个问题，本机后端另做了下述真实请求验证。
- `docs/source-audit.md:13–14` 明确说明：全球日线 OHLCV 主要由 Yahoo Chart 提供，固定的非浏览器 TradingView WebSocket 适配器补缺；CDP 只是运维备用；大陆指数/交易额来自 Eastmoney，融资数据还使用上交所/深交所官方 JSON。
- `collectors.py:655` 的 Binance 函数是期货持仓量历史，`source-audit.md:25` 的 Binance/OKX/Bybit 还用于永续资金费率；不能把这些辅助指标误称为当前图表的现货 K 线。
- 旧迁移副本 `sources/crypto_binance.mjs:1` 则明确使用 `https://data-api.binance.vision/api/v3/ticker/24hr`，symbol 为 BTCUSDT/ETHUSDT。其 `yf_market_snapshot.py` 使用 Yahoo chart 5 分钟数据；这只能说明旧版本设计，不代替上述 nextgen 证据。

因此本机后端复用的是已经独立验证的**来源与数据语义**，没有把日报 JSON、日线历史库或宏观/资金费率指标硬当分时 OHLCV。没有对该服务器执行采集、修改任务、读取日志/浏览器 profile/密钥，亦未将服务器部署为本机行情代理；本次没有验证其当前调度是否正在运行。其日线/宏观数据管线可作为后续研究资料接入，不能宣称已完成远程日报数据联动。

随后按用户的日报源优先要求接入了 Eastmoney，作为沪深 300 自动选择首选，也可明确选择。其 `push2his.eastmoney.com/api/qt/stock/kline/get`、`secid=1.000300` 已真实返回多周期数据。该适配不扩大到其他指数。分钟行使用供应商区间结束标签，按明确的 Asia/Shanghai UTC+8 转为区间开始；不按本机时区猜测。午间休市不填柱，非预期交易时间标签会被剔除并警告。日线使用返回交易日的 09:30 周期键；周线以所属周周一 09:30 为周期键，并说明这不是“周一一定开市”的断言。常规交易时段与[上交所交易安排](https://english.sse.com.cn/start/trading/schedule/)核对，含午休和收盘集合竞价。

Eastmoney volume 保留原始数值，`volumeKind:null`、`volumeUnit:'unknown'`，未确认口径前不作为已验证真实量。1m 实测只返回最近一个交易日（约 240 根），且会忽略 lmt；仍按请求截取实际最近数据，未补齐历史。4h 由实际小时柱按上海交易日聚合，为上午 2 小时+下午 2 小时的 **4 个交易小时**，不是连续 4 个钟表小时；当日不完整或最早范围截断会明确提示。TradingView 沪深 300 原生 4h 的实际返回也一天一根、09:30 开始；两源价格精度和内部数据仍可能不同。

其报价接口 `push2.eastmoney.com/api/qt/stock/get` 本次实际 302 跳到 `push2delay.eastmoney.com`。后端仅允许这两个已验证官方主机的固定 `/api/qt/stock/get` HTTPS 路径，任何其他重定向都不会跟随。返回 `f43/f169/f170` 作为源价格/日涨跌，`f86` 是**源更新时间，非逐笔成交时间**；`delay.status='delayed'`、`seconds:null` 并写明延迟域，不猜 0 秒或 15 分钟。报价不可用时仅退回最后真实柱及其开盘时间，不冒充即时行情。

### OpenChart 与 Repaired 参考

本机源码：`<OpenChart source>/server/data/providers/tradingview/`。其 `protocol.ts` 和 `client.ts` 证明了 framed JSON、心跳回声、resolve_symbol/create_series、`timescale_update` 的 OHLCV、`series_completed` 延迟状态，以及匿名 `data.tradingview.com` / Pro `prodata.tradingview.com` 分流。

本机修复参考：`<OpenChart repaired source>/`，对应安装包 `apps/OpenChart-Repaired.app`。其修复解决的是 HTTP 200 仍含 2FA challenge、官方二次验证页、`.cn` 官方跳转、cookie 不变但认证状态变化，以及关闭窗口回调竞态。现实现由主任务独立重写并测试状态机；并未把旧补丁当作已完全正确的产品。

此次公开行情已独立实际请求验证，而非只照搬代码。调试中发现 `quote_add_symbols` 附加 flags 参数会导致 quote session `critical_error`，但 chart series 仍正常；已改为当前真实服务接受的 session+symbol 参数，并隔离报价订阅失败与图表失败。成功的 qsd 同时给出 `lp` 和 `lp_time`，避免把 K 线开盘时间冒充即时报价时间。

可选账户仍通过官方浏览器认证及官方 2FA 页面；没有自己实现或伪造 OTP 接口。此次没有真实用户凭据，因此账户连接和真实 2FA 完成未做端到端验证；相关测试使用可控响应和浏览器替身。

## 实际网络结果

首次验证 8 个资产 × 5 个主周期（15m/1h/4h/1d/1w）共 **40/40** 请求成功，各取到 50 根有效真实 OHLC（当时沪深 300 使用 TradingView）。之后新增 Eastmoney 首选，沪深 300 五主周期再次 **5/5 成功**：15m/1h/1d/1w 各 50 根，4h 请求 50 根实际只有 31 根，保留容量警告。以下表格为加入 Eastmoney 后的默认来源。未登录 TradingView。延迟不是从价格新旧推断，也不代表交易所此刻一定开市。

| 品种 | 默认实际源与精确 symbol | 当次源延迟 | 成交量边界 |
| --- | --- | --- | --- |
| 标普 500 | TradingView `SP:SPX` | 600 秒 | 有源值但未说明完整口径，volumeKind=null |
| 现货黄金 | TradingView `OANDA:XAUUSD` | streaming | tick 活动量，不是全市场成交量 |
| BTC | Binance `BTCUSDT` 现货 | 官方公开市场数据 | 基础资产真实交易量，USDT 报价 |
| 恒生指数 | TradingView `HSI:HSI` | streaming | 缺失量=null |
| 沪深 300 | Eastmoney `1.000300` | 报价跳转延迟域，秒数未披露 | 原始量保留，单位/口径未确认；TV 备用实测 900 秒 |
| 原油 | TradingView `NYMEX:CL1!` | 600 秒 | 连续期货存在换月，非现货原油 |
| 美元指数 | TradingView `TVC:DXY` | streaming | 缺失量=null |
| ETH | Binance `ETHUSDT` 现货 | 官方公开市场数据 | 基础资产真实交易量，USDT 报价 |

额外实测：

- 黄金 TradingView 与 BTC Binance，各取 1m/5m/30m 共 6/6 成功，分别 20 根。
- Eastmoney 1m/5m/15m/30m/1h/1d/1w 原始请求均成功；接入后 auto 沪深 300 的 1m 返回实际最近 50 根，未补超出一天的历史。报价重定向修复后，返回真实 4005.79、日变动 -54.14/-1.33% 及源更新时间，而不是本机抓取时间（价格仅为当次核对值）。
- BTC、ETH 明确选择 TradingView，也返回其 `BINANCE:*USDT` 真实数据。
- Yahoo SPX 1m、HSI 4h 成功；Yahoo 沪深 300 日线此次只返回 **1 根**，接口如实标明 coverage 和不足警告，不补历史。
- 显式接受代理后，Yahoo GC=F、CL=F 1h 成功；未接受代理则 409，不自动切换。
- Yahoo 4h 由真实 1h 数据按 UTC 4 小时桶聚合，只保留实际观测，空桶不生成；有缺失量的桶 volume=null。它可能与供应商原生交易时段 4h 柱不同，已写入 warnings。
- Yahoo 缺少 exchangeDataDelayedBy 时标 `unknown` 和“交易所延迟未确认”；不把新时间戳当成实时授权。仅有 chartPreviousClose 时不计算“当日涨跌”，因为它是请求区间基准，改为 change=null。
- X：公开 `jack/status/20` 官方 oEmbed 实际成功。`publish.twitter.com/oembed` 当时返回 301 到 `publish.x.com/oembed`；后端只允许这两个 HTTPS 官方固定路径，其他重定向拒绝。返回保留 blockquote/p、作者、原 URL、抓取秒时间，不含 widgets.js；前端仅解析引用纯文本，不执行返回 HTML。

## 自动与 HTTP 验证

`node --test tests/market-data.test.mjs tests/alerts.test.mjs tests/tradingview-auth.test.mjs`：最新 **38 项通过**（其中市场数据 13 项）。包括缺失 OHLC/量、UTC 聚合不补线、分帧与延迟、X URL/SSRF 重定向约束、代理确认、网络失败不生成价格、Eastmoney 上海时区/午休/周线键/部分 4h 桶、精确标的限制、官方延迟域与任意重定向拒绝、登录切换时旧 pending 行情不能污染新缓存，以及主任务新增的告警/认证取消、过期和并发状态回归。

使用临时本机 HTTP server 直接挂接 `handleMarketRequest`，没有启动第二个告警服务。实际结果：catalog 200/8 个资产；黄金 15m 200/10 根；未接受黄金期货代理 409；官方 X 引用 200；任意 localhost 引用 URL 400。`node --check server.mjs` 通过。

行情是本机服务运行期间轮询的真实来源数据，不是订单簿/逐笔流。30 秒左右的界面轮询、来源自身延迟、休市旧报价、接口限速和授权都应继续显示；成功一次不构成稳定性或可用性保证。没有实现券商下单，也没有将免费公开 OHLCV 描述成免费完整 footprint 所需的逐笔买卖方向数据。

## 官方核查链接

- [Binance Spot 市场数据端点](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints)：Klines 与 ticker 等公共市场数据接口。
- [TradingView 市场数据覆盖](https://www.tradingview.com/data-coverage/) 与 [额外市场数据说明](https://www.tradingview.com/support/solutions/43000471705-how-to-purchase-additional-market-data/)：市场/交易所费用与延迟按来源和授权变化，公开图表协议本身不是稳定官方数据 SDK。
- [Yahoo 的交易所和数据供应商](https://help.yahoo.com/kb/finance/article-exchanges-data-delays-sln2310.html) 与 [网页实时行情说明](https://help.yahoo.com/kb/SLN2321.html)：实时/延迟取决于交易所；本次接口没有明确延迟字段时保留未知。
- [X 官方发布入口](https://publish.x.com/)；此次验证了官方 oEmbed 端点的实际重定向和引用响应，没有调用付费 X 搜索/时间线 API。
