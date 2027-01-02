# Smart categories: design

`US-64`'s design pull request (07 §5 row 23; OD-09 item 3). The brief: [`docs/briefs/US-64.md`](../../../../../docs/briefs/US-64.md). The story: PRD US-64, a proposal. Written 2026-12-24.

A smart category is a saved filter over whole catalogues: "films in French, 7 and more, the last 3 years". The home server answers it from the search's index; the device shows it as a category like the others.

| Half | Where | In this pull request |
|---|---|---|
| The filter, the ratings, the genres, the presets | `core/domain/smart` | The rules, with their tests |
| The setting and what a file may say | `core/schemas/smart.ts` | The schemas, with their tests |
| The numbers beside the index's rows, and the pass over them | `server/companion/src/modules/search-index/{facts,pick-titles}.ts` | The rules, with their tests; in the file since PR 1, asked over HTTP since PR 2 (`titles.ts` there) |
| Several accounts, one list of cards that keeps still | `core/app/smart/merge.ts` | The rule, with its tests |
| The setting, what the household chose already, the entries of each rail | `core/app/smart/{setting,household,rails}.ts` | Built by PR 4, with their tests |
| The join, as a part that loads on its own | `core/app/smart/titles-join.ts` | `smart-list.ts` and `index-pages.ts`, for Salon's own films and series (`US-72`, `US-74`) and, in their own chunk, the actors' pages (`US-75`), where what comes late goes last (`lateLast`) |
| The service, the states | `core/app/smart/{account-library,account-titles,smart-list,smart-titles}.ts` | Built by PR 3, with their tests; nothing makes it before PR 5. `types.ts` has the shapes, `smart.spec.test.ts` what the screens still must do |

## 1. The way of one question
```
 the household keeps          the device asks, one account at a time       the index answers
 SmartFilter ───whereOf───▶ SmartWhere ─┐
   leaveOut ──categoriesLeftOut──▶ IDs ─┼─▶ POST …/index/<id>/titles ──▶ pickTitles ─▶ itemsAt
 hidden categories ──isVisible──▶ IDs ──┘        a page of 100, newest first, total, builtAt
                                                        │
 cards, in one order  ◀── mergePages ◀── keyCopies ◀────┘   (one page per account at first)
```
The rule 5 of AGENTS.md is the shape of it: the catalogue stays on the server, and a device gets pages. A smart category never holds more than 500 cards, and reads no account further than 2,000 titles.

## 2. What a filter may say
`SmartFilter` (`core/domain/smart/types.ts`): the kind, `ratingMin`, `years`, `languages`, `genres`, `leaveOut`. All the conditions are met; within `languages` and `genres` one is enough. That is all: no "or" between conditions, no "not", no text. Each of them is one row of a form on a phone, and the three examples of the owner need no more.

- **A title that doesn't say isn't in.** A film without a year isn't in "the last 3 years", nor is one without a genre in "Comedy". The other way (keep what one doesn't know) would fill every smart category with the provider's worst-kept lists. The cost: with a provider that gives no year, "recent" is empty, and the preset leaves the rail (§6). Since `US-72`'s PR 5 the names of a title's lists fill in for it when the index is built: a film without a year in `FILMS 2026` is one of 2026, and one without a genre in `Comédies` a comedy.
- **`kind` is one.** Films and series have rails and ID spaces of their own, and a grid of both would need another card.
- **`ratingMin` is whole, 1 to 9.** Half points would promise a precision that §4 says isn't there.
- **Years move, or don't.** `{ last: 3 }` is stored as it is said, and becomes `yearFrom` when it is asked (`whereOf`): a backup read next year still means the last three. "Last 3" is this year and the three before it: with two before it, a film of 2023 would leave on 1 January 2026, sometimes a month after it came. There is no upper end: a film dated next year is new, not wrong. The year is the home server's (`ServerCapabilities.serverTime`): a TV's clock can be years off, and all the screens should agree.
- **Languages are the chips** (ADR-0019 §5): the tags of a title's categories, with those its own name says, as a hit of the search has them. So "in French" means what the FR chip means, a French version as much as a French film. The name says "in French", not "French films", for that reason. No other language can be asked for: the index knows them only as "other". ("Subtitled Turkish series", in the ideas, needs a new tag first.)
- **`leaveOut` is names, not IDs.** An ID means something in one account only, and a household changes accounts often. On each account the names become its own IDs (`categoriesLeftOut`), by the key that already groups categories across accounts (ADR-0020 §2.1): `FR | Concerts` leaves out another account's `French Concerts`, and the next account's. They join the hidden categories of the request, so the companion has one rule and not two: a title that is in another, shown category too stays in.
- **A small versioned value.** `v: 1` goes up when an old condition changes its meaning. A new condition doesn't raise it: the schema is strict, so an older Salon refuses the whole filter instead of showing "7 and more" for "7 and more, in 4K".

