#!/bin/bash
set -u
OWNER=$(stat -c '%U:%G' /srv/files)
DEST="/srv/files/不再沉默-剧本-修订版"
rm -rf "$DEST"; mkdir -p "$DEST"
cp -r /tmp/script-up2/. "$DEST"/
cp /tmp/不再沉默-剧本-修订版.zip "$DEST"/
chown -R "$OWNER" "$DEST"; chmod -R u+rwX,go+rX "$DEST"
cp /tmp/index.html /opt/hopzz-files/static/index.html
chown www-data:www-data /opt/hopzz-files/static/index.html
echo "=== 网盘内容 ==="
find "$DEST" -maxdepth 2 | sed 's/^/  /'
echo "=== 品牌自检 ==="
curl -s https://f.hopzz.top/ | grep -E 'title>|login-title|login-sub|brand-name' | sed 's/^/  /'