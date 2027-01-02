# The search index (`CMP-03a`, `CMP-03b`, `CMP-05`, `US-64`, `US-72`, `CMP-08`, `UI-23`): design

What the companion does between "a device sends an account's login" and "a file can be searched" (§1 to §11), then how it is searched (§12). The items are [docs/briefs/CMP-03a.md](../../../../../docs/briefs/CMP-03a.md) and [docs/briefs/CMP-03b.md](../../../../../docs/briefs/CMP-03b.md); the decision they rest on is [ADR-0011](../../../../../docs/adr/0011-whole-catalogue-search-index.md) §1, §6 and §7, inside the guards of [ADR-0010](../../../../../docs/adr/0010-home-server-services.md) §3. *Measured* means on a prototype of this design in the real companion (the build container, Node 26.13.1); from §6 on, *the real build* is the code of this folder.

## 1. The files

| File | Runs in | What it does | Now |
|---|---|---|---|
| `types.ts` | both | The API's answer, the worker's input and messages, the parts' interfaces | here |
| `rules.ts` | main | What a request gets, and an index's state: pure | here, tested |
| `identity.ts` | main | The index ID | here, tested |
| `address.ts` | worker | Which addresses may be connected to: pure | here, tested |
| `rows.ts` | both | Format 2: the header, an item's row, the host taken out | here, tested |
| `index-file.ts` | both | Writes a file; opens one: header, matcher, facts, a block of items | here, tested |
| `facts.ts` | both | What a smart category asks of a title, as numbers: rating, year, languages, genres (`US-64`); and the counts for the log | here, tested |
| `list-facts.ts` | worker | The genre and the year that the names of a title's lists say, for one that says none (`US-72`): pure | here, tested |
| `lang-tags.ts` | both | The languages of a title, for a result's chips and for the facts: pure | here, tested |
| `pick-titles.ts` | main | The titles that meet a filter or are in the lists asked for, newest first, in one pass over the facts, and how many each genre has: pure | here, tested |
| `outbound.ts` | worker | The guard: a `HttpTransport` on `node:http` and `node:https` | here, tested |
| `weigh.ts` | worker | What an answer, and the matcher's rows, will take of the memory: pure (`CHORE-CMP-16`) | here, tested |
| `build.ts` | worker | Provider in, part file out: a function of its dependencies | here, tested |
| `index-worker.ts` | worker | The worker's entry: checks its heap, runs `build.ts`, speaks to the main thread | here, tested |
| `run-build.ts` | main | Starts the worker with its limits, stops it, says how it ended, removes its part file | here, tested |
| `bounded-worker.ts` | both | A worker with a share of the memory of its own, and what is left of it: a build's, and the film database's | here, tested with them |
| `worker-end.ts` | both | Ends the worker at once, but never while it makes a gzip or gunzip stream (`CHORE-CMP-20`) | here, tested |
| `clock.ts` | both | Core's `Clock` on Node's own time | here |
| `builds.ts` | main | The one build, and the ones that ended badly a moment ago | here, tested |
| `server-days.ts` | main | When each provider's server had its build of the day (§3) | here, tested |
| `index-files.ts` | main | The folder: the finished files, and the clean-up | here, tested |
| `fill-file.ts` | the film database's worker | Writes a finished file again, with TMDB's facts where a title says nothing (`CMP-06`), with where each was made and its score (`CMP-08`), and with the film that it was found as (`UI-23`) | here, tested |
| `title-origins.ts` | both | Where a title was made, as two bytes, and what the names of its lists say of it; the filter that asks it | here, tested |
| `title-film.ts` | both | Which film of TMDB's a title is: the hash that finds it in the file, and the question (`UI-23`), for the route of a title's actors | here, tested |
| `residents.ts` | main | The indexes in memory: which stay, one file opened at a time (§12) | here, tested |
| `lang-tags.ts` | both | The languages of a title, by its lists and its name; in an open index, from the file (§12) | here, tested |
| `search.ts` | main | One search in one index: the contract's request in, its results out (§12) | here, tested |
| `titles.ts` | main | One page of a smart category, or of one of Salon's own: `pick-titles.ts` over what the household sees, as the contract has it (§12) | here, tested |
| `shelves.ts` | main | The rail of films or of series in one index: how many titles of each origin, year by year (§12) | here, tested |
| `pages.ts` | main | One page of a category, in the provider's order (§12) | here, tested |
| `module.ts` | main | The routes, their limits, the health counts | here, tested |

The folder is `search-index` because `modules/index.ts` is the list of modules; the module's name, and so its path, is `index`. The module turns `features.searchIndex`, `features.titles`, `features.salonTitles` and `features.titleOrigins` on. No device calls anything here before `CORE-16`.

## 2. The API

| Request | Answer |
|---|---|
| `POST /api/v1/index/builds` with what `CompanionClient.index.ensure` is given, `{ type, config, secrets }` | **202** `building`: started or joined. **200** `ready` or `failed` (§3). **503** `build-running`, `Retry-After: 15`. **409** `server-day-used`, `Retry-After`: only with `onceADay: true` (§3). **400** `invalid-body` with the names of the fields |
| `GET /api/v1/index/:indexId` | **200** the state; **404** `not-found` |
| `POST /api/v1/index/builds/:indexId/cancel` with `{}` | **204**, always |
| `POST /api/v1/index/:indexId/search` with a `SearchRequest` | **200** `SearchResults`; **404** `not-found`: there is no index, so ask for a build. **400** `invalid-body` (§12) |
| `POST /api/v1/index/:indexId/titles` with a `TitlesRequest` | **200** `TitlesPage`: at most 100 titles, how many there are, and `builtAt`. **404** `not-found`: there is no index, or one of format 1 (§5). **400** `invalid-body` (§12) |
| `POST /api/v1/index/:indexId/shelves` with a `ShelvesRequest` | **200** `Shelves`: how many titles of a kind are in each group, region and year. **404** and **400** as for the titles (§12) |
| `POST /api/v1/index/:indexId/cast` with a `CastRequest` | **200** `Cast`: who plays in one title, 20 at most. **404** and **400** as for the titles; **503** `film-database`, with `Retry-After` when it says how long (§12) |
| `GET /api/v1/index/:indexId/categories/:kind/:categoryId/items?offset=0&limit=500` | **200** `CategoryItemsPage`: at most 500 titles, and how many the category has. **404** `not-found`: there is no index, or no such kind. **400** `invalid-body` (§12) |

- **The ID is in the first answer.** It needs no request to the provider (§4), so the device can store it, close its screen and ask again tomorrow.
- **Progress is a step, not a percentage:** `categories`, `live`, `movie`, `series`, `saving`. Panels rarely send a list's size, and the films take most of the time: a bar would stand still, then jump. "Reading the films" is true at any moment.
- **`cancel` is a `POST`** because `HttpRequest.method` has no `DELETE` (a contract), and answers 204 for anything: the device wants the build gone, and it is. The answer waits for that, so a film may start when it comes; only a build that is `saving` goes on, because it has nothing left to ask the provider.
- **Limits:** a body of 2 KB, and in it 300 characters for the address and 256 each for the user name and the password, as the login screen has them; 10 `POST /builds` a minute from one device. The state has the companion's own 300 a minute. The search's are in §12.
- **A fresh index is not an access check.** Whoever knows the server address and user name gets `ready` with any password. It gives them the same as the household's network already does (ADR-0010: no login), and the search's answers hold no login.

## 3. The states, and one build at a time

`rules.ts` is the whole table; `rules.test.ts` reads as one.

| What is known of this index | `POST /builds` | `GET` |
|---|---|---|
| It is being built | 202 `building`, joined | `building` |
| A file of less than 6 h, made by today's rules (§5) | 200 `ready` | `ready` |
| Its last build failed or was stopped less than 5 min ago | 200 `failed` | `failed` |
| An older file, or nothing | starts: 202. If another index is being built: 503 | `ready`, or 404 |

