# CORE-14: DiagnosticsService: the perf log, P50/P90, the M8 counters, the key log

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 8; M2.2 Watch) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 (the wiring in `apps/web`: a listed edit) |
| Reviewer | A different agent (FE-3 or PLT, who build US-52a on the snapshot); the TL (privacy: what reaches `salon-diag`) |
| Design PR first? | no: no port changes; the service is L3's own, on CORE-03's frozen `Logger`, `Db` and `Clock` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-12, from 07 §4.3 row 8 and the round 9 task; review: TL |
| Status | In review (PR #102) |

## 1. Goal
TVs have no devtools, so every on-device timing comes from the app's own `DIAG-10` log (07 §9.6). This item records the timings (app start to Home, a category's list, its first posters, play, zap and resume to the first frame), each split into the app's share and the network's where it can be, with P50/P90 over the last 50; counts the plays that start and fail for M8; keeps the key log that US-11b feeds; and keeps all of it, and the log CORE-03 redacts, in `salon-diag`. US-52a shows it through `snapshot()`.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.3 row 8:** "`DiagnosticsService`: perf-log spans (app share and network share), P50/P90, the M8 counters, the key log" (DIAG-10).
- **03 §6.6:** "**Performance log (DIAG-10):** spans with marks `input → request → first-frame`. **App share** = request − input − settle delay. **Network share** = first frame − request. Also: Home ready, category open, search. The last 50 events, with P50/P90 computed on demand." "**Counters** for M8: plays started, and failures per code, split into provider-side and app-side." 03 §5.3 `salon-diag`: `perf` "type, item kind + id, `appMs`, `networkMs`, `settleMs`, outcome code"; `keys` "`key`, `code`, `keyCode`, the mapped action"; `counters` "Plays started, plays failed by code (M8)".
- **US-52 AC2** (`DIAG-10`): "A performance log keeps the last 50 events: app start to usable Home, Play to first frame (live and VOD, with the playback engine used), zap to first frame, opening a category and, from v0.2, search. Each event shows the app's share and the network or provider's share where they can be measured, with a P50/P90 summary." **AC3:** "The log contains **no credentials and no full stream URLs**; items are recorded only by kind and id."
- **PRD M8:** "Plays that start without a manual retry. Excludes provider-side failures (expired account, provider down, title removed) and formats the device can't play. ≥ 95 %, `DIAG-10` counters over 2 weeks." **US-29 AC4:** "the first posters appear within 3 s uncached and 1 s cached." **03 §0.2 A1:** the zap settle delay is "left out of the app share. `DIAG-10` records it separately."
- **The task's checks:** spans for category open, first posters, play and zap to the first frame (plus Home ready and resume, as 03 and PRD §5.1 list); P50/P90 over a bounded ring; the key log from US-11b's input source; everything in CORE-03's `salon-diag` rings through the redacting logger, with no credentials, hosts or stream URLs; a snapshot API for US-52a; small edits in `apps/web`; no contract change.

