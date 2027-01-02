# The device's search: one account, or all of them (CORE-16)

`US-37` needs one thing from here: type a text, get at most 50 channels, 50 films and 50 series, from every account of the household, in an order that doesn't move under the remote. This file says how, and why. The shapes are in `types.ts`, the rules that need no clock and no network in the files beside it, with their tests. The rest is specified in `search.spec.test.ts` and built by §12's pull requests.

## 1. The parts

| Part | Thread | What it does |
|---|---|---|
| `SearchService` | main, Search's lazy chunk | One visit while the screen is open: the pause, one request per account, one list. `search-service.ts` has the visit, `account-search.ts` one account's answer, `index-search.ts` what the companion's refusals and its silence mean |
| `AccountIndexes` | main, the same chunk | Which account has an index; asks for one, follows it, stops it. Made at the first Search and kept for the app's life: it must still stop a build after Search has closed (§4) |
| `coverage.ts`, `builds.ts`, `exclusions.ts`, `found.ts`, `cards.ts` | main | The pure rules |
| `CatalogueRepository.searchCached` | data worker | The fallback: the same matcher over the categories cached on the device (§9) |
| The companion | server | An index per account and its search (`CMP-03a`, `CMP-03b`) |

**One request per account.** The companion could merge the accounts by itself if one request named several. It doesn't, for two reasons: it would learn which accounts belong to one household, and the grouping would exist twice, because the accounts without an index are merged on the device anyway.

**Whose accounts.** Under All accounts, those that take part, the account in use first (`AccountsView.takingPart`). With one account chosen, or one saved, that one, whatever its state. Channels of the other accounts only while Live TV shows them too (`GroupedLiveSetting`): one choice of the household, one meaning.

## 2. One search, step by step

**Before the first letter** (`CMP-08`; S26). The companion opens an index at its first search, and twenty of them take it half a second. So when Search opens without a text, each account that has an index is asked once for a text without a word, four at a time: nothing is found, and the index is open. The first text aborts what still runs, and so does leaving: four questions at most are then in the companion. An account whose index comes later is asked then, once: the companion is known late after a reload, and a build may end meanwhile. A companion that is away ends it; an index that is gone or refused leaves the others theirs. Nothing is said or remembered of either: the next text asks as if nobody had. These questions have turns of their own, so that the account in use is the first to get a text.

1. `type(text)` at each change of the field. Nothing is asked until 300 ms without a change (US-37 AC2). `submit()`, the keyboard's Search key, asks at once.
2. A text without a word (nothing, spaces, a dash) empties the list at once and asks nobody. **One letter is searched** like any other text: the matcher took at most 26 ms (P95) for it on the whole catalogue, and 50 results after one letter are what a person expects on a TV, where each letter costs several presses.
3. The text goes as typed, trimmed, cut at 100 characters. **Arabic has no path of its own**: the matcher normalises it (US-38 AC5 to AC9), on the server and in the worker, so the device never does it a third time.
4. A new text aborts the requests of the one before. An answer to a search that is over is dropped, whatever became of its request: an abort that comes too late changes nothing. That is the rule that makes "never overtaken" true; the abort only saves work.
5. The results of the text before stay on screen until the first answers to the new one (05 §4.15.1). `SearchView.query` says which text the cards answer, so the screen never writes "No matches" for a text nobody has answered yet. The same text asked again by the Search key keeps each account's cards until that account has answered again. `error` is there only when no account could answer, and the cards before stay then too.
6. Each account's request: its index if there is one, else `searchCached`. When an index becomes ready while a text is on screen, that account is asked again and its cards join, also when its opened categories couldn't answer. So are all of them when a companion comes (§4).
7. **The companion doesn't answer** (3 s, 03 §6.2; no second try), or Caddy says in its place that it isn't there (502, 504): that account's opened categories are searched instead, and for 30 s all of them, without asking the companion again. Else each text would wait 3 s. After that the next text, or the Search key on the same one, asks it again. The line says it all that time (§3).
8. **It answers no.** A 404 says the index is gone: it is forgotten, a build is asked for (§4), and the opened categories answer. A 429, a 503 or a 500 is about this account and this text: the opened categories answer it, the line says so, and the next text asks again.

