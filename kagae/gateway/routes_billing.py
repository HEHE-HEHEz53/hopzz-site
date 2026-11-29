"""额度体系：一人付（服务端）购买 → 兑换成额度（元）→ 按 token 用量扣额度。

兑换规则：1 元 = 10,000,000 tokens；一人付积分 1 点 = 1 元额度。
对外只展示「额度（元）」和「tokens」，不展示积分。
"""
from __future__ import annotations

import io

from flask import Blueprint, g, jsonify, redirect, render_template, request

from shared import config, db, opcpay_client as opc, utils

from . import helpers as hp
from . import pipeline

bp = Blueprint("billing", __name__)

TOKENS_PER_YUAN = config.OPCPAY_TOKENS_PER_YUAN
YUAN_PER_POINT = 1


def _user_id(developer_id: int) -> str:
    return "kagae-dev-" + str(int(developer_id))


def _sku_options(product: dict) -> list[dict]:
    return [o for o in (product.get("charging_options") or []) if o.get("sku_id")]


def _pick_sku(product: dict, sku_id: str = "") -> dict | None:
    options = _sku_options(product)
    if not options:
        return None
    if sku_id:
        found = next((o for o in options if o["sku_id"] == sku_id), None)
        if found:
            return found
    return min(options, key=lambda o: float(o.get("price") or 0))


def _access(dev_id: int) -> dict:
    try:
        data = opc.access(_user_id(dev_id), 1)
    except opc.OpcpayError:
        return {}
    remaining = data.get("remaining")
    yuan = float(remaining) * YUAN_PER_POINT if isinstance(remaining, (int, float)) else 0.0
    granted = bool(data.get("access_granted")) or data.get("decision") == "ALLOW"
    return {
        "quota_yuan": round(yuan, 2),
        "quota_tokens": int(yuan * TOKENS_PER_YUAN),
        "granted": granted,
        "as_of_time": data.get("as_of_time"),
    }


def _order_row(order_id: int) -> dict | None:
    row = db.fetch_one(hp.conn(), "SELECT * FROM opcpay_orders WHERE id = ?", (order_id,))
    return dict(row) if row else None


def _is_expired(order: dict) -> bool:
    expire_at = order.get("expire_at")
    if not expire_at:
        return False
    try:
        from datetime import datetime as _dt

        return _dt.strptime(str(expire_at)[:19], "%Y-%m-%d %H:%M:%S") < _dt.now()
    except ValueError:
        return False


def _effective_status(order: dict) -> str:
    status = order.get("status") or "CREATED"
    if status in ("CREATED", "READY", "PENDING", "UNKNOWN") and _is_expired(order):
        return "EXPIRED"
    return status


def _order_payload(order: dict) -> dict:
    status = _effective_status(order)
    return {
        "id": order["id"],
        "sku_id": order["sku_id"],
        "display_name": order.get("display_name") or "",
        "amount_cents": order.get("amount_cents") or 0,
        "amount_yuan": round((order.get("amount_cents") or 0) / 100, 2),
        "currency": order.get("currency") or "CNY",
        "status": status,
        "expired": status == "EXPIRED",
        "expire_at": order.get("expire_at") or "",
        "pay_url": order.get("pay_url") or "",
        "qr_url": order.get("qr_url") or "",
        "checkout_url": "/api/checkout?order=" + str(order["id"]),
        "created_at": order.get("created_at"),
    }


