# PLY-01e: Lifecycle adapter: release on a hidden page within 2 s, and the 30 s watchdog (GA-4)

| | |
|---|---|
| Release / milestone | v0.1 M2.2 Watch (07 §4.3 row 33; v1 `PLY-05`) |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent |
| Design PR first? | no: the `Lifecycle` port is frozen (`CORE-01`), and DESIGN.md §1, §3 and §5.2 already say who stops on `hidden` |
| Brief written by, date | PLT for the orchestrator, 2026-12-10; review: TL |
| Status | In review (PR #59) |

## 1. Goal
A device that isn't being watched frees the account's single stream. Switching apps or locking the screen on a phone, hiding a tab, leaving the page: the stream stops and the provider's connection closes within 2 s. Where a device reports nothing (a TV switching input, GA-4), a 30 s watchdog lets the stream go once the picture stops with nobody there. The web app drops WSK-01's stand-in for this adapter.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 33:** "Lifecycle adapter: `visibilitychange`/`pagehide` release within 2 s; a 30-s watchdog as the fallback (GA-4)".
- **US-47 AC1:** "Given playback, when the page is hidden (another app opened, the TV switched input, the screen locked, the tab hidden), then the stream stops and the player lets go of its source **within 2 s**. A film or episode position is saved first."
- **US-47 AC3:** "Leaving the player with Back always stops the stream and lets go of the source. Coming back to the player starts again with a fresh URL."
- **US-47 AC4:** "Once playback has stopped, the network log shows no further requests to stream URLs."
- **03 §1.4 GA-4** (fallback): "A watchdog: no input and no `timeupdate` for 30 s triggers a release; the 4-hour idle check stays".
- **Checks:** the lease freed and no stream request after a hide, `pagehide` or `freeze`, in a real Chromium against the mock provider; coming back starts nothing (no silent restart); the watchdog on the controller's fake clock; `pnpm verify`, `pnpm build && pnpm build:check` green; `pnpm knip` no worse than `main`.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `Lifecycle`, `LifecycleEvent` (`hidden`, `visible`, `frozen`, `resumed`), `ReleaseReason` (`hidden`), `PlaybackState`, `Logger`, `Clock`. **No contract change.**
- **Module surface** (`@salon/platform-web`): `createWebLifecycle({ document, window, navigator, log? }): WebLifecycle` (`Lifecycle` plus `dispose()`). `hidden` once per hiding on `visibilitychange` to hidden or `pagehide`; `visible` once on the way back (`visibilitychange`, or `pageshow` with `persisted`); `frozen`/`resumed` on `freeze`/`resume`; `online` from `navigator.onLine` and its events. Listeners run inside the browser's event; one that throws doesn't stop the next. Logs `lifecycle: <event>` with `via` (the browser event), never more.
- **Controller (L7, not a contract):** `PlaybackTimings.watchdogMs` (default `WATCHDOG_MS` = 30 000; 0 turns it off), `watchdog.ts`. DESIGN.md §9.1 has the rule.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §3 (who calls `stop('hidden')`), §5.2 G5, G6, §7, §9, §9.1 (new); 03 §1.4 GA-4, §3.4.7, §4.5 "Releasing the connection"; PRD US-46 AC2, US-47.

## 5. Files and lane
- **Wrote (L7):** `packages/platform-web/src/lifecycle/` (`web-lifecycle.ts`, `index.ts`, `test-support.ts`, tests), the export line in `packages/platform-web/src/index.ts`, `packages/core/src/app/playback/` (`watchdog.ts`, `controller.ts`, `types.ts`, `internal.ts`, `index.ts`, `DESIGN.md`, specs), the two controller browser tests in `platform-web/src/engines/`, this brief.
- **Outside the lane, needed:** `apps/web/src/app.ts` (the adapter replaces the stand-in, with the root's logger), `apps/web/src/platform/lifecycle.ts` deleted and its test block in `platform.test.ts` removed.
- **Not touched:** `core/ports`, `core/domain`, the capability data, the UI, `docs/07`.

## 6. Dependencies
PLY-01a (the controller already stops with `hidden` on `hidden` and `frozen`), PLY-01c and PLY-01d (their releases are synchronous), WSK-01 (the stand-in). US-47's acceptance (row 41) follows.

## 7. Test plan
- **Node (core, fake clock):** `watchdog.test.ts`: 30 s quiet releases as `hidden`, logged, nothing asked after; the position read first; `timeupdate`s keep a film for hours with one timer; input and the user-driven calls keep it; a platform pause counts, the user's pause doesn't, playing again restarts the count, a refused resume keeps the pause, the next stream is watched again; not while starting or released; with "Still watching?" over 4 h of `timeupdate`s; `watchdogMs` moves it and 0 turns it off.
- **Browser mode (platform-web, real Chromium):** `web-lifecycle.test.ts` on the real document and window. `controller-html5.test.ts`: hidden mid-film, released and closed within 2 s, no request after, showing again restarts nothing, a new `play()` asks a fresh 302; `pagehide` while starting. `controller-hlsjs.test.ts`: hidden mid-channel, hls.js quiet past a playlist reload; `freeze`. The page can't really be hidden in Vitest's Chromium (CDP's `Page.setWebLifecycleState` answers, but no event reaches the test frame), so the tests override `document.visibilityState` and dispatch the browser's own events, as the item allows.
- **Device checks** (owner, staging): on the Fold 4, the iPhone and a laptop, play a channel and a film, then switch apps, lock the screen, hide the tab: the stream stops (the provider shows no connection; the network panel shows no request after); coming back shows "Stopped". On the TVs, switch input and go Home: Diagnostics shows `lifecycle: hidden` with its `via`, or, after 30 s, `playback: watchdog`.

## 8. Budgets
First download: about 0.5 KB gzip more (the adapter replaces the stand-in; the watchdog is in the core chunk). No new chunk.

## 9. Privacy and safety notes
No URL, host or account: the adapter logs the event name and `via`, the watchdog the item kind and ID, the engine and `quietMs`. Rules at risk: 4 (one stream: the release is the controller's lease path), 6 (no secure-context API: `visibilitychange`, `pagehide`, `pageshow`, `freeze` need none), 12.

## 10. Out of scope
Saving the position (PLY-01b's observer; the controller already reads it first), the 5-minute pause reload (PLY-01b), the "Stopped" screen and how to resume from it (US-42, PLY-07), the launcher's bridged lifecycle events (US-18d), US-47's acceptance (row 41).

## 11. Open points
- **UNVERIFIED:** which event the TVs, the CHiQ WebView, the Fold 4 and the iPhone fire when they leave the app (GA-4), and whether a TV that fires none still stops `timeupdate` (the watchdog's premise). The adapter logs `via` so the owner's test answers it.
- **TL:** a film the user paused before the TV switched input keeps its connection (a user pause must not be released after 30 s). PLY-01b could let the stream go after US-46 AC2's 5 minutes of pause, since Play reloads then anyway.
- **TL:** a 30 s stall with nobody pressing a key is released as `hidden` until PLY-01b's stall recovery (8 s, 10 s) takes over.
