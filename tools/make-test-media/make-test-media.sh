#!/usr/bin/env bash
# tools/make-test-media: the mock provider's synthetic media (QA-02; docs/04 §6.4, ADR-0005 §7).
# Synthetic only (ADR-0001): ffmpeg's `testsrc` pattern (colour pattern, scrolling gradient and a
# frame counter), sine tones with a beep every second, and placeholder Arabic subtitle text.
# No third-party content, no font files, nothing downloaded.
#
#   tools/make-test-media/make-test-media.sh [out-dir]
#
# Writes into packages/test-fixtures/mock-provider/media/ unless told otherwise. The outputs are
# committed (CI has no ffmpeg guarantee), so run this only to change them; the total must stay
# under 2 MB. Written with ffmpeg 6.1 (Ubuntu 24.04 / Linux Mint 22 package); other versions
# give other bytes, which is fine.
#
# What it makes (10 s each, 320x180, 25 fps, H.264 constrained baseline 3.0, AAC LC mono 48 kHz):
#   vod.mp4, vod.mkv    one video track and two audio tracks: fre 440 Hz, ara 660 Hz
#   live.mpegts         the same as one MPEG-TS file (served as an endless `.ts` live stream)
#   master.m3u8         HLS: one video rendition, two audio renditions (fr, ar), Arabic WebVTT
#   hls/*.m3u8          VOD media playlists (the mock makes the live ones from them)
#   hls/*.mpegts        2 s segments, served as `.ts` (a `.ts` file in the repo would be read as
#                       TypeScript by tsc, ESLint and Prettier)
#   hls/subs-ar-N.vtt   one placeholder cue per 2 s segment
#   vod-long.mp4        60 s, one audio track (fre 440 Hz), at a lower quality: long enough that a
#                       player holds only part of it, so a far seek asks for a byte range of its
#                       own (BUG-SEEK-1)
#   vod-hevc.mp4        4 s, the picture in HEVC (H.265) and one audio track (fre 440 Hz): what a
#                       browser with no HEVC decoder makes of a 4K copy (CORE-20)
#   vod-sounds.mkv      10 s for the Android app (AND-04): the same picture, the first sound in AC-3
#                       (fre, 440 Hz), which many devices have no decoder for, the second in AAC
#                       (ara, 660 Hz), and placeholder Arabic subtitles (SRT)
#   vod-theora.mkv      4 s, the picture in Theora, which no device's own player decodes, and the
#                       tone in AAC (fre): a film whose sound alone would play
#   vod-far.mp4         60 s for the Android app (AND-04), one audio track (fre 440 Hz), with one full
#                       picture, its first: a start near its end decodes all of them to show one
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
out="${1:-$repo/packages/test-fixtures/mock-provider/media}"
max_bytes=$((2 * 1024 * 1024))

for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null || { echo "make-test-media: $tool not found" >&2; exit 2; }
done
echo "make-test-media: $(ffmpeg -version | head -n 1)"

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/hls"

# Same bytes for the same ffmpeg build: no encoder strings in the containers, no source metadata.
bitexact=(-fflags +bitexact -flags:v +bitexact -flags:a +bitexact -map_metadata -1)
languages=(-metadata:s:a:0 language=fre -metadata:s:a:1 language=ara)
q=(-hide_banner -loglevel error -nostdin -y)

# 1. One source: the video, and two tones. The audio is 30 ms short of 10 s so the AAC priming
#    (21 ms) doesn't spill into a sixth, empty HLS segment.
ffmpeg "${q[@]}" \
  -f lavfi -i "testsrc=size=320x180:rate=25:duration=10" \
  -f lavfi -i "sine=frequency=440:beep_factor=2:sample_rate=48000:duration=9.97" \
  -f lavfi -i "sine=frequency=660:beep_factor=2:sample_rate=48000:duration=9.97" \
  -map 0:v -map 1:a -map 2:a \
  -c:v libx264 -profile:v baseline -level:v 3.0 -pix_fmt yuv420p \
  -g 50 -keyint_min 50 -sc_threshold 0 -bf 0 -crf 32 -preset medium -threads 1 \
  -c:a aac -b:a 40k -ac 1 \
  "${bitexact[@]}" "$work/source.mkv"

