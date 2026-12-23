# The index builds (`CMP-03a`): design

What the companion does between "a device sends an account's login" and "a file can be searched". The item is [docs/briefs/CMP-03a.md](../../../../../docs/briefs/CMP-03a.md); the decision it rests on is [ADR-0011](../../../../../docs/adr/0011-whole-catalogue-search-index.md) §1, §6 and §7, inside the guards of [ADR-0010](../../../../../docs/adr/0010-home-server-services.md) §3. *Measured* means on a prototype of this design in the real companion (the build container, Node 26.13.1); from §6 on, *the real build* is the code of this folder.

## 1. The files

| File | Runs in | What it does | Now |
|---|---|---|---|
| `types.ts` | both | The API's answer, the worker's input and messages, the parts' interfaces | here |
| `rules.ts` | main | What a request gets, and an index's state: pure | here, tested |
| `identity.ts` | main | The index ID | here, tested |
| `address.ts` | worker | Which addresses may be connected to: pure | here, tested |
| `rows.ts` | both | Format 1: the header, an item's row, the host taken out | here, tested |
| `index-file.ts` | both | Writes a file; opens one: header, matcher, a block of items | here, tested |
| `outbound.ts` | worker | The guard: a `HttpTransport` on `node:http` and `node:https` | here, tested |
| `build.ts` | worker | Provider in, part file out: a function of its dependencies | here, tested |
| `index-worker.ts` | worker | The worker's entry: checks its heap, runs `build.ts`, speaks to the main thread | here, tested |
| `run-build.ts` | main | Starts the worker with its limits, stops it, says how it ended, removes its part file | here, tested |
| `clock.ts` | both | Core's `Clock` on Node's own time | here |
| `builds.ts` | main | The one build, and the ones that ended badly a moment ago | PR 4 |
| `index-files.ts` | main | The folder: the finished files, and the clean-up | PR 4 |
| `module.ts` | main | The routes, the settings it needs, the health counts | PR 4 |

The folder is `search-index` because `modules/index.ts` is the list of modules; the module's name, and so its path, is `index`. The module sets no feature: `searchIndex` is `false` until `CMP-03b` adds the search, so no device calls anything here before.

## 2. The API

| Request | Answer |
|---|---|
| `POST /api/v1/index/builds` with what `CompanionClient.index.ensure` is given, `{ type, config, secrets }` | **202** `building`: started or joined. **200** `ready` or `failed` (§3). **503** `build-running`, `Retry-After: 15`. **400** `invalid-body` with the names of the fields |
| `GET /api/v1/index/:indexId` | **200** the state; **404** `not-found` |
| `POST /api/v1/index/builds/:indexId/cancel` with `{}` | **204**, always |

- **The ID is in the first answer.** It needs no request to the provider (§4), so the device can store it, close its screen and ask again tomorrow.
- **Progress is a step, not a percentage:** `categories`, `live`, `movie`, `series`, `saving`. Panels rarely send a list's size, and the films take most of the time: a bar would stand still, then jump. "Reading the films" is true at any moment.
- **`cancel` is a `POST`** because `HttpRequest.method` has no `DELETE` (a contract), and answers 204 for anything: the device wants the build gone, and it is.
- **Limits:** a body of 2 KB; 10 `POST /builds` a minute from one device. The state has the companion's own 300 a minute.
- **A fresh index is not an access check.** Whoever knows the server address and user name gets `ready` with any password. It gives them the same as the household's network already does (ADR-0010: no login), and the search's answers hold no login.

## 3. The states, and one build at a time

`rules.ts` is the whole table; `rules.test.ts` reads as one.

| What is known of this index | `POST /builds` | `GET` |
|---|---|---|
| It is being built | 202 `building`, joined | `building` |
| A file of less than 6 h | 200 `ready` | `ready` |
| Its last build failed or was stopped less than 5 min ago | 200 `failed` | `failed` |
| An older file, or nothing | starts: 202. If another index is being built: 503 | `ready`, or 404 |

