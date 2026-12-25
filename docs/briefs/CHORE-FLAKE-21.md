# CHORE-FLAKE-21: Tests that fail when the machine is busy, the companion's

| | |
|---|---|
| Release / milestone | v0.2 (an orchestrator chore, no row in 07 §4) |
| Priority, size | E; S |
| Lane, author | L4 and L2; BE-1. One line of L1's `vitest.config.ts` |
| Reviewer; design PR first? | A different agent; no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-25 |
| Status | In progress |

## Goal
The reviews of 25 December met tests that fail on a loaded machine and pass alone. Mend the causes: a test waits for the state it needs, and counts nothing that a slow machine changes. None is skipped, none checks less. Tests only, but for a real fault that one of them shows.
