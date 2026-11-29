#!/bin/bash
set -u
# 释放该邮箱的小时发送限额，再触发一次真实验证邮件
sqlite3 /opt/kagae/data/acct.db "UPDATE email_verifications SET created_at=datetime('now','-2 hours') WHERE email_normalized='hehez53@foxmail.com';"
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import requests
r = requests.post("https://acct.hopzz.top/api/email/send-code",
                  json={"email": "hehez53@foxmail.com", "purpose": "register"},
                  headers={"Origin": "https://acct.hopzz.top"}, timeout=60)
print(r.status_code, r.text[:300])
PY
echo "--- 最近邮件记录 ---"
tail -2 /opt/kagae/logs/mail.log
