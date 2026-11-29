"""chat 公共逻辑：SSO 会话与内部调用。"""
from __future__ import annotations

import secrets
import time
import urllib.parse
from functools import wraps

import requests
from flask import g, jsonify, redirect, request

from shared import config

COOKIE_CHAT = "kagae_chat_session"
STATE_COOKIE = "kagae_c_state"
_cache: dict[str, tuple[float, dict | None]] = {}


def internal(base: str, path: str, params: dict | None = None, payload: dict | None = None) -> dict | None:
    try:
        if payload is None:
            resp = requests.get(base + path, params=params or {},
                                headers={"X-Internal-Token": config.INTERNAL_TOKEN}, timeout=40)
        else:
            resp = requests.post(base + path, json=payload, params=params or {},
                                 headers={"X-Internal-Token": config.INTERNAL_TOKEN}, timeout=60)
        if resp.status_code != 200:
            return None
        return resp.json()
    except Exception:
        return None


def session_token() -> str:
    return request.cookies.get(COOKIE_CHAT, "")


def account() -> dict | None:
    token = session_token()
    if not token:
        return None
    hit = _cache.get(token)
    if hit and time.time() - hit[0] < 10:
        return hit[1]
    data = internal(config.URL_ACCT, "/internal/session/verify", {"token": token})
    value = (data or {}).get("account")
    _cache[token] = (time.time(), value)
    return value


def require_chat(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        acc = account()
        if not acc:
            if request.method == "GET":
                return redirect("/chat/sso/login?next=/chat/")
            return jsonify({"ok": False, "error": "未登录"}), 401
        if acc.get("status") != "active":
            return jsonify({"ok": False, "error": "账户受限", "banned": True}), 403
        g.account = acc
        return fn(*args, **kwargs)

    return wrapper


def set_chat_cookie(resp, token: str):
    resp.set_cookie(COOKIE_CHAT, token, max_age=7 * 24 * 3600, httponly=True,
                    secure=config.COOKIE_SECURE, samesite="Lax", path="/")
    return resp


def sso_authorize_url() -> tuple[str, str]:
    state = secrets.token_urlsafe(16)
    params = {
        "client_id": "kagae-c",
        "redirect_uri": config.SITE_MAIN + "/chat/sso/callback",
        "state": state,
    }
    return config.SITE_ACCT + "/sso/authorize?" + urllib.parse.urlencode(params), state


def exchange_code(code: str) -> dict:
    resp = requests.post(config.SITE_ACCT + "/sso/token", json={"code": code, "client_id": "kagae-c"}, timeout=8)
    if resp.status_code != 200:
        raise RuntimeError("HTTP " + str(resp.status_code))
    return resp.json()