- **`builtAt` means it can be searched**, whatever the state. A refresh and a failure both keep the last good file, so the search never goes away because an update does.
- **A file made by other rules is an old file** (`CHORE-SEARCH-17`), however new it is: it answers, and the next request for a build starts one. Nothing starts by itself, and the device isn't told: it asks when what it knows is 24 h old (`core/app/search/DESIGN.md` §3), so the titles of before last a day at most where Search is used. To say it in the answer would take a new field of the contract. The build that follows writes today's rules, so there is one more build after such a release, not one per request; one that fails rests like any other.
- **Once a day a provider's server, when nobody asked for the build** (`US-72`; OD-30 item 2; AM-74): Movies or Series that opens sends `onceADay`. Where the table says "starts" or 503, it gets 409 when, in the last 24 h and for any account on that server, a build asked for in this way has started, however it ended, or any other has given an index. Before the 503: to wait for the build that runs would be for nothing. Search, a smart category and Settings go without the part, and are never refused by it.
- **The days are on the disk** (`server-days.ts`), in `server-days.json` beside the indexes: `{"<HMAC of the server>": <epoch ms>}`, 0600, written whole before the build starts. A damaged file, or one that can't be written, costs one build too many, never a refusal; so does a date in the future, after the clock was moved back.
- **Why the second account isn't queued.** Its login would wait in the server's memory while another build runs; US-37 AC3 allows it "only while the build runs". The device keeps its own logins and asks again: the account in use first, the others after (`CORE-16`).
- **Why a failure rests for 5 minutes.** Two devices with Search open would otherwise ask a provider that refuses them in a loop. A stopped build rests too: it was stopped for a film (§8), and the phone in the next room would bring it back at once. The price: a search opened in those minutes looks in the categories already opened, as it does before the first build.
- **Except after `AUTH_REFUSED`, for another login** (review of PR #91; M20). The index ID holds no password, so a corrected one would be told `AUTH_REFUSED` for 5 minutes. The companion keeps an HMAC of the refused login in memory for that time, and nothing else of it: the same login rests, another one builds.
- **All of it but the file and the servers' days is in memory,** so a restart forgets the rests. One exception (review of PR #98): a build puts an empty part file in the folder before its worker starts, and a normal stop removes it. One found at the start is a build that ended the companion with it (§6): that index rests for 5 minutes with `UNKNOWN`, like any failure, instead of ending the companion again at once.

## 4. Which index is whose

**The ID** is the first 32 hex characters of an HMAC-SHA256, with this instance's own key (`SALON_INDEX_HMAC_KEY_FILE`), of the source key and the user name. It is the second of the two rules of ADR-0011 §1, because the first one needs G0-9 (do two accounts of one panel have the same stream IDs?), and G0-9 was never measured ([docs/09](../../../../../docs/09-gate0-results.md)); no tool may measure it now (OD-08).

- **What it costs:** a trial account that replaces another on the same panel gets a build of its own, under two minutes, and the old file goes after 30 days.
- **What changes if G0-9 passes:** a second rule signs `['catalogue', source key, fingerprint]`. The first word keeps the two rules' IDs apart, so old files stay valid until they age out. The first answer then takes as long as the category lists, a second or two. Devices change nothing: the ID is opaque to them, and they keep the one the last answer gave.

**Several accounts (OD-14, OD-15).** The search covers every account from its first day (OD-23 item 1). Each account has its own index and its own file, and no file says that another exists. The device sends a request for each, and the indexes of a household stay in memory together (§12; ADR-0011 §6 as AM-36 has it).

The grouping of the same film across accounts (ADR-0020 §2) is the device's: the server never learns that two accounts belong to one household.

## 5. The file, format 2

`<indexId>.rows` in `SALON_INDEX_DIR` (the folder 0700, the file 0600), described at the top of `rows.ts`:

1. **a line of JSON:** the format, `builtAt`, the versions of the rules that made it, the counts, the categories with their language tags and number of titles, and the sizes of what follows;
2. **the matcher's prepared rows,** seven gzip members: `packRows` makes them once, at the build, and `searchEngineOf` searches them as they are read back. The words, the places and the ranges are JSON; the lists of numbers are four bytes a number, the smallest first, and are copied when read: a buffer may start where a typed array can't;
3. **the facts** (`US-64`; `facts.ts`), four gzip members: a title's rating, year, languages and genres as numbers, 5 bytes in all, in the order of the matcher's rows. The header has each one's size under its name. What they mean, and why these, is in [`core/app/smart/DESIGN.md`](../../../../../packages/core/src/app/smart/DESIGN.md) §3 and §4. Where a title says no genre or no year, its lists' names may (below);
4. **the items,** 500 to a gzip block. The matcher gives each title's place in the file (`at`) with its rank; `at / 500` is the block. They stay on the disk: what needs a title reads its block there (§12).

- **Why not one JSON row per title,** as `QA-15`'s stub had: it does not fit (§7).
- **The format's number** covers the words too. `core/search` and `core/domain/text` decide them, the query is cut by the same code *today*, and a file made by last month's would quietly miss titles. So does the layout. Test F7 (`index-format.test.ts`) fails when one of them changes for its fixed names, and says what to do; it holds the facts and the order of their bits too (N7b). A file of another format is removed at the start; the device finds a 404 and asks for a build.
- **Format 1 is the exception:** it is this file without the facts, with the same words and the same layout, and F7 holds that too. So such a file answers the search and the pages until its account's next build, and only a smart category finds no index there: `/titles` answers 404, and the file stays. Removing it would have taken the search away until a build ended well, for something that no screen shows. The exception ends with the next change of the words or the layout: `FORMAT_WITHOUT_FACTS` goes then.
- **A list of facts that is missing, or not as long as the titles,** makes a file of format 2 broken (N3). One with a name that this build doesn't know is passed over and never read (N4): a later list needs no format 3, and after a return to an older release the files stay.
- **What the names of its lists say of a title** (`US-72` PR 5; `list-facts.ts`, N9). A film in `FR | Comédies` that says no genre gets that one, and one in `FILMS 2026` that says no year gets 2026. The devices' own reader reads the names (`readCategory`), once a build, so a list that a device puts under "comedy" gives comedies here.
  - *What it costs:* a name is read when the first title of its list comes, and its first 200 letters only. The 148 lists of films of account-5's sizes take 0.3 s on a busy laptop, the tables of words included. Without the two limits, 20,000 names without a title took 1 s, and one name of 300,000 letters 5.7 s, 64 times what one of 30,000 took: a broken panel could have used up the build's five minutes.
  - *The genre* is the one whose word is in the name, else the one that the theme is by itself (`Polars`: crime; `Cartoons`: family). A theme that is no genre gives none, and an adult list is read no further. In several lists, a title gets the genres of all of them.
  - *The year* is a film's only, when the name has one year and the title's lists don't say two. A series' list of 2026 has the new seasons of old ones.
  - **It is there to find a title by, and nothing else:** the item in the file stays as the provider wrote it, so no device is told that year, and the log counts apart what came from a name (§11).
  - **The order at the build is one line of code, `filledFrom`** (`facts.ts`): the title itself, then its lists' names. TMDB's come into the finished file (below): after both for the genre and the rating, before the lists' for the year. What it is asked with is the item's own year, never the facts': a list's year isn't sure enough to match a film by.
- **What the film database says** (`CMP-06`; `fill-file.ts`, and `../tmdb/`) goes into a finished file, which is written again beside the old one: only the lists of ratings, years and genres are made anew, and the matcher and the titles are copied as they are, compressed.
  - *Two lists more,* outside `FACT_LISTS`, so no open index keeps them and a build of before passes over them (N4): `tmdbIds`, the number that the provider gives, four bytes a title; and `tmdbFilled`, a byte that says which facts of a title are TMDB's. Without the second an old fact couldn't be taken out: the file doesn't say a title's genres anywhere else.
  - *`filledAt`* in the header is the day of the last writing. `builtAt` stays, since the index is as old as before; the two together say whether the index in memory is still the file's. The modification time stays too, which is the file's last use (§10).
  - *The end of a fact:* none of 170 days or more goes in (CMP-08, K13), a file is written again at once when one leaves, and after 8 days whatever happens: one night that fails loses nothing. If that fails until the 10th day, the file is removed, but not after a stretch that a build stopped, which may not have come to it.
  - *Where a title was made, and its score* (`CMP-08`; ADR-0024 §6.1): two lists more of two bytes, `origins` and `scores`, and two marks more in `tmdbFilled`, 8 and 16, for those that are TMDB's. They are for every film and series: where TMDB says nothing of the origin, the names of the lists do (`listOriginsAmong`, by `core/domain`'s `originOfList`), read again each time, so that a change of a table needs neither a request nor a build. A file that a build has just made has neither list, and gets them from the first stretch after it. **An open index keeps both,** 4 bytes a title. One without them works the first out from its lists' names, when a rail is first asked for, and keeps that (§12).
  - *Which film it was found as* (`UI-23`): two lists more of four bytes, `films` and `ids`, and the mark 32. `films` is TMDB's number of the title, 0 when nobody is sure of it; `tmdbIds` beside it is the provider's, which may be another film's. `ids` is a hash of the provider's ID, to find one title without reading them all. Two titles may have one hash, and a film and a series often one ID, so `filmOf` compares what it finds with the title's own ID, in its kind. A plain number, as nearly every ID is, is its own hash: such a list zips to 2.7 to 3.3 bytes a title, and any other hash to 4. Both come from `titles.bin`, without a request. **No open index has them, nor reads them as it opens:** they stand after the lists that it keeps, and are read from the disk when they are asked for.
  - *A sorted file without one of the four lists counts as changed,* so a release that adds one has it in every file after its first stretch, and not after 8 days. What that stretch costs is in §12.
  - *A release before this one* passes over the lists that it doesn't know, copies them as they are when it writes the file again, and drops their marks; the next one of ours finds other marks and writes them anew. After a return to an older release they are then as old as the file, which each account's next build replaces.
  - *The year:* the title's own, then TMDB's, then the list's (ADR-0024 §1.2). So TMDB's takes the place of a list's here, and that one comes back when TMDB's goes.
  - *Its name is `<indexId>.fill`* until the main thread puts it in its place, and never if a build has ended meanwhile. The clean-up removes one that has stood for 10 minutes.
- **The versions of the rules** (`RULES` in `rows.ts`, `CHORE-SEARCH-17`) are those of the clean titles (`TITLE_RULES`), of the categories' language tags (`CONTENT_LANGUAGE_RULES`), of the genres' words (`GENRE_RULES`, `US-64`) and of what a list's name says (`THEME_RULES`, `US-72`). The last two change the facts alone. **A file made by an older version of the themes is built again, not read again:** it has the names, but the facts of a title no longer say which of them were its own. Until a device asks for that build it answers with what it has. The first two change what a title looks like and its rank, and hardly ever which titles are found: a row holds every word of the raw name, on one side or the other. **One corner is left:** when nothing typed is in the title, the matcher asks for every tag typed ("2019 4k": the films of 2019 in 4K). With `garden` beside the title, `garden 4k` doesn't find a film without the tag 4K; with `garden` in the title it does. So where new rules move a word across, an old file can miss such a title, or give one more, until its next build. That is not worth removing the file for, which would find nothing at all meanwhile. So a file made by other ones, older or newer (after a return to the release before), is worth keeping until the next build, and counts as old (§3). A file without them, as any made before `CHORE-SEARCH-17`, without the genres' alone, as any of format 1, without the themes', as any made before `US-72`'s PR 5, or with something else in their place, is an old one too, never a broken one.
- **Written beside, then renamed:** `<indexId>.part`. A file that has its name is whole.
- **Opening one never throws, and says why there is no index.** `other-format` and `broken` (cut, damaged, sizes that don't add up): the file can go. `unreadable`: the disk refused, and the file may be good. A block is unzipped when a title of it is asked for, so a damaged one is found then: that search fails as `broken`, too.
- **A mistake of ours is not the file's** (`CHORE-SEARCH-17`). `broken` removes the file, and a household would download its catalogue again for it. What tells them apart: whatever the file says is checked when it is opened, the matcher's positions against its counts too, so afterwards a position that no title has can only come from our own code. `itemsAt` throws then, before it reads anything: that request gets a 500 and a line in the log, and the file stays (F9, R12). What fails while a block is read is still the file's.
- **Its sizes are bounded before anything is read:** a header of 4 MB, a file of 64 MB that is exactly as long as its header says, 32 MB for one member unzipped, and for the lists no more than the counts need. The writer keeps to the same limits, so a catalogue that passes one fails its build. 85,807 titles with 95,000 different words take 44 KB, 5 MB and 2 MB.

**What is not in it (US-37 AC4).** The login: a title or category whose text holds the user name or the password, as it is or percent-encoded, once or more, is left out and counted, where that is 8 characters or longer (a shorter one can be an ordinary word). A picture's address that holds it goes, and the title stays. The host: panels serve their own logos, so a list is full of it. `hostHider` puts `source.invalid` in its place, also where it is percent-encoded inside another address (a picture resizer's), before the matcher's words are made, and the device puts its own host back (`CORE-16`, `CMP-05`). Nothing else says whose it is: no nickname, no expiry date, no source key, and the ID is an HMAC. A genre's words aren't in the file, their bits are, so they aren't looked at for the login: "Aventure" can be a user name, and every film of adventure would go.

