# 行情刷新频率控制与本地数据落盘说明

本文档说明如何控制看盘终端的自动轮询间隔（默认 30 秒，支持秒级传参或暂停），以及如何直接读取终端自动保存至本机的 OHLCV K 线与实时报价记录（SQLite 与 CSV）。

## 1. 控制行情自动刷新频率

系统默认自动轮询间隔保持 `30` 秒（同时保留 Binance 与 TradingView 的 SSE 实时报价推送）。可通过以下四种方式调整刷新速率，取值范围为 `0`（暂停自动轮询与实时推送，仅响应手动点击「刷新行情」）或 `1`～`3600` 秒：

### 1.1 命令行启动传参（最高优先级）

```sh
# 默认 30 秒刷新启动（默认监听 4173 端口）
node server.mjs

# 指定 3 秒快速刷新并监听指定端口
node server.mjs --refresh-seconds 3 --port 4180

# 指定 0 秒暂停后台轮询（仅手动刷新）
node server.mjs --refresh-seconds 0
```

### 1.2 环境变量控制

```sh
# macOS / Linux
GUANLAN_REFRESH_SECONDS=5 PORT=4173 node server.mjs
```

```powershell
# Windows PowerShell
$env:GUANLAN_REFRESH_SECONDS = "5"
$env:PORT = "4173"
node server.mjs
```

### 1.3 浏览器 URL 参数或顶栏下拉框动态切换

- 打开页面时附加 `?refresh=3`（如 `http://127.0.0.1:4173/?refresh=3`），前端会在初始化时同步更新服务端刷新配置。
- 在页面右上角「刷新行情」按钮左侧的下拉框中，可随时在 `刷新 30s`、`刷新 1s`、`刷新 3s`、`刷新 5s`、`刷新 10s`、`刷新 60s` 与 `暂停 0s` 之间实时切换，无需重启服务。
- 全局间隔不会突破来源下限：东方财富至少 30 秒、Yahoo 至少 60 秒，其余内置源至少 5 秒，第三方源至少为其声明间隔与 5 秒中的较大值。点击「刷新行情」手动刷新（`force=1`）则会立即穿透服务端缓存拉取最新数据。

### 1.4 运行时 HTTP 接口

```sh
# 查询当前刷新间隔
curl http://127.0.0.1:4173/api/settings/refresh

# 动态修改为 5 秒
curl -X POST http://127.0.0.1:4173/api/settings/refresh \
  -H "Content-Type: application/json" \
  -d '{"refreshSeconds": 5}'
```

## 2. 本地行情自动落盘与外部读取方式

看盘过程中经由后端拉取并校验通过的真实 OHLCV K 线，以及 SSE 流或轮询收到的最新报价变动，都会自动落盘至 `data/captured/` 目录（由 `GUANLAN_DATA_DIR` 控制根目录，已被 `.gitignore` 排除，不会混入 Git 提交）：

- **SQLite 数据库（WAL 并发读写模式）**：`data/captured/captured_market.sqlite`
  - `captured_bars` 表：按 `(provider, symbol, timeframe, bar_time)` 主键幂等去重更新，保留完整历史与最新一根柱。
  - `captured_ticks` 表：按自增序号追加每次收到的报价变动记录。
- **原子导出的标准 CSV 文件**：`data/captured/exports/bars/<PROVIDER>__<SYMBOL>__<TIMEFRAME>__<HASH>.csv`（每次 K 线更新自动原子刷新，含 Unix 秒与 ISO-8601 UTC 时间列）。哈希用于区分包含特殊字符的品种。

### 2.1 在 Python / DuckDB / Pandas 中直接读取

```python
import duckdb
import pandas as pd
import sqlite3

# 方式 A：使用 DuckDB 直接查询导出的 CSV（零锁竞争，看盘服务运行中可随时并发读）
con = duckdb.connect()
df_btc = con.execute("""
    SELECT iso_utc, open, high, low, close, volume
    FROM read_csv_auto('data/captured/exports/bars/BINANCE__BTCUSDT__1H__*.csv')
    ORDER BY time ASC
""").df()

# 方式 B：使用 sqlite3 只读连接读取 WAL 模式下的 SQLite 库（含实时报价表）
with sqlite3.connect("file:data/captured/captured_market.sqlite?mode=ro", uri=True) as db:
    df_ticks = pd.read_sql_query(
        "SELECT provider, symbol, price, quote_time, received_at FROM captured_ticks ORDER BY id DESC LIMIT 500",
        db,
    )
```

### 2.2 通过本机 HTTP 接口查询与导出报价

- 查看落盘汇总统计：`GET http://127.0.0.1:4173/api/market/captured/summary`
- 查询已落盘 K 线：`GET http://127.0.0.1:4173/api/market/captured/bars?symbol=BTCUSDT&timeframe=1h&limit=500`
- 查询最近报价记录：`GET http://127.0.0.1:4173/api/market/captured/ticks?symbol=BTCUSDT&limit=200`
- 将报价记录导出为 CSV：`POST http://127.0.0.1:4173/api/market/captured/export-ticks?symbol=BTCUSDT`（请求头带 `Content-Type: application/json`，请求体 `{}`）

## 3. 显示与覆盖范围

报价仅更新同来源、同周期内最后一根蜡烛的显示值，不修改原始历史快照。跨入新周期时请求来源的真实 K 线，不用单条报价补造 OHLCV。Alpaca 与 Finnhub 的报价来源分别标注，不互相写入蜡烛。回放期间暂停当前图的实时更新和历史补载。

SQLite 与导出文件保存在运行后端的电脑／服务器上，当前没有自动清理策略，长期运行需自行管理占用。仅保存实际获取的数据，并非交易所全量历史或逐笔成交库。Alpaca/Finnhub 需自己的凭据，本次未进行带密钥实测。
