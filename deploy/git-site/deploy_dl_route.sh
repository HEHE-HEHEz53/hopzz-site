#!/bin/bash
set -euo pipefail

TGZ=/srv/git-www/dl/local-stylekit-mcp-plus-1.2.0.tgz
mkdir -p /srv/git-www/dl /var/www/hopzz.top/dl/plugins
cp /root/local-stylekit-mcp-plus-1.2.0.tgz "$TGZ"
cp /root/local-stylekit-mcp-plus-1.2.0.tgz /var/www/hopzz.top/dl/plugins/
chown -R www-data:www-data /srv/git-www/dl /var/www/hopzz.top/dl
chmod 644 "$TGZ" /var/www/hopzz.top/dl/plugins/local-stylekit-mcp-plus-1.2.0.tgz

# 插件索引（后面做插件市场用）
cat > /srv/git-www/dl/index.json <<'JSON'
{
  "plugins": [
    {
      "id": "stylekit-mcp-plus",
      "name": "StyleKit MCP+",
      "version": "1.2.0",
      "description": "StyleKit 风格库接入：搜风格 / 取 tokens / 生成 CSS / lint",
      "package": "local-stylekit-mcp-plus-1.2.0.tgz",
      "url": "https://git.hopzz.top/dl/local-stylekit-mcp-plus-1.2.0.tgz",
      "mirror": "https://hopzz.top/dl/plugins/local-stylekit-mcp-plus-1.2.0.tgz"
    }
  ]
}
JSON
chown www-data:www-data /srv/git-www/dl/index.json

# nginx: /dl/ 走静态文件（放在 git backend 规则之前）
CONF=/etc/nginx/sites-available/git.hopzz.top.conf
if ! grep -q 'location /dl/' "$CONF"; then
  python3 - "$CONF" <<'PY'
import sys, re
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
anchor = "    # 首页：给人看的说明页"
block = """    # 插件/文件下载区
    location /dl/ {
        alias /srv/git-www/dl/;
        autoindex off;
        add_header X-Content-Type-Options nosniff always;
    }

"""
text = text.replace(anchor, block + anchor, 1)
open(path, 'w', encoding='utf-8').write(text)
print('nginx 已插入 /dl/ 段')
PY
fi

nginx -t
systemctl reload nginx
echo "部署完成"
ls -lh /srv/git-www/dl/ /var/www/hopzz.top/dl/plugins/
