# CHORE-PLAYER-13: The player's follow-ups from round 13 (⋯ More under a failure, the screen's own failure hold, the Other sources sheet and offers on touch, the double-tap's arrow, the slow double-tap in 05 §5.8)

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 14, follow-ups from round 13's reviews: PRs #27, #32, #35) |
| Priority, size | M; S (07 §4.9 row 28) |
| Lane, author | L6 Features; FE-2 (`packages/ui/src/features/player/**`; one listed edit in docs/05) |
| Reviewer | A different agent (FE-1 or FE-3) |
| Design PR first? | no: follow-ups only; no contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-22, from the round's task and the three reviews |
| Status | In review (PR #50) |

## 1. Goal
Five loose ends the reviews of BUG-PLY-12 (#27), CHORE-PLAYER-12 (#32) and US-65 (#35) left. The owner tests the player on the Fold 4 first (folded 344 px, unfolded 884 px), then the laptop: each one is something the owner meets there. Fix each with a test that fails on main, and look at the player in the three modes.

## 2. Acceptance criteria (from the task, as checks)
- **F1. ⋯ More comes back under a failure.** US-51c hid it because nothing could zap after another app; BUG-PLY-12 removed that reason, and the PO agreed. Under a failure's panel, ⋯ More ends the bottom row on TV and the desktop (a live channel's row, a failed film's row, last as in the transport) and sits in the phone's top bar (Audio and Subtitles stay gone). Open in another app and Copy stream link act on the item that failed (`openExternally(kind, failedCtx)`), and its panel stays, never "Playback stopped"; Other sources opens the sheet, so under **Do nothing** a failure has a way to it too. Down from the panel still enters a live row at ▲ ▼; Right reaches ⋯; Back from the row goes to the panel. After ⋯'s dialog the focus is back on ⋯ (it stays on screen), not on the panel. Not under a stopped channel's panel (BUG-PLY-13): nothing is left there for it to act on.
- **F2. `keepFailure`.** Dead for Open in another app and Copy stream link where the controller keeps the failure itself (BUG-PLY-12: its state is that item's `failed`). **Decision:** not removed outright, because one case still needs it: once other sources tried a copy (US-65), the controller is on the copy while the panel words the first source's failure, whose link or app is asked for, so the controller stops, the policy's run ends, and the screen would say "Playback stopped". The flag becomes `kept` (the view kept as it was), set only in that case, cleared by anything that starts here (Try again, a zap, another film or episode). While kept: Try again plays the first source as a plain start; ⋯ More has no Other sources (the policy has nothing to list from: `listable()`).
- **F3. The Other sources sheet and offers.** (a) The phone's sheet: its title starts where its item title, rows and foot line start (24 px; on main 16 px), as TV's and the desktop's side sheet do. (b) The offers on touch are each as wide as the next: full width, one above the other, on the phone and on the tablet ("Tablet: the phone's offers", 05 §4.11.7; on main the 884 px tablet wrapped them into centred buttons of their words' widths); a phone held sideways (a short screen) keeps one row, of equal widths, Other sources… under it.
- **F4. The double-tap's arrow.** The seek bubble no longer shows the skip button's "10" icon beside a clamped "−4 s" or a run's "+30 s": a plain arrow (the back arrow, turned for a jump ahead), physical in both writing directions as the seek bar is (05 §5.8, §7.7).
- **F5. 05 §5.8.** The double-tap row adds the slow double-tap rule CHORE-PLAYER-12 built: a second tap within 0.7 s of the first one's lift; the controls the first tap showed take no tap meanwhile. A listed edit, with F1's lines in §4.11.7 and §4.14.2.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController` (`openExternally`, `state`), `OtherSources` (`list`, `retryOrigin`). **No contract change.**
- The feature's own: `PlayerSourcesModel.listable(): boolean`; `hasRowMore(model, stopped?)` and `hasLiveRow(…, stopped?)` (the last argument now means a stop's panel, not any panel); the test stand-in's `handOver(playback, ctx?)` (the controller's PLY-13/BUG-PLY-12 rule).

## 4. Doc sections that apply
05 §4.11.1 (the button row, ⋯ last), §4.11.4 (the phone's top bar), §4.11.7 (offers, the sheet, "Tablet: the phone's offers"), §4.14.2 (the panel in the player), §5.4 (a dialog's focus back to its opener), §5.8 (the double-tap), §7.7 (time runs left to right); BUG-PLY-12's DESIGN.md §5.4 (`keepFailure` in the controller); the US-51c, US-65 and CHORE-PLAYER-12 briefs.

## 5. Files and lane
- **L6:** `packages/ui/src/features/player/{player-model,sources-model}.ts`, `{controls,player-screen,sources}.tsx`, `{player,sources}.module.css`, `test-support.tsx` and their tests; a new browser-mode test, `player-sources-layout.browser.test.tsx`; this brief.
- **Outside the lane, listed:** docs/05 §5.8's double-tap row, §4.11.7's sheet line and §4.14.2's "In the player" paragraph (F1, F5).
- **Must not touch:** the frozen contracts, `core/app/playback` (L7), the kit (`components/`, L5: the sheet's title is aligned from the feature's stylesheet), docs/07 (plan corrections in the PR body).

## 6. Dependencies
BUG-PLY-12, CHORE-PLAYER-12, US-65, US-51c, US-45a/d: merged.

## 7. Test plan
- **Integration (happy-dom, real shell, focus engine, PLY-28's real policy where named):** `player-failure.test.tsx`: ⋯ under a failed channel's row (TV) and film's row (desktop), the phone's top bar (French); Down to ▲ ▼, Right to ⋯; Open in another app and Copy stream link from ⋯ on the failed item, no stop, the panel stays, the focus back on ⋯; none where nothing is offered. `player-sources.test.tsx`: Do nothing, ⋯ → Other sources → a copy plays; the link while the failure is the controller's (offers stay); the link after a copy failed (the panel kept, the run over, ⋯ without Other sources, Try again plays the first source from its own account). `player-gestures.test.tsx`: the bubble's icon is the arrow, turned ahead. The stand-in controller now keeps a failure through `openExternally` as the real one does since BUG-PLY-12 (`handOver`); `player-stream-link` and `player-open-in-app` use it.
- **Browser (ui-layout, Chromium, real stylesheets):** `player-sources-layout.browser.test.tsx`: the offers' widths at touch 344, 412, 884 and 915 × 412; the sheet's title, item title, first row and foot line start together at touch 344, 412, 884, desktop and TV. `player-touch-layout.browser.test.tsx`: the arrow points left for −, right for +, in `ltr` and `rtl`.
- **Look:** a test build against the mock provider with three accounts (the third's copy failing, two offers), Playwright at touch 344 × 882 (French), 884 × 1104 and 412 × 915, desktop 1366 × 768, TV 1920 × 1080.
- **Device checks (owner, Fold 4):** ⋯ under a failed channel and film (Open in another app stays on the failure); the sheet's title folded; the offers unfolded.

## 8. Budgets
A few lines in the lazy player chunk and its lazy stylesheets; nothing in the first download.

## 9. Privacy and safety notes
Nothing logged, stored or fetched changes; the link still goes to the dialog only. Rule 4: no new stream; another app from a failure holds nothing in-app (the controller's). Rules 8 and 11: `transform`, an element selector and attribute selectors only; no inline style beyond the existing bubble placement.

## 10. Out of scope
The live copy's channel name and programmes (US-65's open question 3, PO); "Sous-titres : Dés…" cut on TV in French (CHORE-PLAYER-12's review note); the `settling` window's tidy-up (#32's note 1); the controller keeping a copy's failure itself (L7).

## 11. Open points
- PO: ⋯ More now repeats Open in another app or Copy stream link where the panel offers it (a format failure), and Other sources while the panel has Other sources…; kept for one menu everywhere.
- UX: on TV in French two "Lire depuis « … »" offers don't fit the panel's measure, so the row wraps into centred buttons of their words' widths, one above the other, and Down from the first goes to Other sources…, not to the second (Right reaching it is UNVERIFIED). Unchanged here (TV and the desktop keep a wrapping row, 05 §7.6); a follow-up could give TV the touch column when the row wraps.
- UNVERIFIED on the Fold 4: the stacked offers on the unfolded screen read well; the arrow is clear enough beside "−4 s".
