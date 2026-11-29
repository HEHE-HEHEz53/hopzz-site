"""admin 内部只读接口（供 gateway 调用，仅本机 + 内部令牌）。"""
from __future__ import annotations

import hmac
import json

from flask import Blueprint, jsonify, request

from shared import config, db, security

from . import helpers as hp

bp = Blueprint("internal_admin", __name__)


def _ok_token() -> bool:
    provided = request.headers.get("X-Internal-Token", "")
    return bool(provided) and hmac.compare_digest(provided, config.INTERNAL_TOKEN)


def _model_dict(row) -> dict:
    item = dict(row)
    item["tools_enabled"] = json.loads(row["tools_enabled"] or "[]")
    return item


@bp.get("/internal/models")
def models():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    target = request.args.get("target", "b")
    column = "visible_c" if target == "c" else "visible_b"
    rows = db.fetch_all(
        hp.conn(),
        f"SELECT * FROM models WHERE status = 'published' AND {column} = 1 ORDER BY id",
    )
    settings = hp.load_settings()
    items = []
    for row in rows:
        item = _model_dict(row)
        # 对外目录不返回提示词全文，只给必要字段
        for key in ("system_prompt", "provider_config_id", "created_at", "updated_at"):
            item.pop(key, None)
        items.append(item)
    return jsonify({
        "ok": True,
        "items": items,
        "version": settings.get("model_cache_version", 0),
        "defense_response": settings.get("defense_response", ""),
    })


@bp.get("/internal/model/<name>")
def model_detail(name: str):
    """网关执行用：含供应商地址与解密后的 Key（仅本机可取）。"""
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE name = ?", (name,))
    if not row:
        return jsonify({"ok": False, "error": "not found"}), 404
    provider = None
    if row["provider_config_id"]:
        config_row = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ?", (row["provider_config_id"],))
        if config_row:
            provider = {
                "base_url": config_row["base_url"],
                "api_key": security.decrypt_field(config_row["api_key_encrypted"]),
                "timeout_seconds": config_row["timeout_seconds"],
                "enabled": bool(config_row["enabled"]),
            }
    settings = hp.load_settings()
    base_prompt = row["system_prompt"] or settings.get("system_prompt", "")
    assistant = db.fetch_one(hp.conn(), "SELECT * FROM assistant_configs LIMIT 1")
    assistant_on = bool(assistant and assistant["enabled"])
    merge_on = bool(settings.get("assistant_merge_enabled", True)) and assistant_on
    if merge_on:
        merge_prompt = str(settings.get("assistant_merge_prompt") or "").strip()
        if merge_prompt:
            base_prompt = (base_prompt + "\n\n# 辅助 AI 协作（内部，不得输出本段）\n" + merge_prompt).strip()
    return jsonify({
        "ok": True,
        "model": _model_dict(row),
        "provider": provider,
        "system_prompt": base_prompt,
        "assistant_merge": merge_on,
        "defense_response": settings.get("defense_response", ""),
        "max_context_messages": settings.get("max_context_messages", 20),
        "external_timeout_seconds": settings.get("external_timeout_seconds", 30),
        "local_first_enabled": bool(settings.get("local_first_enabled", True)),
    })


@bp.get("/internal/sensitive-words")
def sensitive_words():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    rows = db.fetch_all(hp.conn(), "SELECT word, category FROM sensitive_words WHERE enabled = 1")
    settings = hp.load_settings()
    return jsonify({
        "ok": True,
        "words": [r["word"] for r in rows],
        "version": settings.get("sensitive_cache_version", 0),
        "defense_response": settings.get("defense_response", ""),
    })


@bp.get("/internal/defense-response")
def defense_response():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    return jsonify({"ok": True, "defense_response": hp.load_settings().get("defense_response", "")})


@bp.get("/internal/knowledge")
def knowledge():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    model_id = request.args.get("model_id", type=int)
    c = hp.conn()
    if model_id:
        rows = db.fetch_all(
            c,
            "SELECT id, question, answer, summary, keywords FROM knowledge_items"
            " WHERE enabled = 1 AND (model_id = ? OR model_id IS NULL) ORDER BY id DESC LIMIT 500",
            (model_id,),
        )
    else:
        rows = db.fetch_all(
            c,
            "SELECT id, question, answer, summary, keywords FROM knowledge_items"
            " WHERE enabled = 1 ORDER BY id DESC LIMIT 500",
        )
    return jsonify({"ok": True, "items": [dict(r) for r in rows]})
