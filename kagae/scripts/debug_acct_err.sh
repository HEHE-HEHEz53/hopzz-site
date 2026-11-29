#!/bin/bash
journalctl -u kagae-acct -n 300 --no-pager | awk '/Exception on \/api\/password\/forgot/{flag=1} flag{print} /Error:/{if(flag) exit}' | tail -25
echo "=== 最近注册异常 ==="
journalctl -u kagae-acct -n 300 --no-pager | awk '/Exception on \/api\/register/{flag=1} flag{print}' | tail -25
