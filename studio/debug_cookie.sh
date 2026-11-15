#!/bin/bash
# 生成一个临时登录 cookie（仅本机调试用，用完可忽略，2 小时后自动失效）
set -euo pipefail
cd /opt/hopzz-studio
[ -f .env ] && set -a && . ./.env && set +a
export STUDIO_ROOT="${STUDIO_ROOT:-/srv/files/工作站}"
export DB_PATH="${DB_PATH:-/opt/hopzz-studio/data/studio.db}"
PYTHONPATH=/opt/hopzz-studio/server ./venv/bin/python - <<'PY'
import time, core
expires = int(time.time()) + 7200
print(core.sign_session(expires, core.current_pwd_version()))
PY
