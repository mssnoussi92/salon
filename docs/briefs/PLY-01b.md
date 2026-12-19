# PLY-01b: Recovery, resume saving, the long-pause reload and the failure classifier as data

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch (07 §4.3 row 30) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for the DESIGN.md changes |
| Design PR first? | no: PLY-01a's design (DESIGN.md §1, §4.2 T9–T13, §5.2, §6.5) already places these in the controller; this item fills its seams |
| Brief written by, date | PLT for the orchestrator, 2026-12-11; review: TL |
| Status | In review (PR #81) |

## 1. Goal
A stream that stalls or breaks comes back by itself: the controller lets the connection go, asks the provider for the original URL again (a fresh token) and plays on at the same place, three times at most. A film or an episode keeps its place in the library while it plays, so Continue watching (US-40) and a reload can resume it. A start the provider refuses is told apart (busy, expired, gone, format) by 03 §6.3's flow, written as data. The re-open (release, fresh URL, load at a position, paused or playing) is one function BUG-SEEK-1's far seek can call.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 30:** "Recovery (request the original URL again; wait 1, 2, 4 s), resume saving (every 10 s, on pause, Back, error and hidden), idle timeouts, the failure classifier as data".
- **US-24 AC1:** "Given a live stream stalls for **more than 8 s** or reports an error, then the app shows "Reconnecting…" and requests the **original** URL again to get a fresh token. It makes up to 3 attempts, waiting 1 s, 2 s and then 4 s." **AC2:** "Given all attempts fail, then the app shows a `DIAG-03` message with **Retry**, **Next channel** and **Back**, and stops retrying by itself." **AC3:** "A zap or Stop during reconnecting cancels it immediately." **AC4:** "The redirected (tokenised) URL is never stored."
- **US-46 AC1:** "Given a film or episode stalls for **more than 10 s**, or there's a network or media error, then the app requests the **original** URL again (fresh token) and jumps back to the last known position (±2 s). It makes up to 3 attempts, waiting 1, 2 and 4 s, and shows "Reconnecting…" meanwhile." **AC2:** "Given playback was paused for **more than 5 min**, when I press Play, then the app reloads from the original URL at the paused position." **AC3:** "Redirected (tokenised) URLs are never stored."
- **US-40 AC1:** "For films and episodes, the position is saved every **10 s** while playing, and also on pause, on Back or exit, on an error, and when the page is hidden." **AC5:** "Live channels never create resume points."
- **US-47 AC2** (idle timeouts): "Given live playback with **no input for 4 h**, then "Still watching?" appears. If nobody answers within 60 s, playback stops." (PLY-01a built it, counting in `recovering` too; `recovery.test.ts` now shows it through a recovery.)
- **03 §6.3:** release first, then offline → `DEVICE_OFFLINE`; HTTP 404 → `TITLE_REMOVED`; 5xx/52x → `PROVIDER_DOWN`; otherwise the account check (bypassing the 30 s pacing once): auth 0 → `AUTH_REFUSED`, Expired → `ACCOUNT_EXPIRED`, Banned/Disabled → `ACCOUNT_DISABLED`, unreachable → `PROVIDER_UNREACHABLE`, Active → format/decode → `FORMAT_UNSUPPORTED`, else `ACCOUNT_BUSY` with **one automatic retry after 3 s** (03 §6.1). "The thresholds and the order of the last two branches are **data**." Never a probe request to a stream URL.
- **Checks:** one stream at a time in every retry (release before the next request, `maxOpen ≤ 1`); no request after a zap or Stop during recovery; engine contract tests against the mock provider: a stall, a drop, a 302 with a fresh token; `pnpm verify`, `pnpm build && pnpm build:check` green; `pnpm knip` no worse than `main`.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlaybackController`, `PlaybackState` (`recovering.attempt: 1 | 2 | 3`), `PlayContext.startAtSec`, `PlayerEngine` events, `StreamLease`, `AppError`, `ErrorCode`, `AccountStatus`, `DataClient.resolvePlayback`/`checkAccount`, `ProgressInput`. **No contract change.**
- **L7's own (not contracts):** `PlaybackTimings` gains `stallLiveMs` (8 000), `stallVodMs` (10 000), `recoveryWaitsMs` ([1 000, 2 000, 4 000]), `longPauseMs` (300 000), `resumeSaveMs` (10 000), `busyRetryMs` (3 000). `PlaybackObserver.position?(ctx, at, moment)`, `ResumeMoment = 'tick' | 'pause' | 'recovering' | ReleaseReason`. `createFailureClassifier({ online, check?, rules? })` and `FailureRules` (`FAILURE_RULES`). `createResumeSaver({ library })`: the observer that turns a position into `LibraryService.recordProgress` (CORE-11b) and flushes on every moment but `tick`.
- **For US-40:** the saved position is `LibraryService.resumeAt(itemKey)` / `progressOf` (CORE-11b), now fed by the saver; **Resume** passes it as `PlayContext.startAtSec`, which every load (and recovery's first position) honours.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §4.2 (T9–T13), §5.2 G5, §6.3–§6.5, §7, §9.1; 03 §4.5 (recovery), §4.6 (resume), §6.1–§6.3; ADR-0005 §1, §5; PRD US-24, US-40, US-46, US-47.

## 5. Files and lane
- **May write (L7):** `packages/core/src/app/playback/` (`controller.ts`, `types.ts`, `internal.ts`, `position.ts`, `classify.ts`, `resume.ts` (new), `index.ts`, `DESIGN.md`, specs), the two controller browser tests in `packages/platform-web/src/engines/`, this brief.
- **Outside the lane, needed:** `apps/web/src/app.ts`: the root passes the classifier (with the session's paced account check) and the resume saver (the LibraryService, made after the controller), and its test.
- **Not touched:** `core/ports`, `core/domain`, `core/app/library`, the UI, `docs/07`.

## 6. Dependencies
PLY-01a (controller, T9–T13 rows), PLY-01c/01d (engines, `stall` on `waiting`), PLY-01e (watchdog), CORE-11b (`recordProgress`, `flush`, `resumeAt`), CORE-11a (`refreshStatus(id, 'play-refused')`). Follow-ups: US-24, US-46 (acceptance), US-40 (Resume / Start over, Continue watching), US-51b (messages), BUG-SEEK-1 (the far seek through `reopen`).

## 7. Test plan
- **Node (core, fake clock):** `recovery.test.ts`: stalls (8 s live, 10 s VOD; a short one, a paused one), errors and a live `ended` → T9, tries after 1, 2, 4 s, each with a fresh `resolvePlayback`, the lease released before each wait, the last position (±0) and the sound kept, T12; three failures → `releasing(error)` → `failed`; zap, Stop, hidden, a newer play during a wait or a try → released at once, nothing requested after; the long-pause reload (T10) at the paused position, a short pause just resumes; the busy retry (once, after 3 s; not after recovery). `resume.test.ts`: positions every 10 s of play, on pause, recovery, Back, hidden, error, zap, `ended` (watched); never live, never before the first frame, never 0 from a released engine; the saver's `ProgressInput`. `classify.test.ts`: every branch of 03 §6.3, the rules as data. Every spec ends with `spec.verify` (one stream, nothing after stop, no timer, no secret).
- **Browser mode (platform-web, real Chromium, the mock provider):** hls.js live: a stall (the old token's requests hang) and a drop (they fail) each recover with a second 302 and a new token, one stream at a time; Stop during recovery requests nothing more. html5 film: the long-pause reload asks a fresh 302 and plays on at the paused position (±2 s); a refused start (the slot held) gets one retry after 3 s and plays.
- **Device checks** (owner, staging): on the laptop and the Fold 4, pull the network for 15 s during a channel and a film: "Reconnecting… (n of 3)", then it plays on at the same place; pause a film over 5 min, then Play; leave a film and reopen it: Continue watching and Resume (with US-40).

## 8. Budgets
Measured: first-download JS 117.2 → 119.3 KB (of 150), first load 130.2 → 132.4 KB (of 400); the player screen unchanged (7.5 KB). No new chunk, no dependency.

## 9. Privacy and safety notes
No URL is kept: every try resolves the original URL again into a local of that try; the logs carry the item kind and ID, the engine, the try, the cause, an error kind or code (never the source, the ItemKey or a title). The saver writes what the library already stores (snapshot: clean title, image, ids). Rules at risk: 4 (one stream: every try re-acquires the lease after the release), 12 (logs), 13 (tests use the mock and placeholders only).

## 10. Out of scope
The Resume / Start over prompt and the Continue watching row (US-40), the error messages and actions (US-51b), the far-seek fix (BUG-SEEK-1: it calls `reopen`), releasing a long-paused film's connection before Play (open point), the "Still watching?" dialog (US-47, PLY-01a built the timer), season and episode numbers in progress records (not in `PlayContext`).

## 11. Open points
- **UNVERIFIED** (G0-5, GA-7, OD-08): how long the provider keeps a slot after a release, and how long a token lives. The waits (1, 2, 4 s), the 5-minute reload and the 3 s busy retry are the PRD's defaults, as timings the root can change per provider.
- **UNVERIFIED:** whether the owner's far-seek failure is a refused range request, an expired token or a stall: recovery now restarts it at the seek position within 1 s of an error, or after 10 s of a stall; BUG-SEEK-1 makes it immediate.
- **TL:** the busy retry is the controller's (DESIGN.md §6.3 named PLY-01b); 07 row 46 lists it under US-51b too. US-51b keeps the message and the acceptance.
- **TL:** a user pause keeps the connection until Play (PLY-01e's open point); letting it go after 5 min would need a state for "paused, nothing held".
