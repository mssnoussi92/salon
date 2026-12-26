# CORE-18c: the content-language rules read how providers write

| | |
|---|---|
| Release / milestone | v0.1, after the owner's device test of 2026-12-24 |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent; the TL for AM-48 |
| Design PR first? | no |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-25 |
| Status | In review (PR #152) |

## 1. Goal
On the owner's device 396 of 416 categories stayed "not sure", so shown: version 1 of the rules reads `FR | …`, and most providers write otherwise. Version 2 reads their forms, for categories only. And two categories of the same words in two languages that Salon doesn't show no longer become one.

## 2. Acceptance criteria
- **US-63 AC4** still holds, word for word (the fixtures of its names are unchanged).
- The forms seen, with invented names, in a table of 316 (`category-code.test.ts`): version 1 reads **44**, version 2 **218**; the others are "not sure" on purpose (what mixes languages, and traps such as `IT EXAMPLE`, `EN 2024`, `TV-MA`).
- **In doubt, "not sure"**, which shows the category.
- A stored list is read again at its next load, with nothing downloaded; ticks and choices stay (`new-rules.test.ts`). The companion's index made by version 1 answers until its next build, which is due at once (AM-40).
- An item's name and a title are read exactly as before.
- **No list waits for the rules more than 3 s**, and a list that gets its tags late is right at once, in the rail of All accounts too.
- **US-16 AC5** (amended): a favourite, or what has been begun, never leaves Home or Favourites because of a language.
- `TR | X` and `TR • X` share a key across accounts; `TR | X` and `DE | X`, `Tunisia` and `Egypt` don't (ADR-0020 §2.1 item 6).

## 3. Contracts and types
None changed. L3's own: `ContentLanguageRules.categories` (`CategoryNameRules`) takes the place of `countries`; `CategoryClassification.places`; `CategoryTagger { version; load(signal?) }`, which the data runtime is given; `TagRules` (`core/data/tag-rules.ts`), one per runtime, which the repository is given; `ContentLanguageService.isRecordVisible`, beside `isItemVisible`.

## 4. Doc sections that apply
ADR-0019 §1 and §2 (amended), ADR-0020 §2.1 (amended), PRD US-16 AC5 (amended), 04 §1.5 B3 and B6.

## 5. Files and lane
- **L3:** `core/domain/language/**`: `words.ts` (the lists that titles share, version 1's), `name-reader.ts` (what reads an item's name with them), `category-rules.ts` (the rest, data), `classify.ts` and `category-code.ts` (categories only), `plain-letters.ts`, `tagger.ts`; `core/domain/matching/{category-key,all-rules}.ts`; `core/app/{languages,library,sources}`.
- **Other lanes, announced in the PR:** `core/data/{catalogue-repository,tag-rules}.ts`, `core/worker/runtime.ts`, `apps/web/src/{data-worker,category-tagger,category-tagger-loader}.ts` (L2); `tools/{check-budgets,check-category-tagger}.ts`, one word of `package.json` (L1); `ui/features/browse/visible-items.ts`, one import of Diagnostics (L6).

## 6. Dependencies
CORE-18a, CORE-18b, CORE-19b: merged.

## 7. Choices
- **Two codes** (`|EN-AR|`): both tags. It may be a language and its subtitles, or a language and a country; either way a household that ticks one of them finds the category. `|BE-FR|`, `|VOD-FR|`: the code decides. One unknown code of the two: not sure. **At the end too** (`EXAMPLE FR • NL`, `EXAMPLE FR HD NL`): the codes before the last one count, past separators and qualities.
- **`other` alone hides, so what stands beside it is read again.** MULTI or DUAL: not sure. **Films and series:** Arabic words, or `AR`, French or English beside another language's code: both tags (`TR • مسلسلات مثال`, `مسلسلات تركية`: `ar` and `other`, decided by the TL for the owner). **Live:** the code decides, as a Turkish channel speaks Turkish.
- **`SPORT | PL`, `KIDS | CN`:** not sure (the Premier League, the channel). `PL | SPORTS`, `CN | KIDS`: the country stands first, as every list of a country does, so `other`, as in version 1.
- **A name in Arabic letters** is Arabic. Not with a letter that only Persian, Urdu or Kurdish use, nor with a word such as أجنبي (foreign), nor, in live TV, with the name of another country.
- **A code beside a space** counts when it is no word and no usual initials (`FR`, `TR`, not `IT`, `NO`, `PL`); some more when the word beside isn't in capitals (`Example IT`, not `WATCH IT`).
- **What the real lists added** (the TL counted 3,737 names: not sure 2,232 with version 1, 1,000 with version 2 before its review). Neutral words before a code (`SP`, `KIDS`, `LQ`, …). `IS`, `ID`, `KU`, `LA`, `SCA`, `SO`: another language, only first and alone in a field (`Example (LA)` may be an American channel). `AS`: another language when nothing after it decides. Québec, Wallonia, Flanders, "kinderen", Ramadan in a list of series.
- **Refused:** `CRB` as another language (the Caribbean speaks English and French too): the next field decides, as after `CA`. `Flandre` in French (also in France). Ramadan with neither a year nor an Arab country, or with another country.
- **A place** is a line of `category-rules.ts`: its codes, its names, its language. Its first spelling goes in the key, so `TR`, `Turkey` and `تركيا` stay one category.
- **The part of the worker.** The data worker counts in the first download, so the rules left it: a second classic script, asked for beside the first category list and only when a list needs it. **A list waits for it 3 s at most**, from the first load's start (10 KB from the server that the app came from), and never again after. Then a stored list keeps the tags it had, name by name, also after a refresh; a new one has none (shown). A load without an answer is given up after 20 s, and asked for again after 5 s, then twice as long each time up to 5 minutes, while such a list is held. When it comes, the tags go in the lists and the screens are told (`categories` changed), with nothing asked of the provider.
- **What has a star, or is begun, stays** (`isRecordVisible`): the rule of the lists, then the same rule as if no language had been read. So the adult rule and a category hidden by hand still take it away. The library's rows use it, and the lists of a section, which hold Favourites.
- **The classifier left the screens.** They read items only (`name-reader.ts`), so `MATCHING_RULES`, with the categories' rules, is a file of its own, which only the code that makes the keys across accounts imports.

## 8. Budgets
| KB, gzip | `main` | Reviewed (4160ba8) | Now | Limit |
|---|---|---|---|---|
| First download | 145.2 | 144.1 | 144.8 | 150 |
| The rules' part, with the first category list | none | 9.7 | 10.5 | 12 |
| `browse-screen` | 48.7 | 55.2 | 48.2 | 60 |
| `live-screen` | 41.8 | 48.3 | 41.3 | 60 |
| `sheets-part`, `player-screen` | 45.2, 37.6 | 51.7, 44.1 | 44.7, 37.1 | 60 |
| `home-screen`, `series-detail-screen` | 33.6, 44.9 | 36.8, 48.2 | 33.1, 44.5 | 60 |
| `grouped-live-parts`, `other-sources-parts` | 24.0, 19.6 | 30.5, 26.1 | 32.0, 27.6 | 60 |

A device that needs the rules' part downloads 144.8 + 10.5 = **155.3 KB** of JS before its first category list (`main`: 145.2). `check-budgets` keeps the rules out of the first download, measures the part, and fails when it is missing; `check-category-tagger` runs it as built. 5,000 names full of codes take about 3 times `main`'s time (on the shared laptop, fastest of 25: 72 and 222 ms), in the worker.

## 9. Privacy and safety notes
Every name in the code, the tests and here is invented ("Example"); the owner's lists were read on the laptop only, and only counts and shapes left it. A failed load logs a code. No secure-context API; no `blob:` worker: `importScripts` of our own origin, under the CSP as it is.

## 10. Out of scope
Titles and items' names; a filter of the provider's prefixes; anything on a screen but which categories the lists hold.

## 11. Open points
- The TL's count after the review's round. A later data PR adds what is still clear.
- Left as they are: `LA - USA LOCALS` (a city's code; none in the lists that the TL read), `NO | LIMITS`, `IN | CINEMAS`: rare, and a rule for each would cost more than it gives. The person ticks the category.
- `أفلام أجنبية` (foreign films, written in Arabic) stays "not sure", so shown, under that name and not among the Arabic ones. (In Salon's own categories it is under "Other languages" since OD-34, ADR-0024 §1.)
- **UNVERIFIED:** the time on the TV; the part inside the Android app (it runs in Chromium 79 and in today's, from the built app under the server's CSP).
