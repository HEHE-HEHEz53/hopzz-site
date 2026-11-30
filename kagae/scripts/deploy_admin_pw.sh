#!/bin/bash
set -euo pipefail
cp /tmp/auth.css /opt/kagae/acct/static/auth.css
cp /tmp/acct-admin.css /opt/kagae/acct/static/acct-admin.css
cp /tmp/admin.js /opt/kagae/admin/static/admin.js
cp /tmp/admin-login.html /opt/kagae/admin/templates/login.html
cp /tmp/reset_admin_password.sh /opt/kagae/scripts/reset_admin_password.sh
chown -R www-data:www-data /opt/kagae/acct /opt/kagae/admin /opt/kagae/scripts
chmod 755 /opt/kagae/scripts/reset_admin_password.sh
systemctl restart kagae-admin
sleep 2
systemctl is-active kagae-admin kagae-acct
echo "=== 重置管理员密码 ==="
bash /opt/kagae/scripts/reset_admin_password.sh