# 2. Films and the live TS: the same streams, copied.
ffmpeg "${q[@]}" -i "$work/source.mkv" -map 0 -c copy "${bitexact[@]}" "${languages[@]}" \
  -movflags +faststart "$work/vod.mp4"
ffmpeg "${q[@]}" -i "$work/source.mkv" -map 0 -c copy "${bitexact[@]}" "${languages[@]}" \
  "$work/vod.mkv"
ffmpeg "${q[@]}" -i "$work/source.mkv" -map 0 -c copy "${bitexact[@]}" "${languages[@]}" \
  -f mpegts "$work/live.mpegts"

# 2b. A longer film, about 400 KB: the same pattern and tone for 60 s, one audio track.
ffmpeg "${q[@]}" \
  -f lavfi -i "testsrc=size=320x180:rate=25:duration=60" \
  -f lavfi -i "sine=frequency=440:beep_factor=2:sample_rate=48000:duration=59.97" \
  -map 0:v -map 1:a \
  -c:v libx264 -profile:v baseline -level:v 3.0 -pix_fmt yuv420p \
  -g 50 -keyint_min 50 -sc_threshold 0 -bf 0 -crf 40 -preset medium -threads 1 \
  -c:a aac -b:a 24k -ac 1 \
  "${bitexact[@]}" -metadata:s:a:0 language=fre -movflags +faststart "$work/vod-long.mp4"

# 2c. A film whose picture is HEVC, with the tone in AAC: a browser with no HEVC decoder plays its
#     sound alone. x265 writes its settings into the stream unless told not to (info=0).
ffmpeg "${q[@]}" \
  -f lavfi -i "testsrc=size=320x180:rate=25:duration=4" \
  -f lavfi -i "sine=frequency=440:beep_factor=2:sample_rate=48000:duration=3.97" \
  -map 0:v -map 1:a \
  -c:v libx265 -tag:v hvc1 -pix_fmt yuv420p -crf 40 -preset medium \
  -x265-params "log-level=error:info=0:keyint=50:pools=1:frame-threads=1" \
  -c:a aac -b:a 24k -ac 1 \
  "${bitexact[@]}" -metadata:s:a:0 language=fre -movflags +faststart "$work/vod-hevc.mp4"

# 2d. For the Android app: a sound that the device may not decode before one that it does, and a file
#     with subtitles of its own.
for ((i = 0; i < 5; i++)); do
  printf '%d\n00:00:%02d,200 --> 00:00:%02d,800\nترجمة مثال %d\n\n' \
    "$((i + 1))" "$((i * 2))" "$((i * 2 + 1))" "$((i + 1))"
done >"$work/source.srt"
ffmpeg "${q[@]}" -i "$work/source.mkv" -i "$work/source.srt" \
  -map 0:v -map 0:a:0 -map 0:a:1 -map 1:s \
  -c:v copy -c:a:0 ac3 -b:a:0 64k -c:a:1 copy -c:s srt \
  "${bitexact[@]}" "${languages[@]}" -metadata:s:s:0 language=ara \
  -disposition:a:0 default -disposition:a:1 0 -disposition:s:0 0 "$work/vod-sounds.mkv"

# 2e. And one whose picture no Android decodes.
ffmpeg "${q[@]}" \
  -f lavfi -i "testsrc=size=320x180:rate=25:duration=4" \
  -f lavfi -i "sine=frequency=440:beep_factor=2:sample_rate=48000:duration=3.97" \
  -map 0:v -map 1:a -c:v libtheora -pix_fmt yuv420p -q:v 1 -g 50 -threads 1 -c:a aac -b:a 24k -ac 1 \
  "${bitexact[@]}" -metadata:s:a:0 language=fre "$work/vod-theora.mkv"

# 2f. And one with a single full picture, for a start far after it.
ffmpeg "${q[@]}" \
  -f lavfi -i "testsrc=size=320x180:rate=25:duration=60" \
  -f lavfi -i "sine=frequency=440:beep_factor=2:sample_rate=48000:duration=59.97" \
  -map 0:v -map 1:a \
  -c:v libx264 -profile:v baseline -level:v 3.0 -pix_fmt yuv420p \
  -g 1500 -keyint_min 1500 -sc_threshold 0 -bf 0 -crf 40 -preset medium -threads 1 \
  -c:a aac -b:a 24k -ac 1 \
  "${bitexact[@]}" -metadata:s:a:0 language=fre -movflags +faststart "$work/vod-far.mp4"

