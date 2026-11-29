#!/bin/bash
# 三库每日备份：sqlite3 .backup（在线安全），保留 7 天
set -euo pipefail

DATA=/opt/kagae/data
DEST_ROOT=/opt/kagae/backups
STAMP=$(date +%Y%m%d-%H%M%S)
DEST="$DEST_ROOT/$STAMP"

mkdir -p "$DEST"
for db in acct admin gateway; do
  if [ -f "$DATA/$db.db" ]; then
    sqlite3 "$DATA/$db.db" ".backup '$DEST/$db.db'"
  fi
done
chown -R www-data:www-data "$DEST"
chmod -R 600 "$DEST"/*.db 2>/dev/null || true

# 只保留 7 天
find "$DEST_ROOT" -maxdepth 1 -type d -name '20*' -mtime +7 -exec rm -rf {} + 2>/dev/null || true

echo "[$(date '+%F %T')] backup done: $DEST ($(du -sh "$DEST" | cut -f1))"
