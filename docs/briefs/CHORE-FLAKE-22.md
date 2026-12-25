# CHORE-FLAKE-22: A tap lost after a flick

| | |
|---|---|
| Release / milestone | v0.2 (round 22) |
| Priority, size | M; S (an orchestrator chore: `main`'s CI went red) |
| Lane, author | L5; FE-1. One test of L6's |
| Reviewer; design PR first? | A different agent; no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-25 |
| Status | In review |

## 1. Goal
"Test the keys … a tap opens it" (`diagnostics-by-hand.browser.test.tsx`, 960 × 540) sometimes finds no dialog. Find whether the test or the page loses the tap, and mend that one.

## 2. Found
- **The page loses it.** A finger lifted while it moves is a flick, and Chromium then flings, though nothing scrolls on the TV's layout. The next tap only stops that fling: its `pointerdown` and `pointerup` reach the page, its click never comes. Tried on the page before the change: lost 4 times of 5 right after the flick and 0.3 s later, 0 of 5 after 1 s, 0 of 5 when the finger rested 0.25 s before it was lifted. `touch-action: none` doesn't help.
- **In the household:** on a TV whose browser sends touches (`CHORE-SCREEN-20`), a press right after a flick of the page did nothing. On that TV itself: UNVERIFIED.
- **In the test:** the test before ends with a flick, under a dialog.

## 3. Done
- `shell/pointer-scroll.ts` takes a drag's `touchmove` (`preventDefault`), so the browser has no fling to start. Two fingers still zoom. Under a dialog the page takes nothing, as before: a dialog's own list may scroll by the browser's hand.
- `swipe()` of the tests holds 0.1 s before it lifts. A flick has tests of its own, down and across, at both sizes: 4 of 4 fail without the change.
