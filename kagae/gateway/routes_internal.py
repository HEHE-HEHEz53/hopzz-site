"""gateway 内部接口：供 chat 服务调用（不对外）。"""
from __future__ import annotations

import hmac
import uuid

from flask import Blueprint, jsonify, request

from shared import config, db

from . import helpers as hp
from . import pipeline
from .routes_v1 import catalog, sensitive

bp = Blueprint("gateway_internal", __name__)


def _ok_token() -> bool:
    provided = request.headers.get("X-Internal-Token", "")
    return bool(provided) and hmac.compare_digest(provided, config.INTERNAL_TOKEN)


@bp.post("/internal/chat")
def internal_chat():
    if not _ok_token():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    body = request.get_json(silent=True) or {}
    account_id = int(body.get("account_id") or 0)
    model_name = str(body.get("model") or "")
    messages = body.get("messages") or []
    if not account_id or not model_name or not isinstance(messages, list) or not messages:
        return jsonify({"ok": False, "error": "参数不完整"}), 400

    model = next((m for m in catalog().get("items", []) if m["name"] == model_name), None)
    if not model:
        return jsonify({"ok": False, "error": "模型不可用"}), 404

    request_id = "chat_" + uuid.uuid4().hex
    user_text = ""
    for message in reversed(messages):
        if message.get("role") == "user":
            user_text = str(message.get("content") or "")
            break

    defense = sensitive()
    hit = pipeline.hit_sensitive(user_text, defense.get("words", []))
    if hit:
        pipeline.record_request(request_id=request_id, developer_id=None, account_id=account_id,
                                key_id=None, model_name=model_name, source="c", status="blocked")
        db.execute(hp.conn(),
                   "INSERT INTO request_blocks(source, account_id, model_name, reason) VALUES ('c',?,?,?)",
                   (account_id, model_name, "sensitive"))
        return jsonify({"ok": True, "blocked": True, "request_id": request_id,
                        "reply": defense.get("defense_response") or "通讯已切断。", "source": "blocked"})

    local_reply = ""
    if model.get("knowledge_enabled"):
        local_reply = pipeline.local_knowledge_reply(user_text, hp.admin_knowledge(model.get("id")))

    detail = hp.admin_model(model_name)
    text = ""
    source = "fallback"
    input_tokens = pipeline.estimate_tokens(user_text)
    output_tokens = 0
    latency = 0
    if local_reply:
        text, source = local_reply, "local_kb"
    elif detail and detail.get("provider") and detail["provider"].get("enabled"):
        try:
            text, input_tokens, output_tokens, latency = pipeline.call_external(
                detail["model"], detail["provider"], messages, detail.get("system_prompt") or "")
            source = "external"
        except Exception:
            text = ""
    if not text:
        text = (detail or {}).get("defense_response") or "通讯中断，请稍后再试。"
        source = "fallback"
        output_tokens = pipeline.estimate_tokens(text)

    pipeline.record_request(request_id=request_id, developer_id=None, account_id=account_id, key_id=None,
                            model_name=model_name, source="c",
                            status="ok" if source != "fallback" else "error",
                            input_tokens=input_tokens, output_tokens=output_tokens, latency_ms=int(latency))
    return jsonify({"ok": True, "blocked": False, "request_id": request_id, "reply": text,
                    "source": source, "usage": {"input": input_tokens, "output": output_tokens}})