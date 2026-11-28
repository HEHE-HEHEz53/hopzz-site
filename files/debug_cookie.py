"""生成一个临时登录 cookie（仅本机调试用，不改密码）。

用法：
  /opt/hopzz-files/venv/bin/python debug_cookie.py
输出：
  hopzz_files=<cookie值>
"""
import sys
from pathlib import Path

SERVER_DIR = "/opt/hopzz-files/server"
sys.path.insert(0, SERVER_DIR)

env_file = Path("/opt/hopzz-files/.env")
if env_file.is_file():
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            import os
            os.environ.setdefault(key.strip(), value.strip().strip('"'))

import time  # noqa: E402
import app  # noqa: E402

expires = int(time.time()) + 3600
cookie = app.sign_session(expires, app.current_pwd_version())
print(cookie)
