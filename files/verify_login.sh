#!/bin/bash
set -uo pipefail
PW='38QouA6twUdqFc'
B=https://f.hopzz.top
J=/tmp/nt2.cookie; rm -f "$J"

echo "=== 登录 ==="
code=$(curl -s -o /tmp/l.json -w '%{http_code}' -c "$J" -X POST -H 'Content-Type: application/json' \
  -d "{\"password\":\"$PW\"}" "$B/api/login")
echo "  POST /api/login -> $code $(head -c 60 /tmp/l.json)"

echo
echo "=== 会话 ==="
curl -s -b "$J" -o /tmp/me.json -w '  /api/me -> %{http_code}  ' "$B/api/me"; head -c 120 /tmp/me.json; echo

echo
echo "=== 根目录列表 ==="
curl -s -b "$J" -o /tmp/list.json -w '  /api/list -> %{http_code}  ' "$B/api/list?path=/"; head -c 500 /tmp/list.json; echo

echo
echo "=== 进入网盘模式 ==="
curl -s -b "$J" -c "$J" -o /tmp/nd.json -w '  /api/enter-netdisk -> %{http_code}  ' -X POST "$B/api/enter-netdisk"; head -c 80 /tmp/nd.json; echo

echo
echo "=== 子目录 ==="
for p in '/qbot迁移' '/工作站'; do
  enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$p")
  curl -s -b "$J" -o /tmp/sub.json -w "  $p -> %{http_code}  " "$B/api/list?path=$enc"
  head -c 160 /tmp/sub.json; echo
done

echo
echo "=== 健康检查 ==="
curl -s -o /dev/null -w '  /api/health -> %{http_code}\n' "$B/api/health"
