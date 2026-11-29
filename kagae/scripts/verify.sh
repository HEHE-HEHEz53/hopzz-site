#!/bin/bash
echo "=== 外网访问 ==="
for u in https://kagae.hopzz.top/ https://kagae.hopzz.top/health https://acct.hopzz.top/health https://acct.hopzz.top/ https://kagae.hopzz.top/v1/health; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -L --max-time 15 "$u")
  echo "  $code  $u"
done
echo
echo "=== 三库 ==="
for db in acct admin gateway; do
  f=/opt/kagae/data/$db.db
  echo "  $db.db: $(stat -c %s "$f" 2>/dev/null) bytes, tables=$(sqlite3 "$f" '.tables' 2>/dev/null | wc -w)"
done
echo
echo "=== 种子数据 ==="
sqlite3 /opt/kagae/data/admin.db "select name, display_name, status, visible_b, visible_c, length(system_prompt) from models;"
sqlite3 /opt/kagae/data/admin.db "select key, substr(value,1,40) from settings limit 4;"
sqlite3 /opt/kagae/data/acct.db "select client_id, redirect_uri from sso_clients;"
sqlite3 /opt/kagae/data/gateway.db "select name, price_cents, quota_requests_per_day from plans;"
echo
echo "=== 内存 ==="
free -m | head -2
echo "=== 服务状态 ==="
systemctl is-active kagae-acct kagae-admin kagae-gateway kagae-chat | tr '\n' ' '; echo
echo "=== 进程 RSS ==="
ps -o rss=,cmd= -C gunicorn 2>/dev/null | awk '{printf "  %.1fMB  %s\n", $1/1024, $2}' | head -8
