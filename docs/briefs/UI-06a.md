# UI-06a: Touch layouts for the screens on main (phone, Fold, tablet)

| | |
|---|---|
| Release / milestone | v0.1 M6, started in M2 (07 §4.7 row 1, first part of UI-06) |
| Priority, size | M; L (this part: the screens of round 7) |
| Lane, author | L6 Features; FE-3, with the shell and kit parts of L5 (FE-1) as listed edits |
| Reviewer | A different agent: FE-1 (the shell, the header, the kit's Sheet and OptionsMenu, the tokens) or FE-2 (the screens' touch layouts); UX approves the tokens |
| Design PR first? | no: it implements 05 §3.1, §3.5, §5.8, §8.2 on the shell and kit as they are; no contract change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-11, from 07 §4.7 row 1, PRD §5.3, §5.7, 05 §3.1–§3.5, §5.8, §8.2 and the round's task; review: PO |
| Status | In review (PR #79) |

## 1. Goal
The owner tests on a Samsung Fold 4 (Chrome, touch) first. Today every touch screen carries the desktop's idea of a header (a strip and a row of five tabs at the top) and the menus open in three different ways. This item gives the touch family the navigation 05 designs (a bottom tab bar on a phone held upright, a side rail on its side and on a tablet), one kind of Sheet for every menu, safe areas and 44 pt targets, and fixes two faults the round's reviewers found: the desktop header overlaps itself in a narrow window, and a Sheet's first focus goes to ✕ instead of the chosen item. TV mode and the desktop keyboard don't change otherwise.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.7 row 1 (UI-06):** "Touch layouts: phone portrait and landscape, tablet; BottomTabBar (4 tabs in v0.1), SideRail, Sheets; safe areas; targets ≥ 44 pt; S20 phone layout." (S20 is later: not built yet.)
- **PRD §5.3:** Tablet "Touch, width 600–1023 … 4–6 columns. Touch targets ≥ 44 pt." Phone portrait "Touch, width < 600 … 3 poster columns, navigation bar at the bottom." Phone landscape "Touch, height < 500 … side navigation for browsing. Respect the safe areas on the left and right."
- **PRD §5.7 Phone:** "input fields ≥ 16 px … body text ≥ 15 px … touch targets ≥ 44×44 pt, at least 8 pt apart."
- **05 §3.1:** Tablet "Side rail, 80 px, icons + labels"; Phone portrait "Bottom tab bar, 56 px + home-indicator inset", margins "16 + safe-area insets"; Phone landscape "Side rail, 64 px, icons only with accessible names", margins "16 + left/right safe-area insets".
- **05 §3.5:** "`viewport-fit=cover` with `env(safe-area-inset-*)` padding keeps content clear of the notch and the home indicator" (the meta tag is US-17's); "Phone landscape (height < 500): a 64 px icon side rail on the inline-start side, plus the safe-area inset on the notch side"; "Tablet: an 80 px side rail with icons and labels in both orientations. Detail pages use the desktop two-column layout once the width is 900 or more."
- **05 §8.2:** "`BottomTabBar` Phone portrait: 4 tabs in v0.1 (Home, Live, Movies, Series) … icon + label, 56 px + inset"; "`SideRail` Phone landscape (icons), tablet (icons + labels) 64 / 80 px"; "`Select` / `OptionsMenu` … Popover on TV and desktop, `Sheet` on phone"; "`Sheet` Phone menus and pickers: Bottom sheet, drag handle, scrim; Back/✕ closes". Wireframes §4.5–§4.7: the phone strip is "‹title› … (account) ⚙", Settings behind ⚙.
- **05 §5.8 (v0.1 rows):** tap; vertical scroll with momentum; horizontal scroll of rails snapping to card edges; long press opens a card's ⋯ menu "always also reachable by a visible ⋯ button"; the system's edge swipe back; "Page zoom is never disabled".
- **The task:** one consistent phone design (Live TV's category sheet and the header's account sheet already adapt: made consistent, not redone); the desktop header must not overlap itself below about 800 px (seen at 700); a Sheet's first focus is its `defaultChild` (the selected item), not ✕; every screen looked at in touch at 412×915 and 840×900 (and the desktop header at 700×800); keys, mouse and touch in `?ui=tv|desktop|touch`; TV and desktop otherwise unchanged.

## 3. Contracts and types
- **Frozen, consumed as is:** `UiMode`, `AppContext`, `Overlays.openDialog`, the focus engine. **No contract change.**
- **Shell (FE-1's, listed edits):** `src/shell/touch-layout.ts`: `useHeaderLayout(mode, frame)` gives `HeaderLayout = 'tv' | 'desktop' | 'narrow' | 'phone' | 'landscape' | 'tablet'` (TV two lines; desktop one line from 1,024 px while it holds, measured; `narrow` two lines otherwise; touch: the strip plus a bottom bar or a side rail), and `useMediaQuery(query, fallback)` with `TABLET_QUERY` for the screens (one hook in place of six copies). `headerShows(section, layout)`: no header on Settings on touch (its own ‹ Back page, 05 §4.12 phone). The screen box gains `--nav-block-end-size` and `--nav-inline-start-size`; `engineFocusKeeper.enter` leaves a dialog's focus where its trap's entry rule put it.
- **Kit (FE-1's, listed edits):** `Sheet` (drag down to close, a tap on its scrim closes it as Back does, safe-area inset), `OptionsMenu`'s `sheet` (the same menu in a Sheet on touch), `Tab`'s `labelHidden`.
- **Screens (L6):** Sort, the Settings menus and the player's track menus pass `sheet` on touch; the films' and series' toolbar takes one line on touch from 600 px wide.
- **Tokens (UX approves):** `--viewport-block-size` (100vh, or 100dvh where supported), `--safe-area-top|bottom|start|end`.

## 4. Doc sections that apply
05 §2.8, §3.1, §3.3, §3.5, §4.5–§4.9 (phone wireframes), §4.12, §5.4, §5.8, §7.6, §8.2; PRD §5.3, §5.7; packages/ui/DESIGN.md §1–§2; UI-07, US-15 briefs.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/{home,live,browse,movie-detail,series-detail,settings,tracks,player}/**`, this brief.
- **Listed edits outside the lane (L5):** `packages/ui/src/shell/{header/**,shell-view.tsx,shell.module.css,focus-keeper.ts,touch-layout.ts,types.ts}` (types.ts: doc comments only), `packages/ui/src/components/{overlays,choice}.*`, `packages/ui/src/styles/tokens.css`, `packages/ui/DESIGN.md`.
- **Must not touch:** contracts, `core/**`, docs/07, `apps/web/index.html` (`viewport-fit=cover` is US-17's).

## 6. Dependencies
UI-07, US-15, UI-08, US-16, US-19, US-26, US-27, US-32, US-33, US-44a, US-44b: merged. US-17 (Home Screen app) adds `viewport-fit=cover`; until then the insets are 0 in a browser tab. US-40, US-48 (⋯ menus): not built, so a long press has nothing to open yet.

## 7. Test plan
- **Component (happy-dom, real shell and engine, the window's size stubbed):** the bottom bar's four tabs and ⚙ in the strip; a rotation moving the tabs; the rail's hidden labels; the narrow desktop header's two lines, and the one line giving way when its words overflow it; TV unchanged; a Sheet's first focus on its `defaultChild` (the reported fault); drag down closes a Sheet, a short drag doesn't, a flick does, a press on ✕ stays the ✕'s; Sort, the Settings menus and the player's track menus open in a Sheet on touch; Settings on touch without the header; a desktop window of a phone's width with a long nickname: no clock, the chip its icon.
- **Layout (a real Chromium with the real stylesheets, the `ui-layout` Vitest project; added in review):** the narrow desktop header from 1,023 down to 360 px with Staging, the expiry chip and a long nickname: the strip on one line, the header within the 7.5 rem the shell keeps, and a tap at the top of the screen's first button reaching it, not a tab.
- **Look:** test build, mock provider, Playwright screenshots: touch 412×915, 840×900, 915×412; desktop 700×800 and 1366×768; TV 1920×1080; a script lists targets under 44 px.
- **Device checks (owner):** the Fold 4 folded, unfolded and on its side; the laptop in a narrow window.

## 8. Budgets
First JS ≤ 150 KB gzip: the header and kit grow by a few hundred bytes. No layout read on a key press; the drag writes one transform per pointer move.

## 9. Privacy and safety notes
No URL, credential or log added. Rules at risk: 8 (no `inset-*`, no flexbox gap, logical longhands; `dvh` only behind `@supports`), 11 (transforms through the CSSOM, no style attribute).

## 10. Out of scope
S20 (US-63), the Home Screen app and `viewport-fit=cover` (US-17), the iPhone player (PLT-02), ⋯ menus and their long press (US-40, US-48), the player's gestures (Later), Search.

## 11. Open points
- UX: the touch strip names the section ("Live TV") as 05's wireframes do; Home shows the wordmark.
- UNVERIFIED: the Fold 4's widths (folded about 412, unfolded about 840) and whether Chrome there reports `(pointer: coarse)` unfolded; the insets on a notched iPhone (US-17).
