# CHORE-FLAKE-17: Tests that fail when the machine is busy, round 17

| | |
|---|---|
| Release / milestone | v0.2 (round 17) |
| Priority, size | E; M (an orchestrator chore, no row in 07 §4.3) |
| Lane, author | L5; FE-1. Listed edits in L6's and L4's tests, and in L1's `vitest.config.ts` and `tools/`. Test code only |
| Reviewer; design PR first? | A different agent; no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-24 |
| Status | In review (PR #126) |

## 1. Goal
Tests that pass alone fail once or twice a day on a busy machine, and a page that hangs holds the run for 20 minutes without a name. Each costs a pull request its hour. Mend the causes, and make a hang end by itself.

## 2. Acceptance criteria (the orchestrator's list)
1. Reproduced first, with the processor loaded on purpose; the rate before and after, at least 30 loaded runs of each file touched.
2. `grid-focus`, `touch-layout`, `settings-layout`, `settings.test`, `diagnostics-layout`, `search-index/module` M11: the cause mended. A test waits for the state it needs, never for a longer time.
3. A test that hangs ends by itself in a few minutes, with its name.
4. A test that a slow machine fails for a good reason isn't softened. None is deleted or skipped, none checks less; the whole run isn't slower.

## 3 to 10
- **Contracts, budgets, dependencies:** none. **Doc sections:** `CHORE-FLAKE-8.md`, `-9.md`; 04 §6.2 (the guard added).
- **Files:** new `tools/hang-guard.ts`, `components/picture.test-support.ts`; edits in the files of §11, `settings/test-support.tsx`, `vitest.config.ts`. **Not touched:** product code.
- **Test plan:** loops on one core shared with a busy process; the guard's unit tests and one real run. **Privacy:** the guard prints file, test and function names, no address. **Out of scope:** Vitest's project-wide limits.

## 11. Findings
Loaded: one core shared with a busy process, the laptop's load at 9 to 20.

| File | Cause | Now | Failed, before → after |
|---|---|---|---|
| `grid-focus` | A fixed 400 ms. With no frame drawn in it, `up` after `down` turned back a slide that hadn't moved, and the browser starts no transition. The screen is right | `atRest()`: until nothing moves | 1 of 15 → 0 of 30 |
| `diagnostics`, `receive`, five player layouts | The same fixed wait | the same | 0 of 12 → 0 of 30 (diagnostics); 0 of 30 (the others) |
| `touch-layout`, `focus-fill` | `page.screenshot` took 1.6 s, 11.5 s at worst, with the whole project on the core; a test takes up to four in its 15 s | `pictureOf()` asks the browser itself: 0.3 s, 2.8 s at worst; 240 pairs, the same pixels | 0 of 10 → 0 of 30; longest test with the project, 21.8 s → 10.7 s |
| `settings.test` | The French words loaded cold inside a wait of 1 s; served 1.5 s late, it fails each time | in the support's warm-up | 0 of 10 → 0 of 30 |
| `search-index/module` | A build's worker read the sources again, 1.3 s of the processor's time, some 50 times. Builds outlasted 20 s, or the looks every 50 ms used up the 300 requests of a minute and the 429 read as `undefined` | the release's bundle, 0.2 s; a look every 200 ms; a refusal says its name | 3 of 6 → 0 of 30 |
| `grid-race` (found by these loops) | 200 drawn frames: 4 s in CI, 9 s on the build container, 17 to 19 s with three pages on the core. That is the work itself | its own limit, 45 s | three pages 5 of 7, one page 0 of 3 → one page 0 of 30 |

- **`settings-layout`:** mended by #115; 0 of 12, then 0 of 30. **The unnamed failure** of `features/settings` or `core/app/library` may be the French words (UNVERIFIED).
- **The hang:** Vitest's limits are timers in the page, so a loop without an end stops them too; loading a page, reading its file and its coverage have none. The guard names a file quiet for 2 minutes (for 30 s more than the longest limit of its tests when that is longer: two have a test of 120 and of 150 s), or with 6 browser tests in a row out of their time, says where its code is and whether the page draws, and closes the page. A page that loops for ever ended the run in 2 min 14 s.
- **Why `header-slide` hung isn't known.** 16 loaded runs with three pages and coverage: all 30 tests green each time. #121 changed two of its tests and `atRest()`, which the hung tree didn't have. Next time the guard says where the page is.
- **Time:** the touched files 204 s → 125 s in CI; the whole run 191 s, 187 to 251 s in the six runs before. The guard's own share: some 3 s of the processor's time in the browser project, 1 to 2 s on the clock over 14 small files.
- **Left to their lanes:** `core/search/engine.test.ts` (0.85 s of its 5 s; past them once, #122); `languages-layout`'s drags (40 s once with the project on one core; never seen to fail).
