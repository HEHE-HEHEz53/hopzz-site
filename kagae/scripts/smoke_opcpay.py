"""验证一人付接入：product / access / purchase（不付款）/ 免费额度与付费守卫逻辑。"""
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


r = s.get(MAIN + "/api/billing/product")
data = r.json()
check("product 200", r.status_code == 200 and data.get("ok") is True, f"→ {r.text[:120]}")
options = data.get("options") or []
check("有套餐 SKU", len(options) > 0, f"{len(options)} 个")
check("套餐是积分型", options and options[0].get("quota_unit") == "POINT")

r = s.get(MAIN + "/api/billing/access")
access = r.json().get("access", {})
check("access 200", r.status_code == 200 and "access_granted" in access, f"→ {json.dumps(access, ensure_ascii=False)[:120]}")
check("无购买时不给权益", access.get("access_granted") is False)

r = s.post(MAIN + "/api/billing/purchase", json={"sku_id": options[0]["sku_id"] if options else ""})
order = r.json().get("order", {})
check("创建购买入口", r.status_code == 200 and bool(order.get("pay_url")), f"→ {r.text[:120]}")
check("有支付宝唤起链接", "alipay" in (order.get("pay_url") or "").lower())
check("有二维码/收银台链接", bool(order.get("qr_url")))

r = s.get(MAIN + f"/api/billing/order/{order.get('id')}")
status = r.json()
check("订单状态查询", r.status_code == 200 and status.get("status") in ("UNKNOWN", "PENDING", "PAID"), f"→ {status.get('status')}")

print(f"\n结果：通过 {ok}，失败 {bad}")
