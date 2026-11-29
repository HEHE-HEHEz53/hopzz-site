"""清理冒烟测试留下的数据（走公网地址，避免本地 IP 限流）。"""
import re
from pathlib import Path

import requests

BASE = "https://kagae.hopzz.top"
pw = re.search(r"密码：(\S+)", Path("/opt/kagae/INITIAL_ADMIN.txt").read_text(encoding="utf-8")).group(1)
s = requests.Session()
r = s.post(BASE + "/admin/api/login", json={"username": "admin", "password": pw})
if r.status_code != 200:
    raise SystemExit("login failed: %s %s" % (r.status_code, r.text[:200]))

for m in s.get(BASE + "/admin/api/models").json()["items"]:
    if m["name"].startswith("kagae-9999"):
        s.post(BASE + "/admin/api/models/" + str(m["id"]) + "/disable")
        s.delete(BASE + "/admin/api/models/" + str(m["id"]))
        print("deleted model", m["id"], m["name"])

for p in s.get(BASE + "/admin/api/providers").json()["items"]:
    if p["provider_name"].startswith("smoke-"):
        s.delete(BASE + "/admin/api/providers/" + str(p["id"]))
        print("deleted provider", p["id"], p["provider_name"])

print("models now:", [m["name"] for m in s.get(BASE + "/admin/api/models").json()["items"]])
print("providers now:", [p["provider_name"] for p in s.get(BASE + "/admin/api/providers").json()["items"]])
