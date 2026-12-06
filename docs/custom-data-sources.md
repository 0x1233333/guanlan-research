# 第三方 REST JSON 行情数据源 v1

实现与核对日期：2026-12-05。该功能配置的是只读 HTTP GET 行情接口，不执行脚本、不接受自定义 JavaScript/SQL，不安装第三方代码。数据源须先保存，再通过真实请求验证，才会加入可用图表来源。

## 界面使用

设置页的“第三方行情数据源”可以新增、编辑、删除、停用和验证来源。填写名称、baseURL、path、认证方式和资产映射；可使用公开 Binance 示例。点击“保存并真实验证”后显示实际返回柱数、时间范围、最后价格和延迟声明。“仅保存”不激活未验证来源；“取消验证”会中止出站请求，并保留之前的验证状态。

既有资产可直接映射到供应商的 symbol。选择“新增资产”后填写短名、名称、显示符号、小数位、货币和市场；服务器生成来源范围内稳定 ID，验证后同时加入资产目录。来源和资产随本机配置保存，重启后恢复。删除/停用来源后它不再进入动态目录，已经显示的图表应由主界面刷新处理，不能以旧缓存冒充仍然可用的来源。

密钥输入不回填。编辑时留空保留旧密钥；清除密钥需停用或改为无认证。修改 baseURL 的 origin 时必须重新输入密钥，不能隐式把原来源凭据迁到新目标。

## 配置 API

所有配置写操作都要求 `Content-Type: application/json`，并拒绝跨来源请求。应用服务器还应保持 localhost Host 白名单。配置接口不提供 CORS。

| 路径 | 方法 | 行为 |
| --- | --- | --- |
| `/api/data-sources` | GET | 返回配置列表，认证只有 type/headerName/hasSecret |
| `/api/data-sources` | POST | 创建并持久化来源；验证状态清空 |
| `/api/data-sources/:id` | GET | 获取单项公开配置 |
| `/api/data-sources/:id` | PUT | 完整更新，保留 ID，增加 revision，须重新验证 |
| `/api/data-sources/:id` | DELETE | 删除来源及配置中的加密密钥内容 |
| `/api/data-sources/:id/test` | POST | 真实请求；可传 assetId/timeframe，默认首个映射、1h 或首个配置周期 |

来源 ID 格式为 `custom_<16位随机十六进制>`，不含冒号。配置示例（密钥位置仅是示例，不应写入仓库）：

```json
{
  "name": "我的行情服务",
  "baseURL": "https://feed.example.com",
  "path": "/v1/bars",
  "format": "standard-v1",
  "auth": {"type": "bearer", "secret": "由用户输入"},
  "enabled": true,
  "timeoutMs": 12000,
  "maxBars": 1000,
  "supportsRange": true,
  "timeframes": ["15m", "1h", "4h", "1d", "1w"],
  "timeframeMap": {"1h": "60", "1d": "D"},
  "query": {"symbol": "symbol", "timeframe": "interval", "limit": "limit", "from": "from", "to": "to"},
  "mappings": [
    {"assetId": "btc", "symbol": "BTC-USD"},
    {"assetId": "new:sol", "symbol": "SOL-USD", "asset": {"name": "Solana", "symbol": "SOLUSD", "decimals": 4, "currency": "USD", "market": "加密资产", "exchange": "我的服务"}}
  ]
}
```

`baseURL` 只能有协议、主机、端口；path 单独填写，不含 query 或 fragment。请求参数名可通过 query 映射，周期参数值可通过 timeframeMap 映射。标准响应中的 timeframe 仍须回显规范周期，例如请求参数 interval=60，但响应应为 timeframe=1h。

认证方式：`none`、`bearer`、`header`。header 另需 headerName，例如 X-API-Key；禁止 Cookie、Host、Origin、代理和连接管理头。密钥只放认证头，不支持把密钥放 URL。PUT 时 auth.secret 未出现或为空字符串表示保留；null 表示删除。

当前规范周期：1m/3m/5m/10m/15m/30m/1h/4h/1d/1w/1mo/3mo/6mo/1y。界面对应 1m/3m/5m/10m/15m/30m/1H/4H/1D/1W/1M/3M/6M/12M，大小写有意义；API 兼容这些显示别名。最多 24 个来源，每源最多 32 条映射；单次最多 1000 柱，来源可配置更低上限；超时 1000–30000 毫秒，响应最多 4 MB。HTTP 仅允许显式启用的本机/私有局域网地址（包括 .local）；远端必须 HTTPS。所有 HTTP 重定向都拒绝，即使同源，也必须由用户明确配置最终地址。

