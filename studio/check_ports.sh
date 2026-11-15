#!/bin/bash
echo "=== 监听端口 ==="
ss -tlnp 2>/dev/null | sed 's/  */ /g' | awk '{print $4"  "$6}' | grep -v '127.0.0.53' | sort -u
echo
echo "=== systemd 单元端口 ==="
for u in hopzz-studio hopzz-chat hopzz-files hopzz-api hopzz-music opcpay-bridge; do
  p=$(systemctl show -p ExecStart "$u" 2>/dev/null | grep -o 'port [0-9]*' | head -1)
  echo "  $u -> $p"
done
