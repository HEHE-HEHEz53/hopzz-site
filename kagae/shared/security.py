"""密码、令牌、字段加密、CSRF、限流基础函数。"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from . import config

_hasher = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)
_fernet = Fernet(config.FIELD_ENCRYPTION_KEY.encode())

USERNAME_RE = r"^[A-Za-z0-9_]{3,24}$"
RESERVED_USERNAMES = {
    "admin", "administrator", "root", "kagae", "hopzz", "system", "support",
    "official", "moderator", "staff", "null", "undefined", "anonymous",
}


# ---------------------------------------------------------------- 密码

def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, ValueError, TypeError):
        return False
    except Exception:
        return False


# ---------------------------------------------------------------- 令牌

def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_verify_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


# ---------------------------------------------------------------- 字段加密

def encrypt_field(plain: str) -> str:
    if plain is None or plain == "":
        return ""
    return _fernet.encrypt(plain.encode("utf-8")).decode("ascii")


def decrypt_field(cipher: str) -> str:
    if not cipher:
        return ""
    try:
        return _fernet.decrypt(cipher.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return ""


# ---------------------------------------------------------------- CSRF

def make_csrf_token(session_token: str) -> str:
    """双提交：csrf = HMAC(secret, session_token)，随表单/头回传。"""
    mac = hmac.new(config.SECRET_KEY.encode(), session_token.encode(), hashlib.sha256).hexdigest()
    return mac[:32]


def check_csrf(session_token: str, provided: str) -> bool:
    if not session_token or not provided:
        return False
    return hmac.compare_digest(make_csrf_token(session_token), provided)


# ---------------------------------------------------------------- 限流

def window_start(seconds: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(seconds=seconds)).strftime("%Y-%m-%d %H:%M:%S")


def utc_now_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def parse_utc(value: str | None) -> datetime | None:
    if not value:
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(value, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def time_ago_ok(cutoff_seconds: int, last_at: str | None) -> bool:
    last = parse_utc(last_at)
    if not last:
        return True
    return (datetime.now(timezone.utc) - last).total_seconds() >= cutoff_seconds


def rand_filename(ext: str) -> str:
    return f"{secrets.token_hex(16)}{ext}"