## 3. What the index lacked
Before PR 1 (`rows.ts`, `index-file.ts`) the year and the rating of a title were only in its JSON line, inside compressed blocks of 500: to filter on them, all 172 blocks would have had to be opened and 86,000 lines parsed, 0.14 to 0.2 s of the companion's one thread for each page (measured), where the pass below takes less than 1 ms. The language tags of a title were worked out for each hit, and nowhere kept. The genre was in no row: the source read it only with a title's details.

**Four lists of numbers beside the matcher's rows** (`facts.ts`), in the same order:

| List | Bytes a title | Holds |
|---|---|---|
| `ratings` | 1 | Tenths, 0 for none to believe (§4) |
| `years` | 1 | Years since 1899, 0 for none |
| `languages` | 1 | A bit for each of the six `LANG_TAGS`: the tags of a hit of the search, by the same function (`lang-tags.ts`) |
| `genres` | 2 | A bit for each of 16 genres |

**No date.** The matcher's rows stand newest first in each kind already, and that is the only order (§5).

**What it costs,** measured in the build container on PR 1's code, on `QA-04`'s catalogue and on one of the largest account's size (CMP-03's benchmark, words made various):

| | `QA-04`, 85,807 titles | The largest, 81,262 |
|---|---|---|
| Memory of an open index | 5.1 MB, and 0.41 more (8 %) | 8.9 MB, and 0.39 more (4 %) |
| Bytes a title | 62, then 67 | 115, then 120 |
| The file | 3.8 MB, and 0.13 more | 4.4 MB, and 0.18 more |

(MB of 1,048,576 bytes, as `RESIDENT_BYTES`.) The open indexes share 48 of them. Five of the largest take 44.7 MB without the lists and 46.7 with them: the household's five accounts still fit, with little room left. Of `QA-04`'s size 8 are kept, not 9. The process stays within ADR-0011 §6's limits, with no more than its runs differ by: the build peaks and the resident indexes, before and after, are in the companion's [`DESIGN.md`](../../../../../server/companion/src/modules/search-index/DESIGN.md) §12. `QA-04`'s films have no genre, so that list compresses better there than a real one would; the films of the largest have one since PR 1.

**Genres** (`genre-rules.ts`): 16, as data, with the words of the public databases in English, French and Arabic, because panels copy those. A word that nobody knows gives no genre. Adventure is with action, mystery with thriller, children's with family: fewer rows in a form, and each has films in it. In a series list the field is usual, in a film list it is optional and may be empty in all of them (UNVERIFIED). A title without one gets that of its category's name, in the same bits (`US-72` PR 5). A list's text is read to its 500th letter: a panel writes a few words there, and one of a million commas would be split into a million.

**The format became 2, once,** and **a file of format 1 goes on answering the search and the pages** until its account's next build. (This design first had it removed when it was opened. PR 1 changed that.) It is the same file without the lists: the same words, cut the same way, and the same layout, which test F7 holds with the number that format 1 had.
- **It is out of date from the start:** its header names no version for the genres (below), so the first device that asks for a build gets one, even within the 6 h. That is the one rebuild that each account needs, a minute. Languages, years and ratings alone could have done without the genre; it went in at once so that this happens once and not twice.
- **Why not remove it.** Nothing else is there to answer until a build has ended well, and a build may be days away or fail: only a person who opens Search or a smart category starts one, never beside a film, and the provider may be down. The household would lose its search for that long, for a change that no screen shows. Keeping it costs a second number in the header's check, and no state more on the device: for a smart category it **is no index**, so `/titles` answers 404 (§5), and the search and the pages answer from it all the while, through restarts and failed builds (test N1).
- **For these two formats alone.** When the words or the layout change, the older ones can't be read as they are: they are removed, format 1 with them (`FORMAT_WITHOUT_FACTS`; F7 says so when it fails).
- **After a return to the release before,** that one takes format 2 for another format: it removes the files and the accounts are built again, once.
- **The lists have names in the header** (`facts: { ratings: <size>, … }`), each a gzip member of its own, after the matcher's. A file of format 2 without one of these four, or with one that isn't as long as its titles, is broken. A name that a build doesn't know is passed over, and a list added later is read as "not known" where a file doesn't have it. So the next list needs no format 3 (§10).
- **The order of `LANG_TAGS` and of `GENRE_IDS` is layout:** a bit each. Moving one would make files that still answer say something else, so it takes a new format, and test F7, which holds the words and the tags, holds the four lists too.
- **The rules' versions are in the header** since `CHORE-SEARCH-17` (titles, languages), and `GENRE_RULES.dataVersion` with them: new words make an index old, and the next build that is asked for reads the lists again.
- **The genre's text is nowhere in the file,** its bits are. So a genre isn't looked at for the login, as the other texts of a title are: "Aventure" can be a user name, and every film of adventure would be left out.

