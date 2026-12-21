# US-69a: the account chooser: All accounts or one, and routes that name an account

| | |
|---|---|
| Release / milestone | v0.1, round 14: several accounts together, step 2 "grouped Live TV, the chooser and All accounts" (OD-14 item 4, OD-15; ADR-0020 §8, round 14 order 2) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L6 Features (`ui/features/accounts`); FE-2, with a listed edit in FE-1's shell and header |
| Reviewer | A different agent: FE-1 (the header, `Navigation.reopen`, the redirect) or FE-3 (US-67 builds on the view and `?acc=`); the TL for the open points |
| Design PR first? | no: ADR-0020 §9 and §12.2, 05 §4.4, §4.5, §4.8, §4.9 (DOC-0020, #24) decided the rules, the words and the frames; CORE-19e (#36) built the model |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-21, from those sections and PRD US-69 (07 has no row for it yet); review: TL |
| Status | In review (PR #42) |

## 1. Goal
With two or more saved accounts, Salon shows either **All accounts** (the default) or one account, and the header's account chip says which. The chip's list becomes the chooser: All accounts first, then every saved account, then the actions. A film, series or player route can name another saved account (`?acc=`), and its page reads that account and says so. With one saved account nothing changes. US-67 (Live TV), US-69b (Home) and US-69c (Movies, Series) then read the view and these routes; until they ship, those screens show the account in use under both views.

## 2. Acceptance criteria (copied; what each later item owns is said)
- **US-69 AC1:** "Given two or more saved accounts, then the header's account chip names the view, **All accounts** (the default) or one account's nickname, and opens the chooser: **All accounts** first, then each saved account in the saved order (status, countdown, "In use" on the account in use), then Add account and Manage accounts…."
- **AC2:** "Given I choose an account, then Salon shows that account alone and makes it the account in use (US-07: playback stops first when the account changes); given I choose the account in use, only the view changes and playback goes on. Given I choose **All accounts**, then the view changes at once, the account in use stays, and nothing stops."
- **AC3** (its rows, rails and lists: US-69b, US-67, US-69c): here, "A card opens its own account's detail page and plays from it" as far as the openers and the routes go.
- **AC4:** "The view is kept on the device across reloads and is the same on every screen; it is never in a route or the library."
- **AC5** (the chooser's part): "… marked "Left out of All accounts" in the chooser; it can still be chosen."
- **AC6:** "Under All accounts, the expiry chip shows the soonest-expiring taking-part account within 7 days and names it; Home shows at most two banners: the account in use's when it expired, and the soonest under 6 h, each named, with **Replace**."
- **AC7** (US-69c). **AC8:** "Given one saved account, then there is no All accounts row, no grouping, no account names on screens and no source line: everything is as before. Given two saved accounts of which only one takes part, the screens are that account's."
- **AC9:** "… going back to All accounts and choosing the account in use each take **≤ 4 presses** (Up, Up, OK, OK: the list's focus starts on All accounts when one account is shown, on the account in use under All accounts); another account takes one Down more per row between. On touch and pointer, All accounts is 2 taps away (the chip, then the row)." The owner accepted the first row as "one tap" (OD-15 item 2): no extra control.
- **AC10:** "Changing the view clears focus memory for the lists it changes, and Home opens on its first row."
- **ADR-0020 §12.2:** "**Routes name the account** when it isn't the account in use: `#/movie/:id?acc=‹AccountId›`, `#/show/:id?acc=…`, `#/play/:kind/:id?acc=…` … A route naming an account that is no longer saved opens Home … **Under the view `one`,** … a category route drops `acc` and opens the screen as the one account shows it."
- **05 §4.8, §4.9:** the meta line, "with two or more saved accounts it ends with the account the page reads, "· Backup"".

## 3. Contracts and types
- **Frozen, used as is:** `CatalogueService`, `PlayContext`, `AccountId`, `LibraryKey`. **No contract change.** CORE-19e's `AccountsView` and `AccountCatalogues` as merged.
- **FE's own, new:** `AccountsDeps.view?` (the chooser's part of `AccountsView`; absent: one account at most, the page session); `HeaderAccount.several?: ReadableStore<HeaderAccountsView | null>` (`{ view: 'all' | 'one', expiry: { nickname, countdown } | null }`, null with one saved account); `HomeBanner.count` (0 to 2) in place of `shown`; `Navigation.reopen()` (the current section again, every focus memory gone) and `RouteDef.forget?()`; `AppContext.accounts?: AccountPages` (the saved accounts for a route's `acc`); `accountScreen()` (a page that reads the route's account); `ItemOpener.open(nav, item, account?)`; `PlayerDeps.session?` and `several?`; `RouteDef.stale?()` (the player's route loads its other sources again once a second account is saved).
- **Setting** `accounts.view` (`'all' | 'one'`): CORE-19e's record, read before the first paint so the chip never flashes the other view.

## 4. Doc sections that apply
ADR-0020 §9 (the view, choices, focus, §9.6's table, §9.7, §9.8), §12; 05 §4.4 (chooser, words, frames), §4.5 (banners under All accounts), §4.8, §4.9 (meta line), §5.4, §5.5, §5.8, §5.9; 03 §3.6 (routes).

## 5. Files and lane
- **May write:** `packages/ui/src/features/accounts/**`; `features/{movie-detail,series-detail,player,browse,live}` for `acc` and `forget`; `packages/ui/DESIGN.md`; this brief.
- **Listed edits:** `ui/shell` (`header/**`, `types.ts`, `navigation.ts`, `create-shell.ts`, `shell-view.tsx`, new `account-routes.ts`, `account-page.tsx`), `ui/components/rows.tsx` (`AccountRow.shown`), `ui/icons` (`all-accounts`, 05 §2.10 `◫`), `apps/web/src/app.ts`, `other-sources-parts.ts` and new `several-accounts.ts` (the wiring; an episode's place in another account).
- **Must not touch:** the frozen contracts, `core/**`, docs/07.

## 6. Dependencies
CORE-19e (#36), US-07, US-09, US-65 merged. US-67, US-69b, US-69c and CORE-11c build on this.

## 7. Test plan
- **Unit:** the chooser's model with one, two and three accounts and an out account (rows, marks, focus, each choice, a failed switch, a failed save); the banner's model under All accounts; `account-routes`; `Navigation.reopen` and the redirect.
- **Component (real shell):** the chooser by keys, mouse and touch, EN and FR; the header's chip and expiry chip; Home's banners; the film, series and player pages with `acc`, and an account removed meanwhile.
- **App (`apps/web`):** two accounts over the mock runtime: the default view, the choices, the stored view after a reload, one account unchanged.
- **Device checks:** the owner's pass on the Fold 4 (folded, unfolded) with two or more accounts.

## 8. Budgets
First download 150 KB (134.0 before): the view, its wiring and the header's words are at first paint, the chooser and the pages stay lazy. No request of its own; a page of another account makes its own detail call under a `lookup` hold.

## 9. Privacy and safety notes
Routes hold an AccountId (random), never a nickname, host or credential; nicknames are the masked ones every screen shows (US-10). Nothing is logged here. Non-negotiables at risk: 4 (every play goes through the launcher and the one lease; choosing another account stops playback first), 5 (no list is loaded across accounts).

## 10. Out of scope
Grouped Live TV (US-67), Settings → Accounts' row (US-68), Home across accounts (US-69b), Movies and Series rails (US-69c), LibraryService across hosts (CORE-11c), search, the companion.

## 11. Open points
See the PR: the ☆ and resume point on another host's page wait for CORE-11c.
