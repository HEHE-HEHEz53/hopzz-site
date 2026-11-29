"""acct 页面与账户 API。"""
from __future__ import annotations

import re

from flask import Blueprint, jsonify, make_response, redirect, render_template, request, url_for

from shared import audit, captcha, config, db, mailer, security, utils

from . import helpers as hp

bp = Blueprint("acct", __name__)

PASSWORD_RULE = "密码至少 8 位，且同时包含字母和数字"


# ---------------------------------------------------------------- 页面

@bp.get("/login")
def page_login():
    return render_template("login.html", next_url=request.args.get("next", ""))


@bp.get("/register")
def page_register():
    return render_template("register.html")


@bp.get("/verify")
def page_verify():
    return render_template("verify.html", email=request.args.get("email", ""), purpose=request.args.get("purpose", "register"))


@bp.get("/forgot")
def page_forgot():
    return render_template("forgot.html")


@bp.get("/reset")
def page_reset():
    return render_template("reset.html", email=request.args.get("email", ""))


@bp.get("/account")
def page_account():
    if not hp.current_account():
        return redirect(url_for("acct.page_login", next="/account"))
    return render_template("account.html")


@bp.get("/api/config")
def api_config():
    return jsonify({
        "ok": True,
        "captcha": {"provider": config.CAPTCHA_PROVIDER if captcha.enabled() else "none", "site_key": captcha.site_key()},
        "site": config.SITE_ACCT,
    })


# ---------------------------------------------------------------- 注册

@bp.post("/api/register")
def api_register():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    username = str(body.get("username", "")).strip()
    email = utils.normalize_email(str(body.get("email", "")))
    password = str(body.get("password", ""))
    ip = utils.client_ip()

    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)
    if not re.fullmatch(r"[A-Za-z0-9_]{3,24}", username):
        return utils.error("用户名只能 3-24 位字母、数字、下划线", 400)
    if username.lower() in security.RESERVED_USERNAMES:
        return utils.error("该用户名不可用", 400)
    if not utils.valid_email(email):
        return utils.error("邮箱格式不对", 400)
    if len(password) < 8 or not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return utils.error(PASSWORD_RULE, 400)

    c = hp.conn()
    if db.fetch_one(c, "SELECT id FROM deleted_usernames WHERE username = ?", (username.lower(),)):
        return utils.error("该用户名不可注册", 409)
    existing = db.fetch_one(c, "SELECT id, status FROM accounts WHERE username = ?", (username.lower(),))
    if existing and existing["status"] == "deleted":
        return utils.error("该用户名不可注册", 409)
    if existing:
        return utils.error("用户名已被占用", 409)
    if db.fetch_one(c, "SELECT id FROM accounts WHERE email_normalized = ?", (email,)):
        return utils.error("该邮箱已注册，请直接登录", 409)

    password_hash = security.hash_password(password)
    with db.transaction(c):
        cur = c.execute(
            "INSERT INTO accounts(username, username_display, email, email_normalized, password_hash)"
            " VALUES (?,?,?,?,?)",
            (username.lower(), username, email, email, password_hash),
        )
        account_id = cur.lastrowid
    audit.write(c, actor_type="account", actor_id=account_id, action="account.register",
                target_type="account", target_id=account_id, ip=ip, detail={"username": username.lower()})

    code, token, _ = hp.issue_code(email, "register", account_id, ip)
    link = config.SITE_ACCT + "/verify?token=" + token + "&purpose=register"
    sent = mailer.send(email, "register", code=code, link=link)
    hp.record_attempt(username.lower(), ip, True)
    payload = {"ok": True, "verify_required": True, "email": email, "mail_sent": sent,
               "message": "注册信息已保存，完成邮箱验证后账号才会正式生效"}
    if config.DEV_SHOW_CODE:
        payload.update({"dev_code": code, "dev_link": link})
    return jsonify(payload)


# ---------------------------------------------------------------- 验证码/邮箱

@bp.post("/api/email/send-code")
def api_send_code():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    email = utils.normalize_email(str(body.get("email", "")))
    purpose = str(body.get("purpose", "register"))
    ip = utils.client_ip()

    if purpose not in ("register", "change_email", "reset_password"):
        return utils.error("目的不合法", 400)
    if not utils.valid_email(email):
        return utils.error("邮箱格式不对", 400)
    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)

    c = hp.conn()
    account = db.fetch_one(c, "SELECT * FROM accounts WHERE email_normalized = ?", (email,))
    if purpose == "register":
        if account and account["email_verified"]:
            return utils.error("该邮箱已注册，请直接登录", 409)
    elif not account:
        # 不泄露邮箱是否注册
        return jsonify({"ok": True, "cooldown": config.VERIFY_CODE_COOLDOWN_SECONDS,
                        "message": "如果该邮箱存在，验证码已发送"})

    wait = hp.cooldown_remaining(email, purpose)
    if wait > 0:
        return utils.error("请 " + str(wait) + " 秒后再试", 429)
    if hp.hourly_count(email) >= config.VERIFY_CODE_HOURLY_LIMIT:
        return utils.error("该邮箱发送次数过多，请稍后再试", 429)

    code, token, _ = hp.issue_code(email, purpose, account["id"] if account else None, ip)
    if purpose == "reset_password":
        link = config.SITE_ACCT + "/reset?token=" + token + "&purpose=reset_password"
    else:
        link = config.SITE_ACCT + "/verify?token=" + token + "&purpose=" + purpose
    sent = mailer.send(email, purpose, code=code, link=link)
    payload = {"ok": True, "cooldown": config.VERIFY_CODE_COOLDOWN_SECONDS,
               "mail_sent": sent, "message": "验证码与验证链接已发送"}
    if config.DEV_SHOW_CODE:
        payload.update({"dev_code": code, "dev_link": link})
    return jsonify(payload)


