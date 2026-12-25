# CORE-20: One card per film and per series, across the accounts: design

| | |
|---|---|
| Release / milestone | v0.2 V2.2, right after the search (07 §5 row 14a; OD-24) |
| Priority, size | M; L with its implementation (six small pull requests, DESIGN.md §12) |
| Lane, author | L3 core/app; TL with BE-2 |
| Reviewer | FE-2, who builds the screens (`US-71`); BE-1, for what is read and held |
| Design PR first? | Yes: this one. Interfaces, the pure rules with their tests, the rest as `it.todo` |
| Brief written by, date | TL for the orchestrator, 2026-12-23 |
| Status | Design: Done (#105). Implementation (DESIGN.md §12): PR 0 to 3 Done (#120, #119, #123, #124), and what their reviews left (`CHORE-CARDS-17`, §12); PR 4 in two: C1 to C16 (one list of copies) and C17 to C29 (the account's next copy follows one that fails), Done (#127, #134); PR 5 (series in two accounts) Done (#138), and what the reviews of 4 and 5 left (`CHORE-CARDS-18`, §12); the screens (`US-71`) to do |

## 1. Goal
Under All accounts, Movies and Series show one account's films at a time. The household asked to see a film once, whichever accounts have it, with its versions behind the card (OD-24). This item decides how: what one card is, where the lists are joined and how much a device may hold, how the grid keeps still, what a card opens, and what becomes of stars and minutes of a film that two accounts have. `UI-15` and `UI-16` read it before they redraw these screens.

## 2. Acceptance criteria (copied, not linked)
- **OD-24 item 1**: "Under All accounts, a film is one card in Movies, and a series one card in Series, whichever accounts have it, with its versions behind the card."
- **OD-24 item 2**: "The first version joins the copies whose title and year agree. The owner was told that films which the providers name very differently stay apart. The link map with outside identifiers, and Not this film?, stay in the films and series phase."
- **US-26 AC1**: "Opening a category requests only that category. **No device ever requests the full, unfiltered `get_vod_streams` list.**"
- **US-26 AC4**: "For a 5,000-film category, the first posters appear within **3 s uncached and 1 s cached** on the reference TV. The list is processed in a background worker, and no task blocks the screen for more than 200 ms."
- **US-69 AC8**: "Given one saved account, then there is no All accounts row, no grouping, no account names on screens and no source line: everything is as before."
- **US-63**: a category that the household's choices hide gives nothing to any list.
- **OD-25** (#109): the owner's five choices: one card for all the languages; what a card opens; stars and minutes by title; the list that completes itself; the next episode offered from another account.
- **OD-26** (#113), which replaces the last sentence of OD-25 item 2: "a card no longer keeps a 4K version back." Its "How" is the orchestrator's reading, told to the owner, who hasn't answered yet: "Between versions of one account in the same language, the one named 4K is **tried first**. [...] **If it doesn't start, the next version follows,** by itself or by asking, as the setting **When a stream fails** says, and the title then keeps to the one that played." That HEVC, HDR and the like count neither way is this design's, and the owner hasn't been told.
- **US-71** AC1 to AC12 (PRD §4, E4, beside US-70): written by this item. AC1, AC3, AC5 and AC8 to AC10 are decided by the owner (OD-25, OD-26), the rest is the PO's draft.

For the design itself:
- Each choice has its reason, and a measure where it is about time or memory (Chromium 79 slowed 6 times, the synthetic catalogue).
- One rule for the grids, the search (`CORE-16`) and Home.
- It works without the companion.
- No migration, and nothing in a library can be lost.

## 3. Contracts and types
**Changed: none.** The lists come from `GroupedTitles.items` (`GroupedLists`, `CatalogueRepository.items`), stars and minutes go through `LibraryService`, the player takes `ZapEntry.accountId` and `PlayContext` as they are.

**L3's own, new** (`core/app/sources/cards/types.ts`): `TitleCard`, `TitleCards`, `TitleCardsVisit`, `EntryCards`, `MemberApart`, `CopyChoice`, `CardCopies`, `CardMemory`, `CardLibrary`, `CardLimits`. In `core/domain/matching`: `cardMatchOf` over the clean title, `CardMatch`, `CardItem`, and the languages a name says (`nameLanguagesOf`, `copyLanguagesOf`).
```ts
interface TitleCard {
  readonly key: string;
  readonly sources: readonly [AccountItem, ...AccountItem[]]; // the first one is shown
}
```
The shape of `GroupedChannel`. `CORE-16`'s `SearchCard` is this type (PR 1).

## 4. Doc sections that apply
- `packages/core/src/app/sources/cards/DESIGN.md`: the design. Read it before any pull request of the implementation, `UI-15`, `UI-16` and `US-71`.
- ADR-0020 §2 (matching), §10, §11 (what it changes), §12 (routes), §13 (the decision).
- `packages/core/src/app/search/DESIGN.md` §6 (`CORE-16`): the search's grouping, which takes this rule.
- 05 §4.7, §4.8, §4.11.7: the grid, the page, Sources.

## 5. Files and lane
- **This PR:** `core/app/sources/cards/**` and `core/domain/matching/card.ts` (new, with its test), an export each of `core/app/sources/index.ts` and `core/domain/matching/index.ts`. Docs: this brief, 02 (US-71, US-65 AC2 and AC6, US-69 AC3 and AC7, US-70 AC2, the `MOV-08` and `ACC-14` rows), 03 §2.3, §3.4.4, §4.5 and §4.11, 05 §4.5, §4.7 to §4.10, §4.11.7, §4.11.8 and §5.5, ADR-0020, `docs/adr/README.md`.
- **Must not touch:** `core/app/search` (`CORE-16`; PR 1 changes it), `server/companion` (`CMP-03b`, `CHORE-CMP-16`), `packages/ui`, `apps/web`, 07 and the decisions log.

## 6. Dependencies
`CORE-19a` to `CORE-19f`, `CORE-11c`, `US-29b`, and `CORE-16`'s design (#102) for PR 1: merged. `CMP-05` isn't needed: DESIGN.md §3. PR 0 (what an episode's record says) needs nothing and comes first: a record written before it joins only when one series of its title is known.

## 7. Test plan
- **Unit, in this PR:** the rule for every pair of the table of DESIGN.md §2, in every order of three accounts, and on `QA-02b`'s catalogues, whose true answers are known: no card ever holds two works; `US-29b`'s names, where two that are shown alike with a year have one key; two accounts on one server; the grid that keeps still; the copy that opens, 4K first, and the one that follows it; the records by title, episodes and series included; the place in another copy; the episodes of two accounts.
- **Unit, as `it.todo`:** `cards.spec.test.ts`, by implementation pull request.
- **Measured for the design:** DESIGN.md §3.
- **Owner, on staging, with `US-71`:** open Action with two accounts, scroll while the second joins, open a film both have, choose the other copy, leave in the middle, look at Home; open a film that one account has in 4K and in HD, and see which one plays, how soon, and what the card opens the next time; the same with one account chosen; then, under All accounts with one account left after a trial ended, open a film that the trial had begun.

## 8. Budgets
First films about 100 ms later at most than one account's grid today, on the slowed browser. No task over 200 ms while accounts join. At most 10,000 copies held on a TV and an iPhone, 20,000 elsewhere, Movies and Series together. Nothing in the first download; the rules weigh 3 KB gzip in the chunk of several accounts.

## 9. Privacy and safety notes
- The companion never learns which accounts belong together: nothing of this is sent to it.
- A card's key is made of a title: it is never logged and never in a route.
- Rules most at risk: 5 (more than one list held: the bound), 4 (the copy that plays goes through the lease, none is tried in advance), 12.

## 10. Out of scope
The screens (`US-71`); TMDB and the link map, "Not this film?" (07 §6.2 row 3); "Audio" offering another copy's language in the player; joining channels by this rule; bringing back what was watched on an account that has been removed.

## 11. Open points
- **Decided by the owner** (OD-25 and OD-26, 23 December): the five choices that the household sees, and 4K no longer kept back. That it is tried first, and that the same account's next version follows, is the orchestrator's reading (OD-26): to change in `best.ts` and DESIGN.md §6 and §7 if the owner says otherwise.
- **Orchestrator:** OD-25 item 3 says that what was watched on an account that has already ended doesn't come back. With DESIGN.md §8 some of it does, while that account is still saved: to tell the owner.
- **Orchestrator:** 07 row 14a says the code needs `CMP-05`; it doesn't. AGENTS.md rule 5: a clause proposed in the pull request.
- **UNVERIFIED:** the owner's devices; how many real titles have a year in every account; whether copies run alike and episodes are numbered alike; how a 4K copy fails on their devices (one that hangs keeps the person 15 s when its account has a next copy, 33 s else: DESIGN.md §7, measured on the mock).

## 12. What the reviews left (`CHORE-CARDS-17`)
Settled before a screen uses the cards, one commit each; the rules are in DESIGN.md, at the section named.
- **An adult title stays hidden wherever its record goes** (§8; ADR-0020 §10.3): the mark of any copy is written with the star and the minute, and a row judges a title by all its records. Since `CHORE-CARDS-20` ([its brief](CHORE-CARDS-20.md)) each of them gets the mark, so the account that said it may be removed.
- **What a library's choices hide is taken off with the rest:** the star, and the place in Continue watching (§8).
- **"Clear watch progress" by title** is ready in the core (§8). Settings calls it with `US-71` b, with new words (§12).
- **An entry whose list is read again:** a category that became empty keeps no old film, and the provider's order is right meanwhile (§3).
- **Four rules that no test held** have theirs in `card-library.test.ts`.
- **Of PR 4 and 5** (`CHORE-CARDS-18`, [its brief](CHORE-CARDS-18.md)): a copy that failed isn't started by itself again, a copy begun in an earlier session keeps the title (§7), and the words for a sound without its picture (05 §4.14.2).
- **Left to `US-71` b:** the open entry's cards in `CardMemory`, Home's rows by title also with one account left, that button (§12).
