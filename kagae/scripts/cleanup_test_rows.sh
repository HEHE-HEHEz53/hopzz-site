#!/bin/bash
set -u
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
from shared import config, db
conn = db.connect(config.ADMIN_DB)
conn.execute("DELETE FROM knowledge_items WHERE doc_id IN (SELECT id FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt'))")
conn.execute("DELETE FROM learning_jobs WHERE doc_id IN (SELECT id FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt'))")
conn.execute("DELETE FROM knowledge_docs WHERE filename IN ('鲸落协议.txt','暂停测试.txt')")
conn.execute("DELETE FROM models WHERE name LIKE 'kagae-9999%'")
conn.execute("DELETE FROM provider_configs WHERE provider_name LIKE 'smoke-%'")
conn.commit()
print("dirty rows cleaned")
conn.close()
PY
