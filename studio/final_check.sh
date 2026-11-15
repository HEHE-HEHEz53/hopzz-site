#!/bin/bash
set -uo pipefail
B=https://studio.hopzz.top
C=$(bash /root/debug_cookie.sh)
J="hopzz_studio=$C"

echo "=== 静态资源 ==="
for f in workbench.js workbench.css console.js console.css panels.js panels.css; do
  printf '  %-14s %s\n' "$f" "$(curl -s -o /dev/null -w '%{http_code}' "$B/static/$f?v=1")"
done
echo
echo "=== 新接口（带登录）==="
printf '  /api/plugins   %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -b "$J" "$B/api/plugins")"
printf '  /api/system    %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -b "$J" "$B/api/system")"
printf '  /api/publish   %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -b "$J" "$B/api/publish")"
echo
echo "=== 插件数 / 能力 ==="
curl -s -b "$J" "$B/api/plugins" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print('  插件数:', d['count'])
print('  示例:', ', '.join(p['label']+'('+','.join(p['capabilities'])+')' for p in d['plugins'][:4]))
"
echo
echo "=== 未登录访问新接口（应 401）==="
printf '  /api/plugins %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/plugins")"
echo
echo "=== 服务 ==="
systemctl is-active hopzz-studio hopzz-api
