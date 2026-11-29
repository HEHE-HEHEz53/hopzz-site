"""Kagae 全局配置：环境变量、路径、常量。

所有服务共用。环境变量从 /opt/kagae/.env 读取（不存在时读进程环境，
方便本地开发）。敏感值不进代码、不进日志。
"""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(os.environ.get("KAGAE_BASE_DIR", "/opt/kagae"))
ENV_FILE = Path(os.environ.get("KAGAE_ENV_FILE", str(BASE_DIR / ".env")))


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(ENV_FILE)

# ---------------------------------------------------------------- 基础


def env(key: str, default: str = "") -> str:
    return os.environ.get(key, default).strip()


def env_bool(key: str, default: bool = False) -> bool:
    value = env(key, "1" if default else "0").lower()
    return value in ("1", "true", "yes", "on")


def env_int(key: str, default: int) -> int:
    try:
        return int(env(key, str(default)))
    except ValueError:
        return default


DATA_DIR = Path(env("KAGAE_DATA_DIR", str(BASE_DIR / "data")))
LOG_DIR = Path(env("KAGAE_LOG_DIR", str(BASE_DIR / "logs")))

ACCT_DB = Path(env("KAGAE_ACCT_DB", str(DATA_DIR / "acct.db")))
ADMIN_DB = Path(env("KAGAE_ADMIN_DB", str(DATA_DIR / "admin.db")))
GATEWAY_DB = Path(env("KAGAE_GATEWAY_DB", str(DATA_DIR / "gateway.db")))

# 服务端口（Nginx 反代到本机）
PORT_ACCT = env_int("KAGAE_PORT_ACCT", 8001)
PORT_ADMIN = env_int("KAGAE_PORT_ADMIN", 8002)
PORT_GATEWAY = env_int("KAGAE_PORT_GATEWAY", 8003)
PORT_CHAT = env_int("KAGAE_PORT_CHAT", 8004)
PORT_HOME = env_int("KAGAE_PORT_HOME", 8005)

# 域名
SITE_MAIN = env("KAGAE_SITE_MAIN", "https://kagae.hopzz.top")
SITE_ACCT = env("KAGAE_SITE_ACCT", "https://acct.hopzz.top")

# 内部只读接口（服务间调用）令牌；默认由 SECRET_KEY 派生
INTERNAL_TOKEN = env("KAGAE_INTERNAL_TOKEN", "")
# 内网服务地址
URL_ACCT = env("KAGAE_URL_ACCT", "http://127.0.0.1:8001")
URL_ADMIN = env("KAGAE_URL_ADMIN", "http://127.0.0.1:8002")
URL_GATEWAY = env("KAGAE_URL_GATEWAY", "http://127.0.0.1:8003")
URL_CHAT = env("KAGAE_URL_CHAT", "http://127.0.0.1:8004")

# ---------------------------------------------------------------- 安全

SECRET_KEY = env("KAGAE_SECRET_KEY", "")
if not SECRET_KEY:
    raise RuntimeError("KAGAE_SECRET_KEY 未配置（/opt/kagae/.env）")

# 用来加密 API Key / 供应商密钥（Fernet key，32 字节 urlsafe base64）
FIELD_ENCRYPTION_KEY = env("KAGAE_FIELD_KEY", "")
if not FIELD_ENCRYPTION_KEY:
    raise RuntimeError("KAGAE_FIELD_KEY 未配置（生成：python -c \"from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())\")")

COOKIE_ACCT_SESSION = env("KAGAE_COOKIE_ACCT", "hopzz_sso")
COOKIE_ADMIN_SESSION = env("KAGAE_COOKIE_ADMIN", "kagae_admin_session")
COOKIE_ACCT_ADMIN = env("KAGAE_COOKIE_ACCT_ADMIN", "acct_admin_session")
COOKIE_CHAT_SESSION = env("KAGAE_COOKIE_CHAT", "kagae_chat_session")
COOKIE_SECURE = env_bool("KAGAE_COOKIE_SECURE", True)
SESSION_TTL_SECONDS = env_int("KAGAE_SESSION_TTL", 14 * 24 * 3600)
AUTH_CODE_TTL_SECONDS = env_int("KAGAE_AUTH_CODE_TTL", 120)

