# INF-2: Deploy tooling (`scripts/deploy.sh`) and tests of `salon-activate`

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | M; M (07 §4.1 row 11) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL also reviews (infra, deploy path) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #11, merged 2026-12-08) |

## 1. Goal
One laptop command puts a new build live on the staging channel (build, gates, upload as `deploy`, `salon-activate`, smoke test from outside), and the same script wraps the promote to production. `salon-activate`, already on the server since INF-1/INF-3, gets automated tests against a local tree, so its switch, promote and rollback rules stay proven when it changes.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 INF-2:** "Deploy tooling, rest: `scripts/deploy.sh --channel staging|prod` (build, checks, rsync to `.incoming/`, `salon-activate`, a smoke test from outside), and automated tests of `salon-activate` against a local tree (`SALON_ROOT`): atomic switch, promote rules, rollback, pruning. Web only in v0.1."
- **M0 exit 2 (07 §4.1):** "`scripts/deploy.sh --channel staging` puts a new `buildId` live on staging in under 2 minutes. Promote and rollback each take ≤ 1 minute. Production refuses a test-mode build."
- **US-62 AC2:** "Deploying a new version takes **one command**, and goes to the staging channel first. **Promoting** points production at the same build already checked on staging; nothing is rebuilt."
- **Checks for this item:** `deploy.sh --dry-run` prints the plan and connects to nothing; the `salon-activate` tests run in `pnpm verify`; one real staging deploy is green (smoke test: `version.json` `buildId` matches, CSP header present, `index.html` 200, on the LAN origin and, when the laptop is on the tailnet, on `http://salon:8080`); a dirty working tree is refused for `--channel prod`.

## 3. Contracts and types
- **CLI (proposed in this PR):** `scripts/deploy.sh --channel staging|prod [--build-id <id>] [--no-build] [--test-build] [--web-only] [--env FILE] [--dry-run]`.
  - `staging`: `pnpm build` (or `pnpm build:test` with `--test-build`), `pnpm build:check`, `rsync` `dist/web/` → `salon:/srv/salon/.incoming/<buildId>/web/`, `ssh salon salon-activate --channel staging <buildId>`, smoke test. `--build-id` re-activates a release already on the server (no build, no upload).
  - `prod`: needs `--build-id`; refuses a dirty tree; checks `salon-activate --list` shows the ID as proven on staging and not a test build; `ssh salon salon-activate --channel prod <buildId>`; smoke test on the production origins. Nothing is built or uploaded.
- **Frozen, consumed:** `salon-activate` (06 §5.2) and its records under `.channels/`; `buildId` = `^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$`; `version.json` `{ version, buildId, builtAt, mode }` (FND-07).

## 4. Doc sections that apply
- 06 §5.2 (deploy flow, guarantees, SSH settings), §3.9 (staging channel, promote rules), §3.3 (directory layout), §3.7 (`infra/local.env`, `infra/lib/env.sh`).
- ADR-0009 §4 (test-mode builds never reach production); OD-02 D-16 (standing approval for app deploys by `deploy`); OD-07 (`http://salon` is the tailnet origin).

## 5. Files and lane
- **May write:** `scripts/deploy.sh`, `tools/salon-activate.test.ts`, `tools/deploy.test.ts`, this brief, 06 §5.2 / §3.7 / §10.2 lines that describe INF-2.
- **Must not touch:** `infra/ct/salon/usr/local/bin/salon-activate` (deployed; changes go through `infra-push.sh` in an owner window), anything on `pve1`, the production channel.

## 6. Dependencies
FND-07 and FND-08 (merged: `pnpm build`, `pnpm build:check`); INF-3 (the server, the `deploy` user, the `salon` SSH alias). No new dependency: Vitest spawns `bash`; `jq`, `flock`, `rsync`, `curl` are system tools already used by `infra/`.

## 7. Test plan
- **Unit (tools project, Node):** `salon-activate` run against a temporary `SALON_ROOT`, with `curl` stubbed to answer like Caddy from the channel link: ingest and atomic switch (a concurrent reader never misses `version.json`), previous kept and rollback, refusing incomplete or mismatched uploads, reused or malformed IDs, staging vs prod links, promote rules (`staging.history`, `mode`), uploads to prod refused, revert when the channel doesn't serve the new ID, pruning (5 newest + referenced), the lock.
- `deploy.sh`: argument errors, `--dry-run` plans for both channels, a dirty tree refused for prod (temporary git repository).
- **Live, once:** a real staging deploy as `deploy`; smoke-test output in the PR with addresses replaced.
- **Device checks:** none.

## 8. Budgets
Staging deploy under 2 minutes end to end (M0 exit 2); the script prints the elapsed time.

## 9. Privacy and safety notes
- The script prints origins as `LAN` / `tailnet` labels, never the address or the tailnet name. `CT_IP` comes from `infra/local.env` through `infra/lib/env.sh`, never hard-coded.
- SSH only through the `salon` alias as `deploy` (the script checks the remote user); never root, never `pve1`, no `infra-push.sh`.
- Non-negotiables at risk: 9 (staging only for the QA account: untouched here), 14 (server belongs to the owner: app deploys by `deploy` only).

## 10. Out of scope
The companion part (`--web-only` is accepted, v0.1 is web only; v0.2 `CMP-01`); changing `salon-activate` on the server; CI deploys (nothing deploys from CI); promoting to production in this item.

## 11. Open points
1. **Dirty tree on staging (TL):** `--channel prod` refuses a dirty tree; a staging build from a dirty tree only gets a warning, yet it could later be promoted with a buildId whose hash doesn't describe it. Refuse on staging too?
2. **Smoke failure (TL):** `deploy.sh` doesn't roll back by itself when the laptop's smoke test fails (`salon-activate` already checked the channel through Caddy on the server); it prints the rollback command. Confirm.
3. **CLI additions (TL):** `--test-build`, `--build-id` on staging, `--dry-run`, `--env` go beyond 06 §5.2's `--web-only` and `--no-build`; 06 §5.2 is updated in this PR.
4. **UNVERIFIED:** the promote and rollback paths of `deploy.sh` against the real server (not run: production stays on the bootstrap page and the probe); the companion part of `salon-activate` is tested with stubs only (v0.2); the tests need `bash`, `jq`, `flock` and GNU coreutils on the CI runner (`FND-09`).
5. **Live result (2026-12-08):** one staging deploy, buildId `20261208-0055-92a073a`, green in 3 s (placeholder app), smoke test 10/10 on LAN and tailnet `:8080`; production still serves `bootstrap` and `/probe/`.
