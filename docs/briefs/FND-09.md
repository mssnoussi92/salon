# FND-09: CI on GitHub Actions (`ci.yml`, `nightly.yml`, `release.yml`)

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; M (07 §4.1 row 9) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL also reviews (CI, infrastructure, action pins) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #10, merged 2026-12-08) |

## 1. Goal
Run the gates that `pnpm verify`, `pnpm build` and `pnpm build:check` already enforce on the laptop on every pull request and every push to `main`, in GitHub Actions on the repository `salon` (private then; public since OD-12), plus a nightly run and a release-build skeleton. CI holds no secret and deploys nothing: deploys stay on the laptop (`INF-2`).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-09:** "CI on GitHub Actions: `ci.yml` (per-PR gates, §9.2), `nightly.yml`, `release.yml`. `launcher.yml` arrives with `US-18d`."
- **04 §7.6:** per PR G1–G6 (`pnpm verify`), G8 build, G9 budgets, G10 es-check, G11 SEC-08 (`pnpm build:check`), G14 E2E `tv-chromium` (when `QA-03` lands), G18 PR title. Nightly: G7 knip, G12 licences, G13 audit, G14 all projects, G15 performance, G16 Chromium 79 self-test, G17 axe. "**Nothing is deployed from CI.**"
- **07 §9.8 (1):** "Automated tests never use the real provider (DL-7). CI holds no credentials."
- **M0 exit 1 (part):** "An empty app passes every per-PR gate locally (`pnpm verify`) and in CI. The nightly workflow has run green once."
- **Checks (orchestrator):** every workflow file parses as YAML; every third-party action is pinned to a full commit SHA with its version in a comment, and that release is at least 14 days old; workflow permissions are `contents: read`; no secret is used or added; `pnpm knip` exits 0 (the two unused exports in `packages/test-fixtures/generate-catalogue` are removed, authorised by the orchestrator); `ci.yml` runs green on this PR.

## 3. Contracts and types
- **Workflows and check names** (proposed in this PR; the check names are what a future branch protection would require):
  - `ci.yml` "CI", job `gates`: on `pull_request` to `main` and `push` to `main`.
  - `pr-title.yml` "PR title", job `title`: on `pull_request` `opened`, `edited`, `synchronize`, `reopened`. **Split from `ci.yml`** so that renaming a PR re-runs only this check, and an `edited` event never shows the gates as skipped.
  - `nightly.yml` "Nightly": `schedule` (03:23 UTC) and `workflow_dispatch`.
  - `release.yml` "Release build": `workflow_dispatch` only, from `main` or a `vX.Y.Z` tag; uploads `dist/web` as the artifact `web-<buildId>`.
- **Shared setup:** `.github/actions/setup` (composite): pnpm from `packageManager`, `pnpm install --frozen-lockfile` (Node 26.13.1 through `devEngines.runtime`), pnpm store cached, then a check that `pnpm --version` and `pnpm exec node --version` match `package.json`.
- **Playwright's Chromium** is installed only when a browser-mode test exists (`packages/platform-web/src/**/*.test.ts`, the only Vitest project with `browser.enabled`).

## 4. Doc sections that apply
04 §7.4–§7.6 (PR titles, release flow, gates); 07 §1.2, §9.2, §9.8; 06 §5.1–§5.2 (artifacts, deploys stay on the laptop); `toolchain-lock.md` (versions, 14-day rule); briefs FND-06 (check-pr-title), FND-08 open point 4.

## 5. Files and lane
- **New:** `.github/workflows/{ci,pr-title,nightly,release}.yml`, `.github/actions/setup/action.yml`.
- **Changed:** `docs/toolchain-lock.md` (a "CI actions" table), `AGENTS.md` (CI is available; `pnpm knip` runs nightly).
- **Outside L1, authorised by the orchestrator:** `packages/test-fixtures/generate-catalogue/{names,prng}.ts` (QA lane): `GENRES` and `hash32` lose `export` (used only inside their files).
- **Must not touch:** any other lane's source.

## 6. Dependencies
FND-04 to FND-08 (merged). No new npm dependency. New CI actions, each the newest release ≥ 14 days old on 2026-12-08 (cut-off 2026-11-24): `actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1 (pnpm 12 support since v6.1.0), `actions/setup-node` is **not** used (Node comes from `devEngines`), `actions/upload-artifact` v7.0.2. Runner image `ubuntu-24.04`.

## 7. Test plan
- **Parse:** every workflow and the composite action load with a YAML parser; a small script checks that every `uses:` is a local path or `owner/repo@<40 hex>`, and that `permissions` is set. actionlint is not installed on the laptop (say so in the PR).
- **Local simulation of `ci.yml`, once:** `CI=true pnpm install --frozen-lockfile && pnpm verify && pnpm build && pnpm build:check && pnpm check-pr-title` with `PLAYWRIGHT_BROWSERS_PATH` pointed at an empty folder (no browser, as on a fresh runner).
- **Real run:** `ci.yml` and `pr-title.yml` on this PR (`gh pr checks`). `nightly.yml` and `release.yml` can only be dispatched once they are on `main`: the orchestrator runs `gh workflow run nightly.yml` after the merge (M0 exit 1).

## 8. Budgets
GitHub Free gives a private repository 2,000 Actions minutes a month (UNVERIFIED which plan the owner has). Expected: about 3–5 min per PR push, 5 min a night. **Changed by OD-12 (2026-12-18):** the team used about 2,100 minutes in ten days and GitHub refused the jobs; the repository became public, where GitHub's standard runners cost no minutes.

## 9. Privacy and safety notes
No secret, no credential, no environment, no deploy step. `persist-credentials: false` on checkout; the PR title reaches the script through an environment variable, never interpolated into shell. Permissions `contents: read` only. Non-negotiables at risk: 2 (no secrets), 13 (no real provider in tests), 14 (CI never touches the server).

## 10. Out of scope
E2E (`QA-03`), the Chromium 79 self-test (`GZ-04`, `QA-05`), performance (`QA-06`), the licence check `tools/check-licences` (G12, no item yet), `audit-waivers.json`, `launcher.yml` (`US-18d`), branch protection and labels (`FND-01`), git-cliff and tagging (`REL-05`). Placeholders in `nightly.yml` mark the missing jobs.

## 11. Open points
1. **G12 licences (DL):** no backlog item owns `tools/check-licences`; a placeholder job marks it. Proposed: a small OPS follow-up before `US-54`.
2. **G13 audit:** `pnpm audit --prod --audit-level high` runs nightly; the waiver file of 04 G13 comes with the first waiver.
3. **UNVERIFIED:** `nightly.yml` and `release.yml` until they first run on `main`; the conditional Chromium install until the first `platform-web` test; whether the plan's Actions minutes suffice.
