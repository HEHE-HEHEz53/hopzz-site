"""请求/响应小工具，避免每个路由重复写。"""
from __future__ import annotations

import json
import re
from typing import Any

from flask import Request, jsonify, request


def json_body(req: Request | None = None) -> dict:
    req = req or request
    if req.is_json:
        data = req.get_json(silent=True)
        return data if isinstance(data, dict) else {}
    return {k: v for k, v in req.form.items()}


def error(message: str, status: int = 400):
    return jsonify({"ok": False, "error": message}), status


def ok(**payload):
    body = {"ok": True}
    body.update(payload)
    return jsonify(body)


def client_ip(req: Request | None = None) -> str:
    req = req or request
    forwarded = req.headers.get("X-Real-IP") or req.headers.get("X-Forwarded-For", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return req.remote_addr or ""


def ip_hash(ip: str) -> str:
    import hashlib

    return hashlib.sha256(ip.encode("utf-8")).hexdigest()[:16] if ip else ""


def clean_text(value: Any, max_len: int = 2000) -> str:
    text = str(value or "").strip()
    text = text.replace("\x00", "")
    return text[:max_len]


def valid_email(email: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", email or ""))


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()
