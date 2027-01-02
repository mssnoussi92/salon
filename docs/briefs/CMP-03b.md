# CMP-03b: The search endpoint

| | |
|---|---|
| Release / milestone | v0.2 V2.2 (07 §5 row 11) |
| Priority, size | M; M |
| Lane, author | L4 Companion; BE-1, with listed edits in L3 (`core/schemas`) and L1 (one step's name in `companion-memory.yml`) |
| Reviewer | The TL (07 DL-5; the amendment AM-36); BE-2 for `core/schemas` |
| Design PR first? | no: the design is `CMP-03a`'s [`DESIGN.md`](../../server/companion/src/modules/search-index/DESIGN.md), which gains §12 |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-23, from 07 §5 row 11, ADR-0011, 03 §4.4 and US-37; review: TL |
| Status | Done (PR #104) |

## 1. Goal
A device asks the companion for the titles that a few letters find in an account's whole catalogue, and gets at most 50 channels, films and series in a few milliseconds. The indexes of all the household's accounts stay in memory together, so that `CORE-16` and the Search screen can search every account at once. `features.searchIndex` turns true. No screen changes yet.

## 2. Acceptance criteria (copied)
- **07 §5 row 11:** "Search endpoint: exclusions from the visibility function, the adult flag, 50 results per kind, ≤ 200 ms P95, ≤ 50 KB. **Several accounts' indexes stay in memory together, within one budget in MB** (an amendment of ADR-0011 §6 in this item […]). "One resident index" also stands in the PRD (§5.1, Memory) and in 03 (§2.4's diagram and §5.5): this item corrects them."
- **US-37 AC1:** "Results are grouped into Channels, Films and Series, **up to 50 of each**." **AC4:** "It's deleted after 30 days without use." **AC6:** "Categories hidden by the language choices (US-63) and adult categories (`PAR-02`) are left out of the results."
- **US-38 AC1 to AC9:** the matcher's, which is `core/search`'s and unchanged. **US-29 AC5:** "Search finds titles by both the raw name and the clean name."
- **From the task:** a title in two categories is one result, visible if one of its categories is. Every string of a request is bounded, and a hostile query doesn't cost seconds. A request for five accounts one after another doesn't load an index again each time. An index whose build runs, failed or was stopped is searchable while `builtAt` is there; 404 when there is none. A file replaced while it is resident: the next search uses the new one. The log holds neither the query nor a title. The benchmark uses the real route, on both of its catalogues, with a hundred searches in French, English and Arabic.

## 3. Contracts and types
**Frozen, used as is:** `SearchRequest`, `SearchHit`, `SearchResults`, `ServerCapabilities`. **New, L3's own:** `SearchRequestSchema`, `SearchResultsSchema` and `SEARCH_LIMITS` in `core/schemas`, checked against the port's types in both directions.

`POST /api/v1/index/:indexId/search`, a body of 64 KB at most, 600 a minute from one device (1,800 since `CMP-08`, 2027-01-02: about twenty accounts, `DESIGN.md` §12):
```json
{ "q": "phare", "kinds": ["live", "movie", "series"], "excludeCategoryIds": { "movie": ["12"] }, "includeAdultItems": false, "limitPerKind": 50 }
```
| Answer | When |
|---|---|
| 200 `{ "scope": "full", "groups": { "live": [], "movie": [{ …ItemSummary, "langTags": ["fr"], "rank": 2 }], "series": [] } }` | The index has a finished file, whatever its state. Each kind asked for has its list |
| 404 `not-found` | No file, or none that can be read: ask for a build |
| 400 `invalid-body` with the fields' names | `q` above 100 characters, `limitPerKind` outside 1 to 50, a wrong kind or category ID |
| 413, 429 | A body above 64 KB; more than 600 a minute (1,800 since `CMP-08`) |

Words after the 16th are left out, not refused. `rank` is the matcher's (`SearchHit.rank`, #102). No contract change needed.

## 4. Doc sections that apply
ADR-0011 §2, §4, §6; ADR-0019 §2, §5; OD-23 item 1; 03 §4.4, §6.7, §7.5; `DESIGN.md` §2, §5, §10, §12.

## 5. Files and lane
- **Writes:** `server/companion/src/modules/search-index/**` (new: `residents.ts`, `search.ts`), `src/main.ts` (one flag of V8), `bench/**` (`resident.ts` goes), `README.md`.
- **Listed edits:** `core/schemas` (L3); a comment in `core/app/companion/index-calls.ts` (L3); a step's name in `.github/workflows/companion-memory.yml` (L1); ADR-0011 with its row AM-36, 03 §2.4, §4.4, §5.5, §6.7, 04 §6.8, PRD §5.1 (Memory).

## 6. Dependencies
`CMP-03a` (merged: #91, #92, #93, #98, #100), `US-38` (the matcher) and `CORE-16`'s first two pull requests (#106, the matcher's rank; #102, the contract). Gate 0: none.

## 7. Test plan
- **Unit:** the two schemas; `residents.test.ts` (R1 to R10: which indexes stay, one request at a time, a new build, a damaged file); `search.test.ts` (S1 to S7 and S17: tags, two categories, exclusions, the size of an answer, the rank), on real files.
- **The route** (`module.test.ts`, S8 to S16): `inject()` on real builds: each state, 400, 404, 413, 429, the 30 days, the log, the health counts, staging and production.
- **The benchmark** (`pnpm companion:memory`, and `--large-account`), over the API alone.

## 8. Budgets
ADR-0011 §2 and §6, measured on the build container, six runs of each catalogue (`DESIGN.md` §12): search P95 **10 to 119 ms** of 200, the largest answer **42 KB** of 50, the resident indexes **67 to 80 MB** of 100 together, reload **29 to 270 ms** of 1,000, idle **66 to 67 MB** of 100, build peak **215 to 256 MB** of 300 alone and **241 to 296** with five accounts searched without a pause. The web app imports `core/schemas`: `pnpm build:check` has its sizes.

## 9. Privacy and safety notes
Rules 1, 2, 12, 13. The query is personal: it is in no log line, no file and no error, and neither is a title. The hidden categories travel with each request and are not kept. An answer holds no login and `source.invalid` in place of the provider's host.

## 10. Out of scope
What a device does with it (`CORE-16`: when it asks, `createIndexCalls.search`, the host put back, the fallback); the Search screen (US-37); pages of a category (`CMP-05`); one card per title across accounts; the child process of AM-33.

## 11. Open points
1. **TL:** AM-36, the budget of the resident indexes. It is counted (48 MB) and measured (100 MB for the process); `DESIGN.md` §12 says why the two differ.
2. **BE-2, with `CORE-16`:** a search field needs `maxLength` 100 (`SEARCH_LIMITS.letters`), or a longer query gets 400.
3. **UNVERIFIED:** all figures on CT 110 and with a real catalogue (`CMP-04`). A panel that repeats a title once per category, instead of listing its categories: the reader keeps the first one only, so the title would be found under that category alone.
