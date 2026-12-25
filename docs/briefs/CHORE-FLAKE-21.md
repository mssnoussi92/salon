# CHORE-FLAKE-21: Tests that fail when the machine is busy, the companion's and core's

| | |
|---|---|
| Release / milestone | v0.2 (an orchestrator chore, no row in 07 §4) |
| Priority, size | E; S |
| Lane, author | L4 and L2; BE-1. Listed edits in L3's tests and in L1's `vitest.config.ts` |
| Reviewer; design PR first? | A different agent; no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-25 |
| Status | In review (PR #175) |

## Goal
The reviews of 25 December met tests that fail on a loaded machine and pass alone. Mend the causes: a test waits for the state it needs, and counts nothing that a slow machine changes. None is skipped, none checks less. Tests only, but for a real fault that one of them shows.

## Findings
On the build container (6 cores), with 10 to 12 busy loops and 3 or 4 Vitest at once: a load of 25 to 32. Failed runs, `main` → now.

| Test | Cause | Now | Failed |
|---|---|---|---|
| `titles`: 600 pages a minute | 600 real answers in 5 s | The limit and what is left are read from the answer (`limitOf`); the 429 itself is in `app.test.ts` and M9. S13 and P7 of `module` too: 21 s → 7 s, the build itself | 20 of 20 → 0 of 20 |
| `account-indexes`: gone, then back | Builds from source, 1.3 s of the processor's time each, outlast 20 s; a look every 50 ms uses up the companion's 300 answers a minute (the causes of `CHORE-FLAKE-17`) | The release's worker (`release-worker.test-support.ts`, taken out of `module.test.ts`); a look every 200 ms; 50 s before a hang is one | 1 of 20 → 0 of 20 |
| The three others of that file with three builds; both of `dev/search.test.ts` | the same; the app's own 3 s for an answer | the same; ten times the app's time | 12, 12, 12, 11, 12 of 12 → 0 of 18 |
| `build.test.ts`, B15 and 36 others | The test clock ended every list at 100 ms | Only the list that never comes | Not seen under load, 0 of 20. With each list 150 ms late: 37 of 46 → 0 of 46 |
| `classify`: 351 names in 400 ms | One stop of the process | The fastest of three (`timeOf`); the 100 ms of `content-language-service` too | 7 of 12 → 0 of 18 |
| `redactor`; F1 of `search-cached`; B12 of `run-build` | A second or more of work, at the edge of 30, 5 and 20 s | 120 s; 30 s; 50 s | 6, 2, 1 of 12 → 0 of 18 |
| `index-files`, S14, P8, `handoff-service` | Vitest's own 1 s for the disk or a first request | 20 s | 0 of 12 → 0 of 18 |
| `outbound`, G9 | 10 ms for a connection to go | Until it has gone; two side by side still fail it (tried) | 0 of 12 → 0 of 18 |

- **The fault, in the dev server:** `companion:dev` answered 404 to `/api/*` between its own start and the companion's. 404 means "no companion", and a device that asked in that moment gave its build up. It answers 502, as Caddy does; `dev.test.ts` holds it (404 on `main`). Nothing of this is in a release.
- **`vitest.config.ts`:** 30 s for a test of `core` and `server`, as `tools` has: the first test of a file starts Fastify and passed 5 s on the laptop (`dev.test.ts`, `titles.test.ts`). It ends a hang; what must be fast says so itself.
- **Left as they are:** "within a second" of B12 and M15, which is what they test (0 failures); waits that can only make a test stricter (`pause(30)` before "not settled yet").