@bp.post("/api/email/verify")
def api_email_verify():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    email = utils.normalize_email(str(body.get("email", "")))
    code = str(body.get("code", "")).strip()
    purpose = str(body.get("purpose", "register"))
    if not utils.valid_email(email) or not re.fullmatch(r"\d{6}", code):
        return utils.error("邮箱或验证码格式不对", 400)
    if not hp.consume_code(email, purpose, code):
        return utils.error("验证码错误或已过期", 400)

    c = hp.conn()
    account = db.fetch_one(c, "SELECT * FROM accounts WHERE email_normalized = ?", (email,))
    if purpose == "register":
        if not account:
            return utils.error("账户不存在", 404)
        db.execute(c, "UPDATE accounts SET email_verified = 1, updated_at = ? WHERE id = ?",
                   (hp.fmt(hp.now()), account["id"]))
        audit.write(c, actor_type="account", actor_id=account["id"], action="account.email_verified",
                    target_type="account", target_id=account["id"], ip=utils.client_ip())
        return jsonify({"ok": True, "message": "邮箱已验证，可以登录了"})

    if purpose == "reset_password":
        token = security.new_token()
        # 复用 email_verifications 存一次性重置令牌
        db.execute(
            c,
            "INSERT INTO email_verifications(account_id, email_normalized, purpose, token_hash, expires_at, ip)"
            " VALUES (?,?,?,?,?,?)",
            (account["id"], email, "reset_password", security.hash_token(token),
             hp.fmt(hp.now().replace(microsecond=0)), utils.client_ip()),
        )
        return jsonify({"ok": True, "reset_token": token, "message": "可以重置密码了"})

    return jsonify({"ok": True, "message": "验证成功"})


@bp.post("/api/email/verify-token")
def api_email_verify_token():
    """魔法链接：点开邮件里的链接即可完成验证。"""
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    token = str(body.get("token") or "").strip()
    purpose = str(body.get("purpose") or "register")
    row = hp.consume_token(token, purpose)
    if not row:
        return utils.error("链接无效或已过期，请重新发送", 400)

    c = hp.conn()
    if purpose == "register":
        account = db.fetch_one(c, "SELECT * FROM accounts WHERE email_normalized = ?", (row["email_normalized"],))
        if not account:
            return utils.error("账户不存在", 404)
        db.execute(c, "UPDATE accounts SET email_verified = 1, updated_at = ? WHERE id = ?",
                   (hp.fmt(hp.now()), account["id"]))
        audit.write(c, actor_type="account", actor_id=account["id"], action="account.email_verified",
                    target_type="account", target_id=account["id"], ip=utils.client_ip())
        return jsonify({"ok": True, "message": "邮箱已验证，可以登录了"})

    return jsonify({"ok": True, "email": row["email_normalized"], "purpose": purpose,
                    "message": "验证通过"})


# ---------------------------------------------------------------- 登录/退出

@bp.post("/api/login")
def api_login():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    identifier = str(body.get("identifier", "")).strip().lower()
    password = str(body.get("password", ""))
    ip = utils.client_ip()
    c = hp.conn()

    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)

    limited = hp.too_many_attempts(identifier, ip)
    if limited:
        return utils.error(limited, 429)

    row = db.fetch_one(
        c, "SELECT * FROM accounts WHERE username = ? OR email_normalized = ?", (identifier, identifier)
    )
    if not row or not security.verify_password(row["password_hash"], password):
        hp.record_attempt(identifier, ip, False)
        return utils.error("用户名或密码不对", 401)

    if row["status"] == "banned":
        until = security.parse_utc(row["ban_until"])
        if until and until < hp.now():
            db.execute(c, "UPDATE accounts SET status='active', ban_reason=NULL, ban_until=NULL WHERE id=?",
                       (row["id"],))
        else:
            hp.record_attempt(identifier, ip, False)
            return utils.error("账户已被限制", 403)
    if row["status"] == "deleted":
        hp.record_attempt(identifier, ip, False)
        return utils.error("账户不存在", 403)

    # 邮箱没验证 = 注册未完成，不允许登录
    if not row["email_verified"]:
        hp.record_attempt(identifier, ip, False)
        return jsonify({
            "ok": False,
            "error": "请先完成邮箱验证，账号才会正式生效",
            "verify_required": True,
            "email": row["email_normalized"],
        }), 403

    hp.record_attempt(identifier, ip, True)
    token, expires_at = hp.create_session(row["id"], ip, request.headers.get("User-Agent", ""))
    db.execute(c, "UPDATE accounts SET last_login_at = ? WHERE id = ?", (hp.fmt(hp.now()), row["id"]))
    audit.write(c, actor_type="account", actor_id=row["id"], action="account.login",
                target_type="account", target_id=row["id"], ip=ip)

    resp = make_response(jsonify({"ok": True, "expires_at": expires_at, "account": hp.public_account(row)}))
    return hp.set_session_cookie(resp, token, expires_at)


