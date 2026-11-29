#!/bin/bash
set -u
cd /opt/kagae
KEY=$(/opt/kagae/venv/bin/python - <<'PY'
import sys, secrets, hashlib
sys.path.insert(0, '/opt/kagae')
from shared import db, config
conn = db.connect(config.GATEWAY_DB)
dev = conn.execute("SELECT d.id, d.account_id FROM developers d ORDER BY d.id LIMIT 1").fetchone()
raw = "kg-" + secrets.token_urlsafe(24)
conn.execute("INSERT INTO api_keys(developer_id, account_id, name, key_prefix, key_hash) VALUES (?,?,?,?,?)",
             (dev["id"], dev["account_id"], "merge-test", raw[:10], hashlib.sha256(raw.encode()).hexdigest()))
conn.commit()
conn.close()
print(raw)
PY
)
cat > /tmp/merge.json <<'JSON'
{"model":"kagae-0145","messages":[{"role":"user","content":"你好，简单介绍一下你自己"}],"max_tokens":200}
JSON
echo "=== /v1/chat/completions 真实输出 ==="
curl -s --max-time 90 -o /tmp/merge.out -w 'HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/merge.json
head -c 600 /tmp/merge.out; echo
echo "=== 流式输出 ==="
cat > /tmp/merge-stream.json <<'JSON'
{"model":"kagae-0145","stream":true,"messages":[{"role":"user","content":"你好"}],"max_tokens":120}
JSON
curl -s -N --max-time 90 -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/merge-stream.json | tail -4

/opt/kagae/venv/bin/python - "$KEY" <<'PY'
import sys, hashlib
sys.path.insert(0, '/opt/kagae')
from shared import db, config
conn = db.connect(config.GATEWAY_DB)
conn.execute("UPDATE api_keys SET status='revoked', revoked_at=datetime('now') WHERE key_hash=?",
             (hashlib.sha256(sys.argv[1].encode()).hexdigest(),))
conn.commit()
conn.close()
print("测试 key 已吊销")
PY
