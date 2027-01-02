# CMP-08: Films and series by the language they were made in, and by year

| | |
|---|---|
| Release / milestone | v0.2 (07 §6, feature 2 of OD-33) |
| Priority, size | M; L, in small pull requests (§5) |
| Lane, author | L4 companion and L3 core (BE-2); TL for the contract; L6 (FE-3) for the screens |
| Reviewer | A different agent for each; the TL for the contract |
| Design PR first? | Yes, this one: ADR-0024 §1.1 to §1.3, §2, §6.1, §9, §9.1 (AM-77) and this brief |
| Brief written by, date | BE-2, 2027-01-01; to be reviewed by the TL |
| Status | In progress (PR 1, the design: #269; PR 2, the cache, the match, the order: #270; a cut of the internet no longer ends the pass: #276; PR 3, the index files and the measure: #277; PR 4, the contract: #280; PR 5, the companion's answers: in review) |

## 1. Goal
Arabic films are where Arabic films are looked for, whatever list a provider puts them in, and one finds them by year (OD-34 point 4). The film database says it title by title; the provider's list decides only where the database doesn't know. The server goes first: it needs 20 to 26 hours of slow requests before a screen has anything to show.

## 2. Acceptance criteria
**US-74 AC1 to AC8** and **US-73 AC1 to AC5** (PRD §4, E4), not copied. As checks, each a test of its own name:

*The cache and the match (PR 2)*
- **K1** A film found by its number keeps, from one request: genres, year, rating, votes, original language, two countries, TMDB's number, IMDb's. A series too.
- **K2** A film found by its name keeps what the search says. Only when that leaves the group or the region open (Arabic, or no language) is it asked a second time, by its TMDB number.
- **K3** `answers.bin` of the release before: what was found serves at once and is asked once more; a "nothing" by name isn't asked again; a "nothing" by number is. Nothing is copied from it: it is read beside the new file, for what that one doesn't have yet. It stays byte for byte as it was while none of its records is 180 days old, and goes with its last one.
- **K4** No record of either file is older than 180 days after a night, whatever the key's state; taking the key away deletes both files.
- **K5** A number that isn't confirmed (another title, a year two away, a 404) leads to a search by name when the title has a year, by the same rule as without a number. The two answers are remembered apart, so a second copy without a number costs nothing.
- **K6** With a number, a year one beside the title's is accepted, and then only when the whole titles are the same: `Gala Night 2023` isn't `Gala Night 2024`, nor when this one is `Gala Night` in French. *(From the review of PR 2, done in PR 3.)* What PR 2 kept by its wider rule is found by the year that is in the file, serves meanwhile, and is asked once more, one request each: TMDB's titles aren't kept, so the year says which ones are in doubt and not which ones are wrong. Nothing else is asked again.
- **K7** The order: the title's own year is 2020 or later (films and series together, newest added first); then a number that isn't confirmed; then the rest, newest added first; at night only, what was asked 150 days ago. A pass that is stopped goes on where it was. The log counts the answers of each step, and those that said something, so that the order can be judged.

*The index (PR 3)*
- **K8** `originOf`: each language of ADR-0024's table gives its one group; the regions, two regions, the Gulf beside another, a country outside the Arab world, no country, no language.
- **K9** The fallback: the tags and words of the lists; a subtitled, a dubbed and a "foreign" list never give Arabic, and with subtitles nor French; two lists give two groups; no list says one: the title's own mark; nothing said gives none. **Dubbed and subtitled in French, English and Arabic, in every form, before the language or after it, with every separator that the name rules know;** and every people of the table, masculine, feminine and plural, with its accents and without. *(From the review of PR 3.)*
- **K10** The year: the title's own, then TMDB's, then the list's.
- **K11** The score: under 50 votes none; the weight; a concert and a documentary none; a film whose genres are drama and music has one.
- **K12** A file from before gets its two lists at the first stretch, without a build; a companion of before opens the new file, answers as it did, and keeps the lists when it writes the file again.
- **K13** A fact is asked again from day 150 on, at night, **and stays in the files until day 170,** its group and its score with it: the nights that ask again must not come with an empty Top 500. Then the title has the fallback. So that none is in a file for 180 days, a file with TMDB's facts is written again after 8 days (29 until then), and removed when that hasn't worked for 10. *(The orchestrator's decision, from the review of PR 3.)*
- **K14** The measure prints, by kind, how many titles are in each group, region and year or decade, TMDB's and the lists' apart; and, to judge the rules by, the Arabic titles that a Gulf country beside another Arab one took out of Khaliji, and those of an Arab country beside one outside the table of regions; and how many numbers were confirmed with the year beside, and how many of these are to be asked once more (K6). No title, list, account or host; a number under 10 is `<10`, others to the ten.

## 3. Contracts and types
**The requests** (TMDB's API version 3; its public documentation, read on 2027-01-01). Those of `CMP-06` §3, with these fields more:

| When | Request | Read besides |
|---|---|---|
| A film's number | `GET /3/movie/{id}?append_to_response=translations` | `original_language`, `origin_country[]`, `production_countries[].iso_3166_1`, `id`, `imdb_id` |
| A series' number | `GET /3/tv/{id}?append_to_response=translations,external_ids` | The same, but `external_ids.imdb_id` |
| A film's name | `GET /3/search/movie?…` | `id`, `original_language`. It has no country |
| … found, and Arabic or of no language | `GET /3/movie/{id}` | As with its number |
| A series' name | `GET /3/search/tv?…` | `id`, `original_language`, `origin_country[]` |

**`titles.bin`** (`SALTMDB2`), beside `answers.bin`: the same header of 16 bytes (format, count, CRC-32), then 32 bytes a record, the smallest byte first:

| At | Bytes | What |
|---|---|---|
| 0 | 8 | A hash of the question, the same as `CMP-06`'s |
| 8 | 2 | The day, since 1970 |
| 10 | 2 | Genres, a bit each |
| 12 | 1 | 1 found; 2 nothing sure; 3 found by its number, of the year beside, by the rule of PR 3 (PR 2 reads it as "nothing sure") |
| 13 | 1 | The year, since 1899 |
| 14 | 2 | The rating, in thousandths, as TMDB gives it |
| 16 | 2 | Votes, 65,535 at most |
| 18 | 2 | The original language, two letters |
| 20 | 4 | Two countries, two letters each: Arab ones first, a Gulf one after the others |
| 24 | 4 | TMDB's number |
| 28 | 4 | IMDb's number, without its `tt`; 0: not known, as for a film found by its name that isn't Arabic |

**The index file** (`search-index/DESIGN.md` §5), format 2: two optional lists, **not** in `FACT_LISTS`, so that a file without them is whole. `origins`, 2 bytes: bits 0 to 7 the groups (`ar fr en turkish asian indian spanish other`), bits 8 to 12 the regions (`egypt tunisia gulf levant`, another Arab country). `scores`, 2 bytes, hundredths. `tmdbFilled` gets two marks: 8, the origin is TMDB's; 16, the score is.

**For the screens, frozen by PR 4** (`core/ports/companion.ts`, `core/domain/smart`, their schemas; 03 §3.4.8 has the whole):
```ts
type TitleOrigin = OriginGroup | 'unsaid';                       // domain/salon
interface SmartWhere { /* … */ origins?: TitleOrigin[]; regions?: ArabRegion[]; undated?: true }
interface TitlesRequest { /* … */ order?: 'top' }                // the best first, only those with a score
interface TitlesPage { /* … */ scores?: number[]; filledAt?: number } // with 'top': joins several accounts' pages, never kept
// POST /api/v1/index/<indexId>/shelves: the whole rail of one kind, in one answer
interface ShelvesRequest { kind; where: Pick<SmartWhere, 'ratingMin' | 'languages' | 'genres'>; excludeCategoryIds; includeAdultItems; countMarkedAdult?: true }
interface Shelf { origin: TitleOrigin; region?: ArabRegion; years: Record<string, number>; undated?: number; scored?: number }
interface Shelves { isSorted: boolean; builtAt: number; filledAt?: number; shelves: Shelf[]; languages: Partial<Record<SmartLanguage, number>>; markedAdult?: number }
// ServerCapabilities.features.titleOrigins: false when a companion doesn't say it
```
- **S1** Each number of a `Shelf` is the `total` of the request for titles that opens its entry. What would be 0 isn't there. Each of `languages` is the `total` of the same request with `languages: [that one]` in place of `where.languages`.
- **S2** An index that isn't sorted answers by the names of its lists. **S3** The mock's answers hold S1 and S2 (`app/salon/shelves.spec.test.ts`); the server's do too, against 400 invented titles and every entry of their rail (`search-index/shelves.test.ts`, S5).
- Three changes to what PR 1 proposed: `unsaid` and `undated`, without which the entries "Language not said" and "Year not known" couldn't be opened; no end at 500 on the server, since an index counts copies; `languages`, `scored` and `markedAdult`, for the other entries of the rail without a second question.

## 4. Doc sections that apply
ADR-0024 §1.1 to §1.3, §6.1, §9, §9.1; `CMP-06` §3, §5; `server/companion/src/modules/search-index/DESIGN.md` §5, §7; ADR-0011 decision 6.

## 5. The pull requests
| PR | What | Lane | Waits for |
|---|---|---|---|
| **1** | This design | BE-2 | Nothing |
| **2** | **The cache, the match, the order of the pass:** K1 to K7. The pass asks about every film and series. Useful alone: once it is on the server, the long pass starts; the files get what they get today, for more titles | L4, BE-2 | Nothing (stands on 1) |
| **3** | **The index files and the measure:** `core/domain/salon/origins.ts` (the tables, pure), the two lists, K8 to K14. Then the orchestrator counts, and the tables are corrected before a screen shows them | L3, L4, BE-2 | 2 |
| 4 | The contract above, and the mock's answers. The count may still change the tables, not the types | BE-2 on the TL's behalf; the orchestrator reviews | 3 |
| 5 | The companion's two routes, `titleOrigins: true`, the benchmark | L4 | 4 |
| 6 | The device's service: entries, filters, the Top 500 over several accounts, the rail of today when `isSorted` is false | L3 | 4 |
| 7 | 05's rules for this rail with pictures: 05 §4.7.1. Then the screens, the TV first: [`UI-22`](UI-22.md) | L6, L5 | 6 |

## 6. Dependencies
`CMP-06` (merged), the key on the home server (there since 2026-12-25). No new dependency, no change of the firewall or of the server's files: `salon-tmdb-key --remove` and the backup's exceptions work on the whole folder.

## 7. Files
PR 2: `server/companion/src/modules/tmdb/`, `search-index/fill-file.ts`, `bench/film-*`. PR 3: `packages/core/src/domain/salon/origins*`, `search-index/`, `bench/tmdb-share*`, `infra/runbook/v0.2/M1-tmdb-share.sh` (one file more that the measure may read; L1 is told). Not touched: `packages/ui`, `platform-android`, `apps/`.

## 8. Test plan
Vitest with the mock TMDB and **invented titles and countries' answers only**: TMDB's data is never given to an agent (ADR-0024 §9). `cache.test.ts` keeps a file written by the format before, as bytes. On the build container: `pnpm companion:films` with 400,000 answers in the cache.

## 9. Budgets
| What | Limit | Today |
|---|---|---|
| The companion with a stretch and a person searching | 300 MB (ADR-0011) | 180 MB with 133,647 answers kept. *Measured* with 400,000 in the new file and 132,390 in the old one: 186 MB (PR 2), 212 (PR 3); 231 in the build that follows |
| A page; a search, beside a stretch | P95 100 ms; 200 ms | 2; 10. *Measured:* 12 and 32 on a busy machine (PR 2), 2 and 10 (PR 3) |
| A rail, or a page of one of its entries | P95 100 ms, 50 KB (ADR-0011 §2) | *Measured* in five accounts (PR 5): a rail 36 ms, 74 with the largest account's sizes; a page 12 and 29 |
| The indexes that stay open | 100 MB above idle (ADR-0011 §6) | *Measured:* 78 MB, 86 with the largest account's sizes. The two lists are 4 bytes a title; they may hold 50 MB as the companion counts them, 48 until PR 5 (AM-80) |
| `titles.bin` | 64 MB, else it is refused | 14.2 MB with 400,000 answers |
| Requests | one at a time, 4 a second, none during a build | the same |

## 10. Privacy and safety
As `CMP-06` §7: a title, its year or a number leaves the house, no account, no provider. The log has counts only. Nothing of TMDB's goes to a device but the order of the Top 500, in memory.

## 11. Open questions
- The tables of ADR-0024 §1.1 (Urdu and Bengali under Indian, Jordan and Palestine in no region) and the weight of §1.3: **the owner**, once the measure has counted.
- IMDb's ratings in place of TMDB's (ADR-0024 §9.1): **the owner**. Not recommended.
- How many of the unconfirmed numbers the search by name finds, and how long the pass really takes: UNVERIFIED until it has run.

- Should `AR | DUBBED` give a title the tag `dub-ar`? Today the rules for languages know `AR DUBBED`, without the bar, and read this one as `ar`. Since PR 3 such a list doesn't say "Arabic" for the origin: a title in it that TMDB doesn't know stands under "Language not said", and not under "Dubbed into Arabic" either. ADR-0019 §1 has no reason against it. Not done here: those rules are of every index and every list on a device, and a new version of them has each catalogue built again. **A follow-up for the language rules, the tech lead's to place.**

## 12. Out of scope
Correcting a wrong match by hand (07 §6.2 row 3); the cast (the next feature, with its own request); a film's page; Live TV.
