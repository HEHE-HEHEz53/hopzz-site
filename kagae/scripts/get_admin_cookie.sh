#!/bin/bash
PW=$(sed -n 's/^密码：//p' /opt/kagae/INITIAL_ADMIN.txt | head -1)
curl -s -i -X POST http://127.0.0.1:8002/admin/api/login \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$PW\"}" \
  | awk 'tolower($1)=="set-cookie:" {print $2}' \
  | sed 's/^kagae_admin_session=//; s/;.*$//'
