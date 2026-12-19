# US-63b: Settings → Content languages, and "Hide this category" in the rails

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 11) |
| Priority, size | M (**never cut**, 07 §4.6); M |
| Lane, author | L6 Features; FE-3 (round 9 assignment; 07's row says FE-2) |
| Reviewer | A different agent (FE-2, or FE-1 for the kit edit); the PO for the open points |
| Design PR first? | no: US-63a's screen in its Settings variant, over CORE-18b's service as it is; no contract change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-13, from 07 §4.3 row 11, PRD US-63 AC10 and US-48, 05 §4.12, §4.12.1, §4.16, §4.17; review: PO |
| Status | In review (PR #111) |

## 1. Goal
The household changes its content languages any time, from Settings, and sees the effect at once in the rails, the grids and Home; a category the classifier got wrong is hidden from its rail in two presses and comes back from the review list. US-63a built the first-run step; this item adds its Settings variant at `#/settings/languages`, the Settings row's summary, and the category options of Live TV, Movies and Series (US-48, folded into US-63).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 11:** "**Settings → Content languages** (`#/settings/languages`): the same screen, changes apply at once, **Reset to automatic**; the category options action "Hide / show this category" writes an override (v1 `US-48a`)".
- **US-63 AC10:** "**Settings → Content languages** is the same screen, showing the current choices. Changes apply at once, like other settings. It adds **Reset to automatic**, which removes my changes after a confirmation and keeps the switches."
- **US-48 AC1:** "On any category (TV: the options action; touch: a long press or the "⋯" button), **Hide this category** hides it from the lists, from Home and, from v0.2, from search, for this provider host. It's the same as unticking it in the review list (US-63 AC5), and it can be ticked again there." **AC2:** "After hiding, a short confirmation says where to bring it back ("Settings → Content languages")." **AC3:** "Hidden categories stay hidden after the account is replaced on the same host (US-63 AC9)."
- **US-63 AC8:** unticked categories leave the Live, Movies and Series lists and Home's rows at once; nothing is deleted (CORE-18b, CORE-11b: done; this item's changes go through the same service).
- **05 §4.17, Settings column:** header "‹ Back and the title "Content languages""; main button **Reset to automatic**, "after a confirmation (§4.16). Disabled, with the hint "Nothing to reset", when nothing was changed by hand"; changes apply "at once, like every other setting"; Back "previous screen; nothing to save"; initial focus "the first switch, **Français**"; after a confirmed reset the status line says "12 categories back to automatic", the marks go, the focus stays on the now disabled button; under the button "12 categories changed by you" (TV frame). Phone: "‹ Back at the top and **Reset to automatic** after the list".
- **05 §5.4:** "Content languages (S20, Settings) | ‹ Back · choice pane · section tabs · review list | The first switch (**Français**) | Same as the first run | Review pane → choice pane; choice pane → previous screen".
- **05 §4.16 Reset to automatic:** "Reset your category choices? The ‹12› categories you changed by hand go back to the automatic choice. The four switches stay as they are." **Cancel** (focused) · Reset.
- **05 §4.16 Category options:** "(⋯ in the toolbar, or long press on the phone) | ‹Category name› | **Hide this category** · Cancel | After hiding, the next category is selected and a toast says "Action is hidden. Settings → Content languages brings it back." (US-48 AC2)".
- **05 §4.12 Content row:** "**Content languages** ›, with a summary ("Français, العربية, English, Subtitled · 214 of 351 shown")"; phone frame: "214 of 351 categories shown".
- **05 §4.6, §4.7, §5.8:** the toolbar's **⋯ Category options**; the phone's header row "Category ▾ … ⋯"; "Long press on a card or category: Opens its ⋯ menu (always also reachable by a visible ⋯ button)". **05 §4.15.2:** "Live TV, Movies or Series with no category shown" → **Content languages** (opens S20 in Settings).
- **The task:** keys, mouse (the ⋯ button, or the context menu on a rail category) and touch (long press) in `?ui=tv|desktop|touch`; looks finished in English and French.

## 3. Contracts and types
- **Frozen, consumed as is:** `ContentLanguageService` (`selection`, `state`, `reviewOf`, `setSelection`, `setShown`, `resetToAutomatic`), `CatalogueService.categories` / `onRevalidated`, `AppContext.services`, `SettingsPages.languages` (UI-08). **No contract change.**
- **New, the features' own:** `languagesSettingsPage` (the lazy page for `SettingsPages.languages`); `createLanguagesModel(ctx, variant: 'first-run' | 'settings')` with `changed`, `reset()`, `back()`; `LiveModel` / `BrowseModel` `canHide(category)`, `hide(category)` and Browse's `openLanguages()`; `useCategoryOptions`, `CategoryOptionsButton` and `useCategoryPress` (features/languages/category-options.tsx), `hideCategory` (features/languages/hide-category.ts); Settings' `languagesSummary` store (features/settings/languages-summary.ts).
- **Kit (UI-02b, FE-1's, additive):** `SettingsRow.detail`, a second line under the label (05 §4.12 frame), readable on the TV's white focus fill.

## 4. Doc sections that apply
05 §4.12 (Content row), §4.12.1, §4.16 (Category options, Reset), §4.17 (Settings column, states, frames), §4.6, §4.7 (toolbar ⋯), §4.15.2, §5.2 rows 2, 6, 8, §5.4, §5.8; PRD US-48, US-63 AC8–AC10; ADR-0019 §4; US-63a's brief.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/{languages,settings,live,browse}/**`, `packages/ui/src/features/home/long-press.ts` (one export), this brief.
- **Outside the lane, small:** `apps/web/src/app.ts` (Settings' `languages` page; `languagesSettingsPage` reaches it through `packages/ui`'s existing `export *`); `packages/ui/src/components/rows.{tsx,module.css}` and `rows.test.tsx` (`SettingsRow.detail`).

## 6. Dependencies
US-63a, UI-08, CORE-18b, US-19, US-26, US-32, US-51a: merged. Home (US-16) and the library's rows already re-filter on `languages.state` (CORE-11b).

## 7. Test plan
- **Unit:** the model's Settings variant (changed count, reset and its status line, a failed reset); the Settings summary (names, counts, a change applies, no service, a failed list); Live and Browse `hide` (the override, the next category selected, the toast, a failed write, Favourites has none).
- **Component (real shell, focus engine, kit):** `#/settings/languages` from Settings' row: focus on Français, the title and ‹ Back (not on TV), a switch and a tick stored at once, Back from the list to the choice pane and from there to Settings, Reset disabled with its hint, the dialog with Cancel focused, Reset confirmed (marks gone, status line, focus kept), the phone's column with Reset after the list, French. Live and Movies: ⋯ in the toolbar by keys and click, right-click on a rail category, long press in the phone's category sheet, the dialog or sheet, the next category selected, the toast; no ⋯ on Favourites.
- **Look:** Playwright on a test build against the mock provider: TV 1920×1080, desktop 1366×768, touch 412×915, English and French.
- **Layout (review round 1):** a `ui-layout` browser test of the Movies and Series touch header at 412×915, 360×640, 840×1000, 915×412 and 640×360, French and English, a four-digit count, and in a wide font: the count whole, Category ▾ and Sort ▾ on one line each, ⋯ at the end of the Category ▾ line, nothing cut but the provider's category name.

## 8. Budgets
The Settings page is US-63a's lazy chunk (no new first-download code but the page loader, the summary and the category options' opener). Element count (TV): the list stays virtualised (≤ 1,500).

## 9. Privacy and safety notes
No credentials, hosts or URLs; category names are provider text, never logged. Rule 5: the summary asks for the three category lists only, never an item list. No secure-context API.

## 10. Out of scope
Adult keywords editor (US-49's open point), search exclusions (v0.2), the Accounts manager rows (US-06), export and import of the choices (v0.2).

## 11. Open points
1. **PO, "Hide / show":** a rail only lists shown categories, so its options offer **Hide this category**; showing one again is the review list's tick (US-48 AC1: "it can be ticked again there").
2. **PO, adult categories in the rails:** with **Show adult categories** on, an adult category can be hidden from its options; the review list never lists adult categories (US-49 AC4), so only **Reset to automatic** brings it back.
3. **TL, the ‹ Back on TV:** 05 §4.17's TV frame shows ‹ Back; like Settings and Audio and subtitles, the page shows it where there's a pointer or a finger (05 §5.6), and TV has its Back key.
4. UNVERIFIED: the long press and the right-click on the TVs and the Fold 4 (the owner's device session).
