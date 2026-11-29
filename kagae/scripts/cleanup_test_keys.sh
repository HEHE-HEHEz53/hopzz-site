#!/bin/bash
set -u
sqlite3 /opt/kagae/data/gateway.db "UPDATE api_keys SET status='revoked', revoked_at=datetime('now') WHERE name IN ('测试密钥','diag','smoke','default');"
sqlite3 /opt/kagae/data/gateway.db "DELETE FROM sessions WHERE user_agent='diag';" 2>/dev/null || true
sqlite3 /opt/kagae/data/acct.db "DELETE FROM sessions WHERE user_agent='diag';"
echo "测试密钥已吊销，诊断会话已删除"
echo "剩余可用 key: $(sqlite3 /opt/kagae/data/gateway.db "SELECT COUNT(*) FROM api_keys WHERE status='active';")"
