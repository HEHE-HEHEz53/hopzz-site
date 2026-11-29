"""验证额度体系与一人付：summary / product / purchase / 收银台 / 二维码 / 订单列表。"""
import json
import re
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")

suffix = uuid.uuid4().hex[:8]
username = "pay" + suffix
email = username + "@example.com"
password = "Pay1pass" + suffix[:4]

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
s.get(MAIN + "/api", allow_redirects=True)

ok = 0
bad = 0


def check(name, cond, extra=""):
    global ok, bad
    if cond:
        ok += 1
        print(f"  [OK]   {name} {extra}")
    else:
        bad += 1
        print(f"  [FAIL] {name} {extra}")


r = s.get(MAIN + "/api/billing/summary")
data = r.json()
quota = data.get("quota", {})
usage = data.get("usage", {})
check("summary 200", r.status_code == 200 and data.get("ok") is True, f"→ {r.text[:120]}")
check("额度 = 元", "quota_yuan" in quota, f"→ {json.dumps(quota, ensure_ascii=False)[:100]}")
check("元 = 1000 万 tokens", quota.get("quota_tokens") == int(quota.get("quota_yuan", 0) * 10000000))
check("有用量字段", "requests" in usage and "tokens" in usage)

r = s.get(MAIN + "/api/billing/product")
data = r.json()
options = data.get("options") or []
check("product 200", r.status_code == 200 and len(options) > 0, f"{len(options)} 个")
check("套餐带额度（元）", options and "quota_yuan" in options[0])

r = s.post(MAIN + "/api/billing/purchase", json={"sku_id": options[0]["sku_id"]})
order = r.json().get("order", {})
check("创建订单", r.status_code == 200 and bool(order.get("checkout_url")), f"→ {r.text[:120]}")
check("订单金额（元）", order.get("amount_yuan") == float(options[0].get("price", 0)))

r = s.get(MAIN + order.get("checkout_url", "/api"))
check("收银台页面", r.status_code == 200 and "支付宝" in r.text, f"status={r.status_code}")

r = s.get(MAIN + "/api/billing/qr/" + str(order.get("id")) + ".svg")
check("二维码 SVG", r.status_code == 200 and "image/svg" in r.headers.get("Content-Type", ""))

r = s.get(MAIN + "/api/billing/orders")
items = r.json().get("items", [])
check("订单列表", r.status_code == 200 and any(i["id"] == order.get("id") for i in items), f"{len(items)} 条")

r = s.get(MAIN + "/api/billing/order/" + str(order.get("id")))
status = r.json().get("status")
check("订单状态查询", r.status_code == 200 and status in ("UNKNOWN", "PENDING", "PAID"), f"→ {status}")

print(f"\n结果：通过 {ok}，失败 {bad}")
