#!/bin/zsh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  print '未找到 Node.js/npm，请先安装 Node.js 后重试。'
  read '?按回车关闭…'
  exit 1
fi
function terminal_ready() {
  curl -fsS --max-time 1 http://127.0.0.1:4173/api/health 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{try{process.exit(JSON.parse(s).app==="guanlan-research-terminal"?0:1)}catch{process.exit(1)}})' 2>/dev/null
}
if terminal_ready; then
  open http://127.0.0.1:4173/
  exit 0
fi
if [[ ! -d node_modules ]]; then
  npm ci || exit 1
fi
npm run build || exit 1
node server.mjs &
research_server_pid=$!
trap 'kill "$research_server_pid" 2>/dev/null; wait "$research_server_pid" 2>/dev/null' EXIT INT TERM
for attempt in {1..40}; do
  if terminal_ready; then
    open http://127.0.0.1:4173/
    print '研究终端已启动。保持此窗口运行；按 Ctrl+C 停止行情和告警服务。'
    wait "$research_server_pid"
    exit $?
  fi
  kill -0 "$research_server_pid" 2>/dev/null || break
  sleep 0.25
done
print '服务未启动，请查看上方错误或检查 4173 端口。'
read '?按回车关闭…'
