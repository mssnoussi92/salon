# CORE-19c: `SourceFinder`: the bounded lookup of an item's copies in the other saved accounts

| | |
|---|---|
| Release / milestone | v0.1, round 13: several accounts together, step 1 "other sources" (OD-14 item 4, OD-15; ADR-0020 §8, order 3) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: PLT (PLY-28's policy calls `find`) or BE-1 (the data runtime, the cache and the byte guard it reads through); the TL for the open points |
| Design PR first? | no: the design PR was ADR-0020-SOURCES (#16): `SourceFinder`, its deps, `FINDER_LIMITS` and the `it.todo` specs F1–F15 in `core/app/sources/` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-20, from ADR-0020 §1.5, §2.4, §2.5 and §8 (07 has no row for it yet); review: TL |
| Status | In review (PR #31) |

## 1. Goal
When a stream fails, or the person opens Other sources, PLY-28 needs the same channel, film or episode in the household's other saved accounts, each copy with how sure it is. This item builds that lookup on CORE-19a's pool and CORE-19b's matching, bounded so a device never reads more than one category list and two categories per account (non-negotiable 5), remembered in memory only, and cancelled by a zap or Back.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **ADR-0020 §1.5** (OD-15 item 3): "every saved account, in the Accounts manager's order (US-06) … except one whose last status is expired, banned or disabled, or whose countdown has run out. An account whose status is `unknown` takes part (OD-10: try first)." **§1.3:** "An account whose secrets are gone (`STORAGE_LOST`) is left out of lookups, logged once per page with its code only."
- **ADR-0020 §2.4:** "To find an origin item in another account it reads, one at a time: that account's category list of the item's kind (cached 6 h); its categories whose key equals the key of one of the origin item's categories, **at most 2** (`maxCategoriesPerAccount`), one at a time, through the byte guard; for an episode, the matched series' detail (cached 24 h), then the episode by season and number, never by its title. No matching category means 'not found in ‹nickname›': the finder never scans other categories and never calls `listAllItems` (non-negotiable 5). A category over the device's limit gives 'too big for this device' for that account. Lookups run in the `user` lane while the person waits …, and a zap, Back or a newer play aborts them. Automatic mode looks at accounts one after another and stops at the first exact candidate; the list looks at up to 2 accounts at a time."
- **ADR-0020 §2.5:** "find results (found, not found, too big) in memory only: at most 200, until that account's contents TTL (12 h) or a `changed` revalidation of its categories; dropped for an account removed or replaced; category keys, computed when a list is read, memoised per account, kind and `fetchedAt`. Nothing new in IndexedDB."
- **ADR-0020 §2.3:** "Ties (`Channel A HD` and `Channel A FHD` in one account) keep the provider's order; none is dropped."
- **Specs F1–F15** (`sources.test.ts`'s `SourceFinder` block) become passing tests with their IDs and titles kept. **Task:** tests against the in-memory fixtures with two or three accounts (QA-02b's catalogues; the mock server is for the browser checks); no contract change; framework-free, no DOM.

## 3. Contracts and types
- **Frozen, used as is:** `DataClient.catalogue` and `CatalogueRepository.categories`, `items`, `seriesDetail`, `onRevalidated`, `LoadOpts`, `Revalidated` (`data/api.ts`); `Category`, `ItemSummary`, `Episode`, `SeriesDetail`, `itemKeyOf`, `Account`, `AccountId`, `AppError`, `AppFailure`, codes `CATEGORY_TOO_LARGE`, `STORAGE_LOST`, `UNKNOWN` (`domain`); `Clock`, `Logger`, `ReadableStore`, `RequestPriority` (`ports`). **No contract change.**
- **L3's own, from the design PR:** `SourceFinder`, `FindOrigin`, `FindOpts`, `FindRun`, `AccountSearch`, `SourceCandidate`, `FinderLimits`, `SourceFinderDeps` (`core/app/sources/types.ts`), `FINDER_LIMITS` (`limits.ts`); CORE-19b's `categoryKeyOf`, `itemFactsOf`, `rankCandidates`, `compareEpisodeCopies`, `MATCHING_RULES`.
- **Changed (L3's own, not a contract):** `SourceFinderDeps` gains `account: (id: AccountId) => Account | undefined`, the saved records, as the pool's and grouped Live TV's deps have it: a candidate's `itemKey` is under the copy's own account library, and `AccountView` carries no `LibraryKey`. PLY-28 uses `Pick<SourceFinder, 'find'>` only.
- **New:** `createSourceFinder(deps)` (`sources/finder.ts`), exported from `@salon/core/app` with the shapes.

## 4. Doc sections that apply
ADR-0020 §1.3, §1.5 (who takes part), §2.3–§2.6 (levels, the bounded lookup, the memory), §3.3, §3.4, §3.7 (how the policy and the list read `first` and `all`), §8 (this row); 03 §4.11 (the bounds table); ADR-0004 §5, §7 (one category at a time, the byte guard); ADR-0007 §3 (TTLs).

## 5. Files and lane
- **May write:** `packages/core/src/app/sources/**` (L3), one export line in `sources/index.ts`; this brief.
- **Listed edits outside the lane:** none. The tests read QA-02b's catalogues at run time (`vi.importActual`, depcruise `fixtures-in-tests-only`), as `matching.fixtures.test.ts` does. `apps/web/src/app.ts` is not touched: the finder is wired with the policy that calls it (PLY-28).
- **Must not touch:** the frozen contracts; `core/app/playback` (PLY-28); `core/domain/matching` (CORE-19b, merged); `test-fixtures` (L2); docs/03, docs/05, docs/07.

## 6. Dependencies
CORE-19a (#25) and CORE-19b (#30) merged; QA-02b (#26) merged (the catalogues). PLY-28 codes against a fake finder until this merges.

## 7. Test plan
- **Unit (Node, `core`), F1–F15:** the real data runtime (Xtream source, `CatalogueRepository` over the in-memory `salon-cache`, the one scheduler, the byte guard) behind the in-process RPC, as the app reaches the worker, under CORE-19a's real pool; a transport that answers each account from QA-02b's catalogues (`accountAnswer`), with variants for three same-key categories and a too-big category, and records every request (account, action, category, lane, abort). Two or three accounts, eight for F1's statuses. Also: a session dropped under a lookup holds again once; no finder log line holds an ID, a nickname, a host or a credential; every item-list request names a category.
- **Device checks:** none alone (no screen); the owner's pass covers PLY-28 and US-65 on the Fold 4 with two accounts (what was found, what wasn't).

## 8. Budgets
Not in the first download: `@salon/core/app` exports it, nothing in `apps/web` imports it yet (PLY-28 wires it, in a lazy chunk if it can). Requests per account and lookup: 1 category list, ≤ 2 categories, ≤ 1 series detail, all cached by the repository. Memory: ≤ 200 results.

## 9. Privacy and safety notes
Reads catalogues only, through `DataClient.catalogue` (no secret, no `openSession`: the pool holds). Results and logs hold no URL, credential, host or nickname; logs carry kinds, states, counts and codes. Non-negotiables at risk: 5 (bounded as above, never `listAllItems`), 4 (nothing here plays), 12 (no stream URL exists here).

## 10. Out of scope
The policy, its modes, the panel and the sheet (PLY-28, US-65); grouped Live TV's rows (CORE-19d); wiring in `app.ts`; the link map with TMDB IDs (later); fuzzy matching.

## 11. Open points
1. **TL:** `first` mode leaves the accounts it never reached `waiting` in its final rows (the shape has no "not looked at" state); the automatic policy reads only the found rows.
2. **TL:** a category that is too big after an earlier one gave copies: the account is `found` with those copies, not `too-large` (a copy to play beats the words).
3. **TL:** with two series matching in one account, only the best one's detail is read (one detail request per account, F5); its missing episode is "not found" even if the other series has it.
4. UNVERIFIED: the time to rank a 5,000-item category on the Fold 4 and the TVs (CORE-19b measured Node only).
