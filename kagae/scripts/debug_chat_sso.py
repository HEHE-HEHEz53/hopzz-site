"""调试 chat SSO 跳转链。"""
import re
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")

suffix = uuid.uuid4().hex[:8]
username = "dbg" + suffix
email = username + "@example.com"
password = "Dbg1pass" + suffix[:4]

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

s.headers["Origin"] = MAIN
r = s.get(MAIN + "/chat/", allow_redirects=False)
print("step1", r.status_code, r.headers.get("Location"))
r = s.get(MAIN + "/chat/sso/login", allow_redirects=False)
print("step2", r.status_code, (r.headers.get("Location") or "")[:120])
loc = r.headers.get("Location", "")
r = s.get(loc, allow_redirects=False)
print("step3", r.status_code, (r.headers.get("Location") or "")[:140])
loc2 = r.headers.get("Location", "")
if loc2:
    r = s.get(loc2, allow_redirects=False)
    print("step4", r.status_code, (r.headers.get("Location") or "")[:140])
    print("  set-cookie:", r.headers.get("Set-Cookie"))
print("cookies:", list(s.cookies.keys()))