## 3. What the screen says, in one line

Each account searched is in one of three states (`coverageOf`):

| State | When |
|---|---|
| **Whole** | The companion has an index of it. An old one counts, and so does one whose refresh runs, was stopped or was refused: the last good index stays (ADR-0011 §1) |
| **Soon** | No index yet, its first build runs or its turn comes |
| **Opened categories only** | No companion; **or it didn't answer the last search for this account**, whatever index is kept; or the build was refused by the provider, or stopped by another screen; or the account is expired, was chosen by itself and never had an index |

The line takes them together (`scopeLineOf`); the words, English and French, are in 05 §4.10:

| The accounts searched | The line |
|---|---|
| All whole | none |
| None whole, one or more soon | "Full search will be ready in about a minute…"; "in a few minutes" for several, or for one that a film stopped and that rests first (§4) |
| The same, two minutes after the build began | "…is taking longer than usual (reading the films)…": the step replaces a promise that is no longer true |
| None whole, none soon | "Search is limited right now…" |
| Some whole, one soon | names it: "In “Trial Monday”, only categories you've opened are searched for now." With more: "In 2 of your accounts…" |
| Some whole, the others opened categories only | the same without "for now" |

- **What will change comes before what won't**, when an account is soon and another refused. When the last index is there, the line turns to the refused one.
- **A companion that stops answering is said** (US-37 AC5). `available` can't tell: it is what `/capabilities` said once, and it stays true. So the service keeps, for each account, whether the companion answered its last search (`CoverageFacts.unanswered`). No answer, a refusal, or the 30 s in which nobody is asked (§2, steps 7 and 8): the account is `limited`, and stays so until a search of it is answered. An account without an index is asked no search: after the 30 s, its build says again how it goes. All of them unanswered: "Search is limited right now…". One of them: that one is named.
- **It never says why.** "Refused", "expired" and "stopped" ask for something that isn't done on this screen; the accounts' page says them already (US-07).
- **An expired account isn't mentioned under All accounts**: it is left out there as everywhere, and the chooser marks it (US-69 AC5). Chosen by itself it is searched, with its index if it has one, and no build is asked for: its provider would refuse.
- **With one saved account** the words are 05's from before; no name shows (US-69 AC8).

## 4. When a build is asked for

**Only while Search is open** (OD-23 item 2) or a smart category whose list stays on screen (OD-27; [`../smart/DESIGN.md`](../smart/DESIGN.md) §6), never by a timer or at start, until the owner has tried a build beside a film. The rules are the same for both, and "Search is open" is said of either below. Each says who it is (`IndexScreen`), so the one that closes late stops nothing that the other has just asked for. ADR-0011 §5's other occasion, a quiet moment, comes later and changes one caller.

- **Is there a companion?** The app asks `/capabilities` once, after its first screen. If the companion was starting again just then, the answer stays null, and a TV can stay on for days. So **`AccountIndexes` asks again when Search opens, if the last answer was a failure (a 404 too) or is missing, then 30 s after each answer, until one says yes or Search closes.** Never while Search is closed. A yes makes `available` true: the builds below are asked for, and a text on screen is asked again. The handoff's screens read the same answer, so they come back with it. The log says the same outcome once, not every 30 s.
- **Who needs one:** an account without an index, or with one of more than 24 h (US-37 AC3), that takes part and whose source the companion can index. The companion answers `ready` at once within 6 h of the last build, whichever device asked for it, so a second TV costs the provider nothing (once more after a release with other title rules: ADR-0011, AM-40).
- **In which order:** the account in use, then the saved order, **one at a time**. The companion refuses a second one anyway (503 `build-running`). `ensure` is asked for the next one only when the one before has ended.
- **"Later":** 503 and 429 come with `Retry-After`; every account of the plan waits that long, since the reason is the house's one build and not the account.
- **While it runs:** `status` every 3 s. A build of a minute costs 20 answers of 200 bytes. A question without an answer is asked again; after 5 minutes, the companion's own limit, the device stops asking.
- **A 404 of `status`:** the companion has started again in the middle, or the build failed more than 5 minutes ago while this device slept (`CORE-01e`). `ensure` is asked once more in the same visit, and no third time.
- **Refused or failed:** not again while Search is open and searches that account, also when the others change meanwhile. The provider has just said no. An account that leaves the search and comes back (All accounts, one account, All accounts) is asked for again: for 5 minutes the companion answers with the same refusal, then it asks the provider.

