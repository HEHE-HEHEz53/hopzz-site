"""acct 公共逻辑：会话、当前账户、CSRF、限流、邮件验证码。"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone

from flask import g, request

from shared import config, db, security, utils


def conn() -> sqlite3.Connection:
    if "db" not in g:
        g.db = db.connect(config.ACCT_DB)
    return g.db


def close_db(_exc=None) -> None:
    current = g.pop("db", None)
    if current is not None:
        current.close()


# ---------------------------------------------------------------- 时间

def now() -> datetime:
    return datetime.now(timezone.utc)


def fmt(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d %H:%M:%S")


# ---------------------------------------------------------------- 会话

def session_token() -> str:
    return request.cookies.get(config.COOKIE_ACCT_SESSION, "")


def current_account():
    token = session_token()
    if not token:
        return None
    row = db.fetch_one(
        conn(),
        "SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id"
        " WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?",
        (security.hash_token(token), fmt(now())),
    )
    if not row:
        return None
    if row["status"] != "active":
        return None
    return row


def create_session(account_id: int, ip: str, user_agent: str) -> tuple[str, str]:
    token = security.new_token()
    expires = now() + timedelta(seconds=config.SESSION_TTL_SECONDS)
    db.execute(
        conn(),
        "INSERT INTO sessions(account_id, token_hash, ip, user_agent, expires_at) VALUES (?,?,?,?,?)",
        (account_id, security.hash_token(token), ip, user_agent[:300], fmt(expires)),
    )
    return token, fmt(expires)


def revoke_session(token: str) -> None:
    if not token:
        return
    db.execute(
        conn(),
        "UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
        (fmt(now()), security.hash_token(token)),
    )


def revoke_all_sessions(account_id: int) -> None:
    db.execute(
        conn(),
        "UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL",
        (fmt(now()), account_id),
    )


def set_session_cookie(resp, token: str, expires_at: str):
    resp.set_cookie(
        config.COOKIE_ACCT_SESSION,
        token,
        max_age=config.SESSION_TTL_SECONDS,
        expires=datetime.strptime(expires_at, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc),
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="Lax",
        path="/",
    )
    return resp


# ---------------------------------------------------------------- CSRF / Origin

def origin_ok() -> bool:
    """同源校验：JSON 接口的兜底 CSRF 防护。"""
    origin = request.headers.get("Origin") or request.headers.get("Referer") or ""
    if not origin:
        return True  # 非浏览器客户端
    allowed = {config.SITE_ACCT, "https://acct.hopzz.top", "http://localhost:8001", "http://127.0.0.1:8001"}
    return any(origin.startswith(item) for item in allowed)


# ---------------------------------------------------------------- 限流

def record_attempt(identifier: str, ip: str, success: bool) -> None:
    db.execute(
        conn(),
        "INSERT INTO login_attempts(identifier, ip, success) VALUES (?,?,?)",
        ((identifier or "")[:120], ip, 1 if success else 0),
    )


def too_many_attempts(identifier: str, ip: str) -> str:
    c = conn()
    window = fmt(now() - timedelta(minutes=1))
    ip_hits = db.fetch_one(
        c, "SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND success = 0 AND created_at > ?",
        (ip, window),
    )["n"]
    if ip_hits >= config.LOGIN_IP_LIMIT_PER_MIN:
        return "请求过于频繁，请稍后再试"

    window10 = fmt(now() - timedelta(minutes=10))
    ident_hits = db.fetch_one(
        c,
        "SELECT COUNT(*) AS n FROM login_attempts WHERE identifier = ? AND success = 0 AND created_at > ?",
        (identifier.lower(), window10),
    )["n"]
    if ident_hits >= config.LOGIN_ACCOUNT_LIMIT_10MIN:
        return "失败次数过多，请 15 分钟后再试"
    return ""


# ---------------------------------------------------------------- 验证码

def newest_verification(email_normalized: str, purpose: str):
    return db.fetch_one(
        conn(),
        "SELECT * FROM email_verifications WHERE email_normalized = ? AND purpose = ?"
        " ORDER BY id DESC LIMIT 1",
        (email_normalized, purpose),
    )


def cooldown_remaining(email_normalized: str, purpose: str) -> int:
    row = newest_verification(email_normalized, purpose)
    if not row:
        return 0
    elapsed = (now() - security.parse_utc(row["created_at"])).total_seconds()
    return max(0, int(config.VERIFY_CODE_COOLDOWN_SECONDS - elapsed))


def hourly_count(email_normalized: str) -> int:
    since = fmt(now() - timedelta(hours=1))
    return db.fetch_one(
        conn(),
        "SELECT COUNT(*) AS n FROM email_verifications WHERE email_normalized = ? AND created_at > ?",
        (email_normalized, since),
    )["n"]


def issue_code(email_normalized: str, purpose: str, account_id: int | None, ip: str) -> tuple[str, str, str]:
    """写验证码 + 魔法链接令牌，返回 (code, token, expire_at)；调用方负责发信。"""
    code = security.new_verify_code()
    token = security.new_token(24)
    expires = now() + timedelta(seconds=config.VERIFY_CODE_TTL_SECONDS)
    db.execute(
        conn(),
        "INSERT INTO email_verifications(account_id, email_normalized, purpose, code_hash, token_hash, expires_at, ip)"
        " VALUES (?,?,?,?,?,?,?)",
        (account_id, email_normalized, purpose, security.hash_token(code),
         security.hash_token(token), fmt(expires), ip),
    )
    return code, token, fmt(expires)


def consume_code(email_normalized: str, purpose: str, code: str) -> bool:
    row = newest_verification(email_normalized, purpose)
    if not row or row["used_at"]:
        return False
    if row["expires_at"] < fmt(now()):
        return False
    if not row["code_hash"] or not security.hash_token(code) == row["code_hash"]:
        return False
    db.execute(conn(), "UPDATE email_verifications SET used_at = ? WHERE id = ?", (fmt(now()), row["id"]))
    return True


def verification_by_token(token: str, purpose: str = ""):
    """按魔法链接令牌找未使用的验证记录。"""
    token_hash = security.hash_token(token or "")
    sql = "SELECT * FROM email_verifications WHERE token_hash = ? AND used_at IS NULL"
    params: list = [token_hash]
    if purpose:
        sql += " AND purpose = ?"
        params.append(purpose)
    sql += " ORDER BY id DESC LIMIT 1"
    row = db.fetch_one(conn(), sql, params)
    if not row or row["expires_at"] < fmt(now()):
        return None
    return row


def consume_token(token: str, purpose: str = "") -> dict | None:
    row = verification_by_token(token, purpose)
    if not row:
        return None
    db.execute(conn(), "UPDATE email_verifications SET used_at = ? WHERE id = ?", (fmt(now()), row["id"]))
    return dict(row)


# ---------------------------------------------------------------- 工具

def public_account(row) -> dict:
    return {
        "id": row["id"],
        "username": row["username"],
        "username_display": row["username_display"],
        "display_name": row["display_name"] or row["username_display"],
        "email": row["email"],
        "email_verified": bool(row["email_verified"]),
        "status": row["status"],
        "avatar": row["avatar_path"] or "",
        "created_at": row["created_at"],
    }
# ---------------------------------------------------------------- 账户中心管理员

ADMIN_INITIAL_FILE = config.BASE_DIR / "INITIAL_ACCT_ADMIN.txt"


def bootstrap_acct_admin() -> str:
    """首次启动创建账户中心管理员（独立于 A 管理台）。"""
    c = conn()
    if db.fetch_one(c, "SELECT id FROM acct_admins LIMIT 1"):
        return ""
    username = config.env("KAGAE_ACCT_ADMIN_USER", "acctadmin") or "acctadmin"
    password = config.env("KAGAE_ACCT_ADMIN_PASSWORD", "")
    generated = False
    if not password:
        password = security.new_token(12)
        generated = True
    with db.transaction(c):
        c.execute("INSERT INTO acct_admins(username, password_hash) VALUES (?,?)",
                  (username.lower(), security.hash_password(password)))
    if generated:
        ADMIN_INITIAL_FILE.write_text(
            f"账户中心管理员：{username}\n密码：{password}\n（登录后请立即修改）\n",
            encoding="utf-8",
        )
        try:
            import os

            os.chmod(ADMIN_INITIAL_FILE, 0o600)
        except OSError:
            pass
    return password if generated else ""


def acct_admin_session_token() -> str:
    return request.cookies.get(config.COOKIE_ACCT_ADMIN, "")


def current_acct_admin():
    token = acct_admin_session_token()
    if not token:
        return None
    return db.fetch_one(
        conn(),
        "SELECT a.* FROM acct_admin_sessions s JOIN acct_admins a ON a.id = s.admin_id"
        " WHERE s.token_hash = ? AND s.expires_at > ?",
        (security.hash_token(token), fmt(now())),
    )


def create_acct_admin_session(admin_id: int, ip: str) -> tuple[str, str]:
    token = security.new_token()
    expires = now() + timedelta(hours=12)
    db.execute(conn(), "INSERT INTO acct_admin_sessions(admin_id, token_hash, expires_at) VALUES (?,?,?)",
               (admin_id, security.hash_token(token), fmt(expires)))
    return token, fmt(expires)


def set_acct_admin_cookie(resp, token: str):
    resp.set_cookie(config.COOKIE_ACCT_ADMIN, token, max_age=12 * 3600, httponly=True,
                    secure=config.COOKIE_SECURE, samesite="Lax", path="/")
    return resp
