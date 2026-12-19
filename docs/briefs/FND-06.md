# FND-06: Vitest projects, verify scripts, pre-push hook, PR-title check

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; S (07 §4.1 row 6) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (root config) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #6, merged 2026-12-08) |

## 1. Goal
One command before a PR (`pnpm verify`) and a faster one before every push (`pnpm verify:fast`), the same locally and in CI; a plain git hook that runs the fast one and keeps everyone off `main`; a script that checks PR titles, since they become the commit messages.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-06:** "Vitest projects with coverage floors; `pnpm verify:fast` and `pnpm verify`; `tools/git-hooks/pre-push` (runs `verify:fast`, refuses a push to `main`) with `pnpm setup:hooks`; `tools/check-pr-title`. No lefthook, no commitlint."
- **07 §13 row 10:** "`pnpm setup:hooks` installs the hook; it runs `verify:fast` and refuses a push to `main`; `check-pr-title` has tests"
- **04 §7.4:** "`tools/git-hooks/pre-push` runs `pnpm verify:fast` (format check, lint, types, dependency-cruiser, affected unit tests, `SEC-08` on fixtures). It's enabled once with `git config core.hooksPath tools/git-hooks` (`pnpm setup:hooks`)."
- **Check:** `pnpm verify` is green on the empty workspace.

## 3. Contracts and types
- `checkPrTitle(title: string): { ok: true } | { ok: false; reason: string }` in `tools/check-pr-title.ts`; CLI `node tools/check-pr-title.ts "<title>"` or `PR_TITLE=… node tools/check-pr-title.ts` (exit 0 accepted, 1 rejected, 2 no title).
- Title format: `<type>(<scope>)!: <description>`; types `feat fix perf refactor test docs build ci chore revert`; optional single scope from `core focus ui platform-web web launcher companion fixtures e2e tools infra docs deps` (04 §7.4).

## 4. Doc sections that apply
- 04 §6.1, §6.2 (projects), §6.7 (coverage floors), §7.4 (hook, titles), §7.6 (gates G1–G6, G18); ADR-0015 §8; 07 §2 git workflow.

## 5. Files and lane
- **New:** `vitest.config.ts`, `tools/git-hooks/pre-push` (+ test), `tools/check-pr-title.ts` (+ test); root scripts `test`, `test:affected`, `test:coverage`, `verify:fast`, `verify`, `setup:hooks`, `check-pr-title`.
- `tools/tsconfig.json` now also covers `tools/*.ts`, `tools/eslint-rules`, `tools/git-hooks` and the root `vitest.config.ts`; `tools/gate0-probe/` stays out.

## 6. Dependencies
FND-03. Vitest 5.1.1, `@vitest/coverage-v8`, `@vitest/browser-playwright`, `playwright` 1.65.1 and happy-dom from the catalog; the Chromium build installed by FND-02.

## 7. Test plan
- **Projects:** `core` (node), `focus-ui` (happy-dom; focus, ui and `apps/web`), `platform-web` (browser mode, Playwright Chromium, headless), `tools` (node; tools and test-fixtures). `server` arrives in v0.2. A one-off test in `platform-web` (not committed) ran in Chromium.
- **Coverage floors** (V8, lines/branches) as globs: core domain/search/sources 90/85, data/app/rpc 85/80, focus 90/85, ui screen models 75/70, platform-web 70/60, tools 80/70. A one-off untested file in `core/src/domain` failed the run.
- **Hook:** `tools/git-hooks/pre-push.test.ts` runs the script as git does, with a stub `pnpm`: refuses `main` (push, `HEAD:main`, delete, among several refs) and runs nothing; lets work branches and tags through after `pnpm verify:fast`; fails the push when that fails. Also shown on a scratch clone with a bare remote.
- **PR titles:** accepted and rejected examples, the CLI through Node.

## 8. Budgets
04 §1.4: revisit if `pnpm verify` takes more than 5 minutes on the laptop. Measured: about 25 s.

## 9. Privacy and safety notes
The hook prints refs only. Tests use `example.invalid` remotes and fake SHAs.

## 10. Out of scope
`SEC-08` on fixtures in `verify:fast` (the scanner is `FND-08`; add it to `verify:fast` there); CI workflows (`FND-09`); E2E (`QA-03`).

## 11. Open points
1. **Enabling the hook (orchestrator):** `core.hooksPath` lives in the shared `.git/config`, so `pnpm setup:hooks` turns the hook on for every worktree at once, including agents' worktrees without `node_modules`. Run it once after this PR is merged; it was not run on the shared repository.
2. **`git push --no-verify`** skips any hook. Branch protection would be the real guard (07 §2, UNVERIFIED on GitHub Free).
3. **Affected tests:** `vitest --changed origin/main` uses the module graph; changing a config file or a `package.json` reruns everything.
4. **Coverage with one project:** `--coverage --project x` also measures the files of the other projects at 0 % and fails their floors; floors are meaningful in the full run (`pnpm verify`).
5. `AGENTS.md` still lists `setup:hooks`, `verify:fast` and `verify` under "they don't exist yet"; the orchestrator may move them.
