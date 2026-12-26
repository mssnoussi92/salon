# ADR-0019: Content languages: category classifier, track preferences, Arabic-aware search

- **Status:** Accepted (2026-12-07). Records how the architecture implements owner decision OD-01.
- **Related:** decisions log OD-01; PRD `HOME-02`, `PERS-01`, `MOV-05`, `PLY-05`, `PLY-06`, `I18N-05`, `I18N-06`, `SRCH-02`, `SRCH-10`, US-29, US-38, US-44, US-48; architecture §3.4.1, §3.4.4, §3.4.5, §4.10, §5.2–§5.3; ADR-0002, ADR-0005, ADR-0007, ADR-0011, ADR-0017

## Context
- The household watches **French, Arabic and English**, plus **other-language content when it has subtitles** (OD-01).
- The provider has about 350 categories (181 live, 103 film, 67 series). **Their names follow no single scheme:**
  - prefixes such as `FR | …` or `EN | …`
  - bilingual English and Arabic names ("French Movies | أفلام فرنسية"); the Arabic half does **not** mean the content is Arabic
  - country names for live TV ("France", "Tunisia تونس")
  - subtitle and dubbing markers written many ways: `[مترجم]`, "Subtitled", "English Sub", "Multi-Sub", `[مدبلج]`, "MODBLJ", `[AR-DUB]`
- A keyword rule for FR, AR, EN and subtitled content keeps about 210 of 351 categories. Some guesses are wrong (kids and anime categories; Korean or Indian series that are subtitled without saying so).
- **The provider sends no audio or subtitle track information.** Tracks are known only after an engine has loaded the stream. Whether subtitles are burned in or separate tracks is UNVERIFIED (the OD-01 device test checks it).
- Most category names and many titles mix Arabic and Latin script. Arabic is written with optional diacritics, several alef/hamza forms, ta marbuta and alef maqsura, so naive matching misses obvious hits.
- v0.1 has no server code (OD-03), so classification must run on the device; from v0.2 the companion must classify identically (ADR-0002).

