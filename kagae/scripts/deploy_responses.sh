#!/bin/bash
set -u
KEY="kg-EFvV_IsXLSJrCkZSBKnXSSCWx6jFHaci"
chown www-data:www-data /opt/kagae/gateway/routes_v1.py
/opt/kagae/venv/bin/python -m py_compile /opt/kagae/gateway/routes_v1.py || exit 1
systemctl restart kagae-gateway
sleep 2
systemctl is-active kagae-gateway
printf '{"model":"kagae-0145","input":"你好"}' > /tmp/resp.json
curl -s --max-time 60 -o /tmp/resp.out -w 'responses HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/responses \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/resp.json
head -c 500 /tmp/resp.out; echo
printf '{"model":"kagae-0145","messages":[{"role":"user","content":"你好"}]}' > /tmp/chat.json
curl -s --max-time 60 -o /dev/null -w 'chat HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/chat.json
# 吊销诊断 key
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db, config
import hashlib
conn = db.connect(config.GATEWAY_DB)
key_hash = hashlib.sha256(b"kg-EFvV_IsXLSJrCkZSBKnXSSCWx6jFHaci").hexdigest()
conn.execute("UPDATE api_keys SET status='revoked', revoked_at=datetime('now') WHERE key_hash=?", (key_hash,))
conn.commit()
print("diag key revoked")
conn.close()
PY
