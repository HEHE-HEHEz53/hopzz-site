#!/bin/bash
set -u
DB=/opt/kagae/data/acct.db
echo "=== 清理 hehez53@foxmail.com 的发送限制 ==="
sqlite3 "$DB" "UPDATE email_verifications SET created_at=datetime('now','-3 hours') WHERE email_normalized='hehez53@foxmail.com';"
sqlite3 "$DB" "DELETE FROM login_attempts WHERE identifier LIKE '%hehez53%' OR ip='';"
echo "剩余验证记录: $(sqlite3 "$DB" "SELECT COUNT(*) FROM email_verifications WHERE email_normalized='hehez53@foxmail.com';")"
echo "=== 发送新验证邮件 ==="
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import requests
r = requests.post("https://acct.hopzz.top/api/email/send-code",
                  json={"email": "hehez53@foxmail.com", "purpose": "register"},
                  headers={"Origin": "https://acct.hopzz.top"}, timeout=60)
print(r.status_code, r.text[:300])
PY
