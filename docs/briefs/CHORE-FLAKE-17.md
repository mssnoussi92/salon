# CHORE-FLAKE-17: Tests that fail when the machine is busy, round 17

| | |
|---|---|
| Release / milestone | v0.2 (round 17) |
| Priority, size | E; M (an orchestrator chore, no row in 07 §4.3) |
| Lane, author | L5; FE-1. Listed edits in L6's and L4's tests, and in L1's `vitest.config.ts` and `tools/`. Test code only |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-24 |
| Status | In progress |

## 1. Goal
Tests that pass alone fail once or twice a day on a busy machine, and a page that hangs holds the whole run for 20 minutes without a name. Each costs a pull request its hour. Find each cause, mend it, and make a hang end by itself with its file's name.

## 2. Acceptance criteria (the orchestrator's list)
1. Reproduced first: each file many times with the processor loaded on purpose; the rate before and after (at least 30 loaded runs of each file touched) written down.
2. `grid-focus` ("from row to row"), `touch-layout`'s screenshots, `settings-layout`, `settings.test`, `diagnostics-layout`: the cause mended. A test waits for the state it needs, never for a longer time; a limit goes up only where the work measured takes that long.
3. `search-index/module.test.ts` M11: polls every 200 ms; a 429 says its name in the failure.
4. A test that hangs ends by itself in a few minutes, with its file's name; shown with a page that loops for ever, on a scratch branch.
5. A test that a slow machine fails for a good reason isn't softened: the fault is reported or mended.
6. No test deleted or skipped, none checks less, and the whole run isn't slower (its time before and after).

## 3. Contracts and types
None.

## 4. Doc sections that apply
`docs/briefs/CHORE-FLAKE-8.md` and `-9.md` (cold chunks, `settle()`, `warmUp()`); 05 §2.8 (what a move of the focus may change).

## 5. Files and lane
- **New:** `tools/hang-guard.ts` with its test; this brief.
- **Edits:** the tests named in §2 and the player's and handoff's layout tests with the same fixed wait; `settings/test-support.tsx`; `vitest.config.ts` (the guard).
- **Must not touch:** product code, unless a small fault is found; `apps/web`'s composition root, `core/app/sources`, `ui/features/accounts`, `tracks`, `player-model.ts` (other items in progress).

## 6. Dependencies
None.

## 7. Test plan
Loops of each file on one core shared with a busy process, before and after; the guard's own unit tests; `pnpm verify`, `pnpm knip`.

## 8. Budgets
None: nothing that ships changes.

## 9. Privacy and safety notes
Placeholders only. The guard prints file, test and function names, never a URL or a page's content.

## 10. Out of scope
The suite's speed for its own sake; Vitest's project-wide limits.

## 11. Findings
(in progress)
