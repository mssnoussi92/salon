# CMP-08: Films and series by the language they were made in, and by year

| | |
|---|---|
| Release / milestone | v0.2 (07 §6, feature 2 of OD-33) |
| Priority, size | M; L, in small pull requests (§5) |
| Lane, author | L4 companion and L3 core (BE-2); TL for the contract; L6 (FE-3) for the screens |
| Reviewer | A different agent for each; the TL for the contract |
| Design PR first? | Yes, this one: ADR-0024 §1.1 to §1.3, §2, §6.1, §9, §9.1 (AM-77) and this brief |
| Brief written by, date | BE-2, 2027-01-01; to be reviewed by the TL |
| Status | In progress (PR 1, the design: #269; PR 2, the cache, the match, the order: #270; a cut of the internet no longer ends the pass: #276; PR 3, the index files and the measure: #277; PR 4, the contract: #280; PR 5, the companion's answers: #284; PR 8, names alone and Arabic names: #289; PR 9, twenty accounts at once: #292; PR 6, the device's service, in two: the rail: #293; the cards: #295; then, for twenty accounts, fewer questions and no failure when there are too many: #306, and its review's two rare rows: #308; a search of about twenty accounts follows the letters: #312; the indexes opened when Search opens: #316; its review's points, and 1,800 searches a minute: #318; the account in use has ended and one other is left: in review) |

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

*Names alone, and Arabic names (PR 8, §3.1)*
- **K15** A title without a year, and without a number that TMDB confirms, is looked for by its name when the name has two words that tell something and its lists say where its films are from, or aren't. It is found when TMDB has one single title of that name and the lists may hold it. Its year is TMDB's.
- **K16** An Arabic name is the same whatever its hamzas, its articles and its spaces; an exact one goes first when there is a year. One more search, by the words that have one spelling: when nothing was found, and always for a name alone. What found nothing by the match of before is asked once more.
- **K17** A season or a part is no word of a series' name; of a film's, its part is one more word. A series is also found by the year of one of its episodes, when its lists may hold it.
- **K18** The order: what K16 asks once more after all others, or with those of 2020 and later when it is one; then the names alone, those of Arabic lists first. One in 64 of these goes before everything else. After a number that says nothing, a name alone waits for that turn.
- **K19** The measure counts them apart, films and series, all and those of Arabic lists: asked, sure, of another language or year than its lists say, several, none, waiting, and the two that are never asked; and how many of the sure ones are Arabic with a country.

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
| 13 | 1 | The year, since 1899; of a "nothing sure", why (§3.1) |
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

### 3.1 A title that has only a name, and Arabic names *(PR 8; AM-81)*
**Why** (the first measure, three hours into the long pass): 46,450 of 298,890 films and 25,920 of 111,510 series have neither a year nor a number, of which 18,110 and 10,250 are of Arabic lists; 21,330 of the 25,680 films under Arabic have no country. And TMDB is sure of 49 % of the films and 43 % of the series in Arabic letters, against 77 and 72 %.

**When a name alone says which film it is.** Three things, all of them:
1. *It says enough:* two words or more that tell something. Not numbers, nor small words, nor words of under three letters (two in Arabic). `The Fog` isn't asked.
2. *TMDB has one of that name,* among all its films, or all its series: the original title, or the one in the title's language. Two, in any two years: none. Up to three pages of results are read; more are "several".
3. *Its language agrees with the lists* (`mayHold`, ADR-0024 §1.1's reading of their names):

| What the lists say | What they may hold |
|---|---|
| A language or a people (`AR \| ACTION`, `AR \| Turkish`) | Films of that one alone |
| A country too (`AR \| Egyptian`) | Not those of another Arab country alone; one without a country, yes |
| French (`FR \| ACTION`) | French ones, and English ones: that is what one hears there |
| Only dubbed (`AR \| DUBBED`) | All but Arabic ones; dubbed into French, all but French ones too |
| Only subtitled (`AR \| Subtitled`, `FR \| VOSTFR`) | All but Arabic and French ones |
| Only foreign (`أفلام أجنبية`) | All but Arabic ones |
| Nothing | Not asked: nothing would say that it is another film |

A list that says a year (`FILMS 2024`) holds that one and the one beside. **What agrees is asked at each reading of the cache, not kept:** one answer serves the copies of every list, and another rule costs no request.

**Arabic names** are compared exactly first, as until now, then by a looser key that is the match's alone (`tmdb/title-words.ts`; ADR-0019 §7's folding, which the indexes are made by, stays): without articles (`و` and `عبد` before them too), ؤ ئ ء as و, ي and nothing, `ڤ پ چ گ` as ف ب ج ك, and no spaces. Before that, what only a list writes goes: `فيلم`, `مسلسل`, `برنامج`, `مسرحية` in front, `كامل` at the end, `الموسم الثاني`, `م2`, `S02`, `Season 2` of a series. `الجزء الثاني`, `ج2` and `2` are the same part of a film.

**What is asked of TMDB:** the bare name, in the list's own letters. Nothing in its documentation says whether its search knows أ from ا (UNVERIFIED), so an Arabic name is looked for once more by the words that have one spelling: without a hamza or a first ا, and without a last ة ه ى ي. Without any such word, by the longest start of one. With a year, only when nothing came. **A name alone always,** even when a film came: `أسرار الميناء` of 1961 and `اسرار الميناء` of 2015 are two, and the one that came would stay for 150 days. When that second search has too many pages, or no word says enough to make one, the answer is "several".

A series is searched by `year`, which also looks at its episodes, where `first_air_date_year` only knew the first one: lists have the season's year. One that began in that year goes before one that only went on. That one has nothing but its name and an episode of that year, so its language must agree with the lists too, as a name alone's (asked at each reading, like that one).

**What it costs.** All of it UNVERIFIED until the measure has counted:

| | Titles, at most | Requests each | Hours, at 4 a second |
|---|---|---|---|
| Names alone | 72,370, less the short ones and those whose lists say nothing | 2 for most of the 28,360 of Arabic lists, 1 to 2 for the others | 7 to 10 |
| Asked once more: Arabic names and series that found nothing | about 46,000 if the whole pass had run by the old match; fewer the earlier this is released | 1 to 2 | 3 to 6 |

`titles.bin` grows by 2.3 MB at most. The names alone come after everything that has a year or a number, so about a day after the release; the one in 64 that goes first takes some ten minutes, and **the measure of the next morning speaks for it alone.**

**`titles.bin`:** byte 13 of a "nothing sure", where a found one has its year, says why: 1 none, 2 several, 0 by the match of before. The release before reads all three as "nothing", so it may come back.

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
| 6 | The device's service: entries, filters, the Top 500 over several accounts, the rail of today when `isSorted` is false. Its design and tests: [`origins/DESIGN.md`](../../packages/core/src/app/salon/origins/DESIGN.md) | L3 | 4 |
| 7 | 05's rules for this rail with pictures: 05 §4.7.1. Then the screens, the TV first: [`UI-22`](UI-22.md) | L6, L5 | 6 |
| **8** | **Names alone, Arabic names (§3.1):** K15 to K19. Before 6 and 7, so that the long pass asks by it | L3, L4, BE-2 | 5 |
| **9** | **Twenty accounts asked together:** an index is open for its titles alone unless a search needs its words (ADR-0011 §6, AM-82; `search-index/DESIGN.md` §12). The last of 22 rails under 1 s on the build container. With it, what #284's review left: "subtitled" in the other languages, `دوبلة`, two lines without a test. **Then a small one** with what its own review left: a word for "subtitled" or "dubbed" in one language of "other" leaves a list the other ones | L4, L3, BE-2 | 5 |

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
