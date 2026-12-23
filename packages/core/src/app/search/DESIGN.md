# The device's search: one account, or all of them (CORE-16)

`US-37` needs one thing from here: type a text, get at most 50 channels, 50 films and 50 series, from every account of the household, in an order that doesn't move under the remote. This file says how, and why. The shapes are in `types.ts`, the rules that need no clock and no network in the files beside it, with their tests. The rest is specified in `search.spec.test.ts` and built by §12's pull requests.

## 1. The parts

| Part | Thread | What it does |
|---|---|---|
| `SearchService` | main, Search's lazy chunk | One visit while the screen is open: the pause, one request per account, one list |
| `AccountIndexes` | main, the same chunk | Which account has an index; asks for one, follows it, stops it. Made at the first Search and kept for the app's life: it must still stop a build after Search has closed (§4) |
| `coverage.ts`, `builds.ts`, `exclusions.ts`, `found.ts`, `cards.ts` | main | The pure rules (this pull request) |
| `CatalogueRepository.searchCached` | data worker | The fallback: the same matcher over the categories cached on the device (§9) |
| The companion | server | An index per account and its search (`CMP-03a`, `CMP-03b`) |

**One request per account.** The companion could merge the accounts by itself if one request named several. It doesn't, for two reasons: it would learn which accounts belong to one household, and the grouping would exist twice, because the accounts without an index are merged on the device anyway.

**Whose accounts.** Under All accounts, those that take part, the account in use first (`AccountsView.takingPart`). With one account chosen, or one saved, that one, whatever its state. Channels of the other accounts only while Live TV shows them too (`GroupedLiveSetting`): one choice of the household, one meaning.

## 2. One search, step by step

1. `type(text)` at each change of the field. Nothing is asked until 300 ms without a change (US-37 AC2). `submit()`, the keyboard's Search key, asks at once.
2. A text without a word (nothing, spaces, a dash) empties the list at once and asks nobody. **One letter is searched** like any other text: the matcher took at most 26 ms (P95) for it on the whole catalogue, and 50 results after one letter are what a person expects on a TV, where each letter costs several presses.
3. The text goes as typed, trimmed, cut at 100 characters. **Arabic has no path of its own**: the matcher normalises it (US-38 AC5 to AC9), on the server and in the worker, so the device never does it a third time.
4. A new text aborts the requests of the one before. Each search also has a number, and an answer with an older number is dropped: an abort that comes too late changes nothing. That is the rule that makes "never overtaken" true; the abort only saves work.
5. The results of the text before stay on screen until the first answers to the new one (05 §4.15.1). `SearchView.query` says which text the cards answer, so the screen never writes "No matches" for a text nobody has answered yet.
6. Each account's request: its index if there is one, else `searchCached`. When an index becomes ready while a text is on screen, that account is asked again and its cards join.
7. **The companion doesn't answer** (3 s, 03 §6.2; no second try): that account's opened categories are searched instead, and for 30 s all of them, without asking the companion again. Else each text would wait 3 s. A 404 says the index is gone: it is forgotten, a build is asked for (§4), and the opened categories answer.

## 3. What the screen says, in one line

Each account searched is in one of three states (`coverageOf`):

| State | When |
|---|---|
| **Whole** | The companion has an index of it. An old one counts, and so does one whose refresh runs, was stopped or was refused: the last good index stays (ADR-0011 §1) |
| **Soon** | No index yet, its first build runs or its turn comes |
| **Opened categories only** | No companion; or the build was refused by the provider, or stopped by another screen; or the account is expired, was chosen by itself and never had an index |

The line takes them together (`scopeLineOf`); the words, English and French, are in 05 §4.10:

| The accounts searched | The line |
|---|---|
| All whole | none |
| None whole, one or more soon | "Full search will be ready in about a minute…", "in a few minutes" for several |
| The same, two minutes after the build began | "…is taking longer than usual (reading the films)…": the step replaces a promise that is no longer true |
| None whole, none soon | "Search is limited right now…" |
| Some whole, one soon | names it: "In “Trial Monday”, only categories you've opened are searched for now." With more: "In 2 of your accounts…" |
| Some whole, the others opened categories only | the same without "for now" |

