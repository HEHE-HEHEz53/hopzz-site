"""拿一个门户 SSO Cookie（用于截图/调试）。"""
import re
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")

suffix = uuid.uuid4().hex[:8]
username = "shot" + suffix
email = username + "@example.com"
password = "Shot1pass" + suffix[:4]

s = requests.Session()
s.headers["Origin"] = ACCT
s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
code = ""
for line in MAIL.read_text(encoding="utf-8").splitlines():
    if f"to={email}" in line and "purpose=register" in line:
        m = re.search(r"code=(\d{6})", line)
        if m:
            code = m.group(1)
s.post(ACCT + "/api/email/verify", json={"email": email, "code": code, "purpose": "register"})
s.post(ACCT + "/api/login", json={"identifier": username, "password": password})
s.get(MAIN + "/api", allow_redirects=True)
print(s.cookies.get("kagae_b_session", ""))