`new:sol` 保存后转换为类似 `custom_abcd…1234_sol` 的稳定 assetId。后续编辑须保留返回的完整 assetId。新资产元数据包括 id/symbol/name/market/exchange/color/decimals/currency；既有资产的身份不由第三方配置覆盖。

## 标准行情响应

`GET <baseURL><path>?symbol=…&timeframe=…&limit=…`。若配置 supportsRange=true，传入 from（包含）/to（不包含），均为 Unix 秒；后端也过滤范围外的行，但不补齐缺失历史。范围支持不代表返回完整覆盖，消费者仍必须查看实际 coverage。

响应结构：

```json
{
  "symbol": "BTC-USD",
  "timeframe": "1h",
  "bars": [
    {"time": 1700000000, "open": 100, "high": 102, "low": 99, "close": 101, "volume": null}
  ],
  "quote": {"price": 101, "time": 1700000100, "change": 1, "changePercent": 1},
  "delay": {"status": "delayed", "seconds": 60},
  "metadata": {"timezone": "Etc/UTC", "session": "24x7", "sessionFormat": "hours", "sessionDays": "1,2,3,4,5,6,7", "volumeKind": "real", "volumeUnit": "BTC"}
}
```

上面只是格式示意，不会作为行情装载。symbol 和规范 timeframe 必须与请求一致。time 必须是秒；把毫秒误作秒会被拒绝。OHLC 需完整并满足高低关系；重复时间按最后一条处理、结果按时间排序，无效行剔除并警告。没有有效柱时失败，不生成替代数据。volume 缺失为 null；零值和缺失不同。

quote/delay/metadata 可选。quote 无有效时间时，降级为最后真实柱的收盘价，时间明确是柱开盘时间。供应商的 quote.time 只被标为 source_update，不独立认证为逐笔时间。delay 的 realtime/delayed/unknown 都标“第三方声明”；缺失时是 unknown，不从抓取时间推断实时。metadata 的 volumeKind 是源声明，未知为 null；不默认所有资产 24x7。服务器不会返回上游任意错误正文、警告文本或未经允许的字段。

### Binance 原生数组预设

format=`binance-klines-v1`，baseURL=`https://data-api.binance.vision`，path=`/api/v3/klines`，timeframe 查询名为 interval。接口的毫秒开闭时间转换为秒，并检查每根开闭时间差确实符合所请求周期；不允许把 5m 错标为 1h。此格式只提供 Binance 原生周期；1mo 自动映射上游大写 1M，按实际日历月份长度检查。其他周期不得错映射。quote 使用最后真实柱价格及柱开盘时间，未假称逐笔报价。只有配置确实指向 Binance 官方 market-data 主机时，预设才提供其 UTC/24x7/交易量语义；其他兼容数组服务保留未知 metadata。参见 [Binance 官方市场数据接口](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints)。

## 状态、存储与错误

只有 enabled=true 且 lastCheck.ok=true 的来源进入目录。更改配置会使旧验证失效；验证进行中如果配置被修改/删除，旧结果不会激活新配置。取消验证保留先前状态，网络或结构验证失败记录明确失败；来源未通过时不参与自动行情选择。

本机文件：`data/custom-sources.json`、`data/custom-sources.key`。密钥用 AES-256-GCM 加密，文件权限 0600；新建目录 0700。加密 key 与配置都在本机，是**应用本地文件加密，不是系统 Keychain**，拥有该本机账户及两份文件的进程仍能解密。API、目录、验证结果和 UI 不回传明文或密文密钥；返回 hasSecret。写入先落临时文件再原子替换，读坏文件不会覆盖它。删除来源不宣称擦除了操作系统备份中的历史内容。

典型错误：CUSTOM_CONFIG、CUSTOM_AUTH_MISSING、CUSTOM_ORIGIN_CHANGED、CUSTOM_REDIRECT、CUSTOM_HTTP、CUSTOM_TIMEOUT、CUSTOM_SCHEMA、CUSTOM_EMPTY、CUSTOM_CHANGED、CUSTOM_STORAGE。上游 HTTP 错误只返回状态号，不回显可能包含密钥的响应正文。读取第三方配置失败时，内置行情仍可用。

## 集成接口

- 后端从 market-data.mjs 导入 `handleDataSourceRequest`，在静态路由前调用；返回 true 表示已处理。无需显式初始化，服务会惰性读取文件；可选调用 customSources.init()，但错误不应阻止内置源启动。
- `/api/market/catalog` 现在动态返回启用且验证通过的来源与资产；异步代码接口为 getMarketCatalog()。原同步 catalog() 仍只返回内置目录，供原有调用兼容。
- fetchMarketBars({asset,source,timeframe,limit,from,to}) 支持 custom_… 来源和新资产；输出与内置格式相同，并包含 source.customRevision。配置/验证/删除会失效行情缓存，不复用旧 generation pending 请求。
- UI：`mountDataSourceSettings(container,{onChanged(catalog),onError(error)})`，返回 refresh()/destroy()。onChanged 后主界面应同步 mutable ASSETS 和来源选项、清理旧客户端快照并刷新图表。启动时先 await 动态目录，再恢复包含新增资产的工作区。

