#!/bin/bash
set -u
chown -R www-data:www-data /opt/kagae/worker
systemctl restart kagae-worker-ops
sleep 2
echo "=== 打开 gateway.db 的进程 ==="
lsof /opt/kagae/data/gateway.db 2>/dev/null | tail -5 || echo "无"
echo "=== 写测试 ==="
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
from shared import config, db
conn = db.connect(config.GATEWAY_DB)
with db.transaction(conn):
    conn.execute("INSERT INTO request_blocks(source, reason) VALUES ('test','fix')")
print("write ok")
conn.close()
PY
echo "=== 直接内部对话 ==="
TOKEN=$(/opt/kagae/venv/bin/python -c "from shared import config;print(config.INTERNAL_TOKEN)")
curl -s -o /tmp/ic.json -w 'status=%{http_code}\n' -X POST http://127.0.0.1:8003/internal/chat \
  -H "X-Internal-Token: $TOKEN" -H 'Content-Type: application/json' \
  -d '{"account_id":1,"model":"kagae-0145","messages":[{"role":"user","content":"hi"}]}'
head -c 200 /tmp/ic.json; echo
