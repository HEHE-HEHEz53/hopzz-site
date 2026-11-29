#!/bin/bash
set -u
echo "=== 清理冒烟残留 ==="
sqlite3 /opt/kagae/data/admin.db "DELETE FROM knowledge_items WHERE doc_id IN (SELECT id FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt','pasted.txt'));"
sqlite3 /opt/kagae/data/admin.db "DELETE FROM learning_jobs WHERE doc_id IN (SELECT id FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt'));"
sqlite3 /opt/kagae/data/admin.db "DELETE FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt');"
sqlite3 /opt/kagae/data/admin.db "DELETE FROM assistant_actions WHERE action_type='knowledge_update';"
sqlite3 /opt/kagae/data/gateway.db "DELETE FROM request_blocks WHERE reason IN ('smoke','test');"
echo "  文档: $(sqlite3 /opt/kagae/data/admin.db 'SELECT COUNT(*) FROM knowledge_docs;')  条目: $(sqlite3 /opt/kagae/data/admin.db 'SELECT COUNT(*) FROM knowledge_items;')  任务: $(sqlite3 /opt/kagae/data/admin.db 'SELECT COUNT(*) FROM learning_jobs;')"
echo
echo "=== 服务状态 ==="
systemctl is-active kagae-acct kagae-admin kagae-gateway kagae-chat kagae-worker-learn kagae-worker-ops | tr '\n' ' '; echo
echo "=== 内存 ==="
free -m | head -2
ps -eo rss,cmd --sort=-rss | grep -E "kagae" | grep -v grep | head -8 | awk '{printf "  %.0fMB  %s\n", $1/1024, $2}'
echo "=== 数据库锁检查 ==="
for db in acct admin gateway; do
  echo "  $db: $(lsof /opt/kagae/data/$db.db 2>/dev/null | grep -c python) 个进程持有"
done