**A film or a channel starts here** (AGENTS.md rule 4). Whatever the state of Search, `AccountIndexes` sees the playback leave `idle`, sends `cancel` for the build it had asked for, and doesn't wait for the answer: the film is never delayed. Nothing is asked for until the playback is `idle` or `failed` again. A `cancel` that got no answer goes again with the next start.

**After the film, a stopped build is asked for once at once** (`CHORE-SEARCH-17`; review of #117): the device may not know that it was over. Search closes in the middle of a build, the build ends, and a film starts within 5 minutes: `cancel` goes for nothing, and the index is there. The same for a build that ends between two questions, that was being saved, or whose `cancel` was lost. So when nothing plays any more and Search is open, `ensure` goes in its turn: `ready`, and the account is searched whole at once; `building`, and it is followed. Else the companion says `failed` without an `error`, because it won't start a stopped build for 5 minutes, counted from the end of its worker, which `cancel` waits for. **From this device that is its own stop** (`PlannedBuild.restsUntil`), and `ensure` goes again once the rest is over. The device counts from its own `cancel`, so it waits 10 s more: asked before, it would be told "stopped" again. The line says "in a few minutes" from the start. Nothing is asked for beside the film, and `ensure` rather than `status` because the login may have been replaced meanwhile: then the index of before is no longer this account's.

**The film starts while `ensure` is in the air.** A build is this device's from the moment `ensure` is sent, not from its answer. Until then there is no index ID to cancel, and the plan still says `waiting`. The login is read first and the playback looked at once more before sending, so this lasts one trip to the companion, or 10 s at most.
- **The answer comes and something plays:** if it says `building`, `cancel` goes at once with its ID, and nothing is followed. The account rests like after any build stopped here. If the film has already stopped, the build is followed as usual.
- **The answer is lost** (10 s, or the link was cut): the companion may have started the build, or not. If the account had an index before, its ID is known (`indexRef`; the same login gives the same ID): when something plays, or starts within 5 minutes, `cancel` goes with it. Not after a 4xx or a 503: those are the companion's own refusals, and it started nothing. **Without one this device can't stop the build,** which ends by itself: after a minute as a rule, after 5 at most. `ensure` isn't sent again to learn the ID: where no build runs, it would start one beside the film. As after any `ensure` without an answer, nobody else is asked until Search opens again; `ensure` then joins the build or gets `ready`.

**Another screen stopped it:** `failed` without an `error`, and this device stopped nothing in the last 5 minutes. It isn't asked for again until Search opens the next time: a film has just started over there.

**Search closes in the middle.** The build that runs goes on: it is the companion's, it takes a minute, and stopping it would throw away what the provider has already sent. The accounts whose turn hadn't come aren't asked for. If a film starts within 5 minutes, `cancel` still goes. Opened again, Search asks `ensure` again: it joins the build, or gets `ready`.

**What is kept:** `Account.indexRef`, the index ID and when it was built, in the account's own record (`salon-library`, ADR-0007), written when an answer has `builtAt`. It goes with the account, by itself. It is an HMAC, no secret, and is useless without the companion. When an account's login is replaced it is dropped if the host **or the user name** changed; today's code looks at the host only, and a new trial on the same server would search the old one's list. An answer to an `ensure` that left before the replace isn't written either. A build in progress isn't kept.

## 5. Several answers, one list

**All accounts at once,** at most four requests, the account in use first. One after another would make the last account wait for the others.

**Shown together, or after 400 ms.** The list waits for every account, 400 ms at most, then shows what is there. Later answers join. Shown one by one from the start, the list would be drawn again two or three times in the first half second, which costs a slow TV more than the wait. 300 ms of pause, 400 at most of waiting and 280 of merging (§10) stay under US-37 AC2's second. Accounts asked again once a list was whole (§2, step 6) are waited for in the same way: together, and 400 ms at most.

**The order** is US-38 AC4's across the accounts: the rank, then the most recently added, then the accounts' order. For that an answer must say each hit's rank. **This is the one contract change** (`SearchHit.rank`). What else was looked at:
- *Taking one of each account in turn:* a near match of one account would stand before the exact title of another.
- *Running the matcher again on the hits, on the device:* it gives the same ranks, for one more copy of the matcher on the main thread or a trip through the worker.
- *The accounts one after another, each with its own rows:* five accounts would show the same film five times. That is what the household asked not to see (OD-14).

**The list keeps still.** `hold(kind, count)`: the first `count` cards of a kind don't move any more. The screen gives the cards up to the last one it shows, as soon as the person is among them: the remote's focus is in the results, a finger has touched them, the pointer is over them. While the focus is in the field nothing is held, and a late exact title can still come first. A held card can gain copies; it keeps its poster and opens the same thing (`placed`). It can lose one too: a film without a year, when an account's index brings a second copy of it (§6).

## 6. The same title in several accounts

The rules are those of the screens where one browses, not new ones: a person who sees one card there would not understand three here.

- **Channels** are grouped as Live TV groups them (ADR-0020 §4.6), `HD` and `FHD` of one account included. Who types "brivo hd" gets the HD ones only: a channel's tag is required (`US-38`).
- **Films and series** are grouped as Movies and Series group them (`CORE-20`: ADR-0020 §13.1, `../sources/cards/DESIGN.md` §2), by the same code, `createCardJoin`: the title and the year agree. **Neither the language nor the quality makes a second card** (OD-25 item 1), so a film in French and in English is one, and so are one account's HD and 4K. Without a year, copies join only across accounts, in one language, and only from an account that has a single one: when it has two, nobody can say which of them the other account's is. "A single one" is said of its answer, 50 at most, not of its whole catalogue.
- **A card opens the best match,** then the account in use's. So "4k" opens the copy in 4K, and "vostfr" the subtitled one, even when the account in use has another one first. The other copies are one step away, in the page's and the player's Sources (US-65, US-71). This order is the search's own: in a grid the first copy is the first that came. So is the card's key, its first copy's, which a held card keeps (§5).
- **At most 50 cards after grouping** (US-37 AC1). Each account is asked for 50, so several accounts never give fewer titles than one would. The cards can be fewer than 50 all the same: 50 hits of one account may be 20 channels, or 30 films in HD and in 4K.
- **What it can't do:** when an account's copy is not among its own best 50, the card doesn't name that account. The page's Sources finds it.

Under one account nothing is grouped, exactly as in its lists.

## 7. What a household doesn't want to see

The visibility rule stays where it is (`LibraryChoices.isVisible`: adult, the person's own ticks, the languages). `exclusionsOf` asks it for every category of the account's three lists, and sends the IDs of those it hides, per kind: a category ID means something only within its kind. `includeAdultItems` is the library's own switch.

- **The lists come first.** They are the ones Live TV, Movies and Series read, cached 6 h. On a device that has never opened an account, the first Search reads three small lists of it. They are read when Search opens, not at the first letter.
- **A kind whose list can't be read isn't searched.** Nobody could say what to leave out, adult categories first. The lists are read once a visit; one that failed is read again for a text asked 30 s later, or at once when the Search key is pressed.
- **Checked again on the answer** (`isItemVisible`), for a category the provider has added since the list was read and for a tick changed meanwhile.
- **Size:** about 8 bytes an ID. The household's list hid 140 of its 351 categories: about 1 KB. All 458 categories of the largest list measured (docs/09) hidden: 4 KB. It goes with every request, because the companion keeps no preference (ADR-0011 §1).

## 8. A result opens as in a list

`foundItemOf` makes an `AccountItem` of a hit, what every list of several accounts holds: the account, its library key, the item, its tags.

- **The host:** the companion writes `source.invalid` in place of the provider's host in names and addresses (`CMP-03a`). The device puts the host of the account's own `sourceKey` back, in the four fields that can have it. Pictures then come from the provider directly, as everywhere (AGENTS.md).
- **The routes are today's:** `#/movie/:id`, `#/show/:id` and `#/play/live/:id`, with `?acc=` when the account isn't the one in use (ADR-0020 §12). The page loads its details from that account, as when browsing.
- **CH+ and CH−** after a channel walk the cards of the search (US-20 AC1: the list one started from): `zapEntriesOfRows` takes them as they are. **Next film** follows the film's own category (US-70 AC2).
- **Back** brings the list as it was: the navigation stack keeps the `SearchView`, `open(view)` shows it at once and asks its text again. The focus comes back on a card, so **all the cards of that view are held from the first moment** (§5), until the screen's own `hold` or another text. **But for what this search wouldn't find:** the copies of an account that isn't searched any more (expired, deleted, another view chosen, channels that Live TV no longer groups) and those their library hides now go before the list shows, and are looked at again once the visit has read its category lists. A card without a copy left goes; one that loses its first is the next one's.

## 9. The accounts without an index: the data worker

`searchCached(request, { signal })` answers from the item lists cached on the device, with the same matcher, so an account's results don't change when its index comes; there are only more. Built in PR 2: `core/data/search-cached.ts`, one for all the sessions of the data runtime.

- **Prepared once, in parts.** A row is made for each item of a cached category (`searchRowOf`), 500 at a time, and packed. A category of more than 500 is read in a turn of its own.
- **In turns.** All the calls share one queue. Before each turn the worker answers what else has arrived, and finishes the reads it has begun: a list from the cache takes several steps of IndexedDB, and would wait for a part at each of them. So a list or a play waits for one part at most (§10). A search among many parts ends its turn after 100 ms.
- **When:** at the first `searchCached` of an account. The service sends one with an empty `q` when Search opens: it prepares and finds nothing. Typing with a remote takes longer than that.
- **How much:** the most recently opened categories first, at most 20,000 items for all the accounts together, about 12 MB. Beyond, the oldest ones aren't searched. A category refused as too big for the device isn't either. To search a category doesn't count as opening it.
- **How long:** a category whose list has changed is prepared again (its content hash says so). An account that is closed, or whose cache is cleared, is let go at once, and everything 60 s after the last call.
- **An item of several categories** is found once, with its best rank. Between two of one rank, the most recently added comes first, then the one of the category opened last.
- **16 words at most:** those after are left out, counted by `foldWords`, as the companion's `SearchRequestSchema` does (#104). A rank compares only between answers to the same words.
- **Protocol:** one row more in the RPC table, `catalogue.searchCached`, op `search`. The caller asks under a `lookup` hold like the grouped lists' reads, in the turns they share (PR 4). The request and the answer are the contract's. Nothing runs on the main thread, and no category is downloaded for a search (US-37 AC8).
- **Cancelling:** by the signal the other reads have. The caller's promise rejects at once, and the worker stops before its next turn. The parts already made stay for the next text, which goes on from there.

## 10. Weight and time

**Measured** on Chromium 79 (the snapshot of `pnpm smoke:old-chromium`), headless on the laptop. Synthetic films of `QA-04`, each word ended in one of 100 ways and two tags a title, which makes more distinct words than a real list.

**The fallback, from the built data worker** (PR 2), its lists in IndexedDB and asked through the RPC. Slowed 6 times: its process shares one core with another that takes five sixths of it (a fixed piece of work in the worker took 6.1 to 6.4 times as long).

| | Not slowed | Slowed 6 times |
|---|---|---|
| All prepared, reads included: 5,000 items; 20,000 | 0.2 s; 0.7 s | 1.2 s; 3.5 s |
| A part of 500: half of them; 95 in 100; the longest | 9; 21; 40 ms | 51; 138; 210 ms (252 in one run) |
| One search in 5,000 items: half; 95 in 100 | 10; 25 ms | 48; 154 ms |
| One search in 20,000 items: half; 95 in 100; the longest | 20; 46; 76 ms | 108; 286; 519 ms |
| **Asked for while it prepares.** A play: half; 95 in 100; the longest | 7; 21; 21 ms | 31; 131; 134 ms (189 in one run) |
| A cached list of 200: the same | 12; 29; 29 ms | 52; 224; 290 ms (alone: 22; 35 ms) |

- **Neither waits for more than one part.** Without the pause for the reads already begun, that list took 275 ms half of the time and 584 ms at worst, slowed.
- **20,000 items take 12 MB** of the worker's memory, not the 10 estimated.
- **100 small categories in place of 4 large ones** cost about the same, slowed: 3.8 s to prepare, the longest part 76 ms, half of the searches under 137 ms.

**The rules on the main thread** (the design), the CPU slowed 6 times by the browser:

| | Not slowed | Slowed 6 times |
|---|---|---|
| Three kinds merged into cards: 1, 2 and 5 accounts of 150 hits | 10, 16, 16 ms | 84, 128, 233 ms (first time 279) |

- **Merging five accounts is over the 200 ms a task may take on the TV.** So each kind is merged in a task of its own, channels first: under 100 ms each.
- **With the grids' rule** (§6, PR 1 of `CORE-20`), the films of five accounts, 50 of each, on `QA-04`'s names. Before and after in the same run, the least disturbed of ten, slowed 6 times:

  | | Before | After |
  |---|---|---|
  | Every film has its year: the first merge; half of the next ones; the longest | 82; 31; 78 ms | 72; 31; 67 ms |
  | None has: the same | 81; 32; 80 ms | 221; 86; 151 ms |
  | None has, and every name ends in its language (`… [FR]`): the same | 77; 30; 82 ms | 340; 139; 224 ms |
  | The three kinds, one after another: the first merge with years; without | 273; 272 ms | 253; 484 ms |
  | Memory held by an answer, three kinds, with years; made on the way | 102 KB; 5.6 MB | 133 KB; 4.8 MB |

  A film without a year is slower because its language is part of its key, and is read in its name. So **where no film has a year, the first merge passes 200 ms**, and with a language behind every name a later one can. How many real films have none is UNVERIFIED. If a TV shows it, an account's names can be read when its answer arrives (`keyCopies`), in a task of its own. An answer holds more because more copies are on its cards.
- **In one task,** the largest category measured (6,676 films) would take over a second to prepare: hence the parts of 500.
- **UNVERIFIED on the owner's TV.** The factor 6 is an assumption, and a slowed laptop doesn't have the TV's memory.

**From the last key to the cards** (`pnpm companion:search`): the test build's worker and CSP in today's Chromium, the real companion, the mock provider's three small accounts, one of them slow and one refused. The 300 ms of the pause are in every figure. The lowest and the highest of the runs, five to seven a figure, on a build server that others use too: with nobody else on it (`CHORE-SEARCH-17`, two runs of each) the cold search takes 326 ms, and 342 and 345 slowed. The 540 are from the review of #118.

| | Not slowed | The page slowed 6 times |
|---|---|---|
| Cold: one account by its index, two by their opened categories | 326 to 540 ms | 342 to 701 ms |
| Warm: two by their index, the refused one by its opened categories | 306 to 495 ms | 312 to 576 ms |
| Without the companion, the first text after it went included | 304 to 330 ms | 304 to 420 ms |

The catalogues are tiny, so this is the way there and back, not the matching: that is above, and in ADR-0011 §6 for the companion. Only the page is slowed, not its worker.

**Weight** (minified, gzip): these rules 3.0 KB beside what the app already has, 0.7 of them the grids' rule, which the chunk of several accounts will have too; that rule also needs `cleanTitle` (6.2 KB), which the grids, the pages and Home load and share. With the service, the indexes and the calls, Search's code is 6.8 KB before the screen, of the 60 KB a lazy chunk may have. **The first download:** the worker's file is a part of it, and the fallback weighs 3.5 KB there, of which 1.7 is the matcher. The same pull request takes 3.1 KB out of that file, the reading of a pasted login, which only the form on the main thread does: 0.4 KB more in all, 148.6 of the 150 with #111. The root loads the rest the first time Search opens.

## 11. What the others provide

**`CMP-03b` (the search's route):**
1. `rank` and `langTags` on each hit: done (#104).
2. **Room for several indexes.** Five accounts search at once, and ADR-0011 §6 kept one index in memory: each search would load the others again, 17 to 112 ms each. #104 has 100 MB **for all of them**, the least recently searched out first (AM-36).
3. A body with room for §7's lists, and a rate limit of its own: five accounts and a text every 300 ms is more than the 300 requests a minute a device has in all. #104 has 64 KB and 600 searches a minute; 1,800 since `CMP-08`, for twenty accounts.

**`IndexStatusSchema`:** `failed` without an error means "stopped by a device", so an `error` that a newer server added is read as `UNKNOWN`, not dropped (PR 3).

**`CHORE-CMP-16`, before a first build on a real account:** no answer of a provider may end the companion (AM-33).

## 12. The implementation

About 5 agent-days. Each pull request turns its part of `search.spec.test.ts` into tests beside the code, at most 400 lines of code. Who builds which, and when: the item's brief, §6.

| PR | In this order | Size |
|---|---|---|
| **1. The matcher says the rank** (L3). **Done** (#106) | `core/search/engine.ts`: `SearchMatches` gives `{ at, rank }` in place of positions, and its callers with it. What was left of it goes with `CMP-03b` (#104): `rows.ts` takes `SOURCE_HOST` from `core/search`, where the device has it now | S |
| **2. The fallback** (L2, BE-1). **Done** (#112) | `core/data/search-cached.ts`; `catalogue-repository.ts`; the row of `core/rpc/data-client.ts`; its cache read by last use. **Contract change:** `searchCached`'s signal in `core/data/api.ts` (§9). On the synthetic catalogue; the figures of §10 again, from the real code in a worker | M |
| **3. The indexes** (L3). **Done** (#117) | `AccountServices.keepIndexRef` in the accounts' own queue; `replace` drops the reference when the user name changes; the schema's `UNKNOWN`; **`/capabilities` asked again** (§4): `CompanionClientLite` of `core/app/companion` can be asked more than once, never two at a time; `createAccountIndexes` on `builds.ts`. Proved on the real companion with the mock provider's accounts: `server/companion/dev/account-indexes.test.ts`. Nothing makes it yet: that is PR 5 | M |
| **4. The service** (L3). **Done** (#118) | `index.search` in `core/app/companion/index-calls.ts`; `createSearchService`. Proved without a screen: `server/companion/dev/search.test.ts` on every pull request (the real companion, provider and data worker's code), and `pnpm companion:search` in a browser with the test build. Nothing makes it yet: that is PR 5 | M |
| **5. The root** (L5, with `US-37`). **Done** | `apps/web/src/search.ts`, a slot in the first download, and `search-parts.ts`, a lazy chunk: makes both at Search's first visit, gives them the playback's state, keeps `AccountIndexes` for the app's life. With two or more accounts it shares the turns and the choices of `grouped-live-parts.ts`; a second account saved since gets another `SearchService` over the same indexes. The screen: `packages/ui/src/features/search` | S |

`US-37` can start on a fake of `SearchVisit` as soon as this design is merged.
