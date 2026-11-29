"""账户中心管理员：账户管理、公告、私信、审计。"""
from __future__ import annotations

from functools import wraps

from flask import Blueprint, jsonify, make_response, redirect, render_template, request

from shared import audit, captcha, config, db, security, utils

from . import helpers as hp

bp = Blueprint("acct_admin", __name__)


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not hp.current_acct_admin():
            if request.method == "GET":
                return redirect("/admin/login")
            return utils.error("未登录", 401)
        if request.method in ("POST", "PUT", "DELETE") and not hp.origin_ok():
            return utils.error("非法来源", 403)
        return fn(*args, **kwargs)

    return wrapper


# ---------------------------------------------------------------- 页面

@bp.get("/admin/login")
def page_login():
    return render_template("acct_admin_login.html")


@bp.get("/admin")
@require_admin
def page_admin():
    return render_template("acct_admin.html")


# ---------------------------------------------------------------- 登录

@bp.post("/admin/api/login")
def api_login():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    username = str(body.get("username", "")).strip().lower()
    password = str(body.get("password", ""))
    ip = utils.client_ip()

    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)

    row = db.fetch_one(hp.conn(), "SELECT * FROM acct_admins WHERE username = ?", (username,))
    if not row or not security.verify_password(row["password_hash"], password):
        audit.write(hp.conn(), actor_type="acct_admin", actor_id=None, action="acct_admin.login_failed",
                    target_type="admin", ip=ip, detail={"username": username})
        return utils.error("账号或密码不对", 401)

    token, expires_at = hp.create_acct_admin_session(row["id"], ip)
    audit.write(hp.conn(), actor_type="acct_admin", actor_id=row["id"], action="acct_admin.login",
                target_type="admin", target_id=str(row["id"]), ip=ip)
    resp = make_response(jsonify({"ok": True, "username": row["username"], "expires_at": expires_at}))
    return hp.set_acct_admin_cookie(resp, token)


@bp.post("/admin/api/logout")
@require_admin
def api_logout():
    token = hp.acct_admin_session_token()
    if token:
        db.execute(hp.conn(), "DELETE FROM acct_admin_sessions WHERE token_hash = ?", (security.hash_token(token),))
    resp = make_response(jsonify({"ok": True}))
    resp.delete_cookie(config.COOKIE_ACCT_ADMIN, path="/")
    return resp


@bp.get("/admin/api/me")
def api_me():
    row = hp.current_acct_admin()
    if not row:
        return utils.error("未登录", 401)
    return jsonify({"ok": True, "username": row["username"]})


# ---------------------------------------------------------------- 账户

@bp.get("/admin/api/accounts")
@require_admin
def api_accounts():
    q = request.args.get("q", "").strip()
    status = request.args.get("status", "").strip()
    page = max(1, int(request.args.get("page", 1)))
    size = 50
    sql = "SELECT id, username, username_display, email, status, email_verified, ban_reason, ban_until," \
          " created_at, last_login_at FROM accounts WHERE 1=1"
    params: list = []
    if q:
        sql += " AND (username LIKE ? OR email_normalized LIKE ?)"
        params += [f"%{q.lower()}%", f"%{q.lower()}%"]
    if status:
        sql += " AND status = ?"
        params.append(status)
    total = db.fetch_one(hp.conn(), "SELECT COUNT(*) AS n FROM (" + sql + ")", params)["n"]
    sql += " ORDER BY id DESC LIMIT ? OFFSET ?"
    params += [size, (page - 1) * size]
    rows = db.fetch_all(hp.conn(), sql, params)
    return jsonify({"ok": True, "items": [dict(r) for r in rows], "total": total, "page": page, "size": size})


@bp.get("/admin/api/accounts/<int:account_id>")
@require_admin
def api_account_detail(account_id: int):
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM accounts WHERE id = ?", (account_id,))
    if not row:
        return utils.error("不存在", 404)
    sessions = db.fetch_one(c, "SELECT COUNT(*) AS n FROM sessions WHERE account_id = ? AND revoked_at IS NULL",
                            (account_id,))["n"]
    messages = db.fetch_all(c, "SELECT id, title, read_at, created_at FROM private_messages"
                              " WHERE to_account_id = ? ORDER BY id DESC LIMIT 20", (account_id,))
    item = dict(row)
    item.pop("password_hash", None)
    return jsonify({"ok": True, "account": item, "sessions": sessions, "messages": [dict(m) for m in messages]})


@bp.post("/admin/api/accounts/<int:account_id>/ban")
@require_admin
def api_ban(account_id: int):
    body = utils.json_body()
    reason = utils.clean_text(body.get("reason"), 200) or "违规"
    until = utils.clean_text(body.get("until"), 40) or None
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM accounts WHERE id = ?", (account_id,))
    if not row:
        return utils.error("不存在", 404)
    db.execute(c, "UPDATE accounts SET status='banned', ban_reason=?, ban_until=?, updated_at=? WHERE id=?",
               (reason, until, hp.fmt(hp.now()), account_id))
    hp.revoke_all_sessions(account_id)
    audit.write(c, actor_type="acct_admin", actor_id=hp.current_acct_admin()["id"], action="account.ban",
                target_type="account", target_id=str(account_id), ip=utils.client_ip(),
                detail={"reason": reason, "until": until})
    return jsonify({"ok": True})