**Counts in the build's log:** one line for the films and one for the series, `index titles read`. How many there are, how many have a rating, one above 9.5 (§4), 7 and more, 8 and more, a year, one of the 16 genres, and words that name none of them. Numbers only. No tool may read a provider (OD-08), so this is how staging says what the lists are worth, and whether the presets' 7 and 8 (§7) are the right numbers. On `QA-04`, whose films have no genre: `kind=movie titles=71234 rating=71234 ratingNotBelieved=0 rating7=21548 rating8=13212 year=71234 genre=0 genreUnknown=0`.

## 4. Which ratings
The provider's own: `rating`, else `rating_5based` twice (`readRating`). Nobody has measured them (UNVERIFIED), and a list never says how many people voted. Three rules, in the order of what they do:

1. **The rating says who is in, never who is first.** The order is by date (§5). So a film rated 9 by two people is one card among many, at its date, and not the first thing one sees; and the row changes when the provider adds films, which a list by rating never does.
2. **Above 9.5 a rating isn't believed** (`ratingTenths`): the title counts as unrated. No film or series with many votes gets there: the best stand between 8.5 and 9.5 in the public databases (general knowledge, not checked for this design; PR 1's counts say what a provider has above it). A 10 is one vote, or a panel's filler.
3. **0 is no rating** (already so in the source).

It is compared as the card shows it, in tenths: a film shown as 7.0 is in "7 and more".

Not taken: leaving out whole ratings (7.0, 8.0), which would empty the panels that round, or that only have `rating_5based`; a mean pulled towards the middle, which needs the votes; other limits for each provider, which need a measure first. **What stays wrong:** 9.0 by two people is in "Top rated". With an outside source (`CMP-06`, O-34) the votes come, and then a sort by rating too; the numbers go in the same byte.

## 5. The route, the order, several accounts
**`POST /api/v1/index/<indexId>/titles`** with `TitlesRequest`: the kind, the filter, the categories left out, whether adult titles are wanted, `offset`, `limit` (100 at most). The answer, `TitlesPage`: titles as a hit of the search has them, the total, and when the index was built. Under 50 KB, as the search: 100 titles take 27 KB at most in the benchmark. When a page would pass it, its last titles go, and the device asks for the next page from the number it got. **A title that has no room alone goes alone,** above the limit: with an empty page the device would ask for the same one for ever, and a title left out would shift every page after it. A page is empty only when nothing is left.
- **One index a request,** as the search. An answer for several indexes would be simpler for the device, and would tell the companion which accounts belong to one household (OD-23, ADR-0011).
- **404: no index, or one of format 1** (§3), which has nothing to filter on. For a smart category the account is then one without an index: it is named, and a build is asked for as for the others (§6), which starts at once because a file of format 1 is never fresh. **The search keeps it.** A file of format 1 answers every search, so the 404 is no reason to forget it: `AccountIndexes.gone` is never called from here (this design had it first; the household would have searched its opened categories alone until the build was done). The smart categories remember by themselves that this index answers no filter, and don't ask it again until it is another one: its `builtAt` or its ID has changed. That is kept in memory; a new start asks once more. When the file is really gone, the build's answer or the next search says so, and forgets it.
- **No state.** Each page is a pass over the kind's rows from the start: 0.4 to 0.7 ms for the films, less than 0.1 for the series. Then the titles are read from their blocks, 100 of them at most. A cursor kept on the server would save nothing: the last page of 47,098 films takes as long as the first one, 5 ms over HTTP, and 6 to 16 at P95 ([its measures](../../../../../server/companion/src/modules/search-index/DESIGN.md) §12).
- **The limits:** a body of 64 KB, for the hidden categories, as the search's, and 1,800 requests a minute from one device, counted apart from its searches. 500 cards are five pages in an account; a filter that is being made (§9) asks each account once for every change.
- **A request that isn't the contract's gets 400,** with the names of its fields: a condition of a newer Salon too, because an answer without it would be another filter's. **Years the wrong way round** (`yearFrom` after `yearTo`) are not refused here: no title meets them, so the page is empty, with a total of 0. No device sends them, because the filter that it keeps can't have them (`SmartFilterSchema`).
- **Not the search's own route with an empty text.** `SearchRequest` answers at most 50 of a kind, by rank, and has no pages; a query with a filter is a good idea for later (both are passes over the same rows), and would be the search's.

