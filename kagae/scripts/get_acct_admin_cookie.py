"""拿账户中心管理员 Cookie（截图用）。"""
import re
from pathlib import Path

import requests

BASE = "https://acct.hopzz.top"
pw = re.search(r"密码：(\S+)", Path("/opt/kagae/INITIAL_ACCT_ADMIN.txt").read_text(encoding="utf-8")).group(1)
s = requests.Session()
s.post(BASE + "/admin/api/login", json={"username": "acctadmin", "password": pw})
print(s.cookies.get("acct_admin_session", ""))
