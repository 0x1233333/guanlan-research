# 三项分析绘图：定义、数据接口和验证

实现文件：`prototype/vela-analysis-tools.js`。它独立注册 `projection`、`anchoredvp`、`fixedrangetpo`，复用 Vela 公开 Plugin SDK 的放置、设置、端点、对象管理与序列化；没有复制 DMCharts 实现。工具名对应所需能力，以下明确本实现采用的数学定义，不声明所有参数与 DM 私有扩展一致。

## 数学与数据语义

### 测量波段投影

三个可编辑点 A、B、C；第四点 D 由参数计算。

- 线性价格：`D.price = C.price + priceRatio × (B.price − A.price)`。
- 对数价格：`D.price = C.price × exp(priceRatio × log(B.price / A.price))`，要求三个价格均大于零。
- 时间：`D.time = C.time + timeRatio × abs(B.time − A.time)`，使用实际经过时间。

倍率、线型可编辑。图上明确显示“手动测量波段投影 / 非真实未来行情”，不会为未来区间合成行情。这是明确定义的测量波段投影，不把含义尚不明确的 DM 投影工具当作已逐像素复刻。

### 锚定成交量分布

起点到最新已提供 K 线，优先使用真实低周期数据。每根 K 线的 volume 按其 high–low 与价格箱的重叠长度分配；平价 K 线全部分配到其价格箱。每根有效 K 线的分配量守恒。数据缺量时跳过并显示数量，全部缺量或数据源声明没有 volume 时不画假分布。

