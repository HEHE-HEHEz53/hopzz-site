#!/bin/bash
set -uo pipefail
cd /opt/hopzz-files/server || exit 1
set -a
# shellcheck disable=SC1091
. /opt/hopzz-files/.env
set +a
/opt/hopzz-files/venv/bin/python - <<'PY'
import app
stored = app.get_stored_hash()
print("存储哈希:", stored[:40], "...")
for pw in ("38QouA6twUdqFc", "test"):
    try:
        print(f"  verify({pw!r}) ->", app.verify_password(pw, stored))
    except Exception as exc:
        print("  verify 异常:", exc)

# 直接用 app 的 hash_password 生成一个看格式
h = app.hash_password("38QouA6twUdqFc")
print("app.hash_password 生成:", h[:40], "...")
print("  再验证自己生成:", app.verify_password("38QouA6twUdqFc", h))

# 检查 init_db 是否会在启动时覆盖密码
import inspect
src = inspect.getsource(app.init_db) if hasattr(app, "init_db") else ""
print()
print("init_db 片段:")
for line in src.splitlines()[:40]:
    if "pwd_hash" in line or "INITIAL_PASSWORD" in line or "meta_get" in line or "if " in line:
        print("   ", line.rstrip())
PY
