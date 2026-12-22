# US-69b: Home across the accounts, and the household's library on every screen

| | |
|---|---|
| Release / milestone | v0.1, round 15: several accounts together, step 2 "All accounts" (OD-15 item 1; ADR-0020 §8, round 14 order 3) |
| Priority, size | M; M (ADR-0020 §8), in two PRs |
| Lane, author | L6 Features; FE-2, with the root's lines in `apps/web` and the shell's account page (part 1) |
| Reviewer | A different agent: FE-3 (US-69c builds on part 1); the TL for the open points |
| Design PR first? | no: ADR-0020 §10 to §12 and 05 §4.5 are the design |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-22, from ADR-0020 §8 to §12, PRD US-69 and 05 §4.5; review: PO, TL |
| Status | Part 1: merged (PR #69). Part 2: In review (PR #76) |

## 1. Goal
**Part 1 (the wiring):** `CORE-11c`'s library across the accounts and `CORE-19f`'s film and series rails are built, and no screen could reach them. The root now makes them, beside grouped Live TV's, and the screens get them in one place, for Home (part 2) and Movies and Series (US-69c). One thing changes: the page of a film or series of **another account's server** has its ☆, its resume point, its watched marks and its removal. Home's cards open such pages since part 2; Movies' and Series' will with US-69c.
**Part 2 (Home):** under All accounts, Home's rows come from every taking-part account, each card opening and playing from its own.

## 2. Acceptance criteria
**Both parts**
- **US-69 AC8:** "Given one saved account, then there is no All accounts row, no grouping, no account names on screens and no source line: everything is as before." Nothing is made and nothing more is read (ADR-0020 §9.7, §10.7).

**Part 1**
- One `AccountsLibrary` beside grouped Live TV's lists, with the same `LibraryLanguages`; `GroupedTitles` for films and for series, with the same turns as Live TV's. None of it in the first download.
- **ADR-0020 §10.5:** "the favourite star and resume points write to the record's own library". On another server's film or series page: ☆, the resume point, watched marks and "Remove from Continue watching" read and write that server's library.
- What the player saves for another account (its position, its star) reaches that page and the rows across the accounts without a reload.
- Nothing else changes on screen; Live TV opens as fast as before.

**Part 2**
- **US-69 AC3** (Home's part): "Under All accounts: Home's Continue watching, Up next and Favourites come from every taking-part account's library (library reads only, no catalogue request, US-16 AC4) … A card opens its own account's detail page and plays from it."
- **ADR-0020 §10.2:** Continue watching newest first, at most 20 in all; Up next by today's rule; favourite films and series by date added, not merged; favourite channels merged as grouped Live TV's Favourites, one tile each, the first source playing.
- **05 §4.5:** when one row has the same title from two accounts, each of those cards names its account under its title; every card's accessible name ends with "…, from ‹nickname›" / « …, depuis ‹nickname› ».
- **US-69 AC6** (Home's banners): at most two: the account in use's when it expired, and the soonest under 6 h, each named, with **Replace** (US-69a built them: check them with the rows).
- **§10.6:** Home warms each taking-part account's live categories in the background lane.
- **US-69 AC10:** changing the view opens Home on its first row; no row of the other view flashes, and the focus is never on nothing.
- **US-69 AC8, §10.7:** one account saved, or one chosen: today's Home, its reads and its requests (a test counts them).

## 3. Contracts and types
**No contract change.** The shell's own types (`packages/ui/src/shell/types.ts`), new in part 1:
- `AppServices.across?: AcrossAccounts`: `load()` (made once; null with one saved account, or when the chunk didn't load), `loaded()` (at once, null before), `missing()`.
- `TogetherLists`, what it brings: `library` (`AccountsLibrary`), `live` (`GroupedLive`, the one Live TV shows), `titles.movie`, `titles.series` (`GroupedTitles`), each without `dispose`.
- `AppServices.library` is a `OneLibrary`: the account in use's, and on a page of another account (`accountScreen()`) that account's. Positions stay the player's to save, through the root's `LibraryService`.
- `RouteDef.load` and `stale` get the `AppContext`. **`acrossAccounts(load)`** (`shell/account-routes.ts`) makes both for a screen that needs the lists: its route waits for them beside its chunk, so the model reads `ctx.services.across?.loaded()` at once.

**How a screen uses them:** wrap the route's `load` in `acrossAccounts`; in the model, while `ctx.accounts?.together` is true and `loaded()` isn't null, take `library` (rows, badges) or `titles[kind]`; otherwise the services of today. `library.of(libraryKey)` gives one server's library whatever the view is (a grid's badges, US-69c).

**Part 2** (all in `features/home`, no contract): `sources.ts` gives Home one `HomeSource` per view (the rows, the badges, whether they are read, the library a record is in), `ownSource` and `togetherSource`; `home-model.ts` changes from one to the other in place, and keeps the rows on screen until the new ones are read. `accounts.ts` reads what isn't a library (Up next's series, the live categories) in turns: three accounts at a time at most, so one of the pool's four lookup sessions stays free for what opens in front. `HomeDeps.accounts` is new: who takes part, and the grouped zap lists. `TogetherLists.languages` too: another server's page has that server's content-language choices.

## 4. Doc sections that apply
ADR-0020 §1.5, §9.3, §9.7, §10, §11, §12; 03 §2.3, §3.4.4; 05 §4.5, §4.8, §4.9; `packages/ui/DESIGN.md` §3; briefs CORE-11c §3, CORE-19f §3; PRD US-16, US-34, US-39, US-40, US-69.

## 5. Files and lane
- **Part 1:** `apps/web/src/{app,grouped-live,grouped-live-parts,several-accounts}.ts` and specs; `ui/shell/{types,navigation,account-routes,account-page,index}`; the routes of `ui/features/{movie-detail,series-detail,player}/index.ts`; the `OneLibrary` type in those details' models; docs/03 §2.3, §3.4; DESIGN.md §3.
- **Part 2:** `ui/features/home/**`. Outside it: `ui/components/cards` (a card's account line, its name's end, the room for the ⋯), `ui/shell/{types,account-page,nicknames}` (`useNicknames` moved from `features/live`), two imports and a comment in `ui/features/live`, `createTurns` exported from `core/app/sources`, one line in `apps/web/src/app.ts`.
- **Must not touch:** the contracts, `ui/features/browse` (US-69c; part 1 adds one option to its test support), docs/07.

## 6. Dependencies
CORE-11c, CORE-19d, CORE-19e, CORE-19f, CHORE-LIB-15, US-67, US-69a: merged. US-69c and part 2 need part 1.

## 7. Test plan
- **Part 1.** `apps/web/src/across-accounts.test.ts`: the root's parts with the real core over a salon-library in memory: two servers, two accounts on one server, one saved account (nothing made, no read more). `grouped-live.test.ts`: one chunk, one instance, let go in order. `app.test.ts`: in the real app, another server's film page shows what the player saved, a press is kept there, a reload has both. `movie-detail` and `series-detail/account-page.test.tsx`: ☆, Resume, marks, removal on another server. `account-routes.test.ts`: the wait, and with one account none.
- **Part 2.** `home/across-model.test.ts` and `home/across.test.tsx` over a household of three accounts on three servers (`household.test-support.ts`, over `fakeAcross`): the rows and their order, plays and pages by account, removal, an account that expires and comes back with the focus on its cards, the view changed, slow and failed accounts, the turns, French. `shell/account-page.test.tsx`: a page's services. `home/card-menu.browser.test.tsx`: in Chromium, no language chip under a card's ⋯. `app.test.ts`: one account's Home in the real app, its requests counted.
- **Device checks (owner, staging).** Part 1: under All accounts, play a channel that only the second account has and open the channel list: each row has its ☆. Part 2: play a film of the second account a few minutes, then Back: its card is first in Continue watching; choose that account alone, then All accounts again: the rows follow, on the first card.

## 8. Budgets
First download ≤ 150 KB; each lazy chunk ≤ 60 KB. Part 1 keeps one lazy chunk for everything the accounts have together (Live TV's lists, the two rails, the library): they share the visibility rules, the turns and the languages. It reads nothing before a screen asks. Part 2 adds to Home's chunk only.

## 9. Privacy and safety notes
No nickname, host, title or `AccountId` in a log. Most at risk: 5 (never a full list: the rails read one category of one account at a time) and 4 (nothing here starts a stream).

## 10. Out of scope
Movies and Series across the accounts (US-69c); one card per title (the companion); "Clear watch progress" on every server; any change to grouped Live TV.

## 11. Open points
1. UNVERIFIED on the TVs, and with a very large library (each other server's is read whole, once per page load, ADR-0020 §10.8).
2. Up next listens for a newer copy of another account's series only after an old one was shown: listening all the time would hold that account's session. A series read fresh is asked again on the next visit to Home.
3. Two titles are the same when the cards show the same words: clean titles (US-29b, #70) make most providers' alike. A copy named otherwise shows no account under its title; its accessible name and its page have it.
4. 05 §4.5 lists an **Accounts** tile that Home doesn't have (one account or more). Not part of US-69.
