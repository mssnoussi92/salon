# FND-03: Workspace skeleton, TypeScript 6 only

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; M (07 §4.1 row 3) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (root config, dependencies) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-07; reviewed by TL |
| Status | Done (PR #3, merged 2026-12-08) |

## 1. Goal
Create the empty pnpm workspace every later item builds on: the root manifest, the catalog with the locked versions and the supply-chain policy, one shared TypeScript 6 configuration, and the empty `@salon/*` packages with their own `lib`, so the Chromium 79 floor starts at the type level.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-03:** "Workspace skeleton per 04 §7.1 (empty `@salon/*` packages), `pnpm-workspace.yaml` (catalog, supply-chain policy), `tsconfig.base` and per-package `lib`. **TypeScript 6 only.**"
- **07 §12 row 9 (done when):** "A clean clone runs `pnpm install` and `pnpm typecheck` green with the empty `@salon/*` packages of 04 §7.1"
- **Checks that pass or fail:**
  1. `pnpm-workspace.yaml` has the package globs, a catalog holding the `toolchain-lock.md` versions, `savePrefix: ''`, `engineStrict: true`, `minimumReleaseAge: 20160`, `trustPolicy: no-downgrade`, `allowBuilds: {}`.
  2. The only compiler is `typescript` 6.0.3 from the catalog.
  3. `packages/core` type-checks with `lib: ["ES2020"]` and no DOM; using a DOM global there fails `pnpm typecheck`.
  4. `tools/gate0-probe/` is unchanged and is not part of any TypeScript project or workspace package glob of its own.

## 3. Contracts and types
None. Each `src/index.ts` is `export {};`. `core/ports`, `core/domain/ids` and the Data API arrive with `CORE-01` (TL).

## 4. Doc sections that apply
- 04 §1.2 (`pnpm-workspace.yaml`), §1.3 (compiler options, `lib` per package), §1.4 (packages consumed as TypeScript source), §7.1 (folder tree), §7.2 (names, `exports`).
- ADR-0002 §1–§3; ADR-0015 §1–§2.

## 5. Files and lane
- **May write:** root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`, `tsconfig.json`, `.gitignore`; `package.json`, `tsconfig.json` and `src/index.ts` of each new package.
- **Must not touch:** `tools/gate0-probe/`, `infra/`, any code inside the packages beyond the placeholder `index.ts`.
- **New packages (v0.1 entries of 04 §7.1):** `@salon/core`, `@salon/focus`, `@salon/ui`, `@salon/platform-web`, `@salon/test-fixtures`, `@salon/web`, `@salon/e2e`, `@salon/tools`. Not created: `server/companion` (v0.2), `apps/android-launcher` (Kotlin, `US-18d`), the Later folders.

## 6. Dependencies
`FND-02` (pnpm and Node on the laptop).

## 7. Test plan
On a fresh clone: `pnpm install`, then `pnpm typecheck`, once. Negative check: a DOM global in `packages/core` fails `pnpm typecheck` (tried locally, not committed).

## 8. Budgets
None.

## 9. Privacy and safety notes
No code, no content, no hosts. Only `typescript` and `@types/node` are installed now; both come from the locked catalog and pass `minimumReleaseAge`.

## 10. Out of scope
ESLint, Prettier, Stylelint, dependency-cruiser (`FND-04`); Vitest and the hooks (`FND-06`); Vite and `.browserslistrc` (`FND-07`); CI (`FND-09`); `core/env.d.ts` (with the first core code, `CORE-01`).

## 11. Open points
- 04 §1.3 says `pnpm typecheck` runs `tsc --noEmit -p` per package; the orchestrator asked for `tsc -b`. TL decides (see the PR).
- `@salon/test-fixtures` gets the Node profile (ES2024 + `@types/node`); QA confirms when `QA-01` adds the first fixtures.
