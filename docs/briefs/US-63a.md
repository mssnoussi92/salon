# US-63a: "What does your family watch?", the first-run language step (S20)

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 10) |
| Priority, size | M (**never cut**, 07 §4.6); M |
| Lane, author | L6 Features; FE-3 (round 9 assignment; 07's row says FE-2) |
| Reviewer | A different agent (FE-2, who builds US-63b on this screen, or FE-1 for the kit edits); the PO and TL for the open points |
| Design PR first? | no: a screen over CORE-18b's ContentLanguageService and UI-04's VirtualList as they are; no contract change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-12, from 07 §4.3 row 10, PRD US-63, ADR-0019 §4 and 05 §4.17; review: PO |
| Status | In review (PR #98) |

## 1. Goal
About 350 provider categories in many languages become the roughly 210 the household watches, in one press (OD-01, UX-16). After the first account is saved on a provider host with no content-language choice yet, `#/languages` shows the four switches (all on), a review list per section with its counts, and **Save and continue** focused; Back does the same. The step loads the three category lists only, never items.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 10:** "**"What does your family watch?"** (S20, first run, `#/languages`): four switches, the review list per section with counts, **Save and continue** focused, Back saves" (US-63 AC1–AC9, AC11–AC14, UX §4.17).
- **US-63 AC1:** "Given I save an account (US-04) on a provider host (scheme + host + port) that has no content-language choice yet, then "What does your family watch?" opens before Home. Given the host already has a choice (a second account, or a replacement on the same host, US-08), then the step is skipped and Home opens."
- **AC2:** "Four switches: Français, العربية, English and Subtitled (the last one in the interface language). Each language name is written in its own language and script. All four are on by default, which is the household's answer (OD-01). Each switch shows its state in words, never colour alone."
- **AC3:** pre-ticked by the classifier with no request beyond the three category lists; no signal → ticked, under **Not sure**; only other languages → unticked; adult categories never appear here (US-49).
- **AC5:** "one list per section, each with its count of ticked categories over the total, for example **Live 113/181 · Movies 61/103 · Series 40/67**. Inside a section, categories are grouped as **Your languages**, **Not sure** and **Other languages**, in the provider's order within each group. OK (TV) or a tap ticks or unticks one category, and the section count updates within 100 ms. Ticking never moves a row, so the focus stays put."
- **AC6:** "Turning a switch off unticks the categories that only it ticked; turning it on ticks them again, within 300 ms for 350 categories on the reference TV. A category I ticked or unticked by hand keeps my choice whatever the switches do, and is marked "Changed by you"."
- **AC7:** "**Save and continue** is focused when the step opens, so accepting the defaults is one press. It saves the switches and my changes, then opens Home. Back does the same: the step never blocks the way to Home, and Settings can change it later."
- **AC8, AC9, AC13, AC14:** unticked categories leave the lists and Home, nothing is deleted; choices per provider host, renumbered categories keep theirs by name; per device; rules as data, re-classified with hand choices kept (CORE-18a/18b: done; this screen reads them).
- **AC11:** "If the category lists don't load within 10 s, the step shows the switches only, with "The category lists didn't load. Your choice will apply as soon as they do." **Save and continue** still works, and the review list fills in when the lists load later."
- **AC12:** "usable within 2 s of Save when the category lists are cached, and within 5 s when they aren't" (UNVERIFIED on the TV).
- **05 §4.17:** the two panes (TV), one column (phone held upright: it scrolls as a whole, the list in its flow, the tabs and the Save bar sticky; on its side, under 500 high per 05 §3.1, the two panes, the choice pane scrolling under Save), the status line (a polite live region; a change is said for 4 s, "Français off · 61 categories unticked"), section tabs selected on focus after 350 ms, group headers not focusable and empty groups not shown, rows (☑/☐, the name in `<bdi>` up to two lines, chips, "Changed by you"), the adult line at the end of each section, the states table and the focus map (§5.4: Right → list, Up from the first row → tabs, Left or Back → the choice pane; Back there saves and opens Home).
- **The task:** reached after the current login's first save until US-04 merges, with the seam US-04 uses; keys, mouse and touch in `?ui=tv|desktop|touch`; looks finished in English and French.

## 3. Contracts and types
- **Frozen, consumed as is:** `ContentLanguageService` (`selection`, `state`, `ready()`, `reviewOf`, `setSelection`, `setShown`), `ReviewSection`, `ReviewRow`, `CatalogueService.categories` / `onRevalidated`, `ContentLanguageSelection`, `DEFAULT_CONTENT_LANGUAGES`, `isCategoryVisible`, `languageChips`, `AppContext.services`. **No contract change.**
- **New, the feature's own:** `languagesFeature(): FeatureModule` (`/languages`); `LANGUAGES_PATH`; `pathAfterAccountSaved(languages?: ContentLanguageService): Promise<string>` (the seam: `/languages` when the active host has no choice after `ready()`, else `/home`).
- **Kit (UI-02b, FE-1's, additive):** `Segment.count` also takes `{ shown, total }` ("113/181"); `SegmentedTabs.stacked` (name over count, equal parts: the phone); `CheckRow` puts chips and "Changed by you" at the row's end so two lines of name fit 05 §3.3's row, and starts an Arabic name on the interface's side like the channel rows (§7.6); `Switch` isolates a language's own name in a `<bdi>` inside its label, so العربية starts on the same side as Français instead of sitting against "On".

## 4. Doc sections that apply
05 §4.17 (S20), §3.3 (review row 72/56/44), §4.14–§4.15 (panel in place, skeleton rows), §5.2 rows 6 and 8, §5.4 (S20 rows), §7.3, §7.6; PRD US-63; ADR-0019 §4; 03 §4.10, §6.1 (the error table, US-51a); CORE-18b's brief §11.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/languages/**` (new), this brief.
- **Outside the lane, small:** `apps/web/src/app.ts` (mount the feature); `packages/ui/src/index.ts` (export line); `packages/ui/src/i18n/{en,fr}.ts` (the catalogue parts); `packages/ui/src/features/skeleton/login-model.ts` and `login.test.tsx` (the seam after the first save); `packages/ui/src/components/{choice,rows}.*` and `choice.test.tsx` (the kit edits above); `apps/web/src/app.test.ts` and `app.browser.test.ts` (a first login now passes the step: one press on **Save and continue**).

## 6. Dependencies
CORE-18b, CORE-18a, CORE-10, UI-02b, UI-04, UI-03, US-11a, US-12: merged. US-51a (merged): a section that failed with an AppError shows it through `AppErrorPanel` (the error table's words, Try again, Details); a section still not there after 10 s (AC11, no AppError) keeps the kit's `ErrorPanel` with the step's own sentence. US-04 (this round): the check card calls `pathAfterAccountSaved` after **Save account**; until then the skeleton login does. US-63b reuses the screen for `#/settings/languages`.

## 7. Test plan
- **Unit:** `pathAfterAccountSaved` (no service, null selection, a choice); the model over the real `createContentLanguageService` and a fake library and catalogue: counts, groups, switches (the status line's count), ticks and "Changed by you", the 500 ms and 10 s timers, a failed section and Try again, a list that arrives late, Save and Back.
- **Component (the DOM test project, the real shell, focus engine, kit, virtualiser):** focus on arrival, one OK opens Home with the choice stored, the focus map, select on focus after 350 ms, header rows skipped, ticking keeps the focus, Back from the list and from the choice pane, clicks and taps, French words, the empty section, a failed section in US-51a's words with Details and Try again (Right from the choice pane, Down from its tab), a refused account offering Try again alone, AC11's state with the step's own words. The login's first save opens the step only when the host has no choice.
- **Look:** Playwright on a test build against the mock provider: TV 1920×1080, desktop 1366×768 and 1024×600, touch 412×915, 360×640, 915×412, 882×300 and 640×360, English and French.
- **Layout (`ui-layout`, real Chromium):** on the phone at those sizes, Save, every switch, every tab and at least two or three rows are on screen and take a tap; another section starts at its first row; keys bring the focused control into view clear of the sticky parts. A real finger drag and a mouse wheel that start on a row (CDP input) move the column held upright (412×915, 360×640 fr, and with the closing line spilling past its slot) and the list itself on its side.

## 8. Budgets
Counts within 100 ms of a tick and re-ticks within 300 ms for 350 categories: one `reviewOf` pass per section, unchanged rows keep their objects so the list re-renders the changed tiles only. TV elements: the list is virtualised (≤ 1,500). The phone held upright renders the section's rows in the column's flow (about 10 elements a row: 181 live rows, about 1,800).

## 9. Privacy and safety notes
No credentials, hosts or URLs; category names are provider text, never logged. Rule 5: the three category lists only, no item list. No secure-context API.

## 10. Out of scope
The Settings variant and **Reset to automatic** (US-63b); the category options' "Hide this category" (US-63b/US-48); the check card and the login form (US-04, US-02); search exclusions (v0.2).

## 11. Open points
1. **PO, when changes are stored:** 05 §4.17 says the first run applies changes on Save or Back. Here a switch or tick is stored as it is made (CORE-18b writes at once), and Save records the four switches even when untouched; nothing outside the step shows before Save, and a reload mid-step keeps what was done instead of losing it. Say if the household wants it the other way.
2. **TL, desktop row height:** 05 §3.3 gives the review row 44 px on desktop, which holds one line of 24 px text; the rows are 48 so a long name keeps its two lines (§4.17).
3. UNVERIFIED: the 2 s / 5 s and 300 ms budgets on the TVs (the owner's device session); the Fold 4's sizes, folded and open, in both orientations.
4. **PO and US-04:** a reload in the middle of the step opens Home (WSK-02's start) with no choice stored, and the step comes back at the next account save on this host. Harmless with the all-on defaults; US-04's check card may want to reopen it.
