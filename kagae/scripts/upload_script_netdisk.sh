#!/bin/bash
set -u
echo "=== 网盘目录权限 ==="
ls -ld /srv/files
OWNER=$(stat -c '%U:%G' /srv/files)
DEST="/srv/files/不再沉默-剧本-修订版"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r /tmp/script-up/. "$DEST"/
cd "$DEST"
python3 - <<'PY'
import shutil, os
shutil.make_archive('/tmp/不再沉默-剧本-修订版', 'zip', '.')
print('zip ok')
PY
cp /tmp/不再沉默-剧本-修订版.zip "$DEST"/ 2>/dev/null || true
chown -R "$OWNER" "$DEST"
chmod -R u+rwX,go+rX "$DEST"
echo "=== 网盘文件 ==="
find "$DEST" -maxdepth 2 | sed 's/^/  /'

echo "=== 部署网盘品牌名 ==="
mkdir -p /opt/hopzz-files/static /opt/hopzz-files/server
cp /tmp/index.html /opt/hopzz-files/static/index.html
cp /tmp/app.js /opt/hopzz-files/static/app.js
cp /tmp/app.py /opt/hopzz-files/server/app.py
chown -R www-data:www-data /opt/hopzz-files
systemctl restart hopzz-files
sleep 2
systemctl is-active hopzz-files
curl -s -o /dev/null -w 'f.hopzz.top → %{http_code}\n' https://f.hopzz.top/
