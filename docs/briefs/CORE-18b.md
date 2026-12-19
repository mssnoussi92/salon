# CORE-18b: `ContentLanguageService` and the one visibility function

| | |
|---|---|
| Release / milestone | v0.1 M2 (M2.1 Browse; 07 §4.3 row 6) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (FE-2, who builds S20 `US-63a/b` and `US-49` on it; or BE-2's `CORE-11b` author, who filters the library lists through it); the TL for the open points |
| Design PR first? | no: the frozen shapes (`ContentLanguageSelection`, `CategoryPref`, `SourcePrefs`, `LibraryRepository`, `CatalogueService`) fix the data; the service is L3's own |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-11, from 07 §4.3 row 6; review: TL |
| Status | In review (PR #65) |

## 1. Goal
The household's language choice decides what every list shows (OD-01). This item gives the core the **one visibility rule** (adult, override, "not sure", selection) and the main-thread service that holds its inputs for the active provider host: the four switches (`sourcePrefs.contentLanguages`), the per-category overrides (matched again by name when the panel renumbers), and "Show adult categories". The screens (S20, `US-63a/b`), the adult switch's row (`US-49`) and the library lists (`CORE-11b`) build on it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.3 row 6:** "`ContentLanguageService` and the one visibility function (adult, override, "not sure", selection); `sourcePrefs.contentLanguages`; overrides matched again by `nameSnapshot`" (OD-01, ADR-0019 §2–§3).
- **ADR-0019 §2:** "Visibility is one function, used by every list, by Home and by the search exclusions: 1. an adult category stays hidden unless "Show adult categories" is on (`PAR-02` lite); 2. otherwise a user override wins (`show` or `hide`); 3. otherwise a category with no tag is shown, and listed under "Not sure" in the review list; 4. otherwise the category is shown if its tags meet the selection: Français → `fr`; العربية → `ar` and `dub-ar`; English → `en`; Subtitled → `sub`. A category tagged only `other` is hidden."
- **ADR-0019 §3:** "The selection and the overrides are library data, keyed by `libraryKey`, so they survive account replacement on the same host"; "If a panel renumbers its categories, an override whose ID is gone is matched again by its normalised `nameSnapshot`."
- **ADR-0019 §4:** the first-run step "opens after the first successful login on a provider host that has no `contentLanguages` yet. It shows the four switches (all on by default, per the household's answer)"; "The group is the classifier's result, not the tick state, so ticking never moves a row; ticking or unticking a category writes an override"; "Reset to automatic".
- **PRD US-63** AC3 (pre-ticked by the classifier; adult categories never appear), AC5 (review list grouped **Your languages / Not sure / Other languages**, provider order within a group, counts), AC6 (a hand choice keeps its value whatever the switches do, "Changed by you"), AC8 (unticked categories leave the lists and Home; nothing is deleted), AC9 (kept per host; a renumbered category keeps its choice if its name is unchanged), AC10 (Reset to automatic keeps the switches). **UX §4.17:** "Toggling it back to the automatic value removes the mark and the override"; "All four switches off is allowed".
- **PRD US-49** AC1 (adult categories and `is_adult` items hidden by default), AC2 (**Show adult categories**, off), AC4 (never in the review list; the adult rule first). **US-16 AC5:** "Rows leave out items from categories that the language choices (US-63) or the adult rule (US-49) hide."
- **Orchestrator:** S20 isn't built yet: what is visible before the household has chosen comes from ADR-0019 §4 (all four switches on), and **the lists never come out empty because no choice exists yet**. Unit tests at or above the core floor.

## 3. Contracts and types
- **Frozen, used as is:** `ContentLanguageSelection` (`domain/language-prefs.ts`); `CategoryPref`, `SourcePrefs`, `ItemSnapshot` (`domain/library.ts`); `Category`, `LangTag`, `CatalogueKind`, `ItemKind` (`domain/catalogue.ts`); `LibraryRepository` (`data/api.ts`); `CatalogueService` (`app/catalogue.ts`); `ReadableStore`, `Clock`, `Logger` (`ports`); op `save-library`. **No contract change.**
- **New in `core/domain/language/visibility.ts` (L3, pure, exported from `@salon/core/domain`):** `DEFAULT_CONTENT_LANGUAGES` (all four on); `isCategoryVisible(category: { adult; langTags }, selection: ContentLanguageSelection | null, override: 'show' | 'hide' | undefined, showAdult: boolean): boolean` (03 §3.4.1's signature; `null` = not chosen yet = the defaults); `meetsSelection(tags, selection)`; `reviewGroup(tags): 'yours' | 'not-sure' | 'other'`; `categoryNameSnapshot(name)` (the folded words, ADR-0019 §7 steps 1–7); `matchOverrides(categories, overrides): Map<categoryId, CategoryPref>`.
- **New in `core/app/languages/` (L3, exported from `@salon/core/app`):** `createContentLanguageService({ active, library?, catalogue, clock, log, isAdult? })` returning `ContentLanguageService`: stores `selection` (null until chosen) and `state` (everything the rule reads); `ready()`; `isVisible(kind, category)`, `visibleCategories(kind, list)`, `isItemVisible(itemKind, item)`; `review(kind)` / `reviewOf(kind, list)` → `ReviewSection { rows: ReviewRow[]; shown; total; groups }`; `setSelection`, `setOverride(kind, category, 'show' | 'hide' | null)`, `setShown(kind, category, ticked)`, `setShowAdult`, `resetToAutomatic()`; `dispose()`.

## 4. Doc sections that apply
ADR-0019 §1–§4, §7; 03 §2.3 (components table), §3.4.1 (domain rules), §3.4.4 (`ContentLanguageService` sketch), §3.5 (stores), §4.10; PRD US-48, US-49, US-63, US-16 AC5; UX §4.17; CORE-08 (`setCategoryPref` with `deletedAt` = a tombstone).

## 5. Files and lane
- **May write:** `packages/core/src/domain/language/visibility.ts` (+ test), one export block in `domain/language/index.ts`; `packages/core/src/app/languages/**` (new), one export line in `packages/core/src/app/index.ts`; this brief.
- **Must not touch:** the frozen contracts; `core/data`, `platform-web`; `apps/web` and `packages/ui` (the root wires the service with the first screen that uses it, §11.1); docs/07.

## 6. Dependencies
CORE-18a (classifier, `foldWords`), CORE-08 (`salon-library`, `LibraryRepository`), CORE-10 (`CatalogueService`), CORE-11a (`SessionService.active`): merged. CORE-09a's adult keyword match isn't: the service takes it as `isAdult` (default: the panel's `is_adult` flag, `Category.adult`).

## 7. Test plan
- **Unit (Node, `core`):** the rule in ADR-0019 §2's order, every switch and tag, "not sure", `other` only, adult first; `null` selection = all four on, a mixed list never empty; the review groups; the name snapshot; matching by ID, by name when the ID is gone, never when it is present, duplicates and empty names.
- **Service, on CORE-08's in-memory library:** load per host, no step before the read, a read failure keeps the defaults; host switch (another host resets, the same host keeps); selection, override, tick (automatic removes), adult switch, reset; writes keep the other fields of `sourcePrefs` (`sort`); a failed write puts the old value back; renumbered categories; item snapshots (`categoryIds`, `langTags`, `adult`); no library (page session); validation.
- **Device checks:** none; the owner sees the effect once the screens use it (US-19, US-26, US-32, US-63a).

## 8. Budgets
US-63 AC5/AC6: counts within 100 ms of a tick and the switches re-tick 350 categories within 300 ms on the reference TV: `reviewOf` is one pass over the list (a loose bound in the tests). A few KB in the main bundle once wired.

## 9. Privacy and safety notes
Library records hold the switches, a category ID, its folded name and a visibility: no credential, user name or URL (US-08 AC5). Logs carry codes, ops and kinds only, never a category name. No secure-context API.

## 10. Out of scope
The S20 screen and its Settings variant (`US-63a/b`); the adult switch's Settings row and the keyword list (`US-49`, `CORE-09a`); `LibraryService` and its filtered lists (`CORE-11b`); search exclusions (v0.2); wiring in `apps/web`.

## 11. Open points
1. **Seams:** the root creates the service after the CatalogueService: `createContentLanguageService({ active: session.active, library: stored?.library, catalogue, clock, log })`, and adds CORE-09a's keyword match through `isAdult`. CORE-11b's "adult switch" calls `setShowAdult`: this service is the one writer of `sourcePrefs.contentLanguages` and `showAdult`, and each write re-reads the record so a field it doesn't own (`sort`, US-26) stays.
2. **TL:** 03 §3.4.4 sketched `review()` as `{ shown, hidden, notSure }`; AM-19 (ADR-0019 §4, UX §4.17) groups by the classifier's result instead, with the tick state per row. The service follows AM-19.
3. **PO:** an item in several categories is visible when one of them is; a provider whose every category in a section is tagged only `other` shows an empty section until the household ticks some (the same as with all four switches on).
4. UNVERIFIED: the 300 ms re-tick on the reference TV (measured with US-63a).
