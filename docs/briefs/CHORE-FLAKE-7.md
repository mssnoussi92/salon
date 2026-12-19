# CHORE-FLAKE-7: Two tests that fail under load

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 7) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4.3) |
| Lane, author | L7 Playback and platform; PLT. For this item PLT also edits one test in `core/app/diagnostics` (BE-2's lane, L3) |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | PLT for the orchestrator, 2026-12-11 |
| Status | In review (PR #78) |

## 1. Goal
Two tests failed during this round's local `pnpm verify` runs, then passed alone and in CI. Make them reliable under load without weakening what they check. Test code only.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. `hlsjs-engine.test.ts` > "five channels, each to its first frame": find why it fails when the laptop is loaded and fix the cause. Use a longer timeout only where the wait really is long.
2. `redactor.test.ts` > "in 400 random texts…" (it timed out at 5 s with a load average around 5): give it a longer timeout, or make it cheaper with the same coverage.
3. Each fix is proved by 20 runs in a loop while another heavy command runs (`pnpm typecheck`). The numbers are in the PR.
4. `pnpm verify` is green, and `pnpm knip` is no worse than on `origin/main`.

## 3. Contracts and types
None. No frozen contract and no product code changes.

## 4. Doc sections that apply
- 03 §8.3 and `core/app/playback/DESIGN.md` §5.3: the engine contract ("`release()` resolves when no request can follow").
- `docs/briefs/PLY-01c.md` §11: earlier flakes of the same kind (a server sees a closed connection late).
- 03 §6.6: the redactor's rules, which the property test covers.

## 5. Files and lane
- **May write:** `packages/platform-web/src/engines/hlsjs-engine.test.ts` (L7), this brief.
- **Listed edit outside the lane:** `packages/core/src/app/diagnostics/redactor.test.ts` (L3, BE-2): only the test's timeout and a comment.
- **Must not touch:** product code, the mock provider, `vitest.config.ts`, `docs/07-delivery-plan.md`.

## 6. Dependencies
PLY-01d (#56) and CORE-03 (#27), both merged.

## 7. Test plan
- A probe (not committed) logged every request the page sent and every release, next to the mock's log, under load.
- Mutation checks (not committed): a late request of a released stream, sent by XMLHttpRequest and then by `fetch`. The new check must fail on both.
- 20 runs of both tests, one Vitest run each, with `pnpm typecheck` running back to back and 2 CPU-bound loops beside it (load average 2.4 to 8.3). Also 200 repeats of the zap test at load 5 to 15.

## 8. Budgets
None.

## 9. Privacy and safety notes
The zap test's record of sent requests keeps only `302 <id>` or `<token> <file>`, never a URL (AGENTS.md rule 12). The mock uses placeholders only. The relevant non-negotiable is 4 (one stream at a time): the test still checks it, with the same counters as before.

## 10. Out of scope
Engine changes. The mock's connection accounting. Vitest's project-wide timeouts. Other slow tests.

## 11. Findings
- **Zap test:** the mock's log is in the order requests *reached* the mock. hls.js sent a segment request just before `release()`. It reached the mock, on another connection, after the next stream's 302, which the page sent after the release. The old check read that as "an older stream's request after a newer stream's 302". The client side was always in order: every request was sent before its release resolved. This happened in 4 of 62 runs under load. The test now records what the page sends (`XMLHttpRequest.open`/`send`, hls.js's only way out) and checks the order there: no request after its stream's release, none between a release and the next 302. It also checks that the mock got nothing the page didn't send, so the order covers every request that reached the mock. The counters are unchanged: 5 starts, no refusal, no bad token, at most one active stream. No timeout change: the test takes about 1 s under load, against the 15 s default.
- **Redactor test:** each run registers new secrets, so V8 compiles about 1,600 new regular expressions, once at first use and again to machine code. That is about 1 s of the 1.3 s the test takes on an idle laptop, 3 to 4 s at a load of 5 to 8, and about 7 s at a load of 15. The texts stay the same. Its timeout is now 30 s, as in the `tools` project.
- **UNVERIFIED:** the same late arrival could also take the account's one slot when the next stream asks. The next 302 would then be refused with 403. In 200 runs at a load of 5 to 15 this never happened. If it does, the file's `answeredLate` (the next 302 answers after 200 ms) is the fix.
