# CHORE-CMP-20: A build never takes the companion down

| | |
|---|---|
| Release / milestone | v0.2 V2.2, before Movies and Series ask for builds every day (OD-30) |
| Priority, size | E; S |
| Lane, author | L4 Companion; BE-1 |
| Reviewer | A different agent; the TL for the end of the worker (ADR-0011 §1) |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-25 |
| Status | In review (PR #167) |

## 1. Goal
Opening Movies or Series will soon ask the home server to prepare catalogues every day, for a household with 22 accounts. A build that is stopped, because a film starts, must end alone: today it can end the companion's whole process, a phone's transfer to a TV included.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-25)
1. "Node 26.13.1 can abort the whole process when a build's worker is ended (`worker.terminate()`) while it is making a gunzip or gzip stream. Reproduce it first in a loop outside the repository's tests and say how often. Then end a worker without that […]. A test that fails without the change […]. Cancelling must stay quick for a person who starts a film (say how long, before and after)."
2. "The build's peak on CI is 269 to 293 MB for a limit of 300 (`QA-15`'s benchmark). Find what makes the last tens of MB […] and take the cheap part away; don't change the file's format. Give five runs before and after, on the build container. If nothing cheap is found, say so with the figures and change nothing."
3. "An unknown error code in an index's status reads as `UNKNOWN` on the device instead of refusing the whole answer (`IndexStatusSchema`, one line and its test)." **Found done:** #117 did it, and test I15 (`companion.test.ts`) holds it. Nothing to change.

## 3. Contracts and types
None changed. The worker's input gets a field of the companion's own, `endSwitch` (`WorkerInput`, `types.ts`).

## 4. Doc sections that apply
`server/companion/src/modules/search-index/DESIGN.md` §6 (the worker), §7 and §12 (the memory); ADR-0011 §1, §6.

## 5. Files and lane
- **Writes:** `server/companion/src/modules/search-index/` (`worker-end.ts` is new), its tests, `DESIGN.md`; a row in ADR-0011's amendments.
- **Must not touch:** the titles' route and contract (`CORE-21`, `CMP-06`), `core/domain`, `core/app`.

## 6. Dependencies
`CMP-03a`, `CHORE-CMP-16`, `US-64`: merged.

## 7. Test plan
- **B18, the switch:** ended once and at once when no stream is made; left to the worker while one is; no stream begins after it.
- **B18, with Node's own streams,** in a process of its own: 60 workers that do nothing but make them are ended, and the process goes on. Without the change it aborts.
- **B18, through `run-build.ts`:** a stop and the 5 minutes both let the worker finish the stream in hand.
- **B18, the real build:** every stream it makes, one for each answer and one for each part of the file, goes through the switch.
- **B12:** a stop still takes less than a second in the middle of a list.
- **`pnpm companion:memory`,** five runs before and after, on the build container.

## 8. Budgets
A stop within a second. The build's peak under 300 MB (ADR-0011 §6). The web app isn't affected.

## 9. Privacy and safety notes
Rules 12 and 13. The switch is one number: no login, no address. A stopped worker still takes the login with it.

## 10. Out of scope
A child process (AM-37), a streaming parser, the file's format, a newer Node.

## 11. What came out of it (`DESIGN.md` §6, §12)
- **How often:** 1 abort in 10 ends of a worker that only makes gunzip streams; 5 of 12 processes, in 2,672 builds of the release's own code stopped as such a stream is made; none in 1,200 stopped at any moment. With the change: none in 3,600.
- **A stop:** 8 ms at the median and 59 at P95, before and after. Around an answer's stream 118 ms at most, 42 before.
- **The peak,** five accounts searched, five runs each on the build container: 245 to 272 MB before, 220 to 247 after. On CI's machine 259 to 292 before, 239 to 263 after.

## 12. Open points
- **UNVERIFIED:** CT 110, and a real catalogue (`CMP-04`).
- **No test holds the 8 MB check** (`checkRoom`, `index-worker.ts`): it was only tried by hand, on the laptop. 2 of 26 processes aborted without it, none of 26 with it.
- **For whoever updates Node:** B18's test aborts today when `endWorker` always terminates. When it no longer does, `worker-end.ts` can go.
