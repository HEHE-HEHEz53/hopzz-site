"""B 开放平台计费：一人付（opcpay）套餐、权益、购买与核销。"""
from __future__ import annotations

from flask import Blueprint, g, jsonify, redirect, request

from shared import config, db, opcpay_client as opc
from shared import utils

from . import helpers as hp
from . import pipeline

bp = Blueprint("billing", __name__)

MIN_SKU_FALLBACK = ""


def _user_id(developer_id: int) -> str:
    """稳定业务用户 ID（服务端生成，不接受客户端指定）。"""
    return "kagae-dev-" + str(int(developer_id))


def _sku_options(product: dict) -> list[dict]:
    options = product.get("charging_options") or []
    return [o for o in options if o.get("sku_id")]


def _pick_sku(product: dict, sku_id: str = "") -> dict | None:
    options = _sku_options(product)
    if not options:
        return None
    if sku_id:
        return next((o for o in options if o["sku_id"] == sku_id), None)
    return min(options, key=lambda o: float(o.get("price") or 0))


def _store_order(dev_id: int, sku: dict, order_id: int | None = None) -> dict:
    c = hp.conn()
    cents = int(round(float(sku.get("price") or 0) * 100))
    if order_id is None:
        key = "kagae-topup-%d-%s" % (dev_id, sku["sku_id"])
        row = db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE developer_id = ? AND sku_id = ? AND status IN ('CREATED','READY')"
                              " ORDER BY id DESC LIMIT 1", (dev_id, sku["sku_id"]))
        if row:
            return dict(row)
        db.execute(c,
                   "INSERT INTO opcpay_orders(developer_id, sku_id, display_name, amount_cents, idempotency_key)"
                   " VALUES (?,?,?,?,?)",
                   (dev_id, sku["sku_id"], sku.get("display_name"), cents, key))
        row = db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE idempotency_key = ?", (key,))
        return dict(row)
    return dict(db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE id = ?", (order_id,)))


def _purchase(dev_id: int, order: dict) -> dict:
    c = hp.conn()
    try:
        result = opc.purchase(
            _user_id(dev_id),
            order["idempotency_key"],
            order["sku_id"],
            callback_url=config.SITE_MAIN + "/api/billing/callback?order=" + str(order["id"]),
        )
    except opc.OpcpayError as err:
        db.execute(c, "UPDATE opcpay_orders SET status='ERROR', updated_at=? WHERE id=?",
                   (hp.fmt(hp.now()), order["id"]))
        raise
    db.execute(c,
               "UPDATE opcpay_orders SET pay_url=?, qr_url=?, status=?, updated_at=? WHERE id=?",
               (result.get("purchase_url") or "", result.get("purchase_qr_code") or "",
                str(result.get("status") or "READY"), hp.fmt(hp.now()), order["id"]))
    row = db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE id = ?", (order["id"],))
    return dict(row)


def _order_payload(order: dict) -> dict:
    return {
        "id": order["id"],
        "sku_id": order["sku_id"],
        "display_name": order["display_name"],
        "amount_cents": order["amount_cents"],
        "currency": order["currency"],
        "pay_url": order.get("pay_url") or "",
        "qr_url": order.get("qr_url") or "",
        "status": order["status"],
        "created_at": order["created_at"],
    }


# ---------------------------------------------------------------- 门户接口

@bp.get("/api/billing/product")
@hp.require_portal
def api_product():
    dev = hp.developer_for(g.account)
    try:
        product = opc.product()
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    points = {}
    try:
        points = opc.access(_user_id(dev["id"]), 1)
    except opc.OpcpayError:
        points = {}
    return jsonify({"ok": True, "product": product, "options": _sku_options(product), "access": points,
                    "points_per_call": config.OPCPAY_POINTS_PER_CALL})


@bp.get("/api/billing/access")
@hp.require_portal
def api_access():
    dev = hp.developer_for(g.account)
    try:
        data = opc.access(_user_id(dev["id"]), 1)
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    return jsonify({"ok": True, "access": data})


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


@bp.get("/api/billing/order/<int:order_id>")
@hp.require_portal
def api_order_status(order_id: int):
    dev = hp.developer_for(g.account)
    c = hp.conn()
    order = db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE id = ? AND developer_id = ?", (order_id, dev["id"]))
    if not order:
        return utils.error("订单不存在", 404)
    try:
        result = opc.transaction_query(_user_id(dev["id"]), order["idempotency_key"])
    except opc.OpcpayError as err:
        return jsonify({"ok": False, "error": str(err)}), 502
    status = str(result.get("status") or "UNKNOWN")
    if status in ("PAID", "PENDING", "REFUNDED", "UNKNOWN"):
        db.execute(c, "UPDATE opcpay_orders SET status=?, updated_at=? WHERE id=?",
                   (status, hp.fmt(hp.now()), order_id))
    return jsonify({"ok": True, "status": status, "checked_at": result.get("checked_at"),
                    "order": _order_payload(dict(db.fetch_one(c, "SELECT * FROM opcpay_orders WHERE id=?", (order_id,))))})


@bp.get("/api/billing/callback")
def api_callback():
    """支付宝回跳：只回到门户，不当作付款成功依据。"""
    return redirect("/api#billing")


# ---------------------------------------------------------------- 网关守卫与核销

def purchase_link(dev_id: int) -> dict:
    """额度不足时给一个购买入口（不存在才创建）。"""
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
    """付费守卫：返回 (是否允许, access 结果)。"""
    try:
        access = opc.access(_user_id(dev_id), 1)
    except opc.OpcpayError:
        return False, {}
    granted = bool(access.get("access_granted")) or access.get("decision") == "ALLOW"
    return granted, access


def charge(dev_id: int, request_id: str, model_name: str, idempotency_key: str = "") -> tuple[bool, str]:
    """核销一次请求。返回 (是否确认, 状态)。只有 SUCCEEDED 才算确认。"""
    c = hp.conn()
    amount = max(1, config.OPCPAY_POINTS_PER_CALL)
    key = idempotency_key or ("req-" + request_id)
    existing = db.fetch_one(c, "SELECT * FROM opcpay_consumes WHERE idempotency_key = ?", (key,))
    if existing and existing["status"] == "SUCCEEDED":
        return True, "SUCCEEDED"
    if not existing:
        db.execute(c,
                   "INSERT OR IGNORE INTO opcpay_consumes(developer_id, idempotency_key, amount, reason, request_id)"
                   " VALUES (?,?,?,?,?)",
                   (dev_id, key, amount, model_name[:200], request_id))
    try:
        result = opc.consume(_user_id(dev_id), key, amount, "kagae api " + model_name)
    except opc.OpcpayError:
        return False, "UNKNOWN"
    status = str(result.get("status") or "")
    if opc.consume_confirmed(result):
        db.execute(c, "UPDATE opcpay_consumes SET status='SUCCEEDED', confirmed_at=? WHERE idempotency_key=?",
                   (hp.fmt(hp.now()), key))
        return True, "SUCCEEDED"
    db.execute(c, "UPDATE opcpay_consumes SET status=? WHERE idempotency_key=?",
               (status or "PENDING", key))
    return False, status or "PENDING"
