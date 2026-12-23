# One card per film and per series, across the accounts (CORE-20)

Today, under All accounts, Movies and Series have one list of categories and show one account's films at a time (**From: ‹account›**). OD-24 asks for one card per film, whichever accounts have it, with its versions behind the card. This file says how, and why. The shapes are in `types.ts`; the rules that need no clock and no network are beside it, with their tests. The rest is specified in `cards.spec.test.ts` and built by §12's pull requests. The decision is ADR-0020 §13; what the household sees is PRD US-71.

## 1. The parts

| Part | What it does |
|---|---|
| `core/domain/matching/card.ts` | What puts two copies on one card. One rule for the grids, the search and Home |
| `join.ts`, `place.ts`, `limits.ts` | The cards of several lists, the grid that keeps still, the numbers |
| `best.ts`, `languages.ts` | Which copy a card opens; what its chips say |
| `records.ts`, `series.ts` | The libraries read by title, the place in another copy; the same episode in two accounts |
| `TitleCards` (to build) | One open entry of the rail: reads its lists, joins them, keeps it for a Back |
| `CardLibrary`, `CardMemory` (to build) | Continue watching, favourites, stars and places by title; the cards met in this session |
| `CardCopies` (to build) | A card's copies as the page's **Sources** lists them |

All of it runs on the main thread, in the chunk that already loads with two or more saved accounts. **No contract changes:** the lists come from `GroupedLists.items`, one category of one account at a time, as today. `GroupedTitles` stays: it keeps the rail, "Hide this category" and one account's list.

## 2. What is one card

**Two copies are one card when they have the same kind, the same title and the same known year.** The title is ADR-0020 §2.2's key: the name without its language code, its marks (`VOSTFR`, `مترجم`), its quality and version words (`4K`, `MULTI`, `VF`) and its year.

| Copies | Cards |
|---|---|
| `Larkhollow (2021)` · `FR - LARKHOLLOW 2021 FHD` · `Larkhollow`, year 2021 in the list | One |
| The same film in French, subtitled and in English | One: they are versions of it |
| `Larkhollow 2021 HD` and `Larkhollow 2021 4K` **in one account** | One, under All accounts |
| `Larkhollow (1984)` and `Larkhollow (2021)` | Two: a remake |
| `Larkhollow` and `Larkhollow (2021)` | Two: nobody can say which it is |
| `Larkhollow` and `Larkhollow HD`, no year anywhere, one in each account, same language | One |
| The same two in **one** account | Two, and neither takes another account's |
| `Series S01 (2021)` and `Series S02 (2021)`, listed as two series | Two: their titles differ |
| A film and a series of one name | Two, always |
| A word no rule knows: `Larkhollow HDCAM 2021` | Two, until the word is added to the rules (data) |

**Why these:**
- **Languages don't separate.** OD-24 says "the title and the year agree". If French and English were two cards, the household would see the film twice, which is what it asked not to see, and "its versions" would be 4K and HD only.
- **The copies of one account join too.** Otherwise a film that one account has in HD and in 4K and another in HD would be one card or two depending on which copy met which. With the year known, "same key" is an equivalence: the result doesn't depend on the order of the accounts (tested in all six orders).
- **Without a year, a title is not enough.** Two films can have it. So such copies join only across accounts, in the same language, and only from an account that has a single one: that is what `exact` means today (ADR-0020 §2.3), made independent of the order.
- **A wrong join is worse than a missed one.** A missed one shows a film twice; a wrong one hides a film behind another. A wrong join needs two films with the same title and the same year in the same category. **The way out:** the page's Sources shows each copy under the provider's own name, and a choice there plays that copy; or the household chooses one account, where nothing is joined.

**Two rules, two uses.** The player still changes source by itself only for an `exact` copy: never another language (ADR-0020 §3.3). A card is wider, because a person chooses.

**A hidden language is no version** (US-63): the categories a library hides are never read, so their copies are on no card. `SourceFinder` doesn't look at that today; it will (PR 4).

