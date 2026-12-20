# CHORE-BUDGET-2: Free the first download: what it holds, and the `sideEffects` declarations

| | |
|---|---|
| Release / milestone | v0.1, round 14 (OD-14: the Fold 4 first; OD-15, OD-16, OD-17 add screens this round) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4) |
| Lane, author | L5 Shell and build config; FE-1. Listed edits: `packages/core/package.json` (one line), OPS's `tools/check-budgets.ts` and a new `tools/side-effects.test.ts` |
| Reviewer | A different agent; the tech lead accepts the `sideEffects` declarations |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-20 |
| Status | In review (PR #37) |

## 1. Goal
The first-download JS stands at 148.0 / 150 KB on `main` (ef6c460), and this round adds the account chooser, grouped Live TV, the handoff screens and next film. Measure what the first download holds and why, move out what the first screen doesn't use, with no change in behaviour and no higher budget. Also give `app.test.ts`'s CompanionClient waits an explicit timeout (round 13's flaky run).

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. The brief and the PR say what each first-download chunk carries and why rolldown put it there, US-65's note on the other-sources policy included.
2. At least 6 KB freed (first download ≤ 142 KB), before and after per chunk; or what could be freed and the options for the tech lead.
3. No behaviour change, no higher budget. Round 12's `sideEffects` proposal is evaluated.
4. The click-through (boot, Home, Live TV, a film, the player, Settings) is unchanged, checked with `pnpm build:test` against the mock provider.
5. `apps/web/src/app.test.ts`: the CompanionClient's `vi.waitFor` calls have an explicit timeout.
6. `pnpm verify`, `pnpm build && pnpm build:check` green; knip no worse than `main`.

## 3. Contracts and types
None. `packages/ui/package.json` gains `"sideEffects": ["**/*.css"]`, `packages/core/package.json` gains `"sideEffects": false` (package metadata, not a contract). `ManifestChunk` in `tools/check-budgets.ts` (a tool type) gains `dynamicImports`.

## 4. Doc sections that apply
- 04 §1.5 B6 (budgets in gzip, what counts as the first download), B7 (lazy chunks); PRD §5.1 (150 KB).
- 03 §7.3 (CSP: lazy stylesheets are `<link>` files from our origin, as before).
- CHORE-BUDGET-1's PR (#17) "First-download JS" proposals; US-65's PR (#35) on the policy's chunk.

## 5. Files and lane
- **Writes (L5):** `packages/ui/package.json`, `apps/web/vite.config.ts` (a comment), `apps/web/src/app.test.ts`, this brief.
- **Listed edits:** `packages/core/package.json` (TL); `tools/check-budgets.ts` and its test, `tools/side-effects.test.ts` (OPS).
- **Not touched:** product code, stylesheets, contracts, `docs/07`, docs/04 (a B6 note is proposed in the PR).

## 6. Dependencies
None. Every item of this round that adds code to the first download or a lazy screen builds on the new numbers.

## 7. Test plan
- **Unit (`tools`):** `side-effects.test.ts`: the two declarations; no side-effect-only import but a stylesheet and no top-level call in `@salon/ui` or `@salon/core` (what makes the declarations true); the patterns find what they look for. `check-budgets.test.ts`: a dynamic import whose chunk Vite lists as shared is measured, once.
- **Build:** before/after module report (a throwaway Vite plugin, not committed); `pnpm build:check`.
- **Browser (test-mode builds, mock provider, Playwright, not committed):** `main` and this branch side by side, each with its own mock: the same 24-step click-through (welcome, form, check card, languages step, Home, Live TV, a channel playing, Movies, the film page, the film playing, ⋯ More, Series, a series page, Settings and its Playback, Audio and subtitles, Content, Content languages, Diagnostics, Data and privacy, About, the Accounts manager, an account, the switcher) in TV 1920×1080 (keys on Home and Live TV), desktop 1366×768, phone 412×915 and tablet 884×1104 in French; at each step the route, the focus, the headings and the computed style of every element and its `::before`/`::after` compared.
- **Device checks:** none new; the owner's staging pass covers it (§11).

## 8. Budgets
First-download JS 148.0 → **134.0** / 150 KB; entry CSS 11.9 → 8.2 / 15; all CSS 31.6 → 32.6 / 45; first load 163.0 → 145.2 / 400. Lazy screens count the kit parts they now load: `player-screen` 37.2 → 49.5 / 60 KB (worst case: the player as the first screen), `live-screen` 17.7 → 30.2, `series-detail-screen` 22.6 → 34.0. No limit changed.

## 9. Privacy and safety notes
No data, host, log or storage change. Non-negotiables at risk: 11 (CSP; unchanged, no inline style; the click-through logged no violation) and 8 (engine floor: `build:check`'s es-check and CSS floor pass).

## 10. Out of scope
Code moves that change a design (§11 options). Lowering the 150 KB limit. Rewriting stylesheets.

## 11. Findings and open points
- **Why rolldown put it there.** A chunk takes whole modules, and a module is evaluated where it is first imported. Rolldown may leave out a module none of whose exports are used only if it knows the module does nothing when imported. Without a `sideEffects` declaration it assumes a module acts on import when it imports a stylesheet, calls something at its top level (`new RegExp`, `Object.freeze`, a valibot schema) or imports a module that does. The root imports the barrels (`@salon/ui`, `@salon/core/app`), which reach every module of the package, so every such module became part of the entry's static graph: it sits in a first-download chunk with all of its code that any lazy chunk uses. That is why the kit's virtual list, rows, field, cards, artwork and seek bar (about 11.5 KB, each importing its CSS module) and core's error table (1 KB: it imports `errors/details.ts`, which imports the redactor and its top-level `new RegExp(…)`) were in the first download. **US-65's note, verified:** with a runtime import of `library-db.ts` (which reaches `data/` and `domain/` barrels holding such modules), the policy module counted as acting on import, so the barrel's re-export put its 3.5 KB in the first download (151.2 KB); the type-only import removed that. With `@salon/core` declared, a runtime import no longer does (probe: 134.0 KB, the policy lazy). Its setting names' module split is module granularity, which no declaration changes.
- **The change.** `@salon/ui`: only its stylesheets act on import; `@salon/core`: nothing does. Checked by hand and kept by `tools/side-effects.test.ts`: the only side-effect-only import in the app is the global stylesheet, and neither package has a statement at a module's top level that calls something for its effect (top-level values such as `const PATH = new RegExp(…)` are fine: dropped only when unused). `@salon/focus` and `@salon/platform-web` declared too freed nothing more, so they stay as they are.
- **Before → after per chunk (gzip as downloaded, KB):** before: `index` 52.9, `app` 42.8, data worker 29.6, `button` 9.8, `virtual-list` 5.8, `choice` 1.7, `overlays` 1.2, `feedback` 1.1, `badges` 1.0, `artwork` 0.8, `store` 0.6, `expiry` 0.4, `player` 0.2, `catalogue` 0.2 = 148.0. After: `index` 86.4 (rolldown merged `app` into it), data worker 28.7, `button` 9.8, `choice` 1.7, `overlays` 1.2, `library-db` 1.1, `badges` 1.0, `ids` 0.9, `errors` 0.9, `normalise` 0.8, `store` 0.6, `expiry` 0.4, `player` 0.2, `catalogue` 0.2, `language-prefs` 0.2 = 134.0.
- **The cascade check.** The kit's stylesheets that left the entry (`artwork`, `virtual`, `rows`, `cards`, `field`, `seek-bar`) now load with the first lazy screen that uses them, before that screen's own (Vite's preload list is dependencies first); `feedback`'s moved into `index.css` after the global stylesheet, as `main.ts` intends. A static check of every rule pair whose order changed, for 18 navigation orders, found no pair that can style one element: the 31 flips against the global classes (`focusRing`, `truncate`, `visuallyHidden`, `stateTile`, …) involve `artwork`, `virtual` and `feedback` elements, which never carry a global class; the rest need one component to render the other, which makes it a dependency and keeps its order. The side-by-side click-through then found the same route, focus, headings and elements at every step in all four layouts, and **no computed-style difference** but time-driven ones (the playing film's seek position, the guide's progress fills, one frame of the check card's lift on TV). Two steps my script could not reach failed the same way in both builds (⋯ More once the controls faded; the switcher's tap on phone and tablet).
- **A gap fixed in `check-budgets`:** rolldown now puts the film page's module in a chunk the series page imports statically, which Vite lists as shared; the tool measured only `isDynamicEntry` chunks, so the film page dropped out of the report. It now measures every dynamic import's target (`lazy movie-detail-screen` 15.1 → 17.4 KB).
- **Options for the tech lead (not done; each changes a design):** the playback stack (controller, route selector, tracks, html5 engine, capability table; about 15 KB) behind the first Play (core/app/playback DESIGN.md §15 has the controller before the focus engine); smart paste with the account form (2.8 KB; `AccountSession.parsePaste` is synchronous); one entry chunk (at most 2.6 KB: the 14 main-thread files gzipped as one); Diagnostics' `salon-diag` writer after the first paint (about 2 KB, estimate). Lowering the 150 KB limit to lock the gain in is the TL's call.
- **UNVERIFIED:** the devices (Fold 4, TVs, iPhone) with the new chunking; the click-through is Chromium (Playwright) on the laptop. The order of lazy stylesheets on screens the click-through doesn't reach rests on the static check.