# 人机验证：turnstile / hcaptcha / none（none 仅本地或内网调试）
CAPTCHA_PROVIDER = env("KAGAE_CAPTCHA_PROVIDER", "none").lower()
CAPTCHA_SITE_KEY = env("KAGAE_CAPTCHA_SITE_KEY", "")
CAPTCHA_SECRET = env("KAGAE_CAPTCHA_SECRET", "")

# ---------------------------------------------------------------- 邮件
MAIL_MODE = env("KAGAE_MAIL_MODE", "log").lower()  # log / smtp
MAIL_ASYNC = env_bool("KAGAE_MAIL_ASYNC", False)  # 1 = 入队由 worker_ops 发送
MAIL_FROM_NAME = env("KAGAE_MAIL_FROM_NAME", "HOPZZ 账户安全中心")
MAIL_FROM_ADDR = env("KAGAE_MAIL_FROM", "")
MAIL_HOST = env("KAGAE_MAIL_HOST", "")
MAIL_PORT = env_int("KAGAE_MAIL_PORT", 465)
MAIL_USER = env("KAGAE_MAIL_USER", "")
MAIL_PASSWORD = env("KAGAE_MAIL_PASSWORD", "")
MAIL_USE_SSL = env_bool("KAGAE_MAIL_SSL", True)

# ---------------------------------------------------------------- 业务
VERIFY_CODE_TTL_SECONDS = env_int("KAGAE_VERIFY_TTL", 600)
VERIFY_CODE_COOLDOWN_SECONDS = env_int("KAGAE_VERIFY_COOLDOWN", 60)
VERIFY_CODE_HOURLY_LIMIT = env_int("KAGAE_VERIFY_HOURLY", 5)
# 开发/未配 SMTP 时：接口直接把验证码和链接返回给注册人（上线后关掉）
DEV_SHOW_CODE = env_bool("KAGAE_DEV_SHOW_CODE", False)

LOGIN_IP_LIMIT_PER_MIN = env_int("KAGAE_LOGIN_IP_PER_MIN", 10)
LOGIN_ACCOUNT_LIMIT_10MIN = env_int("KAGAE_LOGIN_ACCT_10MIN", 5)
LOGIN_LOCK_MINUTES = env_int("KAGAE_LOGIN_LOCK_MIN", 15)

DEFAULT_SYSTEM_PROMPT = env("KAGAE_DEFAULT_SYSTEM_PROMPT", "")
DEFAULT_DEFENSE_RESPONSE = env(
    "KAGAE_DEFENSE_RESPONSE",
    "[kagae-0145]：安全协议启动。通讯已切断。",
)
MAX_CONTEXT_MESSAGES = env_int("KAGAE_MAX_CONTEXT_MESSAGES", 20)

# ---------------------------------------------------------------- 一人付（opcpay）
# API Key 只放服务端环境变量（小写 opcpay_api_key，遵循官方 SDK 约定）
OPCPAY_API_KEY = env("opcpay_api_key", "") or env("KAGAE_OPCPAY_API_KEY", "")
OPCPAY_BASE = env("KAGAE_OPCPAY_BASE", "https://ai6666.com/opcpay/api/pay/v1")
# 免费额度用完后是否强制走一人付权益校验
OPCPAY_ENFORCE = env_bool("KAGAE_OPCPAY_ENFORCE", True)
# 一次 API 请求消耗多少积分（默认 1 次请求 = 1 积分，可在 .env 调整）
OPCPAY_POINTS_PER_CALL = env_int("KAGAE_OPCPAY_POINTS_PER_CALL", 1)
# 额度兑换：1 元 = 1000 万 tokens（对外只展示元与 tokens，不展示积分）
OPCPAY_TOKENS_PER_YUAN = env_int("KAGAE_OPCPAY_TOKENS_PER_YUAN", 10_000_000)
if not INTERNAL_TOKEN:
    import hashlib as _hashlib
    INTERNAL_TOKEN = _hashlib.sha256(SECRET_KEY.encode()).hexdigest()[:32]
EXTERNAL_TIMEOUT_SECONDS = env_int("KAGAE_EXTERNAL_TIMEOUT", 30)
