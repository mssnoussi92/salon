# CHORE-INF7-DOCS: what the companion's installation showed on the server

| | |
|---|---|
| Release / milestone | v0.2 V2.0, round 14 |
| Priority, size | S; S (an orchestrator chore after `INF-7`, no row in 07) |
| Lane, author | L1 Toolchain and infra; OPS. Docs 04, 06 and ADR-0016 as the orchestrator's task names them (§5) |
| Reviewer | A different agent; the TL also reviews (ADR-0016's text, `release.yml`) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-22 |
| Status | In review (PR #53) |

## 1. Goal
`INF-7` installed the companion on 2026-12-21 (PRs #43 and #45). The documents still described it as
something to come, and some lines they called UNVERIFIED are now settled. This item records the
results, brings the runbook text level with its scripts, and closes the small gaps the two PRs left.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **docs/06** holds the window's results: Node 26.15.1 (E1); E2 passed on its second run; GI-3 passes; 3.0 "OK" for both instances (§7); step 7 passed with `SALON_COMPANION=1`; the first staging deploy with a companion part; production's `/api` at 502 until the first promote. A line these facts don't settle stays UNVERIFIED.
2. **docs/06, steps 7 and 8** say what the scripts do: a new `run` value each time, the `/api` and log checks, and no sudo rights for `deploy` only until E2.
3. **`07-caddy.sh`:** the request that fails on purpose uses `/api/v1/selftest/<token>`, so an earlier `/api/v1/health` line can't stand in for it. When production has a companion, the script says in one line that it skips the test. The Caddyfile doesn't change.
4. **`release.yml`** also uploads `dist/companion`, if that is small and safe.
5. **ADR-0016 §2** names `dist/companion/server.mjs`, with a dated amendment.
6. **docs/04 B6** has the `sideEffects` sentence proposed in PR #37.
7. **`AGENTS.md`:** a line for `pnpm companion:dev`, and the sentences on staging and `/api` that are now false. **Proposed in the PR body, not applied** (§11).

## 3. Contracts and types
None.

## 4. Doc sections that apply
- 06 §3.5 (the unit), §6.4 (what Caddy's log may hold), §8.2 steps 7 and 8, §8.5, §9.
- ADR README, "How ADRs change": the row in the ADR and AM-25.

## 5. Files and lane
- **May write:** `infra/runbook/07-caddy.sh`, `infra/README.md`, `.github/workflows/release.yml`, docs/06, this brief.
- **Listed edits:** docs/04 B6; ADR-0016 and the ADR README (TL); the `upload-artifact` line of the toolchain lock.
- **Must not touch:** the Caddyfile, docs/07, `decisions-log.md`, the server.

## 6. Dependencies
`INF-7`, `CMP-01` (#43), #45, `CHORE-BUDGET-2` (#37): Done.

## 7. Test plan
- `bash -n` and `shellcheck` on `07-caddy.sh`.
- Its `/api` part against a stand-in server that logs through the filter read from the real Caddyfile: no companion, a companion on production, no filter, each half of the filter alone, no line for the request, no route.
- `release.yml`: parsed, and its shell part through `shellcheck`. It runs from `main` only.

## 8. Budgets
None.

## 9. Privacy and safety notes
Rules 2 and 14 are at risk. No address, tailnet name or transcript line is quoted. Nothing connects to
the server, not even a dry run. `dist/companion` holds our bundle, public packages and `version.json`;
SEC-08 scans the bundle in `build:check` before the upload.

## 10. Out of scope
The Caddyfile's filter for unusual spellings of `/api` (review of #45, note 2), `GZ-09`, any deploy, docs/03 and `server/companion/README.md`.

## 11. Open points
- **`AGENTS.md` (orchestrator, owner):** it is the instruction file every agent loads, so an agent doesn't change it on another agent's word. The exact lines are in the PR body.
- **UNVERIFIED:** the changed test on the server (next: step 7's re-run for `GZ-09`, while production has no companion), and the new upload until `release.yml` runs on `main`.