## 3. Contracts and types
- **Frozen, consumed as is:** `Clock`, `Db`, `StorageFactory`, `LogEntry`, `PlaybackState`, `PlayInfo`, `PlaybackRoute`, `EngineId`, `InputAction`, `ReadableStore` (ports); `AppError`, `ErrorCode`, `ItemKind`, `splitItemKey` (domain); `CatalogueService`, `Cached.origin`; L7's `PlaybackObserver` and `StartMarks` (not contracts). **No contract change.**
- **New in `core/app/diagnostics` (L3, exported from `@salon/core/app`):**
  - `perf-log.ts`: `PERF_EVENT_TYPES` (`home-ready`, `category-open`, `first-posters`, `play-live`, `zap`, `play-vod`, `resume`), `PerfSpan` (monotonic marks `start`, `settled?`, `request?`, `end`), `PerfEvent` `{ at, type, kind?, id?, totalMs, appMs?, networkMs?, settleMs?, engine?, cached?, outcome: 'ok' | ErrorCode }`, `perfEventOf`, `percentiles` (nearest rank), `summarize` → `PerfSummary { type, count, failed, total?, app?, network? }`.
  - `counters.ts`: `PlayCounters { since?, started, failed, dropped }` (per code; `dropped` = after the first frame), `failureSide(code)` → `provider | device | app`, `m8Of` → `{ plays, started, appFailed, excluded, rate? }` with rate = started ÷ (started + app-side start failures).
  - `key-events.ts`: `KeyEvent` (US-11b's `KeyLogEntry` fields, `at` in epoch ms).
  - `diagnostics-service.ts`: `createDiagnosticsService({ clock, logger, open? })` → `recordSpan`, `recordKey`, `countStart`, `countFailure(code, phase)`, `recordError`, `snapshot()` (sync: perf, summary, counters, m8, keys, errors, this session's logs, storage state), `ready()`, `logHistory()`, `onChange`, `flush`, `clear`, `dispose`. It owns CORE-03's log persistence.
  - `playback-diagnostics.ts`: `createPlaybackDiagnostics(service)` → `{ observer, watch(state) }`; `joinObservers`.
  - `catalogue-timing.ts`: `createCatalogueTiming({ diagnostics, clock, frame? })` → `{ wrap(catalogue), imageShown() }`.
- `salon-diag` stays at version 1 (CORE-03's stores): `perf` and `keys` rings hold `PerfEvent` and `KeyEvent`; `counters` holds one record, `{ key: 'plays', started, failed, dropped, since }`.

## 4. Doc sections that apply
03 §6.6 and §5.3 (`salon-diag`), §0.2 A1 (settle delay), §2.3 (DiagnosticsService, main thread); PRD §1.4 (M1–M8), §5.1 (timings), US-52; 07 §9.6; 05 §4.13 (what S18 shows); `core/app/playback/types.ts` (`StartMarks`, `PlaybackObserver`); `packages/focus/src/input/types.ts` (`KeyLogEntry`).

## 5. Files and lane
- **May write (L3):** `packages/core/src/app/diagnostics/**`, this brief.
- **Listed edits outside L3:** `apps/web/src/app.ts` (one `salon-diag` storage, the service, the key log, the observer, the catalogue and image timing, Home ready, the flush on `hidden`; `App.keyLog` becomes `App.diagnostics`), `apps/web/src/diagnostics.ts` (new: the DOM side, image `load` and the first screen), `apps/web/src/app.test.ts`.
- **Must not touch:** the frozen contracts, `core/app/playback` (L7), `ui/**` (US-52a shows the snapshot), docs/07.

## 6. Dependencies
CORE-03 (Done), US-11b (Done), PLY-01a/b (Done: `StartMarks`, the observer), CORE-10 (Done). Gate 0: none (OD-08).

## 7. Test plan
- **Unit (Node, `core`):** the shares and their edge cases (settle, cached, no request, marks out of order); nearest-rank P50/P90; the summary per type; failure sides and M8; storage shapes read back (bad records dropped, ids redacted again); the service with the in-memory storage and a fake clock (batching, `hidden` flush, earlier sessions merged, counters added across tabs, three failed writes → memory only, `clear`, `onChange`, logs persisted); the playback observer on the real controller's spec harness (live, zap with its settle delay, resume, a start failure and a failure after the first frame); the catalogue timing (cached and not, aborted, failed, first posters).
- **Component (happy-dom, `apps/web`):** the key log through the root; the image hook and the first screen.
- **Device checks** (owner, staging, once US-52a shows it): on the laptop and the phone, open a category, play a channel, zap, play a film; Diagnostics lists each with its shares.

## 8. Budgets
Part of the first download (the root imports it): about 3 KB gz. One `salon-diag` transaction per store a second at most, none while idle; `salon-diag` opens on the first write, after start-up. No work on a key press beyond a ring push.

## 9. Privacy and safety notes
- Items by kind and provider id only, never the `ItemKey` (it names the host) and never a URL; the id goes through the logger's redactor when kept and again when read back; error `details` the same. Key names only: US-11b never logs what is typed in a field. Nothing leaves the device (US-52 AC4).
- Non-negotiables at risk: 12 (credentials in logs; the redactor, AC3 tests), 8 (no new syntax: `WeakSet`, `Object.fromEntries` exist in Chromium 79).

## 10. Out of scope
The Diagnostics screen and "Show report as text" (US-52a); the device report and `canPlayType` (US-52b, v0.2); search spans (v0.2); key-to-frame focus timings and the `/qa/r` beacon (QA-06, QA-09).

## 11. Open points
- **PO:** M8 leaves out `DEVICE_OFFLINE` with the provider-side codes and `FORMAT_UNSUPPORTED` (the PRD names "provider down" and "formats the device can't play", not an offline device). `STREAM_FAILED` and `UNKNOWN` count against the app.
- **TL, optional contract change (not made):** an uncached category open has no network share: the worker's fetch time isn't in `Cached<T>`. `Cached.networkMs?: number` would split it.
- UNVERIFIED: Home ready ends at the first frame after Home took the focus, from the page's time origin (`performance.now()` 0), on each device; `requestAnimationFrame` on the TVs.
