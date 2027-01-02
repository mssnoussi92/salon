# One card per film and per series, across the accounts (CORE-20)

Today, under All accounts, Movies and Series have one list of categories and show one account's films at a time (**From: ‹account›**). OD-24 asks for one card per film, whichever accounts have it, with its versions behind the card. This file says how, and why. The shapes are in `types.ts`; the rules that need no clock and no network are beside it, with their tests. The rest is specified in `cards.spec.test.ts` and built by §12's pull requests. The decision is ADR-0020 §13; what the household sees is PRD US-71, and **the owner chose five points of it (OD-25)**: one card for all the languages (§2), what a card opens (§6), stars and minutes by title (§8), the list that completes itself (§3, §4), the next episode offered from another account (§9). The same evening they changed one, a 4K copy is no longer kept back (OD-26). So **a copy named 4K is tried first, and the next one follows when it doesn't start** (§6, §7): that is the orchestrator's reading, told to the owner, who hasn't answered yet.

## 1. The parts

| Part | What it does |
|---|---|
| `core/domain/matching/card.ts` | What puts two copies on one card. One rule for the grids, the search and Home |
| `join.ts`, `place.ts`, `limits.ts` | The cards of several lists, the grid that keeps still, the numbers |
| `best.ts`, `languages.ts` | Which copy a card opens, and which one follows a copy that doesn't start; what its chips say |
| `records.ts`, `series.ts` | The libraries read by title, a series' last episode, the place in another copy; the same episode in two accounts |
| `title-cards.ts`, `entry.ts` | `TitleCards`, the one open entry of the two rails: reads its lists, joins them, keeps it for a Back |
| `episodes.ts` | `CardEpisodes`: a series' lists read in its accounts, for the minute, the next copy and the next episode (§9) |
| `card-library.ts`, `card-memory.ts` | `CardLibrary`: Continue watching, Up next, favourites, stars and places by title. `CardMemory`: the cards met in this session; and when a film is left |
| `card-copies.ts` | `CardCopies`: a card's copies as **Sources** lists them, on the page and in the player |

All of it runs on the main thread, in the chunk that already loads with two or more saved accounts. **No contract changes:** the lists come from `GroupedTitles.items`, one category of one account at a time, in its account's turn, as today. `GroupedTitles` stays: it keeps the rail, "Hide this category" and one account's list.

## 2. What is one card

**Two copies are one card when they have the same kind, the same title and the same known year.** The title is the clean one, the text that the lists show (`ItemSummary.title`, US-29, made by the worker). So **two copies that are shown alike, with a year, are always one card**, wherever the provider put its marks. It is folded and read by ADR-0020 §2.2's words, because a clean title keeps a code, a mark or a year when it is in doubt (`Fr - …`, `… VOSTFR 2021` where no field gives the year).

| Copies | Cards |
|---|---|
| `Larkhollow (2021)` · `FR - LARKHOLLOW 2021 FHD` · `Larkhollow`, year 2021 in the list | One |
| `Larkhollow [FR] (2021)` · `(French) (2021)` · `- FR (2021)` · `(2021) \| FR` · `Full HD (2021)` · `UltraHD (2021)` · `(2021) HDR10` | One, with those above |
| The same film in French, subtitled and in English | One: they are versions of it |
| `Larkhollow 2021 HD` and `Larkhollow 2021 4K` **in one account** | One, under All accounts |
| `Larkhollow (1984)` and `Larkhollow (2021)` | Two: a remake |
| `Larkhollow` and `Larkhollow (2021)` | Two: nobody can say which it is |
| `Larkhollow` and `Larkhollow HD`, no year anywhere, one in each account, same language | One |
| The same two in **one** account | Two, and neither takes another account's |
| `Series S01 (2021)` and `Series S02 (2021)`, listed as two series | Two: their titles differ |
| A film and a series of one name | Two, always |
| `Larkhollow (US) (2021)` and `Larkhollow - UK (2021)` | Two: the clean title keeps what tells two series apart |
| A word no rule knows: `Larkhollow HDCAM 2021` | Two, until the word is added to the rules (data) |
| One stream that two accounts of one server give, whatever its name | One |

**Why these:**
- **Languages don't separate** (OD-25 item 1). OD-24 says "the title and the year agree". If French and English were two cards, the household would see the film twice, which is what it asked not to see, and "its versions" would be 4K and HD only.
- **The copies of one account join too.** Otherwise a film that one account has in HD and in 4K and another in HD would be one card or two depending on which copy met which. With the year known, "same key" is an equivalence: the result doesn't depend on the order of the accounts (tested in all six orders).
- **Without a year, a title is not enough.** Two films can have it. So such copies join only across accounts, in the same language, and only from an account that has a single one: that is what `exact` means today (ADR-0020 §2.3), made independent of the order. The language is what the name says, in front, in brackets or at the end, else the category's (`copyLanguagesOf`).
- **The stream comes before the title.** Two accounts on one server (ADR-0020 plans for them) give the same streams: the same `itemKey` is certainly the same film. So a stream is on one card, never on two, and a star, a noted card and a kept place have one answer. For copies without a year, the first account of a server speaks for the server: when a second one has other streams of that title, they are cards of their own, never joined by the title alone. There only, when the two lists differ, the order of the accounts counts: the other way would take away a card that is already shown.
- **A wrong join is worse than a missed one.** A missed one shows a film twice; a wrong one hides a film behind another. A wrong join needs two films with the same year, in the same category, whose titles are the same or differ by a word the rules drop (`4K`, `Sub`). **The way out:** the page's Sources shows each copy under the provider's own name, and a choice there plays that copy; or the household chooses one account, where nothing is joined.

**Two rules, two uses.** The player still changes source by itself only for an `exact` copy: never another language (ADR-0020 §3.3). A card is wider, because a person chooses.

**A hidden language is no version** (US-63): the categories a library hides are never read, so their copies are on no card. `SourceFinder` leaves them out too, with the same rule (`../shown.ts`), and what a library's adult switch hides (US-49).

**The finder reads raw names,** which miss the same marks: `Larkhollow [FR] (2021)` isn't `Larkhollow (2021)`. So it reads a film or a series by its clean title too (`titleFactsOf`), and Sources finds what a card would join. What the raw name matches keeps its level.

**One rule for all.** The search (`CORE-16`, `core/app/search/cards.ts`) takes this rule for films and series, by `createCardJoin`; its channels are grouped as in Live TV. A `SearchCard` is a `TitleCard`, with two things of its own: the copy that matches the text best is first, so "4k" opens the 4K one, and the key is that copy's, so that a card held under the focus keeps it. Its `DESIGN.md` §6 says the same.

**Counts are cards.** "Action, 1,240 films" and the position pill count what one can walk through. The number grows while accounts join.

## 3. Where the lists are joined

**On the device, account after account.** The account in use's list first; its films show; then the others', one after another. For each: load the list as today (the worker, its 12 h cache, the byte guard), read its names in short tasks, join. The cards of an account show together, once its last list is in: without a year, what it has twice decides (§2). One that takes over 1 s lets the next ones start, four side by side from then on, the late ones apart (`askNextAfterMs`, `askedAtOnce`; ADR-0020 §1.6). After 3 s what it gave before is shown. Until then another order, or `settle`, places the cards of the accounts before it and none of its.