- **`builtAt` means it can be searched**, whatever the state. A refresh and a failure both keep the last good file, so the search never goes away because an update does.
- **Why the second account isn't queued.** Its login would wait in the server's memory while another build runs; US-37 AC3 allows it "only while the build runs". The device keeps its own logins and asks again: the account in use first, the others after (`CORE-16`).
- **Why a failure rests for 5 minutes.** Two devices with Search open would otherwise ask a provider that refuses them in a loop. A stopped build rests too: it was stopped for a film (§8), and the phone in the next room would bring it back at once. The price: a search opened in those minutes looks in the categories already opened, as it does before the first build.
- **Except after `AUTH_REFUSED`, for another login** (review of PR #91; PR 4, M20). The index ID holds no password, so a corrected one would be told `AUTH_REFUSED` for 5 minutes. The companion keeps an HMAC of the refused login in memory for that time: the same login rests, another one builds.
- **All of it but the file is in memory.** After a restart an unfinished build has never been: the device gets 404 or the older index, and asks again.

## 4. Which index is whose

**The ID** is the first 32 hex characters of an HMAC-SHA256, with this instance's own key (`SALON_INDEX_HMAC_KEY_FILE`), of the source key and the user name. It is the second of the two rules of ADR-0011 §1, because the first one needs G0-9 (do two accounts of one panel have the same stream IDs?), and G0-9 was never measured ([docs/09](../../../../../docs/09-gate0-results.md)); no tool may measure it now (OD-08).

- **What it costs:** a trial account that replaces another on the same panel gets a build of its own, under two minutes, and the old file goes after 30 days.
- **What changes if G0-9 passes:** a second rule signs `['catalogue', source key, fingerprint]`. The first word keeps the two rules' IDs apart, so old files stay valid until they age out. The first answer then takes as long as the category lists, a second or two. Devices change nothing: the ID is opaque to them, and they keep the one the last answer gave.

**Several accounts (OD-14, OD-15).** 07 §6.2 row 4 wants one search in every account, while ADR-0011 §6 allows one resident index. This item builds files and keeps none in memory, so **no ADR amendment is needed now, and one is needed before that search is built** (ADR-0020 §9 says so too). What this design leaves open for it:

- one index and one file per account; no file says that another exists;
- a resident index of 20 to 35 MB (§7): five accounts at 100 to 175 MB, where one JSON row per title, the format ADR-0011 had in mind, took 109 to 140 MB *each*. The amendment can weigh "a few residents, so many MB together" instead of one;
- a file opens in under 0.1 s, so even with one resident, five accounts one after another are half a second and not two;
- the matcher answers with positions, an index at a time: a route that takes several IDs is an addition.

Its grouping of the same film across accounts (ADR-0020 §2) is the device's: the server never learns that two accounts belong to one household.

## 5. The file, format 1

`<indexId>.rows` in `SALON_INDEX_DIR` (the folder 0700, the file 0600), described at the top of `rows.ts`:

1. **a line of JSON:** the format, `builtAt`, the counts, the categories with their language tags and number of titles, and the sizes of what follows;
2. **the matcher's prepared rows,** seven gzip members: `packRows` makes them once, at the build, and `searchEngineOf` searches them as they are read back. The words, the places and the ranges are JSON; the lists of numbers are four bytes a number, the smallest first, and are copied when read: a buffer may start where a typed array can't;
3. **the items,** 500 to a gzip block. A search answers with positions; `position / 500` is the block. A resident index keeps the blocks compressed.

- **Why not one JSON row per title,** as `QA-15`'s stub had: it does not fit (§7).
- **The format's number** covers the words too. `core/search` and `core/domain/text` decide them, the query is cut by the same code *today*, and a file made by last month's would quietly miss titles. So does the layout, and so do the language tags of the categories. Test F7 (`index-format.test.ts`) fails when one of them changes for its fixed names, and says what to do. A file of another format is removed at the start; the device finds a 404 and asks for a build.
- **Written beside, then renamed:** `<indexId>.part`. A file that has its name is whole.
- **Opening one never throws, and says why there is no index.** `other-format` and `broken` (cut, damaged, sizes that don't add up): the file can go. `unreadable`: the disk refused, and the file may be good. A block is unzipped when a title of it is asked for, so a damaged one is found then: that search fails as `broken`, too.
- **Its sizes are bounded before anything is read:** a header of 4 MB, a file of 64 MB that is exactly as long as its header says, 32 MB for one member unzipped, and for the lists no more than the counts need. The writer keeps to the same limits, so a catalogue that passes one fails its build. 85,807 titles with 95,000 different words take 44 KB, 5 MB and 2 MB.

**What is not in it (US-37 AC4).** The login: a title or category whose text holds the user name or the password, as it is or percent-encoded, once or more, is left out and counted, where that is 8 characters or longer (a shorter one can be an ordinary word). A picture's address that holds it goes, and the title stays. The host: panels serve their own logos, so a list is full of it. `hostHider` puts `source.invalid` in its place, also where it is percent-encoded inside another address (a picture resizer's), before the matcher's words are made, and the device puts its own host back (`CORE-16`, `CMP-05`). Nothing else says whose it is: no nickname, no expiry date, no source key, and the ID is an HMAC.

**What stays:** the hosts of other picture servers. A result without its poster would not be worth showing, and a public picture host names no account. So do a sibling or the parent of the account's own host (an account on `line.provider.example`, logos on `provider.example`), and the host where it isn't readable as one: in base64, or as the name of a file (`provider.example.png`).

## 6. The worker

- **In:** `BuildInput` as `workerData`, with the last good file's counts (§9). The main thread keeps no reference to it, so the login ends with the worker. `env: {}`, no flag of the process, and what it prints is thrown away.
- **Out:** `step`, `log` (the source's lines, the login and the host already masked) and `end`. The number of broken entries is read from the source's own warning, `DATA_PARTIAL`: `listAllItems` doesn't return it, and the port is a contract.
- **To stop it, the main thread ends it** (`terminate()`): on `cancel`, after 5 minutes, and when the companion stops. A message would wait until a 23 MB `JSON.parse` is over; ending it closes the connection and frees the login at once. A worker that is ended cleans nothing up, so `run-build.ts` removes the part file, once the worker is gone and whatever ended it, unless the build ended well. While `saving` there is nothing left to spare the provider, and `cancel` lets it finish.
- **Its heap:** `maxOldGenerationSizeMb: 150`, `maxYoungGenerationSizeMb: 24` (`QA-15` §8), after `v8.setFlagsFromString('--max-old-space-size=0')`, because the units' flag overrides the limits. *Measured:* with the flag left on, a worker's limit is 536 MB in production; cleared, 174. So **the worker reads its own limit first** (`v8.getHeapStatistics()`) and refuses to build when it is above that: a Node update that changes this shows as a failed build, not as a companion the kernel kills. `pnpm build:check` runs the bundled worker without limits and expects that refusal.
- **What the limit does not hold, measured on the real build.** ADR-0011 §1 says that a worker out of memory fails that build only. That is so for every list of titles we made, up to the 100 MB of text (§7). It is not for a list of millions of tiny values, which only a broken or a hostile panel sends: `JSON.parse` is native code, takes far more memory than the text, and is not stopped at the worker's limit. Of `[[],[],…`, 10 MB failed the build alone (the process at 360 MB); **15 MB ended the whole companion** (V8 aborts, exit 134). Of `[{"a":1},…`, 30 MB failed the build alone at 393 MB, 60 MB at 673 MB, which is over both units' `MemoryMax`, and 90 MB ended the process. systemd starts it again after 2 s and the last good files are there, but a phone's transfer to a TV is lost, and the next build of that account ends it again. A limit on the bytes would refuse real catalogues first (the largest is 24 MB), and one on the number of values still lets long keys through: neither is in the code. What does hold is a **child process** in place of the worker, which costs a second Node (about 40 MB, *inferred*) and an amendment of ADR-0011: the TL's to decide, before `CORE-16` lets a device ask for builds.
- **Its own bundle:** `index-worker.mjs` beside `server.mjs`, from a second Rolldown build. Two entries of one build would share a third file with a hash in its name, and a release has a fixed list of files (`tools/check-companion-build.ts`).

## 7. Memory and time, measured

| | Limit | `QA-04`, 85,807 titles | The sizes of account-5 (docs/09 §2.7), 81,262 titles |
|---|---|---|---|
| Build peak, whole process | 300 MB | 234, 243 | 241, 252 |
| Resident index, above idle | 100 MB | 20, 21 | 35, 35 |
| Reload | 1,000 ms | 36, 38 | 42, 51 |
| The file | | 3.8 MB | 4.0 MB |
| Reading the titles a search found | | 25 ms (76 blocks) | 1 ms (4 blocks) |

The same two catalogues, with the same real matcher, in the other formats:

| Format | Build peak | Resident | Reload |
|---|---|---|---|
| A JSON row per title, read into objects (ADR-0011's words) | 232–243 | **124–140: too much** | 330–339 |
| The same in blocks | 222–224 | **126–129: too much** | about 300 |
| Words and items apart, both read into objects | 224–225 | **109–120: too much** | 241 |

`QA-15`'s 74 to 80 MB were a stand-in's, without the matcher. The items as objects are what costs; now none is made.

- **The real build** (PR 3, the two bundles, on the build container): `QA-04` in 3.1 to 3.3 s, at **226 to 234 MB** in five builds, with the heap of either unit; the file is 3.9 MB. That is a process that only builds, 64 MB before it: PR 4's benchmark measures it in the companion.
- **Plain `JSON.parse` stays** (ADR-0011 §6 asks). It reads the largest list the household has (71,234 films) and the largest measured (57,910 films, 21.8 MB). The real build still fits 115,000 films, with descriptions of 20 words too, at 256 and 273 MB. At 144,000 (150,000 with descriptions) the worker runs out of memory, the build fails and the process, at 250 to 285 MB, goes on. Above 100 MB of text the guard refuses the list. If a real account gets there: ask for that kind category by category, which needs no contract; a streaming parser would need one (`HttpResponse` gives a text).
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
| A kind that has categories and had titles in the last good file, and none now | `UNKNOWN`: the same, for one kind |
| More than 100 MB; the worker out of memory (§6 has the exception) | `CATEGORY_TOO_LARGE`; `UNKNOWN` |
| The worker crashes, or its heap has no limit | `UNKNOWN` |
| The disk is full | `STORAGE_FULL` |
| A broken entry in a list | none: it is skipped and counted, as in the app |
| A kind without categories | none: its list isn't asked for, and its count is 0 |
| Stopped by a device | `failed` without an `error` |
| The companion restarts | nothing is left of the build; the part file goes at the start |

**A kind that comes back empty** (review of PR #91). A panel in trouble answers `[]` for one list as easily as for all, and the films would be gone from the search until the next build. So `BuildInput.last` carries the last good file's counts, and the build fails with `details: 'no-title'`. The first build of an index has nothing to compare with and takes what it gets. The price: a provider that really empties a kind, and keeps its categories, would never get a new index while the household searches the old one. So `builds.ts` gives `last` only for a file less than 7 days old (PR 4, M19): after a week the empty list is believed. A provider that takes the categories away too gets a count of 0, as before: then the panel says itself that there is no such kind.

## 10. The folder, and the settings

- **30 days without use** (US-37 AC4): a file's modification time is its last use, written when a build is asked for and when it is searched, once an hour at most. `builtAt` is in the header, so nothing else needs it.
- **The clean-up** runs at the start, once a day, and after a build: other formats, parts left behind, 30 days; then, over `SALON_INDEX_DISK_BUDGET_MB`, the longest unused first, never the file just built. At 4 MB each the budget is far away; it is there for the day it isn't.
- **Settings:** `SALON_INDEX_DIR`, `SALON_INDEX_DISK_BUDGET_MB` and `SALON_INDEX_HMAC_KEY_FILE` are on the server since `INF-7`. They become required. A folder or a key that can't be read, or a key shorter than 32 bytes (`createHmac` takes an empty one without a word, and the IDs could be guessed), stops the start, and `salon-activate` puts the last release back. `companion:dev` makes both in a temporary folder.

## 11. What is logged

One line when a build starts and one when it ends, with the source's own between them:

```
index build started   index=3f2a9c01
index build ended     index=3f2a9c01 ok=true ms=48213 live=6000 movie=71234 series=8573 skipped=12 bytes=3984211
index build ended     index=3f2a9c01 ok=false ms=90112 step=movie code=PROVIDER_UNREACHABLE status=504
```

A failure's `details`, a word of ours, is on the line too: `code=PROVIDER_UNREACHABLE details=not-allowed` is a refused address, `timeout` the 5 minutes, `out-of-memory`, `heap-limit` and `no-title` tell the `UNKNOWN`s apart.

Eight characters of the ID, enough to follow one index and not enough to ask for it. Never the server's address, the user name, a URL or a title. `/health` counts `indexes` and `indexBuilds`.

## 12. The implementation

About 3.5 agent-days, each pull request at most 400 lines of code. The specifications are in `search-index.spec.test.ts`; each PR turns its own into tests, next to the code.

| PR | In this order | Specifications | Size |
|---|---|---|---|
| **1. The file** | `core/search`: `packRows` and the engine over packed rows (`searchEngineOf`) as two exports, `createSearchEngine(rows)` unchanged. Then `index-file.ts` | F1–F7: tests now | S–M |
| **2. The guard** (beside 1) | `outbound.ts`, on loopback servers and the mock; the mock learns a redirect of the API | G1–G12: tests now | S–M |
| **3. The build** | `holdsSecret` exported by `core/sources/xtream`; `build.ts` on the mock; `index-worker.ts`, `run-build.ts`; the second bundle, `build.ts` of the companion, `check-companion-build` (a third file) | B1–B16: tests now | M |
| **4. The module** | `IndexBuildRequestSchema` in `core/schemas`; the settings, `companion:dev` and the smoke test's; `index-files.ts`, `builds.ts`, `module.ts`; health; README; the benchmark over the API, with `bench/stub/` deleted | M1–M20 | M |

**What the next items find ready**
- **`CMP-03b`:** `index-file.ts` opens a file in under 0.1 s; one resident index, dropped before a build on staging (ADR-0011 §6); the search's answer from the blocks; `searchIndex: true`; a hundred searches in the benchmark.
- **`CMP-05`:** the categories and their numbers in the header, each title's categories in the matcher, 500 titles to a block.
- **`CORE-16`:** the answers of §2 and §3; the account in use first, one build at a time, 503 means later; the device's own host in place of `source.invalid`.
