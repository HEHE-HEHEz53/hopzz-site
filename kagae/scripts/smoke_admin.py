"""admin 冒烟测试：登录 → 设置 → 敏感词 → 供应商 → 模型 → 版本/回滚 → 辅助 AI。

用法：/opt/kagae/venv/bin/python /opt/kagae/scripts/smoke_admin.py
初始密码从 /opt/kagae/INITIAL_ADMIN.txt 读取（若已改密，用环境变量 KAGAE_ADMIN_PASSWORD）。
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

import requests

BASE = "https://kagae.hopzz.top"
INITIAL = Path("/opt/kagae/INITIAL_ADMIN.txt")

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


def initial_password() -> str:
    env = os.environ.get("KAGAE_ADMIN_PASSWORD", "")
    if env:
        return env
    if not INITIAL.exists():
        return ""
    text = INITIAL.read_text(encoding="utf-8")
    matched = re.search(r"密码：(\S+)", text)
    return matched.group(1) if matched else ""


def main() -> int:
    password = initial_password()
    if not password:
        print("找不到初始密码，设置 KAGAE_ADMIN_PASSWORD 后重试")
        return 2

    s = requests.Session()
    s.headers["Origin"] = BASE

    print("== 登录 ==")
    r = s.get(f"{BASE}/admin/login")
    check("/admin/login 200", r.status_code == 200 and "管理台" in r.text)
    r = s.post(f"{BASE}/admin/api/login", json={"username": "admin", "password": password})
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    check("管理员登录", r.status_code == 200 and data.get("ok") is True, f"→ {data.get('error', '')}")
    check("下发 admin Cookie", "kagae_admin_session" in s.cookies)

    r = s.get(f"{BASE}/admin/api/me")
    check("/me", r.status_code == 200 and r.json().get("username") == "admin")

    print("== 清理上次残留 ==")
    for m in s.get(f"{BASE}/admin/api/models").json()["items"]:
        if m["name"] == "kagae-9999":
            s.post(f"{BASE}/admin/api/models/{m['id']}/disable")
            s.delete(f"{BASE}/admin/api/models/{m['id']}")
    for p in s.get(f"{BASE}/admin/api/providers").json()["items"]:
        if p["provider_name"] == "smoke-provider":
            s.delete(f"{BASE}/admin/api/providers/{p['id']}")
    print("  已清理")

    print("== 设置 ==")
    r = s.get(f"{BASE}/admin/api/settings")
    settings = r.json().get("settings", {})
    check("读设置", r.status_code == 200 and "defense_response" in settings)
    r = s.put(f"{BASE}/admin/api/settings", json={"max_context_messages": 24})
    check("改设置", r.status_code == 200 and "max_context_messages" in r.json().get("changed", []))
    check("设置生效", s.get(f"{BASE}/admin/api/settings").json()["settings"]["max_context_messages"] == 24)

    print("== 敏感词 ==")
    r = s.post(f"{BASE}/admin/api/sensitive-words", json={"word": "冒烟测试词", "category": "test"})
    check("新增敏感词", r.status_code == 200)
    r = s.get(f"{BASE}/admin/api/sensitive-words", params={"q": "冒烟测试词"})
    word_id = r.json()["items"][0]["id"] if r.json()["items"] else 0
    check("列表能查到", word_id > 0)
    r = s.post(f"{BASE}/admin/api/sensitive-words/bulk", json={"words": "测试词A\n测试词B", "replace": False})
    check("批量导入", r.status_code == 200 and r.json().get("count") == 2)
    r = s.delete(f"{BASE}/admin/api/sensitive-words/{word_id}")
    check("删除敏感词", r.status_code == 200)

    print("== 供应商 ==")
    r = s.post(f"{BASE}/admin/api/providers", json={
        "provider_name": "smoke-provider", "base_url": "https://api.example.com/v1", "api_key": "sk-smoke-test-1234",
    })
    check("新增供应商", r.status_code == 200)
    providers = s.get(f"{BASE}/admin/api/providers").json()["items"]
    provider = next((p for p in providers if p["provider_name"] == "smoke-provider"), None)
    check("Key 已加密返回掩码", bool(provider) and "****" in provider["api_key_masked"] and "sk-smoke-test" not in provider["api_key_masked"])

    print("== 模型 ==")
    r = s.post(f"{BASE}/admin/api/models", json={
        "name": "kagae-9999", "display_name": "测试模型", "provider_config_id": provider["id"],
        "model_identifier": "smoke-model", "temperature": 0.5, "max_tokens": 256,
    })
    check("新建模型", r.status_code == 200, f"→ {r.text[:120]}")
    model_id = r.json().get("id", 0)
    r = s.get(f"{BASE}/admin/api/models/{model_id}")
    check("模型详情含 v1", r.status_code == 200 and r.json()["model"]["current_version"] == 1)
    r = s.put(f"{BASE}/admin/api/models/{model_id}", json={"max_tokens": 300})
    check("修改模型 → v2", r.status_code == 200 and r.json().get("version") == 2)
    r = s.post(f"{BASE}/admin/api/models/{model_id}/publish", json={"visible_b": True, "visible_c": False})
    check("发布到 B", r.status_code == 200)
    detail = s.get(f"{BASE}/admin/api/models/{model_id}").json()["model"]
    check("发布状态生效", detail["status"] == "published" and detail["visible_b"] == 1 and detail["visible_c"] == 0)
    r = s.post(f"{BASE}/admin/api/models/{model_id}/rollback", json={"version": 1})
    check("回滚到 v1", r.status_code == 200 and r.json().get("version") == 4)
    detail = s.get(f"{BASE}/admin/api/models/{model_id}").json()["model"]
    check("回滚后 max_tokens=256", detail["max_tokens"] == 256)
    r = s.post(f"{BASE}/admin/api/models/{model_id}/disable")
    check("下线", r.status_code == 200)

    print("== 辅助 AI ==")
    r = s.get(f"{BASE}/admin/api/assistant/config")
    cfg = r.json()["config"]
    check("读辅助 AI 配置", r.status_code == 200 and "allowed_actions" in cfg)
    r = s.post(f"{BASE}/admin/api/assistant/disable")
    check("停用辅助 AI", r.status_code == 200)
    r = s.get(f"{BASE}/admin/api/assistant/config")
    check("停用生效", r.json()["config"]["enabled"] == 0)
    r = s.post(f"{BASE}/admin/api/assistant/enable")
    check("重新启用", r.status_code == 200 and s.get(f"{BASE}/admin/api/assistant/config").json()["config"]["enabled"] == 1)

    print("== 审计 ==")
    r = s.get(f"{BASE}/admin/api/audit")
    actions = [item["action"] for item in r.json()["items"]]
    check("有审计记录", any(a.startswith("model.") for a in actions), f"共 {len(actions)} 条")

    print("== 鉴权 ==")
    bad = requests.get(f"{BASE}/admin/api/models")
    check("未登录访问被拒", bad.status_code == 401)

    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
