#!/bin/bash
cd /opt/hopzz-studio || exit 1
echo "=== 安装测试依赖 ==="
./venv/bin/pip install --quiet httpx2 2>&1 | tail -3
./venv/bin/python -c 'import httpx2; print("httpx2 ok")' 2>&1 | tail -2
echo
echo "=== 冒烟测试 ==="
./venv/bin/python server/smoke_plugins.py 2>&1 | tail -50