这是 **OHLCV 均匀密度估算**，不是逐笔分价重建。Tick volume 会显示“Tick数量加权估算”，不会改称真实成交量。显示源名称、实际 barMs 粒度、实际覆盖起点、价格格与价值区间参数；历史窗口不完整时如实标明。锚定区间的产品含义参考[TradingView 官方 AVP 说明](https://www.tradingview.com/support/solutions/43000707989-anchored-volume-profile-drawing-tool/)；分箱估计方法是本项目公开声明的实现选择。

### 固定区间 TPO

选择 `[from,to)`，明确截止时刻不包含。交易时段依交易所 IANA 时区和真实交易日展开。对于每个交易时段内的时间块，每个价格箱最多记一次访问，无论有多少根低周期 K 线重复触及。显示 TPO 次数、字母、POC、连续扩展的价值区间。

输入包含时间块分钟数、自动格数或显式每格价格、交易时区、可分段交易时间、交易日、计算数据粒度。此计数口径符合官方描述的“每个时间段访问过的每个价格级别有一个块”。[TradingView 官方 TPO 说明](https://www.tradingview.com/support/solutions/43000713306-time-price-opportunity-tpo-indicator/)

限制不是隐藏的：

- 源 K 线比所选 TPO 时间块更粗时拒绝生成分布，提示取更细数据或增大时间块。
- K 线跨时间块、交易段或所选区间边界时，不把整根 high–low 复制进多个块；该根被排除并计入边界数量。
- 间断不填补行情，缺失时间块不被压缩；例如 A 后缺 B、C，下一块仍为 D。
- 午休、隔夜与周末按设置处理。DST 的23/25小时交易日按实际经过时间分块，重复的本地时间不会合并。
- 覆盖率是“已提供、可归属的 K 线时长 / 所选交易时段时长”。无假日表时未覆盖部分可能是休市或缺数，界面使用中性说明，不把所有空白当行情故障。
- 未知时区或交易时段需要用户补充，绝不默认股票24小时交易。

POC 取最大权重格，同权重先取较靠近分布中间者。价值区间从 POC 逐行比较相邻权重扩展，同权重取较高价格一侧，直至达到设置百分比。这是本项目明确的确定性规则。

## 宿主接入

在同一个 vendor bundle 中导入，确保使用同一个 Vela registry：

```js
registerAnalysisTools();
const analysis = installAnalysisData(chart, {
  element: cardElement,
  source: () => ({
    key: 'tradingview:asset-id',
    label: '实际数据提供方 / 标的',
    timeframe: '1h',
    barMs: 3600000,
    volumeKind: 'tick', // tradeVolume / tick / none / unknown
    timeZone: 'America/New_York',
    session: '0930-1600:23456',
    sessionFormat: 'tradingview',
    sessionDays: null,
    tickSize: 0.01,
  }),
  loadBars: async ({ sourceKey, from, to, preferredTimeframe, maxBars, signal }) => {
    // Query the actual provider. All timestamps are milliseconds; [from,to).
    return {
      bars, barMs: actualBarMs, timeframe: actualTimeframe,
      sourceKey, sourceLabel, volumeKind, truncated, warning,
    };
  },
});
```

`loadBars` 返回实际粒度，不能把请求的1分钟标签贴在返回的1小时数据上。它必须尊重请求范围，或通过 `truncated/warning` 明确历史限制。返回 sourceKey 如果与请求不一致会被拒绝；barMs 缺失会被拒绝。

- `analysis.prepare()`：程序调用 setTool/add 前可调用；卡片 element 的 pointerdown 捕获阶段也会自动调用，写入本卡上下文和源快照。
- `analysis.rebindDocument(savedJSON)`：恢复本卡 JSON 前调用，生成副本并绑定本卡上下文；没有增加一次几何编辑的 undo。若保存的 sourceKey 与当前不同，会保留原 sourceKey，禁止偷偷混用当前图表数据。
- `analysis.dispose()`：移除监听并取消正在进行的请求。

每卡有独立 scope，不以 Vela 局部的 `dw-1` 之类 ID 查找行情。即使多张图绘图 ID 相同、工具默认样式共享，已创建对象仍拥有各自上下文。

没有注入 loadBars 时，工具使用官方 `Projector.seriesInRange(timeframe,from,to)`；这是属于当前 chart 自身 symbol 的缓存/异步接口，会由 Vela 自动重绘。如果 provider 不能按范围取更低周期、市场只有 inline data 或范围超限，则明确回退到当前真实图表 K 线。TPO 的粗粒度校验依然生效。

## TradingView 时段与量字段

安全支持常见 `HHmm-HHmm:23456` 和共享交易日的多段形式，TV周日1映射为本模块周日0。隔夜 TV 时段的 weekday 指结束交易日，转换为本模块起始日；例如 `1700-1700:23456` 转为周日到周四17点起始。午夜完整日特殊形式不作前移。参考[官方 session 语法](https://www.tradingview.com/pine-script-docs/concepts/sessions/)及[扩展时段的隔夜说明](https://tradingview.com/charting-library-docs/latest/connecting_data/time-and-sessions/Extended-Sessions/)。

没有 weekday 后缀且元数据没有提供交易日时，本实现保守要求手填，不猜测股票每周七天开市。带 `F` 日偏移、混合跨日分段等暂未支持语法也要求手填。原字符串保存在 `sourceSessionRaw`，不会静默丢失。

量字段 `tick/ticks/tickVolume` 统一为 tickVolume，同时保存原值 `sourceVolumeKindRaw`。未确认的量单位显示未知；没有 volume 时没有推造。

## 验证

`node --test tests/vela-analysis-tools.test.mjs`：**24项通过**。

覆盖：量守恒、平价K线、缺量、重复修订、请求区间、过密分箱、价值区间、时间价位去重、真实缺口、缺元数据、跨块K线、午休、隔夜、DST、TV时段转换、tick来源保留、线性/对数投影、创建/参数/保存恢复、同ID多卡隔离、源/粒度校验、官方低周期 gateway、粗数据拒绝及未完成放置。

浏览器画布与实际后端接口联调由主任务验收。Node 测试不能证明某个提供方对任意历史区间都能返回完整低周期数据；界面会保留实际数据粒度与覆盖限制。