# 3. HLS: video and each audio track as their own renditions, 2 s segments, from one run so the
#    timestamps line up.
hls=(-c copy -f hls -hls_time 2 -hls_playlist_type vod)
ffmpeg "${q[@]}" -i "$work/source.mkv" "${bitexact[@]}" \
  -map 0:v "${hls[@]}" -hls_segment_filename "$work/hls/video-%d.mpegts" "$work/hls/video.m3u8" \
  -map 0:a:0 "${hls[@]}" -metadata:s:a:0 language=fre \
  -hls_segment_filename "$work/hls/audio-fr-%d.mpegts" "$work/hls/audio-fr.m3u8" \
  -map 0:a:1 "${hls[@]}" -metadata:s:a:0 language=ara \
  -hls_segment_filename "$work/hls/audio-ar-%d.mpegts" "$work/hls/audio-ar.m3u8"
# Served as `.ts`, like a provider's segments.
sed -i 's/\.mpegts$/.ts/' "$work/hls/"*.m3u8

segments="$(grep -c '^#EXTINF' "$work/hls/video.m3u8")"
for rendition in audio-fr audio-ar; do
  count="$(grep -c '^#EXTINF' "$work/hls/$rendition.m3u8")"
  if [ "$count" != "$segments" ]; then
    echo "make-test-media: $rendition has $count segments, video has $segments" >&2
    exit 1
  fi
done

# 4. Arabic WebVTT, one cue per segment. X-TIMESTAMP-MAP ties LOCAL 0 to the first MPEG-TS
#    timestamp of the stream (the audio's, which starts first), as HLS needs (RFC 8216 §3.5).
start_pts="$(ffprobe -v error -select_streams a:0 -show_entries stream=start_pts -of csv=p=0 \
  "$work/hls/audio-fr-0.mpegts" | grep -m 1 -E '^[0-9]+$')"
{
  printf '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n'
  printf '#EXT-X-PLAYLIST-TYPE:VOD\n'
  for ((i = 0; i < segments; i++)); do
    from=$((i * 2))
    printf 'WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:%s,LOCAL:00:00:00.000\n\n' "$start_pts" \
      >"$work/hls/subs-ar-$i.vtt"
    printf '00:00:%02d.200 --> 00:00:%02d.800\nترجمة مثال %d\n' "$from" "$((from + 1))" \
      "$((i + 1))" >>"$work/hls/subs-ar-$i.vtt"
    printf '#EXTINF:2.000000,\nsubs-ar-%d.vtt\n' "$i"
  done
  printf '#EXT-X-ENDLIST\n'
} >"$work/hls/subs-ar.m3u8"

# 5. The multivariant playlist. CODECS: constrained baseline 3.0 (42C01E) and AAC LC.
cat >"$work/master.m3u8" <<'EOF'
#EXTM3U
#EXT-X-VERSION:4
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Français",LANGUAGE="fr",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="1",URI="hls/audio-fr.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="العربية",LANGUAGE="ar",DEFAULT=NO,AUTOSELECT=YES,CHANNELS="1",URI="hls/audio-ar.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="العربية",LANGUAGE="ar",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="hls/subs-ar.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=200000,CODECS="avc1.42c01e,mp4a.40.2",RESOLUTION=320x180,FRAME-RATE=25.000,AUDIO="aud",SUBTITLES="subs"
hls/video.m3u8
EOF

rm -f -- "$work/source.mkv" "$work/source.srt"
total="$(du -cb "$work"/*.* "$work"/hls/* | tail -n 1 | cut -f 1)"
if [ "$total" -gt "$max_bytes" ]; then
  echo "make-test-media: $total bytes, above the $max_bytes limit" >&2
  exit 1
fi

# 6. Replace the generated files only (README.md stays).
mkdir -p "$out"
rm -rf -- "$out/hls"
rm -f -- "$out"/vod*.mp4 "$out"/vod*.mkv "$out/live.mpegts" "$out/master.m3u8"
cp -r "$work/hls" "$out/hls"
cp "$work"/vod*.mp4 "$work"/vod*.mkv "$work/live.mpegts" "$work/master.m3u8" "$out/"
echo "make-test-media: $total bytes in $out ($segments segments per HLS rendition)"
