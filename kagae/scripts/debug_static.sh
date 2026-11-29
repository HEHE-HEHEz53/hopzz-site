#!/bin/bash
echo "=== kagae server block locations ==="
awk '/server_name kagae.hopzz.top;/{flag=1} flag{print} flag&&/^}/{c++; if(c>=2) exit}' /tmp/ng.txt | grep -E 'location|alias|root|proxy_pass|try_files' | head -40
echo "=== 直接请求本地（端口 443）验证 ==="
curl -sk --resolve kagae.hopzz.top:443:127.0.0.1 -o /tmp/css.out -w 'code=%{http_code} type=%{content_type} size=%{size_download}\n' https://kagae.hopzz.top/static/kagae/kagae-ui.css
head -c 60 /tmp/css.out; echo
echo "=== nginx 错误日志 ==="
tail -5 /var/log/nginx/error.log
