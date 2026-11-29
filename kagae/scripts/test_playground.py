"""验证管理台对话调试与 Token 偏置接口。"""
import re
from pathlib import Path

import requests

MAIN = "https://kagae.hopzz.top"
pw = re.search(r"密码：(\S+)", Path("/opt/kagae/INITIAL_ADMIN.txt").read_text(encoding="utf-8")).group(1)
s = requests.Session()
s.headers["Origin"] = MAIN
s.post(MAIN + "/admin/api/login", json={"username": "admin", "password": pw})

models = s.get(MAIN + "/admin/api/models").json()["items"]
model = next(m for m in models if m["name"] == "kagae-0145")
print("model id:", model["id"])

r = s.post(MAIN + f"/admin/api/models/{model['id']}/logit-bias", json={"logit_bias": {"1234": 50, "5678": -30, "bad": 5, "999": 200}})
print("save bias:", r.status_code, r.text[:160])

detail = s.get(MAIN + f"/admin/api/models/{model['id']}").json()["model"]
print("stored logit_bias:", detail.get("logit_bias"), "version:", detail.get("current_version"))

r = s.post(MAIN + "/admin/api/playground/chat", json={
    "model_id": model["id"],
    "messages": [{"role": "user", "content": "你好"}],
    "logit_bias": {"1234": 50},
    "temperature": 0.7,
    "top_p": 1,
    "max_tokens": 128,
})
print("playground:", r.status_code, r.text[:200])
