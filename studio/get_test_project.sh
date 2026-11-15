#!/bin/bash
set -uo pipefail
COOKIE=$(bash /root/debug_cookie.sh)
J=/tmp/studio.cookie
rm -f "$J"
echo "cookie=${COOKIE:0:20}..."
PID=$(curl -s -b "hopzz_studio=$COOKIE" "https://studio.hopzz.top/api/projects?limit=5" | python3 -c "
import json,sys
d=json.load(sys.stdin)
items=d.get('projects') or d.get('items') or []
print(items[0]['id'] if items else '')
")
echo "project=$PID"
echo "$PID" > /tmp/studio_project.txt
