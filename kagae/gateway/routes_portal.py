"""B 开放平台门户：SSO 登录、门户 API、Key/用量/账单。"""
from __future__ import annotations

import secrets
import urllib.parse

from flask import Blueprint, g, jsonify, make_response, redirect, render_template, request

from shared import config, db, utils

from . import helpers as hp

bp = Blueprint("portal", __name__)

STATE_COOKIE = "kagae_b_state"
NEXT_COOKIE = "kagae_b_next"


# ---------------------------------------------------------------- SSO

@bp.get("/sso/login")
def sso_login():
    next_path = request.args.get("next", "/api")
    if not next_path.startswith("/"):
        next_path = "/api"
    state = secrets.token_urlsafe(16)
    params = {
        "client_id": "kagae-b",
        "redirect_uri": config.SITE_MAIN + "/sso/callback",
        "state": state,
    }
    url = config.SITE_ACCT + "/sso/authorize?" + urllib.parse.urlencode(params)
    resp = make_response(redirect(url))
    resp.set_cookie(STATE_COOKIE, state, max_age=600, httponly=True, secure=config.COOKIE_SECURE,
                    samesite="Lax", path="/")
    resp.set_cookie(NEXT_COOKIE, next_path, max_age=600, httponly=True, secure=config.COOKIE_SECURE,
                    samesite="Lax", path="/")
    return resp


@bp.get("/sso/callback")
def sso_callback():
    code = request.args.get("code", "")
    state = request.args.get("state", "")
    expected = request.cookies.get(STATE_COOKIE, "")
    if not code or not expected or state != expected:
        return utils.error("授权校验失败，请重新登录", 400)
    try:
        resp = hp_api_token(code)
    except Exception as err:
        return utils.error("换取令牌失败：" + str(err)[:120], 400)

    token = resp.get("access_token", "")
    if not token:
        return utils.error("没有拿到 access_token", 400)
    next_path = request.cookies.get(NEXT_COOKIE, "/api")
    result = make_response(redirect(next_path if next_path.startswith("/") else "/api"))
    hp.set_portal_cookie(result, token)
    result.delete_cookie(STATE_COOKIE, path="/")
    result.delete_cookie(NEXT_COOKIE, path="/")
    return result


def hp_api_token(code: str) -> dict:
    import requests

    resp = requests.post(config.SITE_ACCT + "/sso/token", json={"code": code, "client_id": "kagae-b"}, timeout=8)
    if resp.status_code != 200:
        raise RuntimeError("HTTP " + str(resp.status_code))
    return resp.json()


# ---------------------------------------------------------------- 页面

@bp.get("/api")
def portal_page():
    account = hp.current_account()
    if not account:
        return redirect("/sso/login?next=/api")
    return render_template("portal.html", account=account)


# ---------------------------------------------------------------- 门户 API

@bp.get("/api/me")
@hp.require_portal
def api_me():
    account = g.account
    developer = hp.developer_for(account)
    plan = hp.current_plan(developer["id"])
    return jsonify({"ok": True, "account": {
        "id": account["id"], "username": account["username"],
        "display_name": account.get("display_name") or account["username"],
    }, "developer": {"id": developer["id"], "status": developer["status"]}, "plan": plan})


@bp.get("/api/models")
@hp.require_portal
def api_models():
    data = hp.admin_models("b")
    return jsonify({"ok": True, "items": data.get("items", [])})


@bp.get("/api/docs")
@hp.require_portal
def api_docs():
    data = hp.admin_models("b")
    models = [{"name": m["name"], "display_name": m["display_name"]} for m in data.get("items", [])]
    return jsonify({
        "ok": True,
        "base_url": config.SITE_MAIN + "/v1",
        "auth": "Authorization: Bearer <API Key>",
        "models": models,
        "example": {
            "endpoint": "POST /v1/chat/completions",
            "body": {"model": models[0]["name"] if models else "kagae-0145",
                     "messages": [{"role": "user", "content": "你好"}]},
        },
    })


