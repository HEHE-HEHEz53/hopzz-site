#!/bin/bash
cd /opt/kagae
echo "=== gateway.db 文件 ==="
ls -l data/gateway.db*
echo "=== 直接调用内部对话 ==="
TOKEN=$(/opt/kagae/venv/bin/python -c "from shared import config;print(config.INTERNAL_TOKEN)")
for i in 1 2 3; do
  code=$(curl -s -o /tmp/ic.json -w '%{http_code}' -X POST http://127.0.0.1:8003/internal/chat \
    -H "X-Internal-Token: $TOKEN" -H 'Content-Type: application/json' \
    -d '{"account_id":1,"model":"kagae-0145","messages":[{"role":"user","content":"hi"}]}')
  echo "  try$i: $code $(head -c 120 /tmp/ic.json)"
done
echo "=== 写测试 ==="
/opt/kagae/venv/bin/python - <<'PY'
from shared import config, db
import time
conn = db.connect(config.GATEWAY_DB)
for i in range(3):
    t0 = time.time()
    try:
        with db.transaction(conn):
            conn.execute("INSERT INTO request_blocks(source, reason) VALUES ('test','smoke')")
        print("  write ok", round((time.time()-t0)*1000), "ms")
    except Exception as e:
        print("  write fail:", e)
        time.sleep(0.3)
conn.close()
PY
echo "=== worker_ops 日志 ==="
journalctl -u kagae-worker-ops -n 10 --no-pager | tail -6