**A task that reads names stops after 50 names or 50 ms** (`CardLimits.sliceItems`, `sliceMs`), whichever comes first. The names cost the most just after a start, and more without a year, so a number of names alone doesn't bound a task. An account's new cards are sorted in a task of their own, before they go among the others.

**The lists stay, with their keys,** while the entry is held. When one is read again behind (the worker refreshed it), it alone is read name by name, and all are joined again: the same keys, so a held card stays held, but every card is a new object. Until all are joined, what is shown is put in order by the lists that it was joined from. A list that fails then, or has grown past the bound, stays as it was. Without the kept keys the entry would hold 1.5 MB less for 10,000 copies, and one refresh would read every name again: the TL accepts the 12 MB that this makes on the TV (24 December 2026).

**The first films wait for no other account.** They are drawn after 50 names, in as many tasks as these take. For an order that needs the whole list (A–Z), that list is sorted first, as today; choosing Provider order later puts it back from the kept list, with nothing read.

**One entry in all,** not one for each kind: `TitleCards` is one object for Movies and Series, and opening an entry of either lets the one before go. Coming back to Movies from Series by the rail reads the lists again, from the cache; Back from a film finds its grid as it was.

**An entry is its key, its visible categories, and for each the account, its server and its library's adult switch.** When the rail changes (`GroupedTitles.onChanged`), the screen opens the entry of the new rail: if all of that is the same, it is the same entry and nothing moves. **Accounts that joined are added to it** (`US-71` a): their lists are read after those it has, so the grid never goes; with 22 accounts whose categories come one by one, an entry read anew each time would have emptied it as often. While accounts are still to answer (`open`'s `more`: the rail so far, `onPartial`), one that the entry has and the rail hasn't yet stays: Back finds the grid whole. Once the rail is whole, an account that left or changed server, or another account in use, has it read anew, from the cache.

**Measured, from the code itself** (PR 2; Chromium 79 of `pnpm smoke:old-chromium`, headless on the laptop with nothing else running, main thread slowed 6 times; synthetic catalogue `QA-04`, each word ended in one of 100 ways, a year on every film; 60 % of each account's films in the others', one in ten twice, in HD and 4K). Four runs each. Not in them: the network, IndexedDB, drawing. Two figures are Provider order, then A–Z.

