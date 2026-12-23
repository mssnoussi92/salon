# CHORE-CSS-16: Short class names in the build: room for the new look's styles

| | |
|---|---|
| Release / milestone | v0.1, round 16 (OD-22: the new look, 07 §6.1) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4) |
| Lane, author | L1 Toolchain and infra; OPS. Listed edits: `apps/web/vite.config.ts`, docs/04 §1.5 (a row B11), one unused class in L6's `features/onboarding/account-form.module.css` |
| Reviewer | A different agent; the tech lead accepts row B11 |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-23 |
| Status | In progress (PR #99) |

## 1. Goal
All the CSS stands at 44,956 of 45,000 bytes on `main` (#96), and the new look's screens still have to arrive before the old styles leave. The long class names (`R3_igG_noticeText`) are part of what a device downloads. Make them as short as possible in the build, without raising any limit and without a visible change.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. In `pnpm build` and `pnpm build:test`, every CSS Modules name is as short as possible: the same sources give the same bytes on every machine and in the build container, two names are never equal, none starts with a digit or with a hyphen and a digit, none is a word an ad blocker hides.
2. The dev server and the tests keep readable names if a test or a tool depends on them.
3. No new dependency. Two or three ways measured in gzip, for the CSS and for the JS that holds the names.
4. Other cheap and safe bytes are listed with their gain. What is provably unused is deleted. A tool that reports it is built only if it stays under 80 lines.
5. A developer can find the source of a class seen on staging.
6. No limit goes up. The PR proposes lower CSS limits per item of 07 §6.1.
7. The app looks the same: ten screens or more on TV 1920×1080 and phone 412×915, `main` against the branch, pixel by pixel.
8. `pnpm verify`, `pnpm build && pnpm build:check`, `pnpm build:test`, `pnpm smoke:old-chromium` green.

## 3. Contracts and types
None. `dist/class-names.json` is new: short name → `<stylesheet> .<class>`, beside `dist/web`, so no release holds it.

## 4. Doc sections that apply
- 04 §1.5 B1 and `BUG-CSS-IS-1`: Lightning CSS compiles the CSS Modules with the floor's targets. It stays so.
- 04 §1.5 B6, §7.6 G9: the budgets, in gzip. 07 §6.1 "Where the old styles go".

## 5. Files and lane
- **Writes:** `tools/{short-class-names,unused-styles}.ts` with their tests, `tools/package.json` and `package.json` (an export, a script), `apps/web/vite.config.ts`, this brief.
- **Listed edits:** docs/04 §1.5, `account-form.module.css` (`.panel`, which nothing uses).
- **Not touched:** any other product file, `docs/07`, `docs/decisions-log.md`, `tools/check-budgets.ts`.

## 6. Dependencies
#96 (the touch stage), merged.

## 7. Test plan
- **Unit (`tools`):** names of 53 files × 200 classes are all different, start with a letter and never hold `ad`; a real Vite build gives the stylesheet and the code the same names, keeps `is-focused`, an animation and grid areas working, gives the same bytes in another folder and the same names when the files are imported in another order; it refuses a stylesheet from outside the workspace and a long name left in the bundle; no plain class is as short as a short one.
- **The proof that nothing else changed:** `main`'s built files with each long name replaced by its short one are the branch's built files, byte for byte.
- **Pictures:** criterion 7, with the mock provider. **Device checks:** none.

## 8. Budgets
All CSS ≤ 45 KB, entry CSS ≤ 15 KB, first download ≤ 150 KB, a lazy chunk ≤ 60 KB: none goes up.

## 9. Privacy and safety notes
None: build tooling only. `class-names.json` holds paths of the public repository only.

## 10. Out of scope
Shorter custom property names (§11). A lower limit in `check-budgets.ts`: proposed only. `styles:unused` as a gate.

## 11. Findings and open points
- **`css.modules.generateScopedName` does nothing here:** Vite reads it only when PostCSS compiles the CSS Modules. We use Lightning CSS (B1), which takes a pattern and no function. So a plugin of our own replaces marked names after Lightning CSS.
- **A short hash is a poor name.** Three characters already collide on our 1,040 names, and random letters don't compress: four characters gain 0.3 KB, a prefix per file and a number 3.6 KB.
- **Two classes the code names and no stylesheet has** (`handoff/receive` `.noQr`, `stream-link` `.checkLabel`): they do nothing. L6 says whether a rule is missing or the name should go.
- **The next room, if it is needed:** custom properties of one or two letters by the same means, about 4.3 KB of all the CSS (an estimate made on the built files). Tech lead.
