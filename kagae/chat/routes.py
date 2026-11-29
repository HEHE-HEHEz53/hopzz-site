"""C 聊天站：SSO 页面 + 对话 API + 公告/私信。"""
from __future__ import annotations

from flask import Blueprint, g, jsonify, make_response, redirect, render_template, request

from shared import config, db

from . import helpers as ch

bp = Blueprint("chat", __name__)

MAX_MESSAGES = 30


def _models() -> list[dict]:
    data = ch.internal(config.URL_ADMIN, "/internal/models", {"target": "c"}) or {}
    items = data.get("items", [])
    return [{"name": m["name"], "display_name": m["display_name"]} for m in items]


@bp.get("/")
def page():
    if not ch.account():
        return redirect("/chat/sso/login?next=/chat/")
    return render_template("chat.html")


@bp.get("/sso/login")
def sso_login():
    url, state = ch.sso_authorize_url()
    resp = make_response(redirect(url))
    resp.set_cookie(ch.STATE_COOKIE, state, max_age=600, httponly=True,
                    secure=config.COOKIE_SECURE, samesite="Lax", path="/")
    return resp


@bp.get("/sso/callback")
def sso_callback():
    code = request.args.get("code", "")
    state = request.args.get("state", "")
    expected = request.cookies.get(ch.STATE_COOKIE, "")
    if not code or not expected or state != expected:
        return jsonify({"ok": False, "error": "授权校验失败，请重新登录"}), 400
    try:
        data = ch.exchange_code(code)
    except Exception:
        return jsonify({"ok": False, "error": "换取令牌失败"}), 400
    token = data.get("access_token", "")
    if not token:
        return jsonify({"ok": False, "error": "没有拿到令牌"}), 400
    resp = make_response(redirect("/chat/"))
    ch.set_chat_cookie(resp, token)
    resp.delete_cookie(ch.STATE_COOKIE, path="/")
    return resp


@bp.get("/api/me")
@ch.require_chat
def api_me():
    acc = g.account
    return jsonify({"ok": True, "account": {
        "id": acc["id"], "username": acc["username"],
        "display_name": acc.get("display_name") or acc["username"],
    }})


@bp.get("/api/models")
@ch.require_chat
def api_models():
    return jsonify({"ok": True, "items": _models()})


@bp.post("/api/chat")
@ch.require_chat
def api_chat():
    # 封禁即时生效：每次对话都校验一次账户状态（本机内部调用，开销很小）
    live = ch.internal(config.URL_ACCT, "/internal/account/" + str(g.account["id"])) or {}
    status = (live.get("account") or {}).get("status")
    if status != "active":
        return jsonify({"ok": False, "error": "账户受限", "banned": True}), 403

    body = request.get_json(silent=True) or {}
    model = str(body.get("model") or "")
    message = str(body.get("message") or "").strip()
    history = body.get("history") or []
    if not message:
        return jsonify({"ok": False, "error": "消息不能为空"}), 400
    if len(message) > 4000:
        return jsonify({"ok": False, "error": "消息太长（上限 4000 字）"}), 400
    if not model:
        models = _models()
        if not models:
            return jsonify({"ok": False, "error": "还没有可用模型"}), 404
        model = models[0]["name"]

    messages = []
    if isinstance(history, list):
        for item in history[-MAX_MESSAGES:]:
            role = item.get("role")
            content = str(item.get("content") or "")[:4000]
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": message})

    result = ch.internal(config.URL_GATEWAY, "/internal/chat", payload={
        "account_id": g.account["id"], "model": model, "messages": messages,
    })
    if not result or not result.get("ok"):
        return jsonify({"ok": False, "error": (result or {}).get("error") or "对话服务暂时不可用"}), 502

    return jsonify({
        "ok": True,
        "reply": result.get("reply"),
        "source": result.get("source"),
        "blocked": bool(result.get("blocked")),
        "request_id": result.get("request_id"),
        "model": model,
    })


@bp.get("/api/announcements")
@ch.require_chat
def api_announcements():
    data = ch.internal(config.URL_ACCT, "/internal/announcements") or {}
    return jsonify({"ok": True, "items": data.get("items", [])})


@bp.get("/api/messages")
@ch.require_chat
def api_messages():
    data = ch.internal(config.URL_ACCT, "/internal/messages", {"account_id": g.account["id"]}) or {}
    return jsonify({"ok": True, "items": data.get("items", [])})


@bp.post("/api/messages/<int:message_id>/read")
@ch.require_chat
def api_message_read(message_id: int):
    ch.internal(config.URL_ACCT, f"/internal/messages/{message_id}/read", payload={})
    return jsonify({"ok": True})


@bp.get("/api/health")
def api_health():
    return jsonify({"ok": True, "service": "chat"})
