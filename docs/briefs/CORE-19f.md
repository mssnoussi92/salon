# CORE-19f: the grouped film and series rails, the model

| | |
|---|---|
| Release / milestone | v0.1, round 15's technical part: several accounts together, Movies and Series under "All accounts" (OD-15 item 1; ADR-0020 §8, round 14 order 2) |
| Priority, size | M; S (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: FE-3 (US-69c builds the screens on it) or BE-2's CORE-11c; the TL for the open points |
| Design PR first? | no: ADR-0020 §11 decided the rules; the rail's code is CORE-19d's |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-22, from ADR-0020 §2.1, §4.2–§4.4, §8, §11, §12.2 (07 has no row for it); review: TL |
| Status | In review (PR #56) |

## 1. Goal
Under "All accounts", Movies and Series will each show one rail across the accounts and one account's grid at a time (US-69c). This item is the model behind those screens, with **no UI and nothing wired**: the rail, by grouped Live TV's rules and from the same code; the member an entry shows; what the "From:" source switch offers; and Favourites across libraries. One saved account, or one account chosen, keeps today's Movies and Series.

## 2. Acceptance criteria (ADR-0020 §11; PRD US-69)
- **AC3 (PRD US-69), Movies' and Series' part:** "Movies and Series show one rail across the accounts and one account's category at a time, with a **From: ‹account› ▾** switch when two or more accounts have the category. A card opens its own account's detail page and plays from it."
- **AC7:** "Movies and Series under All accounts never hold more than one category of one account in memory (`CATEGORY_TOO_LARGE` stays on)."
- **AC8:** one saved account, or two of which one takes part: "everything is as before".
- **§11.1, the rail, by §4.2–§4.4:** one entry per category key across the accounts, several of one account included; the entries the account in use has first, in its order, then the others account by account in saved order; visibility per member under its own library; "Hide this category" hides every visible member, each in its own library; a category with no key is an entry of its own.
- **§11.1, Favourites:** "every library's favourite films (or series), by `addedAt`, not merged; each card opens its own account (§10.4)."
- **§11.2, the member:** "the account in use's member, else the first member"; the switch lists "‹name›", or "‹name› · ‹category›" when one account has two; choosing another loads that one category through the byte guard; "the member shown is remembered per entry for the session (05 §5.5)".
- **Task:** the same code as grouped Live TV's rail, extracted, not copied; Live TV's behaviour, its specs and its exported names unchanged; no screen, nothing a person sees.

## 3. Contracts and types
- **Frozen, used as is:** `CatalogueRepository`, `LibraryRepository`, `LoadOpts`, `Category`, `CatalogueKind`, `ItemSummary`, `Favourite`. **No contract change.**
- **L3's own, new** (`core/app/sources/types.ts`, exported from `@salon/core/app`):
  - `createGroupedTitles(kind, deps)` → `GroupedTitles`, one per kind (`TitleKind`: `'movie' | 'series'`), made and kept by the root as `GroupedLive` is, with the same deps, less `catalogues`; its `view` also gives `together`.
    - `rail(o?)` → `GroupedRail { groups, notes }`, with `onPartial`; `hide(group)`; `onChanged(listener)`: `{ what: 'rail' }`, `{ what: 'items', accountId, categoryId }`, `{ what: 'favourites' }`; `dispose()`.
    - `shown(group)` → the member the grid shows and the route names. `choose(group, accountId, categoryId)` → chooses it, for the switch and for a route's `?acc=` once `entryHolding` found the entry. `sources(group)` → `CategorySource[]`: `{ member, nickname, category?, shown }`.
    - `items(member, o?)` → that member's films or series: one category of one account.
    - `favourites()` → `AccountItem[]`: `{ accountId, libraryKey, item, itemKey, langHint }`.
  - `CategoryGroup`, `CategoryGroupMember`, `AccountItem`, `GroupedListsDeps`: the general names. `LiveGroup`, `LiveGroupMember` and `ChannelSource` stay, as aliases.
- **For US-69c:** the screens are grouped while `AccountsView.together` says so; there is no setting of their own. Focus memory goes by the entry's `key` and is dropped when `together` changes, as `GroupedLiveSetting.shows` says for Live TV. The switch shows with two or more `sources`; with one, the toolbar names its account when it isn't the account in use.
- **Nothing stored:** the chosen members live in memory.

## 4. Doc sections that apply
ADR-0020 §1.1 (holds), §1.5 (taking part), §2.1 (keys), §4.2–§4.5, §9.8, §10.2, §10.4, §11, §12.2; ADR-0019 §2, §3; 05 §4.7 (the screen, the switch's words), §5.5 (what is remembered).

## 5. Files and lane
- **May write:** `packages/core/src/app/sources/**`: new `grouped-lists.ts` (what the two share, moved out of `grouped-live.ts`; internal) and `grouped-titles.ts` with its spec; `grouped-live.ts`, `grouping.ts`, `library-favourites.ts` (any kind), `types.ts`, `index.ts`, `grouped-live.test-support.ts`; this brief.
- **Must not touch:** the frozen contracts; `packages/ui`, `apps/web`; `core/app/library` (CORE-11c); docs/03, docs/05, docs/07.

## 6. Dependencies
CORE-19a, CORE-19b, CORE-19d, CORE-19e, CORE-11b, CORE-18b, QA-02b: merged. US-69c needs this item, CORE-11c (badges, stars and resume points per library) and US-69a's routes.

## 7. Test plan
- **Unit (Node, `core`),** over the real data runtime behind the RPC, the pool, AccountsView and a real salon-library, with QA-02b's catalogues a, b and c:
  - `grouped-titles.test.ts`: rails over two and three accounts, both kinds; a category only one account has; two members in one account; hide; an account out, or down; one account unchanged; the member shown, chosen, remembered, forgotten; the switch's list; one request for one category; too large, aborted, adult; favourites; what changed.
  - `grouped-live*.test.ts`, `turns.test.ts`: unchanged, the shared code's specs (turns, partial answers, replaces, 5 to 9 accounts). `grouping.test.ts`: one case added.
  - Every spec checks that no whole catalogue was listed.
- **Device checks:** none (no screen); the owner's pass covers US-69c.

## 8. Budgets
First download: nothing new (not imported by the web app yet). US-69c's lazy chunk will share `grouped-lists.ts` with Live TV's. Requests: one category list per account and kind (cached 6 h), then one category for the member shown. UNVERIFIED on the TVs, as ADR-0020 §11.4 says.

## 9. Privacy and safety notes
No secret, URL or host in a shape; `sources` hands on the nickname `SessionService.accounts` gives, at each call, and keeps none. Logs: codes, ops and the section only (a spec checks it). Non-negotiable at risk: 5 (`items` takes one member and reads its one category; the rail reads no item list).

## 10. Out of scope
The screens, the switch and their words (US-69c); wiring in `apps/web`; badges, stars and progress of other libraries (CORE-11c); Home (US-69b); one card per title and search across accounts (the companion).

## 11. Open points
1. **PO, TL:** one account with two categories whose names fold the same, and no other account with that key: ADR-0020 §11.2 and 05 §4.7 show the switch only "when two or more accounts have the category", so the second category would be out of reach. `sources` offers both; US-69c should show the switch from two **sources**, not two accounts.
2. **US-69c, CORE-11c:** the favourites here are read from each library's own service, as grouped Live TV's are. A film starred in another account's library by another service is seen at the next start only: whatever writes another library's stars (CORE-11c) should be the one these lists read (`library-favourites.ts` is the one place to change).
3. **TL:** a chosen member stays chosen when the account in use changes under "All accounts" ("Use this account"): the person's choice in that entry wins over the new first account. §11.2 doesn't say.
4. **TL:** docs/03 §2.3 doesn't list `GroupedTitles`.
