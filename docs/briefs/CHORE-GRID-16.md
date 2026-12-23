# CHORE-GRID-16: the poster grid's focus on a slow processor

| | |
|---|---|
| Release / milestone | The new look (07 §6.1), beside `UI-13b`; before the TVs are tested |
| Priority, size | M; S |
| Lane, author | L5 Shell, focus, design system; FE-1. `features/browse` is lent by L6 (small edits) |
| Reviewer | A different agent; the TL for the virtualiser's window (its `DESIGN.md` §4 to §6) |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-23 |
| Status | In progress (PR #94) |

## 1. Goal
On Chromium 79 with the processor slowed six times, moving the focus in the Movies grid in TV mode took far more than the 100 ms promised: 137 ms along a row, 203 from row to row (`UI-13a`'s measure). Home and Live TV were fine. The TV with its remote is the look's first target, so the grid must answer as they do, without looking different.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-23)
1. A move along a row and from row to row comes under 100 ms at the median and under 200 at the longest, on Chromium 79 slowed six times. If the target can't be met: what is left, and why.
2. "Without changing what the owner sees": the frame, the scale and the halo of 05 §2.8 stay, and come at once.
3. A test fails when a move does the work that was the cause. It counts work, not milliseconds.
4. **US-11 AC5** (PRD): "Focus moves within **100 ms (P50)** on the reference TV."

## 3. Contracts and types
None. `window.ts` gains `holds` and `lineOn`, inside the package.

## 4. Doc sections that apply
- 05 §2.8 (the four signs of focus), §2.9 (motion), §3.7 (what gets lighter first); PRD US-11 AC5.
- **Updated here:** 05 §2.9's line on `motion-fast`; `packages/ui/src/virtual/DESIGN.md` §4, §5, §6.

## 5. The causes, each found in a trace of one key press
Nothing on screen asked for this work. A key's cost up to its frame, in CPU of the main thread and not slowed, was 30 ms along a row and 46 on a walk down new rows (longest 79). It is 11 to 14, and 17 (longest 22).

1. **The frame's fade (100 ms) on the cards.** Chromium 79 gives an element whose opacity moves a layer of its own, then has to split the grid around both frames, the one that comes and the one that goes. Every poster was drawn again when the fades began and when they ended: 381 pictures a key along a row; 2 without the fade. Neither the halo, nor the scale, nor the stacking order cost anything measurable.
2. **The place where the track's layer begins.** It is where the first thing drawn in it begins. The first column's halo and each shift of the window moved it, and all was drawn again: 173 to 218 pictures, now 3 (first column) and 38 to 62 (a shift).
3. **The window's shift came with the key,** two lines (12 posters to render) on every second row: about four times an ordinary move's work, before the frame could move.
4. **The header's slide** changes `--screen-block-size`, an inherited value: 879 to 897 elements restyled, 352 to 355 once the browse panes stop it.
5. **The line above the grid** is 34 px tall with language chips and 32 without: going from one film to another could resize the grid, which measures itself again.

## 6. What was decided
- **On TV a poster's or a plate's frame has no fade** (`cards.module.css`). It comes at once, as the scale and the halo beside it already do. 05 §3.7 lists the fades among the first things to go on a slow set. Everything else focused keeps its fade.
- **The track is as long as its content** in the transform model too, and a grid's has an empty box larger than any halo: its layer keeps its place.
- **The window shifts after the frame that shows the move,** one line at a time. When the focus outruns it, it shifts with the key as before: nothing empty is ever shown.
- **`--screen-block-size` stops at the browse panes,** which don't use it. The shell still hands it to the other screens: `UI-13b` fixes the header and ends it for all.
- **Tried and left out:** the class set after the DOM focus in `packages/focus` (no steady gain), no pseudo-elements on the cards at rest (more restyling at each shift), `contain` on tiles (no gain).

## 7. Files and lane
`packages/ui/src/virtual/`, `components/cards.module.css`, `features/browse/browse.module.css` and the guard beside it. **Not touched:** `ui/shell`, the sheets, `packages/focus`.

## 8. Dependencies
`UI-13a` (#90), merged.

## 9. Test plan
- **Chromium (`ui-layout`), `features/browse/grid-focus.browser.test.tsx`:** the real screen and stylesheets. Along a row exactly two tiles change and nothing animates. From row to row two tiles change, only the track slides, and what follows changes one line of tiles at most. The layer's holder is larger than the first poster's halo, and the track keeps its length. The grid is as tall with and without chips. The cards don't inherit the screen's height. Each of the six changes, taken back alone, fails a test.
- **Component (`virtual/`):** the shift waits for the move's frame and takes one line; keys faster than the frames; a list that leaves before its shift.
- **Owner (staging, the TV when chosen):** Movies, along a row and down ten rows, one press at a time and held.

## 10. Budgets
First-download JS 150 KB, styles 45 KB, ≤ 1,500 elements in TV mode. Numbers in the PR.

## 11. Privacy and safety notes
None: no data, request, URL or log. Placeholders in the tests.

## 12. Out of scope, open points
- UNVERIFIED on a real TV: `AND-00` and `UI-20` measure there.
- **A held key costs what it did,** about 50 ms of CPU a row, new posters included: the frames that follow each other are the cost there, not the move.
- A press against an edge (the frame's 6 px answer, 05 §2.9) still draws the posters again, about 30 ms: it moves no focus.
- After a row's move the new line of posters still costs four to five times the move itself, now behind it. Keys faster than that wait on a slow set; drawing fewer lines ahead would be the next step, if the TV shows it.