@bp.post("/api/logout")
def api_logout():
    hp.revoke_session(hp.session_token())
    resp = make_response(jsonify({"ok": True}))
    resp.delete_cookie(config.COOKIE_ACCT_SESSION, path="/")
    return resp


# ---------------------------------------------------------------- 当前账户

@bp.get("/api/me")
def api_me():
    row = hp.current_account()
    if not row:
        return utils.error("未登录", 401)
    return jsonify({"ok": True, "account": hp.public_account(row)})


@bp.put("/api/me")
def api_update_me():
    row = hp.current_account()
    if not row:
        return utils.error("未登录", 401)
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    display_name = utils.clean_text(body.get("display_name"), 40)
    if display_name:
        db.execute(hp.conn(), "UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?",
                   (display_name, hp.fmt(hp.now()), row["id"]))
    return jsonify({"ok": True})


@bp.put("/api/me/password")
def api_change_password():
    row = hp.current_account()
    if not row:
        return utils.error("未登录", 401)
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    old = str(body.get("old_password", ""))
    new = str(body.get("new_password", ""))
    if not security.verify_password(row["password_hash"], old):
        return utils.error("原密码不对", 400)
    if len(new) < 8 or not re.search(r"[A-Za-z]", new) or not re.search(r"\d", new):
        return utils.error(PASSWORD_RULE, 400)
    c = hp.conn()
    db.execute(c, "UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?",
               (security.hash_password(new), hp.fmt(hp.now()), row["id"]))
    hp.revoke_all_sessions(row["id"])
    audit.write(c, actor_type="account", actor_id=row["id"], action="account.password_changed",
                target_type="account", target_id=row["id"], ip=utils.client_ip())
    return jsonify({"ok": True, "message": "密码已修改，请重新登录"})


# ---------------------------------------------------------------- 忘记/重置

@bp.post("/api/password/forgot")
def api_forgot():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    email = utils.normalize_email(str(body.get("email", "")))
    ip = utils.client_ip()
    if not captcha.verify(str(body.get("captcha_token", "")), ip):
        return utils.error("人机验证未通过", 400)
    if not utils.valid_email(email):
        return utils.error("邮箱格式不对", 400)

    c = hp.conn()
    account = db.fetch_one(c, "SELECT * FROM accounts WHERE email_normalized = ?", (email,))
    if not account:
        return jsonify({"ok": True, "message": "如果该邮箱存在，验证码已发送"})
    wait = hp.cooldown_remaining(email, "reset_password")
    if wait > 0:
        return utils.error("请 " + str(wait) + " 秒后再试", 429)
    code, token, _ = hp.issue_code(email, "reset_password", account["id"], ip)
    link = config.SITE_ACCT + "/reset?token=" + token + "&purpose=reset_password"
    mailer.send(email, "reset_password", code=code, link=link)
    return jsonify({"ok": True, "message": "如果该邮箱存在，验证码与重置链接已发送"})


@bp.post("/api/password/reset")
def api_reset():
    if not hp.origin_ok():
        return utils.error("非法来源", 403)
    body = utils.json_body()
    email = utils.normalize_email(str(body.get("email", "")))
    code = str(body.get("code", "")).strip()
    token = str(body.get("token", "")).strip()
    new = str(body.get("new_password", ""))
    if len(new) < 8 or not re.search(r"[A-Za-z]", new) or not re.search(r"\d", new):
        return utils.error(PASSWORD_RULE, 400)
    if token:
        row = hp.consume_token(token, "reset_password")
        if not row:
            return utils.error("链接无效或已过期，请重新申请", 400)
        email = row["email_normalized"]
    elif not hp.consume_code(email, "reset_password", code):
        return utils.error("验证码错误或已过期", 400)
    c = hp.conn()
    account = db.fetch_one(c, "SELECT * FROM accounts WHERE email_normalized = ?", (email,))
    if not account:
        return utils.error("账户不存在", 404)
    db.execute(c, "UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?",
               (security.hash_password(new), hp.fmt(hp.now()), account["id"]))
    hp.revoke_all_sessions(account["id"])
    audit.write(c, actor_type="account", actor_id=account["id"], action="account.password_reset",
                target_type="account", target_id=account["id"], ip=utils.client_ip())
    return jsonify({"ok": True, "message": "密码已重置，请登录"})
