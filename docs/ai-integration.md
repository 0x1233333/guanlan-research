# 真实 AI 接入与验证记录

验证日期：2026-12-05，Asia/Taipei。本模块提供正式 Codex CLI、正式 Antigravity CLI、OpenAI Responses / 兼容 Chat Completions 三条调用路径。研究输出来自实际模型响应；行情统计模块独立保留，不作为 AI 回答的替代品。

## 已完成与验证范围

| 路径 | 连接与模型 | 真实推理 | 新账户登录 |
| --- | --- | --- | --- |
| Codex CLI | `login status` 验证当前 ChatGPT 登录；通过 `app-server` 的 `model/list` 得到 8 个模型 | `gpt-6.2-sol` 实际返回 `GUANLAN_AI_OK`，服务记录时间 2026-12-04T17:19:10.857Z | macOS 按钮启动 Terminal 中的正式 `login --device-auth`；需要用户完成授权。未重新登录现有账号 |
| Antigravity CLI | 正式 `models` 命令验证可用性；按推理强度合并后 5 个模型 | `gemini-4-carbon` 实际返回 `GUANLAN_AI_OK`，服务记录时间 2026-12-04T17:19:23.114Z | macOS 按钮启动 Terminal 中的正式 CLI `/usage` 登录入口；需要用户完成 Google 授权。未重新登录现有账号 |
| API / 本机 API 桥接 | 支持标准 `/models`；保存配置本身不标记认证成功 | 请求、解析、密钥隔离与错误路径已用受控 HTTP 响应测试；未使用用户 API 密钥执行外部付费调用 | 接受用户明确填写的 API 密钥，不读取其他应用凭据 |

主集成代理另已在实际浏览器完成两种 CLI 的四品种行情问答，并分别保存到笔记，刷新后两条笔记仍存在。此处不把协议测试或模拟 HTTP 响应称为真实模型验证。

登录按钮已实现启动官方流程，但新账户端到端交互、macOS Terminal 自动化权限弹窗、Windows / Linux 自动打开终端尚未实测。非 macOS 返回手动终端步骤，不声称已自动登录；Windows 需要使用适合其 shell 的环境变量语法。已有账户的正式 CLI 发现和真实调用均已验证。没有替换或修改原 OpenChart / Antigravity 应用。

## 宿主接口

后端 `ai-service.mjs` 无新增依赖：

```js
const ai = createAIService();
if (await ai.handle(req, res, url)) return;
// 退出时：
await ai.close();
```

| 请求 | 用途 |
| --- | --- |
| `GET /api/ai/settings` | 返回去除密钥的配置，只有 `api.hasKey` |
| `PATCH /api/ai/settings` | 原子保存配置；空密钥保留，`clearKey: true` 删除 |
| `GET /api/ai/providers/{codex,antigravity,api}/status` | 读取真实 CLI 状态及模型；API 配置不冒充登录 |
| `GET /api/ai/models/api` | 调用配置 API 的模型接口 |
| `POST /api/ai/login` | `{provider}`，启动正式本机 CLI 登录流程 |
| `POST /api/ai/jobs` | `{provider,model,prompt,context}`；连接测试使用 `test:true` |
| `GET /api/ai/jobs/:id` | 读取运行状态及实际最终响应 |
| `DELETE /api/ai/jobs/:id` | 取消请求和本次 CLI 子进程 |

前端接口：

```js
mountAISettings(container, { onSaved, onClose });
mountAIResearch(container, { getContext, onSettings, onSave, onResult, onEvent });
```

两者返回 `refresh()` / `destroy()`；研究组件还支持 `runSelection(context)` 与只读 `showResult(result)`。`getContext({signal})` 提供真实行情、来源和本地统计；即使宿主忽略该 signal，取消后也不会继续提交晚到的上下文。`onSave` / `onResult` 收到 `{body,question,provider,model,sources,generatedAt,kind:'ai-generated'}`。保存按钮在写入期间锁定，成功后禁止重复保存同一结果；失败可重试。

提供方切换立即清空上一提供方的模型列表并禁用运行，旧请求结果不能覆盖新选择。研究开始前固定提供方、模型与问题；准备上下文时已可取消；研究中禁用配置切换。关闭组件后到达的创建响应会取消对应后台任务。设置页在请求中锁定输入，连接响应还有独立的版本校验。窄面板内整块研究内容可以滚动。