## Decision
1. **`CategoryLanguageClassifier` in the core** (`packages/core/src/domain/language/`): a pure function `classifyCategory(name, kind, rules) → { tags, matched }` plus **keyword rules as data** with a `dataVersion` (shown in Diagnostics).
   - **Tags:** `fr`, `ar`, `en`, `sub` (subtitled), `dub-ar` (dubbed into Arabic), `other` (a recognised language or country outside the household's three). No tag at all means "not sure".
   - **Rule kinds,** in this order:
     1. **markers**, in brackets or as phrases: `[مترجم]`, "Subtitled", "English Sub", "Multi-Sub", "VOSTFR" → `sub`; `[مدبلج]`, "MODBLJ", `[AR-DUB]` → `dub-ar`. **A marker consumes its words**, so "English Sub" gives `sub`, not `en`, and `[AR-DUB]` gives `dub-ar`, not `ar`.
     2. **prefixes**: the 2–3 letters before the first `|`, `:` or `-` (`FR`, `AR`, `EN`, `DE`, `IT`, …)
     3. **language words** in either script: "French", "Français", "فرنسي", "Arabic", "عربي", "English", "German", "Turkish", …
     4. **country names**, live categories only, used only when no prefix or language word matched: "France" → `fr`, "Tunisia"/"تونس" → `ar`, "Germany" → `other`, …
   - **Each part of a bilingual name is matched on its own**, and the tags are merged. **Arabic script alone is never a signal** in one of them.
   - *(Amended 2026-12-25, `CORE-18c`, AM-48: rules version 2, for a **category's** name only. An item's name and a title are read as before.)*
     - **Rule 2, more forms:** other separators (`FR • …`, `[FR] …`), a kind, a region or a packaging before the code (`VOD | FR - …`, `EU | FR | …`), the code before or after a space when it is no word (`FR EXAMPLE HD`, `EXAMPLE FR`), styled letters (`ᴛʀ`), more codes. **Two codes both count** (`|EN-AR| …` is `en` and `ar`, `EXAMPLE FR • NL` is `fr` and `other`): nothing says which one is the sound and which one the subtitles. MULTI or DUAL beside another language's code: not sure.
     - **Films and series named in Arabic** are for people who read Arabic, dubbed or subtitled, wherever they come from: another language's code, word or country beside Arabic words or beside `AR` gives `ar` and `other` (`TR • مسلسلات مثال`, `مسلسلات تركية`, `TR • EXAMPLE AR`); beside French or English, their tag and `other`. A live channel speaks its country's language: there it stays `other`. Decided by the TL for the owner, who wants Arabic first.
     - **A code that is also a word:** `PL` after a sport (`SPORT | PL`, the Premier League) and `CN` after a word for children (`KIDS | CN`, the channel) are not sure.
     - **Rule 4:** more countries; and for films and series, a country's name alone where the code goes (`Turkey | …`).
     - **Words that say less,** only when rules 1 to 4 found nothing: a region or a subject of one language (Québec, Flanders, "kinderen"); in a list of series, Ramadan with a year or an Arab country is `ar`; `AS | …` and `ASIA | …` are `other`.
     - **Rule 5, script,** last: a name **wholly in Arabic letters** is `ar` when nothing else matched. Not with letters that only Persian, Urdu or Kurdish use, nor with a word or a country that says it is something else (`أفلام أجنبية`, foreign films). A name in both scripts stays "not sure".
     - *(Version 3, `US-72` PR 2c, AM-58)* **A marker that is denied gives no tag:** `غير مترجم` (not subtitled), `غير مدبلج` (not dubbed). A name wholly in Arabic letters that says no language isn't Arabic by its letters either (rule 5): what isn't subtitled or dubbed is foreign. *(Narrowed, AM-67)* Beside another language, a list of films or of series named in Arabic keeps its `ar`, as above: `TR | غير مترجم` and `مسلسلات تركية غير مدبلجة` give `ar` and `other`. More words for several languages: MULTILINGUE, MULTILANGUE, MULTIAUDIO, MULTISUBS; and since version 4 (`US-72` PR 2d, AM-67) MULTISUB and MULTI-SUBS, which gave `sub` before.
     - In doubt a category stays "not sure", which shows it. The words are `category-rules.ts`; they load with the first category list, not with the app. **No list waits for them more than 3 seconds:** then a stored list keeps the tags it had, name by name, a new one has none (shown), and both are right as soon as the rules come, without a new request to the provider.
   - Names are normalised first with the same normaliser as search (decision 7), so `[مُترجَم]` matches `[مترجم]`.
   - The rules describe languages and markers only, never a real provider's category names (ADR-0001). *(Amended 2026-12-25, `US-72`, AM-54: what a name says besides, its theme, its years, its countries, is read by a table of its own, [ADR-0024](0024-salon-categories.md) §3, with these tags as its languages. It changes no tag, and never what is shown or hidden.)* The PO tunes them; a rules change is a data PR with fixture tests, and every category is re-classified automatically when `dataVersion` changes.
   - It runs in the data worker when categories load (351 names, a few milliseconds; UNVERIFIED on the TV), and the tags are cached with the categories in `salon-cache`, with what the themes' table read; one version stands for both. From v0.2 the companion runs the same function at index build time.
2. **Visibility is one function**, used by every list, by Home and by the search exclusions (`excludeCategoryIds`):
   1. an adult category stays hidden unless "Show adult categories" is on (`PAR-02` lite);
   2. otherwise a **user override** wins (`show` or `hide`);
   3. otherwise a category with **no tag is shown**, and listed under "Not sure" in the review list (hiding kids or anime categories by mistake is worse than showing one extra row);
   4. otherwise the category is shown if its tags meet the **selection**: Français → `fr`; العربية → `ar` and `dub-ar`; English → `en`; Subtitled → `sub`. A category tagged only `other` is hidden.
   - *(Amended 2026-12-25, `CORE-18c`, AM-48)* **What a person chose with the star or has begun is never hidden by a language:** it is a guess from a category's name, and the person's own act says more. On Home and in Favourites only step 1, and a category hidden by hand (step 2) when no other category of the item is shown, take such an item away (`isRecordVisible`); the choice of accounts does too.
3. **The selection and the overrides are library data** (ADR-0007 §9), keyed by `libraryKey` (the provider host), so they survive account replacement on the same host:
   - `sourcePrefs.contentLanguages = { fr, ar, en, sub }`: the four switches. It **replaces** the prefix filter (`allowedPrefixes`, US-48 AC2), which isn't enough for this provider.
   - `categoryPrefs[libraryKey, kind, categoryId] = { visibility: 'show' | 'hide', nameSnapshot, reason: 'user', updatedAt }`. If a panel renumbers its categories, an override whose ID is gone is matched again by its normalised `nameSnapshot`.
4. **The first-run step "What does your family watch?"** (route `#/languages`) opens after the first successful login on a provider host that has no `contentLanguages` yet. It shows the four switches (all on by default, per the household's answer) and a review list per section (Live, Movies, Series) grouped as **Your languages**, **Not sure** and **Other languages** (PRD US-63 AC5, UX §4.17). The group is the classifier's result, not the tick state, so ticking never moves a row; ticking or unticking a category writes an override. The same screen is in **Settings → Content languages** (`#/settings/languages`), with "Reset to automatic" (US-63 AC10). Replacing an account on the same host skips the step.
5. **Language chips** (`MOV-05`): `languageChips(tags)` returns codes in the fixed order `FR`, `AR`, `EN`, `SUB`, `DUB_AR` (`other` gives no chip). An item's chips are the union of its categories' tags, plus any marker that `cleanTitle` removed from the item's own raw title (for example a trailing `[مترجم]`). Search results from the companion (v0.2) carry their tags. The UI decides how many chips fit on a card.
6. **Track preferences** (`PLY-05`, `PLY-06`, both v0.1), applied by the `PlaybackController` (ADR-0005 §7):
   - Setting `playback.trackPrefs = { audio: ['fr', 'ar', 'en'], subtitles: ['ar', 'fr', 'en'], autoSubtitles: true }` (device scope, in `salon-library.settings`, exported with `LIB-08`). Both orders can be changed.
   - When the engine reports its tracks (after load), in this order:
     1. a per-item choice the user made earlier (US-44 AC1) wins, if the same track still exists (matched by language, label and position);
     2. **audio:** the first track whose language is in the audio order; if no track has a recognised language, the engine's default stays;
     3. **the audio language** is the chosen track's language, or, when tracks carry no language (the common case), the **category hint**: `sub` present → "other language"; else `fr`, `ar`, `en` or `dub-ar` present → "preferred language"; else only `other` → "other language"; no tags → unknown;
     4. **subtitles:** off when the audio is in the audio order or the hint says "preferred"; on, with the first text track in the subtitle order, when the audio is another language; off when nothing matches or the language is unknown.
   - Track languages are normalised from codes and labels by a small data table (`fr`, `fre`, `fra`, "Français", "French" → `fr`; `ar`, `ara`, "العربية", "Arabic" → `ar`; `en`, `eng`, "English", "Anglais" → `en`).
   - It re-applies when the track list changes (live HLS may add tracks late), unless the user has picked a track during this playback. It never reloads the stream on `html5`.
   - Burned-in subtitles need nothing. Downloaded external subtitles (`PLY-07`) stay Later.
7. **Arabic-aware normalisation** in `core/domain/text/normalise.ts` (`normaliseText`), one pure function used by the classifier (v0.1), the server index and the device fallback search (v0.2, `SRCH-10`).
   - It lives in `core/domain` because the classifier (decision 1, `core/domain/language/`) calls it, and `domain` imports nothing outside itself (03 §3.1 rule 1, dependency-cruiser rule `domain-imports-nothing`). There is no exception to that rule.
   - `core/search` imports it from `core/domain`. It never keeps a copy of its own.

   The steps, after Unicode NFC:
   - remove bidirectional and zero-width controls (U+200B–U+200F, U+061C, U+202A–U+202E, U+2066–U+2069, U+FEFF) and tatweel (U+0640)
   - remove Arabic diacritics (U+064B–U+065F, U+0670, U+06D6–U+06ED)
   - map أ إ آ ٱ → ا; ة → ه; ى → ي; also ی → ي and ک → ك (Persian forms that appear in provider data)
   - map Arabic-Indic digits (U+0660–U+0669, U+06F0–U+06F9) to 0–9
   - Latin: strip accents (NFD, remove U+0300–U+036F), lower-case, `œ` → `oe`, `æ` → `ae`, `ß` → `ss`
   - punctuation, including `|`, brackets, `،` `؛` `؟`, becomes a space; tokens split on spaces
   - an Arabic token that starts with `ال` and has at least 4 letters also yields the token without `ال`, so "جزيرة" finds "الجزيرة" (fixture-tested; it can be removed without an API change)
   - written with explicit code-point ranges (no Unicode property escapes), so it behaves the same on Chromium 79 and in Node

   Matching itself is unchanged (US-38) and stays in `core/search`: each query token matches the start of a title token, one typo is allowed in tokens of 5 letters or more, and both scripts sit in the same token list, so the Arabic or the Latin part of a name finds it. Transliteration (a Latin query finding an Arabic-only name) is out of scope.

## Consequences
- **Positive:**
  - One rule set decides lists, Home, search exclusions, chips and subtitle hints; nothing disagrees.
  - Wrong guesses are fixed by the owner in one tap (override) or by the PO in data (rules), never in code.
  - Language choices survive daily trial replacement.
  - Subtitles turn on by themselves for Turkish or Korean series, without provider metadata.
  - Arabic search works the way Arabic readers type.
- **Negative:**
  - The rules will never be perfect for every provider; "Not sure" categories are shown by default, so a few unwanted rows may appear until the owner hides them.
  - Track selection depends on what each engine exposes; on engines with no track API it does nothing.
  - The `ال` extra token would make the index slightly larger. `core/search` doesn't store it: it notes once, for each distinct word, where the word starts without its article (`US-38`, one byte a word).
- **Follow-up:**
  - The OD-01 device test (G0a, GA-10) checks the `[مترجم]` film, the "English Sub" episode and the `.mkv` film on each device, and whether the TV browsers display Arabic text (`I18N-06`).
  - The PO turns the captured category list (anonymised, never committed) into rule fixtures that use placeholder names only.

## Alternatives considered
- **Prefix-only hiding (`PERS-01` AC2):** rejected (OD-01). This provider mixes prefixes, bilingual names and countries.
- **A generic language-detection library:** rejected. Names are 1–4 words in mixed scripts, and the script says nothing about the audio.
- **Hiding "not sure" categories by default:** rejected; it hides kids content.
- **Classifying on the server only:** impossible in v0.1, which has no server code.
- **Looking up languages from a third-party database (for example TMDB) at run time:** rejected (ADR-0001: no third parties at run time).

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | New ADR implementing OD-01. | OD-01, OD-03 |
| 2026-12-07 | §4 aligned with PRD US-63 and UX §4.17: the Settings entry is "Content languages"; review groups are "Your languages / Not sure / Other languages" (was "Languages" and "Shown / Hidden / Not sure"). | AM-19; 07 §14 item 6 |
| 2026-12-08 | §7: the normaliser moves from `core/search/normalise.ts` to `core/domain/text/normalise.ts`. The classifier in `core/domain/language/` calls it, and `domain` may import nothing outside itself; `core/search` imports it from `core/domain`. No dependency-cruiser exception is added. The function, its rules and its name (`normaliseText`) don't change. | AM-21; TL ruling on the BE-1/BE-2 review of PR #13 (nit 8); 03 §3.1 rule 1 |
| 2026-12-25 | §1: version 2 of the rules for a category's name: more ways to write a code, two codes at once, a fifth rule for a name wholly in Arabic letters; films and series named in Arabic are Arabic too, whatever their country; no list waits for the rules more than 3 s. 396 of 416 categories had stayed "not sure" on the owner's device. §2: a language never hides a favourite or what has been begun. | AM-48; `CORE-18c` |
| 2026-12-25 | §1: a category's name is also read for its theme, its years and its countries, by the table of ADR-0024 §3, in the same place and kept with the tags. The tags and the visibility rule don't change. | AM-54; `US-72` PR 2a |
| 2026-12-25 | §1: version 3 of the rules for a category's name: a denied marker gives no tag, and four words more for several languages. Items' names and titles are read as before. | AM-58; `US-72` PR 2c |
| 2026-12-25 | §1: version 4 of the rules for a category's name: MULTISUB and MULTI-SUBS say several languages, as MULTISUBS. A denied marker beside another language: the name keeps the `ar` of its letters. | AM-67; `US-72` PR 2d |
