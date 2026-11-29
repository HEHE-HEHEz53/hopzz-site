"""验证：每次购买生成新链接；过期链接显示已失效；旧链接仍在列表。"""
import re
import sqlite3
import uuid
from pathlib import Path

import requests

ACCT = "https://acct.hopzz.top"
MAIN = "https://kagae.hopzz.top"
MAIL = Path("/opt/kagae/logs/mail.log")
DB = "/opt/kagae/data/gateway.db"

suffix = uuid.uuid4().hex[:8]
username = "ord" + suffix
email = username + "@example.com"
password = "Ord1pass" + suffix[:4]

s = requests.Session()
s.headers["Origin"] = ACCT
r = s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
data = r.json()
token_link = data.get("dev_link", "")
if token_link:
    tok = re.search(r"token=([^&]+)", token_link).group(1)
    s.post(ACCT + "/api/email/verify-token", json={"token": tok, "purpose": "register"})
else:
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


product = s.get(MAIN + "/api/billing/product").json()
sku = product["options"][0]["sku_id"]

o1 = s.post(MAIN + "/api/billing/purchase", json={"sku_id": sku}).json()["order"]
o2 = s.post(MAIN + "/api/billing/purchase", json={"sku_id": sku}).json()["order"]
check("两次购买订单不同", o1["id"] != o2["id"], f"{o1['id']} vs {o2['id']}")
check("两次购买链接不同", o1["pay_url"] != o2["pay_url"])
check("订单带过期时间", bool(o2.get("expire_at")), f"→ {o2.get('expire_at')}")

orders = s.get(MAIN + "/api/billing/orders").json()["items"]
ids = [o["id"] for o in orders]
check("订单列表含两笔", o1["id"] in ids and o2["id"] in ids, f"{len(orders)} 笔")

# 把第一笔改成已过期
conn = sqlite3.connect(DB)
conn.execute("UPDATE opcpay_orders SET expire_at='2000-01-01 00:00:00' WHERE id=?", (o1["id"],))
conn.commit()
conn.close()

orders = s.get(MAIN + "/api/billing/orders").json()["items"]
first = next(o for o in orders if o["id"] == o1["id"])
second = next(o for o in orders if o["id"] == o2["id"])
check("过期订单显示 EXPIRED", first["status"] == "EXPIRED", f"→ {first['status']}")
check("未过期订单仍待支付", second["status"] in ("READY", "PENDING", "CREATED"), f"→ {second['status']}")

page = s.get(MAIN + o1["checkout_url"]).text
check("过期收银台显示已失效", "已失效" in page)
check("过期收银台不给付款按钮", "用支付宝付款" not in page)

page2 = s.get(MAIN + o2["checkout_url"]).text
check("有效订单收银台有付款按钮", "用支付宝付款" in page2)

print(f"\n结果：通过 {ok}，失败 {bad}")
