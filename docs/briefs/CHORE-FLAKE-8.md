# CHORE-FLAKE-8: Five tests that fail under load

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 9) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4.3) |
| Lane, author | L7 Playback and platform; PLT. For this item PLT also edits FE-1's tests in `packages/ui` (L5) and one Settings test (L6), listed below |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | PLT for the orchestrator, 2026-12-12 |
| Status | In review (PR #104) |

## 1. Goal
Five tests failed now and then in rounds 7 and 8, in CI or in a local `pnpm verify` on the busy laptop, and passed on a rerun. Find each root cause and fix it, so a red run means a real fault. Test code only, unless the cause is in the product.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. `hlsjs-engine.test.ts` › "selectAudio switches to the ar rendition on the same token" (`last(lists)` undefined; failed once in CI): root cause found and fixed.
2. The same file, the live release test ("after a playing live stream: no event, no request past a playlist reload": timed out): root cause found and fixed.
3. `header.test.tsx` › "OK opens the section at once and goes into it": root cause found and fixed.
4. `virtual-pool.test.tsx` › "a 2,000-poster grid: the focus walks to the end and back" (its 5 s limit): root cause found and fixed.
5. `settings.test.tsx`, its first test, timing out under the coverage run while its lazy chunk loads: root cause found and fixed.
6. A time limit is raised only where the work is legitimately slow under coverage, and the PR says so.
7. Proof: each file runs at least 20 times in a loop, two loops in parallel, before and after the fix; the counts are in the PR.
8. `pnpm verify` is green, and `pnpm knip` is no worse than on `origin/main`.

## 3. Contracts and types
None. No frozen contract changes.

## 4. Doc sections that apply
- `core/app/playback/DESIGN.md` §5.3 and 03 §8.3: the engine contract (`tracks` fires when hls.js updates or switches them; `release()` resolves when no request can follow).
- `docs/briefs/CHORE-FLAKE-7.md`: the last round of the same kind.
- `packages/ui/src/virtual/DESIGN.md` §14: the element budget the poster walk checks.

## 5. Files and lane
- **May write:** `packages/platform-web/src/engines/hlsjs-engine.test.ts` (L7), this brief.
- **Listed edits outside the lane:** `packages/ui/src/shell/header/header.test.tsx` and `packages/ui/src/virtual/virtual-pool.test.tsx` (L5, FE-1); `packages/ui/src/features/settings/settings.test.tsx` (L6). Test code only.
- **Must not touch:** product code, the mock provider, `vitest.config.ts`, `docs/07-delivery-plan.md`.

## 6. Dependencies
PLY-01d (#56), US-44a/b (#70, #75), UI-07 (#69), UI-04 (#40), UI-08 (#66), CHORE-FLAKE-7 (#78), all merged.

## 7. Test plan
- Two loops in parallel, 20 runs each, before and after the fix: the hlsjs engine file (platform-web, with coverage) and the three UI files (focus-ui, with coverage), as `pnpm verify` runs them. Vitest's JSON report counts each test. After the fix, 10 more runs per loop with three CPU-bound processes beside them, for a load at least as high as before.
- Probes (not committed) that make each race happen every time: an `Hls` subclass that fires AUDIO_TRACK_SWITCHED 800 ms late; the coming-soon chunk loaded 600 ms late (`vi.mock` with a delay); the Settings chunk 1.5 s late. Each fails the old test with the error seen in CI or in a local verify, and passes the new one.
- Mutation checks (not committed) for the live release test: a late XMLHttpRequest and a late `fetch` of a segment on the released token. The new check fails on both.
- `pnpm verify` once at the end.

## 8. Budgets
None.

## 9. Privacy and safety notes
No URL is logged: the tests keep reading the mock's log by token and file. Placeholders only. Non-negotiable 4 (one stream): the selectAudio test still counts one stream start and one stream.

## 10. Out of scope
Engine and shell changes; Vitest's project-wide timeouts; other slow tests (noted in the PR if seen).

## 11. Findings
1. **selectAudio** (a race): `tracks()` names the Arabic rendition as soon as the switch starts, but hls.js fires AUDIO_TRACK_SWITCHED, and the engine its `tracks` event, only from its playback tick, once the old audio is flushed from under the playhead. The test waited for the Arabic requests at the mock, then read the event once. On a loaded page the requests can come first. The event is now part of the wait. The engine is right: the controller records a pick when it is made (`tracks.ts`), not from the event.
2. **Live release** (a race): the test counted the mock's log at the release, then again 2.5 s later. A request hls.js sent just before the release can reach the mock after the first count (the mock logs arrival order, across connections). This is CHORE-FLAKE-7's race, now in this test. The test now records what the page sends, as the zap test does: nothing after the release, and nothing at the mock that the page didn't send. Before: 1 failure in 40 runs. The **timeout** reported for this test never happened in 100 runs (it took 2.6 to 3.3 s against 15 s): UNVERIFIED.
3. **Header OK** (a wait on timers): `settle()` waited two timer ticks. The coming-soon chunk's first import, started by an earlier test, could still be loading. `settle()` now waits until no screen is loading, as the features' test supports do.
4. **2,000-poster walk** (legitimately slow): 666 renders and element counts in happy-dom. It timed out in 19 of 40 runs before, taking up to 9.2 s at a load of 12 to 15. The test now counts once per step instead of twice and has 30 s; the longest run since took 8.7 s.
5. **Settings' first test** (a cold lazy import): it loaded Settings' chunk cold, and under a full coverage run that took longer than `settle()`'s 1 s wait (`Error: loading`). A `beforeAll` now loads the chunk before the tests.
6. **Counts:** after the fix, 0 failures in 60 runs of each file (40 at a load of 2.9 to 9, 20 at 4.9 to 18). Before: the live release test 1 in 40, the poster walk 19 in 40; the other three passed in the 40 local runs and failed only in CI and full verifies, so their proof is the probes in §7.
