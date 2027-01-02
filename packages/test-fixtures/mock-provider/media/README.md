# Mock provider media (QA-02)

Synthetic test media for the mock provider (`docs/04` §6.4). Written by `tools/make-test-media/make-test-media.sh` with ffmpeg 6.1 and committed, because CI has no ffmpeg. Nothing here is third-party content (ADR-0001): ffmpeg's `testsrc` pattern (colour pattern, moving gradient, frame counter), sine tones with a beep every second, and placeholder Arabic cue text ("ترجمة مثال N", "example subtitle N").

| File | What it is | Served as |
|---|---|---|
| `vod.mp4`, `vod.mkv` | 10 s, 320x180, 25 fps, H.264 constrained baseline 3.0; two AAC LC mono tracks: `fre` 440 Hz, `ara` 660 Hz | `/movie/…/<id>.mp4`, `.mkv` (and series) |
| `vod-long.mp4` | 60 s of the same pattern, one AAC track `fre` 440 Hz, at a lower quality (about 400 KB): long enough that a player holds only part of it, so a far seek needs a byte range of its own (BUG-SEEK-1) | `/movie/…/<id>.mp4` when the mock's `longFilm` is on |
| `vod-hevc.mp4` | 4 s of the same pattern in HEVC (H.265, `hvc1`), one AAC track `fre` 440 Hz: a browser with no HEVC decoder plays its sound alone (CORE-20) | `/movie/…/<id>.mp4` for the IDs in the mock's `hevcStreams` |
| `vod-sounds.mkv` | 10 s, the picture of `vod.mkv`; first sound AC-3 (`fre`, 440 Hz), which many devices have no decoder for, second AAC (`ara`, 660 Hz), and Arabic SRT subtitles | the Android app's tests only (AND-04) |
| `vod-theora.mkv` | 4 s of the same pattern in Theora, which no device's own player decodes, one AAC track `fre` | the same |
| `vod-far.mp4` | 60 s of the same pattern with one full picture, its first, one AAC track `fre` 440 Hz: a start near its end decodes all of them to show one | the same |
| `live.mpegts` | the same streams as MPEG-TS | live `.ts`, sent again every 10 s until the client leaves; a film `.ts` once |
| `master.m3u8` | HLS: one video rendition, audio renditions `fr` (440 Hz) and `ar` (660 Hz), Arabic WebVTT subtitles | `<id>.m3u8` (live and films) |
| `hls/*.m3u8` | VOD media playlists, 5 segments of 2 s each | as they are for films; a moving live window for live |
| `hls/*.mpegts` | the segments | `hls/*.ts` (a `.ts` file in the repository would be read as TypeScript) |
| `hls/subs-ar-N.vtt` | one placeholder cue per segment, with `X-TIMESTAMP-MAP` | as they are |

Total: about 1.8 MB; the script and `media.test.ts` keep it under 2 MB. To change the media, edit the script and run it; the same ffmpeg build gives the same bytes.
