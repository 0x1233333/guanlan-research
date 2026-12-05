# TradingView 账户与行情验证

核对日期：2026-12-05。实现为本机工作台独立登录，不读取或迁移 OpenChart、OpenChart-Repaired 或用户其他浏览器资料夹的凭据。

## 官方登录流程

1. 工作台调用 `POST /api/tradingview/auth/start`，得到一次性的 `attemptId`、`proof`、官方 `authUrl` 和五分钟的登录步骤期限。
2. 用户在官方网页输入密码。登录页底部的 **Copy the secret key** 用于复制 `tradingview://browser-auth/?token=…` 回调链接；链接只粘贴到本机工作台的密码型输入框，不发送到聊天或日志。
3. 工作台调用 `complete`。后端把 callback token 与该步骤的 verifier 发送给官方 `accounts/tvd/complete/`，随后以新会话核验官方主页中的完整账户信息。HTTP 200 本身不代表登录成功。
4. 需要二次验证时，以新建临时资料夹和私有调试管道启动独立 Chrome / Edge。用户只在官方验证页面输入 OTP；辅助程序观察官方验证请求完成或返回官方主页，再核验身份。成功不依赖 Cookie 变化。
5. 完成身份核验后，点击 **验证账户行情**，验证一个精确的 `交易所:标的`。账户方案和交易所实时订阅分别显示，不能将“已登录”当作所有市场权限已通过。

默认浏览器路径为 macOS Chrome / Edge；可用 `TRADINGVIEW_BROWSER_PATH` 指定本机浏览器。验证窗口使用独立临时目录，不连接已打开的用户浏览器资料夹。结束时终止辅助进程并删除临时目录；登录会话单独加密保存，服务重启后自动载入并向官方重新核验，不需要再次打开登录页面。