## 账户、配置和执行边界

默认配置文件为 `~/.guanlan-research/ai.json`；可用 `GUANLAN_AI_CONFIG` 覆盖。文件权限为 `0600`，新建目录为 `0700`，并以临时文件重命名发布。API 密钥仍是本机文件中的明文，不是系统钥匙串加密存储；不会返回浏览器、写入浏览器存储、拼接到命令行或附入上游错误信息。

CLI 路径可由设置、`GUANLAN_CODEX_PATH` / `GUANLAN_ANTIGRAVITY_PATH`、PATH 或已存在的应用可执行文件发现。OpenChart 管理目录仅枚举可执行文件位置；应用设置、token 文件和钥匙串不被本模块读取。身份验证由正式 CLI 自己处理。Antigravity 路径是正式 CLI 联动，不声称操控其 GUI 会话，也不依赖私有 GUI API。

研究使用独立临时目录，问题通过 stdin 传入，`spawn` 不启用 shell。Codex 在普通及区间研究均开启 `--search`。Antigravity 允许正式 `search_web`、`read_url_content`、`finish`，以及本次网页读取步骤产生的缓存文件 `view_file`；不再因为正常网页工具调用而中止。依据用户启用网页研究的要求，为正式 CLI 添加 `read_url(*)` 权限，保留已有设置及 deny/ask 规则；没有开启全部工具权限绕过。两者仍使用各自 sandbox，与投研无关的命令、MCP 和文件操作不自动开放。Antigravity 的 `--mode plan` 在禁用斜杠命令时不生效，不把它当强制只读策略。兼容 API 模型通过公共新闻检索与服务器原文读取获得相同证据，避免依赖某一家专用网页工具。

普通研究默认 120 秒，可配置 10–600 秒；区间新闻研究独立默认 300 秒，可配置 60–900 秒；最多 3 个并发任务。取消/超时会停止子进程，macOS/Linux 使用进程组终止；Windows 子进程树完整终止尚未实测。后端只接受 loopback Host，拒绝跨站请求，写入操作要求 JSON。API 只允许 HTTPS 或 loopback HTTP，不跟随重定向携带凭据。

研究输入是当前附带的数据快照；0.7.0 支持图上选择两个时间点，只提交选区内的真实行情、来源和统计，详见[区间分析](web-analysis-update.md#ai-区间分析)。0.9.0 的 Web 和桌面端增加区间消息检索、Codex 网页核验、Antigravity / API 原文证据校验与图上新闻标记，详见 [区间新闻研究](range-news-analysis.md)。不提供下单、常驻定时研究或对话历史续接。回答标注来源和模型，模型推断仍应与观察数据区分。CLI 默认模型未被协议明确返回时标为 `CLI default`，不猜测具体模型身份。

## 核查来源

OpenAI 行为先核查本机正式 CLI：版本 `0.173.0-alpha.4.1` 的 `exec --help`、`login status`、`features list`，以及实际 `app-server --stdio` JSON-RPC `initialize` / `model/list`。模型列表来自当前账号而非硬编码目录。

Antigravity 的 headless 协议及登录边界参考 [正式 CLI 仓库](https://github.com/google-antigravity/antigravity-cli)、[官方 headless 文档](https://antigravity.google/docs/cli/headless)、[CLI 参数说明](https://antigravity.google/docs/cli/reference/)；并以本机 CLI `--help`、`models` 和真实 stdin / stdout 请求核验。

OpenChart 可读源码作为架构参考：`common/models/src/providers/antigravity/adapter/language-model.ts` 的流式输入协议、`adapter/events.ts` 的最终结果、`binding.ts` 的模型强度归并和登录入口、`server/models/onboarding/manifest.ts` 的正式发行来源。源码根目录为 `<OpenChart source>`。没有把该源码无条件视作 Repaired 安装包的逐字对应版本；Repaired 的已知补丁主要针对 TradingView 登录。

## 自动验证

```sh
node --test tests/ai-service.test.mjs tests/ai-ui.test.mjs
```

最终 26 项通过：18 项后端 / 协议 / 配置 / 权限边界测试，8 项前端异步状态 / 取消 / 保存测试。真实网络验证记录另见 `docs/ai-live-verification.json`；该文件不包含凭据或用户行情正文。