- **What will change comes before what won't**, when an account is soon and another refused. When the last index is there, the line turns to the refused one.
- **It never says why.** "Refused", "expired" and "stopped" ask for something that isn't done on this screen; the accounts' page says them already (US-07).
- **An expired account isn't mentioned under All accounts**: it is left out there as everywhere, and the chooser marks it (US-69 AC5). Chosen by itself it is searched, with its index if it has one, and no build is asked for: its provider would refuse.
- **With one saved account** the words are 05's from before; no name shows (US-69 AC8).

## 4. When a build is asked for

**Only while Search is open** (orchestrator, 2026-12-23), never by a timer or at start, until the owner has tried a build beside a film. ADR-0011 §5's other occasion, a quiet moment, comes later and changes one caller.

- **Who needs one:** an account without an index, or with one of more than 24 h (US-37 AC3), that takes part and whose source the companion can index. The companion answers `ready` at once within 6 h of the last build, whichever device asked for it, so a second TV costs the provider nothing.
- **In which order:** the account in use, then the saved order, **one at a time**. The companion refuses a second one anyway (503 `build-running`). `ensure` is asked for the next one only when the one before has ended.
- **"Later":** 503 and 429 come with `Retry-After`; every account of the plan waits that long, since the reason is the house's one build and not the account.
- **While it runs:** `status` every 3 s. A build of a minute costs 20 answers of 200 bytes. A question without an answer is asked again; after 5 minutes, the companion's own limit, the device stops asking.
- **Refused or failed:** not again while Search is open. The provider has just said no.

**A film or a channel starts here** (AGENTS.md rule 4). Whatever the state of Search, `AccountIndexes` sees the playback leave `idle`, sends `cancel` for the build it had asked for, and doesn't wait for the answer: the film is never delayed. Nothing is asked for until the playback is `idle` or `failed` again. The companion won't start a stopped build for 5 minutes, and the device doesn't ask before.

**Another screen stopped it:** `failed` without an `error`. It isn't asked for again until Search opens the next time: a film has just started over there.

**Search closes in the middle.** The build that runs goes on: it is the companion's, it takes a minute, and stopping it would throw away what the provider has already sent. The accounts whose turn hadn't come aren't asked for. If a film starts within 5 minutes, `cancel` still goes. Opened again, Search asks `ensure` again: it joins the build, or gets `ready`.

**What is kept:** `Account.indexRef`, the index ID and when it was built, in the account's own record (`salon-library`, ADR-0007), written when an answer has `builtAt`. It goes with the account, by itself. It is an HMAC, no secret, and is useless without the companion. When an account's login is replaced it is dropped if the host **or the user name** changed; today's code looks at the host only, and a new trial on the same server would search the old one's list. A build in progress isn't kept.

## 5. Several answers, one list

**All accounts at once,** at most four requests, the account in use first. One after another would make the last account wait for the others.

**Shown together, or after 400 ms.** The list waits for every account, 400 ms at most, then shows what is there. Later answers join. Shown one by one from the start, the list would be drawn again two or three times in the first half second, which costs a slow TV more than the wait. 300 ms of pause, 400 at most of waiting and 280 of merging (§10) stay under US-37 AC2's second.

**The order** is US-38 AC4's across the accounts: the rank, then the most recently added, then the accounts' order. For that an answer must say each hit's rank. **This is the one contract change** (`SearchHit.rank`). What else was looked at:
- *Taking one of each account in turn:* a near match of one account would stand before the exact title of another.
- *Running the matcher again on the hits, on the device:* it gives the same ranks, for one more copy of the matcher on the main thread or a trip through the worker.
- *The accounts one after another, each with its own rows:* five accounts would show the same film five times. That is what the household asked not to see (OD-14).

**The list keeps still.** `hold(kind, count)`: the first `count` cards of a kind don't move any more. The screen gives the cards up to the last one it shows, as soon as the person is among them: the remote's focus is in the results, a finger has touched them, the pointer is over them. While the focus is in the field nothing is held, and a late exact title can still come first. A held card can gain accounts; it keeps its poster and opens the same thing (`placed`).

## 6. The same title in several accounts

The rules are ADR-0020's (§2.3, §4.6), not new ones. Two titles are one card when they are an `exact` match: the same title key, years equal or both unknown, a language in common or none known on both sides. Anything less sure stays two cards.

