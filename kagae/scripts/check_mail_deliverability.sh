#!/bin/bash
IP=64.83.20.24
echo "=== 出站 25 端口测试（直连收件方 MX）==="
for mx in mx1.qq.com mx3.qq.com gmail-smtp-in.l.google.com mx1.mail.163.com; do
  timeout 6 bash -c "cat < /dev/null > /dev/tcp/$mx/25" 2>/dev/null && echo "  $mx:25 可连" || echo "  $mx:25 连不上/被拦"
done
echo
echo "=== 本机反解 PTR ==="
command -v dig >/dev/null && dig +short -x $IP || echo "无 dig"
echo
echo "=== 域名 DNS ==="
for d in hopzz.top kagae.hopzz.top; do
  echo "  [$d]"
  command -v dig >/dev/null && {
    echo "    MX:   $(dig +short MX $d | tr '\n' ' ')"
    echo "    SPF:  $(dig +short TXT $d | grep -i spf || echo 无)"
  }
done
echo
echo "=== 是否已有邮件服务 ==="
systemctl is-active postfix 2>/dev/null | sed 's/^/  postfix: /'
command -v postfix >/dev/null && echo "  postfix 已安装" || echo "  postfix 未安装"
echo
echo "=== 服务器出口 IP ==="
curl -s --max-time 8 https://api.ipify.org; echo
