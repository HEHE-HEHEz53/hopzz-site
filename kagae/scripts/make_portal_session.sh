#!/bin/bash
set -u
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import sys, secrets, hashlib
sys.path.insert(0, '/opt/kagae')
from shared import db, config
conn = db.connect(config.ACCT_DB)
row = conn.execute("SELECT id, username FROM accounts WHERE email_normalized='hehez53@foxmail.com' LIMIT 1").fetchone()
if not row:
    row = conn.execute("SELECT id, username FROM accounts ORDER BY id LIMIT 1").fetchone()
token = secrets.token_urlsafe(32)
conn.execute("INSERT INTO sessions(account_id, token_hash, ip, user_agent, expires_at) VALUES (?,?,?,?,datetime('now','+2 hours'))",
             (row["id"], hashlib.sha256(token.encode()).hexdigest(), "127.0.0.1", "diag"))
conn.commit()
print("ACCOUNT=" + row["username"])
print("SESSION=" + token)
conn.close()
PY
