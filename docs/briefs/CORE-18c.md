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
- The forms seen, with invented names, in a table of 228 (`category-code.test.ts`): version 1 reads **27**, version 2 **149**; the other 79 are "not sure" on purpose (what mixes languages, and traps such as `IT EXAMPLE`, `EN 2024`, `TV-MA`).
- **In doubt, "not sure"**, which shows the category.
- A stored list is read again at its next load, with nothing downloaded; ticks and choices stay (`new-rules.test.ts`). The companion's index made by version 1 answers until its next build, which is due at once (AM-40).
- An item's name and a title are read exactly as before.
- `TR | X` and `TR • X` share a key across accounts; `TR | X` and `DE | X`, `Tunisia` and `Egypt` don't (ADR-0020 §2.1 item 6).

## 3. Contracts and types
None changed. L3's own: `ContentLanguageRules.categories` (`CategoryNameRules`) takes the place of `countries`; `CategoryClassification.places`; `CategoryTagger { version; load() }`, which the repository and the data runtime are given.

## 4. Doc sections that apply
ADR-0019 §1 (amended), ADR-0020 §2.1 (amended), 04 §1.5 B3 and B6.

## 5. Files and lane
- **L3:** `core/domain/language/**`: `words.ts` (the lists that titles share, version 1's), `category-rules.ts` (the rest, data), `category-code.ts`, `plain-letters.ts`, `tagger.ts`; `core/domain/matching/category-key.ts`.
- **Other lanes, announced in the PR:** `core/data/catalogue-repository.ts`, `core/worker/runtime.ts`, `apps/web/src/{data-worker,category-tagger,category-tagger-loader}.ts` (L2); one row of `tools/check-budgets.ts` (L1).

## 6. Dependencies
CORE-18a, CORE-18b, CORE-19b: merged.

## 7. Choices
- **Two codes** (`|EN-AR|`): both tags. It may be a language and its subtitles, or a language and a country; either way a household that ticks one of them finds the category. `|BE-FR|`, `|VOD-FR|`: the code decides. One unknown code of the two: not sure.
- **A name in Arabic letters** is Arabic. Not with a letter that only Persian, Urdu or Kurdish use, nor with a word such as أجنبي (foreign), nor with the name of another country.
- **A code beside a space** counts when it is no word and no usual initials (`FR`, `TR`, not `IT`, `NO`, `PL`); some more when the word beside isn't in capitals (`Example IT`, not `WATCH IT`).
- **What the real lists added** (the TL counted 3,737 names: not sure 2,232 with version 1, 1,069 before this round). Neutral words before a code (`SP`, `KIDS`, `LQ`, …). `IS`, `ID`, `KU`, `LA`, `SCA`, `SO`: another language, only first and alone in a field (`Example (LA)` may be an American channel). `AS`: another language when nothing after it decides. Québec, Wallonia, Flanders, "kinderen", Ramadan in a list of series.
- **Refused:** `CRB` as another language (the Caribbean speaks English and French too): the next field decides, as after `CA`. `Flandre` in French (also in France). Ramadan with neither a year nor an Arab country, or with another country.
- **A place** is a line of `category-rules.ts`: its codes, its names, its language. Its first spelling goes in the key, so `TR`, `Turkey` and `تركيا` stay one category.
- **The part of the worker.** The data worker counts in the first download, so the rules left it: a second classic script, asked for beside the first category list and only when a list needs it. While it can't be loaded, a stored list keeps its tags, and a new one has none (shown) until the next read.

## 8. Budgets
| | Before | After |
|---|---|---|
| First download (150 KB) | 145.2 KB | 144.1 KB |
| The new part, with the first category list | none | about 9.7 KB |
| Largest lazy screen touched, `browse-screen` (60 KB) | 48.7 KB | 55.2 KB |
| 5,000 names full of codes, on the laptop (shared; median) | 37 ms | 108 ms |

`check-budgets` keeps the rules out of the first download. It doesn't measure the new part, which is an asset of the worker: a row for it is L1's to add.

## 9. Privacy and safety notes
Every name in the code, the tests and here is invented ("Example"); the owner's lists were read on the laptop only, and only counts and shapes left it. A failed load logs a code. No secure-context API; no `blob:` worker: `importScripts` of our own origin, under the CSP as it is.

## 10. Out of scope
Titles and items' names; a filter of the provider's prefixes; anything on a screen but which categories the lists hold.

## 11. Open points
- The TL's count after this round. A later data PR adds what is still clear.
- `مسلسلات تركية` (Turkish series, in Arabic) is `other`, as in version 1, so hidden without `[مترجم]` or `[مدبلج]`. A list written in Arabic is probably dubbed or subtitled in Arabic: for the owner.
- **UNVERIFIED:** the time on the TV; the part inside the Android app (it runs in Chromium 79 and in today's, from the built app under the server's CSP).
