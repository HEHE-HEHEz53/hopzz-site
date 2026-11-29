#!/bin/bash
# 配置一人付：Key 从环境变量读取，绝不写进仓库。
# 用法：OPCPAY_KEY='yrp_live_xxx' bash setup_opcpay.sh
set -euo pipefail
ENV=/opt/kagae/.env

: "${OPCPAY_KEY:?请通过环境变量传入 OPCPAY_KEY（不要写进脚本/仓库）}"

if ! grep -q '^opcpay_api_key=' "$ENV"; then
  printf '\n# 一人付（opcpay）\nopcpay_api_key=%s\nKAGAE_OPCPAY_ENFORCE=1\nKAGAE_OPCPAY_POINTS_PER_CALL=1\n' "$OPCPAY_KEY" >> "$ENV"
  echo "已写入 opcpay_api_key（仅服务器 .env）"
else
  sed -i "s|^opcpay_api_key=.*|opcpay_api_key=${OPCPAY_KEY}|" "$ENV"
  echo "已更新 opcpay_api_key"
fi
chmod 600 "$ENV"
chown www-data:www-data "$ENV"

# 模型显示名标准名
sqlite3 /opt/kagae/data/admin.db "UPDATE models SET display_name='kagae-0145', updated_at=datetime('now') WHERE name='kagae-0145';"

cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db
db.ensure_all()
print("migrations ok")
PY
systemctl restart kagae-gateway
sleep 2
curl -s -o /dev/null -w 'gateway health: %{http_code}\n' http://127.0.0.1:8003/health
