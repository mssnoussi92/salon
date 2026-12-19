# CHORE-FLAKE-9: Tests that fail under load, round 9

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 9) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4.3) |
| Lane, author | L1 Toolchain and infra; OPS. For this item OPS also edits tests and test supports in L2, L5, L6 and L7, listed in §5. Test code only |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-19 |
| Status | In review (PR #4) |

## 1. Goal
Tests still fail now and then in CI or in a full local run on the busy laptop, then pass on a rerun. Find each cause and make the test deterministic without weakening what it checks, with one fix in a shared test support where several tests share the cause. Test code only; a fault in the product goes to an issue.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. `controller-html5.test.ts` › "a far seek … a provider that counts every request": cause found and fixed.
2. The cold lazy-chunk timeouts (`Error: loading` from `settle()`'s 1 s wait): `app.test.ts`, the walking skeleton in `app.browser.test.ts`, browse-layout, languages-layout, movie-detail, series-detail, player-guide and live: fixed once, in the shared supports, for every test with the same pattern.
3. `home.test.tsx` › "a first-time household > sees the browse tiles first…": fixed.
4. `virtual.test.tsx` › "§6 the render window…" (its 5 s limit): fixed.
5. `hlsjs-engine.test.ts` › "selectAudio switches to the ar rendition on the same token" (`last(lists)` undefined once in CI): fixed or made to say why.
6. Other tests with the same patterns found and fixed; assertions unchanged; product code unchanged.
7. Proof: the touched files run at least 5 times while a second full Vitest run executes beside them; the numbers are in the PR.
8. `pnpm verify` is green, `pnpm knip` is no worse than on `origin/main`, `pnpm build` and `pnpm build:check` pass (apps/web is touched).

## 3. Contracts and types
None. No frozen contract changes.

## 4. Doc sections that apply
- `docs/briefs/CHORE-FLAKE-7.md` and `CHORE-FLAKE-8.md`: the last rounds of the same kind.
- `core/app/playback/DESIGN.md` §7.3: a far seek, T21 (a reopen refused at the place is recovery's).

## 5. Files and lane
- **New:** `packages/ui/src/shell/test-support.tsx` (the shared `settle()` and `warmUp()`), `apps/web/src/screens.test-support.ts` (`warmUpScreens()`), this brief.
- **Listed edits outside the lane, test code only:**
  - L5 (FE-1): `ui/shell/header/header.test.tsx`, `ui/shell/update-banner.test.tsx`, `ui/virtual/virtual.test.tsx`, `apps/web/src/app.test.ts`, `apps/web/src/app.browser.test.ts`.
  - L6 (FE-2, FE-3): the `test-support.tsx` of accounts, browse, diagnostics, home, languages, live, movie-detail, onboarding (and `account-form-test-support.tsx`), player, series-detail, settings, tracks; `settings/settings.test.tsx`, `settings/languages-row.test.tsx`, `settings/data-privacy.test.tsx`, `live/live.test.tsx`, `series-detail/series-detail.test.tsx`.
  - L7 (PLT): `platform-web/src/engines/controller-html5.test.ts`, `platform-web/src/engines/hlsjs-engine.test.ts`.
  - L2 (BE-1): `platform-web/src/http/fetch-transport.test.ts`, `core/src/data/catalogue-repository.test.ts`.
- **Must not touch:** product code, the mock provider, `vitest.config.ts`, `docs/07-delivery-plan.md`.

## 6. Dependencies
CHORE-FLAKE-8 (salon-archive #104), on `main`.

## 7. Test plan
- Before: the UI files 5 times (focus-ui, coverage) and the platform-web files 4 times, each beside a full Vitest run; ten full runs beside them; Vitest's JSON report counts each test and its duration.
- A probe (not committed) for the far seek: the mock sees every close 300 ms late, as its busy event loop did in CI. The old test fails with CI's trace; the new one passes.
- After: the same loops, 5 runs each, beside a full run; the layout files likewise.
- `pnpm verify`, `pnpm knip`, `pnpm build` and `pnpm build:check` once at the end.

## 8. Budgets
None.

## 9. Privacy and safety notes
Placeholders only; no URL is logged (the failure messages read the mock's log by file and status). Non-negotiable 4: the far-seek test still checks one stream and one connection at a time.

## 10. Out of scope
Product changes (the controller's reopen at a place, the mock provider), Vitest's project-wide timeouts.

## 11. Findings
1. **Far seek, a provider that counts every request** (a race in the mock). A load at a place sends the index (from byte 0) and then the range there; Chromium closes the first as it opens the second. CI's failure (2026-12-18) shows `302 206 403` four times: each try's range refused, recovery's three tries too, then `failed`. The mock runs in Vitest's main process; with the whole suite running, its event loop handled the range before the close it had already received. The film's `/play/` answers now wait 500 ms before the mock counts them, so it sees a close the page already made; a range sent while the index is still open is still refused, and the test's assertions are unchanged. Probe: old test 2 of 2 failed with CI's trace, new test 3 of 3 passed.
2. **Cold lazy chunks** (one cause, ten files). Each test file imports its screen chunks afresh; the first import, under load, took up to 2.6 s against `settle()`'s 1 s (series-detail 1.5 to 2.6 s, live up to 1.3 s, app up to 1.3 s; a full run failed app.test's Back test and browse-layout's touch header this way). One `settle()` now lives in `shell/test-support.tsx` with a 4 s wait, and `warmUp()` loads a support's chunks in a `beforeAll` (30 s): every file that imports a feature's support gets its screen loaded before its first test. `app.test.ts` and `app.browser.test.ts` load every UI chunk (`import.meta.glob`, failing if it finds none). This also covers the home test (AC3) and Settings' CHORE-FLAKE-8 `beforeAll` (in settings, languages-row and data-privacy tests), now in its support.
3. **The render window** (legitimately slow): 300 to 333 presses rendered in happy-dom, up to 4.9 s at a load of 9 to 12. Its three walks have 30 s, as virtual-pool's walk.
4. **selectAudio** (not reproduced): the event comes 30 to 140 ms after the switch at a load of 9 (10 runs), sometimes after hls.js jumps the playhead across the flushed audio. The wait is now 12 s, hls.js's own stall handling included, and a timeout prints the element's time, buffer, the `tracks` events and the files played. UNVERIFIED: CI's cause.
5. **Same patterns found:** `fetch-transport.test.ts`'s "a body never read is let go at the timeout" failed once in a full run (`PROVIDER_UNREACHABLE`: the headers took longer than its 100 ms timeout); its three body tests now give the headers 1 s, still 1.5 s before the body. Legitimately slow, near the 5 s limit, now 30 s: `catalogue-repository.test.ts`'s 8 MB memory test (up to 3.1 s), live's touch filter test (up to 4.5 s), series-detail's 250-episode walk (up to 3.1 s).
6. **Counts:** see the PR.
