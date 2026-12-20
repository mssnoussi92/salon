# BUG-PLY-12: Another app from a failed channel, a play() while the page is hidden, and a failure kept through the page hidden

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch, round 13 (the Fold 4 first, OD-14) |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for DESIGN.md §5.4 (a decided design point) |
| Design PR first? | no: three fixes inside the controller, no contract change |
| Brief written by, date | PLT for the orchestrator, 2026-12-20; review: TL |
| Status | In review (PR #27) |

## 1. Goal
Three PlaybackController defects that round 12 found (PR #20's and PR #21's open issues). The owner tests on the Fold 4: a failed channel handed to another app, or left while the phone switched apps, must come back with its words and its channel to zap from; and nothing may start a stream while the page is hidden.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-20)
1. **Another app from a failed live channel.** Today, after Open in another app or Copy stream link from a failed channel, zap and previous channel have nothing to start from, because `stop('external')` → `halt` moves the generation on. And `stop()` clears the channel's banner while the state is still `failed`, which ends the player's `keepFailure`, so it shows "Playback stopped". Fix both: after handing a failed channel to another app, CH+/CH−/swipe and previous channel still work from that channel, and the words stay right.
2. **A play() while the page is hidden** (`Lifecycle` `hidden` or `frozen`; for example a late Next episode or an autoplay) still starts a stream. The controller must not start a stream while hidden: defer it until visible, or refuse it with a state the UI already shows. Decide, and write it in DESIGN.md.
3. **The page hidden while a channel is `failed`**: the failure's words are replaced by "Playback stopped" (US-47's T20). Keep the failure's words if it was failed.
- Tests at the controller level, with fake timers, for each; the US-47 release specs (`release.test.ts`) still pass. No contract change.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlaybackController` (`play`, `zap`, `previousChannel`, `openExternally`, `stop`), `PlaybackState`, `Lifecycle` (`hidden`, `visible`, `frozen`, `resumed`), `InputSource`. **No contract change.**
- **Decided (DESIGN.md §5.4):** a `play()` while hidden or frozen is **refused, not deferred**. It settles at once, with no resolve, no request and no banner. The state stays `idle` ("Playback stopped", Play again) or the same item's failure; another item's failure ends first (T20). `zap()` and `previousChannel()` do nothing while hidden. `visible` clears both hidden and frozen, `resumed` clears frozen only. A key or a tap (`InputSource`, `deps.activity`) means someone sees the page.
- **A failure kept:** from `failed`, `stop('hidden')` and `openExternally` for the failed item keep the state, its generation and its banner: no write and no T20. A zap that hasn't settled yet is dropped, and an external holder is let go.

## 4. Doc sections that apply
- `packages/core/src/app/playback/DESIGN.md` §3, §4.1, §4.2 (T20), §4.3, §5.2 (G5), §8.1, §11, §15; PRD US-47 AC1, AC3, AC4; 05 §4.11.6 ("Released (page hidden): nothing plays"); OD-14 item 3 (the controls stay when playback fails).

## 5. Files and lane
- **L7:** `packages/core/src/app/playback/` (`controller.ts`, `types.ts` (comment), `transitions.ts` (T20's words), `DESIGN.md`, `page-hidden.test.ts` (new), `external.test.ts`, `release.test.ts`, `controller.test.ts`).
- **Not touched:** `core/ports`, `core/domain`, `packages/ui` (the player's `keepFailure` is harmless and now redundant: see 11), `docs/07`.

## 6. Dependencies
PLY-01a (the state machine), PLY-01e (the Lifecycle adapter), US-45/US-45d (`openExternally`), US-47 (`release.test.ts`), US-51c (the panel over the controls).

## 7. Test plan
- **Node (core, fake clock), each reproduced on `main` first (20 failures there):**
  - `external.test.ts`: Open in another app, Copy stream link and no `ctx` from a failed channel keep the same state and banner, with no release. Then CH+, CH− (a swipe) and previous channel play from it, with the other app's holder let go first. Also: Try again; another item handed over still stops (T20); a zap that hasn't settled is dropped and the failed channel named again; the page hidden or a newer start while the URL resolves (no other app); a failed film.
  - `page-hidden.test.ts`: (2) a late Next episode (nothing resolved or asked, settled at once, `idle`, then one request after `visible`); a channel during the hidden stop's slow release; frozen then resumed while still hidden; frozen alone; zaps and previous channel while hidden; a late play() under a failure of the same item and of another (T20); a key and a tap while the page counts as hidden. (3) A failed channel with the page hidden or frozen: the failure and banner stay, nothing is asked for an hour, and on return CH+ and Try again work. Also: a zap that hasn't settled; a failed episode; Back still T20; a failure still being let go ends `idle`.
  - `release.test.ts`: unchanged except "a channel that failed" × hidden/frozen, which now expects the failure kept (item 3). Its other checks still hold: nothing is asked for 6 h, no timer is left, and Play again asks once.
- **Owner (staging, the Fold 4, French):** a failed channel → ⋯ Open in another app (or Copy stream link) → back: the failure's words stay, and ▲/▼, a sideways swipe and Last channel zap. A failed channel → switch apps → back: the same words, not "Playback stopped".

## 8. Budgets
No dependency. About 0.4 KB gzip on the first download (the controller is in the boot bundle); measured in the PR.

## 9. Privacy and safety notes
No URL is kept or logged. New log lines carry kind, id and reason only. Rules at risk: 4 (one stream: nothing starts while hidden; an external holder is still let go before any in-app start), 12, 13 (mock and fakes only).

## 10. Out of scope
⋯ More under a failure (US-51c's open question, FE-2); a zap after another app from a channel that was *playing* (`idle` has no base, DESIGN.md §8.1); keeping a failure that is still being let go when the page goes; reading the page's visibility at boot (the frozen `Lifecycle` has no getter).

## 11. Open points
- **FE-2:** `player-model.ts`'s `keepFailure` no longer changes anything for the panel's Open in another app or Copy stream link, since the state stays `failed`. It can go in a later UI change. US-51c also hid ⋯ More under a failure because the controller had nothing to zap from afterwards; that reason is gone now.
- **UNVERIFIED (owner):** that the Fold 4's Chrome, the iPhone and the TVs fire `visible` when the page comes back. A key or a tap counts as shown anyway, so no device stays blocked.
