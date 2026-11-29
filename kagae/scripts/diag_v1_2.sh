#!/bin/bash
set -u
KEY="kg-EFvV_IsXLSJrCkZSBKnXSSCWx6jFHaci"
echo "=== /v1/models ==="
curl -s --max-time 20 -H "Authorization: Bearer $KEY" https://kagae.hopzz.top/v1/models | head -c 300; echo
echo "=== /v1/chat/completions ==="
cat > /tmp/chat.json <<'JSON'
{"model":"kagae-0145","messages":[{"role":"user","content":"你好"}]}
JSON
curl -s --max-time 60 -o /tmp/chat.out -w 'HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/chat/completions \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/chat.json
head -c 400 /tmp/chat.out; echo
echo "=== /v1/responses（当前支持情况）==="
cat > /tmp/resp.json <<'JSON'
{"model":"kagae-0145","input":"你好"}
JSON
curl -s --max-time 20 -o /tmp/resp.out -w 'HTTP %{http_code}\n' -X POST https://kagae.hopzz.top/v1/responses \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data-binary @/tmp/resp.json
head -c 200 /tmp/resp.out; echo
