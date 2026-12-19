# US-51b: Playback and catalogue error conditions (busy, expired, format, title removed, offline, provider down)

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 46) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services, BE-2 (the table's automatic parts in `core/app/errors`), with FE-2's words and screens in L6 (`ui/features/errors`, `player`); listed edits in the shell's `AppServices` (FE-1) and the composition root |
| Reviewer | A different agent (FE-1 for the shell and root lines, PLT for the classifier's watch); the TL for the open points |
| Design PR first? | no: data over US-51a's table and PLY-01b's classifier, no contract change |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-13, from 07 §4.3 row 46, PRD US-51, §5.5, US-28 AC3–AC4, 03 §6.1–§6.4, 05 §4.14 and the round's task; review: PO |
| Status | In review (PR #117) |

## 1. Goal
US-51a put every failure's words and actions in one table. This item makes the playback and list conditions behave as 03 §6.1 says, where they show: the busy start's one automatic retry is told while it waits ("This account may be in use on another device. Trying again…"), an offline panel tries again by itself when the device is back online, the account's own facts (its expiry, the screens it reports) fill the words, and a format failure names its container and offers US-28's **Try here anyway** beside US-45a's **Copy stream link**.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 46:** "Playback and catalogue error conditions: busy (one automatic retry after 3 s), expired, format, title removed, offline, provider down" (DIAG-03).
- **US-51 AC1:** "Each condition below shows its plain-language message and actions. The main message never shows a generic "Error" or a raw code; codes go under **Details**." **AC2:** "When the message is about an expired or busy account, and another saved account is Active, it includes **Switch account**." **AC3:** "**Details** never contains credentials (`SEC-02`)."
- **PRD §5.5:** "A refused start gets one automatic retry after 3 s, which covers a slot the provider hasn't freed yet (U5), then shows the "account busy" message." "**Provider down:** A message is shown; browsing from the cache keeps working. No bursts of retries." "**Device offline:** Cached browsing works; Play shows the offline message."
- **03 §6.1:** `DEVICE_OFFLINE` "Waits for the `online` event"; `ACCOUNT_BUSY` "**One** after 3 s"; `FORMAT_UNSUPPORTED` "Open in VLC / another app, Back"; `TITLE_REMOVED` "Back". **03 §6.2:** the account check "Retries: **Never**".
- **US-28 AC3:** "If playback then fails with a format error, `DIAG-03` says "This format doesn't play on this device" and offers the external player." **AC4:** "Badges never block anything: the user can always try."
- **05 §4.14.2:** Account busy "Try again · Switch account (shown after the automatic retry 3 s later has failed)"; Expired "This account expired on ‹Mon 7 Dec, 21:40›"; Provider down "(‹521›)"; Device offline "Reconnect to the internet. You can still browse what was already loaded."; Format "This video is ‹MKV›, which this device can't play." with "Open in VLC / Open in another app / Copy link (per device) · Back"; Title removed "No longer available", Back.
- **The task:** these conditions in English and French in the player, the browse grids, Live TV and the detail pages; Details without credentials; tests drive each condition through the mock provider's scenarios and fixtures; keys, mouse and touch in `?ui=tv|desktop|touch`; looks finished.

## 3. Contracts and types
- **Frozen, consumed as is:** `AppError`, `ErrorCode`, `PlaybackState` (its `releasing('error')` doesn't say why), `Lifecycle.online`, `AccountStatus`. **No contract change.**
- **L3's own (`core/app/errors`):** `ErrorRow.whenOnline` and `ErrorDescription.whenOnline` (DEVICE_OFFLINE, never on the account check); FORMAT_UNSUPPORTED's actions become `open-external · retry · back`; `watchBusyRetry()` → `{ refused: ReadableStore<BusyRefusal | null>; watch(classify) }`, the classifier watched: an `ACCOUNT_BUSY` found for a start names its item.
- **L6's own:** `actionLabel(action, translator, condition?)` (a format failure's retry reads "Try here anyway"); a removed channel's words name the channel; `PlayerDeps.busyRetry`; the player model's `busyRetry` and `container` stores.
- **Listed edit (FE-1):** `AppServices.online?: ReadableStore<boolean>` (`Lifecycle.online`, 03 §3.5 `connectivity`'s flag) and `AppServices.accountStatus?: ReadableStore<AccountStatus | null>` (the active account's, as the header has it).

## 4. Doc sections that apply
03 §6.1–§6.4; 05 §4.11.6, §4.14.1, §4.14.2, §5.4, §5.8, §7.3, §7.6; PRD US-51, US-28, §5.5; `core/app/playback/DESIGN.md` §6.5 (the classifier, the busy retry); OD-10 (the reported screens are a hint).

## 5. Files and lane
- **May write (L3):** `packages/core/src/app/errors/**`.
- **May write (L6):** `packages/ui/src/features/errors/**`, `packages/ui/src/features/player/**` (the busy line, the format facts, their words and tests).
- **Listed edits outside the lanes:** `packages/ui/src/shell/types.ts` (two optional `AppServices` fields); `apps/web/src/app.ts` (the classifier watched, `online` and `accountStatus` in the services, the player's `busyRetry`); the player's test support gives its test shell the player's UI mode, as the root does.
- **Not touched:** `core/ports`, `core/domain`, `core/app/playback` (the controller and the classifier as they are), docs/07.

## 6. Dependencies
US-51a, PLY-01b, US-28, US-45a, US-42, US-19, US-26, US-27, US-32, US-33: merged. The actions other items wire stay hidden until a screen passes them: Switch account (US-07), Replace (US-08), Check account (US-50), Next channel (US-24), Open in VLC / another app (US-45b, c).

## 7. Test plan
- **Unit (core, Node):** `whenOnline` on DEVICE_OFFLINE only, never on the check; the format row; `watchBusyRetry` through the real controller on its fakes (a refused start named during the 3 s wait, not after recovery's tries, nothing for other codes); each condition **through the fixture panel** (`conditions.test.ts`): the Xtream provider over FixtureTransport's scenarios (`offline`, `unreachable`, `timeout`, `server-error` 503/521, `refused-login`) for a list and a film page, and the real failure classifier with the provider's account check (`ok`, `expired`, `disabled`, `banned`) for the player's starts (the mock's 403 refusal, 404, 503, a format error), each read through the table as its screen shows it (condition, actions, facts, the offline wait, Details without the account).
- **Component (happy-dom, the real shell, focus engine and kit):** those AppErrors through `AppErrorPanel` in their places (a grid, a detail page, the player), words and actions in English and French, the account's facts from its last status; the offline panel retried once on `online`, never on the check; the player (`player-errors.test.tsx`): the busy line during the wait, its panel after, nothing for another item; the format panel with the film's container, Copy stream link (desktop), Try here anyway and Back; expired with its date; a removed channel; Play offline, then again by itself. (The fixture store can't load in happy-dom: Vite rewrites its `new URL(…, import.meta.url)`, so the fixture half runs in Node.)
- **Look:** Playwright against the mock provider (its `/__mock/use` scenarios and `/__mock/config`) in TV 1920×1080, desktop 1366×768 and touch 412×915.

## 8. Budgets
None new: a few lines in the errors and player chunks, one store in the root.

## 9. Privacy and safety notes
The watch keeps an `ItemKey` only (no URL, no account); nothing is logged. Details stay US-51a's (code · op · HTTP status · time, masked). The offline retry is the screen's own Try again, once per reconnection: a stream still goes through the lease (rule 4); a list still loads one category (rule 5).

## 10. Out of scope
"Showing the list saved ‹time›" when a revalidation fails (03 §6.4: `Revalidated` has no failure, a Data API change), Switch account and the other actions' targets (US-07, US-08, US-24, US-45b/c, US-50), the account check card (US-04), the classifier's rules (PLT).

## 11. Open points
See the PR body.
