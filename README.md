# 观澜 Guanlan Research

面向个人的多市场看盘、技术分析、笔记和 AI 研究终端。支持 macOS、Windows 本地应用，以及部署到个人服务器的 Web 版。项目自身代码采用 [MIT 许可证](LICENSE)，第三方依赖保留各自许可证及署名，详见 [第三方声明](THIRD_PARTY_NOTICES.md)。

[下载桌面版](https://github.com/Felix-Theodore-Zeng/guanlan-research/releases) · [更新记录](CHANGELOG.md) · [部署 Web 版](docs/web-deployment.md) · [桌面构建](docs/desktop-build.md) · [个人同步](docs/personal-sync.md)

## 功能

- 单图、双图、四图并列看盘，独立品种和周期、十字光标同步。支持直接按名称、代码片段或近似拼写查询 TradingView、Binance、Yahoo 的真实品种，按来源及类别筛选，不限于预置列表。
- 同图叠加任意受支持标的的收盘价折线，主图保留蜡烛、指标、绘图和价格轴；叠加线按可见起点的相对涨跌缩放到主图基准。
- 110 种绘图及分析工具，含圆弧、斐波那契、ABC 等形态、测量、内容卡片、价格告警和 AI 区间分析；支持锚点编辑、样式、对象树、磁吸、Shift 对齐、锁定、隐藏、撤销与重做。
- 面板开闭、拖动调整尺寸及布局保存；亮色、暗色、跟随系统和自定义颜色。
- Binance、TradingView、Yahoo Finance、Eastmoney 真实行情；失败显示错误，不生成模拟行情。每张图标注来源、时间与源声明的延迟。
- 向左拖动接近历史边界时自动请求更早 K 线，也可手动补载；保留视野与绘图，合并去重并写入离线缓存。
- TradingView 官方账户登录及二次验证，本地加密保存会话、重启恢复并核验、退出清除。桌面版使用独立验证窗口；配置 Chromium 的个人 Web 服务器可在网页内操作二次验证页面。
- 自定义第三方 REST 数据源配置、标的映射和真实请求验证。
- AI 研究支持正式 Codex / Antigravity CLI，以及 OpenAI Responses / Chat Completions 兼容 API；结果可保存为笔记。
- 在图上点击两个时间点发起 AI 区间分析，只提交选区内已加载的真实行情、来源和统计；研究结果及选区可保存到笔记。
- 绘图、图片和笔记使用 IndexedDB 离线保存，联网补传；按对象版本处理冲突，支持另存副本。
- 个人 Web 账户登录、HttpOnly 会话、退出撤销、服务重启恢复；登录后自动连接服务器同步。

应用布局参考 EzyView，绘图工具对照 DMCharts，账户与 AI 接入参考修复版 OpenChart 后独立实现。图表引擎使用 Vela 0.11.0，并保留可见署名。没有包含这些产品的账户、安装包或未确认许可的私有应用源码。

0.8.0 新增[数据源品种搜索](docs/symbol-search.md)，主图与叠加窗口均可使用。任意标的叠加、历史补载和 AI 区间分析适用于 macOS、Windows 与 Web。操作步骤见 [看盘与区间研究](docs/web-analysis-update.md)，下载及更新方式见 [桌面版说明](docs/desktop-build.md)。

## 本地启动

桌面应用内置运行环境，无需另装 Node/npm。源码运行需要 Node.js 24 或更新版本：

```sh
npm ci
npm run build
npm start
```

打开 `http://127.0.0.1:4173/`。Mac 也可使用 `启动研究终端.command`。直接打开生成的单文件 HTML 不会启动后端，不能代替完整运行方式。

## 个人服务器

Web 版采用单个个人账户，不提供公共注册、多租户或计费功能。配置 HTTPS 反向代理后，设置账户：

```sh
# 交互输入，密码不会进入命令历史；终端须支持 read -s。
read -s -p 'Web password: ' GUANLAN_SETUP_PASSWORD
printf '%s' "$GUANLAN_SETUP_PASSWORD" | npm run web:account -- --username=owner
unset GUANLAN_SETUP_PASSWORD
GUANLAN_WEB_ORIGIN=https://research.example.com npm start
```

完整的非 root 运行、systemd、Nginx、配置路径和升级说明见 [Web 部署](docs/web-deployment.md)。未设置 `GUANLAN_WEB_ORIGIN` 时仍为仅监听本机的桌面/源码模式；公网部署必须启用 Web 认证。

服务器只保存自己的账户和资料。网页 AI CLI 运行在服务器上，不能直接控制访问者电脑里的软件；也可配置模型 API。桌面版本可以使用本机 CLI。TradingView 身份与研究终端网页登录是两个独立账户；新安装均不附带预置 TV 登录。

## 验证与边界

```sh
npm run check
npm test
npm run build
```

测试覆盖行情校验、绘图扩展、保存恢复、同步冲突、TV 登录生命周期、AI 接口、Web 登录/退出/限流和跨站拒绝。桌面版已经执行真实启动、行情与持久化检查；Intel Mac 包通过 Rosetta 验证。测试报告中的个人账户记录不随公开仓库发布。

- 当前以看盘与研究为主，尚未接入交易下单。
- 行情约 30 秒轮询，来源可能延迟或限制历史深度，不等于逐笔实时推送。历史每批请求 500 根、每图最多 50,000 根；免费源的分钟历史和账户权限限制仍然适用。
- TradingView 登录不自动增加交易所行情权限；已验证 Basic 免费账户，未验证付费交易所订阅。网页内二次验证通道已测试，完整账户验证码流程仍需使用者本人完成。
- 叠加线未做跨币种汇率换算；主图价格轴不表示叠加品种的原始价格，不同品种的交易时段和历史覆盖可能不同。
- AI 需要使用者自己的 CLI 登录或 API 配置。超过 800 根的研究选区会聚合后提交，并标明粒度；当前未实现自动新闻检索或定时 AI 研究。
- 成交量分布基于 OHLCV 估算，不能当作逐笔分价成交。细周期历史不足时 TPO 会拒绝计算。
- 内容卡片暂不进入图表引擎的 Canvas 图片导出。
- 告警依赖服务常驻；当前没有外部消息推送。
- Android APK、完整折叠屏/iPad 真机验收尚未完成。
- Mac 分发包尚未公证，Windows 尚未代码签名。

更多说明：[行情来源](docs/market-data-verification.md)、[TradingView](docs/tradingview-account.md)、[AI](docs/ai-integration.md)、[第三方数据接口](docs/custom-data-sources.md)、[技术分析工具](docs/vela-analysis-tools.md)。
