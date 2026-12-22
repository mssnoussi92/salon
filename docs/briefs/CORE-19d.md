# CORE-19d: grouped Live TV, the model (part 1: groups and rows; part 2: favourites, choices, now/next)

| | |
|---|---|
| Release / milestone | v0.1, round 14: several accounts together, step 2 "grouped Live TV" (OD-14 item 4, OD-15 item 1; ADR-0020 §8, round 14 order 1) |
| Priority, size | M; L (ADR-0020 §8), in two PRs: `CORE-19d1` and `CORE-19d2` |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: FE-3 (US-67 builds the screen on it); the TL for the open points |
| Design PR first? | done: `ADR-0020-SOURCES` wrote the shapes and G1–G15 as `it.todo` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-21, from ADR-0020 §2, §4, §8; review: TL |
| Status | `CORE-19d1`: merged (PR #41) · `CORE-19d2`: In review (PR #47) |

## 1. Goal
Under "All accounts", Live TV is one rail and one list of channels over every taking-part account. This item is the model behind that screen, with no UI: the entries, the rows with their sources, each account judged by its own server's choices, "Hide this category" on all of them, the zap order across accounts, the favourites of every server and now/next by account. One saved account, or one account chosen, keeps today's Live TV (`CatalogueService`).

## 2. Acceptance criteria (ADR-0020 §4; G IDs from the design PR)
**Part 1, `CORE-19d1`**
- **G1** (§4.1): enabled only under the view `all`, with `live.allAccounts` on (the default) and two or more accounts taking part. **G13:** `setSetting` applies at once and stores the record; a failed write restores and rejects.
- **G2, G4** (§4.2): one entry per category key across the accounts, several categories of one account included. First the entries the account in use has, in its order; then the others, account by account in saved order. A category with no key is an entry of its own.
- **G3** (§4.3): "Visibility per member, under its own library: the adult flag and that host's adult switch, its override, its tags against that host's selection. An entry shows when one member is visible; a hidden member gives no channels."
- **G5, G6** (§4.5): opening an entry reads each visible member's items, one category per account at a time, in the `visible` lane, accounts side by side, through the byte guard. At most four accounts at once, `rail` and `channels` together: the pool keeps four lookup sessions (§1.4), and a fifth would close one in use. "A member that fails or is too big is left out with a quiet line"; the others show.
- **G7, G8** (§4.6): one row per channel with its sources: the account in use first, then saved order, then provider order; rows in the first member's order, then what only later members have. Task: "exact matches only group a row".
- **§4.8, §6:** the zap order is one `ZapEntry` per row, its first source, naming its account.
- **G11** (§4.4): "'Hide this category' writes a `hide` override for every visible member, each in its own library."
- **G12:** an account removed, replaced or expired leaves the rail at the next change; a new one joins. **G14:** its holds are `lookup`; the account in use opens nothing twice.

**Part 2, `CORE-19d2`**
- **G9** (§4.7): "A row is a favourite when one of its sources is; the star sets the first source's favourite, or clears every source's." Each in its own library; two accounts on one server have one record between them.
- **G10** (§4.7, §10.2, §10.4): "The Favourites entry gathers the live favourites of every taking-part account's library (library reads only, no catalogue), merged into rows the same way." One read per server; each favourite under its own library's visibility; it plays from the account in use when it is on that library, else from the first that takes part.
- **G15** (§4.8): now/next from the account a row's playing source is on, never from the account in use's catalogue with another provider's channel ID; under a `lookup` hold when it isn't in use; whatever the setting says, so a copy's banner has it too.
- **§4.4, US-68 AC1–AC3:** another server's content-language choices, whole: one entry per library among the saved accounts, in the saved order of its first account; its switches, review list, counts and Reset act on that server only.
- **§4.1, US-66 AC2, US-67 AC7:** the setting's store on its own, so Settings and the root read it without the lists.
- **§9.8:** what the screen needs to drop its focus memory when the view changes, and to find an entry or a row again.

## 3. Contracts and types
- **Frozen, used as is:** `ZapEntry` (`accountId`, CORE-01b), `CatalogueRepository`, `LibraryRepository`, `LoadOpts`, `Cached`, `Revalidated`, `Db`, `Clock`, `Logger`. **No contract change.**
- **L3's own** (`core/app/sources/types.ts`, exported from `@salon/core/app`), what US-67a, US-67b, US-68 and US-69b need:
  - `createGroupedLiveSetting({ view, accounts, db, clock, log })` → `setting`, `enabled`, `setSetting(on)`, `load()`, and `shows`: `'all'`, the account in use, or null. Focus memory belongs to one value of `shows`: drop it when it changes (§9.8).
  - `createGroupedLive({ pool, data, catalogues, accounts, view, languages, library, records, account, clock, log })` → `rail(o?)`, `channels(group, o?)`, `hide(group)`, `favourites()`, `starred`, `setFavourite(row, on)`, `nowNext(accountId, channels, o?)`, `onChanged(listener)`, `dispose()`. `catalogues` is the root's `AccountCatalogues`, `library` the app's `LibraryService`, `records` the `LibraryRepository`.
  - `GroupedRail { groups: LiveGroup[]; notes }`, `LiveGroup { key; name; members }`, `GroupedChannels { rows; notes }`, `GroupedChannel { key; sources: [first, …] }`, `ChannelSource { accountId, libraryKey, item, itemKey, langHint }`, `GroupNote { accountId, error }`. Keys are unique in their list (focus memory, 05 §5.5).
  - `starred: ReadableStore<(row) => boolean>` replaces `ChannelSource.favourite`: a star pressed here, in the player or on Home draws the rows again without reading them again.
  - `o.onPartial(soFar)`: what is in, each time an account answers before the last. A provider that is down needs 47 s to fail (03 §6.2); nobody waits for it.
  - `onChanged`: `{ what: 'rail' }`: read the rail, then the open entry; `{ what: 'channels', accountId, categoryId }`: read the entry that has that member; `{ what: 'favourites' }`: read `favourites()` again.
  - `zapEntriesOfRows(rows)`, `zapEntryOf(source)`: every entry names its account. `entryHolding(groups, accountId, categoryId)`: the entry of a route (§12.2). `rowHolding(rows, itemKey)`: where the focus lands after a zap, or when a row's first source changed its key.
  - `createLibraryLanguages({ languages, library, accounts, account, catalogues, clock, log })` → `libraries` (`{ libraryKey, accountIds, readFrom }`, the chooser's entries) and `of(libraryKey)`: the app's `ContentLanguageService` for the library of the account in use, one of its own per other library, each the whole service. One instance, made by the root, shared by US-67a and US-68.
- **Record** (`salon-library/settings`): `{ key: 'live.allAccounts', value: boolean, updatedAt }`. Favourites: `LibraryRepository`'s records, unchanged.

## 4. Doc sections that apply
ADR-0020 §1.1 (holds), §1.5 (taking part), §2.1–§2.3 (keys, levels), §4, §12.2 (an entry's route); ADR-0019 §2, §3; PRD US-67, US-68; §9.8, §10.2, §10.4; 05 §4.6 (the screen's words), §4.17, §5.5.

## 5. Files and lane
- **May write:** `packages/core/src/app/sources/**`: `grouping.ts` (pure), `grouped-live.ts`, `grouped-live-setting.ts`, `library-favourites.ts` (one `LibraryService` per server, internal), `library-languages.ts`, `turns.ts`, their specs and `grouped-live.test-support.ts`; `types.ts`, `index.ts`, `sources.test.ts`, `finder.test-support.ts`; `core/app/library/snapshot.ts` (`itemOfRecord`); this brief.
- **Outside the lane (part 2):** `apps/web/src/app.ts` and its spec, the banner's lookup only, through US-69a's `several.catalogues`; the comment on `NowNextLookup` (`core/app/playback/types.ts`), as its L7 reviewer proposed.
- **Must not touch:** the frozen contracts; the rest of `core/app/playback`; `packages/ui`; docs/03, docs/05, docs/07. US-67a wires `GroupedLive` and its setting.

## 6. Dependencies
CORE-19a (pool), CORE-19b (keys, levels), CORE-19e (`takingPart`, `together`, `AccountCatalogues`), CORE-11b, CORE-18b, QA-02b, all merged. US-67a, US-67b, US-68 and US-69b need this item; CORE-19f reuses `groupCategories`.

## 7. Test plan
- **Unit (Node, `core`):** over the real data runtime behind the RPC, the pool, AccountsView, AccountCatalogues and a real salon-library, with QA-02b's catalogues a, b and c:
  - `grouping.test.ts`: the rules, pure; `turns.test.ts`.
  - `grouped-live.test.ts`: G2–G8, G11, G12, G14: three accounts, two on one server, switches, replaces, failures, aborts, 5 to 9 accounts.
  - `grouped-live-setting.test.ts`: G1, G13, `shows`.
  - `grouped-live-favourites.test.ts`: G9, G10, G15: no request for the favourites, one read and one write per server, a failed write undone, stars across a switch, now/next in its turn.
  - `library-languages.test.ts`: one service per library across a switch; the servers and the account each review list is read from.
  - Every spec checks that no whole catalogue was listed.
- **Component (`apps/web`):** the banner's lookup asks the account the channel plays from.
- **Device checks:** none alone (no screen); the owner's pass covers US-67.

## 8. Budgets
First download: nothing new; the banner uses the `AccountCatalogues` US-69a put there. The model is imported by nobody until US-67a, whose Live TV chunk takes the lists; the setting is small enough for the root. Requests: one category list per account (cached 6 h), one category per account at a time for the entry opened; 4 in flight in all (03 §3.3). UNVERIFIED on the TVs: keys and rows of three large categories on the main thread.

## 9. Privacy and safety notes
No secret, URL, host or nickname in a shape or a log (codes and ops only; a spec checks it). Non-negotiables at risk: 5 (never a full list: only the opened entry's members, each through the byte guard), 4 (nothing plays here).

## 10. Out of scope
The screen and its words (US-67a), playing, zapping and the settings row (US-67b), the content-language chooser (US-68), Home's rows and warm-up (US-69b, CORE-11c), film and series rails (CORE-19f), wiring `GroupedLive` in `app.ts`.

## 11. Open points
1. **TL, PO:** rows group `exact` matches only, as the task says. PRD US-67 AC3 and ADR-0020 §4.6 say "no conflicting language", which would also merge a `likely` pair: in an untagged category, "FR: Example Club" on one account and "Example Club" on another. They stay two rows: a row's sources are played without asking when one fails (§4.9), and automatic switching takes `exact` only (§2.3). One word to align in both documents.
2. **TL:** a hidden member keeps its entry's place (§4.2 read to the letter: hiding on one server moves nothing) but never names it: the name, and the route, are the first visible member's.
3. **TL:** when no account answers, `rail` and `channels` reject with the first one's failure, so the screen's error panel is today's; the design had no word for it.
4. **TL:** a category is adult by its panel's flag or by its name (US-49 AC1), in the key too. The finder's keys read the flag only, so a copy in a category one panel flags and another only names is grouped here and not found there.
5. **TL:** docs/03 §2.3, §3.4.4 and §3.5 don't list `LibraryLanguages`, `GroupedLiveSetting` (`enabled` and `setting` moved there from `GroupedLive`), `shows` and `starred`.
6. **TL:** the four-at-once limit covers grouped Live TV's own reads. Another service's lookups at the same moment (the finder: two accounts at once) still count in the pool, which closes a session in use past the limit; `read` then tries once more. Only with six or more accounts; a lasting fix is the pool's: wait for room rather than close a session in use (ADR-0020 §1.4).
7. **TL:** ADR-0020 §4.8 sends the banner's now/next of another account to `GroupedLive.nowNext`. The root asks `AccountCatalogues` instead, which is what `nowNext` reads too: `GroupedLive` comes with a lazy chunk, and a copy's banner needs an answer without it.
8. **PO:** the Favourites entry goes server by server, the account in use's first, each in the order added (US-25 AC2). "The same way" (§4.7) also allows one list by date added.
9. **US-67a, US-69b, CORE-11c:** another server's stars are written through `GroupedLive.setFavourite`. The player and the pages of another account still star through the app's `LibraryService`, which keeps the library of the account in use only. Since `CHORE-LIB-15` grouped Live TV follows what they store in another library.
10. **US-67a:** after a replace onto another server, a list read in the same moment can still be the old server's (the cache is cleared after the accounts are published). No screen listens during a replace today.
