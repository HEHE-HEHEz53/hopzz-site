"""内部只读接口（仅本机、带内部令牌）。"""
from __future__ import annotations

import hmac

from flask import Blueprint, jsonify, request

from shared import config, db, security

from . import helpers as hp

bp = Blueprint("internal", __name__)


def _ok_token() -> bool:
    provided = request.headers.get("X-Internal-Token", "")
    return bool(provided) and hmac.compare_digest(provided, config.INTERNAL_TOKEN)


@bp.get("/internal/account/<int:account_id>")
def account(account_id: int):
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    row = db.fetch_one(hp.conn(), "SELECT id, username, email_normalized, status, email_verified FROM accounts WHERE id = ?",
                       (account_id,))
    if not row:
        return jsonify({"ok": False, "error": "not found"}), 404
    return jsonify({"ok": True, "account": dict(row)})


@bp.get("/internal/session/verify")
def session_verify():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    token = request.args.get("token", "")
    if not token:
        return jsonify({"ok": False, "error": "missing token"}), 400
    row = db.fetch_one(
        hp.conn(),
        "SELECT a.id, a.username, a.display_name, a.status, a.email_normalized, a.email_verified"
        " FROM sessions s JOIN accounts a ON a.id = s.account_id"
        " WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?",
        (security.hash_token(token), hp.fmt(hp.now())),
    )
    if not row or row["status"] != "active":
        return jsonify({"ok": False, "error": "invalid session"}), 401
    return jsonify({"ok": True, "account": dict(row)})


@bp.get("/internal/health")
def health():
    if not _ok_token():
        return jsonify({"ok": False}), 403
    return jsonify({"ok": True, "service": "acct"})
@bp.get("/internal/announcements")
def announcements():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    rows = db.fetch_all(
        hp.conn(),
        "SELECT id, title, content, level, published_at, created_at FROM announcements"
        " WHERE published = 1 ORDER BY id DESC LIMIT 20",
    )
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.get("/internal/messages")
def messages():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    account_id = request.args.get("account_id", type=int)
    if not account_id:
        return jsonify({"ok": False, "error": "missing account_id"}), 400
    rows = db.fetch_all(
        hp.conn(),
        "SELECT id, title, content, read_at, created_at FROM private_messages"
        " WHERE to_account_id = ? ORDER BY id DESC LIMIT 50",
        (account_id,),
    )
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/internal/messages/<int:message_id>/read")
def message_read(message_id: int):
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    db.execute(hp.conn(), "UPDATE private_messages SET read_at = ? WHERE id = ? AND read_at IS NULL",
               (hp.fmt(hp.now()), message_id))
    return jsonify({"ok": True})