**One order: the title added last comes first,** then the provider's order. The index has it for nothing, the devices' "Recently added" has the same, and it needs no trust in a rating (§4). A title without a date comes last.

**What is left out:** the categories that the library hides, languages included (`LibraryChoices.visibleCategories`), adult titles unless the household shows them, and the filter's own names. The request says it, by the rule that the search and the lists have (`isItemVisible`), and the device looks again at what comes back. An account whose category list can't be read isn't asked: nobody could say what it hides. Try again reads its list again. The lists are read in the turns that the rails and the search share, and only of the accounts that have an index.

**Several accounts, one list** (`mergePages`). Each account's page is newest first, so the list is a merge: the newest title at the head of any account is next, and of two added at the same time, the first account's. It stops when an account has more that isn't here yet, and that account alone is asked for its next page. So the order is right from the first card and **a later page only adds: cards at the end, copies on the cards that are there.** No account is read further than the grid needs. The first pages of all the accounts go together.

**In slices of 25 ms** (US-72; `mergeSteps`): 22 accounts' pages are joined in 70 to 250 ms on Chromium 79 slowed 6 times, longer than a key may wait. A short join ends in its first slice, so nothing changes for it. Until a long one is whole, the cards of before show, or it loads; an account that answers meanwhile is put in by the next join; what is closed or asked anew stops it. If the person has gone further down meanwhile and the cards up to there would change, the join is done again with those held.
- **One card for one film,** by the rule of the grids (`createCardJoin`, ADR-0020 §13): one stream, or one title and one year. A card stands where its newest copy stands, shows that copy, and opens the one that `copiesInOrder` says, as everywhere. Once it is on screen it keeps the copy it shows, whatever comes (§6).
- **Without a year two copies stay two cards,** here only. The rule needs to know that an account has a single title of that name, and nobody has seen the whole of its list. A film without a year isn't in a filter by years at all.
- **A copy that isn't in the filter** (the other account gives the film no rating) isn't on the card. The page's Sources looks for it when it is opened, as for any card.
- **No total on screen.** Two accounts' totals can't be added, because they have the same films. The grid says "40 films" when it has them all, and nothing otherwise.
- **`builtAt` changed between two pages:** the index was built again, and the pages are off by the titles that are new. A title that comes twice is one copy (the join sees the stream), one may be missing until the next opening. Starting again would move the grid for a film or two.

**The numbers** (`limits.ts`): pages of 100; 40 cards ready below the last one on screen (about seven rows of six); 500 cards, then the grid says that these are the newest 500. The home server answers in milliseconds, so 40 is a comfortable lead for a held key (UNVERIFIED on the TV). They come 40 at a time, so a grid that scrolls isn't merged at every row. **2,000 titles of one account, however few cards they make:** where each film has four copies that is 500 cards; an account with fifty copies of one film would otherwise be read to its end. The grid then says the same as at 500.

**What a page costs the device** (Node, on a laptop with other work; the lowest and the highest of three runs, the first call of each included): the keys of 100 titles 1 to 13 ms, once a page; the merge of five accounts 1 to 6 ms with 100 titles each and 4 to 16 with 500 each, at every page. A TV six times slower, which is an assumption, stays under 100 ms a task (UNVERIFIED there).

**One request at a time for an account.** What a person leaves is aborted, and an answer that comes all the same is dropped. The accounts' first pages go together, however many they are: each is one small question to the home server.

**"The last 3 years" are the home server's:** `serverTime` of `/capabilities`, which goes on by the device's own running clock. A TV that is on over New Year's Eve has the new year; one whose service was made days after the app's start is behind by those days at most.

