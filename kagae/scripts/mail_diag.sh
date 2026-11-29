#!/bin/bash
set -u
cd /opt/kagae
echo "MODE=$(sed -n 's/^KAGAE_MAIL_MODE=//p' .env)"
echo "HOST=$(sed -n 's/^KAGAE_MAIL_HOST=//p' .env):$(sed -n 's/^KAGAE_MAIL_PORT=//p' .env)"
echo "USER=$(sed -n 's/^KAGAE_MAIL_USER=//p' .env)"
echo "FROM=$(sed -n 's/^KAGAE_MAIL_FROM=//p' .env)"
echo "DEV_SHOW_CODE=$(sed -n 's/^KAGAE_DEV_SHOW_CODE=//p' .env)"
echo "--- 发送测试 ---"
timeout 45 /opt/kagae/venv/bin/python scripts/test_mail.py > /tmp/mail_test.out 2>&1
echo "python exit=$?"
tail -25 /tmp/mail_test.out
echo "--- 最近邮件事务日志（如有）---"
tail -3 /opt/kagae/logs/mail.log 2>/dev/null
