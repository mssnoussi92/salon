# UI-06b: Every screen finished on the Fold 4 (folded, on its side, unfolded)

| | |
|---|---|
| Release / milestone | v0.1 M6, brought forward to round 12 by OD-14 item 1 (07 §4.7 row 1, the part the Fold 4 needs) |
| Priority, size | M; M (layout fixes on the screens on main; UI-06a built the navigation) |
| Lane, author | L6 Features; FE-3, with FE-1's shell, kit and `index.html` as listed edits |
| Reviewer | A different agent: FE-1 (the kit's Button, Select, rows and dialog; `index.html`) or FE-2 (the screens) |
| Design PR first? | no: it applies 05 §3.1, §3.3, §3.5, §4.4, §4.7, §4.11.4 to what is built; no contract change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-20, from 07 §4.7 row 1, OD-14, PRD §5.3, 05 §3, §5.8 and the round's task |
| Status | In review (PR #19) |

## 1. Goal
The owner tests on the Fold 4 first (OD-14): Chrome, French, folded (about 344 × 882), on its side (882 × 344) and unfolded (884 × 1104, 1104 × 884). UI-06a gave the touch family its tab bar, rails and sheets; looking at every screen at those sizes, in English and French, showed what is still unfinished: words cut or stacked one per line, a grid of two columns where 05 draws three, sheets and dialogs that don't sit right, the player's seek bar squeezed between its times, no safe areas once the page draws edge to edge. This item fixes them. Layout only: no feature change, no gesture (US-42c).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.7 row 1 (UI-06):** "Touch layouts: phone portrait and landscape, tablet; BottomTabBar (4 tabs in v0.1), SideRail, Sheets; safe areas; targets ≥ 44 pt; S20 phone layout." (S20 is later.)
- **PRD §5.3:** Phone portrait "3 poster columns, navigation bar at the bottom"; phone landscape "Respect the safe areas on the left and right"; tablet "4–6 columns. Touch targets ≥ 44 pt."
- **05 §3.1:** browse grid "Phone portrait **3** (about 112 px at 390)", "Tablet 4–6 (auto-fill, min 140 px)", "Phone landscape 5–6"; margins "16 + safe-area insets".
- **05 §3.5:** "`viewport-fit=cover` with `env(safe-area-inset-*)` padding keeps content clear of the notch and the home indicator"; "The player always fills the viewport in landscape"; "Detail pages use the desktop two-column layout once the width is 900 or more."
- **05 §4.4 phone:** "‹ Back   Accounts   + Add". **05 §4.6, §4.7 phone:** "[ Sports ▾ ]   124 channels   ⋯", "[ Action ▾ ]   [ Sort ▾ ]   ⋯", "a 3-column grid with two title lines and the year".
- **05 §4.11.4:** "All touch targets are at least 44×44 pt; the centre buttons are 64 pt."
- **05 §7.6:** French runs about 30 % longer: labels wrap, never truncate; only provider text is cut.
- **The task:** at 344 × 882, 412 × 915, 882 × 344, 884 × 1104 and 1104 × 884, in English and French: no cut or overlapping words, no target under 44 px, no horizontal overflow, sheets that fit, the grids' columns, the player's controls in portrait and landscape, Full screen on the player's element with landscape locked where Chrome allows it (UNVERIFIED on the device); keys, mouse and touch in `?ui=tv|desktop|touch`; TV and desktop unchanged.

## 3. Contracts and types
- **Frozen, consumed as is:** `UiMode`, the focus engine, `GridLayout` (`FixedColumns`, `AutoColumns`). **No contract change.**
- **Shell (FE-1's, listed edit):** `touch-layout.ts` exports `useTouchLayout(mode)` (`'phone' | 'landscape' | 'tablet' | null`), the queries UI-06a already uses, so a screen picks its layout as the header does.
- **Kit (FE-1's, listed edits):** a poster card's title and year in one two-line flow on touch (05 §4.7's phone frame, "Title Two / 2021"); `Select`'s `labelHidden` (the value alone to the eye, "Category: …" still its name, as `Tab`'s); the ‹ Back ghost button's arrow on the page's content edge on touch; a SettingsRow's value shares the row with its label instead of squeezing it; an OrderRow's buttons are icons on touch with their hint read, not shown; a dialog's buttons take one width on the phone.
- **Screens (L6):** browse's touch grid (3 columns on the phone, min 140 on the tablet, min 112 on its side); the category Select's label hidden on the phone (Live, Movies, Series), Live's cut to one line; page tops put a long title under ‹ Back on the phone; Accounts' "Add" on the phone; detail pages on a tablet under 900; the player's safe areas, its seek row on the phone, Full screen's landscape lock.
- **`apps/web/index.html` (FE-1's, listed edit):** `viewport-fit=cover` (05 §3.5; the rest of US-17 stays US-17's).

## 4. Doc sections that apply
05 §3.1, §3.3, §3.5, §4.4, §4.6–§4.9, §4.11.4, §4.12, §5.8, §7.6, §8.2; PRD §5.3, §5.7; OD-14; UI-06a and CHORE-UI-9 briefs; packages/ui/DESIGN.md §1.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/**` (browse, live, movie-detail, series-detail, player, settings, tracks, accounts, languages, diagnostics, onboarding, home), this brief.
- **Listed edits (L5):** `packages/ui/src/shell/touch-layout.ts`, `packages/ui/src/components/{button,cards,choice,rows,overlays}.*` and a `rows-layout.browser.test.tsx`, `packages/ui/src/styles/tokens.css` (a comment), `packages/ui/DESIGN.md`, `apps/web/index.html`.
- **Must not touch:** contracts, `core/**`, docs/07.

## 6. Dependencies
UI-06a, CHORE-UI-9, CHORE-BUDGET-1: merged. Round 12's player items (controls that stay on failure, US-42c gestures, US-45b) touch the same screen: this item keeps its player edits to the stylesheet and Full screen.

## 7. Test plan
- **happy-dom (ui):** Select's hidden label (seen, named); Back's class; the Add label on the phone; Full screen locks and unlocks landscape where the API is there, and does nothing where it isn't.
- **Browser (ui-layout, Chromium, real stylesheets):** the poster grid's columns at the five sizes and 360 × 640; Movies' and Series' header at 344 × 882 and 882 × 344 with the phone's hidden category label; Settings' rows with a long French label and value at 344 px keep label and value on two lines or fewer; an OrderRow at 344 px keeps its buttons 44 px, its line wider than them and its hint unseen.
- **Look:** test build, mock provider, Playwright touch emulation (hasTouch, isMobile, the reduced Android UA) at the five sizes in English and French, every screen; TV 1920 × 1080 and desktop 1366 × 768 unchanged.
- **Device checks (owner):** the Fold 4 folded, on its side, unfolded; Full screen and the landscape lock; the insets edge to edge.

## 8. Budgets
Entry CSS ≤ 15 KB and all CSS ≤ 45 KB gzip (CHORE-BUDGET-1); first JS ≤ 150 KB: a few hundred bytes, most in lazy chunks.

## 9. Privacy and safety notes
No URL, credential or log added. Rules at risk: 8 (logical longhands, no flexbox gap, media queries lowered at build time), 6 (`screen.orientation.lock` is not a secure-context API; feature-checked), 11 (no style attribute).

## 10. Out of scope
The phone's portrait player with the title, actions and channel list under a 16:9 picture (05 §4.11.4: PLT-02 and the round's player items), gestures (US-42c), the Home Screen app's manifest and tip (US-17), S20, Search.

## 11. Open points
- UNVERIFIED on the Fold 4: its exact widths, the insets Chrome reports edge to edge, and whether it locks landscape in full screen.
- UX: "Add" / "Ajouter" as the phone's short label of Add account (05 §4.4 draws "+ Add").
- UX: on a phone's poster, a title that fills both lines now hides the year (05 §4.7's frame draws "Film… 2019"); before, the title had only what the year left beside it, about 60 px at 344. Keeping both needs the year before the title in the markup: a later change if the owner wants it.
