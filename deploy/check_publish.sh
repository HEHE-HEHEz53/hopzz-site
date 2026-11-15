#!/bin/bash
echo "=== entry.json 内容 ==="
for d in /srv/files/发布/*/; do
  echo "--- $d"
  ls -la "$d"
  cat "$d/entry.json" 2>/dev/null | head -20
  echo
done
echo "=== 用主站解释器实测 _publish_entry ==="
cd /opt/hopzz-api || exit 1
./venv/bin/python - <<'PY'
import sys, json
sys.path.insert(0, "/opt/hopzz-api")
import main
from pathlib import Path
print("PUBLISH_ROOT:", main.PUBLISH_ROOT, main.PUBLISH_ROOT.is_dir())
for d in sorted(main.PUBLISH_ROOT.iterdir()):
    if d.is_dir():
        print(d.name, "->", main._publish_entry(d))
PY
