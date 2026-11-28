#!/bin/bash
set -uo pipefail
echo "=== .env 里的路径类配置 ==="
grep -E '^(ROOT_DIR|DB_PATH|STATIC_DIR)=' /opt/hopzz-files/.env
echo
echo "=== 磁盘上的 files.db ==="
find / -name 'files.db' -not -path '*/venv/*' 2>/dev/null | while read -r f; do
  echo "  $f  ($(stat -c '%s 字节, 修改 %y' "$f" | cut -d. -f1))"
done
echo
echo "=== 各库里的 pwd_ver / fail ==="
find / -name 'files.db' -not -path '*/venv/*' 2>/dev/null | while read -r f; do
  echo "  --- $f"
  python3 - "$f" <<'PY'
import sqlite3, sys
try:
    conn = sqlite3.connect(sys.argv[1])
    rows = {r[0]: r[1] for r in conn.execute("select key, value from meta")}
    for k in ("pwd_ver", "fail_count", "locked_until"):
        print(f"      {k} = {rows.get(k)}")
    h = rows.get("pwd_hash") or ""
    print("      hash 前缀:", h[:28] + "..." if h else "(空)")
except Exception as exc:
    print("      读取失败:", exc)
PY
done
