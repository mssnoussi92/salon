# US-29b: Clean titles

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 50, cut 1); its technical part starts in round 15 (decisions log, 2026-12-22, item 3) |
| Priority, size | S; M |
| Lane, author | **Part 1 and `CHORE-TITLE-15`, the rules:** L3, BE-2. **Part 2, the data:** L2 and L3's `domain/text`, `app/library`, BE-1. **Part 3, the screens:** L6, after `US-69c` |
| Reviewer | A different agent; PO for the test set and §11 |
| Design PR first? | no: a pure function over the frozen `LangTag` |
| Brief written by, date | BE-2, 2026-12-22; part 2 by BE-1, the same day |
| Status | Part 1: merged (PR #60). `CHORE-TITLE-15`: merged (PR #63). Part 2: In review (PR #TBD). Part 3: Ready once `US-69c` is merged, from §10 |

## 1. Goal
Films and series show the title a person would say: "Le Phare de Brumeval", not "FR - Le Phare de Brumeval (2019) 4K". Part 1 built and measured the rule. **Part 2 uses it in the data worker:** every film and series reaches the screens with its clean title and its year, and with its raw name beside them. Part 3 adds the chips and the raw name where they are missing.

## 2. Acceptance criteria (copied)
- **US-29 AC1:** "Displayed names drop the usual language and country tags (`FR -`, `[EN]`, `|AR|`, `AR:`), subtitle and dubbing markers (`[مترجم]`, `VOSTFR`, `[AR-DUB]`…) and quality tags (`4K`, `FHD`, `HD`, `HEVC`, `x265`). A year in brackets moves to the year field." **Parts 1 and 2.**
- **US-29 AC2 (the part that needs the name):** "… plus any marker removed from the item's own name (ADR-0019 §5)." **Part 3**; `cleanTitle` gives the tags.
- **US-29 AC3:** "Nothing is lost: the other removed tags (quality, `MULTI`…) appear as small chips on the detail page, and the raw provider name shows there in small text when it differs (US-27 AC4)." **Part 2 for films** (the page draws both already), **part 3 for series**.
- **US-29 AC4:** "A test set of at least 200 realistic, anonymised names is cleaned correctly in **≥ 95 %** of cases, as judged by the PO. If cleaning would leave an empty name, the raw name is used." Parts 1 and 2; the PO's judgment is open (§11.8).
- **OD-19 (owner, 2026-12-22):** a year without brackets leaves the title only when the provider's own year field says the same year; it then shows once, as the year. No provider year, or another one: the title keeps it. A title that is nothing but that year stays.

## 3. Contracts and types
- **Frozen, used as is:** `LangTag`, `ItemSummary.name` / `title` / `year`, `MovieDetail.tags`.
- **From `@salon/core/domain`:** `cleanTitle(raw, providerYear?, rules?): { title, year?, tags, langTags }`; `itemTitleOf(name, year?, shown?): { title, year? }`, what an item shows; `TITLE_RULES` (`dataVersion: 3`: a new number cleans the cached lists again).
- **Contract change needed (not made):** `ItemSnapshot` (`core/domain/library.ts`) gains `readonly name?: string`, the raw name of a film or a series when its clean title is another text. Until then `core/app/library` stores it under its own type (`StoredSnapshot`) and `savedNameOf(snapshot)` reads it.

## 4. Doc sections that apply
PRD US-29, US-27 AC4, US-26 AC4; ADR-0019 §1, §5, §7; ADR-0020 §2.2; 03 §3.4.1, §3.4.2, §4.3, §5.2, §5.3 (updated by part 2).

## 5. The rule
A tag goes when it is (1) in brackets with nothing but tags, or a year; (2) alone between separators (`|`, `:` after it, a dash with a space beside it); (3) at the end with no separator (`… VOSTFR HD`), and for a few words that start no title, at the start (`4K …`). (4) The provider's own year goes at the end of the title or alone between separators (`Title 2021 4K`, `Title - 2018`, `Title | 2021 | FR`). Anywhere else the word is title. The words are the classifier's and the matching's own lists; `TITLE_RULES` says where each may go.

**The provider's year stays in the title** before it (`2021 - Title`), alone (`2012`), after a word that calls for it (`Class of 2021`, `Summer of`, `Year`, `عام`), against other text (`2021!`), before a code that stays (`Title 2021 (US)`), and when a year stands in brackets too (`Gala 2021 (2021)` gives `Gala 2021`). One that comes twice goes once.

**A title of one word that is also a code or a language** (`EN | It | 2031`). Pipes are separators, not brackets: a code, or `Sub`, `Multi`, `VF`, goes there in capitals only; a language word never; and of the codes before a title only the first goes (ADR-0019 §1).

**The price: names that are no longer cleaned since `CHORE-TITLE-15`** (all of it text kept; how often a provider writes them is UNVERIFIED):

| Raw | Shown | Why |
|---|---|---|
| `Fr \| Title`, `Vf \| Title`, `Sub \| Title`, `Multi \| Title` | the same | small letters |
| `Title \| Vf`, `Title \| Multi`, `Title \| Sub` | the same | small letters |
| `French \| Title`, `Title \| French`, `عربي \| Title` | the same | a language word between pipes |
| `Backup \| Title`, `Title \| Backup`, `Title \| BACKUP` | the same | goes in brackets only |
| `AR \| EN \| Title`, `EN \| US - Title` | `EN \| Title`, `US - Title` | the first code only |
| `EN - US - Title`, `UK: EN: Title` | `US - Title`, `EN: Title` | the same, on dashes and colons |

`(French)`, `[Fr]`, `[AR] [EN]`, `|AR| |EN|`, `AR/EN |`, `Title | FR`, `Title | MULTI`, `Title | Vostfr` and `Title | 4k` go as before.

## 6. Dependencies
CORE-18a, CORE-19b (their word lists), CORE-07b (the cache), CORE-11b (the records), US-27, US-29a: merged.

## 7. Test plan and result
**The test set** (`clean-title.names.ts`): 265 names, **every title invented for it**. "Clean" is the title and the year a reader wants, written before the rule; an untidy name counts as **not** clean and the test pins what it gives.

| Group | Names | Clean in #63 | Clean | |
|---|---|---|---|---|
| French | 53 | 50 | 51 | 96.2 % |
| English | 55 | 50 | 52 | 94.5 % |
| Arabic (and bilingual) | 53 | 52 | 53 | 100 % |
| Turkish and others | 21 | 20 | 21 | 100 % |
| Must stay (titles that look like tags, numbers, years) | 38 | 38 | 38 | 100 % |
| Title is a code (or a language, or a marker) | 13 | 11 | 12 | 92.3 % |
| Country kept (`(US 2019)`, ` - UK HD`) | 5 | 5 | 5 | 100 % |
| Year without brackets (OD-19), new | 19 | – | 19 | 100 % |
| Nothing left (tags only: the raw name) | 8 | 8 | 8 | 100 % |
| **All** | **265** | **234 of 246** | **259** | **97.7 %** |

The four ordinary groups alone: 177 of 182, 97.3 %. Six are untidy, all by keeping too much: a hyphened code, a bare code after the title, a file name with dots, a source word, a service code, a small-letter code between pipes. **What the number does not say:** the names and their shares are the author's, and the rule was written with them in view. How often each shape comes in a real catalogue is UNVERIFIED: the owner sees it on staging.

**Matching across accounts** (CORE-19b, the finder) reads `name`, which stays raw, and `year`. `app/sources/clean-titles.test.ts` compares every pair of the set as two accounts would list them: **the same level as before, for each pair**, from a list and from a saved record. On the clean title it got worse (two languages of one film became one, or unsure), so the record keeps the raw name. Grouped titles (CORE-19f) match categories only.

**Also tested:** the two guards of `cleanPart` that #63's review named; the adapter (name, title and year of films, series and channels); lists and details cached before, or by other rules, cleaned with no request. A–Z order and the initials of a missing poster, on French, English and Arabic titles: checked by script; they follow the title, so films in `FR - …` are no longer all under F.

## 8. Budgets
- **5,000 films through `readItem`** (Node, laptop, the test set's names, harder than most): 45 ms before, 200 to 300 ms after; `FR - Title (2019)` alone costs 0.02 ms a name. All in the worker, so no task blocks the screen (US-26 AC4). At ten times slower, a TV would add about 1 to 2 s to a first load of 5,000 films, out of AC4's 3 s: UNVERIFIED, on the real TVs.
- **Cached lists** are cleaned once (150 ms for 5,000), then read as before.
- **The byte guard** counts what arrives, before parsing: unchanged. A stored list of 5,000 is 2 % smaller.
- **The data worker** counts in the first download: 28.7 to 32.8 KB, so 142.6 to **146.8 of 150 KB**.

## 9. Privacy and safety notes
Pure functions: no ID, URL, credential, host or log. The raw name is the provider's text, saved in the household's own library as the title was. No real title, channel or provider name in the rules or the set (ADR-0001).

## 10. What part 3 finds ready
1. **Everywhere a film or a series is an `ItemSummary`,** `title` and `year` are clean and `name` is raw: lists, details, favourites and progress (`itemOfRecord`; `summaryOf` in `ui/features/home/rows.ts`). Nothing on a screen has to call `cleanTitle` for a title.
2. **The film page** shows the raw name (`rawNameOf`) and `MovieDetail.tags` already. **The series page** has no raw-name line, and `SeriesDetail` has no `tags`: use `cleanTitle(item.name, item.year).tags` on its one name.
3. **Chips:** `cleanTitle(item.name, item.year).langTags` join the categories' tags, for the tiles on screen only. `browse/chips.ts`'s `own` map **replaces** the categories' tags today: it needs a union. Favourites should save the union (`SnapshotExtras.langTags`). **Until then a marker that stood in the name only (`Title [مترجم]`) shows on no poster**, only in the film page's raw name.
4. **Two copies in one list** (`Title 4K`, `Title FHD`) now have the same title: their pages tell them apart. Whether the poster should is the owner's (§11.10).
5. **The first day.** Lists and pages already cached show clean titles at once, with no request. **Home and Favourites keep the titles saved before**, raw, until the item is saved again from its page. Part 3 can clean them as they are drawn, once and never stored: `snapshot.name === undefined ? itemTitleOf(title, year).title : title`, for films and series only.
6. **Never clean a title twice:** `EN | IT | SEASON 2` and `Title (1931) (2014)` would lose more. The rules read `name`.
7. **Cost:** the rules are in the worker's bundle only. Called from `browse/chips.ts` they add 5.5 KB to the grid's and the series page's downloads (29.3 to 34.8 KB, 35.1 to 40.6; the limit is 60), and nothing to the first one, which has 3.2 KB left.

## 11. Open points (owner; the default is built, each is a line of data or a few of code)
1. **Closed by OD-19:** a year without brackets (§5).
2. **Source words** (`WEB-DL`, `BluRay`, `CAM`): stay. `CAM` may be worth seeing.
3. **Codes of services and collections** before a title: stay; the documents name languages and countries only.
4. **`FR-Title`** (no space) and **`Title FR`** (no separator): stay, as `AR-27` or "Back to US" would.
5. **`(US)`, `(UK)`** after a title stay, with or without tags beside them: they tell two series of one name apart. `[US]`, `US -`, `US |` and `Title | US` go.
6. **`مترجم` without brackets** goes at the end after two title words or more; the same for `مترجم عربي` and `مدبلج عربي`.
7. **Year ranges** (`(2010-2014)`), file names with dots, stars and other ornaments: stay.
8. **PO:** AC4's judgment of the 265 names.
9. **Known limits:** a title in capitals that is also a code loses it when it is the **first** code before a separator (`IT - …`, `US | …`) or has pipes right against it (`|IT|`). A title that is also a marker loses it even after a code: `EN | SUB | SEASON 2` and `EN - Sub | Season 2` give the season, `AR | مترجم | الموسم الأول` gives `الموسم الأول`.
10. **New: should a poster say `4K`** when a list has the same film twice? *Default:* no, as AC3 asks (tags on the page).
11. **The matcher is narrower than the titles** (ADR-0020 §2.2, unchanged): it reads `FR -`, `FR |` and `|FR|`, but not `[FR] Title`, `Title [FR]` or `4K | FR | Title`, whose code stays in its key. *Suggestion:* a later item for CORE-19b.
