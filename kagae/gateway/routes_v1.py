"""OpenAI 兼容网关 /v1/*。"""
from __future__ import annotations

import json
import time
import uuid

from flask import Blueprint, jsonify, request

from shared import config, db

from . import helpers as hp, pipeline

bp = Blueprint("v1", __name__)

_catalog = {"at": 0.0, "data": {"items": []}}
_sensitive = {"at": 0.0, "data": {"words": [], "version": 0, "defense_response": ""}}


def _refresh(store: dict, loader, ttl: float = 5.0):
    if time.time() - store["at"] > ttl:
        store["data"] = loader()
        store["at"] = time.time()
    return store["data"]


def catalog() -> dict:
    return _refresh(_catalog, lambda: hp.admin_models("b"))


def sensitive() -> dict:
    return _refresh(_sensitive, hp.admin_sensitive, ttl=2.0)


def _oai_response(model_name: str, text: str, input_tokens: int, output_tokens: int, source: str, request_id: str):
    return jsonify({
        "id": request_id,
        "object": "chat.completion",
        "created": int(time.time()),
        "model": model_name,
        "choices": [{
            "index": 0,
            "message": {"role": "assistant", "content": text},
            "finish_reason": "stop",
        }],
        "usage": {
            "prompt_tokens": input_tokens,
            "completion_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
        },
        "kagae": {"source": source},
    })


def _reply(model_name, text, input_tokens, output_tokens, source, request_id, want_stream):
    if want_stream:
        return _sse_response(model_name, text, input_tokens, output_tokens, source, request_id)
    return _oai_response(model_name, text, input_tokens, output_tokens, source, request_id)


def _sse_response(model_name, text, input_tokens, output_tokens, source, request_id):
    """把完整回复切块，按 OpenAI SSE 格式吐出（兼容 stream=true 的客户端）。"""
    from flask import Response

    created = int(time.time())
    pieces = []
    step = 6
    for i in range(0, len(text), step):
        pieces.append(text[i:i + step])
    if not pieces:
        pieces = [""]

    def gen():
        base = {"id": request_id, "object": "chat.completion.chunk", "created": created,
                "model": model_name}
        first = dict(base)
        first["choices"] = [{"index": 0, "delta": {"role": "assistant", "content": ""}, "finish_reason": None}]
        yield "data: " + json.dumps(first, ensure_ascii=False) + "\n\n"
        for piece in pieces:
            chunk = dict(base)
            chunk["choices"] = [{"index": 0, "delta": {"content": piece}, "finish_reason": None}]
            yield "data: " + json.dumps(chunk, ensure_ascii=False) + "\n\n"
        last = dict(base)
        last["choices"] = [{"index": 0, "delta": {}, "finish_reason": "stop"}]
        last["usage"] = {"prompt_tokens": input_tokens, "completion_tokens": output_tokens,
                         "total_tokens": input_tokens + output_tokens}
        last["kagae"] = {"source": source}
        yield "data: " + json.dumps(last, ensure_ascii=False) + "\n\n"
        yield "data: [DONE]\n\n"

    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no",
                             "Connection": "keep-alive"})