**One account chosen, or one alone that takes part** (`joinsCopies` is false, and so is `mergePages`' option): one list, and nothing is joined, its own copies neither. HD and 4K are two posters, as in that account's grid and in the search (US-71 AC12, `cards/DESIGN.md` §11): its pages have no Sources list of a card's copies, so the second one couldn't be reached. When two take part and one can't answer yet, the other's copies are joined: the pages have Sources then.

## 6. When an account can't answer
A smart category uses the search's `AccountIndexes` (`core/app/search`), so there is one place that knows which account has an index and what builds are doing. `SmartVisit.line` is the search's `scopeLineOf`, at the foot of the grid. **It is null until the list has stayed 2 s** (below): before that nobody has asked for the missing index, so nobody knows when it comes; a Back from a film waits the 2 s again.

| What happens | The grid | The line |
|---|---|---|
| No companion, or an older one without this route (`features.titles`) | No smart category anywhere, and nothing says there could be. Decided when the section opens: the rail never changes under the person | |
| An account has no index | The others' titles | "‹nickname› isn't in this list yet", with what the search says about when |
| Its index becomes ready meanwhile | Its cards join by the rule below: no card on screen changes | Goes |
| Its provider refuses an index, or it is busy or has expired | The others' titles | The search's "limited" |
| It hasn't answered after 400 ms | The others' titles; it joins when it comes, by the same rule | |
| No answer after 3 s, or a page that fails later | What it gave stays | It is named; Try again asks it again |
| Its index can't answer filters (a file of format 1: 404, §5) | As one without an index | The same |
| No account has an index | `loading` for 2 s, then `preparing`: the line in the middle of the grid says when | The same line |
| None will have one: refused, busy, expired | `failed`, without an error of ours | The search's "limited" |
| The companion is gone | `failed`, with Try again; cards that are there stay | "Limited" |

- **An account that joins is asked alone:** the others keep what they gave. They begin anew when one of them leaves, or is asked something else.
- **An account that joins late changes no card on screen.** It is the usual first evening, not a corner: an account passes the 400 ms, or its index becomes ready. The grids' `placeCards` isn't enough here: there a later account never changes the copy a card shows, and here the newest copy leads. So the rule is the search's (`placed`), in `mergePages`, for the cards **held**: those up to the last one on screen, once the person is among them. While nobody is (the remote is in the rail), nothing is held and the list is made anew, in order, as in the grids.
  1. **A held card** keeps its place, its key and the copy it shows. The other copies go behind it. It stays when no page has it any more, and when 500 newer ones came.
  2. **After them** everything is newest first at once, and a film counts by its copies **at or below the last held card**. When it has one it stands there and shows it, and a newer copy goes behind. So the cards just under the screen stay when the account that comes has the same films, all dated by one later import: that is what cards are for, and the person is about to reach them.
  3. **What waits** is the rest, and it is counted: films whose copies are all newer than the last held card. **No screen may say that number** ("3 new films"): a film counts too when another account has a copy that it hasn't given yet, and that will stand below the screen. It says whether there is something to put in order, no more. They take their place when nothing is held any more (`settle`: the grid is back at its top, or left). So does a film that is shown, held or not, and got a newer copy: it goes up, and shows that one.
  4. **What is read of the late account:** pages until they reach the last held card, 500 titles at most (`maxCards`), so five requests. The others' cards don't wait for it. When all 500 are newer, none adds a card to the grid: the copies of films that are there go behind them, the others wait. The grid goes on with what it had, and the account isn't asked again while those cards are held.
  5. **Below the screen** its other cards go between those that are there, and the list ends for a moment where its pages end. A list shorter than the one shown isn't shown while a page is awaited.

  Not taken: reading down to the last card shown. Nothing bounds it: "Top rated" has 13,212 films on `QA-04` (§7), and an account whose dates are those of one import has them all above, 130 requests away.
- **What a library no longer shows goes at once, held or not:** a category that was just hidden, adult titles, an account that was removed. The list shown loses them first (`onlyWith`, as in the search), then the accounts are asked again.
- **No answer from the opened categories instead.** The search falls back to the categories that the device has. "Top rated" out of three opened categories would look like an answer and be wrong, and the device's part would be a second engine for these filters. Nothing is better.
- **A preset without a title leaves the rail when that is sure:** every account that takes part has answered it, each with a total of 0. An account without an index, refused, silent, or not asked because its category list can't be read has not answered, nor has one whose index was built again since it did, and the preset stays. The indexes are built one after another: the Arabic account's, ready first, has no recent film in French, and says nothing of the French one's. The rail changes at the next opening of the section, never while it is open. The section says that it opens (`SmartTitles.opened`), and its presets are decided then, by the household's languages of that moment too. What the household does itself (hide, make, change, delete) shows at once.
- **And it comes back.** The conclusion is kept in memory with what it was drawn from: the accounts that take part, the `builtAt` of each one's index as this device knows it, and what each library shows. At each opening of the section it holds only if all of that is still so (of that kind: hiding a channel changes nothing for films; nor does another account in use, when the same ones take part). So a TV that stays on for days offers the preset again after the next build that it hears of.

**Who asks for a build: a smart category too** (OD-27, which widens OD-23 item 2): when an account that takes part has no index, one of more than 24 h, or one without filters. By the search's rules and with its code, `AccountIndexes.follow`: never beside something that plays here, stopped when something starts, the account in use first, one account at a time, not again after a refusal.
- **What counts is a list that stays on screen,** in Movies or Series. The rail opens what the focus rests on for 350 ms (05 §2, UX-7), so a person who walks down to Action and reads the names on the way opens two or three smart categories, and none of them is what they came for. So the service asks once the list has stayed for `SmartPages.stayMs`. **Proposed: 2 s.** Reading a name on the way takes less, looking at a wall of posters takes more, and a build takes a minute: nobody sees it begin 2 s later. PR 5 chooses, and gives its value as `pages`.
- **A row of Home never asks for one,** nor does the count of a filter that is being made, a section that opens on another category, or the app's start. They read what is there.
- **Two screens, one plan.** Search and a smart category each say who they are when they follow and when they leave (`IndexScreen`), because a screen may open before the one it replaces has closed: the late one's `leave` must not stop what the new one has just asked for. When the other one follows, that is a new opening, and a build that runs is joined.
- **For an index without filters** the build is asked for as if there were none (`FollowOptions.without`), and nothing is forgotten. The companion never calls such a file fresh; if one did, `ready` would come back, the page would answer 404 again, and the account would be named for the rest of the visit: one `ensure`, not a loop.

**The one that was open last is kept** for a Back, whole, with its account's answers: there at once, without a request. Reopened, it asks behind the cards for what was on its way when it was left and for what had failed; and for everything again when an account, what a library shows, or the `builtAt` of an index is another one. Another entry lets it go. One is kept and no more: a grid of 500 cards is the largest thing on a page.

## 7. The presets
(2026-12-25, OD-29: with `US-72` they become entries of Salon's own categories, one list and one setting, by its PR 6: [ADR-0024](../../../../../docs/adr/0024-salon-categories.md) §7. Until then they are as below.)

Five at most, there without a setting (`presetsFor`):

| ID | English | Français | Filter | When |
|---|---|---|---|---|
| `movies-top` | Top rated | Les mieux notés | 8 and more | Always |
| `movies-recent-fr` | Recent films in French | Films récents en français | In French, 7 and more, last 3 years | The household's first audio language that an account shows |
| `movies-recent-ar` | Recent films in Arabic | Films récents en arabe | The same in Arabic | The same: one of the three |
| `movies-recent-en` | Recent films in English | Films récents en anglais | The same in English | The same |
| `movies-dub-ar` | Dubbed into Arabic | Doublés en arabe | Dubbed into Arabic | An account shows العربية |
| `series-top` | Top rated | Les mieux notées | 8 and more | Always |
| `series-dub-ar` | Dubbed into Arabic | Doublées en arabe | Dubbed into Arabic | An account shows العربية |

- On Home the row's name says the kind: "Top-rated films" (« Films les mieux notés »), "Top-rated series" (« Séries les mieux notées »), "Films dubbed into Arabic" (« Films doublés en arabe »), "Series dubbed into Arabic" (« Séries doublées en arabe »).
- **By the household's own choices,** which it has made already: the audio order (`playback.trackPrefs`: French, Arabic, English by default) and the languages that an account shows (all three on a server where nobody chose yet, as in its lists). No question is added. With one account chosen, its languages alone. They are read before the first rail is made (`openPresetHousehold`): a preset offered by the defaults and taken away once Arabic turns out to be off would change the rail under the person.
- **The words** are in the screens' catalogues (`ui/features/browse/smart-names.ts`, by ID): a preset without a name in both languages doesn't compile.
- **8 for "Top rated", 7 with a language and years:** the narrower filter needs the lower bar to have a screen of films. On `QA-04`, whose ratings are even from 1 to 9.5, that is 13,212 films and 356; a real catalogue has fewer good ones (UNVERIFIED, PR 1's counts say).
- **No preset by genre:** nobody knows yet whether the lists have genres (§3). HOME-05 is a smart category of one genre, made by the household; a preset can follow PR 1's counts, as data.
- A preset is hidden, never edited: "Change" on one makes a copy of the household's own, and hides it.

## 8. Where it is kept
One setting of the device, `smart.categories` in `salon-library`: `SmartCategories`, the household's own (20 at most), the presets it hid, and Home's rows. `SmartCategoriesSchema` reads it, from the store and from a file: what can't be read goes alone, the rest stays. **After a return to an older Salon,** what that one can't read isn't shown, and is still stored until the household changes something there: a change writes the setting as that build reads it. Keeping what it can't read would take a second, raw copy of the setting, for a case that a new release ends.

A change applies at once, then is stored; when it can't be, it is undone and the screen is told. What the next start couldn't read back (a 21st, a name of 61 letters) is refused and not dropped in silence: the form of "Make your own" keeps to `SMART_LIMITS`.

**After a read that failed,** the setting looks empty, and up to 20 smart categories may be stored: the only copy. So a change reads again first. When something else is stored than the change was made from, it is refused and nothing is written; what is stored shows then, and the same change can be made again. The two aren't merged: it takes one failed read on a connection that works again.

**The backup carries it** as one more `PortableSetting` (`core/app/library/backup-types.ts`): the format `salon-export` stays version 1, an older Salon ignores a setting it doesn't know, and a file's setting replaces the device's as the others do: whole, when its date is the newer one. Of a newer Salon's file, this one takes what it can read, and a file that it writes has no more than that. An import tells the setting's owner to read it again; until PR 5 makes one, nothing in the page holds it. Names of categories are in such a file already (`CategoryPref.nameSnapshot`); no account and no host is in a filter.

**From the phone to the TV: not yet.** "Make your own" is on the phone, and the TV has no file to import. Until the screens share their choices (07 §6.5 row 3), or the code that brings an account to a TV brings settings too (row 8), a TV has the presets only. The presets are therefore worked out from choices that each device has, and all of what the household needs most should be among them. Of the two, row 8 is small and would be enough: a proposal to the orchestrator, not part of this item.

## 9. Where they show
Words for `UI-14` and `UI-15`; no drawing. They leave the place, PR 5 and PR 6 fill it.

- **The rails of Movies and Series:** after Favourites, before the provider's categories, presets first, then the household's own. Same row, same grid, same focus rules as a category. They look like the others but for a small sign before the name, which its accessible name says ("Smart category" / « Catégorie intelligente »). The very first opening still lands on the provider's first category: a smart one may need an index first. Afterwards the section opens where it was left (J10), a smart one included.
- **The wall and the ⋯ sheet** say the filter in words: "In French, 7 and more, since 2023" (« En français, 7 et plus, depuis 2023 »). The sheet has **Hide**, **Show on Home**, and off the TV **Change** and **Delete**. There is no Sort (§5), and no From.
- **Next and Previous film** walk the cards that are there, as in any grid (US-70); near the last one, the next page is asked for.
- **Home:** one row at the foot, after the favourites, two at most when the household chose them. Without a choice it is the recent films in the first language. It is asked for after Home can be used, once, 20 cards. No answer, no title: no row. It doesn't replace the tiles of a first start, and never moves the focus.
- **Make your own** (phone, tablet, laptop): at the end of the rail's list, "New smart category" (« Nouvelle catégorie intelligente »). A form of five rows and a name, which is proposed from the filter; each change asks each account for `limit: 1` and shows its total, account by account. The genre's row is there when an account answers a filter of all the genres with more than 0. On the TV there is nothing to type: one chooses, hides, and puts on Home.

## 10. "New this week" (`HOME-03`)
It asks another question: not when the provider says it added a title, but what the last builds didn't have before. Only its place is kept: a list more beside the rows, `firstSeen`, two bytes a title (a day), which a build would fill from the file before it. It needs no format 3 (§3), one more condition in `SmartWhere`, and an answer for the first build of an account, where everything is new. Nothing of it is designed here. "Recently added" by the provider's date is what the order of every smart category gives already.

## 11. What has to change in the contracts
Done by PR 0, in these four points.

1. **`core/ports/companion.ts`:** `TitlesRequest` and `TitlesPage`, which stood in `core/domain/smart` until then, and
   ```ts
   index: {
     /** `POST /api/v1/index/<indexId>/titles` (US-64): the titles that meet a filter, newest first. */
     titles(indexId: IndexId, request: TitlesRequest, signal?: AbortSignal): Promise<TitlesPage>;
   }
   ```
2. **`ServerCapabilities.features.titles: boolean`.** Without it a newer app on an older companion would read the missing route's 404 as "no index", forget the index and ask for a build, each time. The schema reads an absent one as false: an app and its companion aren't always of one build (a tab left open, a rollback).
3. **`ItemSummary.genre?: string`** (`core/domain/catalogue.ts`): the list's own text. The Xtream source gives it only with `role: 'server'`: a device never keeps it, so its lists and caches don't grow. OD-09 item 6 asks to keep such facts where the contracts allow it.
4. **The schemas** (`core/schemas/companion.ts`): `TitlesRequestSchema`, strict like the filter, and `TitlesPageSchema`. The answers' schemas, the search's too, don't name the genre: if a companion sent one, the device would drop it.

**ADR-0011** has an amendment for the contract (AM-41), one for PR 1 (AM-42: the lists, the format), and one for PR 2 (AM-43: the route, in decision 2). **03** §3.4.8, §4.4, §5.5 (the file) and §7.5 with the same.

## 12. The pull requests
Each ends green and changes nothing that shows until PR 5.

| PR | What | Lane | Size | After |
|---|---|---|---|---|
| 0 | The contract of §11, its schemas, stubs. **Done** (PR #132) | TL | S | this one |
| 1 | The four lists in the file, format 2; the genre from the lists; the counts in the log (N1 to N8). **Done** (PR #136) | L4, L2 for the source | M | 0, `CHORE-SEARCH-17` |
| 2 | The route, its limits, the benchmark with pages (P1 to P8). **Done** (PR #137) | L4 | S | 1 |
| 3 | The device's call and `SmartTitles`: pages, merge, states, builds (D, E, O; `smart-titles.test.ts`, and once on the real companion in `server/companion/dev/search.test.ts`); its `opened` is `rails.ts`'s, which it tells the first totals (`answered`), and so are its `entries`, but empty while no companion says `titles` (D1): the rails don't look at that. **In review** (PR #145) | L3 | M | 0 |
| 4 | The setting, the presets by household, the backup (T1 to T6). **Done** (PR #135) | L3 | S | 0 |
| 5 | The rails of Movies and Series, and the root's wiring: the setting and the household read first, `opened` at each opening, `SmartSetting.load` after an import (`apps/web/src/backup-service.ts`); one `AccountIndexes` and one set of turns for the search and this; how long a list stays before it asks for a build (`stayMs`, §6) | L6, L5 for the root | M | 2, 3, 4, `UI-15` |
| 6 | The row of Home (H1, H2) | L6 | S | 5, `UI-14` |
| 7 | Make your own (W1, W2) | L6 | M | 5 |

1 and 2 can be on staging weeks before the screens: the counts of PR 1 then say whether 8, 7 and 9.5 are the right numbers, and whether genres are worth a preset, before anyone draws a screen.

**Weight** (PR 3; minified, gzip, beside what the first download and the chunk of several accounts have): 9.4 KB for all of the device's part, of which 4.6 were there since PR 4 (the presets, the setting with its schemas, the rails, the merge) and 4.8 are the service. The search's index calls and `AccountIndexes`, which it needs, are 2.4 more. On a device that has loaded Search, all of it adds 6.8. **Not in the chunk of Movies and Series** (48.7 KB of its 60): with the index calls it would pass the limit. That of several accounts has the room (24.0), but one saved account has smart categories too and never loads it. So PR 5 needs a lazy chunk of its own, loaded when a section opens and the companion says `titles`. Nothing in the first download, and nothing in any chunk before PR 5: no screen imports it.

## 13. Not known
- **UNVERIFIED on any provider:** the share of titles with a rating, a year, a genre; what the ratings are worth; whether `added` is a date of arrival or of an import of the whole list, where everything has one day. The account imported last would then fill the 500 cards alone.
- **UNVERIFIED on the owner's devices:** the 400 ms, the 40 cards, a held key in a grid that comes in pages.
- **The five largest accounts** leave 1.3 MB of the 48 for the open indexes. A sixth of that size makes the longest unused one go, and come back in 50 to 60 ms: as before the lists.
