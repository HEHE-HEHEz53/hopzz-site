$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\gateway\routes_v1.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

# 1) 去掉 stream 400 拒绝，改为标记
$c = $c.Replace(@'
    if body.get("stream"):
        return jsonify({"error": {"message": "暂不支持流式，stream 请传 false", "type": "invalid_request"}}), 400
'@, @'
    want_stream = bool(body.get("stream"))
    if body.get("stream_options"):
        want_stream = True
'@)

# 2) 拦截分支也走 SSE
$c = $c.Replace(
    '        return _oai_response(model_name, defense.get("defense_response") or "通讯已切断。", 0, 0, "blocked", request_id)',
    '        return _reply(model_name, defense.get("defense_response") or "通讯已切断。", 0, 0, "blocked", request_id, want_stream)'
)

# 3) 最终分支
$c = $c.Replace(
    '    return _oai_response(model_name, text, input_tokens, output_tokens, source, request_id)',
    '    return _reply(model_name, text, input_tokens, output_tokens, source, request_id, want_stream)'
)

# 4) 插入 _reply + _sse 生成器（放在 _oai_response 之后）
$helpers = @'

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
'@
$anchor = "def chat_completions():"
if ($c.Contains($anchor)) {
  $c = $c.Replace($anchor, $helpers.TrimStart() + "`n`n`n" + $anchor)
} else { throw "找不到 chat_completions" }

# 需要 json 模块
if ($c.IndexOf('import json') -lt 0) { $c = "import json`n" + $c }

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
'  [OK] 流式支持已加入'
