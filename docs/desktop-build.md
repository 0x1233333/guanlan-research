# 桌面版 0.6.0

## 安装与直接运行

构建文件位于项目的 `dist/` 目录：

| 系统 | 安装版 | 直接运行版 |
| --- | --- | --- |
| macOS Apple Silicon（M 系列） | `Guanlan-0.6.0-mac-arm64.dmg` | `Guanlan-0.6.0-mac-arm64.zip` |
| macOS Intel | `Guanlan-0.6.0-mac-x64.dmg` | `Guanlan-0.6.0-mac-x64.zip` |
| Windows x64 | `Guanlan-0.6.0-windows-x64-Setup.exe` | `Guanlan-0.6.0-windows-x64-Portable.exe` 或 `Guanlan-0.6.0-win-x64.zip` |

Mac 打开 DMG 后拖入 Applications；ZIP 解压后启动应用。Windows 安装版可以选择安装目录；免安装 EXE 双击启动，ZIP 须完整解压后启动 `Guanlan Research.exe`。程序已带 Chromium、Node 24.23.0 和 SQLite；使用者不需要安装 Node、npm 或 Python。联网获取行情不等于依赖用户的开发环境。

Mac 应用仅使用本地 ad-hoc 签名，已通过签名完整性检查，但未使用 Apple Developer 证书签名或公证。Windows 尚未代码签名。因此从网络下载后可能出现系统来源提示；本轮产物是可测试的个人分发版，不能宣称已完成商店发行或系统信誉认证。

## 本地资料与同步

| 系统 | 默认资料目录 |
| --- | --- |
| macOS | `~/Library/Application Support/Guanlan Research/` |
| Windows | `%APPDATA%\Guanlan Research\` |

“文件 → 打开资料目录”可定位。安装版、免安装版和 ZIP 版均将资料写入当前系统用户目录，不写入安装包；免安装版不会把账户信息随 EXE 一起带走。升级程序文件不清空资料，Windows 卸载也保留资料。

绘图、笔记、布局和行情缓存使用固定的 `guanlan://app/` 存储地址；内置服务采用动态空闲端口，端口改变不会新建另一份工作区。后端的 TV 会话、AI 配置、第三方数据源配置、告警和同步 SQLite 存放在上述目录的 `data/` 子目录。菜单提供本地服务重启。

在“工作台设置 → 个人同步”中连接个人服务器，填入服务地址和个人令牌，即可使用现有离线保存、联网补传及冲突处理。桌面版也可以选择“使用本机同步服务”。目前应用服务和行情采集仍在本机运行；远程同步不等于将全部计算切换到服务器。

现有网页版及原 OpenChart 的登录不会自动导入。桌面端首次启动没有 TV 账户，需要使用者自行登录；登录后会话保存在其本地资料目录，退出 TV 账户会删除保存的会话。原开发电脑上既有网页版的会话没有因打包而清除。

TV 二次验证使用应用内独立临时窗口，启动时自动显示并请求前置，不依赖系统 Chrome 路径。Codex / Antigravity 仍通过使用者自己安装和登录的正式 CLI 连接；也可在应用中填写兼容模型 API。分发包不附带任何人的 AI 或行情账户。

## 本轮验证

验证时间：2026-12-05（台北时间）。

- macOS arm64：0.6.0 最终应用自检验证四图初始化、真实 Binance K 线、SQLite 写入和重启恢复。前一版本另已手动绘制三点圆弧、保存笔记、启用本机同步，并确认退出重开后圆弧与笔记仍在。
- macOS x64：在 Apple Silicon 上通过 Rosetta 实际启动最终 Intel 应用，完成四图初始化、真实行情及 SQLite 写入；尚未在物理 Intel Mac 上测试。
- Windows 11 x64：在独立 Windows 机器构建并运行最终应用，两次启动确认 SQLite 恢复；实际运行免安装 EXE，以及静默安装、启动和卸载安装版。二者均初始化四图、取得真实 Binance K 线并写入 SQLite。
- Windows 图表显示补测：实际截取启动后与 30 秒后的应用画面，四图均能显示，界面计时持续更新；未捕获 JavaScript 异常或渲染器崩溃。画面和日志摘要见 `windows-desktop-render.png`、`windows-desktop-render.json`。
- 各平台干净资料目录的 TV 状态均为未登录。内置 HTTP 服务拒绝无桌面私有令牌的请求。
- 317 项自动测试通过，JavaScript 语法检查通过。
- Mac DMG、Mac/Windows ZIP 和 Windows 安装/免安装包解包核对；应用核心文件一致，分发目录和包内不含当前 TV 身份、会话 Cookie、加密密钥或个人同步令牌。对照本机已知值时仅在内存读取，不将值写入报告。

本地验收记录（含设备环境，不随公开仓库分发）：`macos-desktop-smoke.json`、`macos-intel-rosetta-smoke.json`、`windows-desktop-smoke-1.json`、`windows-desktop-smoke-2.json`、`windows-portable.json`、`windows-installer.json`、`distribution-privacy-audit.json` 和 `desktop-archive-verification.json`。最终文件校验和位于 `dist/SHA256SUMS.txt`。

测试边界：本轮未重新执行真人 TV 二次验证或 Windows 上的 AI 账户授权；旧服务的真实登录验收不能代替新桌面窗口的账户验收。Windows 验证为实际 Electron 画面、初始化和 API/持久化自检，未逐项手动操作全部绘图工具。Windows SSH 测试会话启动时出现 GPU 进程退出及 WebGL 上下文丢失日志，随后取得的四图画面正常；仍需交互会话下长期图表测试，不能据此承诺不存在显卡兼容问题。手机、平板及 Android 不在本轮桌面交付范围内。

## 从源码构建

开发机安装 Node 和依赖后运行：

```sh
npm ci
npm run check
npm test
npm run desktop:mac
# 在 Windows 构建机运行：
npm run desktop:win
```

构建先生成界面并将白名单程序文件放入 `release/app`，随后执行隐私审查；不把整个工作目录、`data/`、开发者 HOME、测试资料或浏览器用户目录交给打包工具。审查失败会终止构建。Electron 运行依赖随产物提供，构建机的 Node/npm 不属于使用者必装项。

最终产物可再次检查：

```sh
node scripts/audit-distribution.mjs 'dist/mac-arm64/Guanlan Research.app/Contents/Resources/app.asar'
```

该命令会检查包内目录及本机已知私密值，仅报告匹配类别，不输出秘密。新增打包文件时需要维护白名单，不能改为复制整个源码目录。