@bp.post("/admin/api/accounts/<int:account_id>/unban")
@require_admin
def api_unban(account_id: int):
    c = hp.conn()
    db.execute(c, "UPDATE accounts SET status='active', ban_reason=NULL, ban_until=NULL, updated_at=? WHERE id=?",
               (hp.fmt(hp.now()), account_id))
    audit.write(c, actor_type="acct_admin", actor_id=hp.current_acct_admin()["id"], action="account.unban",
                target_type="account", target_id=str(account_id), ip=utils.client_ip())
    return jsonify({"ok": True, "message": "已解封（不会恢复已吊销的 API Key）"})


@bp.delete("/admin/api/accounts/<int:account_id>")
@require_admin
def api_delete_account(account_id: int):
    body = utils.json_body()
    reason = utils.clean_text(body.get("reason"), 200) or "管理员删除"
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM accounts WHERE id = ?", (account_id,))
    if not row:
        return utils.error("不存在", 404)
    with db.transaction(c):
        c.execute("UPDATE accounts SET status='deleted', deleted_at=?, delete_reason=?, updated_at=? WHERE id=?",
                  (hp.fmt(hp.now()), reason, hp.fmt(hp.now()), account_id))
        c.execute("INSERT OR REPLACE INTO deleted_usernames(username, account_id, reason) VALUES (?,?,?)",
                  (row["username"], account_id, reason))
    hp.revoke_all_sessions(account_id)
    audit.write(c, actor_type="acct_admin", actor_id=hp.current_acct_admin()["id"], action="account.delete",
                target_type="account", target_id=str(account_id), ip=utils.client_ip(),
                detail={"reason": reason, "username": row["username"]})
    return jsonify({"ok": True, "message": "账户已删除，用户名永久保留"})


@bp.get("/admin/api/deleted-usernames")
@require_admin
def api_deleted_usernames():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM deleted_usernames ORDER BY id DESC LIMIT 200")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


# ---------------------------------------------------------------- 公告

@bp.get("/admin/api/announcements")
@require_admin
def api_announcements():
    rows = db.fetch_all(hp.conn(), "SELECT * FROM announcements ORDER BY id DESC LIMIT 100")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


@bp.post("/admin/api/announcements")
@require_admin
def api_announcement_add():
    body = utils.json_body()
    title = utils.clean_text(body.get("title"), 120)
    content = utils.clean_text(body.get("content"), 4000)
    if not title or not content:
        return utils.error("标题和内容不能为空", 400)
    published = 1 if body.get("published", True) else 0
    c = hp.conn()
    db.execute(c, "INSERT INTO announcements(title, content, level, published, published_at) VALUES (?,?,?,?,?)",
               (title, content, utils.clean_text(body.get("level"), 20) or "info", published,
                hp.fmt(hp.now()) if published else None))
    audit.write(c, actor_type="acct_admin", actor_id=hp.current_acct_admin()["id"], action="announcement.add",
                target_type="announcement", target_id=title, ip=utils.client_ip())
    return jsonify({"ok": True})


@bp.put("/admin/api/announcements/<int:announcement_id>")
@require_admin
def api_announcement_update(announcement_id: int):
    body = utils.json_body()
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM announcements WHERE id = ?", (announcement_id,))
    if not row:
        return utils.error("不存在", 404)
    title = utils.clean_text(body.get("title"), 120) or row["title"]
    content = utils.clean_text(body.get("content"), 4000) or row["content"]
    published = 1 if body.get("published", bool(row["published"])) else 0
    db.execute(c, "UPDATE announcements SET title=?, content=?, level=?, published=?, published_at=?, updated_at=?"
               " WHERE id=?",
               (title, content, utils.clean_text(body.get("level"), 20) or row["level"], published,
                hp.fmt(hp.now()) if published else row["published_at"], hp.fmt(hp.now()), announcement_id))
    return jsonify({"ok": True})


@bp.delete("/admin/api/announcements/<int:announcement_id>")
@require_admin
def api_announcement_delete(announcement_id: int):
    db.execute(hp.conn(), "DELETE FROM announcements WHERE id = ?", (announcement_id,))
    return jsonify({"ok": True})


# ---------------------------------------------------------------- 私信

@bp.post("/admin/api/messages")
@require_admin
def api_message_send():
    body = utils.json_body()
    to_account_id = int(body.get("to_account_id") or 0)
    title = utils.clean_text(body.get("title"), 120)
    content = utils.clean_text(body.get("content"), 4000)
    if not to_account_id or not title or not content:
        return utils.error("收件人、标题、内容都要填", 400)
    c = hp.conn()
    if not db.fetch_one(c, "SELECT id FROM accounts WHERE id = ?", (to_account_id,)):
        return utils.error("收件人不存在", 404)
    db.execute(c, "INSERT INTO private_messages(from_admin_id, to_account_id, title, content) VALUES (?,?,?,?)",
               (hp.current_acct_admin()["id"], to_account_id, title, content))
    return jsonify({"ok": True})


@bp.get("/admin/api/messages")
@require_admin
def api_messages_sent():
    rows = db.fetch_all(hp.conn(),
                        "SELECT m.*, a.username FROM private_messages m LEFT JOIN accounts a ON a.id = m.to_account_id"
                        " ORDER BY m.id DESC LIMIT 100")
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})


# ---------------------------------------------------------------- 审计

@bp.get("/admin/api/audit")
@require_admin
def api_audit():
    action = request.args.get("action", "")
    rows = audit.query(hp.conn(), limit=200, action=action)
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})
