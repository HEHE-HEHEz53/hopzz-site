#!/bin/bash
set -u
chown www-data:www-data /opt/kagae/gateway/routes_v1.py
/opt/kagae/venv/bin/python -m py_compile /opt/kagae/gateway/routes_v1.py || exit 1
systemctl restart kagae-gateway
sleep 2
systemctl is-active kagae-gateway

cd /opt/kagae
KEY=$(/opt/kagae/venv/bin/python - <<'PY'
import sys, secrets, hashlib
sys.path.insert(0, '/opt/kagae')
from shared import db, config
conn = db.connect(config.GATEWAY_DB)
dev = conn.execute("SELECT id, account_id FROM developers ORDER BY id LIMIT 1").fetchone()
raw = "kg-" + secrets.token_urlsafe(24)
conn.execute("INSERT INTO api_keys(developer_id, account_id, name, key_prefix, key_hash) VALUES (?,?,?,?,?)",
             (dev["id"], dev["account_id"], "streamtest", raw[:10], hashlib.sha256(raw.encode()).hexdigest()))
conn.commit()
conn.close()
print(raw)
PY
)
echo "KEY=${KEY:0:10}..."

cat > /tmp/stream.json <<'JSON'
{"model":"kagae-0145","stream":true,"messages":[{"role":"user","content":"你好"}]}
JSON
echo "=== SSE 前 12 行 ==="
curl -s -N --max-time 30 -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data-binary @/tmp/stream.json | head -12
echo "=== 非流式仍然 200 ==="
cat > /tmp/nostream.json <<'JSON'
{"model":"kagae-0145","messages":[{"role":"user","content":"你好"}]}
JSON
curl -s --max-time 30 -o /dev/null -w 'HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/nostream.json

# 吊销测试 key
/opt/kagae/venv/bin/python - "$KEY" <<'PY'
import sys, hashlib
sys.path.insert(0, '/opt/kagae')
from shared import db, config
key = sys.argv[1]
conn = db.connect(config.GATEWAY_DB)
conn.execute("UPDATE api_keys SET status='revoked', revoked_at=datetime('now') WHERE key_hash=?",
             (hashlib.sha256(key.encode()).hexdigest(),))
conn.commit()
conn.close()
print("测试 key 已吊销")
PY
