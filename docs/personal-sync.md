# 个人同步：使用与部署

0.9.0支持可编辑绘图（包括图中图片、文字与表格）、研究笔记，以及自选品种、分组、排序和移除状态。客户端使用 IndexedDB，个人服务使用 SQLite。绘图按品种和所选数据源共享到所有周期；同一品种换到另一个面板仍能看到绘图。自动来源与明确选择的来源分开保存，不把不同来源的价格坐标混在一起。

图表布局、面板尺寸、指标配置、主题、数据源密钥和 TV/AI 账户不通过这个同步通道上传。macOS / Windows 安装及直接运行包已提供，见[桌面版说明](desktop-build.md)；布局预设仍仅保存在当前设备；自选同步需服务端同样升级到支持 `watchlist` 的版本。旧服务器不支持的自选变更留在本机队列，不阻塞绘图和笔记。

## 界面使用

1. 打开底部的同步状态，或「工作台设置 → 个人同步」。
2. 本机测试可点「使用本机同步服务」。远程使用填写个人服务器地址、同步密钥和设备名称，点「连接并同步」。
3. 笔记面板提供新建、编辑和删除；绘图直接在图表上编辑。
4. 修改先进入本机 IndexedDB，联网后自动上传并拉取其他设备的修改。也可以点「立即同步」。页面可见时每 10 秒同步；联网事件触发一次同步。关闭浏览器后不承诺继续同步，下次打开后补传。
5. 冲突出现在个人同步设置中。界面展示待传版本和服务器当前版本，可保留服务器版、保留待传版或另存副本。自选是单份列表，冲突时选择本机或服务器版本；不按设备时钟静默覆盖，也不提供重复整份列表。删除冲突没有“另存删除副本”；选择确认删除或保留服务器内容。
6. 断开连接会清除本机保存的连接密钥，保留离线资料及该服务器的版本关系，重新连接同一服务器时继续补传。

没有公共账号注册、多租户或收费平台。当前使用个人共享密钥；持有密钥的设备具有相同读写权限。逐台设备撤销尚未实现；需要撤销所有旧密钥时停止服务，在自己的 `access.json` 中只替换 token、保留 serverId，再启动并重新配置各端。

## 离线与存储

- 联网首次打开后，Service Worker 缓存应用代码。已访问并缓存过的页面可离线重开；从未缓存过的设备仍需先联网打开一次。此能力需要 HTTPS 或 localhost，普通局域网 HTTP 网页不能获得完整离线能力。
- 每次成功取得的真实 K 线保存在本机，离线显示为历史缓存及原始行情时间。没有制造或补齐行情。
- 修改与待传队列在同一个 IndexedDB 事务中保存。服务端对操作编号去重；上传成功但响应丢失时，重试不会复制内容。
- 同一记录以服务端版本号检查并发修改，删除使用 tombstone。不同记录可各自同步，同一记录冲突保留双方内容。
- 同一浏览器、同一地址暂只允许一个工作区写入页面。第二个页面会提示关闭旧页后刷新，避免两个标签页竞争离线队列。
- 浏览器清除站点数据会删除本机离线副本和待传修改。已上传内容可重新连接服务器拉取。请求持久存储不等于浏览器必定批准；服务器数据目录仍应备份。
- 本地旧数据首次迁移前保存在 IndexedDB 的 `meta/legacyBackup`。迁移记录和迁移标记在同一事务中写入。设备布局单独保存为 `meta/deviceWorkspace`。
- 缓存更新采用版本化应用包。出现“更新并重新加载”时可先保存工作区，再启用新版本。

同品种的指标在本机跨周期共享类型、参数和隐藏状态；仍不跨设备同步。历史各周期绘图原地读取，保留原始实体 ID 和版本，不复制后反复迁回；相同绘图 ID 的不同周期记录分别展示，删除对应原记录，避免刷新复活。旧周期的原生状态仍留存。

## 独立部署

使用支持 `node:sqlite` 的 Node；本次实际验证环境为 Node 26.9.0。独立同步服务没有 npm 依赖，不依赖 macOS、Chrome、Codex CLI 或行情采集器。

只需复制：

```text
sync-server.mjs
sync-service.mjs
prototype/sync-protocol.js
```

在该目录运行（默认仅本机监听）：

```sh
node sync-server.mjs
```

Linux/macOS 的自定义路径与监听配置：

```sh
SYNC_DATA_DIR=/srv/guanlan-sync/data SYNC_HOST=127.0.0.1 SYNC_PORT=4174 node sync-server.mjs
```

Windows PowerShell：

```powershell
$env:SYNC_DATA_DIR = 'C:\GuanlanSync\data'
$env:SYNC_HOST = '127.0.0.1'
$env:SYNC_PORT = '4174'
node .\sync-server.mjs
```

