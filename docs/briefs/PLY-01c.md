# PLY-01c: html5 engine with engine contract tests against the mock server

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 21; v1 `PLY-03`) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for the `blocked` decision (DESIGN.md §6.3) |
| Design PR first? | no: the port is frozen (`CORE-01`) and PLY-01a's DESIGN.md §5.3 says what the engine must do |
| Brief written by, date | PLT for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #44, merged 2026-12-08); the zapping-flake fix: In review (PR #58) |

## 1. Goal
The first real `PlayerEngine`: the browser's own `<video>` playing the provider's URL, so `WSK-01` can play one MP4 through `PLY-01a`'s controller. Its contract tests run in a real Chromium against QA-02's mock provider, which counts connections. They decide the `blocked` question PLY-01a left open.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 21:** "`html5` engine with engine contract tests against the mock server".
- **03 §8.3** (engine contract tests, "run against a local mock stream server that counts connections"): "`release()` guarantees no further request"; "`load()` resolves on the first frame"; "errors map to `EngineError.kind`"; "aborting through the signal works"; "two `load()` calls in a row never overlap".
- **DESIGN.md §5.3** (core/app/playback): "`create()` never touches the `<video>` source (only `load()` attaches, under the lease); `release()` never rejects, is idempotent and resolves when no request can follow; `load()` resolves on the first frame and rejects with `aborted` when its signal aborts, `blocked` when autoplay is refused."
- **DESIGN.md §6.3** (TL): "if PLY-01c's contract test shows the source stays attached after `blocked`, PLY-01c switches to `setMuted(true)` plus `play()` on that source, and keeps the reload as the fallback."
- **ADR-0005 §1 / AGENTS.md rule 4:** one stream at a time; release before the next start; no preview, prefetch or second `<video>`.
- **PRD US-44 AC1–AC3, ADR-0005 §7:** audio and text tracks switch without a reload.
- **Checks for this PR:** the MP4 through the 302 to a fresh token, 206 ranges, the single-connection counter proving release before the next start, a refused second stream, error injection, tracks on the synthetic media (and what Chromium's html5 can't play); no stream URL in a log; `pnpm verify` green; `pnpm knip` no worse than `main`.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlayerEngine`, `PlayerEngineFactory`, `EngineFailure`, `EngineError`, `EngineEvents`, `EngineTracks`, `Track`, `VideoHost` (ports/player.ts); `PlaybackSource`; `Clock`. **No contract change.**
- **Module surface** (`@salon/platform-web`): `createHtml5EngineFactory({ clock }): PlayerEngineFactory` (id `html5`, `embedded`, always available) and `createVideoHost(video): VideoHost` (one opaque host per element).
- **EngineError mapping:** `MediaError` 1 → `aborted`, 2 → `network`, 3 → `decode`, 4 → `format` when `canPlayType` answers '' for the container, else `network` with `mediaErrorCode: 4`; `play()` refused `NotAllowedError` → `blocked`, `AbortError` → `aborted`.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §5.3, §6.3 (updated here), §12, §15.
- 03 §3.4.5 (PlayerEngine), §6.3 (only hls.js sees HTTP status), §8.3; 04 §4.1 (html5: "Always (it's tiny)", tracks), 04 §5 (browser mode); ADR-0005 §1, §2, §7.

## 5. Files and lane
- **Wrote (L7):** `packages/platform-web/src/engines/**` (engine, errors, tracks, host, test support, tests), `packages/platform-web/src/index.ts` (export line), `packages/core/src/app/playback/{controller.ts, DESIGN.md}` and its specs (the `blocked` decision), `docs/briefs/PLY-01c.md`.
- **Outside the lane, needed by the tests:** `vitest.config.ts` (L1: the platform-web project's global setup and two Chromium flags); `packages/test-fixtures/mock-provider/vitest-global-setup.ts` and its test (L2: starts one mock per suite; it lives with the mock because only test files may import test-fixtures).
- **Not touched:** `core/{ports,domain,data/api.ts,app/catalogue.ts}` (frozen), `docs/07`.

## 6. Dependencies
`PLY-01a` (merged), `QA-02` (the mock provider and synthetic media, merged). `PLY-01d` (hls.js) and `WSK-01` follow.

## 7. Test plan
- **Browser mode (platform-web project, real Chromium, mock provider):** `html5-engine.test.ts` (the engine alone: 302, fresh token, 206; startAt; abort; overlapping loads; release mid-download and after playing; five zaps on held connections with `maxActiveStreams` 1; a refused second stream; 404/403/503/401, a raw .ts, a body that isn't media, a cut answer resumed, a failure after the metadata; pause, seek, ended; MP4 and MKV audio `fre`/`ara`, a `<track>` subtitle, native HLS where offered). `controller-html5.test.ts` (the real controller and lease over it: the muted start, one stream at a time, stop, failed states, no URL in a log). `media-errors.test.ts`, `html5-tracks.test.ts` (pure parts).
- **Node:** core playback specs for the `blocked` paths; `vitest-global-setup.test.ts`.
- **Device checks** (owner, staging, with `WSK-01`): an MP4 starts (muted if the browser refuses sound, "Press OK for sound"); Back stops it and the network panel shows no further request; an MKV with two audio tracks on the LG (GA-10).

## 8. Budgets
The engine is about 2.7 KB gzip minified (measured with Vite, core external), eager by 04 §4.1; apps/web doesn't import it yet. Release: no request after `release()` resolves; the teardown waits at most 1 s.

## 9. Privacy and safety notes
The URL goes only to `video.src`; the engine never logs. The tests build URLs with the placeholder account (`USER`/`PASS`) on a loopback mock; the controller test fails if a log line holds the URL, the account or the mock's address. Non-negotiables at risk: 4 (one `<video>`, release before the next load, no preload), 12 (no URL in logs), 13 (mock only).

## 10. Out of scope
hls.js (`PLY-01d`), the Lifecycle adapter (`PLY-01e`), track preferences (`PLY-01f`), the RouteSelector (`US-43`), the classifier's busy retry (`PLY-01b`), wiring into the app (`WSK-01`), any UI.

## 11. Open points
- **UNVERIFIED:** everything outside Chromium (LG, CHiQ WebView, iPhone Safari): whether the source stays attached after `blocked`, `audioTracks` (GA-10), the error codes; how fast a real provider sees the connection close after `release()`; what "selected track" means per engine (`isDefault` = playing now, GA-10).
- Chromium's html5 can't play a raw MPEG-TS film (`format`), shows no HLS WebVTT rendition as a text track, has `audioTracks` only behind a flag (a default Chrome lists no audio track), and Chromium 79 has no native HLS (`PLY-01d`).
- The autoplay tests need a page that was never activated: a failure screenshot activates the page and every frame in it, and Chromium lets a frame autoplay with sound once a frame it is in was activated. So the platform-web project takes no failure screenshot, `assertAutoplayRefused` checks the frame and its ancestors, and the tests still run first in their file.
- **Flake fixed (CI run 48197884463, PR #50):** "a network failure after the metadata" got code 4: a busy Chromium can fail the source on the mock's cut at once, before the metadata, with no range request for the rest (reproduced 1 in 30 runs under CPU load: code 4 at 16 ms, `readyState` 0, only the 302 and the first answer asked; why it skips the resume is UNVERIFIED, likely it had taken no byte yet). Code 4 there is HTML's rule, and the engine already says `network` (STREAM_FAILED, never FORMAT_UNSUPPORTED): no engine change. The test now holds the first answer's half open (the mock's `reset` scenario with `bodyLatencyMs` pauses between the half and the cut) and drops the connection only after the first frame; a new test pins the before-metadata case.
- **Flake fixed (CI job 147984810536, PR #58):** "zapping through five streams held open" found a released stream's connection still open after more than 8 s. Its wait for "one connection open" could be met by the previous stream's connection, not yet closed, so the release could come before this stream's own answer was open. A probe (not committed) showed what such a release does: 1 to 5 ms after `load()`, 24 of 160 releases left the connection open, each time with the answer's headers sent and no body byte (the same without the 302). It stayed open until the body started (body after 300 ms or 1.5 s), or about 5 s when the body waited 10 s. The test now waits for the stream's own `/play/` answer: none of 400 releases right after it, under CPU load, left the connection open. `connectionsClosed()` (test-support) shows the mock's counters, streams and requests when it fails. No engine change: the engine can't close the socket; its notes and DESIGN.md §5.3 say so. **UNVERIFIED:** which part of Chromium keeps the socket (likely its HTTP stack draining the body); why CI saw more than 8 s, not 5; whether a real provider or the TVs show it (a zap during a slow start may find the slot still held: U5, PLY-01b).
