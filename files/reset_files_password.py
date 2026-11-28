"""重置网盘密码（服务器端运行）。

用法： /opt/hopzz-files/venv/bin/python reset_files_password.py <新密码>
或者不传参数：自动生成一个 14 位随机密码并打印。
"""
import hashlib
import secrets
import sqlite3
import string
import sys
import time
from pathlib import Path

ENV = Path("/opt/hopzz-files/.env")
env = {}
for line in ENV.read_text().splitlines():
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"')

DB = env.get("DB_PATH") or "/opt/hopzz-files/data/files.db"

ITERATIONS = 200_000


def hash_password(password: str) -> str:
    # 必须和 app.py 完全一致：盐用原始 16 字节，存的时候转 hex
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERATIONS)
    return f"pbkdf2_sha256${ITERATIONS}${salt.hex()}${digest.hex()}"


def main() -> None:
    if len(sys.argv) > 1:
        password = sys.argv[1]
    else:
        alphabet = string.ascii_letters + string.digits
        password = "".join(secrets.choice(alphabet) for _ in range(14))
    if len(password) < 6:
        print("密码至少 6 位")
        raise SystemExit(1)

    conn = sqlite3.connect(DB)
    try:
        conn.execute(
            "insert into meta(key, value) values('pwd_hash', ?) "
            "on conflict(key) do update set value=excluded.value",
            (hash_password(password),),
        )
        row = conn.execute("select value from meta where key='pwd_ver'").fetchone()
        version = int(row[0]) + 1 if row and str(row[0]).isdigit() else 1
        conn.execute(
            "insert into meta(key, value) values('pwd_ver', ?) "
            "on conflict(key) do update set value=excluded.value",
            (str(version),),
        )
        conn.execute(
            "insert into meta(key, value) values('fail_count', '0') "
            "on conflict(key) do update set value='0'"
        )
        conn.execute(
            "insert into meta(key, value) values('locked_until', '0') "
            "on conflict(key) do update set value='0'"
        )
        conn.commit()
    finally:
        conn.close()

    print(f"OK 新密码: {password}")
    print(f"   密码版本: {version}，失败计数已清零，锁定已解除")
    print(f"   时间戳: {int(time.time())}")


main()
