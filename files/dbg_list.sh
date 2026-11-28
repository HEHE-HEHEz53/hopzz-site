#!/bin/bash
set -uo pipefail
J=/tmp/nt_dbg.cookie; rm -f "$J"
echo "=== 登录 ==="
curl -s -o /tmp/l.json -w "  %{http_code}\n" -c "$J" -X POST -H 'Content-Type: application/json' -d '{"password":"7St73By3liYOJi"}' https://f.hopzz.top/api/login
head -c 120 /tmp/l.json; echo
echo "=== 列表原始返回 ==="
curl -s -b "$J" -o /tmp/list.json -w "  HTTP %{http_code}\n" 'https://f.hopzz.top/api/list?path=%2F'
head -c 400 /tmp/list.json; echo
echo
echo "=== 服务日志 ==="
journalctl -u hopzz-files -n 25 --no-pager | grep -iE "error|traceback|Exception" -A3 | tail -15
echo
echo "=== 服务状态 ==="
systemctl is-active hopzz-files
