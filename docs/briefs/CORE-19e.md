# CORE-19e: the account chooser's view, what each choice does, and another account's catalogue

| | |
|---|---|
| Release / milestone | v0.1, round 14: several accounts together, step 2 "grouped Live TV, the chooser and All accounts" (OD-14 item 4, OD-15; ADR-0020 §8, round 14 order 1) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: FE-2 (US-69a builds the chooser on it) or BE-2's CORE-19d (`GroupedLive.enabled` reads the view); the TL for the open points |
| Design PR first? | no: ADR-0020 §9–§12 (DOC-0020, #24) decided the shapes; 03 §3.4.4 sketches `AccountsView` and `AccountCatalogues` ("the code is the reference") |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-20, from ADR-0020 §1.5, §9, §10.4, §12.1 and §8 (07 has no row for it yet); review: TL |
| Status | In review (PR #36) |

## 1. Goal
With two or more saved accounts, OD-15 makes "All accounts" the default and adds a chooser to see one account alone. Before any screen can show that (US-69a, US-67, US-69b), the core needs the view itself, kept on the device; the rules of each choice in the chooser; which account a library record plays from when several share Home; any saved account's catalogue for a screen; and the expiry facts across the accounts. No UI here, and one saved account behaves exactly as today.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **ADR-0020 §9.1:** "The view is a device `Setting`, `accounts.view`: `'all'` (the default) or `'one'`. The one account is the account in use (the account whose `active` hold is open, §1.1, 03 §4.9), so the setting holds no `AccountId`. It is kept on the device across reloads, like the UI mode, and never in a route or the library."
- **ADR-0020 §9.3:** "**an account:** shows it alone and makes it the account in use. When it isn't the account in use already, that is US-07's switch (`SessionService.activate`: playback stops first, US-07 AC2), then the view `one`. When it is, nothing switches: only the view changes, and playback goes on. **All accounts:** the view `all`. The account in use stays as it is: no switch, no session closed, playback goes on. … The Accounts manager's **Use this account** makes an account the account in use and keeps the view."
- **ADR-0020 §10.4:** "A library record names a library, not an account: the account in use when its `libraryKey` is the record's; else the first taking-part account in saved order with that `libraryKey`. A library with no taking-part account (each of its accounts out) gives no card under 'All accounts'."
- **ADR-0020 §12.1:** "`of(accountId)` returns that account's catalogue reader, of `CatalogueService`'s shape … For the account in use it is `CatalogueService` itself. For another account it is `DataClient.catalogue(accountId)`, each call under a `lookup` hold (§1.1), and a subscription to `onRevalidated` under one for as long as it lasts. The pool's idle delay keeps the session open between calls. … No contract changes."
- **ADR-0020 §9.6 / PRD US-69 AC6:** "Under All accounts, the expiry chip shows the soonest-expiring taking-part account within 7 days and names it; Home shows at most two banners: the account in use's when it expired, and the soonest under 6 h, each named, with **Replace**."
- **ADR-0020 §1.5:** taking part = every saved account in saved order "except one whose last status is expired, banned or disabled, or whose countdown has run out. An account whose status is `unknown` takes part."
- **PRD US-69 AC8, ADR-0020 §9.7:** one saved account: everything as before; "with two saved accounts of which only one takes part, the screens are that account's as today".
- **Task:** tests for every rule with fakes, in the style of `core/app/sources`; no UI; no contract change.

## 3. Contracts and types
- **Frozen, used as is:** `CatalogueService` (`app/catalogue.ts`), `DataClient.catalogue`, `CatalogueRepository`, `Revalidated`, `LoadOpts` (`data/api.ts`); `AccountId`, `LibraryKey`, `Account`, `AppFailure`, ops `save-settings`, `switch-account`, `load-*` (`domain`); `Db`, `Clock`, `Logger`, `ReadableStore` (`ports`). **No contract change.**
- **L3's own, new** (`core/app/sources/types.ts`, exported from `@salon/core/app`):
  - `ACCOUNTS_VIEWS`, `AccountsViewMode = 'all' | 'one'`; `ACCOUNTS_VIEW_SETTING = 'accounts.view'`, `DEFAULT_ACCOUNTS_VIEW = 'all'` (`limits.ts`).
  - `AccountsView` (03's sketch: `view`, `takingPart`, `setView`) plus `together` (view `all` and ≥ 2 taking part), `expiry: ReadableStore<AccountsExpiry>`, `chooseAccount(id)`, `chooseAll()`, `use(id)`, `playsFrom(libraryKey)`; `AccountsViewHandle` adds `load()`. `createAccountsView({ session: Pick<SessionService, 'accounts' | 'activate'>, account, db, clock, log })`.
  - `AccountsExpiry { chip: ExpiryChipFact | null; banners: ExpiryBannerFact[] }`: account IDs and countdowns, no nickname.
  - `SourceSessionPool.refuse(ids): () => void` (CORE-19a's pool, L3's own): refuses every hold of accounts being removed until the removal has ended; `AccountService.remove` and `removeAll` use it (§11.5).
  - `AccountCatalogues { of(id): CatalogueService; dispose() }`, `createAccountCatalogues({ catalogue, active, activeId, pool, data, accounts, log })`.
- **Record** (`salon-library/settings`, 03 §5.2): `{ key: 'accounts.view', value: 'all' | 'one', updatedAt }`.

## 4. Doc sections that apply
ADR-0020 §1.1 (holds), §1.5 (taking part), §9 (the view, the chooser, the table of §9.6, §9.7), §10.4, §12.1; 03 §3.4.4 (the sketch), §3.5 (`accounts.view`, `accounts.takingPart`), §5.2 (`Setting`); 05 §4.4 (chooser rules, expiry chip), §4.5 (banners under All accounts).

## 5. Files and lane
- **May write:** `packages/core/src/app/sources/**` (new `accounts-view.ts`, `account-catalogues.ts`, `taking-part.ts`, their specs and `accounts-view.test-support.ts`; `types.ts`, `limits.ts`, `index.ts`; `finder.ts` now reads the shared taking-part rule); `pool.ts` and its specs for `refuse`; `packages/core/src/app/accounts/account-service.ts` (`remove` and `removeAll` refuse holds first) and its specs, `accounts.test-support.ts` (exposes `account`); this brief.
- **Must not touch:** the frozen contracts; `core/app/playback` (its own copy of the taking-part rule stays, L7); `apps/web/src/app.ts` (US-69a wires both services with the chooser); docs/03, docs/05, docs/07.

## 6. Dependencies
CORE-19a (#25: the pool, `activeId`) merged. CORE-19d reads `view` for `GroupedLive.enabled`; US-69a, US-69b, US-67 and CORE-11c build on this.

## 7. Test plan
- **Unit (Node, `core`):** `accounts-view.test.ts`: V1–V5 the setting (default, stored record without an AccountId, reload, invalid value, a `setView` during `load`, failed read and write, a write that fails after a newer choice); T1–T3 taking part; G1–G3 together; C1–C8 the choices over the real account services (playback stops before the new session opens; the view changes after the switch; All accounts stops nothing; Use this account keeps the view; a failed switch keeps it; the last choice wins while a switch runs); L1–L4 `playsFrom` (two subscriptions on one server, every account out, view `one`, one saved account); E1–E5 expiry facts; P1 privacy. `account-catalogues.test.ts`: A1–A7 calls (CatalogueService for the account in use; lookup holds on CORE-19a's real pool; idle delay; every method and op; hold failures; abort; a reader kept across a switch; the switch window); R1–R11 revalidations (one hold per reader, that account's events only, across a fake and the real SessionService switch without closing the old session, re-held after a drop but not after a removal, failures logged once, a throwing listener, dispose, a hold still opening; the account in use removed, or every account, under a listener over the real services: closed once, never opened again); P1. `sources.test.ts` P13: `refuse`. `account-service.test.ts`: a lookup while an account goes; a removal that fails lets it be held again.
- **Device checks:** none alone (no screen); the owner's pass covers US-69a and US-69b.

## 8. Budgets
Nothing in the first download until US-69a imports it (the chooser and header need the view at first paint: about 1 KB gzip, UNVERIFIED until it is wired). Requests: none of its own; `of(id)` makes the screen's own call, under a hold.

## 9. Privacy and safety notes
No secret, URL, host or nickname in any shape or log (facts carry `AccountId`s; logs carry the view and codes). The view's record holds no `AccountId`. Non-negotiables at risk: 5 (it reads only what a screen asks, one category at a time), 4 (nothing plays here; `chooseAccount` goes through US-07's switch, which stops playback first).

## 10. Out of scope
The chooser, the header chip, Home's banners and routes with `acc` (US-69a); grouped Live TV and `GroupedLive.enabled` (CORE-19d); LibraryService across libraries (CORE-11c); Home across accounts (US-69b); focus memory on a view change (US-69a, §9.8); wiring in `app.ts`.

## 11. Open points
1. **TL:** `AccountCatalogues.of(id)` returns one reader per account that decides at each call (CatalogueService while the account is in use, a lookup otherwise), not `CatalogueService` itself: a reader kept across a switch must never read the new account with the old account's IDs (§4.8's rule). Its `onRevalidated` is always the account's own subscription, for the same reason.
2. **TL:** §9.7's "the screens are that account's" with one taking part is read as the account in use's (as §4.1 and §10.1 say); `together` is false then. `playsFrom` outside "together" is the account in use for its own library whatever its status, so one saved expired account keeps its Home as today.
3. **TL:** a failed write of the view puts the stored view back and rejects, like the other device settings (a newer choice stays); after `chooseAccount` the switch stays made. The last choice wins: a switch that ends after a newer choice changes no view. When the new account doesn't open, SessionService leaves none in use: US-69a passes an `activate` that brings the one before back.
4. **docs/03 §3.4.4** sketches `AccountsView` with three members; the code adds `together`, `expiry`, the choices and `playsFrom` (TL to update the sketch).
5. **Holds during a removal (ADR-0020 §1.4), closed here:** a `lookup` hold taken while `AccountService.remove` or `removeAll` ran opened the removed account again with its credentials, for its idle delay. AccountCatalogues made it certain: when the account in use goes, its listeners' hold is taken as `activeId` leaves it, just before the pool drops it (found in review of #36). The pool now refuses every hold of an account being removed (UNKNOWN) until its secrets and record are gone; a finder lookup or a screen's call in that window is refused too. If the removal fails, the account can be held again.