@bp.get("/api/keys")
@hp.require_portal
def api_keys():
    dev = hp.developer_for(g.account)
    rows = db.fetch_all(hp.conn(), "SELECT * FROM api_keys WHERE developer_id = ? ORDER BY id DESC", (dev["id"],))
    return jsonify({"ok": True, "items": [hp.public_key(dict(r)) for r in rows]})


@bp.post("/api/keys")
@hp.require_portal
def api_key_create():
    body = utils.json_body()
    name = utils.clean_text(body.get("name"), 60) or "default"
    dev = hp.developer_for(g.account)
    raw, row = hp.issue_key(dev, name)
    return jsonify({"ok": True, "id": row["id"], "token": raw, "name": row["name"],
                    "message": "明文只显示这一次，请立即保存"})


@bp.delete("/api/keys/<int:key_id>")
@hp.require_portal
def api_key_delete(key_id: int):
    dev = hp.developer_for(g.account)
    db.execute(hp.conn(),
               "UPDATE api_keys SET status='revoked', revoked_at=? WHERE id=? AND developer_id=?",
               (hp.fmt(hp.now()), key_id, dev["id"]))
    return jsonify({"ok": True, "message": "已吊销，立即失效"})


@bp.get("/api/usage")
@hp.require_portal
def api_usage():
    dev = hp.developer_for(g.account)
    rows = db.fetch_all(
        hp.conn(),
        "SELECT date, model_name, SUM(request_count) AS requests, SUM(input_tokens) AS input_tokens,"
        " SUM(output_tokens) AS output_tokens, SUM(blocked_count) AS blocked"
        " FROM usage_daily WHERE developer_id = ? GROUP BY date, model_name ORDER BY date DESC LIMIT 60",
        (dev["id"],),
    )
    totals = db.fetch_one(
        hp.conn(),
        "SELECT COALESCE(SUM(request_count),0) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,"
        " COALESCE(SUM(output_tokens),0) AS output_tokens FROM usage_daily WHERE developer_id = ?",
        (dev["id"],),
    )
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "totals": dict(totals)})


@bp.get("/api/plans")
@hp.require_portal
def api_plans():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM plans WHERE enabled = 1 ORDER BY price_cents")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.get("/api/billing/balance")
@hp.require_portal
def api_balance():
    dev = hp.developer_for(g.account)
    return jsonify({"ok": True, "balance_cents": hp.balance_of(dev["id"]), "currency": "CNY"})


@bp.get("/api/billing/transactions")
@hp.require_portal
def api_transactions():
    dev = hp.developer_for(g.account)
    rows = db.fetch_all(hp.conn(),
                        "SELECT * FROM balance_transactions WHERE developer_id = ? ORDER BY id DESC LIMIT 100",
                        (dev["id"],))
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/api/orders")
@hp.require_portal
def api_order_create():
    body = utils.json_body()
    plan_id = int(body.get("plan_id") or 0)
    c = hp.conn()
    plan = db.fetch_one(c, "SELECT * FROM plans WHERE id = ? AND enabled = 1", (plan_id,))
    if not plan:
        return utils.error("套餐不存在", 404)
    dev = hp.developer_for(g.account)
    db.execute(c, "INSERT INTO orders(developer_id, plan_id, amount_cents, currency) VALUES (?,?,?,?)",
               (dev["id"], plan_id, plan["price_cents"], plan["currency"]))
    order = db.fetch_one(c, "SELECT * FROM orders WHERE developer_id = ? ORDER BY id DESC LIMIT 1", (dev["id"],))
    return jsonify({"ok": True, "order_id": order["id"], "amount_cents": order["amount_cents"],
                    "pay_url": "", "message": "支付通道待接入，订单已创建"})


@bp.get("/api/orders")
@hp.require_portal
def api_orders():
    dev = hp.developer_for(g.account)
    rows = db.fetch_all(hp.conn(), "SELECT * FROM orders WHERE developer_id = ? ORDER BY id DESC LIMIT 50",
                        (dev["id"],))
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})
