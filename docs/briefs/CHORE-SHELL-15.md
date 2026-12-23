# CHORE-SHELL-15: the TV header that came and went without end, and small points of round 15's reviews

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch, round 15 (before the TVs are tested, OD-14) |
| Priority, size | M (item 1), S; M |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | A different agent; the TL for §5's Back rule |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-22 |
| Status | In review (PR #77) |

## 1. Goal
On TV the header left and came back in every frame while the focus stood on the second row of a poster grid. It must move once per change of place, never by itself. With it, three small points: the last minute of an account said "0 s", the player's films of another account had no tests, and Movies and Series didn't say whose they are when one account is left under All accounts.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-22)
1. "On TV at 1920x1080 with the focus on the second row of the Movies grid", the header's state doesn't change while the focus is still: 0 changes, counted by a browser test, in Movies, Series, Live TV, Favourites and Home, going down and up, at 1920x1080 and 1280x720, held keys included. "Fix the cause with a rule that cannot oscillate, not with a timer that hides it."
2. "In an account's last minute the banner and the chip say "0 s" (US-69a): say "less than a minute" / « moins d'une minute » in both languages."
3. Next and Previous film for a film of another account: the list the player reads is filtered with that server's content-language choices. Tests: the next film or episode of another account starts at that server's own resume point.
4. "Under All accounts with a single account taking part, Live TV names it and Movies and Series don't: do the same in the three."
5. With one saved account nothing on screen changes (US-69 AC8).

## 3. Contracts and types
No contract type changes. The browse feature's own `BrowseDeps` gains an optional `view` (the account chooser's). New strings: `header.expiry.last`, `header.expiry.last.short`, in both languages.

## 4. Doc sections that apply
- 05 §3.2 (the header's slide), §4.4 and §4.5 (chip, banners), §4.6 and §4.7 ("From “‹nickname›”"), §7.6 (countdowns); ADR-0020 §9.6, §12; ADR-0019 §3.
- **Updated here:** 05 §4.4, §4.7, §7.6 (§3.2 is the new look's since #79: its top line stays, and today's header slides until `UI-13b`); `packages/ui/src/virtual/DESIGN.md` §8, §11, §16; `packages/ui/DESIGN.md` §2.

## 5. What was decided
- **The cause.** The grid is 712 px tall under the header and the second row ends at 730, so the list moves by 18 px. "Moved" sent the header away, the list grew by 176 px, the row fitted without moving, the list went back to 0, and "not moved" brought the header back.
- **The rule** (`virtual-view.tsx`, `checkScrolled`): the header leaves when the list moves off its first line; it comes back only when the **focus** is on the first line again, or when a move that follows no item (the wheel, a list that got shorter) ends at the top. **A new height of the list never brings it back.** With the focus still, the state can change once at most, so it can't oscillate.
- **What follows from it.** Going up, the header comes back with the first line, also in the channel lists, where it came back a few rows earlier. **Back** goes to the top first whenever the header is away, on the second row too, where it sometimes left the screen. The wheel no longer jumps back to the focused row when the header leaves.
- **Back after the wheel or a finger, the focus still on the first item** (review of #77): the engine reveals nothing for a focus that doesn't move, so every Back was swallowed and the screen never closed. The list now goes to its top itself: the first Back goes to the top, the second leaves (US-12 AC5), on every device.
- **The last minute** is in words everywhere but the strip of a phone or a narrow window: beside "Tous", ⚙ and the section's name, "moins d’une minute" cuts the view's name at 412 px and pushes it under 44 px at 344. That chip says "< 1 min"; the banner under it has the words.
- **Item 3's code was on `main`** already: since US-69b part 2 (#76) the page of another server's account gets that server's choices with its library (`shell/account-page.tsx`), and the player is such a page. Only its tests were missing.

## 6. Files and lane
- `packages/ui/src/virtual/`, `packages/ui/src/shell/header/`, `packages/ui/src/shell/types.ts` (a comment).
- **Other lanes, announced in the PR:** `features/accounts` and `features/handoff` (one argument each), `features/browse` (the line; US-29b part 3 works there too), `features/player` (tests only), `apps/web/src/app.ts` (one more dependency per section).
- **Not touched:** contracts, `server/`, the look of the header (the new look makes it one fixed line).

## 7. Dependencies
US-69a, US-69b (#69, #76), US-69c (#75), US-70. All merged.

## 8. Test plan
- **Chromium (`ui-layout`), `header-slide.browser.test.tsx`:** the real shell, screens and stylesheets; every change of the header's state counted, per key at most 1 and 0 while still, in the five screens at both sizes, keys held, the wheel, Back after the wheel. On the old code 19 of its first 22 tests fail.
- **Chromium, `header-layout.browser.test.tsx`:** the strip with the last minute's chip at every width, both languages.
- **Component:** the list growing under a still focus, Back (after the wheel too, in both scroll models), the wheel, a shorter list; the last minute's words in the chip and the banner; another account's next film, own category and next episode (3 of the 4 tests fail when the page keeps the account in use's library and choices); the line in Movies and Series in every layout.
- **Owner (staging, the TVs when chosen):** Movies, down to the second row and wait: the header stays away. Up: it comes back.

## 9. Budgets
First-download JS 150 KB (147.0 on `main`), entry CSS 15 KB, lazy chunks 60 KB each. Numbers in the PR.

## 10. Privacy and safety notes
None: no new data, request, URL or log. Placeholders in the tests.

## 11. Out of scope, open points
- UNVERIFIED on the real TVs, and the Magic Remote's wheel with the header's slide.
- The one fixed header line of the new look makes the slide, and this rule's header part, unneeded; the list's rule stays right.
