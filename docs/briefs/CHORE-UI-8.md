# CHORE-UI-8: Layout fixes from the round-7 click-through (header lines, Staging tag, nickname)

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 8, fixes to round 7's screens) |
| Priority, size | M; S |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | A different agent (FE-2 or FE-3); the TL for the open points |
| Design PR first? | no: fixes inside FE-1's shell and the composition root; no contract change |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-12, from the round's task (no row in 07) |
| Status | In review (PR #85) |

## 1. Goal
The orchestrator clicked through round 7's build on staging against the mock provider and found four layout faults. Fix them, look at every top-level screen in the three modes, and fix any other fault seen there. Fixes only: no new feature.

## 2. Acceptance criteria (from the task, as checks)
- **F1.** At 1366 × 768 in desktop mode the header has the same layout on Home, Live TV, Movies, Series and Settings, however the user got there (mouse, keys, reload). The cause of the difference is found and named.
- **F2.** The Staging tag ("PRÉPRODUCTION" in French) stays, small, and is never over a control: not over ‹ Back on the film and series pages, not over the player's controls, on the phone, the desktop and the TV. Small, but never under 05 §2.4's least type for a badge (13 px semibold, 20 TV px on TV), in sentence case (review of #85).
- **F3.** A mouse click on a poster in the Movies and Series grids at 1366 × 768 opens its page (checked by hand; fixed if broken).
- **F4.** The account chip follows 05 §4.4 ("Nickname + status") and PRD US-04 AC1 (the nickname is "pre-filled with the host and today's date"), and never shows the whole server address: hosts are "partly hidden on every screen: `http://pro•••:8080`" (05 P8). An account saved before the fix shows the same.
- **F5.** Screenshots of every top-level screen at 1920 × 1080 (TV), 1366 × 768 (desktop) and 412 × 915 (touch), English and French, read and fixed.

## 3. Contracts and types
- **Frozen, consumed as is:** `ActiveSession`, `HeaderAccountView`, `maskHost`, `sourceKeyOf`, `parseSourceKey`, `splitSourceKey`, `derived`. **No contract change.**
- No shell type changes: the fixes are inside `useHeaderLayout`, the shell's and the header's stylesheets, and the root's `session.ts`.

## 4. Doc sections that apply
05 P8 (hosts partly hidden), §3.1–§3.2 (layout families, the TV safe area), §4.4 (account chip), §4.8 (film page: ‹ Back at the top start); PRD US-04 AC1; UI-07 and UI-06a briefs (the header's layouts, the one-line fit); FND-07 (the Staging badge).

## 5. Files and lane
- **May write (L5):** `packages/ui/src/shell/**`, `apps/web/src/session.ts` and its tests, this brief.
- **Must not touch:** the frozen contracts, `core/**`, the features' folders, docs/07.

## 6. Dependencies
UI-07, UI-06a, WSK-02, CORE-11a: merged.

## 7. Test plan
- **Browser (real Chromium, real stylesheets, `header-layout.browser.test.tsx`):** F1, the desktop header at 1366 px with the keyboard in use keeps one line (fails before the fix), and a line too narrow for its tabs still takes two; F2, the Staging tag on a screen without the header, in the three modes: at the top edge (16 TV px down on TV), centred, inside the band above the first control, clicks going through it; both tags' computed type at least 13 px semibold (20 px on TV), not in capitals.
- **Unit (`session.test.ts`, `app.test.ts`):** F4, the default nickname with the host partly hidden; an account saved with the old default, or any nickname holding the host in any case, shows it partly hidden in the header (the whole host only: a one-label host's letters inside a word stay); nothing else of the session reaches the header.
- **Look:** a test build with the mock provider, Playwright screenshots in TV, desktop and touch, English and French; a keyboard probe of the desktop header; a mouse probe of the grids' posters (F3).
- **Device checks (owner):** the tag on the Fold 4 over the player and the film page; the chip's nickname on an account saved before the fix.

## 8. Budgets
None new: no extra layout read on a key press (the fit is still measured on render and on resize only).

## 9. Privacy and safety notes
F4 is a privacy fix (05 P8): the header no longer shows the provider's host. Nothing is logged; no stored record is rewritten (the header hides the host on display). Rules 8 and 11: logical longhands, no flexbox gap, no inline style.

## 10. Out of scope
Renaming stored nicknames; the account switcher and Accounts manager (US-06, US-07); the player's own controls (US-42's), the film and series pages' layouts (US-27, US-33).

## 11. Open points
- UNVERIFIED: the tag's size from 3 m on the TVs, and whether a TV crops the top 16 TV px (05 §3.2 wants text inside the 54 TV px safe area; there the tag would sit on the first control); the Fold 4's safe-area inset in a browser tab (zero until US-17).
- F3: not reproduced: a mouse click opens every poster tried. The orchestrator's selector most likely missed (a poster's accessible name carries its year, "Example Film One 2021", and "Example Film" also matches the rail's "FR | Example Films").