- **Channels** are grouped as Live TV groups them, `HD` and `FHD` of one account included. A person who sees one row there would not understand three here. Who types "brivo hd" gets the HD ones only: a channel's tag is required (`US-38`).
- **Films and series** are grouped across accounts only. In one account, two copies are two posters in Movies too, and "larkhollow 4k" must find the 4K one.
- **A card opens the best match,** then the account in use's. So "4k" opens the copy in 4K even when the account in use has the other one. The other accounts' copies are one step away, in the page's and the player's Sources (US-65).
- **At most 50 cards after grouping** (US-37 AC1). Each account is asked for 50, so several accounts never give fewer films than one would. For channels they can: 50 hits of one account may be 20 rows.
- **What it can't do:** when an account's copy is not among its own best 50, the card doesn't name that account. The page's Sources finds it.

Under one account nothing is grouped, exactly as in its lists.

## 7. What a household doesn't want to see

The visibility rule stays where it is (`LibraryChoices.isVisible`: adult, the person's own ticks, the languages). `exclusionsOf` asks it for every category of the account's three lists, and sends the IDs of those it hides, per kind: a category ID means something only within its kind. `includeAdultItems` is the library's own switch.

- **The lists come first.** They are the ones Live TV, Movies and Series read, cached 6 h. On a device that has never opened an account, the first Search reads three small lists of it. They are read when Search opens, not at the first letter.
- **A kind whose list can't be read isn't searched.** Nobody could say what to leave out, adult categories first.
- **Checked again on the answer** (`isItemVisible`), for a category the provider has added since the list was read and for a tick changed meanwhile.
- **Size:** about 8 bytes an ID. The household's list hid 140 of its 351 categories: about 1 KB. All 458 categories of the largest list measured (docs/09) hidden: 4 KB. It goes with every request, because the companion keeps no preference (ADR-0011 §1).

## 8. A result opens as in a list

`foundItemOf` makes an `AccountItem` of a hit, what every list of several accounts holds: the account, its library key, the item, its tags.

- **The host:** the companion writes `source.invalid` in place of the provider's host in names and addresses (`CMP-03a`). The device puts the host of the account's own `sourceKey` back, in the four fields that can have it. Pictures then come from the provider directly, as everywhere (AGENTS.md).
- **The routes are today's:** `#/movie/:id`, `#/show/:id` and `#/play/live/:id`, with `?acc=` when the account isn't the one in use (ADR-0020 §12). The page loads its details from that account, as when browsing.
- **CH+ and CH−** after a channel walk the cards of the search (US-20 AC1: the list one started from): `zapEntriesOfRows` takes them as they are. **Next film** follows the film's own category (US-70 AC2).
- **Back** brings the list as it was: the navigation stack keeps the `SearchView`, `open(view)` shows it at once and asks its text again.

## 9. The accounts without an index: the data worker

`searchCached(request)` answers from the item lists cached on the device, with the same matcher, so an account's results don't change when its index comes; there are only more.

- **Prepared once, in parts.** A row is made for each item of a cached category (`searchRowOf`), 500 at a time, and packed. Between two parts the worker answers its other calls: a list or a play never waits for the search. On Chromium 79 slowed 6 times a part takes 150 ms.
- **When:** at the first `searchCached` of an account. The service sends one with an empty `q` when Search opens: it prepares and finds nothing. Typing with a remote takes longer than that.
- **How much:** the most recently opened categories first, at most 20,000 items for all the accounts together, about 10 MB. Beyond, the oldest ones aren't searched.
- **How long:** a category that is loaded again is prepared again. Everything is let go 60 s after the last call.
- **An item of several categories** is found once, with its best rank.
- **Protocol:** one row more in the RPC table, `catalogue.searchCached`, op `search`, under a `lookup` hold like the grouped lists' reads, in the turns they share. The request and the answer are the contract's. Nothing runs on the main thread, and no category is downloaded for a search (US-37 AC8).
- **Cancelling:** `searchCached` has no signal in the frozen `core/data/api.ts`. Until it has one, a newer call for the same account ends the older one between two parts, and the older one rejects. The empty `q` serves for that too, when Search closes. **Change wanted** (a contract pull request, not made here): `searchCached?(request: SearchRequest, o?: { readonly signal?: AbortSignal }): Promise<SearchResults>`.

## 10. Weight and time

**Measured** on Chromium 79 (the snapshot of `pnpm smoke:old-chromium`), headless on the laptop, main thread, CPU slowed 6 times as elsewhere for the TV. Synthetic films of `QA-04`, each word ended in one of 100 ways and two tags a title, which makes more distinct words than a real list.

| | Not slowed | Slowed 6 times |
|---|---|---|
| Rows made for 5,000 items; 20,000 | 0.15 s; 0.46 s | 1.1 s; 3.1 s |
| The longest part of 500 | 22 ms | 151 ms |
| The same lists read from IndexedDB | 0.03 s; 0.14 s | 0.15 s; 0.7 s |
| One search in 20,000 items: usual; longest | 5–18 ms; 58 ms | 37–124 ms; 299 ms |
| Three kinds merged into cards: 1, 2 and 5 accounts of 150 hits | 10, 16, 16 ms | 84, 128, 233 ms (first time 279) |

- **Merging five accounts is over the 200 ms a task may take on the TV.** So each kind is merged in a task of its own, channels first: under 100 ms each.
- **In one task,** the largest category measured (6,676 films) would take 2 s to prepare: hence the parts of 500.
- **UNVERIFIED on the owner's TV.** The factor 6 is an assumption, and a slowed laptop doesn't have the TV's memory.

**Weight** (minified, gzip): these rules 2.3 KB beside what the app already has. The service and the calls bring Search's chunk to an estimated 7 KB before the screen, of the 60 KB a lazy chunk may have. The matcher adds 2.0 KB to the worker's file and nothing elsewhere. **The first download gets nothing:** the root loads all of it the first time Search opens.

## 11. What the others provide

**`CMP-03b` (the search's route):**
1. `rank` and `langTags` on each hit. The matcher knows the rank and doesn't say it yet: §12, PR 1.
2. **Room for several indexes.** Five accounts search at once, and ADR-0011 §6 keeps one index in memory: each search would load the others again, 17 to 112 ms each. An index takes 20 to 33 MB (measured), so the 100 MB that one may take hold about three. Proposal: 100 MB **for all of them**, the least recently searched out first. That amends ADR-0011 §6, with `CMP-03b`'s own figures.
3. A body of at least 32 KB (§7), and a rate limit of its own: five accounts and a text every 300 ms is more than the 300 requests a minute a device has in all.

**`IndexStatusSchema`:** an `error` that a newer server added is dropped, and `failed` without an error means "stopped". It should be read as `UNKNOWN`. One line of `core/schemas/companion.ts`, in PR 3.

**The TL, before a first build on a real account:** a worker or a child process for the build (AM-33).

## 12. The implementation

About 5 agent-days. Each pull request turns its part of `search.spec.test.ts` into tests beside the code, at most 400 lines of code.

| PR | In this order | Size |
|---|---|---|
| **1. The matcher says the rank** (L3) | `core/search/engine.ts`: `SearchMatches` gives `{ at, rank }` in place of positions. Its two callers with it: `server/companion/src/modules/search-index/index-file.ts` and the two benchmarks. `rows.ts` takes `SOURCE_HOST` from `core/search`, where the device has it now. Before `CMP-03b` | S |
| **2. The fallback** (L2, BE-1) | `core/data/search-cached.ts`; `catalogue-repository.ts`; the row of `core/rpc/data-client.ts`; its cache read by last use. On the synthetic catalogue; the figures of §10 again, from the real code in a worker. Beside 1, on a copy of its type | M |
| **3. The indexes** (L3) | `AccountServices.keepIndexRef` in the accounts' own queue; `replace` drops the reference when the user name changes; the schema's `UNKNOWN`; `createAccountIndexes` on `builds.ts`. Against `companion:dev`, whose index module is there | M |
| **4. The service** (L3) | `index.search` in `core/app/companion/index-calls.ts`; `createSearchService`. After 1, 2, 3; against the real route once `CMP-03b` is there | M |
| **5. The root** (L5, with `US-37`) | `apps/web/src/search.ts`, a lazy chunk like `handoff.ts`: makes both, gives them the playback's state, keeps `AccountIndexes` for the app's life. No screen: that is `US-37` | S |

`US-37` can start on a fake of `SearchVisit` as soon as this design is merged.
