# US-29b: Clean titles

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 50, cut 1); its technical part starts in round 15 (decisions log, 2026-12-22, item 3) |
| Priority, size | S; M |
| Lane, author | **Part 1 (this PR), the rules:** L3, BE-2. **Part 2, the screens:** L2 (`core/sources/xtream`) and L6 (FE-3) |
| Reviewer | A different agent (BE-1: the rule will run in its data worker); PO for the test set and §11 |
| Design PR first? | no: a pure function over the frozen `LangTag` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-22; review: PO, TL |
| Status | Part 1: In review (PR #60). Part 2: not Ready, it waits for the owner's test of round 14 |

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
- **New, L3's own, from `@salon/core/domain`:** `cleanTitle(raw: string, rules?: TitleRules): CleanTitle`, where `CleanTitle = { title: string; year?: number; tags: readonly string[]; langTags: readonly LangTag[] }`; `TITLE_RULES: TitleRules` (data, `dataVersion: 1`). `langTags` is one field more than 03 §3.4.1's `{ title, year?, tags[] }`: ADR-0019 §5's chips need it.

## 4. Doc sections that apply
PRD US-29, US-27 AC4; ADR-0019 §1 (codes, markers, language words), §5 (chips), §7 (the fold); ADR-0020 §2.2 (quality and version words); 03 §3.4.1, §3.4.2; 05 §4.8, §4.18.

## 5. Files and lane
`packages/core/src/domain/text/`: `clean-title.ts` (where a tag may go), `title-tags.ts` (the words and tags of a name), `title-rules.ts` (data), `clean-title.names.ts` (the test set), `clean-title.test.ts`, the exports in `text/index.ts`, a header comment in `domain/index.ts`. Nothing outside L3 but this brief.

**The rule, in short.** A tag goes when it is (1) in brackets or between pipes with nothing but tags, or a year; (2) alone between separators (`|`, `:` after it, a dash with a space beside it); (3) at the end with no separator (`… VOSTFR HD`), and for a few words that start no title, at the start (`4K …`). Anywhere else the word is title. The words are the classifier's and the matching's own lists, so chips, lists, matching and titles agree; `TITLE_RULES` says where each may go, and a word it doesn't name goes in brackets and pipes only.

## 6. Dependencies
CORE-18a, CORE-19b (their word lists), US-27 and US-29a (the places on the screens): merged.

## 7. Test plan and result
**The test set** (`clean-title.names.ts`): 224 names, **every title invented for it**, in shapes providers use. "Clean" means the title and the year a reader wants; what the reader wants was written down before the rule. A name an open point (§11) leaves untidy counts as **not** clean, and the test pins what it gives today.

| Group | Names | Clean | |
|---|---|---|---|
| French | 53 | 50 | 94.3 % |
| English | 55 | 50 | 90.9 % |
| Arabic (and bilingual) | 49 | 48 | 98.0 % |
| Turkish and others | 21 | 20 | 95.2 % |
| Must stay (titles that look like tags, numbers, years) | 38 | 38 | 100 % |
| Nothing left (tags only: the raw name) | 8 | 8 | 100 % |
| **All** | **224** | **214** | **95.5 %** |

The 10 untidy names all keep too much, never too little: a year without brackets (5), a code joined by a hyphen (1), a bare code after the title (1), a file name with dots (1), a source word (1), a service code (1). **What the number does not say:** the names and their shares are the author's, the rule was written with the set in view, and three names joined it after a first run (214 is with them; it was 211 of 221). How often each shape comes in a real catalogue is UNVERIFIED; the owner sees it on staging in part 2.

**Also tested:** every phrase of `TITLE_RULES` at each place it may and may not go; every word of the classifier and the matching known in brackets; nothing but tags and the year ever goes, in any name of the set; each separator; hostile and very long names. **Device checks:** none in part 1.

## 8. Budgets
Nothing in the first download (tree-shaken: no caller). Speed on the laptop (Node): about 0.03 ms a name, 5,000 names in 0.15 s; on the TVs UNVERIFIED, part 2 measures it in the worker against US-26 AC4 (3 s for 5,000 films).

## 9. Privacy and safety notes
Pure function: no ID, URL, credential, host or log. No real title, channel or provider name in the rules or the set (ADR-0001).

## 10. Out of scope of part 1: what part 2 changes
1. **`core/sources/xtream/lists.ts` `readItem`** (in the worker; details use it too): for films and series, `title` from `cleanTitle(title field ?? name).title`, `year` from the provider, else the clean year (on the film page after `info`'s release date too: `movieSummary` reads that only while the year is missing). `name` stays raw. **Live channels keep their names**: `HD` and `FHD` tell copies apart.
2. **`details.ts`:** `MovieDetail.tags` from the raw name. `SeriesDetail` has no `tags`: the series page can call `cleanTitle` on its one name.
3. **Chips:** an item's `langTags` join its categories' tags. `ItemSummary` has no field for them: `browse/chips.ts` works them out from `item.name` for the tiles on screen; its `own` map **replaces** the categories' tags today, so it needs a union. Favourites save the union (`LibraryRecord.langTags`).
4. **The raw name in small text:** the film page has it (`rawNameOf`), the series page does not.
5. **What is already saved:** cached lists keep raw titles until they load again; favourites and progress keep theirs in the snapshot until the item is seen again. Home builds an item's `name` from the snapshot's title, so matching across accounts then reads the clean one.
6. A–Z sorting and the initials on a missing poster follow `title`, so they change with it.

## 11. Open points (owner; the default is built, and each is a line of data or a few of code)
1. **A year without brackets** (`Title - 2018`, `Title 2021 4K`): stays. *Suggestion:* take the last one when the provider's own year field says the same.
2. **Source words** (`WEB-DL`, `BluRay`, `CAM`): stay. `CAM` may be worth seeing.
3. **Codes of services and collections** before a title: stay; the documents name languages and countries only.
4. **`FR-Title`** (no space) and **`Title FR`** (no separator): stay, as `AR-27` or "Back to US" would.
5. **`(US)`, `(UK)`** after a title stay: they tell two series of one name apart. `[US]`, `US -` and `US |` go.
6. **`مترجم` without brackets** goes at the end after two title words or more: a title of two words may be about a translator.
7. **Year ranges** (`(2010-2014)`), file names with dots, stars and other ornaments: stay.
8. **PO:** AC4's judgment of the 224 names.
9. **Known limit:** a title in capitals that is also a code before a separator (`IT - …`) loses it, as ADR-0019's prefix rule reads it; `It - …` stays.
