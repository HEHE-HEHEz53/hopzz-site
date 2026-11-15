#!/bin/bash
set -uo pipefail

echo "=== 1. 修复属主 ==="
chown -R www-data:www-data /srv/files/工作站 /srv/files/发布 2>/dev/null
echo "  已 chown www-data:www-data /srv/files/工作站 /srv/files/发布"

echo
echo "=== 2. 清理测试项目（只删 p-20261115-*，保留用户项目）==="
for d in /srv/files/工作站/p-20261115-*; do
  [ -d "$d" ] || continue
  name=$(python3 -c "import json;print(json.load(open('$d/project.json'))['name'])" 2>/dev/null || echo '?')
  echo "  删除 $(basename "$d") ($name)"
  rm -rf "$d"
done

echo
echo "=== 3. 剩余项目 ==="
for d in /srv/files/工作站/*/; do
  [ -f "$d/project.json" ] || continue
  name=$(python3 -c "import json;print(json.load(open('$d/project.json'))['name'])" 2>/dev/null || echo '?')
  owner=$(stat -c '%U' "$d/project.json")
  echo "  $(basename "$d") | $name | 属主 $owner"
done

echo
echo "=== 4. 验证写权限 ==="
P=$(ls -d /srv/files/工作站/*/ | head -1)
sudo -u www-data touch "$P/.write-test" 2>&1 && echo "  www-data 可写: 是" && rm -f "$P/.write-test" || echo "  www-data 可写: 否"
