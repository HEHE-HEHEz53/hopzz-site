#!/bin/bash
set -uo pipefail
echo "=== 服务单元 ==="
systemctl cat hopzz-files 2>/dev/null | grep -E 'ExecStart|WorkingDirectory|EnvironmentFile' || true
echo
echo "=== .env 变量名（不显示值）==="
sed -n 's/^\([A-Za-z_]*\)=.*/  \1/p' /opt/hopzz-files/.env 2>/dev/null
echo
echo "=== 登录接口自测（用 .env 里的密码）==="
PW=$(sed -n 's/^FILE_PASSWORD=//p' /opt/hopzz-files/.env | tr -d '"' )
if [ -z "$PW" ]; then echo "  未读到 FILE_PASSWORD"; exit 0; fi
J=/tmp/nt.cookie; rm -f "$J"
code=$(curl -s -o /tmp/nt.json -w '%{http_code}' -c "$J" -X POST -H 'Content-Type: application/json' \
  -d "{\"password\":\"$PW\"}" https://f.hopzz.top/api/login)
echo "  POST /api/login -> $code  $(head -c 80 /tmp/nt.json)"
echo "  cookie: $(grep -o 'hopzz_files.*' "$J" 2>/dev/null | head -1 | cut -c1-40)..."
echo
echo "=== 登录后访问列表 ==="
curl -s -b "$J" -o /tmp/nt_list.json -w '  /api/list -> %{http_code}\n' 'https://f.hopzz.top/api/list?path=/'
head -c 400 /tmp/nt_list.json; echo
echo
echo "=== /api/me ==="
curl -s -b "$J" -o /tmp/nt_me.json -w '  /api/me -> %{http_code}\n' 'https://f.hopzz.top/api/me'
head -c 200 /tmp/nt_me.json; echo
echo
echo "=== /api/enter-netdisk ==="
curl -s -b "$J" -c "$J" -o /dev/null -w '  -> %{http_code}\n' -X POST 'https://f.hopzz.top/api/enter-netdisk'
