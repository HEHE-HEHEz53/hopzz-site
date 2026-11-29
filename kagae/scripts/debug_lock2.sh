#!/bin/bash
echo "=== 谁打开了 gateway.db ==="
fuser -v /opt/kagae/data/gateway.db 2>&1 || true
echo
echo "=== lsof ==="
command -v lsof >/dev/null && lsof /opt/kagae/data/gateway.db 2>/dev/null || echo "no lsof"
echo
echo "=== 所有 python/gunicorn 进程 ==="
ps -eo pid,ppid,user,etime,cmd | grep -E "gunicorn|worker_|python" | grep -v grep
echo
echo "=== sqlite 直接写 ==="
sqlite3 /opt/kagae/data/gateway.db "PRAGMA busy_timeout=3000; INSERT INTO request_blocks(source, reason) VALUES ('test','shell'); SELECT 'ok';" 2>&1
echo
echo "=== 是否有 rollback journal / 锁文件 ==="
ls -la /opt/kagae/data/ | head -20
