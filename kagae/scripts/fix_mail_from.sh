#!/bin/bash
set -u
ENV=/opt/kagae/.env
# QQ/Foxmail 要求发件地址 == 认证账号
sed -i 's|^KAGAE_MAIL_FROM=.*|KAGAE_MAIL_FROM=hopzz@foxmail.com|' "$ENV"
chown www-data:www-data "$ENV"
chmod 600 "$ENV"
systemctl restart kagae-acct kagae-admin kagae-gateway kagae-chat kagae-worker-ops
sleep 2
cd /opt/kagae
timeout 45 /opt/kagae/venv/bin/python scripts/test_mail.py > /tmp/mail_test2.out 2>&1
echo "python exit=$?"
tail -8 /tmp/mail_test2.out
echo "--- 发件配置 ---"
grep -E '^KAGAE_MAIL_(MODE|USER|FROM)=' "$ENV"
