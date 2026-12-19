# CORE-18a: Content languages, core (normaliser, classifier, rules, chips)

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 32; "right behind" the 07 §13 wave) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (BE-1, who consumes `langTags` in `CORE-07b`); the TL for the one test file outside the lane (§5) |
| Design PR first? | no: pure functions over frozen types (`LangTag`, `Category.langTags`, `LanguageChip`) |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-08, from 07 §4.2 row 32; review: TL, PO (rule content) |
| Status | Done (PR #34, merged 2026-12-08) |

## 1. Goal
The household's three languages decide what every list shows (OD-01). This item gives the core the pieces that decide it, all pure and shared by the data worker (v0.1) and the companion (v0.2): the Arabic-aware normaliser, the category classifier with its keyword rules as data, and the language chips. The service, the visibility function and the screen come later (`CORE-18b`, `US-63a/b`).

## 2. Acceptance criteria (copied)
- **07 §4.2 row 32:** "Content languages, core: the Arabic-aware normaliser `normaliseText` in `core/domain/text/normalise.ts`, imported by `core/search` (ADR-0019 §7 as amended by AM-21, PR #20), `classifyCategory()` with keyword rules as data (`dataVersion`), `languageChips()`, the US-63 AC4 fixtures (placeholder names)."
- **ADR-0019 §1:** "a pure function `classifyCategory(name, kind, rules) → { tags, matched }` plus keyword rules as data with a `dataVersion`"; rule kinds in order: markers (consume their words), prefixes ("the 2–3 letters before the first `|`, `:` or `-`"), language words in either script, country names ("live categories only, used only when no prefix or language word matched"); "Each part of a bilingual name is matched on its own, and the tags are merged. Arabic script alone is never a signal."; names are normalised first. "No tag at all means 'not sure'."
- **ADR-0019 §5:** "`languageChips(tags)` returns codes in the fixed order `FR`, `AR`, `EN`, `SUB`, `DUB_AR` (`other` gives no chip)."
- **ADR-0019 §7:** the normaliser steps after NFC (controls and tatweel removed; diacritics U+064B–U+065F, U+0670, U+06D6–U+06ED removed; أ إ آ ٱ → ا, ة → ه, ى → ي, ی → ي, ک → ك; Arabic-Indic digits → 0–9; Latin accents stripped, lower-case, œ/æ/ß; punctuation → space; the `ال` extra word for words of 4+ letters), "written with explicit code-point ranges (no Unicode property escapes)".
- **PRD US-63 AC4:** the classifier gives the table's results on placeholder names (`FR | Action` → Français, ticked; `French Movies | أفلام فرنسية` → Français only; `Tunisia تونس` live → العربية; `Turkish Series [مترجم]` → Subtitled; `English Sub` → Subtitled, not English; `Cartoons [مدبلج]`, `Kids [AR-DUB]`, `Series MODBLJ` → Dub AR; `DE | Filme`, `Germany` → unticked; `Kids`, `Anime` → Not sure, ticked). "At least 95 %" on the captured catalogue: **not applicable**, OD-08 dropped the capture (QA-01b open point 1); every QA-01b case must pass.
- **Orchestrator:** "'not sure' must be a first-class result, never guessed" (G0-7 found it common); unit tests at or above the core floor (90 % lines, 85 % branches); any benchmark loose or skipped in CI.

## 3. Contracts and types
- **Frozen, consumed as is:** `LANG_TAGS`, `LangTag`, `CatalogueKind`, `Category.langTags` (`domain/catalogue.ts`); `LANGUAGE_CHIPS`, `LanguageChip` (`domain/language-prefs.ts`). No contract change.
- **New, L3 (not contracts), exported from `@salon/core/domain`:**
  - `normaliseText(input: string): string[]` (`domain/text/normalise.ts`; `foldWords` and `withoutArticle` stay internal to the domain).
  - `classifyCategory(name: string, kind: CatalogueKind, rules: ContentLanguageRules): CategoryClassification`, where `CategoryClassification = { tags: readonly LangTag[]; matched: readonly LanguageRuleMatch[]; notSure: boolean }` and `LanguageRuleMatch = { rule: 'marker' | 'prefix' | 'word' | 'country'; tag: LangTag; phrase: string }`.
  - `CONTENT_LANGUAGE_RULES: ContentLanguageRules` (`dataVersion: 1`, `prefixSeparators`, `partSeparators`, and phrases per tag for `markers` (`sub`, `dub-ar` only), `prefixes`, `words`, `countries` (no `sub` or `dub-ar`: the types forbid it)).
  - `languageChips(tags: readonly LangTag[]): LanguageChip[]`; `LANGUAGE_RULE_KINDS`.

## 4. Doc sections that apply
ADR-0019 §1, §5, §7 (AM-21); 03 §3.1 rule 1 (`domain` imports nothing), §3.4.1, §4.10; 04 §3.3, §6.3, §6.7; PRD US-63 AC3–AC4, US-38 AC1, AC5–AC8 (the normaliser's future users); UX §4.17 (review groups); docs/09 G0-7.

## 5. Files and lane
- **Writes (L3):** `packages/core/src/domain/text/` and `packages/core/src/domain/language/` (new), two export lines in `packages/core/src/domain/index.ts`, this brief.
- **Outside the lane:** one test file, `packages/test-fixtures/src/content-languages.classify.test.ts` (L2's package), that runs the classifier and normaliser over QA-01b's cases. It can't live in `packages/core`: the case loader uses `node:fs` and `URL`, which the core's TypeScript program (ES2020, no Node types, no DOM) can't type-check, and a `@salon/core` → `@salon/test-fixtures` dependency would make a workspace cycle. The same cases also run as inline tests in `packages/core`.

## 6. Dependencies
`CORE-01` (frozen), `QA-01b` (cases): done. Consumers: `CORE-07b` (`langTags`, `rulesVersion`), `CORE-18b`, `US-29a`, `PLY-01f`, `US-38`.

## 7. Test plan
- **Unit (Node, `core` project):** every ADR-0019 §7 step on its own (all code points of each range), the hamza seats unchanged, stability, US-38 AC1/AC5–AC8 examples; each rule kind on its own, consumption, the prefix parsing, live-only countries, parts, Arabic article and feminine forms, "not sure" for Arabic-only, genre-only and 500 generated non-signal names; result invariants; rules passed in (custom data); the rules data well-formed (each phrase once, prefixes 2–3 letters, markers only `sub`/`dub-ar`, ADR examples present); chips order and union.
- **Unit (Node, `tools` project):** all 69 QA-01b category cases (tags, rule kinds, review group) and all 21 normaliser cases.
- **Speed:** loose bounds only (351 names < 400 ms, about 4 ms measured; 20,000 names normalised < 3.5 s, about 140 ms measured).
- **Device checks:** none here; classification speed on the TV stays UNVERIFIED (03 §4.10, G0b).

## 8. Budgets
04 §2: "≈ 3 KB with rules" for the classifier and normaliser in the data worker. Measured: 3.4 KB gzip (Vite, minified, `chrome79`). ES2019 syntax (es-check).

## 9. Privacy and safety notes
No I/O, no logging, no URLs. The rules name languages, countries and markers only, never a provider's category names (ADR-0001); test names are placeholders around "Example" and "مثال". Rule 8 (Chromium 79): only `String.prototype.normalize`, regex ranges without the `u` flag, `Map`, `WeakMap`.

## 10. Out of scope
`ContentLanguageService`, the visibility function, overrides and `nameSnapshot` matching (`CORE-18b`); the language step and Settings screen (`US-63a/b`); chips on cards (`US-29a`); track preferences (`PLY-01f`); search matching (`US-38`); classifying in the worker (`CORE-07b`).

## 11. Open points
1. **PO:** rules v1 add common spellings beyond ADR-0019's examples (country codes as prefixes such as `UK`, `MA`; Arab-dialect demonyms such as "Egyptian"/مصري as `ar` words; `VF` as a French word; a bare `Sub` marker). Tuning waits for the owner's review list (G0-7, OD-08).
2. **PO:** a prefix ignores separators the name starts with (`|FR| …`), and an Arabic word matches with its article and feminine ending (فرنسي matches الفرنسية), as QA-01b's cases expect.
3. UNVERIFIED: speed on the TVs (G0b); whether real panels' names resemble the cases.