@bp.post("/v1/chat/completions")
def chat_completions():
    key, err = hp.key_from_request()
    if not key:
        return jsonify({"error": {"message": err, "type": "auth_error"}}), 401

    body = request.get_json(silent=True) or {}
    model_name = str(body.get("model") or "").strip()
    messages = body.get("messages")
    if not model_name or not isinstance(messages, list) or not messages:
        return jsonify({"error": {"message": "model 与 messages 必填", "type": "invalid_request"}}), 400
    want_stream = bool(body.get("stream"))
    if body.get("stream_options"):
        want_stream = True

    account = hp.acct_account(key["account_id"])
    if not account or account.get("status") != "active":
        return jsonify({"error": {"message": "账户不可用", "type": "account_error"}}), 403

    model = next((m for m in catalog()["items"] if m["name"] == model_name), None)
    if not model:
        return jsonify({"error": {"message": "模型不存在或未开放", "type": "model_error"}}), 404

    request_id = "req_" + uuid.uuid4().hex
    user_text = ""
    for message in reversed(messages):
        if message.get("role") == "user":
            user_text = str(message.get("content") or "")
            break

    # 1) 敏感词硬拦截
    defense = sensitive()
    hit = pipeline.hit_sensitive(user_text, defense.get("words", []))
    if hit:
        pipeline.record_request(request_id=request_id, developer_id=key["developer_id"],
                                account_id=key["account_id"], key_id=key["id"], model_name=model_name,
                                source="b", status="blocked")
        db.execute(hp.conn(),
                   "INSERT INTO request_blocks(source, account_id, model_name, reason) VALUES ('b',?,?,?)",
                   (key["account_id"], model_name, "sensitive"))
        return _reply(model_name, defense.get("defense_response") or "通讯已切断。", 0, 0, "blocked", request_id, want_stream)

    # 2) 免费额度 → 超额后用一人付权益（付费模式）
    plan = hp.current_plan(key["developer_id"])
    used = pipeline.monthly_tokens(key["developer_id"])
    quota = int(plan.get("quota_tokens_per_month") or 0) if plan else 0
    over_quota = quota <= 0 or used >= quota
    paid_mode = False
    if over_quota and config.OPCPAY_ENFORCE:
        from .routes_billing import gate as billing_gate, purchase_link as billing_link

        granted, quota = billing_gate(key["developer_id"])
        if not granted:
            link = billing_link(key["developer_id"])
            body = {
                "message": "免费额度已用完，请先充值额度",
                "type": "payment_required",
                "quota_yuan": (quota or {}).get("quota_yuan", 0),
                "checkout_url": link.get("checkout_url", ""),
                "order_id": link.get("id"),
            }
            return jsonify({"error": body}), 402
        paid_mode = True
    elif over_quota and hp.balance_of(key["developer_id"]) <= 0:
        return jsonify({"error": {"message": "本月免费额度已用完，请充值", "type": "quota_exceeded"}}), 429

    # 3) 本地知识库
    local_reply = ""
    if model.get("knowledge_enabled"):
        items = hp.admin_knowledge(model.get("id"))
        local_reply = pipeline.local_knowledge_reply(user_text, items)

    # 4) 外部模型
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
                detail["model"], detail["provider"], messages,
                detail.get("system_prompt") or "",
            )
            source = "external"
        except Exception:
            text = ""

    if not text:
        detail = detail or {}
        text = detail.get("defense_response") or "通讯中断，请稍后再试。"
        source = "fallback"
        output_tokens = pipeline.estimate_tokens(text)

    # 5) 计费：付费模式已在请求前核销；非强制模式下按余额扣
    if over_quota and not paid_mode and not config.OPCPAY_ENFORCE:
        cents = pipeline.price_cents(model, input_tokens, output_tokens)
        if cents > 0:
            pipeline.charge(key["developer_id"], cents)

    pipeline.record_request(request_id=request_id, developer_id=key["developer_id"], account_id=key["account_id"],
                            key_id=key["id"], model_name=model_name, source="b",
                            status="ok" if source != "fallback" else "error",
                            input_tokens=input_tokens, output_tokens=output_tokens, latency_ms=int(latency))
    if paid_mode:
        from .routes_billing import record_usage

        record_usage(key["developer_id"], int(input_tokens + output_tokens), request_id, model_name)
    return _reply(model_name, text, input_tokens, output_tokens, source, request_id, want_stream)


