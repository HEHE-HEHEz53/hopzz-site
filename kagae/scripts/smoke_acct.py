"""acct 冒烟测试：注册 → 验证码 → 登录 → /api/me → SSO → userinfo。

在服务器上运行：
  /opt/kagae/venv/bin/python /opt/kagae/scripts/smoke_acct.py
"""
from __future__ import annotations

import json
import re
import sys
import uuid
from pathlib import Path

import requests

BASE = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL_LOG = Path("/opt/kagae/logs/mail.log")

ok_count = 0
fail_count = 0


def check(name: str, cond: bool, extra: str = "") -> None:
    global ok_count, fail_count
    if cond:
        ok_count += 1
        print(f"  [OK]   {name} {extra}")
    else:
        fail_count += 1
        print(f"  [FAIL] {name} {extra}")


def last_code(email: str, purpose: str) -> str:
    if not MAIL_LOG.exists():
        return ""
    code = ""
    for line in MAIL_LOG.read_text(encoding="utf-8").splitlines():
        if f"to={email}" in line and f"purpose={purpose}" in line:
            matched = re.search(r"code=(\d{6})", line)
            if matched:
                code = matched.group(1)
    return code


def last_link(email: str, purpose: str) -> str:
    if not MAIL_LOG.exists():
        return ""
    link = ""
    for line in MAIL_LOG.read_text(encoding="utf-8").splitlines():
        if f"to={email}" in line and f"purpose={purpose}" in line and "link=" in line:
            matched = re.search(r"link=(\S+)", line)
            if matched:
                link = matched.group(1)
    return link


def main() -> int:
    suffix = uuid.uuid4().hex[:8]
    username = f"tester{suffix}"
    email = f"{username}@example.com"
    password = "Passw0rd" + suffix[:4]
    s = requests.Session()
    s.headers["Origin"] = BASE

    print("== 页面 ==")
    r = s.get(f"{BASE}/login")
    check("/login 200", r.status_code == 200 and "登录" in r.text)
    r = s.get(f"{BASE}/register")
    check("/register 200", r.status_code == 200 and "注册" in r.text)

    print("== 注册 ==")
    r = s.post(f"{BASE}/api/register", json={"username": username, "email": email, "password": password})
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    check("注册成功", r.status_code == 200 and data.get("ok") is True, f"→ {data.get('error', '')}")
    check("注册需验证邮箱", data.get("verify_required") is True)
    code = last_code(email, "register")
    check("验证码已写入 mail.log", bool(code), f"code={code}")

    print("== 未验证不能登录 ==")
    r = s.post(f"{BASE}/api/login", json={"identifier": username, "password": password})
    check("验证前登录被拒", r.status_code == 403 and r.json().get("verify_required") is True, f"→ {r.text[:80]}")

    print("== 邮箱验证 ==")
    r = s.post(f"{BASE}/api/email/verify", json={"email": email, "code": code, "purpose": "register"})
    data = r.json()
    check("验证通过", r.status_code == 200 and data.get("ok") is True, f"→ {data.get('error', '')}")

    print("== 魔法链接验证（第二个账号）==")
    token_email = f"link{suffix}@example.com"
    s.post(f"{BASE}/api/register", json={"username": f"link{suffix}", "email": token_email, "password": password})
    link = last_link(token_email, "register")
    check("邮件含验证链接", bool(link), f"→ {link[:60]}")
    token = re.search(r"token=([A-Za-z0-9_\-]+)", link).group(1) if link else ""
    r = s.post(f"{BASE}/api/email/verify-token", json={"token": token, "purpose": "register"})
    check("链接验证通过", r.status_code == 200 and r.json().get("ok") is True, f"→ {r.text[:80]}")
    r = s.post(f"{BASE}/api/login", json={"identifier": f"link{suffix}", "password": password})
    check("链接验证后可登录", r.status_code == 200 and r.json().get("ok") is True)

    print("== 登录 ==")
    r = s.post(f"{BASE}/api/login", json={"identifier": username, "password": password})
    data = r.json()
    check("登录成功", r.status_code == 200 and data.get("ok") is True, f"→ {data.get('error', '')}")
    check("下发会话 Cookie", "hopzz_sso" in s.cookies)

    r = s.get(f"{BASE}/api/me")
    data = r.json()
    check("/api/me", r.status_code == 200 and data.get("account", {}).get("username") == username)

    print("== SSO ==")
    redirect_uri = f"{MAIN}/chat/sso/callback"
    r = s.get(f"{BASE}/sso/authorize", params={
        "client_id": "kagae-c", "redirect_uri": redirect_uri, "state": "smoke",
    }, allow_redirects=False)
    check("authorize 302", r.status_code == 302, f"→ {r.headers.get('Location', '')[:80]}")
    location = r.headers.get("Location", "")
    matched = re.search(r"[?&]code=([^&]+)", location)
    code = matched.group(1) if matched else ""
    check("拿到授权码", bool(code))

    r = s.post(f"{BASE}/sso/token", json={"code": code, "client_id": "kagae-c"})
    data = r.json()
    token = data.get("access_token", "")
    check("换到 access_token", r.status_code == 200 and bool(token), f"→ {data.get('error', '')}")

    r = s.get(f"{BASE}/sso/userinfo", headers={"Authorization": f"Bearer {token}"})
    data = r.json()
    check("userinfo 正常", r.status_code == 200 and data.get("account", {}).get("username") == username)

    print("== 改密 / 忘记密码 ==")
    r = s.put(f"{BASE}/api/me/password", json={"old_password": password, "new_password": "NewPass1" + suffix[:4]})
    data = r.json()
    check("修改密码", r.status_code == 200 and data.get("ok") is True, f"→ {data.get('error', '')}")
    password2 = "NewPass1" + suffix[:4]
    r = s.post(f"{BASE}/api/login", json={"identifier": username, "password": password2})
    check("新密码可登录", r.status_code == 200 and r.json().get("ok") is True)

    r = s.post(f"{BASE}/api/password/forgot", json={"email": email})
    check("忘记密码受理", r.status_code == 200)
    reset_code = last_code(email, "reset_password")
    check("重置验证码已发送", bool(reset_code))
    r = s.post(f"{BASE}/api/password/reset", json={"email": email, "code": reset_code, "new_password": "Reset1" + suffix[:4]})
    check("重置密码", r.status_code == 200 and r.json().get("ok") is True, f"→ {r.text[:80]}")
    r = s.post(f"{BASE}/api/login", json={"identifier": username, "password": "Reset1" + suffix[:4]})
    check("重置后可登录", r.status_code == 200 and r.json().get("ok") is True)
    print("== 反向用例 ==")
    r = s.post(f"{BASE}/api/login", json={"identifier": username, "password": "wrongpass1"})
    check("错误密码被拒", r.status_code == 401)
    r = s.post(f"{BASE}/api/register", json={"username": username, "email": f"other{suffix}@example.com", "password": password})
    check("重复用户名被拒", r.status_code == 409)
    r = s.get(f"{BASE}/sso/authorize", params={"client_id": "kagae-c", "redirect_uri": "https://evil.example.com/cb"})
    check("非法回跳被拒", r.status_code == 400)

    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
