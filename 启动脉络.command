#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=4317
url=http://127.0.0.1:4317
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  echo "需要 Node.js 24 或更高版本。"
  exit 1
fi
is_running() {
  /usr/bin/curl --noproxy '*' -fsS --max-time 1 "$url/" 2>/dev/null | /usr/bin/grep -q '脉络 · 科研笔记'
}
if is_running; then
  /usr/bin/open "$url"
  exit 0
fi
(
  for attempt in {1..60}; do
    if is_running; then
      /usr/bin/open "$url"
      exit 0
    fi
    sleep 0.2
  done
) &
echo "请保留此窗口。使用结束后按 Control + C 停止服务。"
exec node server.mjs
