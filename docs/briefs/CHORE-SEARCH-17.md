# CHORE-SEARCH-17: What the reviews of the search left

| | |
|---|---|
| Release / milestone | v0.2 V2.2, before a first index is built on a real account |
| Priority, size | E; S |
| Lane, author | L2 and L4; BE-1. Listed edits in L3: `core/search`, `core/app/search`, tests of `core/app/companion` |
| Reviewer | A different agent (BE-2 knows `core/search`) |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-24, from the reviews of #104, #108, #116, #117 and #118 |
| Status | In review (PR #128) |

## 1. Goal
The search is built and nothing uses it yet. Its reviews left six small faults, none of which blocked. They go before the first index of a real account: one could keep a device busy for minutes, one could make a household download a whole catalogue again for a mistake of ours.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-24)
Each in a commit of its own, with its test.
1. The time of `searchRowOf` and of `readCategoryIds` grows with the length, not with its square. Every title of the synthetic catalogue keeps exactly the same row, and US-38's benchmark isn't slower.
2. An index file's header says which rules made its titles and its language tags. One made with others counts as out of date, as an old one does: it still answers while the next build runs, and no build starts by itself. A file without the field, as staging has, is an old one, never a broken one.
3. A wrong position given by our own code no longer deletes a healthy file. What tells the two apart is decided, with the reason (`DESIGN.md` §5).
4. The two `SEARCH_LIMITS` can't say different things.
5. What #117 and #118 left: an index that is already there is seen at once after a film; three missing tests; comments; the range measured in `core/app/search/DESIGN.md` §10.
6. A worker that runs out of memory while it reads the categories says so.

## 3. Contracts and types
None changed. The header of the index file gains an optional `rules`; the format stays 1. `PlannedBuild` (L3's own type) gains an optional `restsUntil`.

## 4. Doc sections that apply
`server/companion/src/modules/search-index/DESIGN.md` §3, §5, §6; `core/app/search/DESIGN.md` §2, §4, §10; ADR-0011 §1; 03 §5.5; PRD US-37 AC3, AC4.

## 5. Files and lane
- **Writes:** `core/search/words.ts`, `core/sources/xtream/lists.ts`, `server/companion/src/modules/search-index/`, `core/app/search/{builds,coverage,limits,search-service,types}.ts`, their tests and design files.
- **Must not touch:** the frozen contracts; the files of `CORE-20` (#123) and `CHORE-SIZE-17` (#122).

## 6. Dependencies
#104, #108, #116, #117, #118: merged.

## 7. Test plan
- **Unit:** each criterion; for 1, the old rule written out in the test and compared on the synthetic catalogue, and a name and a category list of a size that the old code took minutes for.
- **On the real worker and routes:** a file without `rules` answers, and a request for a build starts one.
- **By hand, before and after:** `pnpm companion:memory`, both catalogues; `bench:search`.

## 8. Budgets
The companion's memory stays within ADR-0011 §6. First-download JS: a few bytes (`words.ts` and `lists.ts` are in the data worker).

## 9. Privacy and safety notes
Rules 4, 12, 13. No new kind of request. After a build was stopped, `ensure` goes once more to the companion, with the login as always, only while Search is open and nothing plays; the provider is asked nothing for it.

## 10. Out of scope
The screen and the root (`US-37`), the first index on a real account (`CMP-04`).

## 11. Open points
- **PO:** US-37 AC4 says "at most once every 6 hours per account". After a release that changes the title rules, a build asked for within these 6 hours starts all the same, once.
