# 观澜 Guanlan Research

面向个人的多市场看盘、技术分析、笔记和 AI 研究终端。支持 macOS、Windows 本地应用，以及部署到个人服务器的 Web 版。项目自身代码采用 [MIT 许可证](LICENSE)，第三方依赖保留各自许可证及署名，详见 [第三方声明](THIRD_PARTY_NOTICES.md)。

[下载桌面版](https://github.com/Felix-Theodore-Zeng/guanlan-research/releases) · [部署 Web 版](docs/web-deployment.md) · [桌面构建](docs/desktop-build.md) · [个人同步](docs/personal-sync.md)

## 功能

- 单图、双图、四图并列看盘，独立品种和周期，同图百分比叠加比较、十字光标同步。
- 109 种绘图类型，含圆弧、斐波那契、形态、测量、内容卡片和价格告警；支持锚点编辑、样式、对象树、磁吸、Shift 对齐、锁定、隐藏、撤销与重做。
- 面板开闭、拖动调整尺寸及布局保存；亮色、暗色、跟随系统和自定义颜色。
- Binance、TradingView、Yahoo Finance、Eastmoney 真实行情；失败显示错误，不生成模拟行情。每张图标注来源、时间与源声明的延迟。
- 自定义第三方 REST 数据源配置、标的映射和真实请求验证。
- AI 研究支持正式 Codex / Antigravity CLI，以及 OpenAI Responses / Chat Completions 兼容 API；结果可保存为笔记。
- 绘图、图片和笔记使用 IndexedDB 离线保存，联网补传；按对象版本处理冲突，支持另存副本。
- 个人 Web 账户登录、HttpOnly 会话、退出撤销、服务重启恢复；登录后自动连接服务器同步。

应用布局参考 EzyView，绘图工具对照 DMCharts，账户与 AI 接入参考修复版 OpenChart 后独立实现。图表引擎使用 Vela 0.11.0，并保留可见署名。没有包含这些产品的账户、安装包或未确认许可的私有应用源码。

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
- 行情约 30 秒轮询，来源可能延迟或限制历史深度，不等于逐笔实时推送。账户登录不自动增加交易所行情权限。
- 百分比比较未做跨币种汇率换算；不同品种的交易时段和历史覆盖可能不同。
- 成交量分布基于 OHLCV 估算，不能当作逐笔分价成交。细周期历史不足时 TPO 会拒绝计算。
- 内容卡片暂不进入图表引擎的 Canvas 图片导出。
- 告警依赖服务常驻；当前没有外部消息推送。
- Android APK、完整折叠屏/iPad 真机验收尚未完成。
- Mac 分发包尚未公证，Windows 尚未代码签名。

更多说明：[行情来源](docs/market-data-verification.md)、[TradingView](docs/tradingview-account.md)、[AI](docs/ai-integration.md)、[第三方数据接口](docs/custom-data-sources.md)、[技术分析工具](docs/vela-analysis-tools.md)。
