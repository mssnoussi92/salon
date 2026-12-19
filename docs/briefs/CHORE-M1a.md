# CHORE-M1a: Housekeeping from the M1 reviews

| | |
|---|---|
| Release / milestone | v0.1 M1 |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4.2) |
| Lane, author | L1 Toolchain and infra; OPS. For this item OPS also edits `docs/lanes.md`, `docs/04` §6.4, the ADR-0017 amendment and the brief status lines, on the orchestrator's behalf |
| Reviewer | A different agent; the TL approves the ADR-0017 amendment (AM-22), the `toolchain-lock.md` change and the dependency-cruiser rule |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-09 |
| Status | In review (PR #52) |

## 1. Goal
Close the small follow-ups the M1 reviews left for L1 and the orchestrator, in one PR, so the planning set, the gates and the lane map match what M1 built. No product code changes.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **lucide-static gone (#35, #46 review note 6):** no `lucide-static` in the `pnpm-workspace.yaml` catalog or in `toolchain-lock.md`'s pins (it moves to "Removed from the earlier plan"); ADR-0017 is amended in place (no longer "Bought"; the self-drawn sprite is "Built in house") with a row in its own Amendments table, and `docs/adr/README.md` gets the matching **AM-22** entry for the TL to approve.
2. **Coverage (#42):** `*.test-support.ts` files (and the plain `test-support.ts(x)` helpers) don't count toward any coverage floor.
3. **dependency-cruiser (#32, #48):** `ui-uses-services-only` also forbids `packages/ui` importing `core/rpc` and `core/worker`.
4. **`.gitignore` (#28):** `.vitest/` (Vitest browser-mode failure screenshots) is ignored.
5. **`docs/lanes.md`:** L2 owns `apps/web/src/data-worker*` (#48), `packages/platform-web/src/http/` and `packages/platform-web/src/clock/` (#47); `build-icons` and `i18n-pseudo` leave the later `tools/` gates (#46).
6. **04 §6.4:** the mock's `chunkedApi` setting and its `preflights` counter are described (#47).
7. **Brief status lines:** every merged item's brief that still says "In review (PR #n)" says "Done (PR #n, merged YYYY-MM-DD)", the date being GitHub's `mergedAt` (UTC), each checked with `gh pr view n --json state`.
8. `pnpm verify` is green, and `pnpm knip` is no worse than on `origin/main` (one fewer unused catalog entry expected).

## 3. Contracts and types
None. No frozen contract (`core/ports`, `core/domain`, `core/data/api.ts`, `core/app/catalogue.ts`) is touched.

## 4. Doc sections that apply
- ADR-0017 (Decision tables, Amendments); `docs/adr/README.md` "How ADRs change".
- `toolchain-lock.md` (Policy 1, "Removed from the earlier plan").
- 03 §3.1 rule 3 (ui talks to services and stores only); 04 §6.4 (mock provider), §6.7 (coverage floors).
- 07 §7.1 (lanes; `docs/lanes.md` follows it).

## 5. Files and lane
- **May write (L1):** `pnpm-workspace.yaml`, `docs/toolchain-lock.md`, `vitest.config.ts`, `.dependency-cruiser.cjs`, `.gitignore`.
- **On the orchestrator's behalf:** `docs/lanes.md`, `docs/04-tech-stack.md` §6.4, `docs/adr/0017-build-vs-buy-runtime-pieces.md`, `docs/adr/README.md`, the status lines in `docs/briefs/*.md`, this brief.
- **Must not touch:** `docs/07-delivery-plan.md` (corrections go in the PR body), `docs/decisions-log.md` (owner decisions only), any code under `packages/` or `apps/`.

## 6. Dependencies
The merged M1 PRs #13–#49 cited above. Nothing else.

## 7. Test plan
- `pnpm verify` (format, lint, types, depcruise, SEC-08 on fixtures, every test with coverage): the floors still pass with the test helpers left out.
- The new depcruise rule, checked by hand: a scratch file in `packages/ui` importing `core/rpc` and one importing `core/worker` each fail `ui-uses-services-only`; the scratch files are not committed.
- `pnpm knip` compared with `origin/main`.
- No build: nothing the web bundle imports changes (CI builds anyway).

## 8. Budgets
None.

## 9. Privacy and safety notes
No credential, host, log or stream URL is touched. Placeholders only. The most relevant non-negotiable is 15 (dependencies): this item only removes an unused catalog entry.

## 10. Out of scope
New gates (`check-licences`), the per-area i18n catalogue question (#38), the `@salon/platform-web` subpath exports (PLY-01d), the L2 follow-ups in `core/worker` (#48), formatting the Markdown.

## 11. Open points
- **TL:** approve AM-22 (ADR-0017) and the `toolchain-lock.md` change in this PR's review.
- **DL:** 07 §7.1's L2 row and `AGENTS.md`'s lane table still say `apps/web/src/data-worker.ts`; `docs/lanes.md` now says `data-worker*`. A one-word change in 07 (DL's document) would align them.
