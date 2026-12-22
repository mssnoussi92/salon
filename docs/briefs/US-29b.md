# US-29b: Clean titles

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 50, cut 1); its technical part starts in round 15 (decisions log, 2026-12-22, item 3) |
| Priority, size | S; M |
| Lane, author | **Part 1 and `CHORE-TITLE-15`, the rules:** L3, BE-2. **Part 2, the screens:** L2 (`core/sources/xtream`) and L6 (FE-3) |
| Reviewer | A different agent (BE-1: the rule will run in its data worker); PO for the test set and §11 |
| Design PR first? | no: a pure function over the frozen `LangTag` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-22 (`CHORE-TITLE-15` the same day: §5, §7, §8, §10.5, §11.5, .6, .9); review: PO, TL |
| Status | Part 1: merged (PR #60). The four points of its review, `CHORE-TITLE-15`: In review (PR #63). Part 2: not Ready, it waits for the owner's test of round 14 |

## 1. Goal
Films and series show the title a person would say: "Le Phare de Brumeval", not "FR - Le Phare de Brumeval (2019) 4K". Part 1 builds and measures the rule, and **no screen changes**: nothing calls it yet. Part 2 switches the screens, with the raw name kept and shown small.

## 2. Acceptance criteria (copied)
- **US-29 AC1:** "Displayed names drop the usual language and country tags (`FR -`, `[EN]`, `|AR|`, `AR:`), subtitle and dubbing markers (`[مترجم]`, `VOSTFR`, `[AR-DUB]`…) and quality tags (`4K`, `FHD`, `HD`, `HEVC`, `x265`). A year in brackets moves to the year field." **Part 1 (the rule), part 2 (displayed).**
- **US-29 AC2 (the part that needs the name):** "… plus any marker removed from the item's own name (ADR-0019 §5)." Part 1 gives the tags; part 2 adds them to the chips.
- **US-29 AC3:** "Nothing is lost: the other removed tags (quality, `MULTI`…) appear as small chips on the detail page, and the raw provider name shows there in small text when it differs (US-27 AC4)." Part 1 gives the tags; part 2 shows them.
- **US-29 AC4:** "A test set of at least 200 realistic, anonymised names is cleaned correctly in **≥ 95 %** of cases, as judged by the PO. If cleaning would leave an empty name, the raw name is used." **Part 1**; the PO's judgment is open (§11).
- **US-38 AC1 (v0.2):** "Matching ignores case, accents, punctuation and the tags `MOV-05` removes." Search will import the same rules.
- **Task:** the documents' open points take the cautious side (keep the text) and go to the owner (§11).

## 3. Contracts and types
- **Frozen, used as is:** `LangTag`, `LANG_TAGS`. Part 2 fills `ItemSummary.title`, `ItemSummary.year` and `MovieDetail.tags`, which exist. **No contract change.**
- **New, L3's own, from `@salon/core/domain`:** `cleanTitle(raw: string, rules?: TitleRules): CleanTitle`, where `CleanTitle = { title: string; year?: number; tags: readonly string[]; langTags: readonly LangTag[] }`; `TITLE_RULES: TitleRules` (data, `dataVersion: 2`). `langTags` is one field more than 03 §3.4.1's `{ title, year?, tags[] }`: ADR-0019 §5's chips need it.

## 4. Doc sections that apply
PRD US-29, US-27 AC4; ADR-0019 §1 (codes, markers, language words), §5 (chips), §7 (the fold); ADR-0020 §2.2 (quality and version words); 03 §3.4.1, §3.4.2; 05 §4.8, §4.18.

## 5. Files and lane
`packages/core/src/domain/text/`: `clean-title.ts` (where a tag may go), `title-tags.ts` (the words and tags of a name), `title-rules.ts` (data), `clean-title.names.ts` (the test set), `clean-title.test.ts`, the exports in `text/index.ts`, a header comment in `domain/index.ts`. Nothing outside L3 but this brief.

**The rule, in short.** A tag goes when it is (1) in brackets with nothing but tags, or a year; (2) alone between separators (`|`, `:` after it, a dash with a space beside it); (3) at the end with no separator (`… VOSTFR HD`), and for a few words that start no title, at the start (`4K …`). Anywhere else the word is title. The words are the classifier's and the matching's own lists, so chips, lists, matching and titles agree; `TITLE_RULES` says where each may go, and a word it doesn't name goes in brackets only.

**A title of one word that is also a code or a language** (`CHORE-TITLE-15`). Until then, pipes counted as brackets, and `EN | It | 2031` became `2031`. A title is not written in brackets, but it is between pipes, so pipes are now separators like the others:
- **A code, or `Sub`, `Multi`, `VF`…, goes in capitals only.** Small letters are how a title is written (`Us | نحن` stays whole).
- **A language word never goes between pipes.** Capitals don't help (`GREEK | SEASON 1`), and no list can say that what is left is not a title (`Season 1`, `Part 2`, `الموسم الأول`).
- **Of the codes before a title, only the first goes:** ADR-0019 §1's prefix stands before the *first* separator. In `EN | IT | SEASON 2` the second may be the title. When only codes are left (`EN | IT (2031)`), the raw name is used.
- **The price, all of it text kept:** `Fr | Title`, `French | Title`, `Title | French` and `AR | EN | Title` (gives `EN | Title`). `(French)`, `[Fr]`, `[AR] [EN]`, `|AR| |EN|`, `AR/EN |` and `Title | FR` go as before. How often a provider writes the first four is UNVERIFIED.

## 6. Dependencies
CORE-18a, CORE-19b (their word lists), US-27 and US-29a (the places on the screens): merged.

## 7. Test plan and result
**The test set** (`clean-title.names.ts`): 246 names, **every title invented for it**, in shapes providers use. "Clean" means the title and the year a reader wants; what the reader wants was written down before the rule. A name an open point (§11) leaves untidy counts as **not** clean, and the test pins what it gives today. "Before" is part 1's rule on the same names.

| Group | Names | Clean before | Clean | |
|---|---|---|---|---|
| French | 53 | 50 | 50 | 94.3 % |
| English | 55 | 50 | 50 | 90.9 % |
| Arabic (and bilingual), 4 new | 53 | 49 | 52 | 98.1 % |
| Turkish and others | 21 | 20 | 20 | 95.2 % |
| Must stay (titles that look like tags, numbers, years) | 38 | 38 | 38 | 100 % |
| Title is a code (or a language, or a marker), new | 13 | 1 | 11 | 84.6 % |
| Country kept (`(US 2019)`, ` - UK HD`), new | 5 | 0 | 5 | 100 % |
| Nothing left (tags only: the raw name) | 8 | 8 | 8 | 100 % |
| **All** | **246** | **216** | **234** | **95.1 %** |

Part 1's 224 names give the same title, year and tags as before, each one (214 clean). The four groups of ordinary names alone give 172 of 182, 94.5 %. The 12 untidy names all keep too much, never too little: a year without brackets (6), a code joined by a hyphen (1), a bare code after the title (1), a file name with dots (1), a source word (1), a service code (1), a small-letter code between pipes (1). **What the number does not say:** the names and their shares are the author's, and the rule was written with the set in view; the 22 new names are the review's points, so they show those are closed, not how often they occur. The other three prices of §5 are pinned in the tests, not counted here (with them: 234 of 249, 94.0 %). How often each shape comes in a real catalogue is UNVERIFIED; the owner sees it on staging in part 2.

**Also tested:** every phrase of `TITLE_RULES` at each place it may and may not go; every word of the classifier and the matching known in brackets; nothing but tags and the year ever goes, in any name of the set; each separator; every code and language word as a one-word title between pipes; no internal mark (U+E000, U+E001) in a title or a tag; hostile and very long names. **Device checks:** none in part 1.

## 8. Budgets
Nothing in the first download (tree-shaken: no caller). Speed on the laptop (Node): about 0.03 ms a name (as before `CHORE-TITLE-15`), 5,000 names in 0.15 s; on the TVs UNVERIFIED, part 2 measures it in the worker against US-26 AC4 (3 s for 5,000 films).

## 9. Privacy and safety notes
Pure function: no ID, URL, credential, host or log. No real title, channel or provider name in the rules or the set (ADR-0001).

## 10. Out of scope of part 1: what part 2 changes
1. **`core/sources/xtream/lists.ts` `readItem`** (in the worker; details use it too): for films and series, `title` from `cleanTitle(title field ?? name).title`, `year` from the provider, else the clean year (on the film page after `info`'s release date too: `movieSummary` reads that only while the year is missing). `name` stays raw. **Live channels keep their names**: `HD` and `FHD` tell copies apart.
2. **`details.ts`:** `MovieDetail.tags` from the raw name. `SeriesDetail` has no `tags`: the series page can call `cleanTitle` on its one name.
3. **Chips:** an item's `langTags` join its categories' tags. `ItemSummary` has no field for them: `browse/chips.ts` works them out from `item.name` for the tiles on screen; its `own` map **replaces** the categories' tags today, so it needs a union. Favourites save the union (`LibraryRecord.langTags`).
4. **The raw name in small text:** the film page has it (`rawNameOf`), the series page does not.
5. **What is already saved:** cached lists keep raw titles until they load again; favourites and progress keep theirs in the snapshot until the item is seen again. Home builds an item's `name` from the snapshot's title, so matching across accounts then reads the clean one. **Never clean a title twice:** a second code or a second year, kept the first time, would go (`EN | IT | SEASON 2`, `Title (1931) (2014)`).
6. A–Z sorting and the initials on a missing poster follow `title`, so they change with it.

## 11. Open points (owner; the default is built, and each is a line of data or a few of code)
1. **A year without brackets** (`Title - 2018`, `Title 2021 4K`): stays. *Suggestion:* take the last one when the provider's own year field says the same.
2. **Source words** (`WEB-DL`, `BluRay`, `CAM`): stay. `CAM` may be worth seeing.
3. **Codes of services and collections** before a title: stay; the documents name languages and countries only.
4. **`FR-Title`** (no space) and **`Title FR`** (no separator): stay, as `AR-27` or "Back to US" would.
5. **`(US)`, `(UK)`** after a title stay: they tell two series of one name apart. They stay when tags stand beside them, and the tags go: `(US 2019)` gives `(US)` and 2019, ` - UK HD` gives ` - UK`. `[US]`, `US -`, `US |` and `Title | US` go.
6. **`مترجم` without brackets** goes at the end after two title words or more: a title of two words may be about a translator. The same for `مترجم عربي` and `مدبلج عربي`; `مترجم للعربية` and the like still need a separator or brackets.
7. **Year ranges** (`(2010-2014)`), file names with dots, stars and other ornaments: stay.
8. **PO:** AC4's judgment of the 224 names.
9. **Known limit:** a title in capitals that is also a code loses it when it is the **first** code before a separator (`IT - …`, `US | …`), as ADR-0019's prefix rule reads it, or has pipes right against it (`|IT|`, read as brackets). `It - …` and `It | …` stay.
