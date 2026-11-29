#!/bin/bash
echo "=== 安全头（主站）==="
curl -s -D - -o /dev/null https://kagae.hopzz.top/ | grep -iE 'strict-transport|content-security|x-frame|x-content|referrer|permissions-policy' | sed 's/^/  /'
echo "=== 安全头（账户中心）==="
curl -s -D - -o /dev/null https://acct.hopzz.top/login | grep -iE 'strict-transport|content-security|x-frame|permissions-policy' | sed 's/^/  /'
echo
echo "=== 限流测试：连续 20 次登录（应有 503）==="
codes=""
for i in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST https://acct.hopzz.top/api/login \
    -H 'Content-Type: application/json' -d '{"identifier":"nobody","password":"x"}')
  codes="$codes $code"
done
echo "  状态码:$codes"
echo "  503 次数: $(echo $codes | tr ' ' '\n' | grep -c 503 || true)"
echo
echo "=== 备份 ==="
ls -la /opt/kagae/backups/ | head -5
echo "  最近备份大小: $(du -sh /opt/kagae/backups/* 2>/dev/null | tail -1)"
echo
echo "=== journald 占用 ==="
journalctl --disk-usage 2>/dev/null | sed 's/^/  /'
echo
echo "=== logrotate 配置检查 ==="
logrotate -d /etc/logrotate.d/kagae 2>&1 | grep -E "considering log|rotating" | sed 's/^/  /'
echo
echo "=== cron ==="
cat /etc/cron.d/kagae-backup
echo
echo "=== systemd 资源限制 ==="
systemctl show kagae-admin -p MemoryMax -p Restart -p RestartSec | sed 's/^/  /'
