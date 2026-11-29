"""HOPZZ SSO：授权码流程 + userinfo + logout。"""
from __future__ import annotations

from datetime import timedelta

from flask import Blueprint, jsonify, redirect, request, url_for

from shared import audit, config, db, security, utils

from . import helpers as hp

bp = Blueprint("sso", __name__)


def _client(client_id: str):
    return db.fetch_one(hp.conn(), "SELECT * FROM sso_clients WHERE client_id = ? AND enabled = 1", (client_id,))


def _redirect_valid(client, redirect_uri: str) -> bool:
    if not redirect_uri:
        return False
    # 只允许注册时登记的回跳地址（允许带子路径）
    return redirect_uri == client["redirect_uri"] or redirect_uri.startswith(client["redirect_uri"].rstrip("/") + "/")


@bp.get("/sso/authorize")
def authorize():
    client_id = request.args.get("client_id", "")
    redirect_uri = request.args.get("redirect_uri", "")
    state = request.args.get("state", "")

    client = _client(client_id)
    if not client:
        return utils.error("未知的接入方", 400)
    if not _redirect_valid(client, redirect_uri):
        return utils.error("回跳地址不在白名单", 400)

    account = hp.current_account()
    if not account:
        next_url = request.full_path if request.query_string else request.path
        return redirect(url_for("acct.page_login", next=next_url))

    code = security.new_token(24)
    expires = hp.now() + timedelta(seconds=config.AUTH_CODE_TTL_SECONDS)
    db.execute(
        hp.conn(),
        "INSERT INTO sso_auth_codes(code_hash, client_id, account_id, redirect_uri, expires_at)"
        " VALUES (?,?,?,?,?)",
        (security.hash_token(code), client_id, account["id"], redirect_uri, hp.fmt(expires)),
    )
    sep = "&" if "?" in redirect_uri else "?"
    location = f"{redirect_uri}{sep}code={code}"
    if state:
        location += "&state=" + state
    return redirect(location)


@bp.post("/sso/token")
def token():
    body = utils.json_body()
    code = str(body.get("code", ""))
    client_id = str(body.get("client_id", ""))
    if not code or not client_id:
        return utils.error("缺少参数", 400)

    client = _client(client_id)
    if not client:
        return utils.error("未知的接入方", 400)

    c = hp.conn()
    row = db.fetch_one(
        c,
        "SELECT * FROM sso_auth_codes WHERE code_hash = ? AND client_id = ?",
        (security.hash_token(code), client_id),
    )
    if not row or row["used_at"] or row["expires_at"] < hp.fmt(hp.now()):
        return utils.error("授权码无效或已过期", 400)

    db.execute(c, "UPDATE sso_auth_codes SET used_at = ? WHERE id = ?", (hp.fmt(hp.now()), row["id"]))
    account = db.fetch_one(c, "SELECT * FROM accounts WHERE id = ?", (row["account_id"],))
    if not account or account["status"] != "active":
        return utils.error("账户不可用", 403)

    token_value, expires_at = hp.create_session(account["id"], utils.client_ip(), "sso:" + client_id)
    audit.write(c, actor_type="account", actor_id=account["id"], action="sso.token_issued",
                target_type="client", target_id=client_id, ip=utils.client_ip())
    return jsonify({
        "ok": True,
        "access_token": token_value,
        "token_type": "Bearer",
        "expires_in": config.SESSION_TTL_SECONDS,
        "expires_at": expires_at,
        "account": hp.public_account(account),
    })


def _bearer_account():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header[7:].strip()
    if not token:
        return None
    row = db.fetch_one(
        hp.conn(),
        "SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id"
        " WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND a.status = 'active'",
        (security.hash_token(token), hp.fmt(hp.now())),
    )
    return row


@bp.get("/sso/userinfo")
def userinfo():
    account = _bearer_account()
    if not account:
        return utils.error("未授权", 401)
    info = hp.public_account(account)
    info.pop("email", None)
    info["email_verified"] = bool(account["email_verified"])
    return jsonify({"ok": True, "account": info})


@bp.post("/sso/logout")
def logout():
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        hp.revoke_session(header[7:].strip())
    hp.revoke_session(hp.session_token())
    resp = jsonify({"ok": True})
    resp.delete_cookie(config.COOKIE_ACCT_SESSION, path="/")
    return resp
