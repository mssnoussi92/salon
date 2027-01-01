# US-29b: Clean titles

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 50, cut 1); rounds 14 and 15, rows 39, 45 and 46 (OD-18, OD-19) |
| Priority, size | S; M |
| Lane, author | **Part 1 and `CHORE-TITLE-15`, the rules:** L3, BE-2. **Part 2, the data:** L2 and L3's `domain/text`, `app/library`, BE-1. **Part 3, the screens:** L6, FE-3 |
| Reviewer | A different agent; PO for the test set and §11 |
| Design PR first? | no: a pure function over the frozen `LangTag` |
| Brief written by, date | BE-2, 2026-12-22; part 2 by BE-1, part 3 by FE-3, the same day |
| Status | Part 1: merged (PR #60). `CHORE-TITLE-15`: merged (PR #63). Part 2: merged (PR #70). Part 3: merged (PR #78); its follow-up, details that say less (§10.8): merged (PR #87) |

## 1. Goal
Films and series show the title a person would say: "Le Phare de Brumeval", not "FR - Le Phare de Brumeval (2019) 4K". Part 1 built and measured the rule. Part 2 uses it in the data worker: every film and series reaches the screens with its clean title and its year, and with its raw name beside them. **Part 3 shows what the title lost:** the languages as chips, the other tags and the raw name on the pages; it also cleans what the library saved before.

## 2. Acceptance criteria (copied)
- **US-29 AC1:** "Displayed names drop the usual language and country tags (`FR -`, `[EN]`, `|AR|`, `AR:`), subtitle and dubbing markers (`[مترجم]`, `VOSTFR`, `[AR-DUB]`…) and quality tags (`4K`, `FHD`, `HD`, `HEVC`, `x265`). A year in brackets moves to the year field." **Parts 1 and 2.**
- **US-29 AC2 (the part that needs the name):** "… plus any marker removed from the item's own name (ADR-0019 §5)." **Part 3.**
- **US-29 AC3:** "Nothing is lost: the other removed tags (quality, `MULTI`…) appear as small chips on the detail page, and the raw provider name shows there in small text when it differs (US-27 AC4)." **Part 2 for films, part 3 for series.**
- **US-29 AC4:** "A test set of at least 200 realistic, anonymised names is cleaned correctly in **≥ 95 %** of cases, as judged by the PO. If cleaning would leave an empty name, the raw name is used." Parts 1 and 2; the PO's judgment is open (§11.8).
- **OD-19 item 3 (owner, 2026-12-22):** a year without brackets leaves the title only when the provider's own year field says the same year; it then shows once, as the year. No provider year, or another one: the title keeps it. A title that is nothing but that year stays. **Amended by OD-34 (2026-12-26):** when the provider's own field gives no year, one alone after the last dash or pipe goes too (`Title - 2026`).

## 3. Contracts and types
- **Frozen, used as is:** `LangTag`, `ItemSummary.name` / `title` / `year`, `MovieDetail.tags`.
- **From `@salon/core/domain`:** `cleanTitle(raw, providerYear?, rules?): { title, year?, tags, langTags }`; `itemTitleOf(name, year?, shown?): { title, year? }`, what an item shows; `TITLE_RULES` (`dataVersion: 6` since OD-34: a new number cleans the cached lists again).
- **Contract change, made by `CORE-11d`:** `ItemSnapshot.name?: string` (`core/domain/library.ts`), the raw name of a film or a series when its clean title is another text. `savedNameOf(snapshot)` reads it, or the title when there is none.

## 4. Doc sections that apply
PRD US-29, US-27 AC4, US-26 AC4; ADR-0019 §1, §5, §7; ADR-0020 §2.2; 03 §3.4.1, §3.4.2, §4.3, §5.2, §5.3; 05 §4.8, §4.9, §4.18 (updated by parts 2 and 3).

## 5. The rule
A tag goes when it is (1) in brackets with nothing but tags, or a year; (2) alone between separators (`|`, `:` after it, a dash with a space beside it); (3) at the end with no separator (`… VOSTFR HD`), and for a few words that start no title, at the start (`4K …`). (4) The provider's own year goes at the end of the title or alone between separators (`Title 2021 4K`, `Title - 2018`, `Title | 2021 | FR`). When its field gives none, a year from 1900 to 2035 alone in the last field goes (`Title - 2018`, `Title | 2021`; not `Title 2021`, nor `Title | 2021 | FR`): OD-34. **(5) A date that the provider added goes** (`Title 12/2025`, `Title [18-12]`), and the marks around the name go first (`🔴 Title ✅`): since `CHORE-NAMES-20`, whose brief has the table of what goes and what stays. Anywhere else the word is title. The words are the classifier's and the matching's own lists; `TITLE_RULES` says where each may go.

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
CORE-18a, CORE-19b (their word lists), CORE-07b (the cache), CORE-11b (the records), US-27, US-29a, US-33, US-69b, US-69c: merged.

## 7. Test plan and result
**The test set** (`clean-title.names.ts`), as parts 1 and 2 left it (`CHORE-NAMES-20` added three groups, 69 names: 324 of 334 clean, 97.0 %): 265 names, **every title invented for it**. "Clean" is the title and the year a reader wants, written before the rule; an untidy name counts as **not** clean and the test pins what it gives.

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

The four ordinary groups alone: 177 of 182, 97.3 %. Six are untidy, all by keeping too much. **What the number does not say:** the names and their shares are the author's, and the rule was written with them in view. How often each shape comes in a real catalogue is UNVERIFIED: the owner sees it on staging.

**Matching across accounts** (CORE-19b, the finder) reads `name`, which stays raw, and `year`. `app/sources/clean-titles.test.ts` compares every pair of the set as two accounts would list them: **the same level as before, for each pair**, from a list and from a saved record. On the clean title it got worse, so the record keeps the raw name.

**Also tested:** the adapter; lists and details cached before, or by other rules, cleaned with no request. A–Z order and the initials of a missing poster follow the title, so films in `FR - …` are no longer all under F.

**Part 3:** a record saved before (Home, both kinds of Favourites, saved again); the chips' union on a poster, in the TV line, on both pages, in Favourites and on Home; what ☆ saves; `completed`; the series page. Looked at in the six sizes in French, TV and phone in English too, with one account and three.

## 8. Budgets
- **5,000 films through `readItem`** (Node, laptop): 45 ms before, 200 to 300 ms after, all in the worker. At ten times slower, a TV would add about 1 to 2 s to a first load of 5,000 films, out of US-26 AC4's 3 s: UNVERIFIED, on the real TVs. Cached lists are cleaned once, then read as before.
- **The data worker** counts in the first download: 28.7 to 32.8 KB, so 142.6 to **146.8 of 150 KB**.
- **Part 3** (`81491ef` to this branch, KB of 60): Movies and Series grids 39.0 to 44.0, Home 22.5 to 29.0, the film page 18.3 to 24.4, the series page 35.0 to 41.2; Live TV 40.4 to 38.1 and the player 57.6 to 57.2. **The first download stays at 147.0 of 150.** The rules weigh 5.5 KB; `browse/raw-name.ts` brings them to these four, and the player (2.8 KB left) must not import it.

## 9. Privacy and safety notes
Pure functions: no ID, URL, credential, host or log. The raw name is the provider's text, saved in the household's own library as the title was. No real title, channel or provider name in the rules or the set (ADR-0001).

## 10. Part 3 as built
1. **Chips = the categories' tags joined with the marks of the item's own name,** for the cards on screen only (`takenOff`, once per item). `Title [مترجم]` says `Sub` on its poster, in the TV line, on its page, in Favourites and on Home; in "FR | …" a card still leaves `FR` off.
2. **☆ saves the union** (`categoryExtras`), **but no tag when no category of the film has one:** the visibility rule reads a record's tags as its categories', so `TR - Title` in a category the classifier isn't sure of, which is shown, would leave Home. The cards read the marks from the saved name.
3. **The series page** shows the other tags at the end of its meta line and the raw name under the plot. On TV three whole episodes still fit under the header.
4. **The year once** (OD-19): `completed` (`movie-detail/handoff.ts`, both pages). The list's fields win, but the title and the raw name come from the details (the name with the exception of 8): `Umbrella Court 2021` becomes `Umbrella Court`, `2021` when only the details have the year. When the two give different years, or the details none, the list keeps its own three. The grid still says `Umbrella Court 2021`: the list has no year.
5. **The first day:** a film or a series saved with its raw title and no `name` is cleaned as it is drawn (`cleanSaved`; Home, Favourites of one account and of several), never in the library. Its page, ☆ and the player get the clean title **with** the raw name, so the next save writes both and no later read cleans it again.
6. **Never clean a title twice:** `EN | IT | SEASON 2` and `Title (1931) (2014)` would lose more. The rules read `name`.
7. `zapEntriesOf` (channels) moved from `home/rows.ts` to `live/lists.ts`, so the player and Live TV don't bring the rules in.
8. **Details that say less than the list** (#78's review; both pages): the raw name stays the list's when it holds a mark or a tag that the details' name lacks. `Title [مترجم] MULTI` in the list and `Title` in the details: `Sub`, `MULTI` and the raw name stay, ☆ saves that name, and Favourites and Home say `Sub`. In every other case the name is the details', as before; no title and no year changes. The film page's other tags are those of the name it shows, then what the details' name adds, each once; they show before the details come, as on the series page.

## 11. Open points (owner; the default is built, each is a line of data or a few of code)
1. **Closed by OD-19:** a year without brackets (§5).
2. **Source words** (`WEB-DL`, `BluRay`, `CAM`): stay. `CAM` may be worth seeing.
3. **Codes of services and collections** before a title: stay; the documents name languages and countries only.
4. **`FR-Title`** (no space) and **`Title FR`** (no separator): stay, as `AR-27` or "Back to US" would.
5. **`(US)`, `(UK)`** after a title stay, with or without tags beside them: they tell two series of one name apart. `[US]`, `US -`, `US |` and `Title | US` go.
6. **`مترجم` without brackets** goes at the end after two title words or more; the same for `مترجم عربي` and `مدبلج عربي`.
7. **Year ranges** (`(2010-2014)`) and file names with dots: stay. Stars and other ornaments around a name go since `CHORE-NAMES-20`.
8. **PO:** AC4's judgment of the 265 names.
9. **Known limits:** a title in capitals that is also a code loses it when it is the **first** code before a separator (`IT - …`, `US | …`) or has pipes right against it (`|IT|`). A title that is also a marker loses it even after a code: `EN | SUB | SEASON 2` and `EN - Sub | Season 2` give the season, `AR | مترجم | الموسم الأول` gives `الموسم الأول`.
10. **Should a poster say `4K`** when a list has the same film twice (`Title 4K`, `Title FHD`)? *Default, as built:* no, as AC3 asks: the page says it.
11. **The matcher is narrower than the titles** (ADR-0020 §2.2, unchanged): it reads `FR -`, `FR |` and `|FR|`, but not `[FR] Title`, `Title [FR]` or `4K | FR | Title`, whose code stays in its key. *Suggestion:* a later item for CORE-19b.
12. **New: episodes saved before** keep their old words in Continue watching (`FR - X · S02E04`) until they play again: the rules read films and series only. *Default:* leave it.
13. **New: the player's hint** (`langHint`) stays the categories' tags: a `[مترجم]` that stands in the name only doesn't choose a subtitle track. *Default:* leave it.
