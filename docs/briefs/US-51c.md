# US-51c: When playback fails, the controls stay

| | |
|---|---|
| Release / milestone | v0.1, round 12 (the Fold 4 part 1; OD-14 item 3) |
| Priority, size | M; M |
| Lane, author | L6 Features (`ui/features/player`, `ui/features/errors`); FE-2 |
| Reviewer | A different agent: FE-1 (the kit's compact panel, the focus order, the CSS budget) or PLT (the lease and the zap path); the TL for the open points |
| Design PR first? | no: it consumes frozen ports (PlaybackController, the error table) and the player's own zap, guide and retry paths. No contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-20, from OD-14 item 3 and the round's task; review: PO |
| Status | In review (PR #20) |

## 1. Goal
The owner tests on the Fold 4 first (OD-14). Until now a failed playback replaced the whole player with a panel: to try the next channel the owner had to press Back, then pick it in the list. OD-14 keeps the controls: the failure's words show as a panel above the player's bottom bar, and the bar stays usable, in every UI mode.

## 2. Acceptance criteria (copied, not linked)
- **OD-14 item 3** (decisions-log, 2026-12-19; outranks docs/05 §4.14.2, which shows the panel in place of the player): "When playback fails, the controls stay. The failure's words show as a panel above the player's bottom bar instead of replacing the player. The bar stays usable: on live TV the channel list, the previous and next channel and Retry; on a film Retry, Back and the controls. The owner never has to press Back to change channel. This applies in every UI mode."
- **Task AC1 (live):** a failed channel keeps the channel list overlay (US-21), previous and next channel (US-20, the swipe of US-42c), Retry and the panel's own actions.
- **Task AC2 (film, episode):** Retry, Back and the controls that still make sense once the stream is gone.
- **Task AC3 (input):** by keys the focus lands on the panel's first action (Retry) and Down / Up reaches the bar; touch and mouse act directly; the panel never covers the bar.
- **Task AC4 (zap):** zapping from a failed channel starts the next one normally (the lease released first; `ACCOUNT_BUSY` handled).
- **Task AC5:** the reconnecting states (US-24, US-46) keep their words in the same place. Reuse the kit's `ErrorPanel` / `AppErrorPanel` (a compact variant if needed); minimal CSS; English and French.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController` (`play`, `zap`, `state` with `failed`, `releasing`), the error table (`describeError`: `STREAM_FAILED` → retry, next-channel, back; `ACCOUNT_BUSY` → retry), `BusyRefusal` (US-51b). **No contract change.**
- **Kit (L5), one optional prop:** `ErrorPanelProps.compact?: boolean` (over another view: less padding; on a short screen no icon and the full width). `AppErrorPanelProps.compact` passes it on.
- **L6's own:** `ControlsProps.failure?: ComponentChildren` (the panel, placed between the top bar and the bottom row); `PlayerModel.playNext` allowed from `failed`; `offers()` keeps the zap swipe on a failed channel, not the seek or the volume; `handlePanelKey` removed (Up and Down now move between the panel and the row); `hasRowMore` and `hasLiveRow` take `failed`.
- **⋯ More (US-45d, merged after this branch was cut) goes with the stream**, as the Audio and Subtitles menus do: not in a failure's top bar or row, back once something plays. The panel offers another app itself where the error table says one can help (a format this device can't play). After another app the controller has nothing left to zap from (its stop moves the generation on), so a ⋯ under a failed channel would leave ▲ ▼, CH± and Last channel doing nothing. US-45d's dialog guard follows the panel: the focus stays on the failure panel's Open in another app / Copy stream link when its dialog closes; the stopped panel keeps its own.

## 4. Doc sections that apply
decisions-log OD-14 item 3; 05 §4.14.2 (the failure panel; superseded on where it shows), §4.11.1–§4.11.4 (the player's bars, the phone player), §4.11.3 (zap, banner), §2.7 (scrims); US-20, US-21, US-42c, US-51a, US-51b briefs and code.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/player/**` (`controls.tsx`, `player-screen.tsx`, `player-model.ts`, `keys.ts`, `player.module.css`, tests), `packages/ui/src/features/errors/app-error-panel.tsx`, this brief.
- **Outside the lane (listed in the PR):** `packages/ui/src/components/feedback.tsx`, `feedback.module.css`, `feedback.test.tsx` (FE-1's kit): the optional `compact` variant, one class and one short-screen query; no change for the screens that don't ask for it.

## 6. Dependencies
US-20, US-21, US-42c, US-51a, US-51b: merged. Gate 0: none (OD-08).

## 7. Test plan
- **Component (`player-failure.test.tsx`, the real shell and focus engine, manual clock):** TV: the panel between the top bar and the row, no banner, the focus on Try again; keys: Down to the row, Down stays, Up back to the panel then the top bar, Back from the row to the panel, Back from the panel leaves; OK on ▲ tunes 400 ms later through the zapper; CH± zap, Up / Down never do; Try again plays the same channel; the next channel refused: its busy line, then its own panel with the row; touch taps in French; reconnecting keeps its chip and no panel; a failed film: ‹ Close, Try again, Back, Details, no seek bar or transport, Try again from the place it stopped; TV Back and touch ‹ Close leave; the phone's top bar drops its Subtitles icon.
- **Also:** `player-guide.test.tsx` (the channel list from a failed channel, by keys and touch), `player-gestures.test.tsx` (a sideways swipe zaps, a vertical one does not change the volume), `player-next.test.tsx` (Next episode from a failed episode), `player-zap.test.tsx`, `keys.test.ts`, `feedback.test.tsx` (compact only where asked).
- **Browser mode (`player-failure-layout.browser.test.tsx`, real Chromium and stylesheets):** the panel's box between the top bar and the row, just above the row, centred, the row and Try again on screen, at 1920 × 1080 TV, 1366 × 768 desktop, 412 × 915, 344 × 882 and 915 × 412 touch; a failed film on TV and the desktop.
- **Look:** a test build against the mock provider (a refused or unreachable stream), Playwright at TV 1920 × 1080, desktop 1366 × 768, touch 412 × 915, 344 × 882 and 915 × 412 (French); screenshots stay on the laptop.
- **Device checks** (owner, Fold 4, Chrome, French): see the PR.

## 8. Budgets
Entry CSS 11.8 / 15.0 KB, all CSS 30.0 / 45.0 KB (main: 29.9), first-download JS 144.5 / 150 KB unchanged, lazy `player-screen` 28.2 / 60 KB (main: 28.0).

## 9. Privacy and safety notes
No URL, no log, no storage. Rule 4: a zap from a failed channel goes through the controller's zapper (settle delay, the lease released before the next start); a refusal there gets US-51b's busy retry and its own panel. Rule 8: ES2019, no flexbox gap, logical properties; the short-screen query is lowered at build time. Rule 11: no style attribute.

## 10. Out of scope
The stopped state (a film played to its end, "Playback stopped": CHORE-UI-9) keeps its full panel; other accounts as sources (OD-14 item 4, ADR-0020); new words (none added: the panel's are US-51a's).

## 11. Open points
- UNVERIFIED on the Fold 4 (folded, unfolded, on its side), the LG and the CHiQ.
- UX (PO): Down from the panel lands on the row's button nearest the focused action (on TV from Try again: the channel list); the card uses the strong scrim colour with a subtle edge, like the player's menus.
- PLT: after Open in another app or Copy stream link from a failed channel's panel, the controller's `zap` and `previousChannel` find no attempt to step from (`halt` moves the generation on), and the model shows "Playback stopped" (the stop clears the channel's banner while the state is still `failed`). Pre-existing on main, rare (a live format this device can't play); a ⋯ under a failure would need both fixed.
- docs/05 §4.14.2 still shows the panel in place of the player (OD-14 outranks it): the PO updates it.