| 5 accounts of | 700 films | 2,000 | 4,000 | One account of 6,676 |
|---|---|---|---|---|
| Copies → cards | 3,500 → 1,928 | 9,985 → 5,541 | 20,000 → 11,087 | 6,676 → 5,992 |
| Receive one list from the worker (as today) | 8–13 ms | 23–41 ms | 48–89 ms | 116–136 ms |
| **Added before the first films,** the first time after a start | 52–82; 64–161 ms | 41–52; 85–94 ms | 51–56; 139–155 ms | 44–84; 192–199 ms |
| The same, at every later opening | 20–25; 31–47 ms | 11–12; 52–53 ms | 14–15; 95–99 ms | 13–18; 155–182 ms |
| Join one account | 21–69 ms | 27–73 ms | 57–133 ms | – |
| **Longest task** | 60; 65 ms | 54; 73 ms | 130; 175 ms | 136 ms (receiving); 165 ms (today's sort) |
| Everything joined | 0.9–1.1; 1.1–1.2 s | 2.1–2.2; 2.4–2.5 s | 4.2; 4.8–5.1 s | 1.4; 1.6–1.7 s |
| Another order, once all is joined (A–Z, once per choice) | 59–63 ms | 180–193 ms | 393–410 ms | 168–175 ms |
| Memory held | 4.0 MB | 11.4 MB | 22.8 MB | 7.8 MB |

An account has about 700 films a category (18,416 to 71,234 films in about 100 categories, docs/09 §2.7); the largest seen has 6,676.

**Without years** the language is part of the key, and a name costs more. The same, with no year anywhere, A–Z:

| 5 accounts of | 2,000 | 4,000 | One account of 6,676 |
|---|---|---|---|
| Added before the first films: the first time; later | 108–112; 59–66 ms | 190–209; 108–124 ms | 211–243; 162–169 ms |
| Longest task | 95 ms | 209 ms once, else 191 | 149 ms |
| Everything joined | 3.8–3.9 s | 7.4–7.8 s | 2.6–2.7 s |
| Memory held | 12.0 MB | 23.9 MB | 8.1 MB |

A slice of 50 such names, uncut, takes 103–131 ms the first time, 15–25 ms at the middle and up to 74 ms later: hence `sliceMs`. The language behind the title (`… [FR]`) costs the most: 5 accounts of 2,000 were joined in 7.3 s, the longest task being 106 ms.

**With other work on the laptop** everything takes twice as long, or more. The tasks that then pass 200 ms are two that one account's grid has today: receiving a list of 6,676 films, and sorting it in one go (up to 340 ms).

**The new bound, in place of "one category of one account" (US-69 AC7):**

| | TV, iPhone | Android phone and tablet, computer |
|---|---|---|
| Entries held, Movies and Series together | 1: the one open, or the last one, kept for Back | the same |
| Each list | the byte guard, 12 MB | the byte guard, 32 MB |
| Lists being read | 1; one that takes over 3 s lets the next start | the same |
| Lists of one entry | one per category that the entry holds (5 accounts: usually 5) | the same |
| **Copies held, all accounts** | **10,000** (about 12 MB) | **20,000** (about 24 MB) |

At 10,000 no task of the joining passes the 200 ms of US-26 AC4 (95 ms at most); choosing A–Z on the whole of it comes close, once (177–198 ms). At 20,000 the joining stays under it but for one task of 209 ms, and choosing A–Z takes 400 ms, on devices with a faster processor than the one this stands for (UNVERIFIED). AGENTS.md rule 5 holds: never a full list, one category at a time, the byte guard on.

**Above the bound, today's screen.** An account whose list doesn't fit is **apart** (`MemberApart`): `too-many`, `too-large` (byte guard) or `failed`. The others are joined all the same, and once the bound is reached nothing more is asked for. Try again asks the accounts that failed, and all of them when there is nothing to show; a list over the byte guard gives the same answer until its refusal expires (6 h). The screen then shows **From** again, with two kinds of rows: the joined accounts together, and each account apart, whose own grid opens as today. Without an account apart there is no From. When the first list is over the bound by itself, it is shown alone, and the others are apart.

**The companion isn't needed,** so production has the feature too. What else was looked at:
- *The companion joins:* it would learn which accounts belong to one household (ADR-0011: it doesn't), and each account's index would have to exist first.
- *The companion's pages (`CMP-05`) for ordinary categories:* a page is in one account's order. Joining needs every page anyway. They serve a category over the byte guard, one account at a time, behind the same From.
- *In the data worker:* it would free the main thread of 1 to 5 s of short tasks. It needs a call across sessions in the frozen Data API. Not wanted now: no task is long. If a TV stutters, the cheapest step is the card's key on each item, computed by the worker as it answers.
- *All the lists before the first film:* the slowest provider would decide when Movies opens.

**What it costs the providers:** one list per account and entry opened, cached 12 h, instead of one. An entry left meanwhile stops the reading.

## 4. The grid keeps still

OD-25 item 4. A card stands where its first copy does and keeps that copy's picture and title. A later copy only adds itself. So in **Provider order**, the default, joining only ever adds at the end: the account in use's films, then what the second account adds, and so on.

**Sorted by title, date or rating,** a late film may belong above what one is looking at. `placeCards`:
- nobody is in the grid (the remote is in the list of categories, no finger has touched it): everything takes its place;
- somebody is: the cards up to the last one on screen are **held**. What belongs after them is placed at once. What belongs above **waits** and is counted. It is placed when the grid is next at its top (Back in the grid, a scroll that comes to rest at the first row), when the focus leaves the grid, or at the next visit (`settle`).
- the focus, once they are placed: after Back in the grid it is on the first card, whichever that is now. A return to the grid finds the card that was left, wherever it stands now.

Rejected: inserting above and scrolling by as much (the columns shift unless a whole number of rows comes in, and moving a scroll under a finger stops it on iOS); putting late films right after the held ones, as the search does (an A–Z grid that isn't in order looks broken); a "12 new films" button (one more thing to reach with a remote).

**Back** finds the grid as it was left, whichever account's film was opened: the last entry is kept, not read again. Accounts that were still coming when the film was opened go on from there. A first list that was left half read is read before any other, whichever account's it is: only it gives the cards on screen again, and they stay meanwhile. After a reload the place is looked for as the accounts join.

## 5. What a card shows

The picture, the title and the year of its first copy: the account in use's when it has the film. **The chips** are the languages of all its copies (`cardLanguages`: the category's tags and the marks of the name, as in one account's grid, US-29 AC2), at most two on the poster as now, all of them on the wall. **No account is named** at rest; the wall and the accessible name don't either. The tick, the thread and the star are the title's: from the newest record of any copy, and the star if any copy has it.

## 6. What it opens

`copiesInOrder`, the first that applies (OD-25 item 2):
1. a copy that can be played now: its account isn't known to be busy or out, its container plays here. An expired account takes no part at all;
2. the copy begun last (`CardLibrary.begun`: a film's newest record, a series' newest episode);
3. a copy in the household's **first** language (the first of the audio order of Settings → Playback; French by default);
4. the account in use's, whatever its language;
5. the household's other languages in their order, then a copy that doesn't say, then a subtitled one, then another language; then the accounts in their saved order. Among the account in use's own copies this order holds too;
6. among one account's copies in one language, the one whose name says 4K, UHD or 2160p (OD-26: what the household's providers name 4K isn't really 4K, so it is tried like the others). HEVC, H.265, HDR and 8K count neither way. The name decides the order and nothing else; nobody measures the film;
7. the provider's order.

**It is a try.** Whether the device plays that copy is known once it starts; when it doesn't, §7 says what follows.

Said in one sentence: **"the one you had begun, else the one in your first language, else the one from the account in use, in 4K when it has one".** The page then names the account it reads, as today, and makes one request.

**Only the first language goes before the account.** With French, Arabic and English, a film that the account in use has without saying its language isn't left for another account's `EN: …`: the household gave its order for the sound of one film, not to change subscription. The price: when no copy is in the first language, the account in use's opens even in a language that isn't on the list, and the others are in Sources. When it has none either, the next languages decide, not the order of the other accounts.

## 7. The other copies: one list, Sources

The page, the player, a failure: the same list, the same name (05 §4.11.7). Nothing new is added to the page. What changes is that **the card's copies are there at once** (`CardCopies`): the copy that is open, then account by account; an account with several copies has them as rows under its name, each with its quality and its language as the provider wrote them.

**An account that has no copy on the card is looked in** (`SourceFinder`), when the list opens, as US-65 does today. One that joined the entry too: its copy may be on another card, because only one side says a year, or because neither does and the languages differ. It is listed as today, "Year unknown" or "Other language version", never as "Not found". It costs no request: those are the lists that the entry has just read. An account that is on the card isn't looked in for more; what else it has of that title is a card of the grid.

OK on a row plays that copy, from the minute reached. On the TV Sources is the first group of More: three presses from Play show it (four when the film had been begun), as `UI-16` draws it. On the phone **Sources** is a key.

"When a stream fails" (Settings) keeps its three choices, and Switch automatically takes `exact` copies only. What is new: **the account of the copy that failed is asked first,** when it has another version (below).

**A version chosen in Sources is the version begun** (OD-25 item 2), so the card opens it the next time. Today it wouldn't: the player plays every other copy with `origin`, and its minute goes to the record of the copy it took the place of (ADR-0020 §3.9). The card would open that first copy again, at the minute reached in the other one. So:

| What plays | `origin` | Whose record, star and next episode |
|---|---|---|
| A copy **of the card** that a person chooses: in Sources, on the page or in the player, or among the offers after a failure | None: it is what the person chose (ADR-0020 §12.3) | **Its own** |
| **The same account's next copy,** which Switch automatically plays when one doesn't start (OD-26, below) | As the copy it follows: none, when that one had none | **Its own, when the copy it follows had no `origin`.** The title keeps to the copy that played. Recorded for the 4K one, the card would open that one again, and it would fail again, every time. When the copy it follows had an `origin` (another account's, tried by itself), the record is that `origin`'s, as in the next row |
| A copy of another account that Switch automatically tries | The one it takes the place of, as today: of the first account's copies, the last one tried | That one's. Nobody chose the other, and what failed today may play tomorrow |
| A copy that isn't on the card, which the finder found ("Year unknown") | The same, as today | That one's. The card would never find a record under the other's key, and Home would show the film twice |
| Any copy, with one account chosen (§11) | The same, as today | The first one's (US-65 AC6) |

- **Of the card:** `CardMemory.of` the copy in hand has the one chosen. For an episode, the card is its series': the copy chosen is of it when its own series is.
- **An episode** chosen there is recorded with its own series, so the series' card opens in that account the next time, and its next episode is that account's, which starts by itself as in US-35. On a series' page, Sources changes the account whose seasons show, and what plays from there is that account's.
- **It counts once it plays.** One that shows no picture writes nothing: the controller keeps no position for it. It gets the one retry of a busy account, as any film that a person opens; then it is a failed try as today: the other offers come back (05 §4.11.7), and Try again plays the source that was there before it. The policy keeps that source for the run, because a context without `origin` doesn't say it.
- **Once it plays, the player is on that copy,** as after Next film: Try again, Play again, the star and Back are its own. The list it came from stays (§10). Each entry of that list then has to name its account: without `origin`, one that names none would be looked for in the copy's (`contextAt`, `core/app/playback/zap.ts`).
- Two accounts on one server share their records: it is the same file, and the first of the two in §6's order plays it.

This is built in the player. The page (`US-71` b) goes by the same table: it plays a copy of the card as it plays its own film, without `origin`.

**As built by PR 4's first half** (C1 to C16), where the code said more than this design:
- **`CardCopies` gives rows, one for each account** (`known`), each copy with its level beside the one that is open: the sheet's shape, so that the page and the player draw the same list with the same labels. `list(signal)` is that list opened, with the accounts that the finder looks in at their places. An account that has ended keeps its word ("Expired") and lists no copy, card or not.
- **An episode's copies are still looked for in each account:** the card is its series', and knows no episode. The one chosen is of the card when its own series is.
- **A choice that shows no picture** has no run to remember what it was chosen from when the setting is Do nothing, or when it was chosen while the film played. So the policy keeps the source that it stands for until its first frame (`standing`), whatever the setting.
- **The list it came from** has the copy in the place of the first one, and each of the others names its account (`listWith`). The player does the same with the list that it reads by itself for a film opened from Home: the category of the first film, in the first film's account, whichever copy plays.
- **On screen,** from its first frame: the title, the source line, the length and the place of the next films (each from the library of its own account), the page that Back opens, and the account that a failure is about. The next episode is read from the series of the episode on screen, in its account. Back from an episode goes to the page it was opened from: the account whose seasons that page shows is `US-71` b's.
- **The finder** reads the clean title only of the names that hold the title's first word: it costs as much as the first reading. It forgets what it found once a library's choices change. While the household's libraries aren't loaded it leaves nothing out and there is no card, as before.

### A copy that doesn't start: its account's next one (OD-26)

The card may open a 4K copy that this device can't play. **The next copy of the same account in the same language follows** (`nextCopies`: the card's copies in §6's order, without the one that failed), before any other account. The rule is for any copy that fails, 4K or not, whichever account it is from.

**When only one of the two says its language** (the 4K one is named "[FR]", the HD one isn't), nobody knows that it is the same. Switch automatically never guesses a language: it leaves that copy out. **Ask me offers it,** after those in the same language, with "Language not stated", as another account's copy (`unstatedCopies`). A copy in another language isn't offered: it is in Sources.

**Where it comes from.** The policy never looks for a next copy in the account that failed (`startFind` leaves it out): it asks the card first (`CardMemory.of` the copy in hand), and the next copy is there at once, without a lookup or a request. Only then does the finder look in the other accounts, as before. Without a card (one account chosen, a channel), or with one that has no such copy, all is as today. A film opened from Home is such a case when only the copy that failed has a record: Home knows no other.

**Which failures lead to it:** those of one stream, `STREAM_FAILED`, `TITLE_REMOVED`, `FORMAT_UNSUPPORTED` and `PROVIDER_DOWN` (one file's own 5xx, ADR-0020 §3.3 item 8). Never `ACCOUNT_BUSY`, nor the failures of the whole account (`ACCOUNT_WIDE_FAILURES`): the same account would refuse the next copy too, so the other accounts come at once. The same-source tries come first, as before any change of source (US-24, US-46).

| When a stream fails | What happens |
|---|---|
| **Switch automatically** | The next copy plays by itself, from the minute reached when the first one stopped in the middle, else from where it was asked to start. The notice says "Now playing another version" |
| **Ask me** | "Play another version" is the first offer. It is there at once, while the other accounts are looked in, and may be chosen before they have answered: once it plays, the lookup ends. The offers stay one for each account and three in all; when the copy chosen doesn't start either, its account's next one takes its place |
| **Do nothing** | Nothing. The next opening tries the same copy again, until another one is chosen in Sources and begun |

The words are in 05 §4.11.7.

**How many.** It counts like any try: 2 copies for each account, 3 tries in all (`OTHER_SOURCES_LIMITS`). The copy that failed was its account's first, so one more follows there by itself, and two tries are left for the other accounts. A third version of the same account is in Sources. In another account too, the card's copies come in §6's order, so its 4K one first.

**A copy that failed isn't started by itself again** until the person leaves the player (`CHORE-CARDS-18`; `OtherSources.leave`), whether it had shown a picture or not. Without that, the 4K copy that didn't start was tried again when the next one stopped, up to 33 s when it hangs, and two copies that both stop after their first frame followed each other without end. It holds in every account, with a card or without. When none is left the panel says so as before, and an account whose copies are all left out is named in "Also tried": it isn't "Not in your other accounts".
- A person still chooses it, in Sources or among the offers, and Try again plays it. Under Ask me the offers are what they were.
- A copy that Salon started and that plays has not failed: it may follow again when the one the person chose after it doesn't start.
- A failure of the device's own network says nothing of the copy, so it isn't kept.
- An account in use elsewhere says nothing of it either (`CHORE-CARDS-19`): its copy may start by itself again once the account's five minutes are over, so an hour later it is tried when the one that plays stops. Within them it isn't asked again.
- **Films and episodes only.** An evening of zapping stays in the player, and a channel's source comes back: left out until then, it would be lost for the evening.

**When that one fails too,** it has taken the place of the copy it followed: the screen's words are its own, Try again plays it, and it is the `origin` of another account's copy that then plays. So the minute goes to its record, and the card opens it the next time, not the 4K one that failed before it. The 4K one isn't lost: it is now the next of its account, once the person has left the player. This is for a copy that followed by itself. One that a person chose, and that showed no picture, takes nobody's place (above): under Ask me the first copy stays the one that Try again plays. Nor is it for a next copy that follows one that had played: the title keeps to the copy that showed the last picture (OD-26), so that one's words, Try again and record stay, also when Try again then doesn't start it. **A copy begun in an earlier session has played** (`choice(card).begun`, `CHORE-CARDS-18`): the HD copy begun yesterday that doesn't start today keeps the title, though the 4K one follows and fails too. Before that the minute went to the 4K one's record, and the card opened it the next time. For an episode, the copy begun is its series.

**A copy chosen in Sources fails, and so does its account's next one,** which followed by itself. Neither showed a picture, so neither counts: Try again plays the source from before the choice, and a third account's copy that then plays has that source as its `origin`. The words are those of the one that failed last. Had the next one played, it would have counted from its first frame, with a record of its own.

**A copy known not to play here.** From a list only the container is known, and §6 puts such a copy last. Its codecs are known once the film's page has read its details, and only where the provider gives them. When a rule for them says no (`Playability` answers `wont-play`), Play counts the copy as failed, without asking the provider for its stream:
- *Switch automatically:* Play starts the next copy at once. The key says Play or Resume, and the page shows no badge for a copy that isn't the one that plays;
- *Ask me:* **Play another version** stands first, Try here anyway after it;
- *Do nothing,* or no next copy: Try here anyway, as today.

**A copy that has played wins over the rule** (`US-71` b3): one whose picture came since the app started, for §6's first point too, or the copy begun last. The rules are starting values. The page's own copy can always be tried: OK on its ticked row in Sources plays it.

A next copy that is known not to play is neither tried nor offered; it stays in Sources. A copy that only warns ("Likely no sound: AC-3") is tried. So is one that **a learned failure** speaks against (US-28 AC3): such a memo is about a container, not a film, because `resolvePlayback` knows no codec. The memo of a 4K MKV that failed a second ago would rule out the HD one, an MKV too. So `cannotPlay` reads the profile's rules (`ruledOut`, `core/capabilities`: no rule, another app first, or the badge "format not supported"), never the memos.

Today no rule of the capability table is about a picture's codec, only about sound (DTS, AC-3). A browser finds out that it can't play HEVC by trying (below). The Android app can say it from its decoders (ADR-0021); a rule is data, and nothing here changes for it.

**A copy that gives its sound and no picture** is one that doesn't start. Tried with a film made for it (`vod-hevc.mp4`, HEVC and AAC, `tools/make-test-media`) on desktop Chromium 79, 158 and 159 without an HEVC decoder:
- `canPlayType` answers '' for HEVC, but the file is an MP4 and a list gives no codec, so nothing says it before.
- Chromium leaves the picture out and plays the sound: `play()` resolves, `loadedmetadata` and `playing` fire, `readyState` is 4, `currentTime` moves, `error` stays null. An MKV does the same. Without a sound track it fails at once, with a format error.
- **`videoWidth` × `videoHeight` is 0 × 0 from `loadedmetadata` on,** where an H.264 film has its size from that event on. So the html5 engine knows at the first frame, and waits for nothing: a film with no picture size rejects its start with `decode`, which reads `FORMAT_UNSUPPORTED`, the slot is let go, and the next copy follows.
- **The capability table can't say it:** its rules read the container, and whether HEVC plays is the hardware's. So it is data beside it, the profiles that tell a picture's size by the first frame (`core/capabilities/picture-size.ts`): `desktop-chromium` (measured) and `android-browser` (the same engine; UNVERIFIED on the phone); no other until a device has shown when it gives the size. It holds for every film and episode on those two, with a card or without: sound under a black picture was no film.
- An MP4 with sound alone looks the same and is refused too. A provider's film has a picture.
- **The words** (`CHORE-CARDS-18`; 05 §4.14.2): "Sound, but no picture", and that this device can't show the picture in Salon; before, "This video is MP4, which this device can't play". They name no codec: a list gives none, a film's page may have it, the player hasn't.

**An episode.** Its card is its series', so the next copy is another series of the same account. The episode is found there by `sameEpisode`, the strict rule of §9: at the same season and number, when both lists count alike so far. That needs the other series' list, asked for then, in the `user` lane, and kept a day. When nothing is found, the other accounts follow, as today. Its record names its own series, so the card opens that one the next time, and the next episode is that series' own: a 4K series that doesn't play is tried once, not at each episode. Built by PR 5: §9, "As built".

**How long one waits.** A copy whose container the element refuses, or that has no picture, fails at once. One that it can't open fails twice, 3 s apart, because a start that fails without a status may be a slot that isn't free yet (`maybeRefused`). One that **hangs** would do the same: the 15 s of a start, 3 s, then 15 s again. So **a hanging copy that has a next one isn't tried a second time:** the controller asks the policy (`movesOn`, a hook like `refuse`) before that second try. Measured on the mock provider with the real timings, in Chromium:

| A 4K copy that hangs | Failed after | Then |
|---|---|---|
| Its account has a next copy | 15.0 s | The next one is asked for at once (15.02 s) and plays at 15.07 s |
| It has none, or one account is chosen, or "Do nothing" | 33.0 s (15 + 3 + 15) | As before: the other accounts, or the failure's words |

The account check comes on top. The second try stays for a copy that fails before the 15 s, and for one that the account refuses (busy): there it may be the slot. The next copy itself, when it hangs too, is tried twice as any copy that has none after it. Under Ask me the person who has a next copy to choose reads the offers after 15 s. How the household's 4K copies fail is UNVERIFIED.

**One stream at a time.** The copy that failed is let go before the next one is asked for, by the lease as for any try; the mock counts at most one stream at once through all of it (`controller-html5.test.ts`).

**As built by PR 4's second half** (C17 to C29), where the code said more than this design:
- **A run starts by itself as before,** on the same failures, and only with two or more saved accounts, as without them there is no card (§11).
- **The next copy counts once it plays,** when it follows one that a person chose and that showed no picture: until then it stands for the same source (`standing`).
- **The state says it** (`OtherSourcesState`): `trying.version`, `offers.looking`; `notice` is `version` for another copy of the same account. Without a card a second copy of an account says "Now playing from ‹nickname›", as before. "Also tried" doesn't name the account that failed for its own second copy.
- **Another account's copies on the card** are tried and offered in §6's order too (`inCardOrder`), after the finder has found them; the ones that aren't on the card come last.
- **On screen,** a next copy that fails by itself, after one that hadn't played, becomes the film on screen, as one that plays does: Try again, Next film, Back's page and the account that the words name are its own. A copy that a person chose, and that showed no picture, leaves the film on screen as it was; the words name the account of the copy that failed.
- **`cards.choice`** (`apps/web/src/other-sources-parts.ts`) has `cannotPlay`, from the profile's rules. It has no `out`: within one account nothing changes with it. The page needs it, to choose between accounts (`US-71` b).
- **P1 to P3 are the page's** (the key Play, before any stream): `US-71` b3, with `nextCopies` and `ruledOut` (`versionInstead`, `apps/web/src/copy-choice.ts`). A list doesn't say what the details said, so `cards.choice` keeps the copies ruled out by their codecs, for as long as the app runs: when the version that Play started fails, the policy doesn't go to one of them.

## 8. Progress, seen, favourites

**Stars and minutes belong to the title, not to the account** (OD-25 item 3).

**Records stay where they are:** one per copy, in its own server's library. No new store, no migration, nothing deleted.

**Read by title** (`joinRecords`, the rule of §2). Continue watching and Home's favourites show a title once; the newest record gives the minute, the first star its place in the row. A film ended on one account isn't brought back by an older minute on another: the newest record decides, a watched one included (`AccountsLibrary.progress`). "Remove from Continue watching" removes every record of the title. A record's name is read once and kept with it, not at each change of the library.

**An episode** is joined by its series' title and year, as the grids join the series, and by its season and its number. Before PR 0 its record had neither: its title was "Larkhollow · S02E04", and nothing said that it was the series of 2021 and not that of 1984. **PR 0 writes them,** in fields that exist: the series' year in `ItemSnapshot.year`, the place in `ProgressInput.season` and `episode`. Nothing reads the place from the text of such a record, so the screens may write "S2 E4" or "S2 É4". Then:
- two series of one title and two years stay two entries, and "Remove" touches one;
- one episode in French here and in English there is one entry, as its series is one card;
- a record that says its place and no year is of a series without a year: joined across libraries, in one language, as §2 says;
- **an older record** has neither. Its place is read from its text, which every screen wrote in one way (`S02E04`); no other text is. Its series is the one that its library knows by the same ID (a star, a later episode), with its year or without one, else **the only one known by that title**. When two are known, or none, it stays an entry of its own: "Remove" would take another series' record with it. It is whole again as soon as its episode plays, or when the other account's copy is left (E1 writes over it). The price: with only the 2021 series known, an older episode of the 1984 one joins it, until it is played again. It joins what is shown; nothing is written into a library on the strength of it.

**As built by PR 0,** where the code said more than this design:
- **Who asks.** The saver learns which episode plays from `PlaybackObserver.started`, which now has the `PlayContext` too: `PlayInfo` names neither the series nor the episode a copy took the place of. `episodePlaceIn` (`core/app/playback/episode-place.ts`) is the function the other sources had in `apps/web`, now for both. The chosen episode's own account is asked, once, in the background lane. A place that isn't known, or not yet, costs nothing: the position is saved without it.
- **The year comes with the place.** An older record that plays from Continue watching makes an item without a year. With its place alone it would say "a series without a year" (above) and join nothing for good. So `episodePlaceIn` gives the series' year from the same details, for an item that has none.
- **A place once known stays.** A whole record is written at each position. When the details can't be read the next time, the new one keeps the place of the one it replaces (`keepPlace`), as it keeps its backdrop. So does a record that a backup file made before PR 0 replaces, with its year.
- **Home says nothing new.** Continue watching's card had words for the place that no record ever filled ("S02E04 · 32 min left"). They would repeat the title, which ends in it, so they show only when it doesn't. `US-71` b left the words of both as they are.

**Up next** is one entry for each series, not for each episode: one account may be at S02E04 and the other at S02E05 (`joinLastEpisodes`, `CardLibrary.lastEpisodes`). The newest record decides: the next episode is the one after it, in its account's list, and plays from there. A series whose newest episode Continue watching shows isn't in Up next, whichever account's record that card shows.

**The copy begun last** is the one whose record is the newest. A film's record has the key of the copy that played, chosen in Sources or not; one that followed a copy of its own account by itself has its own too (OD-26). Only a copy of another account that nobody chose, or one that isn't on the card, is recorded under the one it took the place of (§7). A series has no record: `lastEpisodeOf` gives the last episode of each copy by the series' own key, an older record's too, and `CardLibrary.begun` the newest of them.

**Written to each library that has the title:**
- the star: on, on the copy shown and on one copy of each other library; off, from every copy that has it;
- the minute: while a film plays, only its own record is written, as today. When it is left, one copy of each other library gets the same minute, then its own is written again so that it stays the newest. Going from one copy to another in Sources isn't leaving: "its own" is the copy that played last. An episode's record there says its place and its series' year too, so the two are one entry.

So **when an account goes away** (a trial ends, an account is removed), the star and the minute are in the other account's library.

**An account added later finds them too,** also when it comes after the first one ended: the usual life of a trial. An ended account is still saved, and its library is on the device. So whenever a card is opened, starred or played, its title is looked for in the library of every saved account, an ended one's included (`recordsOfTitle`: the title and the year; an episode by its series'). What the card's own copies don't have is written to one of each library (`CardLibrary.opened`); the newest minute decides, and when it is the ended account's, the card opens by §6 as if none had been begun, at that minute. At each opening, not only the first: only what is missing is written. For a series, the last episode is written when the page has read the new account's episodes: at the same season and number, by `sameEpisode` while the ended account's list is still in the cache, else by the number alone, which nobody can check any more. The page then says "Resume S2 E4", with Start over beside it.

Taking a star off, or "Remove", also reaches the ended accounts' records, or the next opening would bring them back. So it does those that a library's choices hide (a category hidden by hand, its adult switch): shown again one day, such a star would come back in every library. What is added or passed on doesn't count them: a hidden star is no star that the household sees.

**An adult title stays hidden wherever its record goes** (ADR-0020 §10.3). Providers don't agree on what is adult: one marks a film, or has it in an adult category, and another has it among the others. Each record is hidden by its own library's switch, so without more, a film played or starred while adult categories were shown would come back on Home from the account that doesn't mark it. So:
- **what is written says `adult: true`** when any copy on the card has the mark, or the record that is passed on: the star, the minute, and the film's own record, written again when it is left (also when no other library has anything to get);
- **a row judges a title by all its records** (`adultTitlesIn`, the rule of §2; a series by its star and by any episode). With a mark on one, each is shown or hidden as if it had it, by its own library's switch. So a record written before this, or by the player while the film runs, doesn't show it either. The records that hidden choices keep out of the rows count, and those of an account that has ended (`AccountsLibrary.whole`): the one with the mark is usually hidden itself;
- **a record judged so gets the mark itself** (`adult-marks.ts`, `CHORE-CARDS-20`), or a title would come back when the account that marks it is removed: its library is on the device, but no saved account leads to it. From the first row that a screen reads, whether adult categories are shown or not, and for as long as the app runs. It keeps its date, so no place in a row changes and the title's newest record stays the newest. It goes through an import's transaction (`LibraryStore.runImport`), which stores records as they are given and tells every service that holds the library; a library that can't be written is logged by its code, and the rows hide the title all the same;
- **a record once marked keeps the mark** when it is saved again without it (`keepKnown` in `core/app/library`, and an import from a backup): the player's record of an account that doesn't mark the title would take it away;
- **so the rows wait** until every saved account's library is read: they are empty, and `CardLibrary.state` says so. It is one read of the device's storage for each account that has ended;
- with one saved account, or one chosen, nothing changes: a record goes by its own mark.

What is left: a record without the mark, when no saved account's library had another one of that title with it while a row was read. Nobody can tell then. And the other way round: a title that a provider stops marking stays hidden here with adult categories hidden, until its star is taken off or its place removed.

**"Clear watch progress"** (US-53) goes by title too (`CardLibrary.clearProgress`): under All accounts it clears the library of every saved account, an ended one's included, because one that kept its minutes would give them back at the next opening. With one account chosen it clears that account's, as today. Settings calls it since `US-71` b, with words of its own under All accounts (§12).

**What is still lost:**
- the account that ended was **removed** before its title was opened again with another account (its library stays on the device, US-06 AC3, but no saved account leads to it);
- a title without a year, and an episode saved before PR 0 whose account has ended: only a record that says its year is written elsewhere;
- a star taken off, or a film removed, while one account is chosen: that one's library only, as today. Under All accounts, another one's star or minute is still there, and `opened` brings it back. The same for "Clear watch progress" with one account chosen: a title opened later under All accounts may bring its minute back from another account;
- the same for an account that is removed, and saved again after the star was taken off elsewhere;
- on Home, until the title is opened again: a row shows what the accounts that take part have, and nothing is looked for in their catalogues.

**As built by PR 3,** where the code said more than this design:
- **Every saved account's library is read by title,** not only the ended ones' (`AccountsLibrary.saved`). An account that takes part and didn't answer has no copy on the card either, and a star taken off without it would come back from there. For a copy in another category too.
- **What a library is written through** is a copy on the card that says the title and the year itself. A card can hold one that says no year beside one that does: two accounts of one server name one stream differently, and a third account's copy without a year joins the second. `copiesToWrite` leaves those out. And its account must be there still, and shown: nothing goes to the library of one that was removed, or has ended, since the card was made. Taking off and Remove go to all the saved ones.
- **"Missing" is a minute that isn't the newest.** `opened` writes to a library whose newest record of the title says another second, not only to one that has none. So a page that closed before `left` had written (the browser killed, the tab closed) is put right at the next opening. When all agree, nothing is written.
- **`left` passes on its record only when it is the title's newest.** A film left before its first position was saved has an old one, and another copy's newer minute stays. A film left in its first minute has none to pass on: it isn't in progress, as today.
- **After a minute was passed on, the newest record is written again,** in `opened` as in `left`: an ended account's too, so no copy counts as begun until one is played. 10 ms later, or two equal dates would leave the choice to the order of the copies.
- **One write at a time.** A star taken off while `opened` is adding one waits for it. A star that fails in one library is put back in the others; those put back stand last among the favourites, because the library dates a star when it is written.
- **When a film is left** is `PlaybackController`'s state (`followLeft`): nothing plays any more, or another title does. The composition root gives the state; the rest is in the chunk of several accounts.
- **The screens note cards since `US-71` b,** in one change with Home by title: before it, a film would have been there twice once its minute was in two libraries.
- `CardLibrary.begun` answers from what is read. The first question starts the reading: ask again once `opened` has resolved, and when a library changes (`AccountsLibrary.badges`).

The owner was told that what was watched before this feature, on an account that has already ended, doesn't come back (OD-25 item 3). For a film or a star with a known year it now does, while that account is still saved. Nothing was added for that: it is the same reading.

- Only when the year is known (`copiesToWrite`). A title alone may be another film, and a wrong record would stay. So a version without a year that was chosen in Sources has its minute alone.
- Without a year, "a single one" means a single record here: an account with `Larkhollow` and `Larkhollow 4K`, one of them starred, is joined on Home with another account's star, though the grid shows them apart. Taking the star off reaches both.
- Only libraries of accounts whose copy is on the card then.
- **Another copy goes on at the same minute** (`resumeAcross`): the same second when the lengths agree within 1 %, or when one isn't known; the same share when they differ by up to 5 % (a film at 25 images a second); else from the start: another cut. UNVERIFIED on real films.
- Rejected: one shared record per title (a new store, a migration, and a wrong join would mix two films' records for good); reading joins only (the minute goes with the trial).

**Channels** keep grouped Live TV's rule for stars.

## 9. Series

- **A page shows one account's seasons,** those of the copy it opened, and never mixes two lists. Sources offers the others.
- **The same episode** in another account is the one at the same season and number, **when both lists have the same numbers in that season so far** (`sameEpisode`). Else nothing passes: one counts in another way. How often real lists differ is UNVERIFIED.
- **The minute** goes to the other libraries as in §8. It needs the other series' episode list: read when an episode is left, in the background lane, at most once a day per series (the 24 h cache).
- **An episode only another account has** (OD-25 item 5): when **the account that the series plays from** has no next episode, the end screen offers "Next: S2 E5, on ‹account›" (`nextElsewhere`) and waits for OK. The account in use doesn't count here: a series often plays from another one (§6). So with A in use and the series playing from B, A's next episode is offered when B has none, and B's own starts by itself as in US-35, whether A has it or not.

**As built by PR 5** (E1 to E11), where the code said more than this design:
- **When a list is asked for.** The list of the series that plays is the one the player worked from: in the cache. Another one is asked for by three things:

| For | Lane | How long |
|---|---|---|
| The minute, once an episode is left | Background, in its account's turn, a day's list at most | As long as this device plays from that account it waits, and a play takes the request back. One that failed isn't asked for again that day, unless the device was offline |
| The next copy of an episode that fails; the end screen's offer | User, a day's list from the cache | 5 s; then it is as if the account hadn't the episode |

- **"Nothing else needs the connection" is what this device knows:** its own stream and its own requests. Another screen of the household on that account isn't seen; a list is one short request, not a stream.
- **The minute passes late, and only if it still holds.** While the lists are read, the next episode may have begun, by itself or not. So the minute is written as it stands then, or not at all when it was played again or removed; a library that has something newer of that episode keeps it; and the title's newest record is written last, the next episode's too.
- **The card is noted under the series' key:** `followLeft` gives `left` both keys, the episode's record and its series (`cardKeyOf`).
- **A series' page** calls `opened` a second time, with the list that it has read (`page`): only then is it known where the last episode stands in it. As §8 says, `sameEpisode` while the other list can be read; the number alone only when that account has ended. Called since `US-71` b.
- **A next copy that hangs** is given up after 15 s when the card has another series of the account, before anybody has read its list: the controller asks at once, and a list takes time. When the lists then count differently, or that series' episode has failed too, the other accounts come after 15 s and not after 33 s.
- **Under Ask me** the other accounts are looked in while that list is read. An episode's **Sources** stay as they were (`CORE-20`'s PR 4): one row per account.
- **The end screen's offer** goes through the card's copies in the order of §6, those of the accounts that take part: the copy that plays left out, another series of its own account not. The first that has the next episode is offered. It is asked for once the last episode has ended, not before: nothing is read near the end, while the stream still runs.
- **On screen** (05 §4.11.2): the panel of an episode's end. The offer mostly comes with it, from the cache: it stands first and has the focus. One that takes longer than a second stands last, and the focus stays on Back, so OK never starts what nobody has read. Neither autoplay nor "Next episode" in the controls knows of it. OK plays it from its own account, at the minute that its library has, and the series goes on there.
- **For a title whose card nobody noted** nothing of this happens: no list is asked for, `movesOn` and the policy answer as before, and the end screen is today's.

## 10. What stays as it is

- **The entry:** its name, its place, "Hide this category" (every account that has it), the rail (ADR-0020 §11.1). The Favourites entry shows each title once.
- **Sort:** the four orders, kept per device and kind. A card is sorted by the copy it shows. Another order reads nothing again.
- **The routes:** `#/movie/:id?acc=…` names the copy that is open, so a link and a reload open that copy; the category's route names the entry's first member. A card has no address of its own: its key is made of a title.
- **Previous and next film** (US-70) walk the cards, in the grid's order; the copy that plays is chosen by §6 when its turn comes. This changes US-70 AC2's last sentence. `ZapEntry.accountId` exists already.
- **Where one was** (J10, §5.5 of 05): kept by the `itemKey` of the copy shown, found again by any copy of the card.

## 11. One account

"One account on screen" is two cases, and only the first one is today's app:

| | Lists, rows, From | A title that is opened, starred, played or removed |
|---|---|---|
| **One saved account, or one chosen** in the chooser | Today's (US-69 AC8, US-71 AC12): no joining, HD and 4K are two posters | Today's: one library is read and written |
| **All accounts, and only one of them takes part:** a trial has ended, its successor was added. The usual life of a trial | Today's, of that account: nothing is joined, and every row is `AccountsLibrary`'s own. While it is in use, no `TitleCards` either | **§8's:** `begun`, `opened`, `star` and `remove` also read the ended accounts' libraries |
| All accounts, two or more take part | §2 to §6 | §7, §8 |

**The second case is what OD-25 item 3 was written for,** and `AccountsView.together` is false in it, as in the first. So the screens' lists go by `together`, and `CardLibrary` by "the view is All accounts, and two or more accounts are saved". **When the account in use is the one that ended** (`CMP-08`), `together` is true with one account alone, and the screens read the one that is left; `joinsCopies` keeps its copies apart.

There the page makes the card itself, of the one copy it shows (`createCardJoin`), and notes it in `CardMemory`. `recordsOfTitle`, `newestOf` and `copiesToWrite` take it as any other card. For "Remove" on Home, the row's record makes it. Two posters of one film in that account stay two: `opened` writes only what the account's library has on none of its copies of the title, so a star doesn't go on both.

With one account chosen nothing is looked for: what an ended one knew comes when the title is opened under All accounts.

## 12. The implementation

About 7 agent-days for the core. Each pull request turns its part of `cards.spec.test.ts` into tests beside the code, and has at most 400 lines of code.

| PR | In this order | Lane | Size |
|---|---|---|---|
| **0. What an episode's record says.** **Done** (#120) | As soon as this is merged: until then every episode played leaves an older record (§8). The series' year in the episode's item, so in its snapshot: `episodeItem` of the series page, the series that Up next and the player's next episode build for it (`features/series-detail/episodes.ts`, `home/up-next.ts`, `player/next-episode.ts`) and the finder's (`core/app/sources/finder.ts`). The season and the number in the position saved: `core/app/playback/resume.ts` asks for the place of the episode chosen once, when it starts, with the function that the other sources have (`episodePlaceIn`, from the cached details), because `PlayContext` has no field for it. What the code added: §8, "As built" | L3, L6, L7 | S |
| **1. One rule.** **Done** (#119) | `core/app/search/cards.ts` takes `createCardJoin`; `SearchCard` is `TitleCard` | L3 | S |
| **2. The open entry.** **Done** (#123) | `title-cards.ts`, `entry.ts`: `createTitleCards` on `GroupedTitles.items`, the accounts' turns, the limits. On the mock provider's three catalogues. §3's table again, from the real code | L3 | M |
| **3. The libraries by title.** **Done** (#124) | `card-library.ts` (Continue watching, Up next, favourites, `begun`, the star, the minute, what an ended account knew, also when one account is left: §11), `card-memory.ts`; the call when a film is left, from the composition root (`apps/web`, L5: the player's state in `app.ts`, the rest in the lazy chunk). `AccountsLibrary` gives every record (`progress`) and those of every saved account (`saved`). What the code added: §8, "As built by PR 3" | L3 | M |
| **4. One list of copies.** **Done**: C1 to C16 (#127), C17 to C29 (#134) | `card-copies.ts`; the finder leaves hidden categories out and reads the clean title. The player's sheet gets the same rows, and **a copy of the card that a person chooses plays without `origin`** (§7): `core/app/playback/other-sources.ts` (L7's) asks `CardMemory`, and `resume.ts` needs nothing for it. The player's screen moves to that copy as to the next film (`ui/features/player`, L6, about 20 lines). **The account's next copy follows one that fails** (OD-26, §7): for a film, `other-sources.ts` takes it from `CardMemory` and `nextCopies` before it looks in another account; its states say it (an offer while it still looks; a try and a notice of the same account). In two pull requests: C1 to C16, then C17 to C29. What they added: §7, "As built" | L3, L7, L6 | M |
| **5. Series in two accounts.** **Done** (#138) | `episodes.ts`: `sameEpisode` and `nextElsewhere` in use: the minute (`card-library.ts`), the next copy of an episode that fails, in another series of its account (§7; `core/app/playback/other-sources.ts`, L7's), and the end screen's offer (`ui/features/player`, L6's). What the code added: §9, "As built" | L3, L7, L6 | M |
| **`US-71` a. The grids.** In review ([brief](../../../../../../docs/briefs/US-71.md)) | After 2 and `UI-15`: `features/browse/grouped-model.ts` over `TitleCards`, From only for accounts apart; accounts that join an open entry (§3) | L6, L3 | M |
| **`US-71` b1. One star, one minute.** In review | After 3 and `UI-16`: the shared star and minute on the pages, Continue watching, Up next and favourites once; the card of one copy that a page makes when one account is left (§11); "Clear watch progress" by title | L6, L3 | M |
| **`US-71` b2. Sources on the pages.** Done (#222) | After 4 and b1: Sources (§7) | L6 | M |
| **`US-71` b3. A copy known not to play.** In review | After b2: the page's Play (§7, P1 to P3) | L6 | S |
| **`US-71` c. The next episode elsewhere.** Done (#234) | After 5, which has built the offer: its short name on the new end screen (`UI-18`; 05 §4.11.2). The TV's screen is `UI-18`'s | L6 | S |

0, 1, 2 and 3 can run side by side after this is merged. None needs `CMP-05` or `CMP-03b`.

**What `US-71` b1 does besides** (`CHORE-CARDS-17`):
- **Home's three rows are `CardLibrary`'s whenever `goesByTitle` says so,** also with one account left, and wait for `CardLibrary.state`: `AccountsLibrary`'s own judge an adult title by one record alone (§8).
- **The open entry's cards go to `createCardMemory`** (its optional `entry`), so that the next film in a grid is known too when it is left. `TitleCards.held` gives them. Not before Home goes by title, or a film left would be there twice; so `US-71` a left it out, as it left `note`.
- **"Clear watch progress" goes by title** when `goesByTitle` says so (§8): `apps/web/src/data-privacy.ts` gets `CardLibrary` as its `library`, after the playback stop as today. In `features/settings`, under All accounts: the scope says every saved account, the row works without an account in use as long as one is saved, "lost" names no account, and "kept" says the favourites alone (`settings.data.progress.scope`, `hint`, `lost`, `kept`, `none`, in both languages; 05 §4.12).

**Weight:** the rules are 3 KB (minified, gzip), in the chunk of several accounts, beside `cleanTitle` (6.2 KB with its words), which the grids, the pages and Home load already and share, and which PR 4's first half brought to the chunk of the other sources (11.5 KB before it, 17.8 with it). The first download got the few lines that join the two chunks (0.1 KB). PR 4's second half adds 0.8 KB to that chunk (18.6), 0.2 KB to the player's screen (36.3 of 60, since `CHORE-SIZE-18` moved parts of it to chunks of their own), its words to the sheets' chunk, and 0.3 KB to the first download (144.9 of 150): the engine's look at the picture's size and the controller's question before a second try. PR 5 adds 3.8 KB to the chunk of several accounts (24.0), 0.6 to the other sources' (19.3), 1.2 to the player's screen (37.5) and to its sheets (45.1), 0.7 to Home's and to the series page's, which share the small chunk where the rules now are, and nothing to the first download.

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
5. The page's line of keys has room for one more, before another app's: "Play another version" (§7, Ask me).

## 14. UNVERIFIED

- The owner's TV and phone: every figure is from a slowed laptop.
- How many real titles have a year in all the accounts. It decides how much is joined. The generator gives one to every film; the providers' share was never counted.
- Whether two providers' copies of a film run alike (§8), and whether they number episodes alike (§9).
- How long a provider takes to give a series' list, so how often the end screen's offer comes after its first second (§9).
- How a copy named 4K fails on the owner's devices: at once, by hanging, or with its sound alone (§7), and how often.
- **A copy that gives its sound and no picture,** on every device but desktop Chromium, where it was tried (§7): the phone's browser (taken as the same), the TVs, Safari, Firefox, and a Chrome that decodes HEVC with the graphics card and gives up on a file it can't. On a profile that `picture-size.ts` doesn't name, nothing follows and that copy is the one begun: Sources is the way out.
