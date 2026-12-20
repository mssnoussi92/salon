# BUG-CSP-VTT-1: hls.js's `<track>` nodes load `data:,WEBVTT`, which the CSP refuses

| | |
|---|---|
| Release / milestone | v0.1, round 14 (found on staging in round 13; AGENTS.md non-negotiable 11) |
| Priority, size | M; S (an orchestrator bug, no row in 07 §4) |
| Lane, author | L7 Playback and platform; PLT (`platform-web/src/engines`, `core/app/playback/DESIGN.md`). No edit outside the lane |
| Reviewer | A different agent; the TL for the CSP reading (no policy change) |
| Design PR first? | no |
| Brief written by, date | PLT for the orchestrator, 2026-12-20 |
| Status | In review (PR #38) |

## 1. Goal
On staging the console showed "Loading media from 'data:,WEBVTT' violates the following Content Security Policy directive: media-src 'self' http: https: blob:" while a live channel's copy played on hls.js (mock account a). hls.js 1.7.4's `createTrackNode` gives every `<track>` it makes `src = 'data:,WEBVTT'` (an empty WebVTT file: Chrome then counts the track loaded, Safari keeps the cues). Stop every such load without loosening the CSP, keeping the subtitle and audio features as they are.

## 2. Acceptance criteria (the orchestrator's task, 2026-12-20)
- **AC1, when:** find exactly when hls.js makes those nodes in Salon (which settings, which streams of the mock).
- **AC2, fix:** no `data:` load from hls.js, the CSP unchanged (03 §7.3, the Caddyfile). The US-44a/b menus, the track policy (PLY-01f) and the subtitles keep working.
- **AC3, test:** a test that fails on any `securitypolicyviolation` while a stream plays with subtitles, ID3 and captions, under the app's policy; it fails on `main`.
- **AC4:** any other `data:` or `blob:` worker use the CSP would block, looked for and reported.
- **AC5:** `pnpm verify`, `pnpm build && pnpm build:check` green, budgets reported; knip no worse than `main`.

## 3. What hls.js does (AC1; hls.js 1.7.4, `dist/hls.mjs`)
`createTrackNode(video, kind, label, lang, mode)` sets `el.src = 'data:,WEBVTT'`, `el.track.mode = mode`, and appends the node. Chromium loads a `<track>`'s `src` only while its mode is `hidden` or `showing`, so the violation comes when a node is on:

| Caller | Made when | Mode at birth | Setting |
|---|---|---|---|
| `SubtitleTrackController.createTracksInGroup` | a variant's SUBTITLES group is known (right after `SUBTITLE_TRACKS_UPDATED`) and on `MEDIA_ATTACHED` (after a media recovery) | `disabled`; the selected one `showing` | `renderTextTracksNatively` (default true) |
| `ID3TrackController.createTrack` | the first ID3 or emsg sample (`FRAG_PARSING_METADATA`), or EXT-X-DATERANGE with PROGRAM-DATE-TIME | `hidden` (loads at once) | `enableID3MetadataCues`, `enableEmsgMetadataCues`, `enableDateRangeMetadataCues` (default true) |
| `TimelineController.createNativeTrack` | the first CEA-608 caption in the video's SEI (`FRAG_PARSING_USERDATA`) | `hidden` (loads at once) | `enableCEA708Captions` (default true) |

- **The mock:** every live channel on hls.js gets the Arabic WebVTT node (`master.m3u8`), off. The violation fires when that track turns on: Salon's subtitle menu, the track policy's subtitles for another language or a `Sub` category, or an item's remembered choice. The mock's media carry no ID3 and no CEA-608. Real broadcasts often carry both, and those nodes load at once, whatever the user picks.
- **Reproduced on `main`** with the app's `media-src` on the test frame: the engine's `selectText` test and the controller's two policy tests (`media-src data`); with ID3 and CEA-608 samples, three nodes, all `data:`, all refused (readyState 3).
- Cues still showed on a refused node: the bug was the violation (a test failure, a console error), not missing subtitles.

## 4. Fix (AC2)
- **Subtitles:** hls.js makes a node only for a track with none (`MediaPlaylist.trackNode`, typed public). The engine gives each track its node first (`hlsjs-track-nodes.ts`, `giveTrackNodes`): the same element (kind, label, language, `disabled`) with a `blob:` URL of the same empty WebVTT file, one URL for the page. It does so on `SUBTITLE_TRACKS_UPDATED` and `MEDIA_ATTACHING`, whose listeners run just before hls.js makes its own. hls.js then uses it as its own (modes, cues, back-buffer flush, removal at detach). Native rendering stays: no cue code of ours.
- **Metadata and captions:** `enableID3MetadataCues`, `enableEmsgMetadataCues`, `enableDateRangeMetadataCues` and `enableCEA708Captions` set to false. Salon reads none of them: the guide comes from the provider's API, and the menus list `hls.subtitleTracks` only (CEA-608 captions were never offered, their nodes stayed hidden).
- **Rejected:** `renderTextTracksNatively: false` (Salon would render cues itself from `CUES_PARSED`: more code for the same result); `data:` in `media-src` (a CSP change in 03 §7.3 and the Caddyfile, an owner window).

## 5. Files and lane
- **Write:** `packages/platform-web/src/engines/{hlsjs-engine.ts, hlsjs-track-nodes.ts (new), hlsjs-track-nodes.test.ts (new), hlsjs-engine.test.ts, controller-hlsjs.test.ts, test-support.ts}`, `packages/core/src/app/playback/DESIGN.md` (§5.3, §12).
- **Untouched:** the CSP (03 §7.3, `infra/`), the mock and its media (L2), contracts.

## 6. Dependencies
None. hls.js 1.7.4 as pinned (toolchain-lock); the fix reads two of its internals (the event order above), which the tests below check on every hls.js update.

## 7. Test plan (AC3)
- `watchAppMediaPolicy` (test-support): the app's `worker-src 'self'; media-src 'self' http: https: blob:` on the test frame; any violation fails the test (`assertNoViolation` after each).
- `hlsjs-engine.test.ts` (whole file under it): `selectText` shows the Arabic subtitles with cues on one `blob:` node, loaded; new, subtitles on, then ID3 (a TXXX tag) and a CEA-608 pop-on caption handed to hls.js's `FRAG_PARSING_METADATA` and `FRAG_PARSING_USERDATA` on the playing stream: one node, the subtitles', no metadata or captions track; new, a media recovery with the subtitles on: a new `blob:` node with cues, no violation.
- `controller-hlsjs.test.ts` (whole file under it): the track policy's subtitles (Turkish audio, `Sub` category) under the policy.
- `hlsjs-track-nodes.test.ts`: kinds (captions from CHARACTERISTICS), label, language, off, one URL, a node kept; on, it loads under the policy and takes cues.
- Each new or changed test failed on `main` (above). **Device check:** none needed; the owner may see no CSP line in the console with subtitles on (Fold 4, laptop).

## 8. Budgets
First download unchanged (148.0 / 150 KB); the hlsjs-engine lazy chunk 2.7 KB.

## 9. Privacy and safety notes
No URL, credential or log line; the `blob:` holds `WEBVTT` only. Rule 11 (CSP) is the point; rule 4 (one stream) untouched.

## 10. Out of scope
Offering CEA-608 captions or ID3 data in the player (a feature, not this bug); hls.js interstitials (`enableInterstitialPlayback` stays at hls.js's default).

## 11. Open points
- **AC4, other `data:`/`blob:` uses** (the build and hls.js read): workers come from our origin (the data worker, hls.js's `workerPath`; hls.js's `blob:` worker only without `workerPath`); `blob:` media (MSE, ManagedMediaSource's `<source>`, PLY-07a's `<track>`) is kept by `media-src`; hls.js's `blob:` images and `uuid()` (a `blob:` URL made and revoked, never loaded) are fine under `img-src` or load nothing; the other `data:` strings in hls.js are protocol checks. Nothing else found.
- **UNVERIFIED:** the ID3 and CEA-608 path from real segments through hls.js's demuxer (the test hands hls.js the parsed samples; the mock's media carry neither); the iPhone (native HLS) and the TVs are untouched.
