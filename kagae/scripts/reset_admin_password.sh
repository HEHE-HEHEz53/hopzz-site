#!/bin/bash
# 重置 A 管理台（kagae.hopzz.top/admin）管理员密码
set -euo pipefail
cd /opt/kagae
NEWPW=$(/opt/kagae/venv/bin/python - <<'PY'
import secrets, string
alphabet = string.ascii_letters + string.digits
print("Ka" + "".join(secrets.choice(alphabet) for _ in range(12)))
PY
)
/opt/kagae/venv/bin/python - "$NEWPW" <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db, config, security
pw = sys.argv[1]
conn = db.connect(config.ADMIN_DB)
row = conn.execute("SELECT id, username FROM admin_users ORDER BY id LIMIT 1").fetchone()
if not row:
    conn.execute("INSERT INTO admin_users(username, password_hash, role, status) VALUES ('admin', ?, 'super', 'active')",
                 (security.hash_password(pw),))
else:
    conn.execute("UPDATE admin_users SET password_hash=?, updated_at=datetime('now') WHERE id=?",
                 (security.hash_password(pw), row["id"]))
conn.execute("DELETE FROM admin_sessions")
conn.commit()
conn.close()
print("管理员用户:", row["username"] if row else "admin")
PY
cat > /opt/kagae/INITIAL_ADMIN.txt <<EOF
A 管理台（kagae.hopzz.top/admin）
用户名：admin
密码：${NEWPW}
生成时间：$(date '+%Y-%m-%d %H:%M:%S')
EOF
chmod 600 /opt/kagae/INITIAL_ADMIN.txt
chown www-data:www-data /opt/kagae/INITIAL_ADMIN.txt

echo "新密码：${NEWPW}"
echo "已写入 /opt/kagae/INITIAL_ADMIN.txt，并清空所有管理员登录会话。"
systemctl restart kagae-admin >/dev/null 2>&1 || true