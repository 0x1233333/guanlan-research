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

桌面应用接入此服务器时仍使用独立的同步令牌，取自服务器资料目录中的 `personal-sync/access.json`。该令牌只授权 `/api/sync/status`、`exchange` 和 `resolve`，不能调用行情、AI 或账户设置。请私下配置，不要提交到 Git 或公开消息。

TradingView 账户不会从开发电脑自动迁移。无账户也可以使用已有公开行情通道。当前二次验证窗口依赖桌面图形环境；无桌面 Linux 服务器上的真人 TV 二次验证未完成适配，不将研究终端网页登录等同于 TV 登录。

服务器上的 AI 可以使用用户配置的模型 API；若要使用 CLI，须在服务用户环境中独立安装和授权。网页不能自动借用访问者电脑上的 Codex 或 Antigravity。

## 运行与更新

```sh
systemctl status guanlan
journalctl -u guanlan --since '10 minutes ago'
systemctl restart guanlan
```

代码与资料目录分离。升级时保留 `/var/lib/guanlan` 和 `/etc/guanlan/guanlan.env`，部署新代码后重启。备份资料时停止服务或使用 SQLite 在线备份，避免只复制主文件而遗漏 WAL。备份包含自己的账户配置与会话，应作为私密资料处理。

验收应覆盖：未登录 API 返回 401、错误密码拒绝、正常网页登录、真实行情、两个浏览器的笔记与绘图同步、服务重启后会话保留、退出后旧会话失效。不能只检查 `/login` 页面能打开。
