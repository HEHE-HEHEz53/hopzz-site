#!/bin/bash
# Kagae 部署脚本（在服务器上执行）
# 前置：代码包已上传到 /root/kagae-src.tar.gz（内容为 kagae 目录里的文件，含 shared/ 等）
set -euo pipefail

SRC=/root/kagae-src.tar.gz
DEST=/opt/kagae
DOMAINS_MAIN=kagae.hopzz.top
DOMAINS_ACCT=acct.hopzz.top
WEBROOT=/var/www/certbot

echo "== 1. 解包代码 =="
mkdir -p "$DEST" "$WEBROOT"
tar xzf "$SRC" -C "$DEST"
mkdir -p "$DEST/data" "$DEST/logs" "$DEST/backups"

echo "== 2. 环境文件 =="
if [ ! -f "$DEST/.env" ]; then
  cp "$DEST/.env.example" "$DEST/.env"
  SECRET=$(openssl rand -hex 32)
  FIELD=$(python3 - <<'PY'
from cryptography.fernet import Fernet
print(Fernet.generate_key().decode())
PY
)
  sed -i "s|^KAGAE_SECRET_KEY=.*|KAGAE_SECRET_KEY=$SECRET|" "$DEST/.env"
  sed -i "s|^KAGAE_FIELD_KEY=.*|KAGAE_FIELD_KEY=$FIELD|" "$DEST/.env"
  chmod 600 "$DEST/.env"
  echo "  已生成 .env（含随机密钥）"
else
  echo "  沿用已有 .env"
fi

echo "== 3. 虚拟环境 =="
if [ ! -x "$DEST/venv/bin/python" ]; then
  python3 -m venv "$DEST/venv"
fi
"$DEST/venv/bin/pip" install -q --disable-pip-version-check -r "$DEST/requirements.txt"

echo "== 4. 权限 =="
chown -R www-data:www-data "$DEST"
chmod 600 "$DEST/.env" || true

echo "== 5. 初始化三库 =="
cd "$DEST"
runuser -u www-data -- env KAGAE_BASE_DIR="$DEST" "$DEST/venv/bin/python" - <<'PY'
import sys
sys.path.insert(0, '/opt/kagae')
from shared import db
db.ensure_all()
print('  databases ready')
PY

echo "== 6. systemd =="
cp "$DEST"/systemd/kagae-*.service /etc/systemd/system/
systemctl daemon-reload
for svc in acct admin gateway chat; do
  systemctl enable "kagae-$svc" >/dev/null 2>&1 || true
  systemctl restart "kagae-$svc"
done
for svc in worker-learn worker-ops; do
  systemctl enable "kagae-$svc" >/dev/null 2>&1 || true
  systemctl restart "kagae-$svc"
done
sleep 2

echo "== 7. 证书 =="
need_cert=0
[ -d "/etc/letsencrypt/live/$DOMAINS_MAIN" ] || need_cert=1
[ -d "/etc/letsencrypt/live/$DOMAINS_ACCT" ] || need_cert=1
if [ "$need_cert" = "1" ]; then
  # 先放一个只监听 80 的临时站点完成 http-01
  cat > /etc/nginx/sites-available/kagae-acme.conf <<EOF
server {
    listen 80;
    server_name $DOMAINS_MAIN $DOMAINS_ACCT;
    location /.well-known/acme-challenge/ { root $WEBROOT; }
    location / { return 404; }
}
EOF
  ln -sf /etc/nginx/sites-available/kagae-acme.conf /etc/nginx/sites-enabled/kagae-acme.conf
  rm -f /etc/nginx/sites-enabled/kagae.conf /etc/nginx/sites-enabled/acct.conf
  nginx -t && systemctl reload nginx
  for d in "$DOMAINS_MAIN" "$DOMAINS_ACCT"; do
    certbot certonly --webroot -w "$WEBROOT" -d "$d" --non-interactive --agree-tos --keep-until-expiring || true
  done
  rm -f /etc/nginx/sites-enabled/kagae-acme.conf
fi

echo "== 8. nginx 静态配置 =="
cp "$DEST/nginx/kagae.conf" /etc/nginx/sites-available/kagae.conf
cp "$DEST/nginx/acct.conf" /etc/nginx/sites-available/acct.conf
ln -sf /etc/nginx/sites-available/kagae.conf /etc/nginx/sites-enabled/kagae.conf
ln -sf /etc/nginx/sites-available/acct.conf /etc/nginx/sites-enabled/acct.conf
nginx -t
systemctl reload nginx

echo "== 9. 加固：journald / logrotate / 每日备份 =="
mkdir -p /etc/systemd/journald.conf.d
cp "$DEST/deploy/journald-kagae.conf" /etc/systemd/journald.conf.d/kagae.conf
systemctl restart systemd-journald 2>/dev/null || true
cp "$DEST/deploy/logrotate-kagae.conf" /etc/logrotate.d/kagae
install -m 755 "$DEST/scripts/backup_dbs.sh" /usr/local/bin/kagae-backup
cat > /etc/cron.d/kagae-backup <<'CRON'
30 3 * * * root /usr/local/bin/kagae-backup >> /var/log/kagae-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/kagae-backup
mkdir -p /opt/kagae/backups
chown -R www-data:www-data /opt/kagae/backups
/usr/local/bin/kagae-backup || true

echo "== 10. 健康检查 =="
fail=0
for p in 8001 8002 8003 8004; do
  out=$(curl -s --max-time 5 "http://127.0.0.1:$p/health" || true)
  echo "  :$p $out"
  echo "$out" | grep -q '"ok": *true' || fail=1
done
echo "== 完成（health fail=$fail）=="
exit $fail
