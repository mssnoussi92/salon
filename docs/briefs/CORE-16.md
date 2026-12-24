# CORE-16: The device's search, for one account and for all of them (`SearchService`): design

| | |
|---|---|
| Release / milestone | v0.2 V2.2 (07 §5 row 13); search in every account from its first day (OD-23) |
| Priority, size | M; L with its implementation (five pull requests, DESIGN.md §12) |
| Lane, author | L3 core/app; TL with BE-2. The worker's part is L2's (BE-1), the port the TL's |
| Reviewer | BE-1, for the companion and the worker; FE-3, for what `US-37`'s screen gets |
| Design PR first? | Yes: this one. Interfaces, the pure rules with their tests, the rest as `it.todo` |
| Brief written by, date | TL for the orchestrator, 2026-12-23 |
| Status | Design merged (#102). Implementation: PR 1 to 3 merged (#106, #112, #117), PR 4 in review (this pull request), PR 5 with `US-37` (§6) |

## 1. Goal
Someone types a few letters and finds a channel, a film or a series in every account the household has, without knowing which account has it. The companion can build and hold an index per account (`CMP-03a`, `CMP-03b`). This item is the device's side: when to ask for an index, whom to ask for results, how to make one list of several answers, and what to do for an account that has no index yet.

## 2. Acceptance criteria (copied, not linked)
- **US-37 AC1**: "Search can be reached from Home and from the menu in **≤ 2 presses**. There's one input field. Results are grouped into Channels, Films and Series, **up to 50 of each**."
- **US-37 AC2**: "With the index ready, results appear **≤ 1 s (P90)** after the user stops typing (a 300 ms pause), on the reference TV."
- **US-37 AC3** (amended 2026-12-23, OD-23): "Given an account being searched has no index yet, or its index is more than 24 h old, then: the device asks the companion API to build or refresh it, sending the account's credentials over the private network; the server holds the credentials **in memory only, while the build runs**; a first build for the measured catalogue finishes within **120 s**; meanwhile, search covers the categories cached on the device and shows "Full search ready in about a minute""
- **US-37 AC5**: "Given the companion API can't be reached, then search covers the categories cached on this device and says "Searching only categories you've opened"."
- **US-37 AC6**: "Categories hidden by the language choices (US-63) and adult categories (`PAR-02`) are left out of the results."
- **US-37 AC7**: "Choosing a result opens the same detail page or player as browsing does."
- **US-37 AC8**: "**No device ever downloads the full, unfiltered film or series list.** QA checks the network log."
- **US-38 AC4**: "Ranking: an exact title first, then titles that start with the query, then titles with a word that starts with it, then near matches. Ties go to the most recently added."
- **US-38 AC9**: "The same normalisation (ADR-0019 §7) runs in the server index and in the device's fallback search (US-37 AC5), so results don't change when the companion is down, only their coverage. …"
- **US-29 AC5** (search part): a result shows its language chips.
- **US-69 AC5**: "Under All accounts, an account that is expired, disabled or past its countdown is left out of the screens and marked "Left out of All accounts" in the chooser; it can still be chosen."
- **OD-23 item 1**: "The search of v0.2 looks in one account or in every account together, from its first day."
- **OD-23 item 2**: "A build starts only when a person opens Search, never by itself, never while something plays on that device; it stops when a film or a channel starts there."

## 3. Contracts and types
**Changed in this PR (contract):** one member of `SearchHit`, in `core/ports/companion.ts`.
```ts
interface SearchHit extends ItemSummary {
  readonly langTags: readonly LangTag[];
  /** Where the matcher puts it for this query (US-38 AC4), the smaller the better. … */
  readonly rank: number;
}
```
Two answers can't be put in US-38 AC4's order without it, and only the matcher knows it (DESIGN.md §5). Nothing makes a `SearchHit` yet, so nothing else changes. The interface `SearchService` of 03 §3.4.4 (never in `core/ports`) is replaced by the one in `core/app/search/types.ts`: L3's own, not a contract.

**Consumed as they are:** `CompanionClient.index`, `IndexStatus`, `SearchRequest`, `Account.indexRef`, `CatalogueRepository.searchCached`. "Later" on `ensure` needs nothing: `CORE-01e` settled it.

**Accepted, and made in PR 2 (#112):** a signal for `searchCached` (`core/data/api.ts`; orchestrator, 2026-12-23), with "Contract change" in that pull request's description. PR 4 is the first to call it (DESIGN.md §9).

## 4. Doc sections that apply
- `packages/core/src/app/search/DESIGN.md`: the design. Read it before any of the implementation's pull requests.
- 05 §4.10 (S14): the words of the status line. 03 §4.4: the sequence. ADR-0011 §2, §5, §6. ADR-0020 §2, §4.6, §5.
- `server/companion/src/modules/search-index/DESIGN.md` §2, §3: what the companion answers.

## 5. Files and lane
- **This PR:** `core/app/search/**` (new), one line of `core/app/index.ts`, `core/ports/companion.ts` with its type test. Docs: this brief, 02 (`ACC-14`, US-37 AC3, US-69 AC7), 03, 05 §4.10, ADR-0011, ADR-0020, `docs/adr/README.md`.
- **Must not touch:** `packages/ui`, `apps/web`, `core/data`, `core/rpc`, `server/companion`.

## 6. Dependencies, and who builds what
`US-38`, `CORE-12`, `CORE-01e`, `CORE-19a` to `CORE-19f`, `CMP-03a`, `CMP-03b` (#104, with `rank` on its hits: DESIGN.md §11): merged.

The implementation's pull requests (DESIGN.md §12):

| PR | Who | When |
|---|---|---|
| 1. The matcher says the rank | An agent of its own, because `CMP-03b` needs it | **Done** (#106) |
| 2. The fallback, with the signal's contract change | BE-1's lane (L2), an agent of its own | **Done** (#112) |
| 3. The indexes, and `/capabilities` asked again | L3, an agent of its own | In review (#117) |
| 4. The service | **What the item `CORE-16` builds** (L3) | In review (this pull request) |
| 5. The root | With `US-37` (L5) | With the screen, which can start on a fake once this is merged |

## 7. Test plan
- **Unit, in this PR:** the pure rules: the line for every mix of accounts, whose build is asked for and when, the merge, the order that keeps still, the exclusions, the host.
- **Unit, as `it.todo`:** `search.spec.test.ts`, by implementation pull request.
- **On the real companion, over HTTP (PR 3):** `server/companion/dev/account-indexes.test.ts`, with the mock provider's three accounts: three builds in turn, one refused, one stopped by a film, the companion gone in the middle.
- **The whole search, end to end without a screen (PR 4):** `server/companion/dev/search.test.ts`, on every pull request: the app's own services and the data worker's code, the real companion, three accounts, one slow and one refused, in French and in Arabic, then without the companion. In a browser, with the test build's own worker and the server's CSP, and timed: `pnpm build:test && pnpm companion:search` (`server/companion/dev/search-check.ts`).
- **Measured for the design:** Chromium 79 slowed 6 times, synthetic catalogue (DESIGN.md §9, §10).
- **Owner, on staging, with `US-37`:** open Search while a film plays on another screen (OD-23 item 2), search in two accounts, stop the companion, search again: the line says that the search is limited, and goes when it is back.

## 8. Budgets
Results ≤ 1 s after typing stops, 300 ms of them the pause. Nothing in the first download but the fallback, in the worker's file (DESIGN.md §10; 148.6 of 150 KB used). A lazy chunk ≤ 60 KB gzip. No task over 200 ms on the TV's main thread. At most 1,500 elements (`US-37`).

## 9. Privacy and safety notes
- A build sends the account's login to the companion, on the private network, once per build (OD-02 D-10). Nothing else of the search does.
- The companion never learns that two accounts belong to one household: each request names one index.
- Logs carry counts, codes and times: never the query, a title, an index ID, a host or a nickname.
- Rules most at risk: 4 (a build beside a stream), 5 (no full list on a device), 12.

## 10. Out of scope
The screen, the keyboard and the words' files (`US-37`); speech and typing with the phone (05 §4.10, the look); builds in quiet moments (after the owner's try); huge categories (`CMP-05`); recent searches; a search in the guide.

## 11. Open points
- **`CHORE-CMP-16`, before the first build on a real account:** no answer of a provider may end the companion (AM-33).
- **A build that can't be stopped:** a film starts, the answer to `ensure` is lost, and the account never had an index (DESIGN.md §4). It ends by itself, in 5 minutes at most.
- **UNVERIFIED:** the owner's TV (every figure is from a laptop slowed down); a build while a film plays (G0-14).
