# US-29a: Language chips on cards, the TV focus info line and detail pages

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 18) |
| Priority, size | M (**never cut**, OD-01); S |
| Lane, author | L6 Features; FE-3 |
| Reviewer | A different agent: FE-1 (the PosterCard and LanguageChips edit) or FE-2; the PO for the open points |
| Design PR first? | no: CORE-18a's `languageChips()` and the kit's `LanguageChips` exist; this item feeds them per list and per page |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-13, from 07 §4.3 row 18, PRD US-29 AC2, AC6, 05 §4.7, §4.8, §4.9, §4.18, ADR-0019 §5; review: PO |
| Status | In review (PR #116) |

## 1. Goal
Before pressing Play, the household sees each title's languages as short words: **FR**, **AR**, **EN**, **Sub** (VOST), **Dub AR** (Doublé AR). The chips come from the item's categories (CORE-18a's classifier, cached with the categories); this item draws them on the Movies and Series grids (with what the whole category shares left off), the TV focus info line, the film page and the series page, and lets the film page say "Subtitles may not show on this device" for a subtitled film (US-44 AC9, which needs the chips).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 18:** "**Language chips** (FR, AR, EN, SUB, DUB AR) on cards and detail pages; at most two on a card; chips the whole category shares are left off its grid. **Never cut.**"
- **US-29 AC2** (amended, OD-01): "**Language chips.** Cards and detail pages show the title's languages as small text chips, in this fixed order: **FR**, **AR**, **EN**, **Sub** (subtitled), **Dub AR** (dubbed into Arabic). The chips come from the tags of the item's category (US-63's classifier), plus any marker removed from the item's own name (ADR-0019 §5). Another language gives no chip. Chips are text, never colour alone (`A11Y-05`), and have spoken names ("French", "Subtitled", "Dubbed in Arabic"). A card shows at most two chips (more become a count such as "+2"); inside a category's own grid, chips that the whole category shares are left off the cards, because the category already says it. Detail pages, the TV focus line, Home rows and search results show them all (UX §4.18)."
- **US-29 AC6:** "If this story is cut (§3.5), raw names are shown, and **the language chips stay**: they come from US-63, not from name cleaning."
- **05 §4.18 Rules:** text only on `surface-3`, the same for every language, kept on a focused card; fixed order, **Dub AR replaces AR**; cards: top-start corner, at most two, `FR` `+2`; "In a category's own grid, chips that the whole category shares are left off the cards … Home rows, Favourites and search results mix categories, so they show every chip. The TV focus info line and the detail page always show the full set"; detail pages: "all chips on one line under the meta line, before the other tags removed from the name (`MULTI`, `4K`). Those come after a gap, in tertiary text without a fill"; "The card's name includes their spoken names: "The Long Film Title, 2019, French, subtitled, 32 minutes left""; "**No chips** on live channel rows and channel tiles".
- **05 §4.18 notice (US-44 AC9):** "On the detail page of an item with a **Sub** chip, when this device's engine can't show the subtitle tracks of that container … a notice line under the action row says "Subtitles may not show on this device." with the info icon … The notice isn't focusable, and Play still works."
- **05 §4.7:** "**Focus info line (TV):** … the focused poster's full clean title, year, rating, **all its language chips** and badge."
- **The task:** computed per list once (O(1) per tile; no per-tile classification in a long grid); check the chip text renders on the Chromium 79 floor fonts; keys, mouse and touch in `?ui=tv|desktop|touch`, English and French.

## 3. Contracts and types
- **Frozen, consumed as is:** `LangTag`, `Category.langTags`, `ItemSummary.categoryIds`, `ItemSnapshot.langTags`, `LanguageChip`, `languageChips()`, `TrackService.subtitlesMayNotShow(item, tags)`. **No contract change.**
- **New, FE-3's own (`features/browse/chips.ts`):** `tagIndexOf(categories)`, `itemTags(index, categoryIds)`, `listChips(index, shared, own?) → { card(item), all(item) }` (one memo per list, keyed by the item's categories); `BrowseModel.chips`; the detail models' `chips` and `subtitleNotice` stores; `readCategories(catalogue, kind)` (`features/movie-detail/categories.ts`), now shared by ☆ Favourite and the chips.
- **Kit (UI-02b, FE-1's, listed):** `shownChips(chips)` (Dub AR replaces AR) and `LanguageChipNames` exported from `badges.tsx`; `LanguageChips.spoken` (default true) and `LanguageChips.wrap` (a card's second chip goes under the first when the corner is narrower than both, as on a phone's three columns: `VOST` `Doublé AR`); `PosterCard` says the chips' spoken names after the title and year, before the sub-label (05 §4.18's order).

## 4. Doc sections that apply
05 §2.3, §4.7, §4.8, §4.9, §4.18, §7.3; PRD US-29 AC2, AC6, US-44 AC9; ADR-0019 §5.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/{browse,movie-detail,series-detail}/**`, this brief.
- **Outside the lane, small (listed):** `packages/ui/src/components/{badges.tsx,badges.module.css,cards.tsx,cards.test.tsx}` (the kit edit above).
- **Not touched:** `core/**` (contracts, the classifier), Home (its rows already show every chip from the library records), Live TV (no chips), `apps/web`, docs/07.

## 6. Dependencies
CORE-18a (classifier, `languageChips`), CORE-18b (tags stored with the categories), US-26/US-32 (grids), US-27/US-33 (pages), US-39 (Favourites' records carry `langTags`), US-44a (`SubtitleNotice`, `subtitlesMayNotShow`): merged. **US-29b** (clean titles, cut 1) adds the markers removed from an item's own name; its seam is `listChips`' `own` tags and `itemTags`.

## 7. Test plan
- **Unit (`chips.test.ts`):** the index; union over several categories; Dub AR over AR; the shared chips left off; Favourites' own tags; one memo entry per category set; no chip for `other`.
- **Component (happy-dom, the real shell, kit and focus engine):** a category's grid draws only what differs; Favourites draws all; the TV info line draws all; the card's accessible name order; the film page's chips before `MULTI` and the badge; the notice for a subtitled MKV film; the series page's chips; French words.
- **Look:** Playwright against the mock provider, TV 1920×1080, desktop 1366×768, touch 412×915, English and French. The mock's films and series each sit in one category, so a scratch proxy (not in the repo) gave a few of them XUI `category_ids` with two or three of its categories (`[مترجم]`, `[مدبلج]`) to see `Sub`, `Dub AR` and `+2`. The chip words in Chromium 79.

## 8. Budgets
No request beyond the section's category list on a detail page (cached, background). Per list: one `Map` lookup per tile; per page: one union.

## 9. Privacy and safety notes
Tags and chip words only; no URL, no credential, no log line. CSP: no inline style.

## 10. Out of scope
Markers from an item's own name (US-29b), chips in search results (US-37, v0.2), the playability badge on grid cards and in the info line (US-28 AC1's "grid" part), `PlayContext.langHint` from a detail page (US-44), Home (already done).

## 11. Open points
- **PO:** 05 §4.9's TV frame draws the series' chips at the end of the meta line; §4.18 says "on one line under the meta line". The film page follows §4.18 (its own line, before `MULTI`, `4K` and the badge); the series page follows §4.9's frame (end of the meta line, wrapping under it when narrow), which keeps the TV header at the poster's height. One line to change either way.
- **UNVERIFIED:** the chip words on the TVs' own fonts (checked on the Chromium 79 snapshot only).
