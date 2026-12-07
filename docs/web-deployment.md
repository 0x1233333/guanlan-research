# 个人 Web 部署

需要 Node.js 24+、HTTPS 反向代理及持久资料目录。应用监听 `127.0.0.1`；由 Nginx 提供公网入口。示例配置位于 `deploy/`，域名、证书和运行路径需按实际服务器修改。

## 安装

```sh
npm ci --omit=dev --ignore-scripts
```

公开仓库包含已构建的前端。修改前端时，在构建机安装完整依赖并执行 `npm run build`，将构建结果一起部署。服务依赖 `node:sqlite`，旧版 Node 不适用。

创建独立系统用户 `guanlan`，将代码部署到 `/opt/guanlan/current`，资料保存于 `/var/lib/guanlan`，由该用户读写。不要将资料目录作为静态网站发布。`deploy/guanlan.service` 假定 Node 位于 `/opt/guanlan/node/bin/node`，可按安装方式修改。

将 `deploy/guanlan.env.example` 复制到 `/etc/guanlan/guanlan.env`，设置 `GUANLAN_WEB_ORIGIN` 为实际 HTTPS 来源，例如 `https://research.example.com` 或 `https://research.example.com:8443`。只能填写来源，不附加路径或斜杠。应用会精确校验 Host 和写入请求的 Origin。

## 设置个人账户

在服务数据目录环境下运行：

```sh
export GUANLAN_DATA_DIR=/var/lib/guanlan
read -s -p 'Web password: ' GUANLAN_SETUP_PASSWORD
printf '%s' "$GUANLAN_SETUP_PASSWORD" | node scripts/configure-web-account.mjs --username=owner
unset GUANLAN_SETUP_PASSWORD
chown -R guanlan:guanlan /var/lib/guanlan
```

密码至少 14 个字符，经独立随机盐和 scrypt 派生后保存。没有默认密码和公开注册入口。修改密码后重启服务，已有会话将失效。

安装 systemd 单元和 Nginx 配置，先执行 `nginx -t`，通过后重载 Nginx，并执行 `systemctl enable --now guanlan`。已有网站或代理占用 443 时，可新增独立 HTTPS 端口，避免替换原有服务；来源地址必须包含该端口。证书续期后需要重载 Nginx。

反向代理必须保留 Host，并用实际客户端地址**覆盖** `X-Forwarded-For`（见示例），不能信任外部任意传入的地址。不要把服务改成公网裸端口并跳过 HTTPS。

## 登录、同步与退出

访问站点会先进入 `/login`。登录成功后创建 14 天的 HttpOnly、Secure、SameSite=Strict Cookie，服务端只持有随机会话令牌的哈希。会话保存在 SQLite，正常重启不会要求重新登录；退出会删除对应会话，旧 Cookie 不能重放。

网页自动使用登录会话同步当前站点的绘图和笔记，不在 IndexedDB 中保存个人同步密钥。离线时保留本地资料，联网后继续补传和冲突处理。退出不会删除本机笔记，但将阻止在线访问服务器；使用共享电脑时应另行清理浏览器的站点资料。

桌面应用接入此服务器时仍使用独立的同步令牌，取自服务器资料目录中的 `personal-sync/access.json`。0.9.0令牌授权 `/api/sync/status`、`exchange`、`resolve` 以及价格告警 CRUD；不能调用行情、AI 或账户设置。请私下配置，不要提交到 Git 或公开消息。

TradingView 账户不会从开发电脑自动迁移。无账户也可以使用已有公开行情通道。Web 服务器可安装 Chromium 并设置 `TRADINGVIEW_BROWSER_PATH` 和 `GUANLAN_TV_WEB_VERIFICATION=1`，通过网页内官方验证页面完成二次验证，不要求服务器显示物理桌面。浏览器依赖和启动权限仍须满足；研究终端登录与 TV 登录相互独立。详见 [TradingView 账户](tradingview-account.md)。

服务器上的 AI 可以使用用户配置的模型 API；若要使用 CLI，须在服务用户环境中独立安装和授权。网页不能自动借用访问者电脑上的 Codex 或 Antigravity。

## 使用 S3 工作区

在 VPS 的 `/etc/guanlan/guanlan.env` 中设置 `GUANLAN_SYNC_S3_BUCKET`、`GUANLAN_SYNC_S3_REGION` 和 `GUANLAN_SYNC_S3_KEY`。使用 Cloudflare R2 时同时设置 `GUANLAN_SYNC_S3_ENDPOINT`。由服务进程的 AWS SDK 凭据链提供凭据，重启服务以启用。完整 Web 服务、独立同步服务和桌面本机后端读取同一组配置。指向同一个桶和对象键的后端使用同一个云端工作区及其记录版本。

浏览器仍登录 VPS 上的站点。桌面客户端可连接该站点，也可让本机后端访问同一个工作区。两种连接方式可共用云端的绘图、笔记和自选。VPS 上的 Web 账户、会话和服务配置仍保存在 VPS。切换现有工作区前，先按[个人同步迁移说明](personal-sync.md#可选的-s3-工作区)同步完并处理冲突。

在 VPS 上也可以设置 WebDAV 文件地址和 WebDAV 凭据，详情见 [WebDAV 工作区](personal-sync.md#可选的-webdav-工作区)。

## 运行与更新

```sh
systemctl status guanlan
journalctl -u guanlan --since '10 minutes ago'
systemctl restart guanlan
```

代码与资料目录分离。升级时保留 `/var/lib/guanlan` 和 `/etc/guanlan/guanlan.env`，部署新代码后重启。备份资料时停止服务或使用 SQLite 在线备份，避免只复制主文件而遗漏 WAL。备份包含自己的账户配置与会话，应作为私密资料处理。

验收应覆盖：未登录 API 返回 401、错误密码拒绝、正常网页登录、真实行情、两个浏览器的笔记与绘图同步、服务重启后会话保留、退出后旧会话失效。不能只检查 `/login` 页面能打开。

## 代理、推送和离线缓存（0.9.0）

TradingView 行情及报价 WebSocket 支持 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` 和对应小写变量，遵循 `NO_PROXY`，支持需要认证的 HTTP(S) CONNECT 代理。普通 `fetch` 需 Node 的环境代理支持；建议使用已验证的 Node 26.9，或确认所用 Node 24 小版本支持 `NODE_USE_ENV_PROXY=1`。

```sh
export HTTPS_PROXY=http://127.0.0.1:你的代理端口
export HTTP_PROXY="$HTTPS_PROXY"
export NO_PROXY=localhost,127.0.0.1,::1,.eastmoney.com
export NODE_USE_ENV_PROXY=1
npm start
```

仅填写实际可达的代理，不在代码里固定端口。网络失败在搜索来源状态和行情错误中显示；不能因此把其他交易所或期货当成原品种。现货的期货代理映射需在界面确认一次。

`/api/market/stream` 是 SSE：反向代理应关闭响应缓冲并保留长连接（例如 `proxy_buffering off`、`proxy_read_timeout 75s`）。上游 WebSocket 在无订阅 15 秒后回收；连接中断时前端继续轮询。推送只更新来源匹配的报价，蜡烛 OHLCV 使用真实 K 线响应增量更新。

PWA 需要受信任 HTTPS 或 localhost。仅绕过自签证书警告不保证浏览器允许 Service Worker；应使设备信任证书。应用逐个缓存文件，非核心图标失败不阻断安装；核心代码不完整时保留旧版本。新版本在界面提示，保存后更新，避免编辑过程中替换一半代码。缓存不包含 API、登录页面或账户令牌。离线绘图和笔记仍写入 IndexedDB。
