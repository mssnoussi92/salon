# ADR-0024: Salon's own categories, a language and a theme over every account

- **Status:** **Accepted** (2026-12-25), the design of `US-72`, `CMP-06` and, since AM-77, `CMP-08`. What to do is the owner's decision ([OD-29 to OD-31, OD-33, OD-34](../decisions-log.md)); how is this ADR.
- **Replaces,** as the way the sections open, the grouping by equal category keys (OD-14 item 4.2; ADR-0020 §4.2, §11.1), which stays as the view of the provider's categories.
- **Related:** PRD US-72, US-73, US-74, US-64, US-67, US-69, US-71; ADR-0001 (item 5, amended by this one), ADR-0004 §5 and §7, ADR-0011, ADR-0019, ADR-0020; [smart categories](../../packages/core/src/app/smart/DESIGN.md), [cards](../../packages/core/src/app/sources/cards/DESIGN.md)
- **In code with it:** `packages/core/src/domain/salon` (the groups, the themes, their words) and `packages/core/src/app/salon` (an entry, the reading, the bounds). **UNVERIFIED** means that nobody has measured it. "A server" is a provider's; ours is always "the home server". A "list" is one category of one account.

## Context
With all accounts together, the sections show one account's categories after the other's: only equal names join (ADR-0020 §2.1). The owner wants one list by meaning, Arabic first, then French, then English, made by Salon, with the providers' categories one step away; and for films a category for each of the last three years with a genre filter (OD-29).

What is known of the owner's lists (counted by the orchestrator on the owner's computer, 2026-12-25; only numbers left it):

| | Live TV | Films | Series |
|---|---|---|---|
| Categories, all accounts together: at least | 1,791 | 1,181 | 765 |

- 22 accounts are saved, some of them on the same server. Those hold the same lists.
- With version 2 of the language rules (`CORE-18c`), about 1,467 of these 3,737 names still say no language; version 3 is under way. Among the films' lists, the largest unread shape is plain English words and no language.
- One account has up to 13,931 channels and 57,910 films. The largest list has 901 channels, 6,676 films (docs/09 §2.7).

What limits us: a device never holds a whole catalogue (rule 5); the TV has 1.35 GB of memory and must move the focus in 100 ms; production has no companion; what a household hides stays hidden.

## Decision

### 1. What a Salon category is
**A group and a theme for one kind:** `live/ar/sport`, `movie/fr/action`, `movie/all/2026`. That ID is kept in settings and in the focus memory; the words on the screen are the screens', in the interface's language.

