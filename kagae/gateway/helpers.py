"""gateway 公共逻辑：数据库、内部调用、SSO 会话、开发者档案。"""
from __future__ import annotations

import hashlib
import sqlite3
import time
from datetime import datetime, timezone
from functools import wraps

import requests
from flask import g, jsonify, redirect, request

from shared import config, db, security, utils

COOKIE_PORTAL = "kagae_b_session"
_user_cache: dict[str, tuple[float, dict | None]] = {}


def conn() -> sqlite3.Connection:
    if "db" not in g:
        g.db = db.connect(config.GATEWAY_DB)
    return g.db


def close_db(_exc=None) -> None:
    current = g.pop("db", None)
    if current is not None:
        current.close()


def now() -> datetime:
    return datetime.now(timezone.utc)


def fmt(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d %H:%M:%S")


# ---------------------------------------------------------------- 内部调用

def _internal(base: str, path: str, params: dict | None = None) -> dict | None:
    try:
        resp = requests.get(
            base + path,
            params=params or {},
            headers={"X-Internal-Token": config.INTERNAL_TOKEN},
            timeout=4,
        )
        if resp.status_code != 200:
            return None
        return resp.json()
    except Exception:
        return None


def acct_session(token: str) -> dict | None:
    """带 60 秒缓存校验 HOPZZ 会话。"""
    if not token:
        return None
    hit = _user_cache.get(token)
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    data = _internal(config.URL_ACCT, "/internal/session/verify", {"token": token})
    account = (data or {}).get("account")
    _user_cache[token] = (time.time(), account)
    return account


def acct_account(account_id: int) -> dict | None:
    data = _internal(config.URL_ACCT, "/internal/account/" + str(account_id))
    return (data or {}).get("account")


def admin_models(target: str = "b") -> dict:
    return _internal(config.URL_ADMIN, "/internal/models", {"target": target}) or {"ok": False, "items": []}


def admin_model(name: str) -> dict | None:
    return _internal(config.URL_ADMIN, "/internal/model/" + name)


def admin_sensitive() -> dict:
    return _internal(config.URL_ADMIN, "/internal/sensitive-words") or {"words": [], "version": 0}


def admin_knowledge(model_id: int | None = None) -> list[dict]:
    data = _internal(config.URL_ADMIN, "/internal/knowledge", {"model_id": model_id} if model_id else None)
    return (data or {}).get("items", [])


# ---------------------------------------------------------------- SSO / 门户会话

def portal_token() -> str:
    return request.cookies.get(COOKIE_PORTAL, "")


def current_account() -> dict | None:
    return acct_session(portal_token())


def require_portal(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        account = current_account()
        if not account:
            if request.method == "GET" and not request.path.startswith("/api/"):
                return redirect("/sso/login?next=" + request.full_path.rstrip("?"))
            return jsonify({"ok": False, "error": "未登录"}), 401
        g.account = account
        return fn(*args, **kwargs)

    return wrapper


def set_portal_cookie(resp, token: str):
    resp.set_cookie(COOKIE_PORTAL, token, max_age=7 * 24 * 3600, httponly=True,
                    secure=config.COOKIE_SECURE, samesite="Lax", path="/")
    return resp


def developer_for(account: dict) -> dict:
    """登录后确保 developers / balances / 订阅存在。"""
    c = conn()
    row = db.fetch_one(c, "SELECT * FROM developers WHERE account_id = ?", (account["id"],))
    if row:
        if row["status"] != "active":
            pass
        return dict(row)
    email = account.get("email_normalized") or (account.get("username", "") + "@local")
    db.execute(c, "INSERT OR IGNORE INTO developers(account_id, email_normalized) VALUES (?,?)",
               (account["id"], email))
    dev = db.fetch_one(c, "SELECT * FROM developers WHERE account_id = ?", (account["id"],))
    db.execute(c, "INSERT OR IGNORE INTO balances(developer_id, balance_cents) VALUES (?, 0)", (dev["id"],))
    plan = db.fetch_one(c, "SELECT * FROM plans WHERE enabled = 1 AND price_cents = 0 ORDER BY id LIMIT 1")
    if plan:
        db.execute(c,
                   "INSERT INTO subscriptions(developer_id, plan_id, status) VALUES (?,?,'active')",
                   (dev["id"], plan["id"]))
    return dict(dev)


def current_plan(developer_id: int) -> dict | None:
    row = db.fetch_one(
        conn(),
        "SELECT p.* FROM subscriptions s JOIN plans p ON p.id = s.plan_id"
        " WHERE s.developer_id = ? AND s.status = 'active' ORDER BY s.id DESC LIMIT 1",
        (developer_id,),
    )
    return dict(row) if row else None


# ---------------------------------------------------------------- API Key

def hash_key(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def issue_key(developer: dict, name: str) -> tuple[str, dict]:
    raw = "kg-" + security.new_token(24)
    prefix = raw[:10]
    c = conn()
    db.execute(c,
               "INSERT INTO api_keys(developer_id, account_id, name, key_prefix, key_hash) VALUES (?,?,?,?,?)",
               (developer["id"], developer["account_id"], name[:60] or "default", prefix, hash_key(raw)))
    row = db.fetch_one(c, "SELECT * FROM api_keys WHERE key_hash = ?", (hash_key(raw),))
    return raw, dict(row)


def key_from_request():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None, "缺少 Authorization: Bearer <API Key>"
    raw = header[7:].strip()
    if not raw:
        return None, "API Key 为空"
    row = db.fetch_one(
        conn(),
        "SELECT k.*, d.status AS developer_status, d.email_normalized FROM api_keys k"
        " JOIN developers d ON d.id = k.developer_id WHERE k.key_hash = ?",
        (hash_key(raw),),
    )
    if not row:
        return None, "API Key 无效"
    if row["status"] != "active" or row["revoked_at"]:
        return None, "API Key 已失效"
    if row["expires_at"] and row["expires_at"] < fmt(now()):
        return None, "API Key 已过期"
    if row["developer_status"] != "active":
        return None, "开发者账户不可用"
    db.execute(conn(), "UPDATE api_keys SET last_used_at = ? WHERE id = ?", (fmt(now()), row["id"]))
    return dict(row), ""


def public_key(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "prefix": row["key_prefix"],
        "status": row["status"],
        "created_at": row["created_at"],
        "last_used_at": row["last_used_at"],
    }


def client_ip_hash() -> str:
    return hashlib.sha256(utils.client_ip().encode()).hexdigest()[:16]
