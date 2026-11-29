$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\gateway\routes_v1.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$code = @'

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
        return _responses_payload(request_id, model_name, text, 0, 0, "blocked")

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
    return _responses_payload(request_id, model_name, text, input_tokens, output_tokens, source)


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
'@

$anchor = '@bp.get("/v1/models")'
if ($c.Contains($anchor)) {
  $c = $c.Replace($anchor, $code.TrimStart() + "`n`n" + $anchor)
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  '  [OK] /v1/responses 已加入'
} else {
  '  [SKIP] 未找到锚点'
}
