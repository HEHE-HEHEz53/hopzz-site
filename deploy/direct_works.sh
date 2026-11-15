#!/bin/bash
cd /opt/hopzz-api || exit 1
./venv/bin/python - <<'PY'
import sys
sys.path.insert(0, "/opt/hopzz-api")
import main
res = main.works_route()
print("works 数量:", len(res.get("works") or []))
for w in (res.get("works") or [])[:5]:
    print("  ", w.get("id"), w.get("name"), "| kind:", w.get("kind"))
print()
print("=== works 函数源码片段 ===")
import inspect
src = inspect.getsource(main.works_route)
print(src[-1200:])
PY
