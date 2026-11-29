"""审计写入（三库都有 audit_logs，结构一致）。"""
from __future__ import annotations

import json
import sqlite3
from typing import Any

# 禁止落库的字段名（审计里一旦出现就丢弃）
_SENSITIVE_KEYS = {
    "password", "password_hash", "old_password", "new_password",
    "code", "code_hash", "token", "token_hash", "access_token",
    "api_key", "api_key_encrypted", "secret", "client_secret",
    "captcha_token", "authorization",
}


def _clean(detail: Any) -> str:
    if detail is None:
        return "{}"

    def strip(value: Any) -> Any:
        if isinstance(value, dict):
            return {k: ("***" if str(k).lower() in _SENSITIVE_KEYS else strip(v)) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [strip(v) for v in value]
        if isinstance(value, str) and len(value) > 2000:
            return value[:2000] + "…"
        return value

    return json.dumps(strip(detail), ensure_ascii=False)[:8000]


def write(
    conn: sqlite3.Connection,
    *,
    actor_type: str,
    actor_id: int | None,
    action: str,
    target_type: str = "",
    target_id: str | int | None = None,
    ip: str = "",
    detail: Any = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_logs(actor_type, actor_id, action, target_type, target_id, ip, detail_json)"
        " VALUES (?,?,?,?,?,?,?)",
        (actor_type, actor_id, action, target_type, str(target_id) if target_id is not None else "", ip, _clean(detail)),
    )
    conn.commit()


def query(conn: sqlite3.Connection, *, limit: int = 100, offset: int = 0, action: str = "") -> list[sqlite3.Row]:
    if action:
        return list(conn.execute(
            "SELECT * FROM audit_logs WHERE action LIKE ? ORDER BY id DESC LIMIT ? OFFSET ?",
            (f"%{action}%", limit, offset),
        ))
    return list(conn.execute(
        "SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?", (limit, offset)
    ))
