#!/bin/bash
set -uo pipefail
C=$(bash /root/debug_cookie.sh)
H="Cookie: hopzz_studio=$C"
B=https://studio.hopzz.top
P=p-20261115-6f4b3a

echo "=== 用合法 JSON 测 PATCH 项目 ==="
curl -s -o /tmp/a.json -w "  PATCH project: %{http_code}\n" -X PATCH -H "$H" -H "Content-Type: application/json" \
  -d '{"summary":"测试补丁"}' "$B/api/projects/$P"
head -c 120 /tmp/a.json; echo

echo
echo "=== 用合法 JSON 测 POST modules ==="
curl -s -o /tmp/b.json -w "  POST modules: %{http_code}\n" -X POST -H "$H" -H "Content-Type: application/json" \
  -d '{"module":"piano-roll"}' "$B/api/projects/$P/modules"
head -c 160 /tmp/b.json; echo

echo
echo "=== 完整 traceback（最近一次）==="
journalctl -u hopzz-studio --since "-30 min" --no-pager | grep -B2 -A25 "JSONDecodeError" | head -40