@bp.post("/v1/responses")
def responses_api():
    """OpenAI Responses API 的最小兼容实现（部分客户端会先试这个接口）。"""
    key, err = hp.key_from_request()
    if not key:
        return jsonify({"error": {"message": err, "type": "auth_error"}}), 401

    body = request.get_json(silent=True) or {}
    model_name = str(body.get("model") or "").strip()
    if not model_name:
        return jsonify({"error": {"message": "model 必填", "type": "invalid_request"}}), 400

    want_stream = bool(body.get("stream"))
    raw_input = body.get("input")
    messages = []
    if isinstance(raw_input, list):
        for item in raw_input[-20:]:
            if isinstance(item, dict):
                role = str(item.get("role") or "user")
                content = item.get("content")
                if isinstance(content, list):
                    content = "".join(str(p.get("text") or "") for p in content if isinstance(p, dict))
                if content:
                    messages.append({"role": role, "content": str(content)})
    elif isinstance(raw_input, str) and raw_input.strip():
        messages = [{"role": "user", "content": raw_input.strip()}]
    if not messages and isinstance(body.get("messages"), list):
        messages = body["messages"]

    model = next((m for m in catalog()["items"] if m["name"] == model_name), None)
    if not model:
        return jsonify({"error": {"message": "模型不存在或未开放", "type": "model_error"}}), 404

    account = hp.acct_account(key["account_id"])
    if not account or account.get("status") != "active":
        return jsonify({"error": {"message": "账户不可用", "type": "account_error"}}), 403

    request_id = "resp_" + uuid.uuid4().hex
    user_text = next((str(m.get("content") or "") for m in reversed(messages) if m.get("role") == "user"), "")
    defense = sensitive()
    hit = pipeline.hit_sensitive(user_text, defense.get("words", []))
    if hit:
        text = defense.get("defense_response") or "通讯已切断。"
        pipeline.record_request(request_id=request_id, developer_id=key["developer_id"],
                                account_id=key["account_id"], key_id=key["id"], model_name=model_name,
                                source="b", status="blocked")
        return _responses_reply(request_id, model_name, text, 0, 0, "blocked", want_stream)

    plan = hp.current_plan(key["developer_id"])
    used = pipeline.monthly_tokens(key["developer_id"])
    quota = int(plan.get("quota_tokens_per_month") or 0) if plan else 0
    over_quota = quota <= 0 or used >= quota
    paid_mode = False
    if over_quota and config.OPCPAY_ENFORCE:
        from .routes_billing import gate as billing_gate, purchase_link as billing_link

        granted, q = billing_gate(key["developer_id"])
        if not granted:
            link = billing_link(key["developer_id"])
            return jsonify({"error": {"message": "免费额度已用完，请先充值额度", "type": "payment_required",
                                      "checkout_url": link.get("checkout_url", "")}}), 402
        paid_mode = True

    local_reply = ""
    if model.get("knowledge_enabled"):
        local_reply = pipeline.local_knowledge_reply(user_text, hp.admin_knowledge(model.get("id")))
    detail = hp.admin_model(model_name)
    text = ""
    source = "fallback"
    input_tokens = pipeline.estimate_tokens(user_text)
    output_tokens = 0
    if local_reply:
        text, source = local_reply, "local_kb"
    elif detail and detail.get("provider") and detail["provider"].get("enabled"):
        try:
            text, input_tokens, output_tokens, _lat = pipeline.call_external(
                detail["model"], detail["provider"], messages, detail.get("system_prompt") or "")
            source = "external"
        except Exception:
            text = ""
    if not text:
        text = (detail or {}).get("defense_response") or "通讯中断，请稍后再试。"
        source = "fallback"
        output_tokens = pipeline.estimate_tokens(text)

    pipeline.record_request(request_id=request_id, developer_id=key["developer_id"], account_id=key["account_id"],
                            key_id=key["id"], model_name=model_name, source="b",
                            status="ok" if source != "fallback" else "error",
                            input_tokens=input_tokens, output_tokens=output_tokens)
    if paid_mode:
        from .routes_billing import record_usage

        record_usage(key["developer_id"], int(input_tokens + output_tokens), request_id, model_name)
    return _responses_reply(request_id, model_name, text, input_tokens, output_tokens, source, want_stream)


