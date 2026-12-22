# CORE-11c: the library across the accounts (the reads of Home under "All accounts")

| | |
|---|---|
| Release / milestone | v0.1, round 15, the technical part: several accounts together, step 2 "All accounts" on Home (OD-15 item 1; ADR-0020 §8, round 14 order 2) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: FE-2 (US-69b builds Home on it); the TL for the open points |
| Design PR first? | no: ADR-0020 §10 is the design |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-22, from ADR-0020 §8, §9.3, §10, §12 and PRD US-69; review: TL |
| Status | In review (PR #58) |

## 1. Goal
Under "All accounts", Home's rows come from every taking-part account's library, each card with the account it plays from. This item is the reads behind that Home (US-69b, later), with **no UI and no wiring**: nothing a person sees changes. One saved account, or one account chosen, keeps today's rows and today's reads.

## 2. Acceptance criteria
- **US-69 AC3** (its library part): "Under All accounts: Home's Continue watching, Up next and Favourites come from every taking-part account's library (library reads only, no catalogue request, US-16 AC4)".
- **ADR-0020 §10.1:** with the view `all` and two or more taking part, "one read per distinct `libraryKey`".
- **§10.2:** Continue watching: "every library's records in progress, newest first, at most 20 in all (US-40 AC4)". Up next: "by today's rule (US-34), newest first". Favourite films and series: "every library's, by `addedAt` (US-25 AC2), not merged across libraries". Favourite channels: CORE-19d2's `GroupedLive.favourites()`, reused.
- **§10.3:** "each record under its own library's rules": that server's adult switch, overrides and languages.
- **§10.4:** the account a card plays from is CORE-19e's `playsFrom`, not a second rule. "A library with no taking-part account gives no card"; its records stay, and come back with the account.
- **§10.5:** "one badge index per taking-part library, loaded when first needed"; writes go to the record's own library, as today.
- **§9.7, §10.7, US-69 AC8:** one account, or one chosen: exactly today's rows and today's reads.
- **Task:** today's `LibraryService` API works unchanged for today's screens.

## 3. Contracts and types
- **Frozen, used as is:** `LibraryRepository`, `Favourite`, `Progress`, `LibrarySnapshot`, `Clock`, `Logger`. **No contract change.**
- **L3's own, new** (`core/app/library/accounts-library.ts`, from `@salon/core/app`): `createAccountsLibrary({ library, records, languages, view, accounts, account, clock, log })` → `AccountsLibrary`:
  - `continueWatching`, `lastEpisodes`: stores of `OnAccount<Progress>[]`; `favourites.movie`, `favourites.series`: of `OnAccount<Favourite>[]`. `OnAccount<T>` is the record plus `accountId`, so whatever takes a `Progress` or a `Favourite` takes it.
  - `badges` (one index over the libraries shown), `progressOf(itemKey)`, `state` (`{ loaded }`), `ready()`: the `LibraryService`'s names and shapes, so Home's model and `createUpNext` can take this in its place.
  - `of(libraryKey)` → `OneLibrary`: one library whole, whatever the view, for a grid or a page of its account (§11.3, §12): rows, badges, `resumeAt`, `setFavourite`, `toggleFavourite`, `removeProgress`. The app's own service for the account in use's library. Ask again at each use.
  - Nothing is read before the first use of a row, `badges`, `state` or `ready()`; `of` reads that library alone.
- **L3's own, grown:** `LibraryStore.onStored(listener)`: each favourite or position once it is stored, a removed one with its `deletedAt`. `LibraryServiceDeps.onStored?`: a service that keeps another library in memory follows it. The app's own service gets none and works as before.
- **What US-69b wires** (one instance, beside grouped Live TV's, with the same `LibraryLanguages`): `library` the app's `LibraryService`, `records` `stored.library`, `view` and `accounts` as `GroupedLive` has them. The player's resume saver and stars stay on the app's `LibraryService`: what it stores for another account reaches the rows by `onStored`. `AppServices.library` becomes `OneLibrary`-shaped to give another server's page its ☆ and resume point (`ui/shell/account-page.tsx` waits for this item).

## 4. Doc sections that apply
ADR-0020 §1.5 (taking part), §9.3, §9.7, §10, §11.3, §12; ADR-0019 §2, §3 (choices belong to a server); 03 §3.5 (`library.index`), §4.6 (paced positions); PRD US-16 AC4, AC5, US-25 AC2, US-34, US-39 AC3, US-40 AC4, US-69; 05 §4.5.

## 5. Files and lane
- **May write:** `packages/core/src/app/library/**`: `accounts-library.ts` and its spec (new); `library-repository.ts` (`onStored`), `library-service.ts`, `service-types.ts`, `index.ts` and their specs; `packages/core/src/app/sources/library-languages.ts` and `library-favourites.ts` (one helper, `choicesOf`, moved to be shared); this brief.
- **Must not touch:** the frozen contracts, `packages/ui`, `apps/web`, docs/03, docs/05, docs/07, `core/app/sources/types.ts` (CORE-19f works there).

## 6. Dependencies
CORE-11b, CORE-18b, CORE-19d (`LibraryLanguages`, `GroupedLive`), CORE-19e (`together`, `takingPart`, `playsFrom`), all merged. US-69b and US-69c need this item; CORE-19f's Favourites entry can read `favourites.movie` and `favourites.series`.

## 7. Test plan
- **Unit (Node, `core`)**, over a real salon-library, AccountsView, every library's choices and GroupedLive; every test fails if a catalogue is asked:
  - `accounts-library.test.ts`: the order, 20 in all, Up next's records, favourites not merged; one read per library, none before it is asked for; one server shared by two accounts; an account that goes out, comes back, joins, is replaced onto another server; the account in use out; a switch; each library's adult switch, overrides and languages, and nothing of another library shown before they are read; badges; a position, a star and a removal in the record's own library; a failed read, a failed write; a star pressed twice; a position stored during a star's write, and a star during a removal's; one account and one chosen account equal to the app's own rows, with no other read; no private data in a log.
  - `library-repository.test.ts`, `library-service.test.ts`: `onStored`.
- **Device checks:** none (no screen).

## 8. Budgets
First download: `accounts-library.ts` is imported by nobody yet; `onStored` adds about 0.2 KB. Reads: two indexed reads per other library (favourites, progress), once per page load, plus its choices. Memory: one small record per favourite and position of each library read, kept until the page closes. UNVERIFIED on the TVs with a large library.

## 9. Privacy and safety notes
No secret, URL or host in a new shape; `AccountId` is random. Logs are the `LibraryService`'s (codes, ops, kinds); a spec checks them. Non-negotiables at risk: 5 (no catalogue is read at all).

## 10. Out of scope
Home across accounts, its banners and the live warm-up (US-69b); Movies and Series (US-69c, CORE-19f); wiring in `app.ts`; "Clear watch progress" on every server (US-53 acts on the account in use's).

## 11. Open points
1. **TL:** ADR-0020 §10.2 says Up next comes "from those records' series". Today's rule takes every series with a record, a watched last episode included (US-34 AC2), and so does this. The cap of 20 series stays Home's (`UP_NEXT_LIMIT`).
2. **TL:** §10.8 counts "at most 20 records per row and library". The badges and Up next need every record, so each library is read whole, as the account in use's is today.
3. **TL:** 03 §2.3, §3.4.4 and §3.5 don't name `AccountsLibrary` and `onStored`.
4. **US-69b:** a position of another account's film shows once it is stored, not at once: at most 5 s late while it plays, and after Back once the flush is written (UNVERIFIED on a device).
5. **US-67b or later, and US-69c:** the favourites kept for grouped Live TV and for the grouped film and series rails (`library-favourites.ts`, CORE-19d2 and CORE-19f) don't follow `onStored`: a star set in another server's library by the app's `LibraryService` or by `of(libraryKey)` shows there only after a reload (CORE-19d open point 9). `onStored` can fix it.
6. **US-69b, a switch under "All accounts":** the app's service is empty while it reads the library it moves to, so that library's cards go and come back (mind the focus). They can also show before that library's choices are read, a hidden category's for a moment, as today's Home does with one account; every other library waits for its choices.
7. **Rare, not fixed:** a removal that waits behind two other writes of the same library, while the app stores a position of that same film, leaves the position in memory until a reload; the stored library is right.
