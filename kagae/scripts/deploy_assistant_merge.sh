#!/bin/bash
set -u
cp /tmp/helpers.py /opt/kagae/admin/helpers.py
cp /tmp/routes_admin.py /opt/kagae/admin/routes_admin.py
cp /tmp/routes_internal.py /opt/kagae/admin/routes_internal.py
cp /tmp/admin.js /opt/kagae/admin/static/admin.js
chown -R www-data:www-data /opt/kagae/admin
/opt/kagae/venv/bin/python -m py_compile /opt/kagae/admin/helpers.py /opt/kagae/admin/routes_admin.py /opt/kagae/admin/routes_internal.py || exit 1
systemctl restart kagae-admin
sleep 2
systemctl is-active kagae-admin
echo "=== 内部模型提示词是否含协作段 ==="
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import requests, sys
sys.path.insert(0, '/opt/kagae')
from shared import config
r = requests.get(config.URL_ADMIN + "/internal/model/kagae-0145",
                 headers={"X-Internal-Token": config.INTERNAL_TOKEN}, timeout=10)
data = r.json()
prompt = data.get("system_prompt", "")
print("assistant_merge:", data.get("assistant_merge"))
print("prompt 含协作段:", "辅助 AI 协作" in prompt)
print("prompt 长度:", len(prompt))
PY
