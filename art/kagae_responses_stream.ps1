$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\gateway\routes_v1.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

# 1) 在 responses_api 里取 stream 标记
$c = $c.Replace(@'
    raw_input = body.get("input")
'@, @'
    want_stream = bool(body.get("stream"))
    raw_input = body.get("input")
'@)

# 2) 两处返回改为按 stream 分流
$c = $c.Replace(
  '        return _responses_payload(request_id, model_name, text, 0, 0, "blocked")',
  '        return _responses_reply(request_id, model_name, text, 0, 0, "blocked", want_stream)'
)
$c = $c.Replace(
  '    return _responses_payload(request_id, model_name, text, input_tokens, output_tokens, source)',
  '    return _responses_reply(request_id, model_name, text, input_tokens, output_tokens, source, want_stream)'
)

# 3) 插入分流函数与 SSE
$helpers = @'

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
'@
$anchor = "def _responses_payload("
if ($c.Contains($anchor)) {
  $c = $c.Replace($anchor, $helpers.TrimStart() + "`n`n`n" + $anchor)
} else { throw "找不到 _responses_payload" }

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
'  [OK] responses 流式已加'
