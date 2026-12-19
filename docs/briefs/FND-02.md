# FND-02: User-space toolchain on the laptop

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; S (07 §4.1 row 2) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL signs off `docs/toolchain-lock.md` |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-07; reviewed by TL |
| Status | Done (PR #3, merged 2026-12-08) |

## 1. Goal
Give every agent on the laptop the same toolchain without sudo: pnpm 12 (standalone), Node 26 pinned through `devEngines`, and Playwright's Chromium for the later E2E work. Confirm the pnpm setting that enforces the 14-day rule, so the lock file can be signed off.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-02:** "User-space toolchain on the laptop: pnpm 12 standalone, Node 26 through `devEngines` (fallback: mise), Playwright's Chromium. **Checks** the `minimumReleaseAge` name and unit and records it in `toolchain-lock.md`; the TL signs the lock file off."
- **07 §12 row 8 (done when):** "pnpm 12 and Playwright's Chromium in user space; `minimumReleaseAge` checked and recorded; `toolchain-lock.md` signed off by the TL"
- **Checks that pass or fail:**
  1. `pnpm --version` prints the `packageManager` version from `toolchain-lock.md` (12.23.0), installed without sudo and without editing shell start-up files.
  2. Inside the workspace, scripts run on the `devEngines.runtime` Node version (26.13.1).
  3. The pinned Playwright version's Chromium is in the user cache and launches headless.
  4. `toolchain-lock.md` states the setting name and unit, with how it was checked, and the re-resolution of the pins on the workspace creation date.

## 3. Contracts and types
None.

## 4. Doc sections that apply
- 04 §1.2: Node and pnpm, `pnpm-workspace.yaml` illustration.
- `docs/toolchain-lock.md`: the pins and the policy.
- ADR-0015 §1: version policy.

## 5. Files and lane
- **May write:** `docs/toolchain-lock.md`, this brief; the user's home (`~/.local/share/pnpm`, a `pnpm` link in `~/.local/bin`, `~/.cache/ms-playwright`).
- **Must not touch:** `~/.config/salon/`, `~/tools/capture/`, shell start-up files, anything needing sudo.

## 6. Dependencies
None.

## 7. Test plan
Run each check once on the laptop and paste the result in the PR. No device checks.

## 8. Budgets
None.

## 9. Privacy and safety notes
Downloads come only from the npm registry (signature-checked by the pnpm install script), nodejs.org and Playwright's CDN. No credentials involved.

## 10. Out of scope
Playwright as a workspace dependency (`QA-03`), CI setup (`FND-09`), mise unless `devEngines` fails.

## 11. Open points
- The TL ticks the remaining sign-off boxes in `toolchain-lock.md`.
