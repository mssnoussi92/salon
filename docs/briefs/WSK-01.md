# WSK-01: Walking skeleton

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 24); M1 exit criterion 1 |
| Priority, size | E; M |
| Lane, author | L5 Shell, focus, design system + L7 Playback and platform; FE-1 + PLT |
| Reviewer | A different agent (BE-2 for the CatalogueService use, or PLT/FE for the other half); the TL for the cross-lane edits and the open points |
| Design PR first? | no: it wires items that are built (CORE-03, CORE-07c, CORE-10, PLY-01a, PLY-01c, US-11a, UI-02b, UI-03, UI-04) |
| Brief written by, date | FE-1 + PLT for the orchestrator, 2026-12-09, from 07 §4.2 row 24 and the orchestrator's task; review: TL |
| Status | In review (PR #51) |

## 1. Goal
The first build the owner can use: a production-mode build on staging (`:8080`) that logs in to a provider account, lists the live and film categories, opens one category in the virtualiser (2,000 items within the element budget) and plays one MP4 through the `PlaybackController`, full screen, until Back releases it. It replaces G0b's device session (OD-08): the owner tests it in desktop Chrome first, on the TVs when they choose (`QA-11`).

## 2. Acceptance criteria (copied, then the task's checks)
- **07 §4.2 row 24:** "**Walking skeleton:** a production-mode build with a bare login (minimal `US-02`), one category list, a 2,000-item category in `UI-04`, one MP4 through `PLY-01a` and `PLY-01c`; deployed to staging."
- **M1 exit 1 (07 §4.2):** "in a desktop browser, the production-mode build boots from the staging origin, opens a 2,000-item category … and scrolls it without a reload and within the element budget, and plays one MP4 through the 302 and the `PlaybackController`."
- **PRD US-19 AC4:** "A category of 2,000 channels scrolls at ≥ 30 fps on the TV, with ≤ 1,500 page elements." (The frame rate is the owner's check.)
- **PRD US-02 AC1–AC5** (the minimal part): the server clean-up (`normaliseServerUrl`), a `get.php`/`player_api.php` link fills the fields, `https://` kept, an empty field disables the check and is named, every field reachable with the D-pad, the password masked with Show.
- **Task checks:** (1) composition root: the main Logger ingesting the worker's entries; `connectDataWorker({ log, onFailed })`, `onFailed` shows a "Salon can't start" `ErrorPanel`; `capabilityProfileFor(detectDevice(...))`; the `PlaybackController` (html5 engine, `route-basic.ts`) created **before** the focus engine, with a test; `FocusProvider` under `AppContext` instead of `domFocusKeeper`, one `FocusScope` per navigation entry; `createPressFeedback(document)` before `engine.handle`; a minimal desktop key input (arrows, Enter = OK, Escape and Backspace = Back); the `CatalogueService` over the `DataClient` with the root's active-account store; `createWebClock`; the shell's failed block as an `ErrorPanel`. (2) Bare login: server, username, password and a paste box; `checkDraft` then `openSession`; every outcome code in plain words (en, fr); credentials in memory only. (3) Categories in a `VirtualList`, a category's items in a `VirtualGrid`/`VirtualList` with the pill on TV; loading, empty, error; `CATEGORY_TOO_LARGE` has its words; ≤ 1,500 elements with 2,000 items. (4) A film or a channel resolves through `DataClient.resolvePlayback` and plays full screen; a muted start shows "Press OK for sound"; Back stops it and releases the lease; live `.m3u8` with no hls.js shows `FORMAT_UNSUPPORTED`'s words; no stream URL logged or shown. (5) The Staging badge stays. Tests: component tests for the composition order and each screen's states; one browser smoke against QA-02's mock provider (one stream at a time, nothing after the release); `pnpm build && pnpm build:check` green; no CSP violation.

## 3. Contracts and types
- **Frozen, consumed as is:** `DataClient` (`checkDraft`, `openSession`, `closeSession`, `resolvePlayback`), `CatalogueService`, `PlaybackController`, `StreamLease`, `InputSource`, `InputEvent`, `Lifecycle`, `ExternalPlayerPort`, `DeviceInfo`, `KeyMapProfile`, `AppError`/`ErrorCode`. **No contract change.**
- **FE-1's own, changed:** `ShellOptions.engine` (required) and `FocusKeeper.forget?`; `AppServices.playback?`; the shell renders `FocusProvider`, a `FocusScope` per entry and the failed screen as an `ErrorPanel`; `engineFocusKeeper(engine, document)` replaces `domFocusKeeper` in the public API.
- **New, temporary (replaced by the named items):** `apps/web/src/platform/` (`webDevice`, `uiModeFor`, the key input until US-11b, the page lifecycle until PLY-01e); `apps/web/src/session.ts` (the root's account store until CORE-11a/CORE-08); `packages/ui/src/features/skeleton/` (`skeletonFeature(deps)` with `SkeletonSession`, five routes: `/welcome`, `/home`, `/live` and `/movies`, `/:section/c/:catId`, `/play/:kind/:id`).

## 4. Doc sections that apply
03 §3.4.3 (Data API), §3.4.4, §3.4.10 (root; the controller before the focus engine), §3.5, §3.6 (routes), §6.1 (codes), §7.3 (CSP); `core/app/playback/DESIGN.md` §3, §15; `packages/focus/DESIGN.md` §6–§9, §11; `packages/ui/src/virtual/DESIGN.md`; 05 §4.2 (login), §4.14 (error words), §4.15, §5.3, §5.7.

## 5. Files and lane
- **May write (L5, L7):** `apps/web/**` (not `data-worker.ts`), `packages/ui/src/shell/**` (its `index.ts` re-exports `createFocusEngine`, so `apps/web` needs no new workspace dependency), `packages/ui/src/features/skeleton/**`, `packages/ui/src/index.ts` (one export line), `packages/ui/src/i18n/{en,fr}.ts` (one part each), `docs/briefs/WSK-01.md`. Removed: `apps/web/src/{clock,home-placeholder,home-placeholder-screen}.*` (the FND-02 placeholder; `createWebClock` replaces the local clock).
- **Outside the lanes, needed:** `packages/test-fixtures/mock-provider/vitest-global-setup.ts` (L2): one more mock suite name, `web-app`, for the smoke test.
- **Must not touch:** the frozen contracts, `core/**`, `platform-web/**` (no change needed), `docs/07`.

## 6. Dependencies
Rows 1–21 and CORE-10 (row 22): merged. Not US-18d (the launcher). Gate 0: none (OD-08).

## 7. Test plan
- **Component (happy-dom, `focus-ui`):** the root's order (controller, then focus engine; a consumed key still reaches the controller's listener); the start failure panel; the key input (mapping, text fields, repeat and up, preventDefault only when consumed); the lifecycle; the session (clean-up, paste, check, open, refused and expired, secrets to the logger); each screen: login (fields, paste, clean-up hint, every outcome's words, disabled check), home, categories (loading, empty, error, ready), items (loading, empty, error, CATEGORY_TOO_LARGE, a 2,000-item grid ≤ 1,500 elements, the pill in TV mode), player (starting, muted with "Press OK for sound", playing, failed with FORMAT_UNSUPPORTED's words, Back stops it); the shell's scopes, restore on Back and the `ErrorPanel`.
- **Browser (Chromium, `platform-web` project), `app.browser.test.ts`:** the real app, data worker and html5 engine against QA-02's mock (`web-app` suite): log in with `USER`/`PASS`, open the 2,000-channel category, open a film category, play the MP4 (muted start), Back; at most one stream at any time, and no stream request after the release.
- **Device checks** (the owner, `QA-11`): listed in the PR as "How the owner tests it".

## 8. Budgets
First JS ≤ 150 KB gzip, each screen chunk ≤ 60 KB, CSS ≤ 30 KB (`check-budgets`); ≤ 1,500 elements in TV mode; focus moves ≤ 100 ms P50 on a TV (UNVERIFIED until the owner's test).

## 9. Privacy and safety notes
Credentials live in the login model's memory while the form is open, then in the worker's session; never in the URL, storage or a log (`setSecrets` gives them to the redactor). The stream URL stays inside the controller and the engine; the UI never reads `PlaybackSource.url`. Rules at risk: 4 (one stream: everything goes through the lease, the smoke counts it), 5 (one category at a time), 6 (only `crypto.getRandomValues`), 12.

## 10. Out of scope
The input normaliser, history trap and "Leave Salon?" (US-11b, US-12); saved accounts and the SecretStore (CORE-08, CORE-11a); hls.js (PLY-01d); the check card, Home, the TV header, the real Live/Movies screens (US-04, US-16, UI-07, US-19, US-26); the Lifecycle adapter and watchdog (PLY-01e); `copy-link`.

## 11. Open points
See the PR: the browser's own Back button, `?ui=tv`, and what is UNVERIFIED on the TVs.
