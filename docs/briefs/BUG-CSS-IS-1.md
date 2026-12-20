# BUG-CSS-IS-1: Focused TV rows keep grey words on Chromium 79 (`:is()` in the built CSS)

| | |
|---|---|
| Release / milestone | v0.1, round 13 (found in CHORE-BUDGET-1, PR #17; the engine floor, AGENTS.md non-negotiable 8) |
| Priority, size | M; S (an orchestrator bug, no row in 07 §4) |
| Lane, author | L5 Shell, focus, design system; FE-1 (`apps/web/vite.config.ts`, `ui/components`). Listed edits: the `build:check` gate in `tools/` and its line in the root `package.json` (L1 OPS); `features/diagnostics/diagnostics.module.css` (L6) only if the build fix alone didn't reach it (it did, so it is untouched) |
| Reviewer | A different agent; the TL for the build configuration and the new gate |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-20 |
| Status | In review (PR #29) |

## 1. Goal
On the TVs (Chromium 79), a focused episode row, channel row, account row, order row and Diagnostics log row should show all their words in the inverse colour on the white focus fill (05 §2.8). They didn't: the secondary words stayed grey on white, nearly unreadable. Lightning CSS wrote those four rules' selector lists as `:is(…)`, which Chromium 79 can't read, so it dropped each whole rule. Fix the cause in the build, and add a gate so the built CSS can never again hold a selector the floor drops.

## 2. Acceptance criteria (the orchestrator's task, 2026-12-20; CHORE-BUDGET-1 §11)
- **AC1, cause:** find why Lightning CSS writes `:is(…)`. UNVERIFIED lead: `apps/web/vite.config.ts` sets `css.transformer: 'lightningcss'` without `css.lightningcss.targets`.
- **AC2, the four rules:** three in `components/rows.module.css` (the episode and channel secondary words, the account rows, the order row's number) and one in `features/diagnostics/diagnostics.module.css` reach Chromium 79 as selectors it reads. If the targets fix them everywhere, prefer that. Otherwise write one rule per selector, as `choice.module.css` does.
- **AC3, no other harm:** the rest of the build's output doesn't change for the worse.
- **AC4, gate:** `pnpm build:check` fails on `:is(` or `:where(` in the built CSS, with a test in `tools/`.
- **AC5, look:** the focused rows in TV mode at 1920 × 1080 (an episode list, Live TV rows, the Accounts manager, the order rows, Diagnostics), before and after, on the Chromium 79 snapshot too (`pnpm smoke:old-chromium`'s). Desktop (1366 × 768) and touch (412 × 915) still look as before.
- **AC6:** budget lines reported; `pnpm verify`, `pnpm build && pnpm build:check` green; knip no worse than `main`.

## 3. Contracts and types
None. Tool code only (not a contract):
- `tools/targets.ts`: `toLightningCssTargets(targets: readonly string[]): LightningCssTargets` turns Vite targets (`'chrome79'`, `'ios16'`, `'safari16.4'`) into Lightning CSS's `targets` (`{ chrome: 79 << 16, ios_saf: 16 << 16, … }`).
- `tools/check-css-floor.ts`: `checkCssFloor(dir)`, `findTooNew(css)`, `main(args)`; exit 0 clean, 1 findings, 2 usage.

## 4. Doc sections that apply
- 03 §1.3, 04 §1.6 (the CSS layers; layer 4 is es-check, the JS's output check), ADR-0013: the Chromium 79 floor.
- 04 §1.5 B1 and its illustration ("Lightning CSS also minifies, with cssTarget = build.target"): see §11.
- 05 §2.8: the white focus fill with inverse text.

## 5. Files and lane
- **Writes (L5):** `apps/web/vite.config.ts` (`css.lightningcss.targets`); a comment in `components/choice.module.css`, whose workaround the fix makes unnecessary; this brief.
- **Listed edits (L1):** `tools/targets.ts` and its test; new `tools/check-css-floor.ts` and its test; root `package.json` (`build:check` runs the gate after es-check).
- **Not touched:** `rows.module.css` and `diagnostics.module.css` (the build fix reaches their rules unchanged), `docs/04` (TL's; the correction is proposed in the PR), `docs/07`, the workflows (their step names list the gates loosely).

## 6. Dependencies
FND-07 and FND-08 (the build and `build:check`), CHORE-BUDGET-1 (the finding), GZ-04 (the Chromium 79 snapshot in `~/.cache/salon/chromium-79/`), all merged.

## 7. Test plan
- **Unit (`tools`):** `findTooNew` reports `:is(`, `:where(`, `:has(` and `:dir(` with the Chromium version that added each and the selector it sits in, inside a media query too, in any case; it ignores comments, quoted strings and `:not()`, `:-webkit-any()`, `:lang()`, `:focus-within`. `checkCssFloor` reads every `.css` under the folder (not `.gz`, JS or HTML), names the file of each finding, fails a build without CSS and a missing folder. `main` prints one line, or the findings with exit 1, or usage with exit 2. `toLightningCssTargets` encodes versions, maps `ios` to `ios_saf`, keeps the oldest, refuses `es2019` and `node22`.
- **The bug reproduced:** a Vite build of a CSS Module holding the focused-row list, with `transformer: 'lightningcss'` and no targets, writes `:is(` (the bug); with `toLightningCssTargets(viteTargets())` it writes a plain list and `findTooNew` finds nothing.
- **Build:** `node tools/check-css-floor.ts` on `main`'s build reports the 4 rules; on this branch's build it passes. Comparing the two builds with content hashes and the buildId taken out, 81 of the 83 files compared (every JS and CSS file, `index.html`, `version.json`) are identical. The 2 that differ, `index.css` and `diagnostics-screen.css`, differ only in the four rules, now without the `:is(…)` wrapper.
- **Look:** the TV screens on the real Chromium 79 headless snapshot over raw CDP, before and after, with each word's computed colour; modern Chromium (Playwright) in TV, desktop and touch.
- **Device checks (owner, when the TVs come, OD-08):** on the LG and the CHiQ, focus an episode, a channel, an account, an order row and a Diagnostics log row: every word is dark on the white fill.

## 8. Budgets
Unchanged limits: first-download JS 150 KB, entry CSS 15 KB, all CSS 45 KB, 60 KB per lazy chunk, 400 KB first load. The fix removes 20 bytes of CSS before compression.

## 9. Privacy and safety notes
None: build tooling and CSS only, no data, host, log or URL. Screenshots use the mock provider and stay on the laptop.

## 10. Out of scope
Other Chromium 79 rendering differences (§11). Rewriting the four rules: the fix leaves them as written. A general CSS-feature checker beyond the selector functions. Editing docs/04.

## 11. Findings and open points
- **Cause (AC1, confirmed):** Vite runs Lightning CSS twice. Its CSS Modules step uses `css.lightningcss.targets`, which Vite defaults to Baseline widely available (Chrome 111, Safari 16.4). The minifier uses `build.cssTarget` (Chromium 79 here). At Chrome 111 the CSS Modules step wrote a selector list holding `:global()` as `:is(…)`. The minifier at Chromium 79 doesn't lower `:is()` that is already written, so it shipped. With Chromium 79 targets, the first step writes the list's selectors as separate rules and the minifier joins them into a plain list.
- **Doc correction for the TL (docs/04 §1.5 B1 and the illustration):** "which also sets `build.cssTarget`" is true only for the minifier; the CSS Modules step needs `css.lightningcss.targets` too, now set from `.browserslistrc` by `toLightningCssTargets`. 04 §1.6 could gain a row "CSS 4 | `tools/check-css-floor.ts` | `:is()`, `:where()`, `:has()`, `:dir()` in the built CSS | PR".
- **Found, pre-existing, not fixed here (for the orchestrator):** on Chromium 79 the selected tab's accent bar (the header tabs, Diagnostics' log tabs) is only about a text line high instead of the tab's full height. It looks the same before and after this change. UNVERIFIED cause: `align-self: stretch` in a `<button>` flex container sized only by `min-block-size` (`choice.module.css` `.bar`).
- **UNVERIFIED:** the real TVs. The check used the Chromium 79 snapshot, headless.
