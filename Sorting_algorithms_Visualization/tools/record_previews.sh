#!/usr/bin/env bash
# Records the preview clips in preview/ from the built program: each algorithm runs in an 800x450
# window on a virtual X display while ffmpeg captures the screen; a frame from the middle of the
# clip becomes the poster image.
#
# usage: tools/record_previews.sh [path/to/SortingVisualization] [docs-image-dir]
#   With a docs image directory, the clips are also written there as 1.mp4 ... 10.mp4 with
#   1.poster.webp ... 10.poster.webp (the names the documentation album expects).
# needs: xvfb-run, ffmpeg (libx264; libwebp for the docs posters)
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
program="$(realpath "${1:-$here/build/SortingVisualization}")"
docs="${2:-}"
out="$here/preview"
seed=2026

# name, algorithm option, columns, delay (ms): 100 columns, 10 to 15 seconds of sorting each
clips=(
  "bubble-sort bubble 100 1"
  "recursive-bubble-sort recursive-bubble 100 2"
  "cocktail-sort cocktail 100 2"
  "gnome-sort gnome 100 2"
  "quick-sort quick 100 20"
  "heap-sort heap 100 12"
  "insertion-sort insertion 100 4"
  "selection-sort selection 100 2"
  "shell-sort shell 100 18"
  "comb-sort comb 100 12"
)

record() {  # name algorithm columns delay
  local mp4="$out/$1.mp4"
  # The inner script is single-quoted on purpose: it receives its values as positional parameters.
  # shellcheck disable=SC2016
  xvfb-run -a -s "-screen 0 800x450x24" bash -c '
    "$0" -geometry 800x450+0+0 --algorithm "$1" --columns "$2" --delay "$3" --seed "$4" --start --exit-when-done &
    app=$!
    sleep 0.5
    ffmpeg -loglevel error -y -f x11grab -draw_mouse 0 -framerate 25 -video_size 800x450 -i "$DISPLAY" \
      -c:v libx264 -preset slow -tune animation -crf 32 -pix_fmt yuv420p -movflags +faststart "$5" &
    grabber=$!
    wait "$app"
    kill -INT "$grabber"
    wait "$grabber" || true
  ' "$program" "$2" "$3" "$4" "$seed" "$mp4"
  local length
  length="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$mp4")"
  # a 64-colour palette keeps the poster small (the window has few distinct colours)
  ffmpeg -loglevel error -y -ss "$(awk -v d="$length" 'BEGIN { print d * 0.4 }')" -i "$mp4" -frames:v 1 \
    -vf "split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none" -update 1 "$out/$1.png"
  echo "$mp4: ${length}s, $(stat -c %s "$mp4") bytes"
}

mkdir -p "$out"
index=0
for clip in "${clips[@]}"; do
  read -r name algorithm columns delay <<<"$clip"
  record "$name" "$algorithm" "$columns" "$delay"
  index=$((index + 1))
  if [[ -n "$docs" ]]; then
    cp "$out/$name.mp4" "$docs/$index.mp4"
    ffmpeg -loglevel error -y -i "$out/$name.png" -c:v libwebp -quality 80 "$docs/$index.poster.webp"
  fi
done
