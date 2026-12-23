# ADR-0011: Whole-catalogue search index (and the companion memory budget)

- **Status:** Accepted (2026-12-07). Ships in v0.2. **This ADR holds the only companion memory budget table** (decision 6); other documents reference it instead of repeating numbers.
- **Related:** PRD D3, US-26 AC4, US-37, US-38, `SRCH-01`–`SRCH-04`, `SRCH-10`, `SRV-07`, §5.1 (server budgets); research §2.9; architecture §2.4, §4.4, §5.5; ADR-0002, ADR-0004, ADR-0010, ADR-0016, ADR-0019; CTO C-1, M-2, m-10, m-11

## Context
- Searching the whole catalogue (71,234 films, 8,573 series, the live channels) arrives with the companion in **v0.2** (OD-03).
- No device may download the unfiltered lists (24 MB plus 6.5 MB of JSON). A weak TV could be killed by the memory needed to parse them.
- The PRD wants results within **≤ 1 s P90** of the user stopping typing, forgiving matching (accents, word prefixes, one typo in words of 5 letters or more), and a specific ranking. **Arabic-aware matching (`SRCH-10`) ships with search** (OD-01).
- When the server can't help, search falls back to the categories already cached on the device, and the UI says so.
- Credentials are held on the server **in memory only**, for the duration of a build (OD-02 D-10).
- Trial accounts are replaced often (context §1). Keying the index by username means a fresh 24 MB download and a full build for every new trial (CTO m-10).
- The earlier budget (300 MB build + 3 × 150 MB resident in a 1 GB CT) didn't fit any of the `MemoryMax` values in the other documents (CTO C-1, M-2). The CT now hosts a production and a staging instance (CTO B-1).
- With a synchronous `JSON.parse` of 24 MB on the companion's main thread, the API (handoff polls, search) would stall for a second or more per build (UNVERIFIED estimate).