**One rule for all.** The search (#102, `core/app/search/cards.ts`) groups films across accounts only, and by language. It takes this rule: `createCardJoin` in place of `mergeSources` and `oneOfEachAccount` for films and series; channels stay as they are. "4k" still opens the 4K copy, because the search puts the copy that matches best first in its card. Two of its tests change their answer ("are two cards when the languages differ", "keeps two copies of a film in one account apart"). PR 1.

**Counts are cards.** "Action, 1,240 films" and the position pill count what one can walk through. The number grows while accounts join.

## 3. Where the lists are joined

**On the device, account after account.** The account in use's list first; its films show; then the others', one after another. For each: load the list as today (the worker, its 12 h cache, the byte guard), read its names 50 at a time, join, let the list go.

**The first films wait for no other account.** They are drawn after one slice of names. For an order that needs the whole list (A–Z), that list is sorted first, as today.

**Measured** (Chromium 79 of `pnpm smoke:old-chromium`, headless on the laptop, main thread slowed 6 times; synthetic catalogue `QA-04`, each word ended in one of 100 ways; 60 % of each account's films in the others', one in ten twice, in HD and 4K). Ranges over four runs and more. Not in them: the network, IndexedDB, drawing.

| 5 accounts of | 700 films | 2,000 | 4,000 | One account of 6,676 |
|---|---|---|---|---|
| Copies → cards | 3,500 → 1,566 | 10,000 → 5,631 | 20,000 → 11,285 | 6,676 → 6,038 |
| Receive one list from the worker (as today) | 3–15 ms | 17–58 ms | 43–110 ms | 118–210 ms |
| **Added before the first films** (first 50 names) | 46–85 ms | 39–80 ms | 48–102 ms | 42–86 ms |
| Read the names of one account, in slices | 0.05–0.4 s | 0.1–0.9 s | 0.3–1.4 s | 0.9–1.7 s |
| Join one account | ≤ 32 ms | ≤ 71 ms | ≤ 111 ms | – |
| Place its cards: Provider order; A–Z | ≤ 14; ≤ 40 ms | ≤ 42; ≤ 160 ms | ≤ 113; ≤ 358 ms | – |
| **Longest task** | 85 ms | 160 ms | 113 ms (A–Z 358) | 216 ms (today's sort) |
| Everything joined | 1.0–1.8 s | 2.4–4.7 s | 4.5–8.7 s | 1.7–2.9 s |
| Another order, once all is joined (A–Z, once per choice) | ≤ 66 ms | 160–260 ms | 550–640 ms | ≤ 216 ms |
| Memory held | 3.5 MB | 9.9 MB | 19.5 MB | 7.3 MB |

An account has about 700 films a category (18,416 to 71,234 films in about 100 categories, docs/09 §2.7); the largest seen has 6,676.

**The new bound, in place of "one category of one account" (US-69 AC7):**

| | TV, iPhone | Android phone and tablet, computer |
|---|---|---|
| Entries open | 1, the last one kept for Back | the same |
| Each list | the byte guard, 12 MB | the byte guard, 32 MB |
| Lists being read | 1; one that takes over 3 s lets the next start | the same |
| Lists of one entry | one per category that the entry holds (5 accounts: usually 5) | the same |
| **Copies of one entry, all accounts** | **10,000** (about 10 MB) | **20,000** (about 20 MB) |

At 10,000 no task of the joining passes the 200 ms of US-26 AC4; choosing A–Z on the whole of it may, once, as it does today on the largest category. At 20,000 A–Z does too, on devices with a faster processor than the one this stands for (UNVERIFIED). AGENTS.md rule 5 holds: never a full list, one category at a time, the byte guard on.

**Above the bound, today's screen.** An account whose list doesn't fit is **apart** (`MemberApart`): `too-many`, `too-large` (byte guard) or `failed`. The others are joined all the same. The screen then shows **From** again, with two kinds of rows: the joined accounts together, and each account apart, whose own grid opens as today. Without an account apart there is no From. When the first list is over the bound by itself, it is shown alone, and the others are apart.

**The companion isn't needed,** so production has the feature too. What else was looked at:
- *The companion joins:* it would learn which accounts belong to one household (ADR-0011: it doesn't), and each account's index would have to exist first.
- *The companion's pages (`CMP-05`) for ordinary categories:* a page is in one account's order. Joining needs every page anyway. They serve a category over the byte guard, one account at a time, behind the same From.
- *In the data worker:* it would free the main thread of 1 to 5 s of short tasks. It needs a call across sessions in the frozen Data API. Not wanted now: no task is long. If a TV stutters, the cheapest step is the card's key on each item, computed by the worker as it answers.
- *All the lists before the first film:* the slowest provider would decide when Movies opens.

**What it costs the providers:** one list per account and entry opened, cached 12 h, instead of one. An entry left meanwhile stops the reading.

## 4. The grid keeps still

A card stands where its first copy does and keeps that copy's picture and title. A later copy only adds itself. So in **Provider order**, the default, joining only ever adds at the end: the account in use's films, then what the second account adds, and so on.

**Sorted by title, date or rating,** a late film may belong above what one is looking at. `placeCards`:
- nobody is in the grid (the remote is in the list of categories, no finger has touched it): everything takes its place;
- somebody is: the cards up to the last one on screen are **held**. What belongs after them is placed at once. What belongs above **waits** and is counted. It is placed when the grid is next at its top (Back in the grid, a scroll that comes to rest at the first row), when the focus leaves the grid, or at the next visit (`settle`).

Rejected: inserting above and scrolling by as much (the columns shift unless a whole number of rows comes in, and moving a scroll under a finger stops it on iOS); putting late films right after the held ones, as the search does (an A–Z grid that isn't in order looks broken); a "12 new films" button (one more thing to reach with a remote).

**Back** finds the grid as it was left, whichever account's film was opened: the last entry is kept, not read again. After a reload the place is looked for as the accounts join.

## 5. What a card shows

The picture, the title and the year of its first copy: the account in use's when it has the film. **The chips** are the languages of all its copies (`cardLanguages`), at most two on the poster as now, all of them on the wall. **No account is named** at rest; the wall and the accessible name don't either. The tick, the thread and the star are the title's: from the newest record of any copy, and the star if any copy has it.

## 6. What it opens

`copiesInOrder`, the first that applies:
1. a copy that can be played now: its account isn't known to be busy or out, its container plays here. An expired account takes no part at all;
2. the copy begun last;
3. the household's first language (the audio order of Settings → Playback: French, Arabic, English by default). A copy that doesn't say comes next, then a subtitled one, then other languages;
4. the account in use, then the saved order;
5. not 4K, 8K, HDR or HEVC when there is another: whether this device plays them isn't known from a list, and they ask more of the line;
6. the provider's order.

Said in one sentence: **"the one you had begun, else the one in your language, else the one from the account in use".** The page then names the account it reads, as today, and makes one request.

## 7. The other copies: one list, Sources

The page, the player, a failure: the same list, the same name (05 §4.11.7). Nothing new is added to the page. What changes is that **the card's copies are there at once** (`CardCopies`): the copy that is open, then account by account; an account with several copies has them as rows under its name, each with its quality and its language as the provider wrote them. Only an account that isn't on the card is still looked in (`SourceFinder`), when the list opens.

OK on a row plays that copy; from the player it goes on at the same minute, as now. On the TV Sources is the first group of More: three presses from Play show it (four when the film had been begun), as `UI-16` draws it. On the phone **Sources** is a key.

"When a stream fails" (Settings) is unchanged: Switch automatically takes `exact` copies only.

## 8. Progress, seen, favourites

**Records stay where they are:** one per copy, in its own server's library. No new store, no migration, nothing deleted.

**Read by title** (`joinRecords`, the rule of §2; an episode by its series, season and number). Continue watching and Home's favourites show a title once; the newest record gives the minute, the first star its place in the row. "Remove from Continue watching" removes every record of the title.

**Written to each library that has the title:**
- the star: on, on the copy shown and on one copy of each other library; off, from every copy that has it;
- the minute: while a film plays, only its own record is written, as today. When it is left, one copy of each other library gets the same minute, then its own is written again so that it stays the newest.

So **when an account goes away** (a trial ends, an account is removed), the star and the minute are in the other account's library. What was watched before this feature on an account that is already gone isn't brought back.

- Only when the year is known (`copiesToWrite`). A title alone may be another film, and a wrong record would stay.
- Only libraries of accounts whose copy is on the card then: nothing is looked for.
- **Another copy goes on at the same minute** (`resumeAcross`): the same second when the lengths agree within 1 %, or when one isn't known; the same share when they differ by up to 5 % (a film at 25 images a second); else from the start: another cut. UNVERIFIED on real films.
- Rejected: one shared record per title (a new store, a migration, and a wrong join would mix two films' records for good); reading joins only (the minute goes with the trial).

**Channels** keep grouped Live TV's rule for stars.

## 9. Series

- **A page shows one account's seasons,** those of the copy it opened, and never mixes two lists. Sources offers the others.
- **The same episode** in another account is the one at the same season and number, **when both lists have the same numbers in that season so far** (`sameEpisode`). Else nothing passes: one counts in another way. How often real lists differ is UNVERIFIED.
- **The minute** goes to the other libraries as in §8. It needs the other series' episode list: read when an episode is left, in the background lane, at most once a day per series (the 24 h cache).
- **An episode only the other account has:** after the last one here, the end screen offers "Next: S2 E5, on ‹account›" (`nextElsewhere`). It never starts by itself. The next episode of the same account does, as today.

## 10. What stays as it is

- **The entry:** its name, its place, "Hide this category" (every account that has it), the rail (ADR-0020 §11.1). The Favourites entry shows each title once.
- **Sort:** the four orders, kept per device and kind. A card is sorted by the copy it shows. Another order reads nothing again.
- **The routes:** `#/movie/:id?acc=…` names the copy that is open, so a link and a reload open that copy; the category's route names the entry's first member. A card has no address of its own: its key is made of a title.
- **Previous and next film** (US-70) walk the cards, in the grid's order; the copy that plays is chosen by §6 when its turn comes. This changes US-70 AC2's last sentence. `ZapEntry.accountId` exists already.
- **Where one was** (J10, §5.5 of 05): kept by the `itemKey` of the copy shown, found again by any copy of the card.

## 11. One account

With one saved account, or one chosen, none of this runs: no joining, no shared star, HD and 4K are two posters as today (US-69 AC8, US-71 AC12).

## 12. The implementation

About 6 agent-days for the core. Each pull request turns its part of `cards.spec.test.ts` into tests beside the code, and has at most 400 lines of code.

| PR | In this order | Lane | Size |
|---|---|---|---|
| **1. One rule** | `core/app/search/cards.ts` takes `createCardJoin`; `SearchCard` is `TitleCard`. As soon as #102 and this design are merged; `CORE-16`'s own service can start on it | L3 | S |
| **2. The open entry** | `title-cards.ts`: `createTitleCards` on `GroupedLists`, the accounts' turns, the limits. On the mock provider's three catalogues. §3's table again, from the real code | L3 | M |
| **3. The libraries by title** | `card-library.ts`, `card-memory.ts`; the call when a film is left, from the composition root (`apps/web`: 20 lines, L5) | L3 | M |
| **4. One list of copies** | `card-copies.ts`; the finder leaves hidden categories out. The player's sheet gets the same rows (`core/app/playback/other-sources.ts` is L7's) | L3, L7 | M |
| **5. Series in two accounts** | `sameEpisode` and `nextElsewhere` in use: the minute, the end screen's offer | L3, L7 | M |
| **`US-71` a. The grids** | After 2 and `UI-15`: `features/browse/grouped-model.ts` over `TitleCards`, From only for accounts apart | L6 | M |
| **`US-71` b. The pages and Home** | After 3, 4 and `UI-16`: Sources, the shared star, Continue watching and favourites once | L6 | M |
| **`US-71` c. The next episode elsewhere** | After 5 | L6 | S |

1, 2 and 3 can run side by side after this is merged (1 after #102). None needs `CMP-05` or `CMP-03b`.

**Weight:** the rules are 2.1 KB (minified, gzip), in the chunk of several accounts. The first download gets nothing. The player's screen has 0.8 KB left of its 60 (59.2 KB today): PR 4's rows go in the chunk of the other sources (11.5 KB), and PR 5's offer has to find its room or bring its own chunk.

## 13. What `UI-15` and `UI-16` leave room for

**`UI-15`, the grid:**
1. It draws from a list of things with a `key`, not of items with an `id`: a card's key isn't a provider's ID.
2. **From** is a row that may be absent, and its rows aren't only accounts ("Together", then accounts). "From: ‹nickname›" on the wall goes when the grid is joined.
3. The number of films can grow while one looks. The foot line "Loading the other accounts…" is already there.
4. The place kept on the device (J10) is an `itemKey`, never an index.
5. The model can tell when the person enters the grid, what the last row on screen is, when the grid is back at its first row and when the focus leaves it (§4).

**`UI-16`, the pages:**
1. The page gets its copies with the item (`Handoff`), so Sources can be full before anything is asked.
2. Sources is the first group of More, with several rows under one account. A page opened from a card with two copies or more always has it, also when they are of one account.
3. The star and the minute come from one object, not from one `itemKey`.
4. The end screen of a series has room for one offer that names an account.

## 14. UNVERIFIED

- The owner's TV and phone: every figure is from a slowed laptop.
- How many real titles have a year in all the accounts. It decides how much is joined. The generator gives one to every film; the providers' share was never counted.
- Whether two providers' copies of a film run alike (§8), and whether they number episodes alike (§9).
