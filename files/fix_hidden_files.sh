#!/bin/bash
set -uo pipefail
echo "=== 规范化已有隐藏文件 ==="
cd /srv/files || exit 1
find /srv/files -maxdepth 3 -name '.*' -type f -not -name '.DS_Store' -print0 2>/dev/null |
while IFS= read -r -d '' f; do
  dir=$(dirname "$f")
  base=$(basename "$f")
  # 去掉开头的点
  new="${base#.}"
  new=$(echo "$new" | sed 's/^[[:space:]]*//; s/[[:space:]]\+/ /g')
  [ -z "$new" ] && continue
  target="$dir/$new"
  if [ -e "$target" ]; then
    stem="${new%.*}"; ext=".${new##*.}"
    [ "$ext" = ".$new" ] && { stem="$new"; ext=""; }
    n=1
    while [ -e "$dir/$stem ($n)$ext" ]; do n=$((n+1)); done
    target="$dir/$stem ($n)$ext"
  fi
  mv "$f" "$target"
  echo "  $f -> $target"
done

chown -R www-data:www-data /srv/files
echo
echo "=== 结果 ==="
find /srv/files -maxdepth 3 -type f \( -iname '*.7z' -o -iname '*.zip' -o -iname '*.jpg' \) -printf '  %p  (%s 字节)\n' 2>/dev/null
