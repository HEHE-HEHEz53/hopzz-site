#!/bin/bash
set -euo pipefail
echo "=== ffmpeg ==="
command -v ffmpeg >/dev/null && ffmpeg -version | head -1 || { echo "没有 ffmpeg"; exit 0; }

D=/srv/music/3f62b628-b19c-43b5-852f-11d58a5190e4
ls -lh "$D"
echo
echo "=== 原始信息 ==="
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 "$D/audio.mp3" 2>/dev/null || true

if [ ! -f "$D/audio.orig.mp3" ]; then
  cp "$D/audio.mp3" "$D/audio.orig.mp3"
  echo "已备份原文件 audio.orig.mp3"
fi

echo
echo "=== 转码为 112kbps MP3（保留 ID3）==="
tmp="$D/audio.tmp.mp3"
ffmpeg -hide_banner -loglevel error -y -i "$D/audio.orig.mp3" \
  -map_metadata 0 -id3v2_version 3 \
  -codec:a libmp3lame -b:a 112k "$tmp"
mv "$tmp" "$D/audio.mp3"
chown www-data:www-data "$D/audio.mp3"
chmod 644 "$D/audio.mp3"

echo
echo "=== 结果 ==="
ls -lh "$D/audio.mp3" "$D/audio.orig.mp3"
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 "$D/audio.mp3" 2>/dev/null || true