## 实际验证记录

1. 公开 Binance SOLUSDT：使用本适配器真实请求，返回 10 根 1h 柱；同一临时配置保存后，创建新 service 实例重载并再次取到 5 根。测试配置和临时服务已清理，不改根 data 中用户/主任务配置。
2. 标准 JSON：临时本机只读 HTTP 桥接服务调用真实 Binance BTCUSDT，再按上面的标准 JSON 回包；本适配器经 HTTP 实际验证成功，10 根。它证明请求参数、标准响应、真实价格和 HTTP 链路可用，**不代表已验证任意外部收费供应商**。
3. 主任务浏览器集成：在真实设置 UI 新建 Binance 扩展 SOL 来源；10 根真实验证成功，主图加载 500 根，刷新后新资产和来源恢复。该可用来源由主任务决定保留，未被此测试清理。
4. 自动测试 `node --test tests/custom-sources.test.mjs tests/market-data.test.mjs`：23 项通过，其中 custom 10 项，覆盖本机 HTTP、源 schema、范围过滤、原生数组实际周期校验、错误和重定向不泄露密钥、取消、加密持久化/重载、目标变更、验证竞态、新资产动态目录与实际 gateway 路径。

需要额外配置的供应商、账户权限、配额和数据语义只能由实际接入后验证。接通 JSON 行情不等于获得完整逐笔/订单簿数据或交易权限。


## 远程品种搜索

0.9.0 支持 Web 与桌面端远程搜索。进入「工作台设置 → 数据源」，展开「远程品种搜索 API」。保存并真实验证会分别检查行情和搜索，显示匹配数量及前 5 个结果；搜索字段错误不会把已验证行情误标为失效，但远程搜索须验证成功才能进入搜索下拉。

- GET 搜索主机可留空继承行情主机，路径独立配置。`query` 模式发送关键词和可选数量参数，另可配置固定参数；`catalog` 模式远程获取目录，在服务端按名称、代码和近似拼写匹配。
- `resultsPath` 是结果数组的点分路径，根数组留空。`fields` 将代码、名称、交易所、类别、报价货币、基础资产映射到每项的字段，支持嵌套对象和数组索引；代码为必填，其他字段可使用默认值。
- 过滤条件格式如 `{"status":["TRADING"],"isSpotTradingAllowed":[true]}`，各字段同时满足。固定参数和过滤条件不执行脚本。
- 搜索认证默认不发送密钥；选择继承行情认证时只允许同一主机。HTTPS、私有 HTTP 明确选择和拒绝重定向规则与行情一致。
- 远程结果的代码直接传给同一来源的行情接口，不用逐一添加资产映射。至少保留一条手工映射作为行情验证样本。点击主图/叠加候选仍先验证真实 K 线。
- `csym_…` 身份包含来源 ID 和精确代码，采用小写 Base32，兼容图表引擎的代码大小写归一化；原始代码保持大小写。长度最多 65 个 UTF-8 字节；刷新/重启可以解码，删掉或停用来源后不偷偷换源。跨设备仍需该来源配置，不会同步认证密钥。
- 单个 JSON 响应最多 4 MB，目录最多 20,000 项。目录缓存 5 分钟，关键词结果 60 秒；配置修改立即失效。界面显示最多 50 项，细化关键词可缩小范围。当前不实现分页穷举或 POST/GraphQL 搜索。

公开 Binance 示例已填入完整搜索配置：

```json
{
  "enabled": true,
  "path": "/api/v3/exchangeInfo",
  "mode": "catalog",
  "auth": "none",
  "params": {"permissions":"SPOT","showPermissionSets":false,"symbolStatus":"TRADING"},
  "resultsPath": "symbols",
  "fields": {"symbol":"symbol","name":"baseAsset","exchange":"","type":"","currency":"quoteAsset","baseAsset":"baseAsset"},
  "defaults": {"exchange":"Binance","type":"crypto","currency":"","decimals":6},
  "filters": {"status":["TRADING"],"isSpotTradingAllowed":[true]},
  "testQuery": "SOL"
}
```

将此对象作为已有配置的 `search` 字段，使用相同的保存和 `/test` API。搜索请求走 `GET /api/market/search?q=SOL&source=custom_…`。接口字段依据 [Binance 官方 exchangeInfo 文档](https://developers.binance.com/en/docs/catalog/core-trading-spot-trading/api/rest-api/general)，并在本地真实验证。
