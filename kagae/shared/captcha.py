"""人机验证：Cloudflare Turnstile / hCaptcha 服务端二次校验。"""
from __future__ import annotations

import requests

from . import config

VERIFY_URLS = {
    "turnstile": "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    "hcaptcha": "https://api.hcaptcha.com/siteverify",
}


def enabled() -> bool:
    return config.CAPTCHA_PROVIDER in ("turnstile", "hcaptcha") and bool(config.CAPTCHA_SECRET)


def site_key() -> str:
    return config.CAPTCHA_SITE_KEY if enabled() else ""


def verify(token: str, ip: str = "") -> bool:
    """provider=none 时直接放行（仅内网/调试）；配置了提供商时严格校验。"""
    if not enabled():
        return True
    if not token:
        return False
    url = VERIFY_URLS[config.CAPTCHA_PROVIDER]
    try:
        resp = requests.post(
            url,
            data={"secret": config.CAPTCHA_SECRET, "response": token, "remoteip": ip},
            timeout=8,
        )
        data = resp.json()
        return bool(data.get("success"))
    except Exception:
        return False
