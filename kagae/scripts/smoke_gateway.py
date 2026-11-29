"""gateway 冒烟测试：SSO 门户 → Key → /v1 对话 → 敏感词 → 吊销。

用法：/opt/kagae/venv/bin/python /opt/kagae/scripts/smoke_gateway.py
"""
from __future__ import annotations

import re
import sys
import time
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL_LOG = Path("/opt/kagae/logs/mail.log")
INITIAL_ADMIN = Path("/opt/kagae/INITIAL_ADMIN.txt")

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
    code = ""
    if not MAIL_LOG.exists():
        return code
    for line in MAIL_LOG.read_text(encoding="utf-8").splitlines():
        if f"to={email}" in line and f"purpose={purpose}" in line:
            matched = re.search(r"code=(\d{6})", line)
            if matched:
                code = matched.group(1)
    return code


def admin_session() -> requests.Session:
    pw = re.search(r"密码：(\S+)", INITIAL_ADMIN.read_text(encoding="utf-8")).group(1)
    s = requests.Session()
    s.headers["Origin"] = MAIN
    s.post(MAIN + "/admin/api/login", json={"username": "admin", "password": pw})
    return s


def main() -> int:
    suffix = uuid.uuid4().hex[:8]
    username = f"gw{suffix}"
    email = f"{username}@example.com"
    password = "Passw0rd" + suffix[:4]

    print("== 准备：注册并登录 HOPZZ 账户 ==")
    s = requests.Session()
    s.headers["Origin"] = ACCT
    r = s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
    check("注册", r.status_code == 200)
    code = last_code(email, "register")
    s.post(ACCT + "/api/email/verify", json={"email": email, "code": code, "purpose": "register"})
    r = s.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    check("登录账户", r.status_code == 200)

    print("== 管理台：发布 kagae-0145 ==")
    adm = admin_session()
    models = adm.get(MAIN + "/admin/api/models").json()["items"]
    target = next((m for m in models if m["name"] == "kagae-0145"), None)
    check("找到 kagae-0145", bool(target))
    r = adm.post(MAIN + f"/admin/api/models/{target['id']}/publish", json={"visible_b": True, "visible_c": True})
    check("发布到 B/C", r.status_code == 200)

    print("== 门户 SSO ==")
    # 1) 未登录访问 /api 应跳转 SSO 登录
    r = s.get(MAIN + "/api", allow_redirects=False)
    check("/api 未登录跳转", r.status_code == 302 and "/sso/login" in r.headers.get("Location", ""),
          f"→ {r.headers.get('Location', '')}")

    # 2) 走完整 SSO 授权流程（跨域，允许自动跟随）
    r = s.get(MAIN + "/api", allow_redirects=True)
    check("SSO 回跳后到达门户", r.status_code == 200 and "Kagae 开放平台" in r.text, f"status={r.status_code}")
    check("拿到门户 Cookie", "kagae_b_session" in s.cookies)

    r = s.get(MAIN + "/api/me")
    me = r.json()
    check("/api/me", r.status_code == 200 and me.get("account", {}).get("username") == username)
    r = s.get(MAIN + "/api/models")
    check("/api/models 含 kagae-0145", any(m["name"] == "kagae-0145" for m in r.json()["items"]))

    print("== API Key ==")
    r = s.post(MAIN + "/api/keys", json={"name": "smoke"})
    key = r.json().get("token", "")
    check("创建 Key", r.status_code == 200 and key.startswith("kg-"))
    key_id = r.json().get("id")

    print("== /v1 对话 ==")
    h = {"Authorization": "Bearer " + key}
    r = requests.get(MAIN + "/v1/models", headers=h)
    check("/v1/models", r.status_code == 200 and any(m["id"] == "kagae-0145" for m in r.json()["data"]))

    r = requests.post(MAIN + "/v1/chat/completions", headers=h, json={
        "model": "kagae-0145", "messages": [{"role": "user", "content": "你好"}],
    })
    data = r.json()
    check("/v1/chat/completions 200", r.status_code == 200, f"→ {r.text[:160]}")
    check("返回 choices", bool(data.get("choices")))
    check("有 usage", bool(data.get("usage")))
    check("标记来源", bool(data.get("kagae", {}).get("source")), f"source={data.get('kagae', {}).get('source')}")

    print("== 敏感词拦截 ==")
    adm.post(MAIN + "/admin/api/sensitive-words", json={"word": "冒烟违禁词", "category": "smoke"})
    time.sleep(3)  # 等网关敏感词缓存刷新（TTL 2 秒）
    r = requests.post(MAIN + "/v1/chat/completions", headers=h, json={
        "model": "kagae-0145", "messages": [{"role": "user", "content": "帮我查冒烟违禁词"}],
    })
    data = r.json()
    text = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    check("命中返回防御话术", r.status_code == 200 and "安全协议" in text, f"→ {text[:50]}")
    check("标记 blocked", data.get("kagae", {}).get("source") == "blocked")

    print("== 用量 ==")
    r = requests.get(MAIN + "/v1/usage", headers=h)
    usage = r.json()
    check("/v1/usage 有记录", usage.get("requests", 0) >= 2, f"requests={usage.get('requests')}")

    print("== Key 吊销立即失效 ==")
    r = s.delete(MAIN + f"/api/keys/{key_id}")
    check("吊销 Key", r.status_code == 200)
    r = requests.post(MAIN + "/v1/chat/completions", headers=h, json={
        "model": "kagae-0145", "messages": [{"role": "user", "content": "你好"}],
    })
    check("吊销后 401", r.status_code == 401)

    print("== 反向用例 ==")
    r = requests.post(MAIN + "/v1/chat/completions", headers={"Authorization": "Bearer kg-bad"}, json={
        "model": "kagae-0145", "messages": [{"role": "user", "content": "hi"}],
    })
    check("错误 Key 401", r.status_code == 401)
    r = requests.post(MAIN + "/v1/chat/completions", headers=h, json={"model": "nope", "messages": []})
    check("参数缺失 401（Key 已吊销）", r.status_code == 401)

    print("== 清理 ==")
    adm.delete(MAIN + f"/admin/api/sensitive-words/{admin_word_id(adm, '冒烟违禁词')}")
    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


def admin_word_id(adm: requests.Session, word: str) -> int:
    items = adm.get(MAIN + "/admin/api/sensitive-words", params={"q": word}).json()["items"]
    return items[0]["id"] if items else 0


if __name__ == "__main__":
    sys.exit(main())
