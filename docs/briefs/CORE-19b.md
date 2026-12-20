# CORE-19b: Matching across saved accounts: `MATCH_RULES`, category keys, item facts, levels; the classifier's `unclaimed`

| | |
|---|---|
| Release / milestone | v0.1, round 13: several accounts together, step 1 "other sources" (OD-14 item 4, OD-15; ADR-0020 §8, order 2) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: BE-2's next item reads it (CORE-19c), so PLT (PLY-28 uses the levels) or BE-1 (the classifier runs in the data worker); the TL for the open points |
| Design PR first? | no: the design PR was ADR-0020-SOURCES (#16): the shapes, `MATCH_RULES` v1 and the `it.todo` specs in `core/domain/matching/` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-20, from ADR-0020 §2 and §8 (07 has no row for it yet); review: TL |
| Status | In review (PR #30) |

## 1. Goal
The pure functions other sources (CORE-19c, PLY-28) and grouped Live TV (CORE-19d) stand on: which categories of two accounts are "the same" (a category key), what an item is once its prefixes, tags and year are set aside (item facts), and how sure a copy is (`exact`, `likely`, `differs`). Exact keys only: a match is never guessed, partial names never merge, every candidate says how sure it is.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **ADR-0020 §2 (intro):** "Pure functions in `core/domain/matching/` (L3), built on CORE-18a: `foldWords` … and the content-language rules. Their own words and limits are data (`MATCH_RULES`, with a `dataVersion`) … **Exact keys only:** a match is never guessed, partial names never merge, and every candidate says how sure it is."
- **§2.1 Category key:** "same kind only; an adult category matches only an adult one; equal language tags (`Category.langTags`); an untagged category matches only an untagged one; the topic words: the folded words of the name that no classifier rule consumed (prefix, markers, language words, country names), each once, sorted. The classifier returns them (`CategoryClassification.unclaimed`, L3's own type, round 13); when the topic words hold both Latin-script and Arabic-script words, only the Latin ones count …; no topic word and no tag: no key, never grouped."
- **§2.2 Item facts:** "title words: `foldWords(item.name)` without a leading prefix code (the classifier's prefix rule), the markers (the classifier's), `MATCH_RULES.qualityWords` … and `versionWords` …, and for films and series the year word; year (films and series): `item.year`, and its last word in the name is the year word; else the last 4-digit word between `yearMin` and `yearMax`, taken only when another word remains … Live items take no year; language facts: the item's own markers, plus its prefix code's tag, or when it has none its category's tags; key: the title words in order, joined by one space; no word left, no key. Digits stay words."
- **§2.3 Levels:** "no candidate: the keys differ; or both years are known and differ …; or, for an episode, another season or number; exact: same key, the years equal or both unknown, and the language facts not in conflict (they share a tag, or both are empty); likely: same key, but one year unknown, or one side's language facts empty; differs: same key, language facts in conflict … `VF` gives no fact … Automatic switching takes `exact` only. The manual list shows all three, labelled. Ties … keep the provider's order; none is dropped."
- **§2.6:** "UNVERIFIED on the TVs: folding a 5,000-item film category (tens of milliseconds expected on the Fold 4)."
- **Task:** every `it.todo` in `matching.test.ts` becomes a passing test with its title kept; cases for French, Arabic and mixed-script names in the fixtures' style (placeholders only); the time to key a 5,000-item category measured in Node and written in the PR; framework-free, no DOM; no contract change.

## 3. Contracts and types
- **Frozen, used as is:** `Category`, `ItemSummary`, `ItemKind`, `CatalogueKind`, `LangTag`, `LANG_TAGS` (`domain/catalogue.ts`). **No contract change.**
- **L3's own, from the design PR, unchanged:** `MatchLevel`, `MATCH_LEVELS`, `MatchRules`, `MatchingRules`, `CategoryMatchKey`, `CategoryKeyInput`, `CategoryKeyOf`, `ItemMatchFacts`, `ItemFactsInput`, `ItemFactsOf`, `CompareItems` (`matching/types.ts`); `MATCH_RULES` v1 (`rules.ts`).
- **New (L3's own):** `categoryKeyOf`, `itemFactsOf`, `compareItems`; `compareEpisodeCopies` with `EpisodeMatchFacts { series, season, number }` (an episode is its series' level at the same place; `compareEpisodes` is taken by `progress/next-episode.ts`); `rankCandidates` with `RankedCandidate<T>` (best level first, then provider order; ties stay); `MATCHING_RULES` (the default pair). `CategoryClassification.unclaimed: readonly string[]` and `readItemSignals(name, rules)` (markers and the prefix only, per word) in `domain/language`. Exported from `@salon/core/domain` through `matching/index.ts`.

## 4. Doc sections that apply
ADR-0020 §2 (the whole matching design), §7 (modules), §8 (this row); ADR-0019 §1 (the classifier's rule order), §7 (the fold); 03 §4.11 (the UNVERIFIED cost); QA-02b's `MOCK_CASES` (packages/test-fixtures/accounts).

## 5. Files and lane
- **May write:** `packages/core/src/domain/matching/**`, `packages/core/src/domain/language/{classify,types}.ts` and `classify.test.ts` (L3, CORE-18a's module), one export line in `packages/core/src/domain/index.ts`; this brief.
- **Listed edits outside the lane:** none. The test that runs the matcher on QA-02b's catalogues reads them at run time (`vi.importActual`, depcruise `fixtures-in-tests-only`), as `app/errors/conditions.test.ts` reads the provider harness.
- **Must not touch:** the frozen contracts; `core/app/sources` (CORE-19c, CORE-19d); `test-fixtures` (L2); docs/03, docs/05, docs/07.

## 6. Dependencies
ADR-0020-SOURCES (#16), CORE-18a, QA-02b (#26): merged. CORE-19a (#25) merged; nothing here uses it.

## 7. Test plan
- **Unit (Node, `core`):** the design PR's tables (13 category cases, 18 item cases) both ways round; every former `it.todo` (same kind, no key, `unclaimed`, rules as input; language words stay in titles, quality-only names, the year rule and its bounds, live without year, `LANG_TAGS` order, two kinds; episodes by place, titles never compared, ties); 12 category and 18 item cases in French, Arabic and mixed scripts (accents, œ, apostrophes, `VF`/`VFF`/`TRUEFRENCH`, ة/ه, alef forms, diacritics, tatweel, Arabic-Indic digits, the article ال, Arabic prefixes and markers, bilingual names, direction marks); a loose speed bound (5,000 items under 2.5 s).
- **QA-02b's catalogues** (`matching.fixtures.test.ts`): every category of accounts a, b, c in its group; every `MOCK_CASES` case at the level its note states (closes QA-02b's open point 2); other works never exact.
- **Classifier:** CORE-18a's tests and QA-01b's case list unchanged in result; `unclaimed` and `readItemSignals` pinned.
- **Device checks:** none (no screen yet; the owner's pass covers PLY-28 and US-65).

## 8. Budgets
Not wired into any screen yet: nothing new in the first download (tree-shaken). The classifier (data worker) gains two fast paths. Speed: see the PR (Node on the laptop); the Fold 4 and the TVs are UNVERIFIED.

## 9. Privacy and safety notes
Pure functions over names, years and tags: no ID, URL, credential, host or log. Placeholder names only ("Channel A", "The Long Film", "Example …", "مثال"). Non-negotiables at risk: 5 (none here: the finder's bound is CORE-19c's).

## 10. Out of scope
The finder, its bound and memo of category keys (CORE-19c); grouped Live TV's rows (CORE-19d); the policy (PLY-28); clean titles (US-29b); the TMDB link map (later).

## 11. Open points
1. **TL:** an item's markers add to its category's tags, so a `VOSTFR` copy inside a `fr` category has `[fr, sub]` and is `exact` against a French copy (they share `fr`). ADR-0020 §2.2 says so literally; should a marker replace the category's tags instead? Not pinned by a test.
2. **PO (data):** the article ال is part of a word in keys (`القناة` ≠ `قناة`), as ADR-0020's "exact keys only" reads; the PO may want the article-free form (ADR-0019 §7 step 8) in keys.
3. **Known limits, by the ADR's rules:** a title starting with a 2–3 letter code and a separator (`It - …`) loses it as a prefix; a title ending in a year-like number (`… 2049`) without `item.year` takes it as the year. In the cases found, both miss a match or give `likely`, which is never switched to automatically.
4. UNVERIFIED: the speed on the Fold 4 and the TVs (measured in Node on the laptop only).
