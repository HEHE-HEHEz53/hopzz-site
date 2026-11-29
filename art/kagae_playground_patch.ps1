$ErrorActionPreference = 'Stop'

# ---------- 1) admin 路由：对话调试 + 保存 logit_bias ----------
$f = 'D:\DSH\work\kagae\admin\routes_admin.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$insert = @'
# ---------------------------------------------------------------- 模型对话调试

def _provider_of(c, model_row):
    if not model_row or not model_row["provider_config_id"]:
        return None
    prow = db.fetch_one(c, "SELECT * FROM provider_configs WHERE id = ? AND enabled = 1",
                        (model_row["provider_config_id"],))
    if not prow:
        return None
    return {
        "base_url": prow["base_url"],
        "api_key": security.decrypt_field(prow["api_key_encrypted"]),
        "timeout_seconds": prow["timeout_seconds"],
    }


def _clean_bias(raw) -> dict:
    """{"1234": 50} → 只保留合法 token id 与 -100..100 的整数偏置。"""
    if not isinstance(raw, dict):
        return {}
    result = {}
    for key, value in raw.items():
        key = str(key).strip()
        if not key.lstrip("-").isdigit():
            continue
        try:
            bias = int(value)
        except (TypeError, ValueError):
            continue
        if -100 <= bias <= 100:
            result[key] = bias
    return result


@bp.post("/admin/api/playground/chat")
@require_admin
def api_playground_chat():
    body = utils.json_body()
    messages = body.get("messages") or []
    if not isinstance(messages, list) or not messages:
        return utils.error("messages 不能为空", 400)
    c = hp.conn()
    model_row = None
    if body.get("model_id"):
        model_row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (int(body["model_id"]),))
    if not model_row:
        model_row = db.fetch_one(c, "SELECT * FROM models ORDER BY id LIMIT 1")
    if not model_row:
        return utils.error("还没有模型", 404)
    provider = _provider_of(c, model_row)
    if not provider:
        return utils.error("模型没有可用的供应商", 409)
    if not model_row["model_identifier"]:
        return utils.error("模型没有填上游模型名", 409)

    system_prompt = body.get("system_prompt")
    if system_prompt is None:
        system_prompt = model_row["system_prompt"] or ""
    bias = _clean_bias(body.get("logit_bias")) or _clean_bias(json.loads(model_row["logit_bias"] or "{}"))
    temperature = float(body.get("temperature", model_row["temperature"]))
    top_p = float(body.get("top_p", model_row["top_p"]))
    max_tokens = int(body.get("max_tokens", model_row["max_tokens"]))
    clean_messages = [{"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")}
                      for m in messages[-20:] if m.get("content")]

    try:
        reply = model_client.chat(provider, model_row["model_identifier"],
                                   ([{"role": "system", "content": system_prompt}] if system_prompt else []) + clean_messages,
                                   temperature=temperature, max_tokens=max_tokens, top_p=top_p, logit_bias=bias)
    except Exception as err:
        return jsonify({"ok": False, "error": "上游调用失败：" + str(err)[:200]}), 502

    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.playground",
                target_type="model", target_id=str(model_row["id"]), ip=utils.client_ip(),
                detail={"bias_tokens": list(bias.keys())})
    return jsonify({"ok": True, "reply": reply, "model": model_row["name"],
                    "logit_bias": bias, "temperature": temperature, "top_p": top_p})


@bp.post("/admin/api/models/<int:model_id>/logit-bias")
@require_admin
def api_model_logit_bias(model_id: int):
    body = utils.json_body()
    bias = _clean_bias(body.get("logit_bias") if "logit_bias" in body else body.get("bias"))
    c = hp.conn()
    row = db.fetch_one(c, "SELECT * FROM models WHERE id = ?", (model_id,))
    if not row:
        return utils.error("模型不存在", 404)
    new_version = int(row["current_version"] or 1) + 1
    db.execute(c, "UPDATE models SET logit_bias=?, current_version=?, updated_at=? WHERE id=?",
               (json.dumps(bias, ensure_ascii=False), new_version, hp.fmt(hp.now()), model_id))
    _version_model(model_id, "调整 Token 概率", "manual")
    hp.bump_cache_version("model_cache_version")
    audit.write(c, actor_type="admin", actor_id=hp.current_admin()["id"], action="model.logit_bias",
                target_type="model", target_id=str(model_id), ip=utils.client_ip(),
                detail={"tokens": len(bias), "version": new_version})
    return jsonify({"ok": True, "logit_bias": bias, "version": new_version})


'@
$anchor = '# ---------------------------------------------------------------- 审计'
if ($c.Contains($anchor)) {
  $c = $c.Replace($anchor, $insert + $anchor)
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  '  [OK] admin 路由已插入'
} else {
  '  [SKIP] 未找到审计锚点'
}

# ---------- 2) gateway pipeline：把 logit_bias 传给上游 ----------
$p = 'D:\DSH\work\kagae\gateway\pipeline.py'
$pc = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)
$old = @'
    payload = {
        "model": model["model_identifier"] or model["name"],
        "messages": ([{"role": "system", "content": system_prompt}] if system_prompt else []) + messages,
        "temperature": model["temperature"],
        "top_p": model["top_p"],
        "max_tokens": model["max_tokens"],
    }
'@
$new = @'
    payload = {
        "model": model["model_identifier"] or model["name"],
        "messages": ([{"role": "system", "content": system_prompt}] if system_prompt else []) + messages,
        "temperature": model["temperature"],
        "top_p": model["top_p"],
        "max_tokens": model["max_tokens"],
    }
    try:
        bias = json.loads(model.get("logit_bias") or "{}")
        if isinstance(bias, dict) and bias:
            payload["logit_bias"] = {str(k): int(v) for k, v in bias.items()
                                     if str(k).lstrip("-").isdigit() and -100 <= int(v) <= 100}
    except (ValueError, TypeError):
        pass
'@
if ($pc.Contains($old)) {
  $pc = $pc.Replace($old, $new)
  if ($pc -notmatch '^import json') { $pc = "import json`n" + $pc }
  [System.IO.File]::WriteAllText($p, $pc, (New-Object System.Text.UTF8Encoding $false))
  '  [OK] pipeline 透传 logit_bias'
} else {
  '  [SKIP] pipeline 未匹配'
}