- **Groups:** every language together (`all`), Arabic, French, English, subtitled (`sub`), language not said (`unsaid`), other languages (`other`).
- **Themes of Live TV:** general, news, sport, films and series, children, documentaries, music, religion, events, others.
- **Themes of films and series:** new arrivals, all genres, action, comedy, drama, crime, horror, science fiction, children and family, documentaries, platforms (§3, AM-53), religion, dubbed into Arabic, others. Films also have collections, 4K, concerts and shows, sport. Series also have Ramadan and TV programmes. Religion, music, sport, shows, Ramadan and dubbed are our additions to the list OD-29 started from: the count (§8) says whether each is worth an entry.
- **Adult lists have a category of their own** (`live/all/adult`), the last of the rail, there only when the household shows them (US-49). Whatever its name says, such a list is in no other: not in a year, New arrivals, Others or a genre; and no index is asked for adult titles but for that category. **A title that the provider marks as adult in an ordinary list** is in that category too when an index answers (`alsoMarkedAdult`), and in no other. **An ordinary entry never shows a card that is known to hold a copy marked adult,** by the indexes or by the lists, whether adult titles are shown or hidden, and also when that copy is the only one *(the TL's decision, AM-69)*. Another account's copy of the same film goes with it, once the list with the marked copy is read. **Known limit:** no request is made to find out, so by the indexes a film that one account's provider marks and another's doesn't stays by the other's copy. With adult titles shown, a marked title is reachable in the provider's own category, and in the adult entry once PR 6b is there. The entry for adult titles is there without an adult list only once an index says that there are such titles (PR 6, X6d).
- **It is an entry like those there are:** a `CategoryGroup` (ADR-0020 §4) whose members are the accounts' categories that say it. Grouped Live TV, the zap lists and the cards take it as it is.

**One rule holds everything: each category that the household sees is in at least one Salon category, and one that it hides is in none.** An unknown name goes to "Others" of its language. A category of two languages or two themes is in both; when one of its languages is switched off, only in the other. **Films and series have two exceptions** *(OD-34, AM-76)*, since one who opens Arabic films looks for Arabic films. A list with subtitles is under "Subtitled" alone, whatever other language its name says. A list that is Arabic, or says no language, and whose name says that its films are from elsewhere (`أفلام أجنبية`, foreign films; `AR | Turkish`; Asian, Indian) isn't under Arabic nor "Language not said": it is under the other language that its name says too (`EN-AR | …`), else under "Other languages". Neither holds for a list dubbed into Arabic, nor for the subtitled one while "Subtitled" is off for its library: it is then with its language as before. No tag and no chip changes, so nothing is hidden or shown by it. When all its languages are off and the household showed the list by hand, it is in "Other languages".

#### 1.1 Films and series: where a title was made *(OD-33, OD-34; AM-77)*
A list says in which language one can watch a film; the owner wants it where it was **made**. So with the film database (§9) each film and each series also has an **origin**, known title by title, whatever list it is in. Live TV has none.

- **Eight groups:** Arabic, French, English, Turkish, Asian, Indian, Spanish, and other. **Only the original language decides,** never the country: a French film shot in Morocco is French, one in English paid for by France is English. So a co-production is in one group. The table is data in `core/domain/salon`:

| Group | TMDB's `original_language` |
|---|---|
| `ar` Arabic | `ar` |
| `fr` French | `fr` |
| `en` English | `en` |
| `turkish` | `tr` |
| `asian`, East and South-East Asia | `ja` `ko` `zh` `cn` (Cantonese, TMDB's own code) `th` `vi` `id` `ms` `tl` `jv` `su` `km` `lo` `my` `mn` `bo` |
| `indian`, the whole subcontinent | `hi` `ta` `te` `ml` `kn` `bn` `mr` `pa` `gu` `or` `as` `sa` `ks` `sd` `ur` `ne` `si` |
| `spanish`, Spain and Latin America | `es` `ca` `gl` `eu` |
| `other` | Every other language: Italian, German, Portuguese, Persian, Kurdish… |
| *By the country* | None, or `xx` ("no language"): the first country that the table knows, else the fallback below |

- **Inside Arabic, four regions, by the country:** Egyptian (`EG`), Tunisian (`TN`), Khaliji (`SA` `AE` `QA` `KW` `BH` `OM`), Syrian and Lebanese (`SY` `LB`). TMDB's `origin_country` is read; when it is empty, `production_countries`.
  - Any other Arab country (Morocco, Algeria, Iraq, Jordan, Palestine…) is kept as such: the title is in "Arabic" and in no region.
  - **Two regions:** in both. **But a Gulf country beside another Arab one doesn't count:** it is nearly always the money or the broadcaster of an Egyptian or a Syrian work (a rule of ours, UNVERIFIED until the count of §8).
  - Countries outside the Arab world change nothing: Tunisia with France is Tunisian.
  - **No country:** the one that its list's name says (§3, 3). Else "Arabic" alone.
- **The fallback, when TMDB isn't sure of the title or hasn't been asked yet: its lists' names.** Arabic, French and English by the language tags as today; Turkish, Asian, Indian and Spanish by a few words and codes of the same rules (`TR`, `Turkish`, `كوري`, `Bollywood`…). A country or a people that the name says, in French, English or Arabic, goes before the list's own language: `FR | Séries turques` is Turkish, `Films Egypt` Arabic and Egyptian. Then a language in a word before one in a code: `AR | English` is English. Two lists that say two groups: in both. No list says one: the mark in the title's own name does (`EN - …`), as its chips have it. Nothing said: no origin, and the title is under "Language not said".
  - **A list with subtitles, one dubbed into Arabic, or one whose name says "foreign" never makes a title Arabic** (OD-34): it is in the other group that the name says, else in none. So is a list that says Arabic and another origin (`AR | Turkish`): Turkish. One such list, or a mark in the title's own name, is enough: another list (`AR | New`) doesn't make the title Arabic then. With subtitles it isn't French either: `FR | VOSTFR` says what one reads. Dubbed, it isn't in the language that it says, nor in the one that its word for "dubbed" is in: `FR | Doublé` and `TR | Dublaj` are in no group, and `TR | Korean Dublaj` is Asian.
  - **Known limit:** most films of a list `FR | ACTION` are dubbed American ones. TMDB knows nearly all of these; one that it doesn't know stands under French.
- **Dubbed and subtitled lists keep their places.** "Subtitled" and "Dubbed into Arabic" answer another question, what one can watch, and stay entries of their own. In the groups above, such a copy is where its film was made, and **"available in French" and "available in Arabic" are filters by the copies' language** (the tags of today).
- **One rule still holds everything:** each title that the household sees is in at least one of these groups or under "Language not said", and one that it hides is in none. Switching a language off hides its lists, as today; it hides no group.

#### 1.2 The year *(AM-77)*
One entry a year from 2020 to this year, by the home server's clock, then one a decade (2010 to 2019, 2000 to 2009…), and "Year not known" last.

**Which year counts:** the title's own, which is the provider's field or the year its name ends with (OD-34); then TMDB's; then the one in its list's name. TMDB now goes before the list: a list `FILMS 2026` is often what came in 2026. The provider's own isn't corrected even where TMDB says another year: the card shows it, and a card under another year than its own would look wrong.

#### 1.3 The Top 500 *(AM-77)*
Films, and series, that the household's accounts have, by a weighted rating: **`score = (v × R + m × C) / (v + m)`**, R and v being TMDB's average and number of votes, **C = 6.5, m = 300 votes for films and 150 for series** (proposals, one line each in the code). Few votes draw a rating towards the middle, many leave it as it is.

- **The minimum:** 50 votes to have a score at all (§9's limit for a rating). Above it, the weight does the rest: if the 500th stands near 7.6 (UNVERIFIED), a film rated 9.0 needs about 240 votes to be there and one rated 8.0 about 830. A rating over 9.5 isn't believed, as today.
- **Left out:** a title whose genres are only documentary or music (concerts), a title marked adult, a title that TMDB isn't sure of. The provider's own rating isn't used: nobody knows who gave it.
- **The same order inside a group** ("Arabic, best rated"), so that it isn't only American and Japanese films that are found by it.
- **Why not IMDb's ratings:** §9.1.

### 2. The list on the screen: short, and one way between languages
The rail stays **one list**, Arabic first, then French, then English. Each language is a heading, which takes no focus.

```
Favourites · Films 2026 · Films 2025 · Films 2024 · Top rated · the household's own filters (US-64)
ARABIC                  New arrivals · All genres · Action · Comedy · …      12 at most
FRENCH                  the same
ENGLISH                 the same
SUBTITLED, LANGUAGE NOT SAID, OTHER LANGUAGES
Adult (only when the household shows it) · Provider's categories
```
- **Twelve entries a language at most.** Past that, themes join "Others", where they stand one after the other, in a fixed order kept as data: for films sport first, then concerts, religion, 4K, collections and horror; for series religion, horror, science fiction and documentaries (the last of each since AM-53). What the household took off the rail goes first and isn't folded. An entry without a list isn't there.
- **Nothing moves while the accounts answer.** The order is the table's, whoever answers first.
  - The rail is drawn at once from what the device kept of each account's names the last time, also of one that is down.
  - The very first time, entries come in their places as the accounts answer, and the row in focus stays where it is on the screen. When all have answered, or 5 s after the first entry once each account has had its time (below; 20 s at most; a proposal), the rail is settled: no entry comes or goes until the section is opened again, and the open one is never folded away. What the household hides meanwhile leaves at once, settled or not.
  - **Kept names come before the accounts that are down** (AM-64). Each account is asked once with a short limit, 1.5 s; one that says nothing gives its turn back and asks for another one at once, behind those that haven't had theirs (AM-67): it then has 5 s, and after that the usual retries. The account in use waits for no turn, so it has the 5 s from the start. **The rail waits until each has had that time,** and without an entry for as long as somebody may answer: 22 accounts that take 2 s each are all there when it settles, 17 s after the first entry, and one that is down holds it a few seconds. So with 22 accounts a second start draws them all together, in their final order, as long as every account answered once before. **A very first start** draws the account in use, then the others four at a time: an Arabic list that comes after the rail settled joins "Arabic, sport" if another account brought that entry, else it waits for the next opening, where it is in its place at once.
  - **Each rail settles by itself:** the section's, and the player's list, which may have folded what the page has open. The player opens its own on the channel's entry, and `entryIn` finds in it where that entry, or its list, stands there.
  - An account that answers later adds its lists to the entries there are. An entry that it alone would bring comes at the next opening; until then the foot names the account, and its lists are in the provider's categories.
- **From one language to the next: Left.** Left on the rail does nothing today. It now opens the short list of the groups in the same column (8 rows at most); Down chooses, Right or OK opens. **Arabic to French: Left, Down, Right; to English one Down more.** One lands on the same theme when that language has it: Arabic sport, then French sport. Down past the last Arabic entry also goes on into French. In the player's list the same key does the same.
- **The order of the languages is a new setting,** starting as Arabic, French, English. It isn't the order of the sound (`playback.trackPrefs`, French first by default): that one decides which copy of a film opens (US-71 AC5), and to read Arabic lists first isn't to want Arabic sound first. The two stay apart.
- **A filter is rows under the open entry,** not a toolbar (05 J3): the genres under "Films 2026", the countries under an Arabic entry whose lists name two or more, the platforms under "Platforms" (§3), **and under "Others" its lists by their providers' own names.** The one chosen last is remembered.
- **The years are for all languages together,** films only: this year and the two before it, by the home server's clock, else the device's. An entry that no account can fill leaves the rail.
- **A year in one language: Left on it, as everywhere.** The list then has "All languages" and those of the household that have that year; French gives the French films of 2025 (`movie/fr/2025`) in the place of that row, with its own genres under it. So French comedies of 2025 are Left, French, Comedy, and the rail keeps three years.
- **The Arab countries are rows under the open entry,** a filter, and not an entry each (the owner's answer for the general channels, OD-30 item 1; the same here for every Arabic entry). PR 2b builds it.
- The very first opening lands on the first entry of the household's first language; later, on the last one (05 J10).

**Films and series, once the indexes know the origins** *(AM-77; the screens are in [05 §4.7.1](../05-ux-design.md), and this sketch follows them since AM-79)*:

```
Favourites · Top 500 · the household's own filters (US-64) · Filters
ARABIC                  All years · Best rated · 2027 · 2026 · … · 2020 · 2010-2019 · 2000-2009 · …   · Year not known
   Egyptian · Tunisian · Khaliji · Syrian and Lebanese       under Arabic in the list of the languages, each with the same rows
FRENCH, ENGLISH, TURKISH, ASIAN, INDIAN, SPANISH, OTHER      the same, without the regions
ALL LANGUAGES           the same, without Best rated: the Top 500 is it
SUBTITLED, DUBBED INTO ARABIC, LANGUAGE NOT SAID
what no year and no genre says: Ramadan, platforms, collections, 4K, concerts, sport, TV programmes
Adult (only when the household shows it) · Provider's categories
```
- **The language first, then the year.** One language at a time is open on the rail, chosen with Left as above; the order of the three first is the household's setting, the others follow in this order.
- **With a single saved account too** *(AM-79)*: this rail needs the home server and a sorted index, not two accounts. Without them that household has its provider's categories, as today.
- **The regions are in the list of the languages,** not under each year *(AM-79)*: under an open year they would put four rows between it and the next. So each has its years and its best rated. Live TV's countries stay under the open entry (OD-30).
- **The genre, the rating and "available in" are filters** of the whole rail, no longer entries: one filter row, whose choice stays when the year or the language changes. While one is on, the entries that only a list's name makes aren't there: nothing says the genre of their titles *(AM-79)*.
- **An entry without a title isn't there,** whatever filter is on: the indexes count all of them in one answer (§6.1). What appears or goes while the pass runs does so at the next opening, as AM-71 says.
- **More than twelve entries a language,** on purpose: eight years and about eight decades. They are in the order of time, so one knows where to go.
- **Live TV keeps the rail above, unchanged.** So do films and series without the home server, without a key, or while their indexes have no origins yet: §1's groups and themes from the names, and the three years.

### 3. How a name is read
1. **The language:** by `classifyCategory` and nothing else (ADR-0019). It also gives the words it didn't use. A list called `غير مترجم`, "not subtitled", isn't under "Subtitled" (AM-53): since AM-58 the language rules read that word themselves, so it has no such tag either.
2. **The theme,** in those words: a year; then the longest phrase of the table; then words that say nothing here ("films", "channels", a quality, a country, `VIP`, `Network`, `Foreign`). "Play", "plus", "box" and "office" say nothing only next to such a word: else they are part of a name. Nothing left: "all genres" or "general". Unknown words left: "others".
3. **The country,** for Arabic lists: a code or a name. A list that says no language keeps its country too, for the day a signal places it (§4).

The table is data in English, French and Arabic, with a `dataVersion`: plain words, and since AM-53 the public names that some lists are called by and no other word: leagues, sports broadcasters, streaming services, a few series of films. **They are there to be read, and that is all there is of them:** Salon ships no logo, no picture, no link and no content of theirs, and still no real category (ADR-0001). A broadcaster of more than sport gives way to the word beside it: `beIN Movies` is films. Genres' words come from US-64's table and quality marks from the matching rules, so no word is kept twice. A test refuses a word that has two themes in one kind. Lists named after an actor, and channels grouped under a general broadcaster's name, are in no table: they stay in "Others", by their providers' names.

**Platforms** (AM-53): of the lists that the first version left unread, 9 to 28 % are sorted by streaming service. Films and series have one entry a language for them, "Platforms" ("Plateformes", "منصات").
- **Its rows are the services,** as the genres are a year's. A row is known by an ID of its own (`PLATFORM_IDS`: `netflix`, `shahid`…), whatever word the provider used. They are there from two services on, in the table's order. A service with one list has its row like the others, since one looks for it by its name. A list that doesn't say which service ("Originals") is in the whole entry only.
- **A genre goes first:** a service's action films are under Action and not here, because one looks for action before one looks for a service. The same for children, documentaries, religion, concerts, sport and Ramadan. A year keeps its own entry. New arrivals, collections, 4K, TV programmes and the dubbing say when a list came or how it is, so it is there and here.
- **Some of these names are ordinary words** (Prime, Max, Apple, Peacock, شاهد). They count when the rules know every other word of their part: `PRIME HD` is a platform, `Prime Minister` isn't.
- **In Live TV they say nothing,** also the services that are broadcasters too: `AR | OSN` is General, and a word beside the name decides (`OSN Movies` is films). A general broadcaster that isn't in this table is in "Others", as said above.
- **The household sees the entry once and may say no.** `readsPlatforms` in the table then takes it away, and its lists are in Others, by their providers' names, as they were.

**Where:** in the data worker, with the language tags, kept beside them in the cache (`Category.about`) and read again when a version changes. One number stands for the versions of both tables, so that either change is seen; the names are then read from the cache, and no provider is asked. The TV's main thread does nothing for it. The reader takes 0.6 to 0.9 s for 3,737 names on a busy laptop, its first run included; version 2 of the table takes about a quarter longer than version 1. On the TV: UNVERIFIED.

### 4. When the name says no language
About four names in ten. Three signals may still place such a list, in this order:

| Signal | It places the list when | Its limit |
|---|---|---|
| **The letters of its name** *(AM-58)* | a word of it is in Arabic letters, and none has a letter that Arabic hasn't (`پ چ ژ گ ک ی ٹ ڈ ے`: Persian, Urdu): then with the Arabic lists | Only once the name was read, since a name that nobody has read may have a code |
| **Its own titles or channels** (`FR - …`, `AR: …`) | at least 10 of them say a language, these are half of the list or more, and 8 in 10 of them agree | Known only once the list was read, so from the next opening. **With an index it isn't needed:** each title is placed by its own marks |
| **The account's other categories** | at least 10 of the same kind say a language, and 9 in 10 the same one | It says nothing for an account that mixes languages |

- **A signal places, and does nothing else:** no chip, no tag, no effect on US-63 or on subtitles. A wrong guess puts a list in the wrong place; it never hides one: when the language it gives is switched off for that account, the list stays under "Language not said". Such lists come after those whose names say the language.
- **The two that count voices are tried first on the names that do say their language** (§8). Each is turned on from 95 right in 100. Their numbers in the table are a proposal.
- **The letters are on** (AM-58), for films, series and Live TV. Since AM-76 they no longer place a list of films or series that says it is from elsewhere (§1). Of about 3,700 real names, 165 lists are written in Arabic letters and say no language (55 of Live TV, 83 of films, 27 of series). 25 of them are "foreign films" or "foreign series" in Arabic, so made for people who read Arabic. Among the names in Arabic letters that do say a language, 84 to 95 % say Arabic. That is under the 95 asked of the others, and accepted: this signal says whom a list is written for, not the language of its films. A name that says another language keeps it.
- **An English word isn't a sign of English films:** providers write in English for everybody.

**What remains is shown by theme, under "Language not said":** Action, Comedy, Children… with the same twelve at most. A name can say what the films are and not in which language. The foot of "Arabic, action" names "Action, language not said" and opens it.

**A name that says neither** (`EXAMPLE+`) is in "Others" there. It isn't a pile without a name: its lists are the rows under it, by the names their providers gave them. **With an index its titles are also under their own genre,** title by title: "Action, language not said" has every action film that nothing says a language of, whatever the name of its list. This is where TMDB's genres help most (§9).

### 5. Reading a hundred lists
One theme can gather over a hundred lists. **Nothing is read before the entry stays open** (350 ms, as today).

1. **Two accounts of one server are read as one only when their lists are the same.**
   - *The server* is the account's `sourceKey`, never its `libraryKey`: an account that was replaced may have kept the library of another server, where the same IDs are other channels.
   - *The same lists:* equal categories (IDs and names, so their number too), and then the first list that is opened, asked of both, gives the same streams. **Any difference, and each account is read on its own:** a package with more channels loses none. That one equal list speaks for the others is UNVERIFIED (G0-9).
   - *What proves nothing, and for how long* (AM-65): two empty lists are equal and prove nothing, so the next list is asked of both too. Live TV, films and series are judged apart. What was learnt holds for 12 h, as a list does in the cache, and ends before that when the categories of one change or when its server or its user name is replaced. It is in memory only: a page that starts asks again, one list for each account, and with no request while the cache has it.
   - *Read as one:* the account in use is asked when it is one of them, else the first. The other gives the same streams under its own login, as a source of the row or a copy on the card, and is asked for one only when it plays (ADR-0020 §13). When the first one is refused, the next one is asked in its place.
2. **The order:** the first list of the server in use, the first of each other server in the accounts' order, then the second ones; an account read on its own comes in its server's turns, after its neighbour. The rows are in that order whichever server answers first; one that hasn't answered in 3 s is passed. A server that hasn't even begun to answer by then goes last and has 10 s the second time; after that its other lists show if the cache has them, however old, and are not waited for (50 ms each); the rest are given up, and the foot names their accounts.
3. **The pace:** one list at a time a server, two servers at once. A server that hasn't given its list after 1 s isn't counted, and from then on three others are asked side by side (ADR-0020 §1.6); once one has been passed after its 3 s, the rows wait only that 1 s for each of the others. While something plays, an entry opened over the picture reads the first list of each server, and no more by itself. A list that the cache has kept for more than 12 h is asked for again in its server's turn, not behind it; the very first one shows meanwhile, and if it has changed the rows are made again. A channel that starts stops that request; it is sent again once nothing plays.
4. **Live TV: the rest comes by itself** while the entry stays open, **up to 5,000 channels** on the TV and the iPhone, 10,000 elsewhere. The largest account has 55 channels a list on average, so 5,000 are about 90 lists. That can be more than an account's whole Live TV: rule 5 is kept by asking for one category at a time and by this bound. It stops when one leaves or a channel starts, and goes on at the same place. The lists stay 12 h in the cache. **A hundred lists take 14 to 20 s** on Chromium 79 slowed 6 times, from two servers that answer in 0.1 s, with the first rows in about a second or less (`US-72` PR 3a); on the owner's TV: UNVERIFIED.
5. **Films and series without an index:** the next list is asked 40 cards before the end of the grid, not before, up to US-71's bound (10,000 copies on the TV, 20,000 elsewhere). A list of films can be 2.3 MB.
   - *One list at a time,* and its cards say whether another one is needed: a list that only adds copies to cards that are there is followed by the next. Others are asked beside it when the first lets 1 s go by, or when the last list asked didn't come; whichever comes first then goes in. While something plays, as in item 3.
   - *One card for each title,* by the rule of the grids (ADR-0020 §13). **Without a year** (AM-68) a copy joins another account's only when each of the two has a single list in the entry. That rule needs an account's whole part (US-71 AC2), and here it is read as the person goes: a card that shows can't be taken apart once a second film of that title comes. Else such copies have cards of their own, as in the smart categories (US-64 AC5). When an account gets a second list meanwhile, or has one left, the cards are made again at the next opening; two accounts of one server share a card all the same, by the stream.
   - *A list read anew* (one kept more than 12 h) moves no card while the person is among them: what is new goes to the end.

**What the person sees meanwhile:**
- the first rows as soon as today's category would show them;
- at the foot: "31 lists of 104 read". The count says "640 and more" until the list is whole;
- nothing moves: a later list adds rows at the end, or a source to a row that is there;
- Sort is there only when the list is whole;
- past the bound: "5,000 channels are here. The others are in the provider's categories", with the way to them. A country chosen reads that country's lists only, and is the short way through a long list;
- a row of ornaments that a provider uses as a heading (`#### NAME ####`) is no channel: not shown, not in a zap list.

**Zapping** goes through the rows there were when the channel was chosen, and starts over at the end (US-20).

### 6. Films and series with the home server's index
- **The index answers by title,** newest first, a page of 100 at a time, 2,000 cards at most (US-64 has 500 for its filters; a proposal). An entry asks for its language and its genres, **and for the titles of the categories whose names say it** (`alsoIn`, new in the contract). A theme that no genre says (4K, collections, sport) asks for those categories only, and "language not said" for the titles that no category and no mark says a language of (`unsaid`, new too). `unsaid` narrows the genres, never the lists of `alsoIn`: a title marked `FR - …` in a list called `ACTION` is in "French, action" by its mark, and stays in "Action, language not said" with its list. Taken out there, it would be in no entry when French is off.
- **"New arrivals" and "All genres" aren't one list twice** *(AM-69)*. Both have the newest added first. "All genres" is every title of the language; "New arrivals" those of this year and the two before it, with the lists whose names say it. An index has the day a title came to the provider, and a whole old catalogue may come in one day.
- **A list that a signal placed** (§4) says no language to an index either. Its titles are in that language's entry by their list, and "Language not said" leaves that list out *(AM-69)*.
- **A list that says the entry's language and stands elsewhere** (§1, AM-76) is left out of the question, or the index would bring its titles back into Arabic. A title that another list of the entry has too stays.
- **A language that a library has switched off** isn't asked of its account by title: a title marked with it stays with its list, under "Language not said".
- **A category's name gives its genre** to the titles that have none, when the index is built. The companion runs the same code as the device.
- **The years** ask for the title's own year, and in one language for both. The year in a list's name counts only for a title without one. **The genres** under a year are those that the first page counted.
- **One index is enough for accounts that have the same lists** (§5.1); any others have one each. Two indexes that gave the same titles and the same number of them to one question prove it as well as a list does *(AM-69)*. They are asked as one only when their libraries hide the same lists.
- An account without an index gives its lists (§5) after the titles of the others. Until an index answers, those lists are there: the grid is never empty.
- **A home server that is slow or away** *(AM-69)*. When no index has given a card after 1 s, the lists are read too, and whichever has something to show first has the entry until it is opened anew. An account whose index says nothing for 3 s, or fails, gives its lists. Where one index answers for several accounts, each that stays silent takes its own 3 s before the next one is asked: three silent accounts are 9 s, and the lists are there meanwhile. So nothing waits for the home server without end.
- **An answer that is late moves no card on screen:** the first 40, and those up to the last one that the person has reached. Older films of that account go between the cards below. Its newer ones wait until the grid is back at its top, until the indexes have no more (they are then at the end), or until the next opening.
- **The entries that no list's name says** *(AM-71)*: "Top rated", a year, a language's genres, "New arrivals" and "All genres", the adult entry. The rail is decided from the names and waits for no index. Once it is settled, the indexes are asked for what it lacks, one title a question; what they find is kept in memory and is there **at the next opening**, so no row comes under the finger or the focus. The three years (OD-29 names them), "Top rated" and "Dubbed into Arabic" are there at once when an account has an index, and leave at an opening once every account has said that it has none (US-64 AC2). One question at a time, each account only what nobody has found yet, accounts with the same lists once; one that is silent for 3 s isn't asked more in that visit.
  - **A bound:** a question every 250 ms at most and 120 in one opening; the next opening goes on from there, and nothing is asked once the section is left. The home server takes 600 a minute from a device, the person's own pages among them. The three years are asked first; none in a language's "All genres" is none in all that is narrower, and a year of all languages that has none has none in each. With 22 accounts, films: 98 questions, or 176 when nobody has a film of the three years.
  - **What is known is kept by account.** An index built again, or a list that is hidden, has that one account asked again, and what it had said stands until it has answered; but nothing of a language or of adult titles that no library shows now.
  - **A year that nobody has,** as on 1 January, is there until every account has said so, and opens empty: the grid says it in plain words.
- **The genres under a year** come once, all together, when each index asked has counted or failed: with its first cards or later in the same visit, also when the lists were first; none when no index answers within its limit *(AM-71)*.
- **An index file made before the genres, or by older rules,** is asked like the others and answers less: a title is then where its list's name puts it, and in a year only by a year of its own. A file of the first format can't answer, and its account gives its lists.
- **Who starts the preparation of a catalogue: opening Movies or Series may** (the owner's answer, OD-30 item 2), by OD-27's rules as they are: the list has to stay 2 s, nothing may play on that device, and a film or a channel that starts there stops it. Salon's categories are the first thing these sections show, so nearly every visit would ask: once a day a server at most, one catalogue at a time, up to two minutes each. The limit holds for the whole server: when its accounts have different lists, a visit prepares one of them a day: one without an index first, then the oldest, and the account in use when they are equal.
  - **When it begins** *(AM-72)*: the opening only notes that a preparation is wanted. It begins after two quiet minutes in a row, on whatever screen: the app visible, nothing playing, no Search or smart category that asks for its own. So the usual way in, opening Films and starting one, costs nothing: the preparation comes two minutes after the film, and only then is the day used. One server follows another; a film, or an app that is hidden, keeps the next one for the next two quiet minutes. A preparation that runs is stopped by a film, and goes on when the app is hidden. What is wanted is in memory only.
  - **What counts as a server's day** *(AM-72)*: an index of less than 24 h of any saved account on it, whoever made it; else a build that a section of this device began, also one that was refused, that a film stopped, or that got no answer at all: it isn't taken up again, and the catalogue is prepared the next day, or by Search. A build that Search began and a film stopped doesn't use the day. Accounts known to have the same lists count as one, by their newest index.
  - **The other devices:** before it asks, a device asks the home server how the indexes it knows are. One that another device has built since counts; a server with a build that runs is left alone. The home server runs one build at a time, and two devices with one login get the same one. **Known limit:** an account whose index this device has never known can't be asked about, so a second device may begin another account of a server on the same day. That is so with a home server from before AM-74 only: since then it holds the limit for the whole house, over its own restarts and the devices' (ADR-0011 §1).
  - One value in the code holds the answer.

#### 6.1 Origins, years and scores in the index *(AM-77)*
- **Two numbers a title more, 4 bytes,** beside the facts that the file has (rating, year, genres, languages: 5 bytes): `origins`, a bit for each of the eight groups and the five values of a region; `scores`, the weighted rating in hundredths, 0 for none. In memory with the others while an index is open: 4 bytes for each of 133,647 titles are 0.5 MB. They are optional lists, so the file's format stays 2 and no catalogue is built again for them: an older build passes over them.
- **They are put in by the same step that puts TMDB's facts in** (§9), for every film and series and not only for those that lack something. It decides the fallback too, so a change of the table needs no request to TMDB and no build. A file says by the presence of `origins` whether its titles are sorted. After a catalogue is built again the step follows at once, from the cache; until then that index answers as today, and the device keeps the rail it has.
- **"Arabic, Egyptian, 2023, drama, over 7" is one walk over these numbers,** 9 bytes a title, as a smart category is today (2 ms at P95, measured with five accounts). Only the 100 titles of the page are then read from the disk. Budgets: ADR-0011's, unchanged.
- **What the screens ask for** (`core/ports/companion.ts`, the contract of `CMP-08` PR 4; *AM-78*):
  - In a question for titles, `where` gains `origins` (the eight groups, and `unsaid`: nobody says it), `regions`, and `undated`, for "Year not known". A year and a decade are `yearFrom` and `yearTo`, "available in" is `languages`, both there since US-64.
  - `order: 'top'` gives the best scores first, and only titles that have one. Each account has its own index, so the device joins several answers: such a page has `scores`, one number a title, **to put the pages in order and for nothing else.** It stays in memory and is never kept (§9). **The 500 are counted by the device, in cards:** an index has a film once for each of its copies, and 500 titles of an account with four copies of each would be 125 films.
  - One question for the whole rail, `shelves`: **how many titles are in each group, region and year,** how many have no year and how many a score, with the filters that are on (`genres`, `ratingMin`, `languages`) and without the hidden lists; and how many are in each language, for "Subtitled" and "Dubbed into Arabic" (each in the place of the language filter that is on, so that one doesn't empty the others). Each number is what the question that opens the entry would count, so **no entry is ever empty.** Years with none aren't in the answer, and the device makes the decades. With several accounts a count says "there are some": the same film is in several, so no sum is shown.
  - **Both answers say which writing of the index they are from:** `builtAt`, and `filledAt`, when the film database was last over it. It goes over a finished index without a build, and titles then move between entries. When one of the two changes between two pages, the device asks that index again from the start, as far as it had come, and adds at the end what it doesn't have: no title is missed or there twice, and no drawn card moves. A rail that was kept with other dates is asked for again, and is there at the next opening.
  - `features.titleOrigins` says that a companion answers these. One that doesn't isn't asked.
- **Several accounts, one question each, one round** *(AM-78)*. The rail is the union of the answers: an entry is there when one of them has it.
  - **An index that isn't sorted yet answers too.** Its titles stand where the names of their lists say (§1.1, the fallback), worked out by the server from the names that the file has. That is what the step will write for a title that TMDB doesn't know, so nothing of the rail is undone later: titles only move to a better place. `isSorted` says which of the two it is.
  - **The new rail is drawn as soon as one index is sorted.** While none is, the device keeps today's rail, by the names of the lists.
  - **An account without an index,** a 404, or no answer after 3 s: it joins by the names of its lists, which the device has, as in today's rail. `originOfList` is in the shared core, so both sides read a name by one rule.
  - So nothing waits for a second answer, and no account is asked twice for one rail. Accounts of the same lists share one question, as for the titles (§5.1).
- **What may come later without another version of the contract** *(AM-78)*: an optional part, behind a flag of its own. A device drops what it doesn't know of an answer, a group or a region too; a companion refuses by name what it doesn't know of a question, so a device asks only what `features` says.
  - **The actors' pages** (the next feature of OD-33): a flag of their own; then a part of `where` ("with this actor"), a part of a page, or routes of their own. What TMDB says stays on the server today (§9): that feature's ADR says first what of an actor may reach a device.
  - **"Salon anywhere":** a question names one index, and no account, device or address. A login goes with every call in one place, the client's (`index-calls.ts` and its transport), as a header or a cookie, and the address of the server is already given to it. No body changes.
- **Home server off:** §2's last line. No card, favourite or place depends on it.

### 7. What stays, and what becomes one
- **US-64's presets become entries of this list,** from the same table: "Top rated", "Dubbed into Arabic"; "Recent films in ‹language›" becomes that language's New arrivals, on Home too. The filters that the household makes itself stay as they are. One mechanism, one list, one setting: `smart.categories` gains the view, the order of the languages, and Salon's IDs among the hidden ones. No screen has written it yet.
- **Untouched:** favourites, what is hidden or shown by hand, the content languages, the adult switch, the order chosen in a grid. All of them are about a provider's category or a title, and stay so. Salon keeps no order of categories today.
- **Hiding a Salon category** takes that entry off the rail and does nothing else: it writes the entry's ID, never a `hide` on the lists behind it, which `GroupedLists.hide` would do to a hundred of them. Salon says so ("Arabic, sport is off the list. Its channels stay in the search and in the provider's categories"), and Settings brings it back, as it does a hidden category today.
- **The provider's categories are one step away, twice:** the last row of the rail opens the rail as it is today; and the sheet of an entry names the lists it is made of, each of which opens. A setting makes that rail the first one.
- **One account chosen, or one account alone:** the same list from its own categories. No copies are joined (US-71 AC12).

### 8. Counting on real names
Nobody writes these rules from memory alone, and no agent reads a real name. `measureReading` reads names and gives **numbers and our own rules' phrases, never a word of a name**; a test holds that. The orchestrator runs it on the owner's computer over a private file (`node tools/measure-categories.ts`). The words that no rule knew go to a second file, outside any repository. From these the orchestrator gives the words to add, in plain words.

**The first count** (2026-12-25, 3,737 names) found nothing read wrongly, and too much unread: a theme in 53 % of the lists of Live TV, 57 % of films, 63 % of series. Version 2 of the table has the words it asked for. The orchestrator expects about 76, 70 and 81 % (UNVERIFIED until the next count).

The count also gives the lists and servers of each entry (is the bound of §5 right?) and tries the signals of §4.

### 9. TMDB (`CMP-06`)
**The home server asks TMDB, never a device.** It fills the genre, the year and the rating that the provider leaves empty; it changes none that is there. Since AM-77 it also says where a title was made and how good it is (§1.1, §1.3), for every film and series. Read on 2026-12-24 in TMDB's documents, and again on 2027-01-01:

- **The terms:** free for non-commercial use; nothing kept over 6 months; everything deleted when the licence ends; its logo and its notice in the app; no use with an AI application, so no agent is given its data. About 40 requests a second at most, and a 429 to respect.
- **What leaves the house:** a film's title, its year or its TMDB number, and the owner's key. No account, no provider, nothing about who watches. The key stays in a file on the server.
- **Slowly, and at any hour for a first pass** (OD-31): one request at a time, 4 a second at most, not while an index is built. Titles never asked about are asked as soon as they are there; asking again after 150 days stays between 01:00 and 07:00. **How long** *(AM-77; counted on the owner's catalogues, numbers only)*: 291,640 different films and 110,350 series, of which 42,230 films have neither a number nor a year and can't be asked about. The origin needs about 275,000 requests, and the unconfirmed numbers below some 40,000 to 80,000 more: **20 to 26 hours** in all, once, a stretch of an hour after another. **The order:** films and series of 2020 and later, the newest added first; then those whose number isn't confirmed, by name; then the rest, the newest added first. What was asked long ago comes last, at night.
- **A match is sure or isn't made.** The provider's TMDB number is believed only when what it leads to has the same title, in one of the languages TMDB has it in, and the same year when the provider gives one. **Or the year before or after it** *(AM-77)*: providers often have the year of another country's release, and the number and the title already agree. The title is then compared whole, its year included, so that the show of 2023 is never that of 2024; and when one of TMDB's titles has the film's own year in it, those without it count for nothing: a French `Gala Night` beside `Gala Night 2024` may be the show of any year. Without a number: one single answer with the same title and the same year, on one single page of results. **A number that isn't confirmed is no longer the end** *(OD-33, AM-77)*: the title is looked for by its name, by this same strict rule, as if it had no number. 35,080 films and 5,010 series are in that case. Any doubt: nothing. The title is asked for in its own language, known by its letters, its name or its list, because TMDB gives a film back with its title in one language; when nothing says it, in English and then, if need be, in French (`CMP-06` §3).
- **What is kept** *(AM-77)*: numbers and codes only, all that later steps need, so that TMDB is asked once a title: the day, the genres, the year, the rating and the number of votes, the original language, two countries (the Arab ones first), TMDB's number and IMDb's. 32 bytes a title, so about 13 MB for the 400,000 titles of the household, in a file of its own, `titles.bin`. **Facts, not our groups:** another table of §1.1 is another walk over the files, not 20 hours of requests. Asked again from day 150 on, in the index files until day 170, deleted at 180: the titles were asked about in a few days, so their answers grow old in the same few nights, and those whose turn comes last keep their place meanwhile.
- **The answers there are** *(AM-77)*, `answers.bin`, 16 bytes a title, are read beside the new file, each with its own day, until the new ones take their place:
  - *A title that was found:* its genres, year and rating serve at once. It is **asked once more,** because its language, its countries and its numbers were never kept.
  - *Nothing sure, by name:* stays true, and isn't asked again before its 150 days.
  - *Nothing sure, by the provider's number:* asked again, since the rule has changed.
  - **A build from before still starts:** it has its own file, where the new one writes nothing and only deletes what is 180 days old, and it doesn't know the other. The old file goes with its last record, or with the licence. **The nightly backup leaves out** the key, these numbers and the index files, all of which can be made or typed again: a monthly copy would keep them past the six months. **They stay on the server:** a favourite keeps a copy of its film on the device for years, so a page never carries a TMDB fact, only the titles that it helped to find. **One exception** *(AM-77)*: a page of the Top 500 has the number by which it is ordered (§6.1), which the device never keeps nor shows. So with "Salon anywhere" too, what TMDB says is on the home server alone.
- **No key: nothing of this runs.** The owner has it since 2026-12-25 and types it themselves, once, into a file on the home server that only the companion reads: it never passes through the repository, a transcript, a chat or an agent (`CMP-06` §5).
- **Lost and taken away aren't the same.** Taken away, with the command that does it: the cache and the index files that hold its facts are deleted, and no backup has them. Lost, as after a restore or a rebuild of the container: nothing is asked, and the runbook, the log and Diagnostics say so.

#### 9.1 IMDb's ratings: possible, not recommended *(AM-77)*
The owner asked for a Top 500 by IMDb's ratings, whose terms were to be read first (OD-34). Read on 2027-01-01, on IMDb's own pages ("IMDb Non-Commercial Datasets", and the help page "Can I use IMDb data in my software?"):

- **What there is:** files made for this, refreshed daily, at `datasets.imdbws.com`. The one with the ratings (`title.ratings.tsv.gz`) has IMDb's number, the weighted average and the number of votes of each title: 8.8 MB that day. Nothing else may be used: no copy of the site's pages, so not its Top 250 either.
- **For whom:** personal and non-commercial use; a copy may be kept. But the data may not be altered, published again or used to make a database of films of any kind, "except for individual personal use"; the source must be named in IMDb's own words; and IMDb may take the permission back at any time.
- **The doubt:** nothing there says whether a **household's** own server, which mixes these numbers with a provider's catalogue and runs software that anyone can read, is "individual personal use". It may well be. Nobody but IMDb can say.
- **So TMDB's ratings make the list** (§1.3): its terms are already accepted, and it costs no request more. Its votes are fewer, mostly for older and for Arabic films: the order will differ from IMDb's.
- **It stays an option, the owner's to take.** IMDb's number is kept for it from today, where it comes with an answer; for a film that was found by its name, one more request by its TMDB number gives it. It would then need: the file once a week, whole, so that nothing of the catalogue leaves the house; IMDb's line in About; a second third party in ADR-0001 item 5; **no change of the firewall** (the container's way out is open, 06 §4.8).

### 10. Where things are kept
| Where | What |
|---|---|
| The repository | Groups, themes, plain words, invented names. No real name |
| The device, with the settings and the backup | The view, the order of the languages, the entries taken off the rail |
| The device, in the cache | What each name says and the language that a list's own titles say, until a newer list takes their place, so that the next opening is drawn at once |
| The page, in memory | Which accounts of a server have the same lists (§5.1) |
| The home server | Genres, origins and scores in the index files, TMDB's facts in a file of their own. Nothing of a household's entries, and never that two accounts belong together |

**Without the companion** (production today): the whole list from the names, for Live TV without any difference; for films the entries that names say, a year only where a list names it, no "Top rated", no genre under a year. **Without a key:** the provider's genres and those of the lists' names; no origin, so the rail of the names (§2).

## Consequences
- **Positive:** one list for all accounts, in the household's order; the same on every device; useful before the home server has anything; a new provider is read by the same rules on its first day.
- **Negative:** a list in the wrong place, now and then; more requests than a single category when an entry is opened, bounded and once in 12 h; words to add for each provider's habits; Movies asks for an index nearly every day; Salon depends on a third party's terms for the genres.
- **With the film database's origins** *(AM-77)*. *Positive:* an Arabic entry has Arabic films, whatever list a provider puts them in; a change of our table costs no request. *Negative:* a first pass of 20 to 26 hours, and again every five months, spread over the nights; a title that TMDB doesn't know, above all an Arabic series of a small channel, is where its list says; where TMDB is wrong about a language, so is Salon, and nobody can correct it yet (07 §6.2 row 3); about 35 MB more in the worker while a stretch runs (UNVERIFIED, measured in `CMP-08` PR 2).
- **Amended here:** ADR-0001 item 5 (AM-49); 06 §8.1, the owner's one command. ADR-0011 has the genres from names since PR 5, `alsoIn`, `unsaid` and the genre counts since PR 4 (AM-52), and TMDB's numbers in the index with `CMP-06` PR 4 (AM-56), which also amends ADR-0010 (an outgoing call and its key). ADR-0019 and ADR-0007 are amended (AM-54). 05 §4.6, §4.7, §5.4 and §5.9 change with `UI-17` and `UI-15`.

## Alternatives considered
- **Join equal or similar names only** (today, ADR-0020 §2.1): rejected. 3,737 names have few equals; this is the list the owner didn't want.
- **An AI service to sort the names:** rejected. It would send the providers' names out of the house (ADR-0001), give another answer another day, and need the Internet to show a list. The same for a model on the home server, which hasn't the memory for one (ADR-0011's budget).
- **Make the categories on the server alone:** rejected. Production has no companion, and the server would have to know which accounts belong to one household.
- **A theme first, then its languages** ("Sport", then Arabic, French, English): rejected. The owner puts the language first; Left goes from Arabic sport to French sport in three presses.
- **All languages in one long rail and nothing else:** rejected. 24 presses from Arabic to English.
- **A row on the rail for each year in each language:** rejected. Nine entries more, for what Left gives.
- **The accounts of one server always read as one,** or by their `libraryKey`: rejected. Channels of the larger package would be gone without a word, or another server's would play.
- **Leave the unread names under "Others":** rejected. It would be the longest entry of all, and most of these names say a theme.
- **Read every list of an entry at once:** rejected. It is a burst that a provider may refuse, for lists that nobody scrolls to.
- **A match of titles close to each other, or without a year, in TMDB:** rejected. A wrong genre puts a film where nobody looks for it, and nobody corrects it.
- **TMDB from the devices:** rejected. The key would be in every device, and TMDB would see what each screen shows. ADR-0019 had rejected it for the languages too; that stands: TMDB doesn't know the language of a provider's copy.
- **The group kept in place of the language and the countries** *(AM-77)*: 1 byte for 6. Rejected: each change of §1.1 would be 20 hours of requests.
- **The origin by the country** *(AM-77)*: rejected. TMDB's countries are those of the production companies, so many American films are British, French or Emirati ones too.
- **The groups worked out on the device, from the original language in each page** *(AM-77)*: rejected. A device would keep TMDB's facts, and count nothing without reading everything.
- **A new format of the index file** *(AM-77)*: rejected. Every catalogue would be built again, and a return to the release before would do it once more.
- **TMDB's own lists of a year's films** (`/discover`), then look for them in the catalogue: kept for later. It finds what is well known; it says nothing of the rest.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-25 | New ADR, proposed. | OD-29; `US-72`, `CMP-06` |
| 2026-12-25 | Accepted, with the owner's two answers: the Arab countries are rows under the open entry (§2); opening Movies or Series may start the preparation of a catalogue, once a day a server at most (§6). | OD-30 |
| 2026-12-25 | §3: a list whose name says no language keeps its country; the reader's time, measured on the laptop. §8: the tool's name. | `US-72` PR 1 |
| 2026-12-25 | §1, §3: a theme more for films and series, platforms, with the services as its rows; it can be taken away by one value. §3: the table may hold public names, to read a list by and for nothing else; no logo, picture, link or content comes with them, so ADR-0001 stays as it is. `غير مترجم` isn't subtitled. §2: one theme more folds, for films and for series. §8: the first count. | `US-72` PR 1b; AM-53 |
| 2026-12-25 | §9: the language that a title is asked for in; the size of what is kept, now measured. | `CMP-06` PR 2 |
| 2026-12-25 | §6: `unsaid` made exact, from the contract of the pages. | `US-72` PR 4; AM-52 |
| 2026-12-25 | §1: where a title is that a provider marks as adult in an ordinary list. | `US-72` PR 5a; AM-57 |
| 2026-12-25 | §2: names that the device kept come before the accounts that are down; the 5 s start with the first drawing; each rail settles by itself. §1: a title marked adult, until an index answers. | `US-72` PR 2b; AM-64 |
| 2026-12-25 | §4: a third signal, before the two others and turned on: a name in Arabic letters that says no language stands with the Arabic lists, without a tag. §3: the language rules read `غير مترجم` and `غير مدبلج` themselves. | `US-72` PR 2c; AM-58 |
| 2026-12-25 | §9: a first pass over the film database runs at any hour, no longer at night alone. | OD-31; `CMP-06` |
| 2026-12-25 | §5: what proves that two accounts have the same lists, what doesn't, and for how long; a silent server goes last, then only the cache answers for it; old lists are asked for again in turn; the time of a hundred lists, measured. §10: that proof is in memory. | `US-72` PR 3a; AM-65 |
| 2026-12-25 | §2: a silent account is asked again as soon as a turn is free, the account in use has the longer time at once, and the rail settles once each has had its time, 20 s after the first entry at most; without an entry it waits for one. §5.4: the time of a hundred lists as measured, 14 to 20 s. | `US-72` PR 2d; AM-67 |
| 2026-12-26 | §5.5: films and series without an index are asked one list at a time; copies without a year join only between accounts of which the entry has one list each. | `US-72` PR 3b; AM-68 |
| 2026-12-26 | §6: what "New arrivals" and "All genres" ask; a list placed by a signal; a home server that is slow, away, or has old index files; two indexes with the same answer are asked as one. §1: no ordinary entry shows a card known to hold a copy marked adult. | `US-72` PR 6a; AM-69 |
| 2026-12-26 | §6: how a rail has the entries that only an index knows, and when they come; when the genres of a year do. | `US-72` PR 6b; AM-71 |
| 2026-12-26 | §6: a preparation that a section wants begins after two quiet minutes; what counts as a server's day, and what is asked of the home server first. | `US-72` PR 6c; AM-72 |
| 2026-12-26 | §5.3, §5.5: a server that is late for 1 s lets three others be asked beside it, so that 19 silent servers of 22 don't hold the rows of the others for half a minute. | `PERF-TURNS-1`; AM-73 |
| 2026-12-26 | §2: a language's heading stands inside its first row, so it is no stop and moves no row; Left on the rail is on Live TV first, on the TV and with a keyboard: Movies, Series and the player's list don't have it yet. | `US-72` PR 7 |
| 2026-12-26 | §2: Movies and Series have Left too; from a year it goes to a language's first entry, and no language is "all". The heading is a key for a finger and the mouse. Under "Others" eight lists at most, then a row for the rest, and none that a country's row has. The player's list still has no languages. | `US-72` PR 9 |
| 2026-12-26 | §1, §4, §6: of films and series, a list with subtitles is under "Subtitled" alone; an Arabic one, or one that says no language, whose name says that its films are from elsewhere leaves that place, for the household's language that it says too or for "Other languages"; no question to an index brings them back. | OD-34; AM-76 |
| 2027-01-01 | §1.1 to §1.3: for films and series, the language a title was made in, four Arabic regions, a year or a decade, a Top 500. §2: their rail, the language first and then the year. §6.1: two numbers a title more in the index files, and what the screens will ask. §9: a number that isn't confirmed is followed by a search by name; a year beside the provider's is accepted with the number; what is kept, and what becomes of the answers there are; the order and the time of the pass. §9.1: IMDb's terms. | OD-33, OD-34; `CMP-08` PR 1; AM-77 |
