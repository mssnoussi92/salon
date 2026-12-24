# CHORE-SHELL-17: Small leftovers of the shell and of its tests

| | |
|---|---|
| Release / milestone | v0.2, round 18 |
| Priority, size, lane | S; S; L5 Shell, FE-1, with small edits outside it, listed in the PR. Reviewer: a different agent. No design PR |
| Written, status | FE-1 for the orchestrator, 2026-12-24. In review (PR #142) |

**Goal.** Four faults seen in passing, each a commit with its test. No new dependency, nothing in the first download beyond a few bytes, no change of what one sees.

1. **The touch stage and the window's picture are asked for again when only their stylesheet failed.** Vite puts a handler chained on `import()` inside its own preload helper, which throws after it; so a refused stylesheet left every screen of the phone on "This screen didn't load", and Try again asked for nothing. The catch now stands outside an async function that awaits the import, as in `features/player/sheets.ts` (`CHORE-SIZE-18`, #129). A lint rule refuses the other shape in device code.
2. **`contextmenu` ends a press** (`PRESS_ENDS`): Ctrl+click on a Mac sends `mousedown`, `contextmenu`, and no `mouseup`. A finger's long press sends it before any `mousedown`, so it finds no press to end. UNVERIFIED on a real Mac, and on a real phone.
3. **The hang of `header-slide.browser.test.tsx`: not found.** See below. Nothing is changed, no limit is raised.
4. **Two slow or doubtful tests.** `engine.test.ts` made the full catalogue (71,234 films) for its first thousand of each kind, which have hardly any tag: now 300 of each in 60 categories, 0.1 s instead of 3, three times as many kinds of names, and four names that repeat a word. `grid-focus.browser.test.tsx`, "from row to row", counts frames since #126 (`atRest()` in place of 400 ms): it looks in the first frame after the key, the window shifts in the second. 30 runs under load, no failure: left as it is.

## The hang: what was tried, and where to look next
- **It hung once for certain** (run 51457125984, 23 December 22:49 UTC): 488 of 489 test files ended, this one never reported, and the job was stopped at 20 minutes. The other 20-minute run (51534608441, first try) isn't a hang: Chromium's download took 17 of them.
- **It isn't a wait of the test.** The silence lasted 15 minutes; all its tests running into their 15 s limit take 8. The held key's race, whose clock could loop, wasn't in this file yet.
- **It was, as far as the logs tell, the first file of a page opened in mid-run.** When the pages of another project end, Vitest opens one more. In the green run of the same code this file started such a page, at the same moment as `focus-fill`'s; in the hung run `focus-fill`'s page opened and this one's never spoke. In the later runs that were read, other files open those pages.
- **Vitest 5.1.1 has no limit** on the load of a page's frame, on its answers to "prepare" (which starts the coverage) and "execute", or on a file's import: any of them lost is silence for ever.
- **Not reproduced:** this file alone, 30 runs with coverage, the processor busy (load 14 to 18), all green; 68 short runs of files that mostly open pages, no hang. No line of the hang guard in the CI and nightly runs since #126.
- **Next:** wait for the guard, which names the file and says where its page's code is. If the page runs no code, or the file was never collected, it is Vitest's opening of a page and not this test: then look at `grow()` and "prepare" in `@vitest/browser`, and compare with runs without coverage.
