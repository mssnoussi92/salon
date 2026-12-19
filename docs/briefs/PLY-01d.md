# PLY-01d: hlsjs engine: lazy chunk, self-hosted worker, contract tests with tracks

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 32; v1 `PLY-04`) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for the dependency (hls.js 1.7.4), the SEC-08 allowlist and the CORS mapping |
| Design PR first? | no: the port is frozen (`CORE-01`), DESIGN.md §5.3 says what an engine must do, PLY-01c set the pattern |
| Brief written by, date | PLT for the orchestrator, 2026-12-10; review: TL |
| Status | In review (PR #56) |

## 1. Goal
Live TV in the web app: hls.js plays the provider's live `.m3u8` into the one `<video>` through Media Source Extensions, where the capability table routes live to it (desktop Chromium and Firefox, the Android families; OD-08). Films stay html5. hls.js is a lazy chunk (never in the first download) and its transmuxer worker is a file served from our own origin (`worker-src 'self'`, no `blob:`). The walking skeleton plays a channel with it.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 32:** "`hlsjs` engine: lazy chunk, self-hosted worker (`worker-src 'self'`), pinned version, contract tests including tracks; routed only where G0-4 and GT-3 passed". G0-4 and GT-3 never ran (OD-08): the table's OD-08 defaults route live to hls.js, and the owner's staging test decides.
- **US-43 AC2, 04 B7:** engines are never in the first download.
- **04 B8, 03 §7.3:** hls.js's worker from our origin through `workerPath`; CSP `worker-src 'self'`, `media-src` keeps `blob:`.
- **03 §8.3, DESIGN.md §5.3** (as PLY-01c): `create()` touches nothing; `load()` resolves on the first frame, rejects `aborted` on its signal and `blocked` when autoplay is refused; `release()` never rejects, is idempotent and resolves when no request can follow; two loads never overlap; errors map to `EngineError.kind`, with the HTTP status only hls.js sees (03 §6.3).
- **ADR-0005 §7, US-44 AC1–AC3:** audio and subtitle tracks (names, languages) for PLY-01f, switched without a reload.
- **Checks:** plays through the 302 on one token; tracks listed and switched; no request after `release()`; one connection across zaps; 404/403/503/401 at the 302; CORS off fails cleanly; `pnpm verify`, `pnpm build && pnpm build:check` green; `pnpm knip` no worse than `main`.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlayerEngine`, `PlayerEngineFactory`, `EngineFailure`, `EngineError`, `EngineEvents`, `EngineTracks`, `Track`, `VideoHost`, `PlaybackSource`, `PlaybackPrefs` (`DEFAULT_PREFS.liveFormat` is `m3u8`), `Clock`. **No contract change.**
- **Module surface** (`@salon/platform-web`): `createHlsjsEngineFactory({ clock }): PlayerEngineFactory`: id `hlsjs`, `embedded`, available where `MediaSource` (or `ManagedMediaSource`) takes H.264 + AAC. `create()` imports the engine module and hls.js as two lazy chunks.
- **EngineError mapping** (`hlsjs-errors.ts`, fatal errors only): network: a timeout → `timeout`; status ≥ 400 → `http` with `httpStatus`; status 0 on the manifest while online → `cors`; else `network`. Media: a codec error → `format`; any other → `recoverMediaError()` once per stream, then `decode`. Key system → `format`, mux → `decode`. A fatal error also rejects a `play()` under way (the muted start after `blocked`); a release rejects it `aborted`.
- **Tracks** (`hlsjs-tracks.ts`): `audio-<i>` / `text-<i>` in hls.js's order; `lang`, `label` from the playlist; `isDefault` = the rendition playing, the subtitle track showing.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §5.3, §6.3, §6.5; 03 §3.4.5, §6.3, §7.3, §8.3; 04 §1.5 B7, B8, §4.1; ADR-0005 §1, §2, §7; toolchain-lock (hls.js 1.7.4).

## 5. Files and lane
- **Wrote (L7):** `packages/platform-web/src/engines/` (`hlsjs-factory.ts` eager, `hlsjs-engine.ts` lazy, `hlsjs-errors.ts`, `hlsjs-tracks.ts`, `engine-parts.ts` shared with html5, tests), `src/assets.d.ts` (`?url`), `package.json` (hls.js from the catalog), `docs/briefs/PLY-01d.md`.
- **Outside the lane, needed:** `apps/web/src/app.ts` (the engine line), `apps/web/vite.config.ts` (`chunkSizeWarningLimit` above the hls.js chunk: G8 turns Vite's warning into an error), `tools/sec08-scan.ts` + test (two identifiers in hls.js, never fetched), `packages/test-fixtures/mock-provider/vitest-global-setup.ts` (two mock suites), `apps/web/src/app.browser.test.ts` (a live step), `pnpm-lock.yaml`.
- **Not touched:** `core/{ports,domain,data/api.ts,app/catalogue.ts}`, the capability table, `docs/07`.

## 6. Dependencies
PLY-01c (merged), QA-02 (mock HLS: master with `fr`/`ar` audio and an Arabic WebVTT track, a 3-segment live window looping a 10 s clip), WSK-01 (merged). PLY-01f and the player stories follow.

## 7. Test plan
- **Browser mode (platform-web, real Chromium, mock provider):** `hlsjs-engine.test.ts` under a `worker-src 'self'` policy: blocked autoplay and the muted start, a failure after the refusal; factory and lazy import; the worker URL same-origin and not `blob:`; 302 and one token; abort; overlapping loads; release mid-download and after playing (quiet past a playlist reload); five held zaps and five to the first frame, `maxActiveStreams` 1; a held slot's 403; 404/403/503/401; CORS off and API-only; unreachable; a broken playlist; the token forgotten after the first frame; a fatal media error recovered once, then `decode`; play on across the loop; tracks listed and switched on the same token. `controller-hlsjs.test.ts`: the real controller, lease and desktop table with both engines: live resolved in `.m3u8` and routed to hls.js, live → film → live one at a time, stop, TITLE_REMOVED / PROVIDER_DOWN / STREAM_FAILED, no URL or token in a log. `hlsjs-errors.test.ts`, `hlsjs-tracks.test.ts` (pure). `app.browser.test.ts`: a channel plays on `hlsjs`, Back releases it.
- **Device checks** (owner, staging): desktop Chrome and the Fold 4 play a channel (muted, "Press OK for sound"); zap; Back stops it and the network panel shows no request after; audio `fr`/`ar` where the provider has them.

## 8. Budgets
First-download JS 80.3 KB gzip (80.0 KB without the factory; budget 150 KB): only the factory is eager. Lazy: `hls` 180.6 KB gzip (engine chunk, no limit), `hlsjs-engine` 2.3 KB (≤ 60 KB), worker `hls.worker` 41.1 KB gzip (118 KB raw). es-check ES2019 passes on both chunks and the worker.

## 9. Privacy and safety notes
The URL goes only to hls.js; the engine never logs and hls.js runs with `debug: false` (its logs name URLs). The error mapping reads only type, details, `fatal` and the status. No new host: the stream URLs are the provider's. SEC-08 allows `aomedia.org/emsg/ID3` and `www.w3.org/ns/ttml#styling`, path-exact (identifiers hls.js compares, never fetched). Rules at risk: 4 (one stream: `hls.destroy()` before the next load), 11 (CSP), 12, 13.

## 10. Out of scope
Track preferences (PLY-01f), recovery and the busy retry (PLY-01b), the Lifecycle adapter (PLY-01e), RouteSelector memos (US-43), capability data changes, any UI.

## 11. Open points
- **UNVERIFIED:** CORS on the real provider's stream chain (G0-4; without it every live start is `cors`, then STREAM_FAILED on desktop); everything outside Chromium (CHiQ WebView, the Fold 4, Firefox); `backBufferLength: 30`; whether track ids stay stable when hls.js switches audio groups; how fast a real provider frees the slot after `release()` (PLY-01b's waits).
- **Teardown:** `whenEmptied` now resolves the task after `emptied` (both engines): Chromium fires `emptied` with the element still `NETWORK_NO_SOURCE` and ends its load algorithm a task later (`NETWORK_EMPTY`). hls.js aborts its requests and empties the element in the same task, so a load right after a held answer sent its 302 before the mock had seen the old answer close: a 403 from the strict mock, every run. One task later the mock saw the close first on an idle laptop (6 of 6), not under `pnpm verify`'s load. No client can wait for a server to notice a close, so the two tests that abort a held answer and start at once give the next 302 a 200 ms answer delay (`answeredLate`); a load that left the old answer open still fails them. A real provider slow to see the close refuses the zap with a 403: PLY-01b's waits (DESIGN.md §5.1, U5).
- **TL:** status 0 on the manifest is `cors` (the next in-app route, no memo) though a dropped connection looks the same; PLY-01b's account check tells them apart. A `decode`/`format` memo (US-43) would demote hls.js for all live: the selector should not remember per container for live. Proposal only: html5 as a second in-app live route on desktop Chromium (native HLS in recent Chrome) needs evidence first.