## Decision
1. **The companion builds an index on demand** (`POST /api/v1/index/builds` with the source configuration and credentials):
   - **Index identity (CTO m-10):**
     - The server first fetches the three category lists (small) and computes a **catalogue fingerprint**: a hash of the sorted `(kind, categoryId, name)` triples.
     - **If G0-9 passes** (the same stream IDs across two accounts on one panel): `indexId` = HMAC (server secret) of `sourceKey + fingerprint`. A replacement trial account on the same panel with the same package reuses the existing index, with no full-list download.
     - **If G0-9 fails, and until it is measured:** `indexId` = HMAC of `sourceKey + username` (the original rule). It needs no request, so the first answer has the ID (amendment of 2026-12-23, `CMP-03a`).
     - Either way the device stores only the `indexId`, and the HMAC is computed on the server because devices have no `crypto.subtle`. Exclusions and the adult flag are never part of the index; they travel with each search request.
   - If an index with that `indexId` is less than 6 h old, the server returns `ready` without rebuilding.
   - Otherwise it fetches the full live, film and series lists **one after another**, using the shared `core/sources/xtream` adapter with `role: 'server'`.
   - **The build runs in a `worker_threads` worker** with `resourceLimits` of 150 MB for the old generation and 24 MB for the young one, set from the budget below. (The units' `--max-old-space-size` overrides that limit unless the companion clears it: amendment of 2026-12-23.) The main thread keeps serving the API. If the worker runs out of memory, only that build fails (`state: failed`). One case gets past that limit: a list of millions of tiny values can end the whole companion, which starts again and lets that account rest for 5 minutes (AM-33).
   - It normalises and cleans the titles with `core/domain`, computes each row's search tokens with `core/search` (using the Arabic-aware normaliser of ADR-0019 §7 from `core/domain/text`) and the category language tags, writes a compact file (`<indexId>.rows`: a header, the matcher's prepared rows and the items in blocks; **no credentials**, and `source.invalid` in place of the provider's host) and **drops the credentials**.
   - One build at a time per instance: a second device that asks for the same index joins the build, and another account gets 503 and asks again. A device can cancel a build. Index files are deleted after 30 days without use.
2. **Search:** `POST /api/v1/index/<indexId>/search` with:
   - the query
   - the kinds to search
   - `excludeCategoryIds`, computed on the device from the same visibility rules the lists use (content languages, user overrides, adult; ADR-0019 §2)
   - `includeAdultItems`
   - `limitPerKind` (50 at most)

   It returns grouped results in under 200 ms on the server and under 50 KB. Each result has its **rank**, so that a device can put the answers of several accounts in one order (amendment of 2026-12-23, `CORE-16`).

   **One request searches one index.** A device with several accounts sends a request for each, all at once; the server answers them one after another (amendment of 2026-12-23, `CMP-03b`).
3. **One matcher everywhere.** `core/search` holds the matching and the ranking from US-38 AC4. It normalises text with the Arabic-aware normaliser (`SRCH-10`, ADR-0019 §7), which lives in `core/domain/text` because the category classifier uses it too. **Both** the server and the device's fallback search in the data worker run this same code, so results are consistent.
4. **The algorithm is a linear scan** over pre-normalised rows (tokens computed once at build time). Measured on the `QA-04` catalogue (85,807 rows; `US-38`): P95 11 to 14 ms as generated, and 34 to 133 ms with two tags on every row and 95,000 distinct words, more than a real catalogue should have, on machines busy with other work; 30 to 80 bytes a row in memory. CT 110 itself is measured by `CMP-04`. If server P95 exceeds 200 ms, switch to a prefix map of tokens behind the same `SearchEngine` function. The API doesn't change.
5. **The device decides when to build.** When the search screen opens, or the account becomes active and the device is idle, it builds if there's no `indexId` or the index is more than 24 h old. **At first only when the search screen opens**, and never while something plays on that device (amendment of 2026-12-23, `CORE-16`). While a build runs, search covers the cached categories and the UI says "Full search ready in about a minute". If the companion can't be reached, it says "Searching only categories you've opened". With several accounts, one after another, the account in use first, and one line for all of them (05 §4.10).
6. **The companion memory budget (the one table; CTO M-2):**

   | Item | Budget | How it's held |
   |---|---|---|
   | Companion idle (one instance, no index loaded) | **≤ 100 MB** RSS | Measured by the CI benchmark; reported by `/api/v1/health` |
   | Index build peak (whole process during one build, raw JSON included, no resident index) | **≤ 300 MB** RSS | Build in a `worker_threads` worker with a heap limit; the CI benchmark fails above it |
   | Resident indexes | **≤ 100 MB together,** above idle, per instance. Other indexes reload from their rows file on disk (target < 1 s). | The one unused for longest goes first, once they hold 48 MB as the companion counts them; the CI benchmark fills that and searches them all |
   | Production instance `salon-companion@prod` | `MemoryMax=640M`, `--max-old-space-size=512` | Worst case: build peak 300 + the resident indexes 100 = 400 MB |
   | Staging instance `salon-companion@staging` | `MemoryMax=384M`, `--max-old-space-size=256`, **QA account only** | It drops its resident indexes before a build starts and keeps one at most while it runs, so the worst case is the 300 MB build peak |
   | CT 110 `salon` | **1536 MB, 2 cores** (`cpuunits` 200 unchanged) | Caddy, tailscaled, both instances and the OS fit with headroom (infrastructure §1.3) |

   - **Measured early, in CI.** As soon as the index builder exists (start of v0.2, before the search UI), a CI benchmark runs the real build code, in its worker thread, against the `QA-04` generated catalogue served by the mock provider: 71,234 films and 8,573 series plus live channels (about 31 MB of JSON, with Arabic and mixed-script names). It samples RSS every 50 ms and **fails** if idle > 100 MB, the build peak > 300 MB, the resident indexes > 100 MB, a reload from the rows file > 1 s, or the search's two limits of decision 2 are passed (P95 of a hundred searches in French, English and Arabic; the largest answer). It runs nightly and on every PR that touches `server/companion`, `core/search`, `core/domain/text` or `core/sources`.
   - `CMP-04` on CT 110 then only confirms the result with the real catalogue. If plain `JSON.parse` breaks the build budget, switch to a streaming JSON parser (measured by `QA-15`: amendment of 2026-12-23).
7. **Paged category endpoint for huge categories (CTO m-11):** `GET /api/v1/index/<indexId>/categories/<kind>/<categoryId>/items?offset=&limit=` returns `ItemSummary` pages (at most 500 per page) built from the rows. A device whose `listItems` hit `CATEGORY_TOO_LARGE` (ADR-0004 §7) reads the category through this endpoint instead, wrapped as a `SourceProvider` decorator. The index also records each category's item count, so the client can show the size before opening.

## Consequences
- **Positive:**
  - Every device searches the whole catalogue with sub-second answers and tiny responses.
  - No 24 MB download on any TV; huge categories become openable on TVs.
  - Identical matching, including Arabic, on the server and on the device.
  - The API stays responsive during builds.
  - A replacement trial account usually reuses the index (if G0-9 passes).
  - One memory table, checked by CI before the feature is built on top of it.
- **Negative:**
  - Credentials pass through the server's memory during a build (OD-02 D-10, accepted).
  - The first search on a new panel or package waits about 1–2 minutes for full results.
  - The server fetches the full lists from the home's IP address, at most once every 6 h per index (risk AR7). Whether these API calls disturb a stream playing on a TV at the same time is checked in G0a (GA-11).
  - The first search in an account whose index isn't resident also opens its file: 30 to 120 ms measured, 1 s at most.
- **Follow-up:**
  - Later nightly rebuilds (`PERF-06`) and "recently added" (`HOME-03`) reuse the same index, once the vault is approved.
  - `GZ-03` records G0-9 and the largest category per kind; the TL then fixes the `indexId` rule and the device thresholds.

## Alternatives considered
- **An index built on the device** (`SRCH-04`): rejected. It needs the full lists, which is exactly what a TV can't afford.
- **SQLite FTS5 on the server:** good for prefixes, but it doesn't tolerate typos natively and would duplicate the ranking rules outside `core/search`. Kept in reserve.
- **A search library (MiniSearch or similar):** a valid swap-in behind the same function if the linear scan proves too slow. It isn't needed at this size.
- **Keying the index by a hash computed on the device:** impossible without `crypto.subtle`. A non-cryptographic hash would allow guessing.
- **Three resident indexes:** rejected (CTO M-2). It doesn't fit next to a staging instance, and reloading a compact rows file is cheap. That was with 150 MB each; they take 5 to 9 now, and decision 6 counts the MB instead (`CMP-03b`).
- **One request that names several indexes** (`CMP-03b`): not needed. It would save a few milliseconds of HTTP on the home network and hold back the first account's results until the last one's are there, and the contract has one `indexId`.
- **Building on the companion's main thread:** rejected. It stalls handoff polls and searches.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted; ships in v0.2. Decision 6 replaced by the single memory budget table (idle ≤ 100 MB, build peak ≤ 300 MB, at most 1 resident index of ≤ 100 MB, prod `MemoryMax=640M`/heap 512, staging `MemoryMax=384M`/heap 256, CT 110 1536 MB / 2 cores), builds in `worker_threads`, and a CI benchmark on the generated 71k + 8.5k catalogue that fails above budget. Index identity uses host + catalogue fingerprint if G0-9 passes. New decision 7: paged category endpoint for huge categories. Arabic-aware matching ships with search. | CTO C-1, M-2, m-10, m-11; OD-01; OD-02 D-4; OD-03; ADR-0019 |
| 2026-12-08 | Decision 3 and the build step of decision 1: the Arabic-aware normaliser lives in `core/domain/text` (ADR-0019 §7, AM-21); `core/search` keeps the matching and the ranking and imports it. The decision 6 benchmark also runs on PRs that touch `core/domain/text`. | AM-21; ADR-0019 |
| 2026-12-23 | Decision 4: the estimate is replaced by what `US-38` measured on the laptop and in the build container. No prefix map is needed. The prepared rows hold every word of an item's raw name (PRD US-29 AC5) in two parts: the title without its tags, which gives the rank, and the other words with the year, which alone reach only the last rank. | US-38; PRD US-29 AC5; docs/briefs/US-38.md §6, §7 |
| 2026-12-23 | **Measured, no decision changed** (stub build, generated catalogue). Plain `JSON.parse` fits the 300 MB build peak when the worker has `maxOldGenerationSizeMb` 150 and `maxYoungGenerationSizeMb` 24: 219–275 MB on three machines. With no limits of its own it peaks at 302–341 MB. It took 129,000 titles; at 144,000 the worker ran out of memory. A streaming parser peaked at about 155 MB. Node's `--max-old-space-size`, which both units set, overrides a worker's `maxOldGenerationSizeMb`: decision 1's "only that build fails" needs the flag cleared before the worker starts. Figures: `docs/briefs/QA-15.md` §8. | `QA-15` |
| 2026-12-23 | **Decision 1 made exact; no decision reversed.** The identity until G0-9 is measured (host and user name); what a second caller gets, and a cancel; the file's format. **Why not one JSON row per title:** with the real matcher and the items as objects, a resident index took 109–140 MB, above decision 6's 100 MB. With the matcher's rows stored as it uses them and the items kept in compressed blocks it takes 20–35 MB and reloads in 36–51 ms; the build peaks at 234–252 MB, and `JSON.parse` stays. "At most 1 resident" stands: a search in every account at once (07 §6.2 row 4) needs an amendment of decision 6, and now has the room for it. Design: `server/companion/src/modules/search-index/DESIGN.md`. | `CMP-03a`; OD-14, OD-15; AM-31 |
| 2026-12-23 | **The contract for decision 1's builds; no decision changed.** `IndexStatus` gains `step` (what a build is doing) and `error` (why it failed; absent when a device stopped it), and `CompanionClient.index` gains `cancel`. An index can be searched whenever `builtAt` is there. | `CORE-01e`; docs/briefs/CMP-03a.md §3; AM-32 |
| 2026-12-23 | **Decision 1's "never the process" was too strong; a worker stays, until the TL decides.** Measured on the real build: a worker out of memory fails that build alone for every list of titles we made, up to the guard's 100 MB. It is not so for a list of millions of tiny values, which only a broken or a hostile panel sends: `JSON.parse` takes that memory outside the worker's limit. Of `[[],[],…`, 10 MB failed the build alone and 15 MB ended the process; of `[{"a":1},…`, 60 MB took it to 673 MB, above both `MemoryMax`, and 90 MB ended it. systemd starts it again and the finished files stay; a phone's transfer to a TV is lost. An index whose build ended the process rests for 5 minutes after the start. **Open, before `CORE-16`:** a child process instead of the worker would hold it, for about 40 MB more (inferred). **Decision 6, measured on the real build in the companion:** peak 216–238 MB (`QA-04`) and 244–278 (the largest account's sizes), resident 20–33 MB, reload 17–112 ms; no limit changes. | `CMP-03a` (PRs #98, #100); `server/companion/src/modules/search-index/DESIGN.md` §6, §7; AM-33 |
| 2026-12-23 | **One search over several accounts** (OD-23). Decision 2: a result carries its `rank`, the matcher's place for it, because nothing else puts the answers of two accounts in US-38 AC4's order. One request per account, each naming one index: the companion never learns which accounts belong together, and the device merges. Decision 5: a build is asked for only while Search is open, until the owner has tried one beside a film; the accounts one after another; cancelled when something plays on that device. **Decision 6 has to change with `CMP-03b`**, not here: five accounts search at once, and one resident index makes each search load the others again. Proposed: 100 MB for all the resident indexes together, the least recently searched out first (one takes 20 to 33 MB). | OD-23; `CORE-16`; `packages/core/src/app/search/DESIGN.md`; AM-34 |
| 2026-12-23 | **Decision 6: the resident indexes share one budget, instead of "at most 1".** A household searches all its accounts at once (OD-14, OD-15, OD-23 item 1), and with one resident index every search in five accounts would open five files. **≤ 100 MB together above idle,** the longest unused dropped first. Measured with as many as the companion keeps, all in use: 67–80 MB, for 5 indexes of the largest account's size (81,262 titles) or 9 of `QA-04`'s. The household's five accounts have about 168,000 titles together, two such indexes. Five accounts asked at once: P95 44–76 ms for all five answers, 310–357 while the machine was busy with other builds. Staging still drops them before a build and keeps one at most while it runs: peak 241–296 MB with five accounts searched without a pause. **Decision 2: one request, one index;** the limits of a query (100 characters, 16 words) and of an answer (50 KB: each kind loses its last titles). No reload was above 0.6 s, on a busy machine. Figures: `server/companion/src/modules/search-index/DESIGN.md` §12. | `CMP-03b`; OD-23 item 1; AM-36 |
