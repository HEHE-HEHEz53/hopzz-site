#!/bin/bash
set -uo pipefail
DB=/opt/hopzz-files/data/files.db
[ -f "$DB" ] || DB=$(grep '^DB_PATH=' /opt/hopzz-files/.env | cut -d= -f2- | tr -d '"')

echo "=== DB: $DB ==="
python3 - "$DB" <<'PY'
import sqlite3, sys, time
conn = sqlite3.connect(sys.argv[1])
conn.row_factory = sqlite3.Row
tables = [r[0] for r in conn.execute("select name from sqlite_master where type='table'")]
print("  表:", tables)
for table in tables:
    if "meta" in table or "setting" in table:
        print(f"  --- {table}")
        for row in conn.execute(f"select * from {table}"):
            d = dict(row)
            for k in list(d):
                if "hash" in k.lower() or "secret" in k.lower():
                    d[k] = (str(d[k])[:12] + "...") if d[k] else d[k]
            print("   ", d)
PY

echo
echo "=== 当前锁定状态 ==="
python3 - "$DB" <<'PY'
import sqlite3, sys, time
conn = sqlite3.connect(sys.argv[1])
conn.row_factory = sqlite3.Row
try:
    rows = {r["key"]: r["value"] for r in conn.execute("select key, value from meta")}
except Exception as e:
    print("  读取失败:", e); raise SystemExit
now = int(time.time())
fail = int(rows.get("fail_count") or 0)
lock = int(rows.get("locked_until") or 0)
print(f"  fail_count={fail}  locked_until={lock}  现在={now}  剩余锁定={max(0, lock-now)}秒")
print(f"  密码版本(version)={rows.get('pwd_version')}")
print(f"  初始密码是否已改: {'是' if rows.get('pwd_hash') else '否'}")
PY