def _responses_reply(resp_id, model_name, text, input_tokens, output_tokens, source, want_stream):
    if not want_stream:
        return _responses_payload(resp_id, model_name, text, input_tokens, output_tokens, source)
    from flask import Response
    import time as _time

    created = int(_time.time())
    full = {
        "id": resp_id,
        "object": "response",
        "created_at": created,
        "model": model_name,
        "status": "completed",
        "output": [{
            "type": "message",
            "id": "msg_" + resp_id[5:],
            "role": "assistant",
            "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}],
        }],
        "output_text": text,
        "usage": {"input_tokens": input_tokens, "output_tokens": output_tokens,
                  "total_tokens": input_tokens + output_tokens},
        "kagae": {"source": source},
    }

    def gen():
        step = 6
        for i in range(0, len(text), step):
            piece = text[i:i + step]
            payload = {"type": "response.output_text.delta", "delta": piece,
                       "item_id": "msg_" + resp_id[5:], "output_index": 0, "content_index": 0}
            yield "event: response.output_text.delta\ndata: " + json.dumps(payload, ensure_ascii=False) + "\n\n"
        done = {"type": "response.completed", "response": full}
        yield "event: response.completed\ndata: " + json.dumps(done, ensure_ascii=False) + "\n\n"

    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no",
                             "Connection": "keep-alive"})


def _responses_payload(resp_id: str, model_name: str, text: str, input_tokens: int, output_tokens: int, source: str):
    import time as _time

    return jsonify({
        "id": resp_id,
        "object": "response",
        "created_at": int(_time.time()),
        "model": model_name,
        "status": "completed",
        "output": [{
            "type": "message",
            "id": "msg_" + resp_id[5:],
            "role": "assistant",
            "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}],
        }],
        "output_text": text,
        "usage": {"input_tokens": input_tokens, "output_tokens": output_tokens,
                  "total_tokens": input_tokens + output_tokens},
        "kagae": {"source": source},
    })

@bp.get("/v1/models")
def models():
    key, err = hp.key_from_request()
    if not key:
        return jsonify({"error": {"message": err, "type": "auth_error"}}), 401
    data = catalog()
    return jsonify({
        "object": "list",
        "data": [{
            "id": m["name"],
            "object": "model",
            "created": 0,
            "owned_by": "kagae",
            "display_name": m["display_name"],
        } for m in data.get("items", [])],
    })


@bp.get("/v1/models/<name>")
def model_one(name: str):
    key, err = hp.key_from_request()
    if not key:
        return jsonify({"error": {"message": err, "type": "auth_error"}}), 401
    model = next((m for m in catalog()["items"] if m["name"] == name), None)
    if not model:
        return jsonify({"error": {"message": "模型不存在", "type": "model_error"}}), 404
    return jsonify({"id": model["name"], "object": "model", "owned_by": "kagae",
                    "display_name": model["display_name"], "context_window": model["context_window"]})


@bp.get("/v1/usage")
def usage():
    key, err = hp.key_from_request()
    if not key:
        return jsonify({"error": {"message": err, "type": "auth_error"}}), 401
    month = hp.now().strftime("%Y-%m")
    row = db.fetch_one(
        hp.conn(),
        "SELECT COALESCE(SUM(request_count),0) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,"
        " COALESCE(SUM(output_tokens),0) AS output_tokens, COALESCE(SUM(blocked_count),0) AS blocked"
        " FROM usage_daily WHERE api_key_id = ? AND date LIKE ?",
        (key["id"], month + "%"),
    )
    plan = hp.current_plan(key["developer_id"])
    return jsonify({
        "ok": True,
        "requests": row["requests"],
        "input_tokens": row["input_tokens"],
        "output_tokens": row["output_tokens"],
        "blocked": row["blocked"],
        "quota_tokens_per_month": int(plan.get("quota_tokens_per_month") or 0) if plan else 0,
        "balance_cents": pipeline.balance_of(key["developer_id"]),
    })


@bp.get("/v1/health")
def health():
    return jsonify({"ok": True, "version": "0.1.0"})
