#!/bin/bash
# 配置真实发信：HOST / PORT / USER / PASS / FROM 用环境变量传入
set -euo pipefail
ENV=/opt/kagae/.env

: "${SMTP_HOST:?SMTP_HOST 未设置}"
: "${SMTP_USER:?SMTP_USER 未设置}"
: "${SMTP_PASS:?SMTP_PASS 未设置}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_FROM="${SMTP_FROM:-$SMTP_USER}"
SMTP_SSL="${SMTP_SSL:-1}"

# QQ / Foxmail 要求「发件地址 == 认证账号」，否则会 501
case "$SMTP_HOST" in
  *qq.com*|*foxmail.com*)
    if [ "$SMTP_FROM" != "$SMTP_USER" ]; then
      echo "注意：QQ/Foxmail 要求发件地址与登录账号一致，已改为 $SMTP_USER"
      SMTP_FROM="$SMTP_USER"
    fi
    ;;
esac

set_kv() {
  local key="$1" value="$2"
  if grep -q "^${key}=" "$ENV"; then
    python3 - "$ENV" "$key" "$value" <<'PY'
import sys
path, key, value = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(path, encoding='utf-8').read().splitlines()
out = []
for line in lines:
    if line.startswith(key + '='):
        out.append(key + '=' + value)
    else:
        out.append(line)
open(path, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
PY
  else
    echo "${key}=${value}" >> "$ENV"
  fi
}

set_kv KAGAE_MAIL_MODE smtp
set_kv KAGAE_MAIL_HOST "$SMTP_HOST"
set_kv KAGAE_MAIL_PORT "$SMTP_PORT"
set_kv KAGAE_MAIL_USER "$SMTP_USER"
set_kv KAGAE_MAIL_PASSWORD "$SMTP_PASS"
set_kv KAGAE_MAIL_FROM "$SMTP_FROM"
set_kv KAGAE_MAIL_SSL "$SMTP_SSL"
set_kv KAGAE_DEV_SHOW_CODE 0
chmod 600 "$ENV"
chown www-data:www-data "$ENV"

systemctl restart kagae-acct kagae-admin kagae-gateway kagae-chat kagae-worker-ops
sleep 2
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
from shared import config, mailer
ok = mailer.deliver(config.MAIL_FROM, "register", code="000000")
print("测试邮件发送:", "成功" if ok else "失败（检查授权码/端口/发件地址）")
PY