"""chat 冒烟测试：SSO → 对话 → 敏感词 → 公告/私信 → 封禁。

用法：/opt/kagae/venv/bin/python /opt/kagae/scripts/smoke_chat.py
"""
from __future__ import annotations

import re
import sqlite3
import sys
import time
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")
INITIAL_ADMIN = Path("/opt/kagae/INITIAL_ADMIN.txt")
ACCT_DB = Path("/opt/kagae/data/acct.db")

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
            matched = re.search(r"code=(\d{6})", line)
            if matched:
                code = matched.group(1)
    return code


def admin() -> requests.Session:
    pw = re.search(r"密码：(\S+)", INITIAL_ADMIN.read_text(encoding="utf-8")).group(1)
    s = requests.Session()
    s.headers["Origin"] = MAIN
    s.post(MAIN + "/admin/api/login", json={"username": "admin", "password": pw})
    return s


def main() -> int:
    suffix = uuid.uuid4().hex[:8]
    username = "chat" + suffix
    email = username + "@example.com"
    password = "Passw0rd" + suffix[:4]

    print("== 准备账户 ==")
    s = requests.Session()
    s.headers["Origin"] = ACCT
    s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
    s.post(ACCT + "/api/email/verify", json={"email": email, "code": last_code(email), "purpose": "register"})
    r = s.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    check("登录账户", r.status_code == 200)
    account_id = r.json()["account"]["id"]

    print("== 管理台：确保模型可见 ==")
    adm = admin()
    models = adm.get(MAIN + "/admin/api/models").json()["items"]
    target = next((m for m in models if m["name"] == "kagae-0145"), None)
    adm.post(MAIN + f"/admin/api/models/{target['id']}/publish", json={"visible_c": True, "visible_b": True})

    print("== 聊天站 SSO ==")
    s.headers["Origin"] = MAIN
    r = s.get(MAIN + "/chat/", allow_redirects=True)
    check("SSO 后进入聊天页", r.status_code == 200 and "Kagae · 花芽江" in r.text, f"status={r.status_code}")
    check("拿到聊天 Cookie", "kagae_chat_session" in s.cookies)

    r = s.get(MAIN + "/chat/api/me")
    check("/chat/api/me", r.status_code == 200 and r.json()["account"]["username"] == username)
    r = s.get(MAIN + "/chat/api/models")
    check("/chat/api/models 含 kagae-0145", any(m["name"] == "kagae-0145" for m in r.json()["items"]))

    print("== 对话 ==")
    r = s.post(MAIN + "/chat/api/chat", json={"model": "kagae-0145", "message": "你好", "history": []})
    data = r.json()
    check("对话 200", r.status_code == 200, f"→ {r.text[:120]}")
    check("有回复内容", bool(data.get("reply")))
    check("带来源标记", bool(data.get("source")), f"source={data.get('source')}")

    print("== 敏感词 ==")
    adm.post(MAIN + "/admin/api/sensitive-words", json={"word": "聊天违禁词", "category": "smoke"})
    time.sleep(3)
    r = s.post(MAIN + "/chat/api/chat", json={"model": "kagae-0145", "message": "说说聊天违禁词", "history": []})
    data = r.json()
    check("命中拦截", r.status_code == 200 and data.get("blocked") is True)
    check("返回防御话术", "安全协议" in (data.get("reply") or ""), f"→ {data.get('reply', '')[:40]}")

    print("== 公告 / 私信 ==")
    conn = sqlite3.connect(ACCT_DB)
    conn.execute("INSERT INTO announcements(title, content, level, published, published_at) VALUES (?,?,?,1,datetime('now'))",
                 ("测试公告", "这是聊天站公告", "info"))
    conn.execute("INSERT INTO private_messages(from_admin_id, to_account_id, title, content) VALUES (1,?,?,?)",
                 (account_id, "测试私信", "你好，这是私信"))
    conn.commit()
    conn.close()
    r = s.get(MAIN + "/chat/api/announcements")
    check("公告可见", any(a["title"] == "测试公告" for a in r.json()["items"]))
    r = s.get(MAIN + "/chat/api/messages")
    check("私信可见", any(m["title"] == "测试私信" for m in r.json()["items"]))
    message_id = next(m["id"] for m in r.json()["items"] if m["title"] == "测试私信")
    r = s.post(MAIN + f"/chat/api/messages/{message_id}/read")
    check("标记已读", r.status_code == 200)

    print("== 封禁 ==")
    conn = sqlite3.connect(ACCT_DB)
    conn.execute("UPDATE accounts SET status='banned', ban_reason='smoke' WHERE id=?", (account_id,))
    conn.commit()
    conn.close()
    r = s.post(MAIN + "/chat/api/chat", json={"model": "kagae-0145", "message": "还在吗", "history": []})
    check("封禁后 403", r.status_code == 403 and r.json().get("banned") is True, f"→ {r.status_code}")
    conn = sqlite3.connect(ACCT_DB)
    conn.execute("UPDATE accounts SET status='active', ban_reason=NULL WHERE id=?", (account_id,))
    conn.commit()
    conn.close()

    print("== 未登录 ==")
    fresh = requests.Session()
    r = fresh.get(MAIN + "/chat/api/me", allow_redirects=False)
    check("未登录 401 或跳转", r.status_code in (302, 401))

    print("== 清理 ==")
    items = adm.get(MAIN + "/admin/api/sensitive-words", params={"q": "聊天违禁词"}).json()["items"]
    for item in items:
        adm.delete(MAIN + f"/admin/api/sensitive-words/{item['id']}")
    conn = sqlite3.connect(ACCT_DB)
    conn.execute("DELETE FROM announcements WHERE title='测试公告'")
    conn.execute("DELETE FROM private_messages WHERE title='测试私信'")
    conn.commit()
    conn.close()

    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
