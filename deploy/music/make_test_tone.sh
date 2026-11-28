#!/bin/bash
set -euo pipefail
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=440:duration=15" -b:a 64k /tmp/test-tone.mp3
ls -lh /tmp/test-tone.mp3
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 /tmp/test-tone.mp3
