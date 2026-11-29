#!/bin/bash
set -euo pipefail
cp /tmp/routes_billing.py /opt/kagae/gateway/routes_billing.py
cp /tmp/checkout.html /opt/kagae/gateway/templates/checkout.html
cp /tmp/portal.js /opt/kagae/gateway/static/portal.js
cp /tmp/004_order_expiry.sql /opt/kagae/migrations/gateway/004_order_expiry.sql
chown -R www-data:www-data /opt/kagae/gateway /opt/kagae/migrations
cd /opt/kagae
/opt/kagae/venv/bin/python - <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db, config
db.ensure_all()
print('migrated')
PY
systemctl restart kagae-gateway
sleep 2
systemctl is-active kagae-gateway
curl -s -o /dev/null -w 'health:%{http_code}\n' http://127.0.0.1:8003/health
