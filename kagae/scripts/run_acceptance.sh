#!/bin/bash
# 第 11 章验收：依次跑全部冒烟脚本，汇总结果
set -uo pipefail
cd /opt/kagae
bash /opt/kagae/scripts/cleanup_test_rows.sh >/dev/null 2>&1 || true

PASS=0
FAIL=0
SUMMARY=""

run() {
  local name="$1"
  local script="$2"
  echo
  echo "################ $name ################"
  local out
  out=$(/opt/kagae/venv/bin/python "$script" 2>&1)
  local code=$?
  echo "$out" | tail -6
  local line
  line=$(echo "$out" | grep -E "^结果：" | tail -1)
  if [ -z "$line" ]; then line="结果：脚本异常退出 code=$code"; fi
  SUMMARY="$SUMMARY$name|$line|$code"$'\n'
  if [ "$code" = "0" ]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); fi
  sleep 6
}

run "P1 账户中心 + SSO" scripts/smoke_acct.py
run "P2 A 管理台" scripts/smoke_admin.py
run "P3 开放平台 + 网关" scripts/smoke_gateway.py`nrun "P3b 充值订单与失效" scripts/smoke_order_expiry.py
run "P4 聊天站" scripts/smoke_chat.py
run "P5 自动学习 + workers" scripts/smoke_learn.py
run "P6 账户中心管理员" scripts/smoke_acct_admin.py

echo
echo "################ 汇总 ################"
echo "$SUMMARY" | while IFS='|' read -r name line code; do
  [ -z "$name" ] && continue
  if [ "$code" = "0" ]; then
    echo "  ✅ $name — $line"
  else
    echo "  ❌ $name — $line"
  fi
done
echo
echo "脚本通过：$PASS，失败：$FAIL"
ls -l /opt/kagae/backups/ | tail -3
