"""P6 冒烟：账户中心管理员（登录/列表/封禁/解封/删除/公告/私信/审计）、封禁传播。"""
from __future__ import annotations

import re
import sys
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")
INITIAL = Path("/opt/kagae/INITIAL_ACCT_ADMIN.txt")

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


def last_code(email: str) -> str:
    code = ""
    for line in MAIL.read_text(encoding="utf-8").splitlines():
        if f"to={email}" in line and "purpose=register" in line:
            m = re.search(r"code=(\d{6})", line)
            if m:
                code = m.group(1)
    return code


def register(username: str, email: str, password: str) -> requests.Session:
    s = requests.Session()
    s.headers["Origin"] = ACCT
    s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
    s.post(ACCT + "/api/email/verify", json={"email": email, "code": last_code(email), "purpose": "register"})
    return s


def main() -> int:
    suffix = uuid.uuid4().hex[:8]
    username = "p6" + suffix
    email = username + "@example.com"
    password = "P6pass1" + suffix[:4]

    print("== 管理员登录 ==")
    pw = re.search(r"密码：(\S+)", INITIAL.read_text(encoding="utf-8")).group(1)
    adm = requests.Session()
    adm.headers["Origin"] = ACCT
    r = adm.get(ACCT + "/admin/login")
    check("/admin/login 200", r.status_code == 200 and "管理员登录" in r.text)
    r = adm.post(ACCT + "/admin/api/login", json={"username": "acctadmin", "password": pw})
    check("管理员登录", r.status_code == 200 and r.json().get("ok") is True, f"→ {r.text[:100]}")
    r = adm.get(ACCT + "/admin/api/me")
    check("/admin/api/me", r.status_code == 200)

    print("== 账户列表 ==")
    user = register(username, email, password)
    r = user.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    check("测试账户登录", r.status_code == 200)
    account_id = r.json()["account"]["id"]
    r = adm.get(ACCT + "/admin/api/accounts", params={"q": username})
    check("列表能搜到", r.status_code == 200 and any(a["username"] == username for a in r.json()["items"]))
    r = adm.get(ACCT + f"/admin/api/accounts/{account_id}")
    check("详情不含密码哈希", r.status_code == 200 and "password_hash" not in r.json()["account"])

    print("== 封禁传播 ==")
    r = adm.post(ACCT + f"/admin/api/accounts/{account_id}/ban", json={"reason": "冒烟封禁"})
    check("封禁", r.status_code == 200)
    r = requests.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    check("封禁后登录 403", r.status_code == 403)
    # 聊天站 SSO 也会被拒（acct 拒绝登录，无法拿新会话；已有会话也要 403）
    r = user.post(MAIN + "/chat/api/chat", json={"model": "kagae-0145", "message": "hi", "history": []})
    check("封禁后聊天 403", r.status_code in (401, 403))
    r = adm.post(ACCT + f"/admin/api/accounts/{account_id}/unban")
    check("解封", r.status_code == 200)
    r = requests.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    check("解封后可登录", r.status_code == 200)
    # 封禁时会话被吊销，重新登录并重建聊天站 SSO
    user.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    user.headers["Origin"] = MAIN
    user.get(MAIN + "/chat/", allow_redirects=True)

    print("== 公告 ==")
    r = adm.post(ACCT + "/admin/api/announcements", json={"title": "冒烟公告", "content": "这是冒烟公告内容", "level": "info"})
    check("发公告", r.status_code == 200)
    announcements = adm.get(ACCT + "/admin/api/announcements").json()["items"]
    ann = next((a for a in announcements if a["title"] == "冒烟公告"), None)
    check("公告列表可见", bool(ann))
    # 聊天站（需登录用户）应能看到公告
    user.get(MAIN + "/chat/", allow_redirects=True)
    r = user.get(MAIN + "/chat/api/announcements")
    check("聊天站能看到公告", any(a["title"] == "冒烟公告" for a in r.json()["items"]))

    print("== 私信 ==")
    r = adm.post(ACCT + "/admin/api/messages", json={"to_account_id": account_id, "title": "冒烟私信", "content": "你好"})
    check("发私信", r.status_code == 200)
    r = user.get(MAIN + "/chat/api/messages")
    check("聊天站能看到私信", any(m["title"] == "冒烟私信" for m in r.json()["items"]))

    print("== 删除账户 ==")
    r = adm.delete(ACCT + f"/admin/api/accounts/{account_id}", json={"reason": "冒烟删除"})
    check("删除账户", r.status_code == 200, f"→ {r.text[:100]}")
    r = adm.get(ACCT + "/admin/api/deleted-usernames")
    check("已删除用户名保留", any(d["username"] == username for d in r.json()["items"]))
    r = requests.post(ACCT + "/api/register", json={"username": username, "email": "x" + email, "password": password})
    check("删除后用户名不可注册", r.status_code == 409 and "不可注册" in r.json().get("error", ""), f"→ {r.text[:80]}")

    print("== 审计 ==")
    r = adm.get(ACCT + "/admin/api/audit")
    actions = [a["action"] for a in r.json()["items"]]
    check("有封禁/删除审计", "account.ban" in actions and "account.delete" in actions, f"共 {len(actions)} 条")

    print("== 清理 ==")
    for a in announcements:
        if a["title"] == "冒烟公告":
            adm.delete(ACCT + f"/admin/api/announcements/{a['id']}")
    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
