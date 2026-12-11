#!/usr/bin/env bash
# Compresses delivered media in public/media in place (originals kept in media-originals/).
# Needs ffmpeg (brew install ffmpeg).
set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPTS/../public/media"
ORIG="$SCRIPTS/../media-originals"; mkdir -p "$ORIG"
command -v ffmpeg >/dev/null || { echo "ffmpeg not found (brew install ffmpeg)"; exit 1; }

for v in nebula-intro.mp4 space-loop.mp4 pittahaya-endcard.mp4; do
  [ -f "$v" ] || continue
  [ -f "$ORIG/$v" ] || cp "$v" "$ORIG/$v"
  vf="scale='min(2560,iw)':-2"
  # short background clips become seamless by playing forward then backward (ping-pong)
  if [ "$v" = space-loop.mp4 ]; then
    vf="$vf,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0"
  fi
  ffmpeg -y -loglevel error -i "$ORIG/$v" -an -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
    -filter_complex "$vf" -movflags +faststart "$v.tmp.mp4"
  # keep the source if re-encoding didn't make it smaller (ping-pong loops always use the new file)
  if [ "$v" != space-loop.mp4 ] && [ "$(stat -f%z "$v.tmp.mp4")" -ge "$(stat -f%z "$ORIG/$v")" ]; then
    ffmpeg -y -loglevel error -i "$ORIG/$v" -an -c copy -movflags +faststart "$v.tmp.mp4"
  fi
  mv "$v.tmp.mp4" "$v"
  echo "video  $v  $(du -h "$v" | cut -f1)"
done

node "$SCRIPTS/optimize-images.mjs"