数据目录首次启动自动生成 `access.json`（serverId 与 token）和 `workspace.sqlite`。从自己服务器的 `access.json` 读取 token，填入各设备的同步密钥字段；不要把整个数据目录作为静态网站发布。

公网使用自己的 HTTPS 反向代理，把 `/api/sync/` 转发到 `127.0.0.1:4174`，保留 Authorization 请求头，允许至少 12 MB 请求体。将 Node 进程交给现有的系统服务管理器运行即可。局域网直接测试可将 `SYNC_HOST` 改成服务器局域网地址，并在客户端勾选允许局域网 IP 使用 HTTP。HTTPS 网页不能连接普通远程 HTTP；浏览器私网访问限制仍可能要求同源 HTTPS 代理。

当前主工作台仍是本机行情/AI 服务；独立同步服务只提供资料同步 API。此改动没有把完整行情与 AI 服务部署到 内部采集服务器，也没有修改财经日报程序。

备份时停止同步服务，备份整个数据目录，随后重启；不要只复制正在写入的 SQLite 主文件而遗漏 WAL。迁移服务器时连同 access.json 一起迁移，保持 serverId；客户端发现不同 serverId 不会沿用旧游标静默覆盖。

## API

请求带 `Authorization: Bearer <token>`；POST 使用 JSON。不使用 Cookie。版本号目前为 1。`status` / `exchange` 返回 `supportedKinds`；当前支持 `drawing`、`note`、`watchlist`。跨域允许 HTTP(S) 与 `guanlan://app`，仍必须验证 Bearer。

| 方法与路径 | 用途 |
| --- | --- |
| GET `/api/sync/status` | 服务身份、协议版本、设备连接记录与冲突数量 |
| POST `/api/sync/exchange` | 以游标拉取变化并提交最多 100 项带 baseRev/opId 的记录 |
| POST `/api/sync/resolve` | 使用 expectedRev 检查当前版本后，选择 local / remote / both |
| POST `/api/sync/pairing` | 仅主工作台的本机同源页面可读取本机密钥；独立服务器不提供此功能 |

exchange 请求形状：

```json
{
  "version": 1,
  "serverId": "首次 status 得到的服务器编号",
  "deviceId": "设备 UUID",
  "deviceName": "我的电脑",
  "cursor": 0,
  "operations": [{
    "opId": "每次编辑独立的 UUID",
    "baseRev": 0,
    "id": "note:笔记UUID",
    "kind": "note",
    "scope": "notes",
    "deleted": false,
    "value": {"id": "笔记UUID", "title": "标题", "body": "内容"}
  }]
}
```

响应包含 acknowledgements、changes、cursor、hasMore、conflicts。仅在本机持久化整个返回批次后保存 cursor。单项记录最大 4 MB，批次最大 12 MB；内置客户端按 50 项或 8 MB 分批。图片沿用已有本地压缩限制，随绘图记录同步。

## 已执行验证

2026-12-05，实际主服务重启前后保留 1 个圆弧、4 条笔记，版本游标仍为 8，无未处理冲突，TV 会话同时自动恢复。两份笔记为此前已有研究，另两份是同步验收笔记及其冲突副本。

浏览器使用 `127.0.0.1` 与 `localhost` 两个不同 origin，产生独立 IndexedDB，连接同一真实 HTTP/SQLite 服务；这验证了两个独立客户端的行为，不等同于两台物理设备或安卓实测。已操作新建笔记、在真实行情上绘制圆弧、另一端接收、第二端真实浏览器断网、离线重开、修改后再次离线重开、联网冲突、另存副本。

自动测试还覆盖请求在途编辑、丢失响应重试、服务器身份改变、删除/修改冲突、冲突处理时版本再次改变、存储写入失败后重试、跨面板迁移、断开重连、图片/样式副本。证据见 `personal-sync-verification.json` 与 `tests/personal-sync.test.mjs`。

Android：移动版本由独立工作推进，本仓库当前发布 macOS、Windows 和 Web。尚未在本轮构建或运行 APK；浏览器同步测试不代表 Android 本地运行、折叠屏或真机兼容验收通过。

## 可选的本机配对目标

设置 `GUANLAN_PAIRING_FILE` 为一个私密 JSON 文件的绝对路径，可让“使用本机同步服务”读取预配置的个人服务器目标：`{"url":"https://personal.example","token":"自己的完整同步密钥"}`。地址只接受 HTTPS 或本机 HTTP，不能包含凭据、路径及查询参数。此文件仅从本机同源配对路由读取；未设置时沿用本机同步配置，不会自动扫描其他目录。前端仍请求目标的 status 核验服务器身份。
