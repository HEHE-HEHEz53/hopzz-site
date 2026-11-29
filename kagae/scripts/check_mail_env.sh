#!/bin/bash
echo "=== 当前邮件模式 ==="
grep -E '^KAGAE_MAIL' /opt/kagae/.env 2>/dev/null | sed 's/=.*/=<hidden>/'
echo
echo "=== 服务器上现有的邮件相关程序 ==="
for c in sendmail msmtp ssmtp mail postfix exim4; do
  if command -v "$c" >/dev/null 2>&1; then echo "  $c: $(command -v $c)"; fi
done
systemctl is-active postfix 2>/dev/null | sed 's/^/  postfix: /'
echo
echo "=== 其他项目里是否已有 SMTP/邮件 API 配置（只看键名）==="
for f in /opt/*/.env /opt/*/*/.env /root/*.env; do
  [ -f "$f" ] || continue
  keys=$(grep -iE 'smtp|mail|resend|sendgrid|mailgun|aliyun|ses_|email' "$f" 2>/dev/null | sed 's/=.*//' | tr '\n' ' ')
  [ -n "$keys" ] && echo "  $f → $keys"
done
echo
echo "=== mail.log 最近 5 条 ==="
tail -5 /opt/kagae/logs/mail.log 2>/dev/null | sed -E 's/(code=)[0-9]{6}/\1******/; s/(token=)[A-Za-z0-9_-]+/\1******/'
echo
echo "=== 出站 25/465/587 端口测试 ==="
for hp in smtp.qq.com:465 smtp.163.com:465 smtp.gmail.com:587; do
  h=${hp%:*}; p=${hp#*:}
  timeout 5 bash -c "cat < /dev/null > /dev/tcp/$h/$p" 2>/dev/null && echo "  $hp 可连" || echo "  $hp 连不上"
done
