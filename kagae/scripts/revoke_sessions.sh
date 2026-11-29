#!/bin/bash
set -euo pipefail
sqlite3 /opt/kagae/data/admin.db "DELETE FROM admin_sessions;"
echo "admin_sessions 剩余: $(sqlite3 /opt/kagae/data/admin.db 'SELECT COUNT(*) FROM admin_sessions;')"
echo "acct 有效会话: $(sqlite3 /opt/kagae/data/acct.db 'SELECT COUNT(*) FROM sessions WHERE revoked_at IS NULL;')"