验证页面导航后，辅助程序依次通过 CDP 获取该目标的窗口、将窗口恢复为 `normal`、调用 `Target.activateTarget` 与 `Page.bringToFront`。这些命令仅作用于本次独立辅助浏览器的私有管道，不操作已有浏览器资料夹，也不依赖 AppleScript。依据：[Browser](https://chromedevtools.github.io/devtools-protocol/tot/Browser/)、[Target](https://chromedevtools.github.io/devtools-protocol/tot/Target/)、[Page](https://chromedevtools.github.io/devtools-protocol/tot/Page/) 协议。

二次验证期间界面提供 **重新显示验证窗口**，调用 `POST /api/tradingview/auth/focus`，请求体为 `{attemptId, proof}`。只允许仍有效且处于 `verification_required` 的原步骤；不会创建新窗口、新登录或重新提交 callback。自动前置失败仍保留验证步骤，并提示重试或手动切换独立 Chrome / Edge 窗口。取消、过期、窗口关闭或已完成登录时拒绝重显；迟到的重显响应不能重连账户或覆盖新登录界面。

2026-12-05 的独立无凭据辅助窗口检查已确认 Chrome 窗口出现、上述 CDP 命令完成且 `focusWarning` 为空；没有读取或重复当前用户的 OTP。CDP 成功表示系统已接受前置请求，不作为所有 macOS 桌面/全屏状态下窗口一定处于最前面的保证。该检查验证的是辅助窗口行为；本次持久化后的服务重启验收单独记录于下方。

辅助程序不调用 CDP 请求/响应正文读取方法，只使用 URL、状态和完成事件判断验证活动。`Network.enable` 的 `maxPostDataSize` 设置为 1：Chromium 源码中 **0 表示不限长度**，不能用 0 声称关闭 POST 正文收集。实际认证表单不会进入该通知的正文；没有读取用户输入框或验证码。依据为 [CDP Network 文档](https://chromedevtools.github.io/devtools-protocol/tot/Network/) 和 [Chromium FormDataToString 实现](https://chromium.googlesource.com/chromium/src/+/824b4e6489c9ae526b3a8c723580f5f3805148b4/third_party/blink/renderer/core/inspector/inspector_network_agent.cc)。

## 本机会话保存与恢复

- 登录会话以 AES-256-GCM 加密保存至 `~/.guanlan-research/tradingview/session.enc.json`，加密密钥单独存放在同目录的 `session.key`；目录权限为 `0700`，会话和密钥文件仅当前用户可读写（`0600`）。只保存恢复登录所需的 Cookie 和账户名；短期行情令牌在启动时重新取得。Cookie、令牌和密钥不返回前端、不写入浏览器存储或日志。
- 服务启动时自动恢复并向官方核验。`GET /api/tradingview/auth/status` 也会触发首次恢复；`POST /api/tradingview/auth/restore` 的空 JSON 请求用于重试存档读取或身份核验，不创建网页登录步骤。
- `persistence:{enabled,saved,error}` 表示实际存档状态。只有 `saved:true` 且没有错误才显示保存成功；保存失败明确显示“未保存”。`restoring` 表示恢复正在进行，`restored` 表示本次服务已从存档载入会话；载入不等同于官方身份已核验。
- 暂时离线或限流时保留存档并标为 `unverified`。界面仍提供“重试恢复与核验”和“退出账户并清除本地会话”；未通过身份核验不会冒充可用账户。
- 退出账户清除内存会话和本地存档。若文件清理失败，界面继续显示存储错误并保留退出清理按钮，不显示已经清除成功。正常关闭服务保留已保存的会话，下一次启动再次核验。
- 默认没有本机八小时硬到期限制，`expiresAt` 可为 `null`；是否仍有效由官方核验决定。已确认失效的会话要求重新登录，不把暂时网络失败等同于失效。

## 身份、方案与市场权限

- `connected`：当前身份核验通过且有可用行情令牌；`authenticated`：内存中仍有该登录会话的 Cookie 材料，包括刚从存档载入但尚未核验的情况。临时网络失败可能产生 `connected:false, authenticated:true`，界面仍允许退出或重试核验。
- `sessionState`：`authenticated`、`unverified`、`expired`、`rejected` 或 `disconnected`。
- `subscription`：官方主页返回的 `pro_plan` 原值；`plan` 是兼容显示字段。它不是交易所订阅清单。
- `profileVerifiedAt`：上次成功核验官方身份的时间；`expiresAt` 为可选的本机到期时间，默认 `null`，不代表上游令牌永久有效。
- 数据请求最多沿用五分钟内的身份核验结果；超过后必须重新核验。临时限流/网络错误标为 `unverified`，不误判成“取消订阅”。匿名响应或真正失效的身份要求重新登录。
- `POST /api/tradingview/auth/verify` 接受 `{symbol, timeframe}`，默认 `BINANCE:BTCUSDT` / `1m`，先强制核验身份，再只用该账户请求该标的的两根 K 线。未登录、失效或无法核验时拒绝，不回退匿名/其他来源。

`marketVerification` 和最多 16 条 `marketChecks` 记录 `state`（`unverified/verified/denied/error`）、精确标的、周期、主机、`access`、检查时间、源声明延迟及错误。付费方案使用 `prodata.tradingview.com`，免费账户和匿名使用 `data.tradingview.com`；免费账户仍区别标记为 `account`。

成功证据来自“经官方身份核验的账户令牌已发送，并且本次精确 series 返回有效 K 线及 `series_completed`”。协议没有提供本机可枚举的完整交易所订阅清单，单个样本成功不能推广为其他交易所、标的、周期或实时权限都可用。`streaming` / `delayed_streaming_N` 才决定展示的源声明延迟；其他值保持未知。

实际行情响应的 `metadata.accountEvidence` 保存上述请求证据；汇总行情接口保留在 `source.accountEvidence`。匿名数据明确为 `access:'public'`、`state:'anonymous'`，不能满足账户验证。

## 生命周期与宿主接口

- 取消、过期、退出、开始新登录或服务关闭会作废旧步骤；迟到的 HTTP、浏览器创建和行情响应不能重新连接账户。
- 重新登录先停止旧账户；新登录失败不会在后台继续使用旧账户。
- 行情令牌被拒时，保留已保存的登录并重新核验、取得新令牌；只有官方确认登录已失效时才清除存档并要求重新登录。某个市场的 `permission denied` 只标记该市场 `denied`，不退出整个账户。
- 失效账户不会隐式转成匿名。用户主动退出后才恢复匿名模式。通用“自动数据源”策略若改用其他公开源，必须按实际来源显示；它不属于显式 `verify` 流程。
- 退出/过期信号终止旧账户的 WebSocket；旧令牌的错误不能撤销已刷新的新令牌。
- `getTradingViewSession()` 返回 Promise，读取经过有效性检查的私密会话；不得直接序列化给浏览器。
- 服务启动时接入 `onTradingViewSessionChange(clearMarketCache)`，让自动过期、令牌拒绝和身份恢复同样使缓存失效；只在 POST 后清缓存不够。
- `status`、`complete`、`verify`、`restore` 和 `logout` 返回安全显示字段及实际持久化状态，不含 Cookie、OTP、callback token 或行情 `authToken`。

## 当前验证范围

认证、行情和界面回归分别位于 `tests/tradingview-auth.test.mjs`、`tests/tradingview-market.test.mjs` 和 `tests/tv-account-ui.test.mjs`，覆盖身份核验、同 Cookie 二次验证、私有管道/临时目录、窗口恢复与重显、取消过期、恢复、权限分类、真实 series 证据、缓存通知及前端旧响应隔离。本次持久化界面 **19 项测试通过**，覆盖保存失败、读盘失败后重试与清理、恢复状态轮询、退出后的迟到恢复响应隔离、清理失败和恢复期间离线。

真实匿名网络检查已取得 `BINANCE:BTCUSDT` 的两根 1 分钟 K 线，主机为 `data.tradingview.com`，源声明 `streaming`，并明确返回 public/anonymous。官方登录 URL 的直接 HTTP 请求跳转到 `/accounts/signin/` 后返回 HTTP 200 的 `rate_limit` JSON；这没有被当作登录成功，也未持续重试。

2026-12-05，用户亲自在独立官方页面完成二次验证，当前实现已通过真实 Basic 免费账户验收。官方身份核验成功，随后全部请求使用 `access:account`、`data.tradingview.com`，返回有效 K 线及 `series_completed`，未回退匿名或其他来源。用户明确使用 Basic 免费资源，本次不构成付费交易所订阅验证。

| 精确标的 | 周期 / 数量 | 源声明延迟 |
| --- | --- | --- |
| SP:SPX | 1m / 200 根 | 600 秒 |
| OANDA:XAUUSD | 1m / 200 根 | streaming |
| HSI:HSI | 1m / 200 根 | streaming |
| BINANCE:BTCUSDT | 1m / 200 根 | streaming |
| NASDAQ:AAPL | 1m / 2 根，独立验证接口 | streaming |
| CME_MINI:ES1! | 1m / 2 根，独立验证接口 | 600 秒 |
| COMEX:GC1! | 1m / 2 根，独立验证接口 | 600 秒 |

记录见 [真实账户核验结果](tradingview-live-verification.json)，不含账户凭据。`streaming` 仅是源声明状态，休市期间最后一根 K 线不会继续更新；当前应用按 30 秒轮询，不宣称逐笔推送。上述第一次真实账户行情验收没有退出或重启服务。

本次持久化已于 2026-12-05 完成真实服务重启验收：正常 SIGTERM 关闭原服务（退出码 0），确认加密存档仍可读取，再启动新进程。新进程返回 `restored:true`、`connected:true`、`persistence.saved:true`，身份核验时间晚于重启前，`expiresAt:null`。没有重新登录或输入 OTP；恢复后的 OANDA:XAUUSD、SP:SPX、BINANCE:BTCUSDT 各返回 200 根一分钟 K 线，全部为 `account` 且有 `series_completed`。记录见 [实际重启验收](tradingview-restart-verification.json)。此前窗口自动前置修复也已随此次服务启动加载。

构建、语法检查及全部 **290 项测试通过**。其中 `tests/tradingview-session-store.test.mjs` 检查加密、文件权限和清除；`tests/tradingview-session-lifecycle.test.mjs` 包含真实临时目录的“登录保存 → 关闭 → 新实例恢复 → 退出清除 → 再创建实例不恢复”测试，以及离线、限流、403、明确失效、Cookie 轮换和并发边界。当前用户账户保持登录，未为了测试退出而清除其实际存档。

参考源码只读位置：`TradingApps/sources/OpenChart/server/access/integration/tradingview.ts`、`server/data/providers/tradingview/`，以及 `TradingApps/repairs/openchart-tv2fa/`。没有执行旧补丁或读取其私人数据目录。

## 个人服务器网页二次验证

网页部署设置 `GUANLAN_TV_WEB_VERIFICATION=1`，并以 `TRADINGVIEW_BROWSER_PATH` 指定 Chromium。Debian 可安装 `chromium fonts-noto-cjk`。浏览器以服务账户运行，保留 Chromium 沙箱；无需图形桌面、VNC、公开调试端口或 `--no-sandbox`。桌面版未启用此变量时继续使用独立官方窗口。

流程仍为：打开官方登录页 → 将官方回调链接粘贴到工作台 → 如需二次验证，在工作台内操作官方页面 → 后端重新核验账户 → 加密保存会话。初次官方登录和回调链接步骤没有被省略。网页验证期间可点击画面、使用键盘，或在辅助输入栏发送文字，再点击“确认”。辅助栏发送后立即清空；它只是向临时浏览器当前焦点输入文字，不模拟或代替官方认证判定。手机和平板可用按钮切换输入框、退格、滚动与确认。

`POST /api/tradingview/auth/frame` 和 `input` 都要求个人网站已登录、本站 JSON 请求以及当前登录步骤的 `{attemptId,proof}`。`frame` 返回 JPEG、固定 480×640 视口和去除查询参数的官方页面地址；`input` 接受受限的 `text/key/click/wheel` 事件，不开放任意 CDP、脚本、地址导航、文件上传或剪贴板读取。截图仅在内存短暂缓存，并返回 `Cache-Control: no-store`；凭据和验证码不进入应用日志、磁盘存档或浏览器本地存储。用户输入经个人服务器转发至官方页面，HTTPS 保护传输。

浏览器通过私有调试管道控制，使用独立临时目录。仅允许 TradingView 官方域及验证所需的指定验证码资源域；禁止下载，关闭额外页面。后台状态轮询沿用官方验证响应事件和身份复核，不以“验证码已发送”、页面跳转或 Cookie 改变作为登录成功证据。成功、取消、超时、退出及服务关闭均释放浏览器；关闭设置面板也会取消当前步骤。网络暂时中断时画面自动重试，旧步骤不能覆盖后来的登录。

服务只有收到会话变更事件才清理行情缓存，画面刷新和输入请求不会使所有图表缓存失效。临时目录清理使用共享任务及重试，避免 Chrome 退出期间的并发删除和延迟写入竞态。

验证范围：服务器按生产 systemd 权限实际启动沙箱 Chromium，加载官方页面并测试截图、点击、按键、滚动和关闭清理。无账户 Cookie 的探测会被 TradingView 重定向到首页，这只证明浏览器通道可用，不代表账户二次验证成功。账户最终验收仍需用户在有效登录步骤中亲自输入验证码。自动化界面测试覆盖 1440×900、390×844、768×1024 的 Chromium 视口；不能据此宣称 iOS Safari 或 Android 真机已验收。

协议参考：[Page.captureScreenshot](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot)、[Input](https://chromedevtools.github.io/devtools-protocol/tot/Input/)。