def _store_order(dev_id: int, sku: dict) -> dict:
    """每次购买都生成新订单/新支付链接，不复用旧单。"""
    import uuid as _uuid

    c = hp.conn()
    key = "kagae-topup-%d-%s-%s" % (dev_id, sku["sku_id"], _uuid.uuid4().hex[:12])
    cents = int(round(float(sku.get("price") or 0) * 100))
    db.execute(c,
               "INSERT INTO opcpay_orders(developer_id, sku_id, display_name, amount_cents, idempotency_key)"
               " VALUES (?,?,?,?,?)",
               (dev_id, sku["sku_id"], sku.get("display_name"), cents, key))
    return dict(db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE idempotency_key = ?", (key,)))


def _purchase(dev_id: int, order: dict) -> dict:
    c = hp.conn()
    if order.get("pay_url"):
        return order
    try:
        result = opc.purchase(
            _user_id(dev_id),
            order["idempotency_key"],
            order["sku_id"],
            callback_url=config.SITE_MAIN + "/api/checkout?order=" + str(order["id"]),
        )
    except opc.OpcpayError:
        db.execute(c, "UPDATE opcpay_orders SET status='ERROR', updated_at=? WHERE id=?",
                   (hp.fmt(hp.now()), order["id"]))
        db.execute(c, "SELECT 1")
        raise
    db.execute(c,
               "UPDATE opcpay_orders SET pay_url=?, qr_url=?, status=?, expire_at=?, updated_at=? WHERE id=?",
               (result.get("purchase_url") or "", result.get("purchase_qr_code") or "",
                str(result.get("status") or "READY"), result.get("expire_time") or None,
                hp.fmt(hp.now()), order["id"]))
    return dict(db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE id = ?", (order["id"],)))


# ---------------------------------------------------------------- 门户：额度与订单

@bp.get("/api/billing/summary")
@hp.require_portal
def api_summary():
    dev = hp.developer_for(g.account)
    c = hp.conn()
    usage = db.fetch_one(
        c,
        "SELECT COALESCE(SUM(request_count),0) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,"
        " COALESCE(SUM(output_tokens),0) AS output_tokens, COALESCE(SUM(blocked_count),0) AS blocked"
        " FROM usage_daily WHERE developer_id = ?",
        (dev["id"],),
    )
    month = hp.now().strftime("%Y-%m")
    month_usage = db.fetch_one(
        c,
        "SELECT COALESCE(SUM(request_count),0) AS requests,"
        " COALESCE(SUM(input_tokens + output_tokens),0) AS tokens"
        " FROM usage_daily WHERE developer_id = ? AND date LIKE ?",
        (dev["id"], month + "%"),
    )
    return jsonify({
        "ok": True,
        "quota": _access(dev["id"]),
        "tokens_per_yuan": TOKENS_PER_YUAN,
        "usage": {
            "requests": usage["requests"],
            "tokens": int(usage["input_tokens"] or 0) + int(usage["output_tokens"] or 0),
            "blocked": usage["blocked"],
            "month_requests": month_usage["requests"],
            "month_tokens": month_usage["tokens"],
        },
    })


@bp.get("/api/billing/product")
@hp.require_portal
def api_product():
    try:
        product = opc.product()
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    dev = hp.developer_for(g.account)
    options = _sku_options(product)
    for o in options:
        try:
            o["quota_yuan"] = float(o.get("price") or 0) * YUAN_PER_POINT
        except (TypeError, ValueError):
            o["quota_yuan"] = 0
    return jsonify({"ok": True, "options": options, "quota": _access(dev["id"]),
                    "tokens_per_yuan": TOKENS_PER_YUAN})


@bp.post("/api/billing/purchase")
@hp.require_portal
def api_purchase():
    body = utils.json_body()
    dev = hp.developer_for(g.account)
    try:
        product = opc.product()
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    sku = _pick_sku(product, str(body.get("sku_id") or ""))
    if not sku:
        return utils.error("套餐不存在", 404)
    order = _store_order(dev["id"], sku)
    try:
        order = _purchase(dev["id"], order)
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    return jsonify({"ok": True, "order": _order_payload(order)})


@bp.get("/api/billing/orders")
@hp.require_portal
def api_orders():
    dev = hp.developer_for(g.account)
    rows = db.fetch_all(hp.conn(),
                        "SELECT * FROM opcpay_orders WHERE developer_id = ? ORDER BY id DESC LIMIT 50",
                        (dev["id"],))
    return jsonify({"ok": True, "items": [_order_payload(dict(r)) for r in rows]})


@bp.get("/api/billing/order/<int:order_id>")
@hp.require_portal
def api_order_status(order_id: int):
    dev = hp.developer_for(g.account)
    order = _order_row(order_id)
    if not order or order["developer_id"] != dev["id"]:
        return utils.error("订单不存在", 404)
    try:
        result = opc.transaction_query(_user_id(dev["id"]), order["idempotency_key"])
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    status = str(result.get("status") or "UNKNOWN")
    if status in ("PAID", "PENDING", "REFUNDED", "UNKNOWN"):
        db.execute(hp.conn(), "UPDATE opcpay_orders SET status=?, updated_at=? WHERE id=?",
                   (status, hp.fmt(hp.now()), order_id))
    updated = _order_row(order_id)
    payload = _order_payload(updated)
    return jsonify({"ok": True, "status": payload["status"], "checked_at": result.get("checked_at"),
                    "order": payload, "quota": _access(dev["id"])})


@bp.get("/api/billing/qr/<int:order_id>.svg")
@hp.require_portal
def api_order_qr(order_id: int):
    from flask import Response

    dev = hp.developer_for(g.account)
    order = _order_row(order_id)
    if not order or order["developer_id"] != dev["id"]:
        return utils.error("订单不存在", 404)
    target = order.get("pay_url") or order.get("qr_url") or ""
    if not target:
        return utils.error("订单还没有支付链接", 409)
    try:
        import qrcode
        import qrcode.image.svg

        img = qrcode.make(target, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
        buf = io.BytesIO()
        img.save(buf)
        return Response(buf.getvalue(), mimetype="image/svg+xml",
                        headers={"Cache-Control": "no-store"})
    except Exception as err:
        return utils.error("二维码生成失败：" + str(err)[:100], 500)


@bp.get("/api/billing/callback")
def api_callback():
    order_id = request.args.get("order", "")
    return redirect("/api/checkout?order=" + str(order_id) if order_id else "/api#billing")


# ---------------------------------------------------------------- 收银台页面

@bp.get("/api/checkout")
@hp.require_portal
def page_checkout():
    order_id = request.args.get("order", type=int)
    dev = hp.developer_for(g.account)
    order = _order_row(order_id) if order_id else None
    if not order or order["developer_id"] != dev["id"]:
        return redirect("/api")
    if not order.get("pay_url"):
        try:
            order = _purchase(dev["id"], order)
        except opc.OpcpayError:
            pass
    return render_template("checkout.html", order=_order_payload(order))


# ---------------------------------------------------------------- 网关守卫与用量

def _ensure_points_row(dev_id: int) -> dict:
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM opcpay_points WHERE developer_id = ?", (dev_id,))
    if not row:
        db.execute(c, "INSERT OR IGNORE INTO opcpay_points(developer_id) VALUES (?)", (dev_id,))
        row = db.fetch_one(c, "SELECT * FROM opcpay_points WHERE developer_id = ?", (dev_id,))
    return dict(row)


def purchase_link(dev_id: int) -> dict:
    try:
        product = opc.product()
        sku = _pick_sku(product)
        if not sku:
            return {}
        order = _store_order(dev_id, sku)
        order = _purchase(dev_id, order)
        return _order_payload(order)
    except Exception:
        return {}


def gate(dev_id: int) -> tuple[bool, dict]:
    quota = _access(dev_id)
    return bool(quota.get("granted")), quota


def record_usage(dev_id: int, tokens: int, request_id: str = "", model_name: str = "") -> dict:
    """把本次 token 累进额度池；每满 1 元（1000 万 tokens）核销 1 点。"""
    if tokens <= 0:
        return {}
    row = _ensure_points_row(dev_id)
    buffer = int(row.get("token_buffer") or 0) + int(tokens)
    block = int(row.get("block_index") or 0)
    points = buffer // TOKENS_PER_YUAN
    status = "BUFFERED"
    if points > 0:
        block += 1
        key = "kagae-tokens-%d-%d" % (dev_id, block)
        try:
            result = opc.consume(_user_id(dev_id), key, points, "kagae tokens")
            if opc.consume_confirmed(result):
                buffer -= points * TOKENS_PER_YUAN
                status = "SUCCEEDED"
            else:
                status = str(result.get("status") or "PENDING")
                block -= 1
        except opc.OpcpayError:
            block -= 1
            status = "UNKNOWN"
    db.execute(hp.conn(),
               "UPDATE opcpay_points SET token_buffer=?, block_index=?, updated_at=? WHERE developer_id=?",
               (buffer, block, hp.fmt(hp.now()), dev_id))
    return {"status": status, "buffer": buffer}
