# CHORE-PLAYER-12: The player's follow-ups from round 12 (taps on fading controls, a slow double-tap, the clamped "+10 s", "En direct" on one line, the transport's key order, the picture's name on a failure)

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 13, fixes to round 12's player: PRs #15, #18, #19, #20) |
| Priority, size | M; S |
| Lane, author | L6 Features; FE-2 (`packages/ui/src/features/player/**` only) |
| Reviewer | A different agent (FE-1 or FE-3) |
| Design PR first? | no: fixes only; no contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-20, from the round's task and the four reviews (no row in 07) |
| Status | In review (PR #31) |

## 1. Goal
Six faults the reviews of US-42c (#15), US-45d (#18), UI-06b (#19) and US-51c (#20) left for a follow-up. The owner tests the player on the Fold 4 first, by touch: each fault is one a finger meets. Fix each with a test that fails on main, and look at the player in the three modes.

## 2. Acceptance criteria (from the task, as checks)
- **F1. Fading controls take no tap.** From the moment the controls start to hide (the layer keeps `visibility: visible` for `--motion-base`, 150–200 ms), no control in it takes a tap or a click, in every mode: a tap 120 ms after they hid, where Pause was, reaches the picture (it shows them again) and never pauses the film. Keys still move the focus; US-42c's ghost-click handling (the click after a lift) is unchanged.
- **F2. A slow double-tap.** Two taps on the same side third of a playing film, 300–700 ms apart (the second pressed within `SEEK_RUN_MS`, 0.7 s, of the first one's lift), seek as a double-tap: −10 s / +10 s, "−10 s" on that side, the controls hidden, one seek 500 ms after. The first tap still runs single at 0.3 s (it shows or hides the controls). The controls it shows take no tap until that window has passed (0.4 s after they appear), so a second tap where Back (top left) or Subtitles (top right) has just appeared is the picture's: it never leaves the player or opens a menu. After the window, or after a tap elsewhere, a swipe or a held press, a tap is a tap again. **Decision:** both halves of the task's either/or: the window alone would leave Back under the finger; untappable controls alone would turn the slow double-tap into show-then-hide.
- **F3. The real jump.** A double-tap held at the film's start or end says what it did: "−4 s" from 0:04, "+5 s" 5 s before the end; nothing when it moved nothing (at 0:00, or a further tap at the end, which keeps the run's total).
- **F4. "En direct" on one line.** The Live tag in the player's title never wraps ("En / direct" at 344 px in French): the provider's name is the part cut with an ellipsis (05 §7.6).
- **F5. The transport's key order.** On TV and the desktop, on an episode, Right from play/pause walks +10 s, Audio, Subtitles, Next episode, ⋯, whichever registered first (the menus come when the engine reports tracks, Next episode when the series' details are read). Fixed places in the transport only; the live row and the phone's top bar keep theirs.
- **F6. The picture's name on a failure.** While a failure (or a stop) shows its panel, the picture's accessible name no longer follows the hidden controls store ("Show the controls" / "Hide the controls" while the controls are on screen): the picture leaves the accessibility tree (`aria-hidden`, no name), since a tap on it does nothing there (the model's `tap` ignores it; it no longer toggles the store). With the channel list open over a failed channel, it is named "Close the channel list" again.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController`, `PlaybackState`. **No contract change.**
- The feature's own: `GestureSink.tap(slowMs)` (how long a slow double-tap may still come; 0 where none can); `PlayerTouch.settling: ReadableStore<boolean>`; `TouchHost.nudge(deltaSec): number | null` (the seconds the head really moved; was `boolean`); the screen's `data-settling` on `.player`.

## 4. Doc sections that apply
05 §5.8 (touch gestures: the 0.3 s window, the 0.7 s run), §4.11.4 (phone player: Back and the menus in the top bar), §4.11.1 (the button row: Audio ▾, Subtitles ▾, Next episode ›, ⋯), §2.9 (motion: the fades), §7.6 (provider text cut, never the interface's), §7.3 (accessible names); the US-42c, US-45d, UI-06b and US-51c briefs.

## 5. Files and lane
- **L6:** `packages/ui/src/features/player/{gestures,touch,player-model}.ts`, `{controls,player-screen}.tsx`, `player.module.css` and their tests; one new browser-mode test, `player-touch-layout.browser.test.tsx`; this brief.
- **Must not touch:** the frozen contracts, the kit (the tag keeps its class: the player's `.title` carries `nowrap`), docs/05 and docs/07 (corrections in the PR body).

## 6. Dependencies
US-42c, US-45d, UI-06b, US-51c, US-36, US-44a/b: merged.

## 7. Test plan
- **Unit (happy-dom, fake timers):** `gestures.test.ts`: the slow double-tap on each side, at the window's last moment, and its run; none on the other side, after the middle, a swipe or a held press; the taps that run inside another press's click offer no window; the window ends with a swipe. The old "too late" case moves past the run window.
- **Integration (happy-dom, real shell and focus engine):** `player-gestures.test.tsx` (touch): the slow double-tap with `data-settling` while it may come, the seek and the controls hidden after it; the window's end, Pause then a button's again; the clamped "+5 s" and "−4 s", nothing from 0:00. `player-next.test.tsx` (TV, desktop): Right and Left walk Audio, Subtitles, Next episode, ⋯ when the menus come last, and when Next episode comes last. `player-failure.test.tsx` (TV, desktop, touch): the picture's `aria-hidden` and no name under the panel, through a click and a key; back after Try again. `player-guide.test.tsx`: the list over a failed channel names the picture, closed it leaves the tree again.
- **Browser (ui-layout, Chromium, real stylesheets):** what a tap reaches (`elementFromPoint`): Pause and ‹ while shown, the picture from the moment they hide (touch 412 and 344, desktop, TV); Back and Pause the picture's while a slow double-tap may come, the second tap on Back's place seeks; "En direct" on one line at touch 344, 412 and 700, desktop and TV in French, the name cut on the phone. The hit tests and the touch titles fail on main (checked by taking each fix out); desktop and TV had room already.
- **Look:** a test build against the mock provider (the 60-s film, a live channel), Playwright at touch 344 × 882 (French) and 412 × 915, TV 1920 × 1080 (French), desktop 1366 × 768.
- **Device checks (owner, Fold 4):** a tap during the controls' fade; a slow double-tap near Back; a double-tap in a film's first seconds; the live title folded, in French.

## 8. Budgets
Little CSS (one rule and one declaration in the player's lazy stylesheet) and a few lines in the lazy player chunk; nothing in the first download.

## 9. Privacy and safety notes
Nothing logged, stored or fetched changes. Rule 4: no new stream; the slow double-tap seeks through the same 500-ms commit. Rules 8 and 11: `:not()` with a simple selector (Chromium 79 has it), no `:is()`, no inline style.

## 10. Out of scope
A longer double-tap window (a feel question for the device test, US-42c's review); the bubble's icon (the skip button's, which draws a 10); docs/05 §5.8's wording (PR body); the info panel (UX-9).

## 11. Open points
- UNVERIFIED on the Fold 4: the 0.7 s window for a slow double-tap, and 0.4 s of untappable controls after a side tap, feel right (owner).
- 05 §5.8 could add: "a second tap within 0.7 s of the first one's lift still makes the double-tap; the controls the first tap showed take no tap meanwhile" (UX / PO).
