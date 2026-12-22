#!/usr/bin/env bash
# AND-00 (never merged): the pictures and the films of the measuring app, drawn by ffmpeg. Nothing
# real: test patterns, plain shapes and a tone. Runs on the workflow's runner.
#   tools/android-measure/media.sh [out/android-measure/assets/media]
set -euo pipefail
export LC_ALL=C

out="${1:-$(cd "$(dirname "$0")/../.." && pwd)/out/android-measure/assets/media}"
rm -rf "${out}"
mkdir -p "${out}/logo" "${out}/poster"
run=(ffmpeg -hide_banner -loglevel error -nostdin -y)

# 1080p50, H.264 High, about 4 Mbit/s: a moving pattern, the hardest honest case of plain TV.
film() { # file, seconds, more options
  local file="$1" seconds="$2"
  shift 2
  "${run[@]}" \
    -f lavfi -i "testsrc2=size=1920x1080:rate=50" \
    -f lavfi -i "sine=frequency=440:sample_rate=48000" \
    -t "${seconds}" -c:v libx264 -preset veryfast -profile:v high -level 4.2 -pix_fmt yuv420p \
    -b:v 4M -maxrate 5M -bufsize 8M -g 100 -c:a aac -b:a 128k -ac 2 "$@" "${file}"
}
film "${out}/film.mp4" 30 -movflags +faststart
film "${out}/a.ts" 10 -f mpegts
film "${out}/b.ts" 10 -vf hue=h=120 -f mpegts

# 200 logos (PNG, 500 x 500, see-through corners) and 200 posters (JPEG, 342 x 513): as heavy to
# decode as a panel's own.
for ((n = 0; n < 200; n += 1)); do
  id="$(printf '%03d' "${n}")"
  hue=$((n * 47 % 360))
  "${run[@]}" -f lavfi -i "gradients=size=500x500:x0=0:y0=0:x1=499:y1=499:seed=${n}:nb_colors=4:duration=1" \
    -frames:v 1 \
    -vf "hue=h=${hue},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(hypot(X-250,Y-250),$((170 + n % 70))),255,0)'" \
    "${out}/logo/${id}.png" &
  "${run[@]}" -f lavfi -i "mandelbrot=size=342x513:rate=1:start_scale=$(awk "BEGIN{print 3/(1+${n}*0.4)}")" \
    -frames:v 1 -vf "hue=h=${hue}" -q:v 8 "${out}/poster/${id}.jpg" &
  if ((n % 8 == 7)); then wait; fi
done
wait
du -sh "${out}"/* | sed "s#${out}/##"
