#!/bin/bash
set -u
echo "=== gateway 状态与重启次数 ==="
systemctl show kagae-gateway -p ActiveState -p SubState -p NRestarts -p ExecMainStartTimestamp | sed 's/^/  /'
echo
echo "=== nginx 最近 502/504 ==="
grep -E ' (502|504) ' /var/log/nginx/access.log 2>/dev/null | tail -5
grep -E 'upstream|502' /var/log/nginx/error.log 2>/dev/null | tail -8
echo
echo "=== 直接测试 /v1 ==="
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db, config
conn = db.connect(config.GATEWAY_DB)
row = conn.execute("SELECT * FROM developers ORDER BY id LIMIT 1").fetchone()
if not row:
    print("没有开发者记录")
    raise SystemExit
dev_id = row["id"]
# 造一把测试 key（只用于本次诊断，随后吊销）
import secrets, hashlib
raw = "kg-" + secrets.token_urlsafe(24)
key_hash = hashlib.sha256(raw.encode()).hexdigest()
conn.execute("INSERT INTO api_keys(developer_id, account_id, name, key_prefix, key_hash) VALUES (?,?,?,?,?)",
             (dev_id, row["account_id"], "diag", raw[:10], key_hash))
conn.commit()
conn.close()
print("TEST_KEY=" + raw)
PY
