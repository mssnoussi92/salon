# FND-04: Lint, format and architecture gates

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; M (07 §4.1 row 4) |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent; the TL reviews (root config, one new dev dependency) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the TL |
| Status | Done (PR #6, merged 2026-12-08) |

## 1. Goal
Turn the floor and the module boundaries into checks that run before every push and in every PR: typed ESLint with the Chromium 79 / iOS 16 compatibility check, Prettier, Stylelint for logical CSS, dependency-cruiser for the layers of 03 §3.1, and knip for the nightly run.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-04:** "ESLint 10 (typed, compat, no-unsanitized), Prettier, Stylelint (logical longhands; unsupported features with flexbox `gap` as an error), dependency-cruiser rules of 03 §3.1 (including `tools/gate0-probe` isolation), knip configuration (runs nightly)"
- **07 §4.1 exit criterion 1 (part):** "An empty app passes every per-PR gate locally (`pnpm verify`)".
- **Checks that pass or fail:**
  1. `pnpm lint`, `pnpm format:check` and `pnpm depcruise` are green on the empty workspace.
  2. In device code (`packages/{core,focus,ui,platform-web}/src`, `apps/web/src`), `structuredClone`, `innerHTML =` and a `#private` member each fail ESLint; `console` fails in every `src/`.
  3. Stylelint fails on flexbox `gap`, a physical property, a logical shorthand, `inset-*`, `aspect-ratio`, `:focus-visible`, `:is()`, `@layer`; it passes grid `gap` and logical longhands.
  4. dependency-cruiser fails on each rule of 03 §3.1 and 04 §1.7 (domain imports, core to ui/platform/Node built-ins, ui to sources/data/platform, platform outside the roots, test-fixtures outside tests, cycles, `tools/gate0-probe` in either direction).
  5. `.browserslistrc` holds the targets of 04 §1.5 B1.

## 3. Contracts and types
None. No port, no domain type.

## 4. Doc sections that apply
- 04 §1.5 B1 (targets), §1.6 (the floor, layer by layer), §1.7 (lint, format, architecture), §3.2 (CSS rules), §7.1 (file names).
- 03 §3.1 (layers and rules), §7.2 (DOM sinks); ADR-0013 §3; ADR-0015 §4, §6.

## 5. Files and lane
- **May write:** `.browserslistrc`, `eslint.config.js`, `prettier.config.js`, `.prettierignore`, `stylelint.config.js`, `.dependency-cruiser.cjs`, `knip.json`, root `package.json` scripts, the catalog, `pnpm-lock.yaml`, `docs/toolchain-lock.md`.
- **Must not touch:** `tools/gate0-probe/` (QA lane; ignored by ESLint, Prettier and Stylelint, isolated by dependency-cruiser), `infra/transcripts/` (the reviewed copies were committed then; since OD-12 the folder is git-ignored and stays on the laptop, and the copies are in the private `salon-archive` repository), the deployed bootstrap page under `infra/ct/salon/srv/`.

## 6. Dependencies
FND-03 (done). Versions: `toolchain-lock.md` only.

## 7. Test plan
- `pnpm verify` once on the empty workspace.
- Negative checks with temporary files (not committed): one violation per ESLint rule in a device package; one per dependency-cruiser rule.
- `tools/stylelint-config.test.ts` lints CSS samples with the real config (passes and failures, including flexbox gap as an error and nesting as a warning only).

## 8. Budgets
None. Timing on the laptop: ESLint about 11 s, the whole `pnpm verify` about 25 s.

## 9. Privacy and safety notes
No code paths, hosts or content. Lint and test fixtures use placeholder names only.

## 10. Out of scope
The four `salon/*` rules (FND-05); Vitest, hooks and the PR-title check (FND-06); es-check and `.escheckrc` (FND-08); CI workflows and the nightly knip run (FND-09).

## 11. Open points
1. **Prettier and Markdown (TL, DL).** 04 §1.7 says Prettier formats the Markdown docs too. Running it on the planning set pads every table: about 5,400 changed lines in 39 files. `.prettierignore` leaves `*.md` out for now; decide whether to format the docs once in a docs-only PR.
2. **Stylelint severity per feature.** `stylelint-no-unsupported-browser-features` reports every finding with one severity, so `stylelint.config.js` wraps the published rule and raises only the flexbox-gap findings to errors (tested). Partial-support findings are not reported (they flagged every logical longhand).
3. **04 §1.6 UNVERIFIED answered:** the compatibility check does tell flexbox `gap` (reported) from grid `gap` (not reported); see the Stylelint test.
4. **`logical-css` choices (TL):** `top`, `bottom`, `overflow-x/y` are not flagged (no direction meaning); `left`/`right` and physical corner radii stay flagged and need a disable comment with the reason, as 04 §1.6 says; `vw`/`vh` stay allowed (logical units need Chromium 108).
5. **knip:** the unused catalog entries (versions locked ahead of their items) are warnings, not failures; `preact` is ignored in `ui` and `web` until a package adds it (knip then hints to remove the ignore).