**What stays:** the hosts of other picture servers. A result without its poster would not be worth showing, and a public picture host names no account. So do a sibling or the parent of the account's own host (an account on `line.provider.example`, logos on `provider.example`), and the host where it isn't readable as one: in base64, or as the name of a file (`provider.example.png`).

## 6. The worker

- **In:** `BuildInput` as `workerData`, with the last good file's counts (§9) and the index's 8 characters for the log (§11). The main thread keeps no reference to it, so the login ends with the worker. `env: {}`, no flag of the process, and what it prints is thrown away.
- **Out:** `step`, `log` (the source's lines, the login and the host already masked) and `end`. The number of broken entries is read from the source's own warning, `DATA_PARTIAL`: `listAllItems` doesn't return it, and the port is a contract.
- **To stop it, the main thread ends it** (`terminate()`): on `cancel`, after 5 minutes, and when the companion stops. A message would wait until a 23 MB `JSON.parse` is over; ending it closes the connection and frees the login at once.
- **But never while it makes a gzip or gunzip stream** (`CHORE-CMP-20`, `worker-end.ts`, B18). Node 26.13.1 makes one in two steps, the native object and then its `init`; a thread that is ended between them aborts the whole process as it is cleaned up (`Assertion failed: init_done_ && "close before init"`), a phone's transfer to a TV included. So the two threads share one number. The worker makes each stream `unbroken`: it says before that it makes one, and after that it is done. The main thread writes that it is over, and terminates the worker unless a stream is being made; then the worker reads it as soon as that stream is there, and ends itself. No stream begins once it is over, and nobody waits for a message.
  - **Whatever is new here and makes a stream in the worker must be `unbroken` too:** B18 counts the streams of a build, one for each answer and one for each part of the file.
  - **How often,** on the build container: a worker that does nothing but make gunzip streams took the process with it once in 10 ends, one that zips 2 KB once in 29, one that zips large parts once in 292, one that only parses never in 2,000. The release's own build, stopped as the stream for an answer is made: 5 of 12 processes aborted, in 2,672 builds. With the switch none of 12 did, in 3,600.
  - **A stop stays quick:** 71,000 films, 180 builds stopped at any moment, before and after: 8 and 9 ms at the median, 59 and 59 at P95, 270 and 234 at most. Around the moment when an answer's stream is made it is slower than before, 26 to 40 ms at the median and 118 at most, where it was 3 to 10 and 42: the longer collection before each list (§12) runs then (*inferred*).
  - **What is left:** a worker that runs out of memory is ended by the engine, at a moment that nobody chooses, and in the middle of a stream the process aborts just the same. So no stream is made with less than 8 MB of the heap left: the build ends there, `too-heavy` (§9).
- **A worker that is ended cleans nothing up,** so `run-build.ts` removes the part file, once the worker is gone and whatever ended it, unless the build ended well. While `saving` there is nothing left to spare the provider, and `cancel` lets it finish.
- **Its heap:** `maxOldGenerationSizeMb: 150`, `maxYoungGenerationSizeMb: 24` (`QA-15` §8), after `v8.setFlagsFromString('--max-old-space-size=0')`, because the units' flag overrides the limits. *Measured:* with the flag left on, a worker's limit is 536 MB in production; cleared, 174. So **the worker reads its own limit first** (`v8.getHeapStatistics()`) and refuses to build when it is above that: a Node update that changes this shows as a failed build, not as a companion the kernel kills. `pnpm build:check` runs the bundled worker without limits and expects that refusal.
- **What that limit doesn't hold is weighed before** (`CHORE-CMP-16`, `weigh.ts`). A worker out of memory fails its build alone, unless the engine is in the middle of one native call: `JSON.parse`, or the growth of a large list or table. Then V8 ends the whole process, a phone's transfer to a TV included: 16 MB of `[[],[],…` did, and so did 12 MB of films with 30 new words, or 30 categories, each, one key of 60 MB with an escape in it, and three lists of 100 MB of category names in all. So:
  - **an answer is weighed while it arrives** (`outbound.ts`), byte by byte and before a text is made of it: its text, and what the engine makes of each value outside a string. Above the room there is, the connection is closed and the build fails with `CATEGORY_TOO_LARGE`, `details=too-heavy`. The weights are what Node 26.13.1 takes, rounded up; `weigh.test.ts` has Node parse some 50 hostile lists and compare, so a Node that takes more fails the tests. A string or a key of over a million letters, and 65 levels, are refused whatever they weigh. It costs 71 to 96 ms for 24 MB on the build container, 135 to 170 on a 1.1 GHz laptop. A loop over the string takes half as long again as one over the bytes, a regular expression five times as long;
  - **the room** is 150 MB less what the heap holds, asked when an answer begins to come, after a collection that also gives the memory back (`giveMemoryBack`, 7 ms, 28 at most), because the list before it is as large and is garbage by then;
  - **the categories are counted while they are read** (`checkCategories`), by the bytes that each takes in the file's header: above the header's 4 MB, all three lists together, the build fails before any list of titles is asked for. Once more before the header is written, because its text is made in one call;
  - **the maker of the file has limits** (`index-file.ts`): titles in 50,000 categories, 8 MB of text in a block of 500 titles, 250,000 different words, and the room once more for the matcher's rows before they are packed.
- **What is left that could end the process:** we know of no list that does, and that is no proof: the review of #108 found the key and the category names after we had written that there was none. Lists just under each of these limits, the review's and ours, are built or fail alone (process at 351 MB at most). One cut to fit the heap's last megabyte could still find a call of the engine that needs two; systemd then starts the companion again after 2 s, and that account rests for 5 minutes (§3). The text is weighed (71 MB of it at most, 35 with one letter outside ASCII) though it isn't on the heap: it is the process that holds it.
- **Why not a child process.** It would hold V8's abort and nothing else: its memory counts for the same `MemoryMax` (384 MB on staging, 640 in production), and the process was at 530 to 1,700 MB when V8 gave up. The kernel's kill inside a unit stops all of it (`OOMPolicy=stop` is systemd's default; *inferred*, not tried). So it would need the weighing too, a second Node (about 40 MB, *inferred*) and a change of the units.
- **What the login leaves behind in the companion,** measured with a heap snapshot of the whole process: no string of the user name or the password, during the build or after it. UNVERIFIED: the bytes of the request itself, which such a snapshot doesn't show.
- **Its own bundle:** `index-worker.mjs` beside `server.mjs`, from a second Rolldown build. Two entries of one build would share a third file with a hash in its name, and a release has a fixed list of files (`tools/check-companion-build.ts`).

## 7. Memory and time, measured

The real build in the companion as it ships: `pnpm companion:memory`, on the build container, four runs of each catalogue, with `CMP-03a`; the peaks are two runs of each since the lists are weighed (`CHORE-CMP-16`). §12 has the figures of today. The second is `--large-account`: invented names with the lengths and the list sizes of account-5 (docs/09 §2.7).

| | Limit | `QA-04`, 85,807 titles | The sizes of account-5, 81,262 titles |
|---|---|---|---|
| Idle | 100 MB | 66 | 66 |
| Build peak, whole process | 300 MB | 206, 210 | 230, 232 |
| Resident index, above idle, once searched | 100 MB | 20, 22, 21, 20 | 31, 31, 33, 32 |
| Reload, the fastest of 3 | 1,000 ms | 17, 18, 18, 22 | 20, 28, 23, 112 |
| The file | | 3.8 MB | 4.4 MB |
| The build, on the mock provider | | 3.2 to 3.8 s | 3.0 s; 12.7 s in the last run |

- **The large account has 68 MB to spare.** It had 22 before the lists were weighed, with peaks of 244 to 278 MB (216 to 238 for `QA-04`) that moved with the moment the garbage collector ran: now it runs before each list. 300 MB is the budget; staging's `MemoryMax` is 384.
- **A resident index is measured after a search.** One that was only opened took 8 to 14 MB, which says nothing about one in use.

The formats that were compared on the prototype of this design, with the same two catalogues and the same real matcher. This format took 234 to 252 MB at the peak, 20 to 35 resident and 36 to 51 ms there:

| Format | Build peak | Resident | Reload |
|---|---|---|---|
| A JSON row per title, read into objects (ADR-0011's words) | 232–243 | **124–140: too much** | 330–339 |
| The same in blocks | 222–224 | **126–129: too much** | about 300 |
| Words and items apart, both read into objects | 224–225 | **109–120: too much** | 241 |

`QA-15`'s 74 to 80 MB were a stand-in's, without the matcher. The items as objects are what costs; now none is made.

- **Plain `JSON.parse` stays** (ADR-0011 §6 asks). It reads the largest list the household has (71,234 films) and the largest measured (57,910 films, 21.8 MB). The real build still fits 115,000 films, with descriptions of 20 words too, at 256 and 273 MB. At 144,000 (150,000 with descriptions) the worker runs out of memory, the build fails and the process, at 250 to 285 MB, goes on. **Since the lists are weighed** (§6) one that weighs more than the room, 141 MB, is refused before that: about 101,000 films as `QA-04` writes them (99.5 MB for its 71,234), 98,000 with the texts of account-5 (83.8 for 57,910). A list a quarter longer than the household's weighs 124. If a real account gets there: ask for that kind category by category, which needs no contract; a streaming parser would need one (`HttpResponse` gives a text).
- **Time:** 2 to 6 s of work. The rest of the 120 s of US-37 is the provider's download. UNVERIFIED on CT 110 (`CMP-04`).
- **Synthetic names compress better than real ones,** and have fewer different words. `US-38` measured 95,000 of them at 80 bytes a row at most, 7 MB; the real file is `CMP-04`'s to read.

## 8. The provider

**The guard (`outbound.ts`; 03 §7.2, ADR-0010 §3).** Someone on the LAN gives the address, and the server has routes that a phone may not have: the hypervisor's page, the router, the tailnet.

- **The address that is checked is the one connected to.** `node:http` with our own `lookup`: a name that answers with a public address when asked and a private one a moment later (DNS rebinding) gets nothing. `fetch` can't do it without a new dependency. *Checked:* `lookup` isn't called when the URL holds an address, so that one is checked before.
- **Public IPv4 only** (`address.ts`), and never the LAN and tailnet of the settings. At home, devices have public IPv6 addresses, so for IPv6 "public" would not mean "not ours".
- **A name is asked for its IPv4 addresses only** (`family: 4`), for all of them, and one that may not be connected to refuses the name. So a provider that has an IPv6 address too is reached over IPv4, whatever that other address is, and one that has only IPv6 is unreachable. *Checked:* without `family: 4` in the request's options, `node:http` asks `lookup` for both families; with it, it asks for one address, so our `lookup` asks for `all` itself.
- **Only `GET /player_api.php`,** over `http:` or `https:`, without user info, a body or a header of the caller's. So a mistake can't open a stream, and what an address gets from a build is a request it doesn't know. It says `User-Agent: Salon`: Node sends none, and some front ends refuse that (*inferred*).
- **A redirect** (3 at most) is checked like the first URL, and its name is looked up again, also when it is the same one. Another host or port is followed: panels share their load that way. One from `https:` to `http:` isn't: the login would go in clear after all.
- **An address in a URL is the one it means.** The URL parser turns decimal, octal and hexadecimal into the plain form, and that is checked; IPv6 is refused.
- **A refusal reads as an unreachable provider:** the API is no way to look around the network. The build's last log line says `not-allowed` (the failure's `details`, §11; the API gives the code alone), without the address.
- **Limits:** 100 MB of text, counted once it is unzipped; 90 s for a whole list and 10 s for a category list, their redirects included; 5 minutes in all. The app's 30 s are for one category and the scheduler sends them for any list, so the guard has its own times. The largest list is 24 MB.
- **One connection at a time, for one request each,** whoever asks: it is closed before the next one opens. No pool, and so no proxy of the environment either, whose connections nobody would check (*checked*).
- **Loopback for `dev` alone** (`addressRuleOf`)**:** the tests, the benchmark and `pnpm companion:dev` reach the mock provider; staging and production can't.
- **What it can't know** is the household's own public address, which changes: to the guard it is one like any other. No port is forwarded there (06), so what could answer is the router itself.

**The household's one connection (AGENTS.md rule 4, OD-10 item 3).** A build opens no stream, makes one request at a time, and closes each connection. An Xtream panel counts streams, not `player_api.php` calls, and the app makes such calls itself while it plays (the now and next titles, the account check), from the same home address. *Inferred:* a build costs nobody their film. **UNVERIFIED:** G0-14 (a build during playback) was never run, and no tool may run it (OD-08).

So the server only starts a build that a device asks for, never by a timer, and `cancel` ends one at once. The rest is `CORE-16`'s: it asks only when nothing plays on that device, and cancels when a film starts there. It can't see the other screens; the heartbeat of 07 §6.5 row 1 will. What the PO has to settle before (07 §14 item 14) is **whether a build may start by itself.** Proposal: not yet. The first builds start when a person opens Search, so that the owner tries it once while a film plays; then builds in quiet moments, as ADR-0011 §5 has it. Neither answer changes this module.

## 9. When something fails

Any list that fails, fails the build: half a catalogue would say "nothing found" for the other half. The last good file stays.

| What happens | The state's `error` |
|---|---|
| No answer, a name that doesn't exist or has no IPv4 address, a time limit, a refused address | `PROVIDER_UNREACHABLE` |
| 5xx, 429, after the scheduler's retries | `PROVIDER_DOWN` |
| The login refused; the account expired or disabled | `AUTH_REFUSED`; `ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED` |
| A page, or what is no JSON | `NOT_XTREAM` |
| No title in any kind | `UNKNOWN`: an empty answer must not replace a good index |
| A kind that had titles in the last good file, and none now, or no category any more | `UNKNOWN`: the same, for one kind |
| More than 100 MB, or than the worker's memory or the file's header holds (§6); the worker out of memory all the same | `CATEGORY_TOO_LARGE`; `UNKNOWN` |
| The worker crashes, or its heap has no limit | `UNKNOWN` |
| The disk is full | `STORAGE_FULL` |
| The finished file can't be given its name | `UNKNOWN` |
| A broken entry in a list | none: it is skipped and counted, as in the app |
| A kind without categories, and without titles in the last good file | none: its list isn't asked for, and its count is 0 |
| Stopped by a device | `failed` without an `error` |
| The companion is stopped | nothing is left of the build |
| The companion ends in the middle of a build | `UNKNOWN` for 5 minutes after the start (§3); the part file goes |

**A kind that comes back empty** (review of PR #91). A panel in trouble answers `[]` for one list as easily as for all, and the films would be gone from the search until the next build. So `BuildInput.last` carries the last good file's counts, and the build fails with `details: 'no-title'`. The first build of an index has nothing to compare with and takes what it gets. An empty **category list** counts the same (review of PR #98): it is what the panel in trouble sends first, and the kind's titles are then never asked for. The price: a provider that really empties a kind, or takes it away, would never get a new index while the household searches the old one. So `builds.ts` gives `last` only for a file less than 7 days old (M19): after a week the empty list is believed.

## 10. The folder, and the settings

- **30 days without use** (US-37 AC4): a file's modification time is its last use, written when a build is asked for and when it is searched, once an hour at most. `builtAt` is in the header, so nothing else needs it.
- **The clean-up** runs at the start, once a day (not during a build), and after a build: other formats, parts and fillings left behind, 30 days; then, over `SALON_INDEX_DISK_BUDGET_MB`, the longest unused first, never the file just built. At 4 MB each the budget is far away; it is there for the day it isn't.
- **Settings:** `SALON_INDEX_DIR`, `SALON_INDEX_DISK_BUDGET_MB` and `SALON_INDEX_HMAC_KEY_FILE` are on the server since `INF-7`. They are required now: without them the companion does not start. The folder's own parent is the unit's `StateDirectory`; the companion makes the folder in it at the first start, 0700. A folder it can't write in, a key that can't be read, or a key shorter than 32 bytes (`createHmac` takes an empty one without a word, and the IDs could be guessed), stops the start, and `salon-activate` puts the last release back. `companion:dev` makes both in a temporary folder, and removes them when it stops.

## 11. What is logged

One line when a build starts and one when it ends, with the source's own between them, and one for the films and one for the series that were read:

```
index build started   index=3f2a9c01
index titles read     index=3f2a9c01 kind=movie titles=71234 rating=60120 ratingNotBelieved=310 rating7=20450 rating8=6120 year=65400 genre=0 genreUnknown=0 yearOfList=1200 genreOfList=30100 tmdbId=52100
index build ended     index=3f2a9c01 ok=true ms=48213 live=6000 movie=71234 series=8573 skipped=12 bytes=3984211
index build ended     index=3f2a9c01 ok=false ms=90112 step=movie code=PROVIDER_UNREACHABLE status=504
index opened          index=3f2a9c01 for=search ms=41 bytes=7271000
index opened          index=3f2a9c01 for=titles ms=12 bytes=1617000
index file lost       index=3f2a9c01 problem=broken
```

A stopped build has `stopped=true` and no code, at `info`. A failure's `details`, a word of ours, is on the line too: `code=PROVIDER_UNREACHABLE details=not-allowed` is a refused address, `timeout` the 5 minutes, `too-heavy` a list that is not too long but needs too much memory (§6), and `out-of-memory`, `heap-limit`, `no-title` and `not-kept` tell the `UNKNOWN`s apart. `step` is the last one the worker said, also when it ends without a word: out of memory, crashed, or ended after the 5 minutes. The failure's own `op`, which no log line and no answer has, says the same (B17). `index clean-up failed` is a folder that can't be read; the next clean-up tries again.

**`index titles read`** (`US-64`, N8) says what a provider's lists are worth, which no tool may measure (OD-08): how many titles have a rating, one above 9.5 that no filter believes, 7 and more, 8 and more, a year, one of the 16 genres, and words that name none of them. Of those without a year or a genre, `yearOfList` and `genreOfList` got one from the names of their lists (`US-72`, N9): what is left after them is what TMDB could still say (`CMP-06`), and `tmdbId` have a number of theirs, right or wrong. Counts only: no title, no genre's words, no category.

**`film database stretch ended`** (`CMP-06`, `module=tmdb`) is one line an hour of a pass at most, of numbers alone: `why` it ended (`done`, `hour`, `wait`, `failures`, `limited`, `refused`, `disk`, `stopped`, `broken-off`, `heap-limit`), and after `failures` `restMs`, the pause before the next try; of all index files together the `titles`, those `withNumber`, with `noGenre`, `noYear`, `noRating` of their own, and those `filled`; and of what was asked the `requests` and their `kb`, `asked` `byNumber` (in `ownNumber` of them it was the title's own) and `byTitle`, `matched`, `secondLanguage`, `failed`, `left`. Since `CMP-08` also `forCountry`, the films found by name that were asked about once more; `afterNumber` and `foundAfterNumber`, the titles looked for by name because TMDB doesn't confirm their number, and those found; and `asked` and `matched` again for each step of the order, `recentAsked`, `recentFound`, then the same of `unconfirmed`, `others`, `widened`, `nameAlone`, `sample` and `again` (`../tmdb/plan.ts`); `several`, those that TMDB has more than one title for. `secondLanguage` is now any title by name that took more than one search. A title of two accounts counts twice among the first, once among the second.

Eight characters of the ID, enough to follow one index and not enough to ask for it. Never the server's address, the user name, a URL or a title. **Nor the query,** which is personal: a search that finds its index in memory writes no line but the request's own, and that one has the route's template. `for` says what it was opened for (§12), and `bytes` is what it takes in memory. `/health` counts `indexes`, `indexBuilds`, `residentIndexes` and `residentIndexMb`.

## 12. The search, and the indexes in memory (`CMP-03b`)

**One search** (`search.ts`): the matcher gives at most `limitPerKind` matches for each kind, the blocks they are in are read and unzipped (90 at most for 150 titles), and each title goes out as the contract has it, with its language tags: those of its categories, and those that `cleanTitle` took off its name (ADR-0019 §5), as on the cards of a list. The file has them for each title since format 2, so no name is read again for them, unless the rules for titles or languages have changed since it was made, or it is of format 1 (N6). It also has the matcher's `rank`, which a device needs to put the answers of several accounts in one order (`CORE-16`; ADR-0011 §2, AM-34). A title in two categories is one result, there while one of them is shown.

| Limit | Value | Why |
|---|---|---|
| The query | 100 characters, or 400 | No title needs more. The search field is to stop there too (`SEARCH_LIMITS` in `core/schemas`) |
| Its words | 16; the others are left out | Each costs a pass over the catalogue's distinct words. On the laptop, in the large catalogue: 16 words 0.16 to 0.18 s, 34 words 0.3 s, 5,000 words 2 s. A pasted sentence finds what its first words find |
| The body | 64 KB, or 413 | Hidden categories: the largest account measured has 458, 5 KB with IDs of 7 digits. There is room for 6,500 |
| Results | 50 of each kind, and 50 KB | The largest answer of the benchmark has 42 KB. Past 50, each kind loses its last titles, and a title that has no room alone is left out |
| Requests | 1,800 a minute from one device | 90 letters a minute in 20 accounts; it was 600, or 30 letters, which a person types (`CMP-08`) |

**One request searches one index.** A device with five accounts sends five requests at once. A search holds the event loop while it matches, 7 to 11 ms at the median; between two of them the handoff and the states get their turn. All five answers were there within 44 to 76 ms (P95). One request for five indexes would save nothing but HTTP, and would keep the first account's results until the last one's are there.

**The indexes stay in memory, within one budget** (`residents.ts`; ADR-0011 §6, AM-36). An index that is over the budget alone is searched, and stays alone.

- **An index is open for its titles alone, or for a search too** (`CMP-08` PR 9; `openTitles`, `openIndexFile`). The pages and the rail need its places, its positions and its facts; only a search needs its words, which are most of it and most of the work of opening it. So a page opens the small part, and a search the whole. Over the budget, **the words of the one unused for longest go first,** and it answers pages and rails as before; when no index has words left, the one unused for longest goes.
- **The titles' blocks stay on the disk,** for both. One read takes those asked for and the ones between: 0.2 to 2 ms more than from memory, where unzipping them takes 4 to 9 (*measured*, 1 to 150 titles). When another file stands there by then, from a build or a stretch, the request starts again with that one (`replaced`; R16): what is in memory isn't of it.
- **The words are one list of letters,** and a list of where each ends (`word-list.ts` in `core/search`), since `CMP-08`'s quick search. As strings they took twice the room, and Node's collector walked each of them: 41 ms for a collection with twenty accounts open, and 5 now. They are read from the file's text without `JSON.parse`, except when it has a backslash: a provider that cuts its names can leave half an emoji in a word, and JSON writes that as an escape (S19).
- **50 MB, as we count it:** the lists as they are, and three times the text of what stays JSON. That is the titles of about 30 accounts of the largest size (1.7 MB each). With their words it is 9 of them (5.1 MB each, 7.3 as strings) or 15 of `QA-04`'s (3.3 MB), and an invented household of twenty accounts with 20,000 to 45,000 titles each takes 44 MB, so all twenty stay (55 MB with the words as strings). With the blocks in memory it was 5 and 8 (9.6 and 5.9 MB), and 4 large ones within the 48 MB of before `CMP-08` (AM-80; below). The household's five accounts have about 168,000 titles together, which is two large ones.
- **The process grows by more than that,** and ADR-0011's 100 MB are for all of it. *Measured* with as many indexes as it keeps, after 300 searches in all of them: 67 to 80 MB above idle, and 81 to 87 since an index can be without its words (22 of them kept).
- **Three things keep it there.** *Unzipped blocks* are given back at once (`ArrayBuffer.transfer`): Node would let 60 MB of them gather first. *A collection after what is opened:* without it, five openings and their searches took the process 50 MB higher on the laptop. It waits until nobody asks any more, or until 12 MB have been opened (R20): twenty accounts asked together have about four collections, not twenty. *V8's young generation stays at 8 MB* (`main.ts`): a search makes much that lives for a moment, and V8 lets that space grow to 50 MB and keeps it while searches come. Without the last one the same benchmark stood at 118 to 133 MB. All three are Node's own ways, but the last two are flags of V8 (`--expose-gc`, `--semi-space-growth-factor`): a Node update that changes them shows in the benchmark. The collector is taken once in each thread, as it starts (`collect-garbage.ts`): the flag is the whole process's, and a build's worker needs it at the same moment as a search (review of #108; R11).
- **One file at a time is opened, and two requests at most are answered at a time** (R2). Five files opened together would need their room at the same moment. The second request is matched while the titles of the first are read and unzipped, which is not the main thread's work. While a build leaves room for one index, a file is opened only when nobody reads another (R18).
- **On staging, a build needs that room** (`MemoryMax` 384 MB): the indexes go before it starts, and while it runs one stays at most, so a search in another account opens its file again. Twenty rails asked together then open their twenty files at each question, as before `CMP-08` PR 9: the last one after 0.5 s on the build container (*measured* in the review of #292). Production keeps them all.
- **A new build takes over at the next search:** an index is used while its file is the one it was opened from (R5, R13, R16). A file that is damaged, or gone after 30 days, gives 404, and the device asks for a build.

**Measured,** `pnpm companion:memory`, six runs of each catalogue on the build container, the last one with the rank on each title: the largest answer is its. In two or three runs of each the machine was busy with other builds: those times are apart.

| | Limit | `QA-04` | The sizes of account-5 |
|---|---|---|---|
| Idle | 100 MB | 66 | 66, 67 |
| Build peak, alone | 300 MB | 215 to 232 | 230 to 256 |
| Build peak, five accounts searched without a pause | 300 MB | 241 to 262 | 269 to **296** |
| Resident indexes, all in use, above idle | 100 MB | 67 to 76 (9 indexes) | 77 to 80 (5) |
| Reload and first search, the fastest of 5 | 1,000 ms | 29 to 39; busy 160, 168 | 56 to 84; busy 270 |
| Search, P95 of 100 in French, English and Arabic | 200 ms | 10 to 22; busy 70 to 76 | 14 to 60; busy 80, 119 |
| Five accounts at once, P95 of all five answers | not judged | 44 to 54; busy 310, 347 | 61 to 76; busy 357 |
| The largest answer | 50 KB | 38 | 42 |

- **The 296 MB are the worst case we could make,** and no household does it: searches in five accounts without a pause, for as long as a build takes, on staging. On CI's machine the same runs with `QA-04` gave 250 and 274 MB.
- **Since the lists are weighed** (§6; two runs of each, 2026-12-24) the build peaks are lower with five accounts searched: 237 and 255 MB, and 255 and 258 with the sizes of account-5. Alone: 222 and 226, 219 and 227. The other rows are as above.
- **With the facts of `US-64`** (two runs of each before and after, 2026-12-24; the films of account-5's sizes have genres since). In one of the two runs with the facts the machine was busy: its times are apart.

| | `QA-04`, before | With the facts | Account-5, before | With the facts |
|---|---|---|---|---|
| Build peak, alone | 218, 221 | 223, 222 | 219, 222 | 230, 218 |
| Build peak, five accounts searched | 253, 241 | 254, 253 | 248, 252 | 255, 253 |
| Resident indexes | 70, 71 (9) | 65, 73 (8) | 80, 78 (5) | 80, 80 (5) |
| Reload and first search | 30, 29 | 38; busy 166 | 51, 47 | 58; busy 295 |
| Search, P95 | 11, 10 | 13; busy 76 | 15, 14 | 14; busy 90 |
| The file, in MB | 3.8 | 3.9 | 4.4 | 4.6 |

- **A device that closes its request** has the search done for nothing. It costs some milliseconds, and the limit of 1,800 a minute bounds it.
- UNVERIFIED: all of it on CT 110, and with a real catalogue (`CMP-04`).

**The last tens of MB of the peak** (`CHORE-CMP-20`). The peak is the moment when the longest list, 24 MB of films, is there as a text and parsed. Two things beside it weren't needed:

- **What the engine kept of the list before.** A collection leaves its memory with the thread, for later. `giveMemoryBack` asks for V8's last-resort collection before each list, which returns it to the system.
- **The text in pieces.** Decoded chunk by chunk, it was there twice when it was made one: with one letter outside ASCII, two bytes for each letter, each time. Now the bytes gather in one piece outside the heap, growing where it is, become the text in one step, and go before anything is parsed.

One after the other, with no search beside the build, medians of five runs: `QA-04` 225, 219, 215 MB; account-5's sizes 218, 217, 195. The first one also took away the runs that stood out, 237 and 243.

*Measured,* `pnpm companion:memory`, five runs before and after, in turn, on the build container (2026-12-25), in MB:

| Build peak | Before | After |
|---|---|---|
| `QA-04`, alone | 236, 220, 223, 236, 222 | 209, 209, 199, 211, 190 |
| `QA-04`, five accounts searched | 245, 272, 253, 254, 251 | 241, 247, 230, 244, 220 |
| Account-5, alone | 217, 216, 218, 216, 218 | 198, 200, 209, 196, 207 |
| Account-5, five accounts searched | 270, 258, 252, 256, 257 | 236, 230, 222, 236, 235 |

The other rows are as before, and so is the file's format. On CI's machine (`QA-04`, five accounts searched) five runs had 239, 263, 257, 249 and 244 MB, where the thirteen before, on other branches, had 259 to 292, 272 at the median.

**A category, page by page** (`pages.ts`, `CMP-05`; ADR-0011 §7). A device whose byte guard refuses a category asks for its titles here, 500 at a time, all pages at once: the first tells how many there are, then four at a time ([the brief](../../../../../docs/briefs/CMP-05.md) §4 says why).

- **The order is the provider's,** as in the file. The matcher's rows have the newest first, so a page takes the rows of the category's places and puts their positions in order: under 10 ms for 71,234 films, each time. Nothing is kept from one page to the next.
- **The category asked for comes first in each title's `categoryIds`,** as in the provider's own list of it. The device takes a title's language, and the films that Previous and Next walk, from the first. The file has the title's own order.
- **No second order in the file.** How many blocks a page opens depends on how the provider's list lies. *Measured* on `QA-04`'s titles (build container, 351 categories, 456 pages), with the list as it is and put in two other orders:

| The provider's list | Blocks of a page, P50 / P95 / most | A page, P50 / P95 / longest |
|---|---|---|
| Category after category | 1 / 2 / 2 | 1.6 / 8.4 / 18 ms |
| By date added | 11 / 105 / 139 | 2.9 / 42 / 82 ms |
| In no order: the worst case | 12 / 106 / 140 | 6.1 / 47 / 87 ms |

- **The first page of an index that isn't in memory opens it too,** as a search does: the reload measured above comes on top.
- **A category the index doesn't have** gives 200 with `total` 0, not 404: a 404 says that there is no index.
- **1,800 pages a minute from one device.** The longest list that a device takes is 189 pages, so nine of them.
- **A page is a use,** as a search is: the file stays another 30 days.
- UNVERIFIED: how real whole lists lie. docs/09 has their sizes, not their order.

**A smart category, page by page** (`titles.ts`, `US-64`). A device sends a filter, and what the household hides, to each of its accounts' indexes, and gets the titles that meet it, the newest first, 100 at most ([`core/app/smart/DESIGN.md`](../../../../../packages/core/src/app/smart/DESIGN.md) §5 has the reasons).

- **What a household sees is the search's rule, by the same function** (`shownPlaces`, `core/search`): one category that isn't hidden is enough, adult titles only when asked for. Test P3 asks a search, the lists and this route the same thing.
- **The limits are the search's:** a body of 64 KB, 50 KB for an answer. 1,800 requests a minute from one device, three times the search's and counted apart (below, at the twenty accounts). A page that is full loses its last titles, which the next one starts with; a title that has no room alone goes alone, so that a page always leads to the next.
- **400 for a condition that this build doesn't know,** with its name: the schema is strict, as the filter is.
- **An index of format 1** is opened, says that it has no facts, and gives 404. It isn't `broken`: it stays, and it isn't a use.
- **Nothing is kept from one page to the next,** and the last page takes as long as the first.

*Measured,* `pnpm companion:memory`, two runs of each catalogue on the build container (2026-12-24): five filters (three presets of films, one of series, every film) in five accounts, a third of the categories hidden, a hundred first pages and a hundred last ones, over HTTP.

| | Limit | `QA-04` | The sizes of account-5 |
|---|---|---|---|
| The titles of each filter | | 8,740; 5; 494; 1,019; 47,098 | 6,637; 207; 4,992; 1,171; 35,871 |
| The first page, P50 / P95 / longest | 100 ms (P95) | 5 / 8 / 12 ms | 4 / 6 / 7 ms |
| The last page, P50 / P95 / longest | 100 ms (P95) | 5 / 7 / 11 ms | 3 / 6 / 11 ms |
| The largest page | 50 KB | 27 | 27 |
| Resident indexes, searched and asked for pages | 100 MB | 69, 70 (8) | 79, 89 (5) |
| Build peak, five accounts asked both without a pause | 300 MB | 252, 255 | 251, 252 |

- **What to expect of a later run** (every one up to 2026-12-24, the review of #137 included): a page 6 to 16 ms at P95 and resident indexes 67 to 90 MB, on both machines. The build peak is 251 to 268 MB on the container and **269 to 293 on CI's machine** (eight runs, `QA-04`; the same code gave 269 and 286): it moves with the moment the collector runs, and had little room there under the 300, until `CHORE-CMP-20`.
- **The 89 MB don't grow.** Four runs before these stood at 84 to 90. Asked 4,800 times, five indexes of account-5's sizes stayed at 72 to 83 MB above idle, and at the same place for searches alone (75 to 79) and for pages alone (69 to 77).
- **The benchmark hides a third of the categories of `QA-04` only since then.** The mock provider's lists of categories are not those of its generated titles, so what it hid there held no title; it takes them from the titles now. So `QA-04`'s films have the languages of their names alone, which is why so few are "in French" here.
- UNVERIFIED: all of it on CT 110, and with a real catalogue.

**One of Salon's own categories, page by page** (`US-72` PR 5; ADR-0024 §6). The same route, limits and answers; a request says more. A title is in when the household sees it and one of these holds: it meets `where` (with `unsaid`, only if nothing gives it a language); one of its lists is in `alsoIn` and isn't hidden itself; it is marked adult and `alsoMarkedAdult` asks for those.

| Worked out | When |
|---|---|
| The genre and the year from the names of a title's lists; its languages, from its lists and its own marks | At the build, in the file (§5) |
| Which titles are in the lists asked for, hidden, or marked adult; that nothing says a language; how many titles each genre has | For each page, from what the file already had: no field more in it |

- **The lists are compared once for each distinct set of categories** (`doorsOf`, `pick-titles.ts`), not for each title: a thousand IDs cost what ten do.
- **A hidden list gives nothing,** also when it is asked for by its name. A title that a shown list has too is still found by the filter.
- **A title marked adult in an ordinary list** is in no answer, and in no count, without `includeAdultItems`; the adult entry has it (C4). Each index answers by its own provider's marks: the companion never learns that another account has the film unmarked. That is for the device to settle, which holds both cards (PR 6).
- **An index of before** answers all of it at once, by what the titles say themselves (C5): a film without a genre, in a list called "action", comes by `alsoIn` and not yet by its genre, and one without a year isn't under its list's year. It is ready, stays, and is built again when a device asks (§3, N9).
- **A device of before** gets the answer that it got (C6). After its account's next build, a filter by genre or by year finds the titles that only their lists place, too.
- **`features.salonTitles` promises every part of the contract:** a part added to `TitlesRequest` doesn't compile in test C7 until it is answered.

*Measured,* `pnpm companion:memory`, two runs of each catalogue on the build container (2026-12-25; it was busy with other builds, so the times move more than the code does). Four entries (its lists alone; French action; action with no language said; a year with its genres), each with 1,000 lists named, a third of the categories hidden, in five accounts, 80 first pages and 80 last ones. "Before" is the release without this, which has the smart categories alone.

| | Limit | `QA-04`, before | After | Account-5, before | After |
|---|---|---|---|---|---|
| A smart category's page, P95: first / last | 100 ms | 11 / 11; 80 / 69 | 17 / 15; 11 / 10 | 8 / 8; 11 / 10 | 9 / 11; 56 / 61 |
| An entry's page, P95: first / last | 100 ms | | 28 / 29; 8 / 7 | | 17 / 16; 54 / 58 |
| The largest page | 50 KB | 27 | 27 | 27 | 27 |
| Resident indexes, above idle | 100 MB | 74, 70 | 73, 73 | 90, 85 | 87, 84 |
| Build peak, five accounts asked both without a pause | 300 MB | 277, 276 | 282, 275 | 290, 267 | 255, 262 |
| The file, in MB | | 3.9 | 3.9 | 4.6 | 4.6 |

- **These build peaks are from before `CHORE-CMP-20`,** in both columns. The benchmark now asks for the entries of 12 and 22 accounts (below) before that build, and on CI's machine two runs with that stood at 296 and **308 MB**, above the 300. The build alone had not moved (236 MB, as on other branches).
- **With `CHORE-CMP-20`** (`QA-04`, three runs of each on the build container) it is 251, 224 and 221 MB after those entries, and 223, 232 and 240 without them: they make no difference there any more. The build alone is at 194 to 213.

**With 12 and 22 accounts a page was not within the 100 ms,** until the titles were opened alone (below). One request goes to each account at once, and the companion kept 8 indexes of `QA-04`'s size, or 5 of account-5's. Asked in turn, the one that is needed next was always the one that had just gone, so nearly every request opened its file again, one after another:

| An entry's first page in all accounts at once | `QA-04`, before | After | Account-5, before | After |
|---|---|---|---|---|
| 12 accounts: the first answer, P50 | 60, 63 ms | 86, 40 ms | 250, 133 ms | 103, 306 ms |
| 12 accounts: the last answer, P50 (longest) | 0.7, 0.9 s (1.2) | 0.8, 0.5 s (1.1) | 2.8, 1.2 s (3.2) | 1.1, 4.1 s (4.6) |
| 22 accounts: the first answer, P50 | 57, 67 ms | 79, 89 ms | 235, 119 ms | 184, 161 ms |
| 22 accounts: the last answer, P50 (longest) | 0.9, 1.6 s (1.9) | 1.3, 1.7 s (1.9) | 5.2, 2.1 s (6.3) | 2.9, 2.8 s (7.2) |
| Above idle, 12 and 22 accounts | 67 to 74 MB | 69 to 73 MB | 76 to 86 MB | 75 to 86 MB |

- **It isn't new, and it isn't the questions:** the smart categories had it before, and what a page works out is a few milliseconds of it. The memory holds, which is why the time doesn't.
- **It is the worst case:** 22 accounts that all have 81,000 titles. The five measured have 33,600 each on average (docs/09 §2.7).
- **Since `CMP-08` PR 9 the titles of all of them stay open** (below).
- UNVERIFIED: all of it on CT 110, and with a real catalogue.

**The rail of films, or the one of series, in one answer** (`shelves.ts`, `CMP-08` PR 5; ADR-0024 §6.1). How many titles are in each group, region and year, in one pass over the kind's rows. The route for titles opens what the rail counts: `origins`, `regions` and `undated` beside the filter, and `order: 'top'`.

- **Each number is the total of the page that opens its entry,** because both go through the same doors and the same filter (`pick-titles.ts`). Test S5 asks the page of every entry of six rails over 400 invented titles, hidden lists and adult titles included, and compares.
- **A file that no stretch has been through** has neither of the two lists. The first rail works the origins out from the names of the lists, once for all the titles that are in the same lists, as a stretch would write them, and keeps them with the index. It says `isSorted: false`, and nothing has a score.
- **The best first without sorting:** the titles are counted by score, which says where the first of each score goes. Of those with the same score, the newest first. The order and the scores are of the whole entry, a page is a cut of it, and nothing is kept between two pages.
- **Both answers say which writing of the file they are from,** `builtAt` and `filledAt`: a stretch can move a title between two pages.
- **The limits are the titles':** the body of 64 KB, 1,800 requests a minute, counted apart; 404 for format 1. A rail is far under 50 KB: 12 shelves of 130 years each have room (S7).
- **The log** has a request's line and no number of titles (S10).

*Measured,* `pnpm companion:memory` on the build container (2027-01-02), one run of each catalogue: three rails (the films; the films rated 7 and more that are action or comedy; the series) in five accounts, a third of the categories hidden. These files are as a build leaves them, so the first rail of each opened index also works the origins out from the lists' names. "48 MB" is a run of the day before, the last one with that budget; the route has changed in details since.

| | Limit | `QA-04` | Account-5, 48 MB | Account-5, 50 MB |
|---|---|---|---|---|
| A rail, P50 / P95 / longest | 100 ms (P95) | 4 / 36 / 63 ms | 116 / **207** / 267 ms | 5 / 74 / 118 ms |
| A smart category's first page, P95 | 100 ms | 12 | **142** | 9 |
| An entry's first page, a thousand lists named, P95 | 100 ms | 8 | **147** | 29 |
| A search, P95 | 200 ms | 13 | 182 | 52 |
| The largest answer | 50 KB | 38 | 42 | 42 |
| Resident indexes, all in use, above idle | 100 MB | 78 (8 kept) | 87 (4) | 86 (5) |
| Build peak, alone; five accounts asked all of it meanwhile | 300 MB | 194; 257 | 196; 260 | 206; 233 |
| The file, in MB | | 4.0 | 4.8 | 4.8 |

- **Why 50 MB and not 48:** with four large indexes kept, five accounts asked in turn open a file at every request: the rails and the pages are above their limit, and the searches near theirs. With five kept they are within, on a busier machine (an index opened in 162 ms, and in 97 the day before), and the memory above idle is the same.
- **12 and 22 accounts asked at once** were not within the limit, as above, and for the same reason: the last rail was there after 0.8 and 1.2 s with `QA-04` (P50), and after 4.0 and 7.4 s when every account was the largest one. Since PR 9 they are, below.
- **Beside a stretch** (`pnpm companion:films`, 133,647 invented titles in five accounts, a person asking all the time): 215 MB at the peak and 234 in the build that follows, of 300; rails 5 ms at P95, 225 at the longest, most of them from files that the stretch had sorted; searches 17 ms, pages 7. The same alone: 103 MB, and 31, 73 and 20 ms at P95, over far fewer requests.
- UNVERIFIED: all of it on CT 110, and with a real catalogue.

**About twenty accounts asked at once** (`CMP-08` PR 9; AM-82). Of two ways, this one:

- *The open indexes answer first,* whatever the order of the questions: with 7 kept of 20, still 13 files opened for each question of a household. Not done.
- *An index opens for its titles alone.* The small part of an index is 1.5 to 1.6 MB of 3.4 (`QA-04`) or 7.3 (account-5), and opens in 9 to 12 ms in place of 25 to 30, as *measured* in one process, in turn. So all twenty stay, and a search in them all takes the words away from each other, never an index (R15).

**1,800 pages of titles a minute from one device, and 1,800 rails.** It was 600, two a second in five accounts. In the rail by language and by year the focus rests on a row and its cards come: 40 rows in a minute are 880 pages with 22 accounts, and twice that with a second page of each. By the table below 22 first pages take 0.13 to 0.2 s, so a device that used all of it would take a quarter of the process's time at most. A loop is still stopped. The device asks less than that: an index that has nothing in a row isn't asked about it, and a 429 makes it wait for `Retry-After` ([ADR-0024](../../../../../docs/adr/0024-salon-categories.md) §6, §6.1). UNVERIFIED on CT 110.

*Measured,* `pnpm companion:memory`, 2027-01-02: 22 accounts of the same size, a third of the categories hidden. "Before" is `main` of the same day. On the build container one run before and two after, the first of these on a busy machine; on CI's machine three runs before and one after.

| 22 accounts asked at once, the last answer | `QA-04`, before | After: busy, then not | Account-5, before | After: busy, then not | CI (`QA-04`), before | After |
|---|---|---|---|---|---|---|
| A rail, P50 | 1.7 s | 71, 27 ms | 3.1 s | 34, 31 ms | 0.57 to 0.71 s | 25 ms |
| A rail, the longest of 8 | 2.6 s | 124, 99 ms | 3.6 s | 109, 75 ms | 0.66 to 0.82 s | 69 ms |
| An entry's first page, P50 | 1.3 s | 195, 174 ms | 2.4 s | 149, 127 ms | 0.66 to 0.84 s | 130 ms |
| A rail right after a search in all of them | | 146, 193 ms | | 185, 76 ms | | 68 ms |
| The first rails after a start, every file opened | | 2.8, 0.6 s | | 1.3, 0.6 s | | 0.45 s |
| The same, of files that no stretch has been through | | 2.9, 1.0 s | | 2.7, 1.4 s | | 0.5 s |

| | Limit | `QA-04`, before | After | Account-5, before | After |
|---|---|---|---|---|---|
| Resident indexes, above idle | 100 MB | 76 | 81, 83 | 90 | 86, 85 |
| Build peak, five accounts asked all of it meanwhile | 300 MB | 242 | 259, 260 | 239 | 255, 244 |
| A search, P95 | 200 ms | 26 | 44, 11 | 21 | 50, 74 |
| A page of titles, P95 | 100 ms | 40 | 27, 28 | 52 | 28, 28 |

- **The target was the last of twenty rails under 1 s.** From the second question on it holds by far, on a busy machine too. The first one after a start opens twenty files, one after another: 0.5 to 0.6 s, and more when the machine is busy or when a build has just made them all. From one question to the next nothing is opened, except what a build or a stretch has written since.
- **What the indexes held goes back to the system before a build** (`giveMemoryBack`, where a plain collection was; it stops the thread for 15 to 38 ms with the 50 MB full, where the plain one takes 6 to 21): with more of them in memory the benchmark's build otherwise peaked at 282 and 283 MB (`QA-04`, two runs on the build container), of 300.
- **Beside a stretch** (`pnpm companion:films`, as above, one run on the build container): 211 MB at the peak and 243 in the build that follows, of 300 (215 and 234 before); at P95 rails 5 ms, 69 at the longest (225 before), searches 18, pages 9. Alone: 104 MB, and 5, 21 and 5 ms.
- **A stretch that writes every file again:** the first one after a release that adds a list (`UI-23`, §5), and one every 8 days. *Measured* on the build container, 2027-01-02, with 600,000 invented titles in 20 accounts, each of them asked about before, and a person searching: the twenty files in 26 to 27 s, where a stretch that only looks through them takes 25 to 29. At the peak 278 to 286 MB (four runs), as the release before when it writes them all (281, 282, 282), and 267 to 275 when nothing is written. The files went from 29.0 to 32.0 MB, 5 bytes a title. Nothing is asked for it and the pass goes on where it was: its answers are in `titles.bin`.
- **The film of one title** (`filmOf`), read from the disk each time: 2.7 ms (P50) and 5.8 (P95) in an index of 84,000 titles, 1.1 and 2.2 in one of 27,000; the twenty one after another 20 ms (the same day, files in the system's cache).
- **The build's peak moves from run to run,** and little room is left under the 300 MB. On CI's machine five runs of `QA-04` since there is a rail: 266, 291, 274 MB before this, 262 and 285 with it. On the build container, this code: 259 to 275 in five runs. Who adds memory reads the highest. Staging's own limits are above it: 345 MB slow the process, 384 stop it.
- **A file's rail from its lists' names** is worked out once for as long as its index is open, and a search that adds the words keeps it (R17).
- UNVERIFIED: all of it on CT 110, and with a real catalogue.

**A search letter by letter, in about twenty accounts** (`CMP-08`). `pnpm companion:household` starts the built companion on two cores, as CT 110 has, with an invented household: 20 accounts, 650,000 titles, 55,000 distinct words, a third of the lists hidden. It asks each letter of four queries (a word with a mistake to come, an Arabic word with its article, three words, a word and a tag) in all accounts, four at a time as a device does. *Measured* on the build container, 2027-01-02, two runs of each in turn, the first beside other work:

| | Before | After |
|---|---|---|
| The first letter after a start: the first account's answer | 202, 63 ms | 76, 62 ms |
| The same: the last account's | 2.2, 0.8 s | 0.6, 0.5 s |
| Every other letter, the last account's answer: the median | 1,087, 697 ms | 126, **102 ms** |
| The same: the slowest letter's median | 2.0, 0.8 s | 421, 136 ms |
| The same: the longest of 160 | 3.0, 0.8 s | 505, 205 ms |
| Above idle, twenty indexes open | 72, 73 MB | 63, 65 MB |

- **The first letter, 1 s after Search opened: 154 ms** until the last account's answer, 157 at the longest of three starts, and 26 for the first account (the same day, on a quiet machine; 473 and 70 ms in the same run when nothing had been opened). Search asks each index for a text without a word as it opens (S26 of `core/app/search`): it finds nothing, and the index is open then. All twenty took 313 ms. While a build leaves room for one index, such a question opens none: each would push the last one out (S20).
- **1,800 searches a minute from one device, all of them used:** 8.8 s of the minute for twenty accounts, 4.9 ms each, and 12.7 s of work for the two cores, which have 120. With thirty such accounts, which don't fit in the 50 MB, 26 s and 40.5 s (*measured* there, one run of each, without a pause between two letters). The 600 of before took about 21 s with twenty accounts, when each letter opened the files (35 ms each, by the table above). That is with letters: a pasted text of 100 letters took 49 ms where a letter took 10, in one index of 81,000 titles on a busy laptop, so 1,800 of those are more than a minute holds. Nobody pastes 90 texts a minute. Past the limit a search gets 429, and the opened categories of that account answer on the device.
- **Where the time went:** the words of twenty indexes did not fit in the 50 MB, so each letter opened all the files again, and each opening had its collection of 41 ms: 0.8 s of a letter. Matching was 50 ms of it.
- **What is done:** the words as letters, so that they fit; one look at a row for the longest word that it must have, before the others are weighed; the tags from the file; the lists of an index unzipped side by side; the two bullets above on the collection and on two requests.
- **Nothing else changed:** 16,860 answers of the code before and after are the same to the byte, on five of these indexes: names, parts of names, mistakes, Arabic spellings, letters at random, hidden lists, six filters of films and series.
- **The budget of ADR-0011 §6 holds** (`pnpm companion:memory`, the same day): `QA-04`, two runs, 80 and 79 MB above idle with 22 indexes, and 274 and 268 at a build's peak with five accounts asked meanwhile; account-5, one run, 87 and 248. A search took 9 ms at P95 and 15, a file opened for its first search 25 and 43.
- **A household that doesn't fit** (about 23 such accounts and more, or one where a build runs on staging) opens files at each letter as before, in about 25 ms each.
- **A search that the next letter overtook** is still answered: four of them at most are in the companion then, a few milliseconds each. The device stops waiting for them, and never shows one (S4 and S5 of `core/app/search`).
- UNVERIFIED: all of it on CT 110, and with a real catalogue.

**The actors** (`UI-23` PR 4a and 4b; `US-75`; ADR-0024 §9.2; `../people/`). Who plays in one title, and the titles with somebody. The film database is asked at that moment (`people.ts`), by a client of its own beside the one of the passes; the index says which film of its a title is, and which titles are somebody's.

- **Never while an index is held.** Two requests at most are answered at a time (R2), and the film database may take its 10 s. So `cast` reads the title's number, lets the index go, and asks then; a question with `where.person` asks first, and opens the index with the list in its hands. So while the film database is silent, an account without an index has a 503 and not its 404. A test has a film database that never answers, and a search beside it.
- **A title whose older match waits to be asked about again has its row,** as long as that match stands. `films` has the number of both and doesn't tell them apart. That match already says in which entries the title is, and its year and its genres; without it a row would go for weeks each time a title comes to its 150 days. The pass puts a wrong one right, and the row with it.
- **`films` is read for each question,** and isn't kept with the open index: 5 ms among 133,647 titles, 8 at P95 (ADR-0024 §9.2), where keeping it would take 4 bytes a title of the 50 MB.
- **`order: 'year'`** puts the titles in the order of the facts' years (the title's own, else its lists', else the film database's), as `top` does with the scores, but those without one stay, at the end: an actor's films are all asked for. Of one year, the newest added first.
- **An index that no stretch has been through** answers `isSorted: false`; for `cast` the film database isn't even asked. During the very first long pass an index has `films` already, with zeros for the titles that weren't asked about yet: `isSorted` is true then, as for the rail, and a list may be short.
- **The ID of a person** is their number, enciphered (`person-id.ts`), with a key made from the one of the index IDs. One that doesn't read back is a 400 in a question of titles, because a 404 would say that there is no index; somebody whom the film database has no more gets an empty page.
- **In memory alone:** 7 days, 4 MB, the longest unused first out (`kept.ts`). `/health` counts `peopleKb`. What is too old goes when the next answer comes, and all of it when something else needs the room: below. So the 7 days are the most, and a night is the rule: a stretch starts at 01:00.
- **A key that is refused** (401, 403) gives a quick 503 for an hour, and then one question tries it again for the whole house (`known` in `people.ts`; ADR-0024 §9.2). `features.people` stays as it is.
- **The log** has `film database page question answered` or `… failed`, `module=people`, with `what` (`movie`, `series`, `person`), `ms` or the `code`: neither whom, nor a number of the film database's.
- **The photos** (`photo-client.ts`) are asked of the film database's image server, which is another host: without the owner's key, four at a time, a JPEG of 500 KB at most. A path is only one that the film database has just given. Where it is forgotten (a restart, a build, each night), that person is asked for once more, without their titles; both requests have the same 10 s. They stay for 7 days within 4 MB of their own, and not at all while an index is built or a stretch runs. 600 a minute from one address, counted apart.
- **The time of it:** the page of an actor's films took 5 to 8 ms at P95 in the measures below, once the film database had said what they played in, and 505 ms at the longest when it was asked again (by a stand-in on the same machine; the real one is UNVERIFIED).

**What is kept of the actors goes when the room is needed:** when a build starts, as the open indexes do, and when a stretch of the passes starts, then at each index file that it writes again. In a build an answer stays for a minute; beside a stretch it stays until the next file, and no photo stays during either. So at both peaks there is nothing of the actors but what was asked for a moment ago (`people-photos.test.ts` holds it). When more than 1 MB was held, the memory is given back at once, by a collection: left to itself, the engine would keep it. *Measured* on the build container, 2027-01-02 (`pnpm companion:films`, and with `--household`: 600,000 invented titles in 20 accounts), the memory full when the stretch starts and filled again as fast as one device may ask, and a person searching; the limit is 300 MB. First with the facts alone (PR 4a), on a quiet container:

| What is kept of the actors | Beside a stretch that writes every file again | In the build that follows |
|---|---|---|
| Five accounts: 4 MB, never emptied | 214 MB | 231 MB |
| Five accounts: **4 MB, emptied as above** | **209 MB** | **229 MB** |
| Household: nothing | 280 MB | 286 MB |
| Household: 4 MB, never emptied | 285 MB | 287 MB |
| Household: 16 MB, never emptied (12 of them a stand-in for photos) | **307 MB** | 309 MB |
| Household: **4 MB, emptied as above** (two runs) | **282, 282 MB** | **287, 294 MB** |

One run each but for the last. So 16 MB would be over the limit beside the heaviest stretch, and the limit isn't raised: the memory is emptied, and the photos have 4 MB, not 12.

**With everything** (PR 4b: facts, people's lists of 180 KB and photos; 8 MB). On a quiet container, in MB:

| Quiet, with everything | Beside the stretch | The build after |
|---|---|---|
| Five accounts | 211 | 233 |
| Household | 285 | 299 |
| Household, again | 288 | 300 |

So the household is within the limit with nothing to spare. The one quiet run without the actors, above, had 286.

Then the household in four pairs, while four endless loops take processors, as another job on the machine would. Pairs 1 and 2 began with the run without the actors, pairs 3 and 4 with the other. All eight runs, in MB:

| Under four loops | Without the actors: beside the stretch, the build after | With everything |
|---|---|---|
| Pair 1 | 276, **308** | 273, 295 |
| Pair 2 | 280, 299 | 277, **313** |
| Pair 3 | 274, 278 | 283, 300 |
| Pair 4 | 286, **303** | 269, 288 |
| The median | 278, 301 | 275, 297.5 |

- **The actors add nothing that shows:** the median of the build is 3.5 MB lower with them, which is chance. Two runs of one kind are up to 30 MB apart, so four pairs can't show a few MB more or less.
- **Under the loops the process passes 300 MB by itself:** two of the four runs without the actors did, and one of the four with them. The loops are harsher than a normal day on CT 110 (UNVERIFIED).
- **What the benchmark leaves out:** it asks for a photo as the route does, but not through it. So the base64 of one answer, of some 14 KB, isn't in it.

**What the process takes by itself** (to look at next, in a pull request of its own). Without any actors the household's build reached 284 and 292 MB on a busy machine, in two runs before these, and 286 on a quiet one. A log of the process each 100 ms said that the peak comes in the build that follows the stretch, or just after it, when the main thread holds 31 MB in all and nothing of the actors. The rest is the build's worker, and what the system hasn't back from the stretch: the process had 135 MB before it, and 185 to 221 once it was over. With 12 MB of photos, before they were cut, four runs gave 283, 291, 298 and 304.

UNVERIFIED: on CT 110, and with the real film database.

## 13. The implementation of the builds

About 3.5 agent-days, each pull request at most 400 lines of code. The specifications began as `it.todo` in `search-index.spec.test.ts`; all of them are tests now, next to the code.

| PR | In this order | Specifications | Size |
|---|---|---|---|
| **1. The file** | `core/search`: `packRows` and the engine over packed rows (`searchEngineOf`) as two exports, `createSearchEngine(rows)` unchanged. Then `index-file.ts` | F1–F7: tests now (F8 and F9 with `CHORE-SEARCH-17`) | S–M |
| **2. The guard** (beside 1) | `outbound.ts`, on loopback servers and the mock; the mock learns a redirect of the API | G1–G12: tests now | S–M |
| **3. The build** | `holdsSecret` exported by `core/sources/xtream`; `build.ts` on the mock; `index-worker.ts`, `run-build.ts`; the second bundle, `build.ts` of the companion, `check-companion-build` (a third file) | B1–B16: tests now (B17 with `CHORE-SEARCH-17`) | M |
| **4. The module** | `IndexBuildRequestSchema` in `core/schemas`; the settings, `companion:dev` and the smoke test's; `index-files.ts`, `builds.ts`, `module.ts`; health; README; the benchmark over the API, with `bench/stub/` deleted | M1–M20: tests now (M21 with `CHORE-SEARCH-17`) | M |

**What the next items find ready**
- **`CMP-05`:** built (§12).
- **`CORE-16`:** the answers of §2 and §3; the account in use first, one build at a time, 503 means later; the device's own host in place of `source.invalid`. For the search: `SearchRequestSchema`, `SearchResultsSchema` and `SEARCH_LIMITS` in `core/schemas`; `createIndexCalls` has no `search` yet; 404 means ask for a build.
