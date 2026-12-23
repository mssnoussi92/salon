# US-14b: holding a key goes fast through long lists on the TV

| | |
|---|---|
| Release / milestone | v0.2, `NAV-06` lite (07 §5 row 18); the new look's TV before it is tested |
| Priority, size | S; S |
| Lane, author | L5 Shell, focus, design system; FE-1. `features/{browse,series-detail}` are lent by L6 (small edits) |
| Reviewer | A different agent; the TL for the virtualiser (its `DESIGN.md` §17) |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-23 |
| Status | In review (PR #110) |

## 1. Goal
2,000 films or 2,000 channels must be crossed with the remote without tiring the thumb, and without ever losing one's place. Until now a held key moved one row for each repeat the remote sent: too slow with one remote, too fast with another, and on a slow TV the repeats queued up, so the focus went on long after the key was let go.

## 2. Acceptance criteria
- **US-14 AC2** (PRD): "Given a grid of more than 100 items, when I hold Down, then the focus speeds up: one row per repeat at first, then one screen per repeat after 2 s. When I let go, the focus stops within 100 ms and doesn't overshoot."
- From the orchestrator's task (2026-12-23):
  1. One rhythm, its numbers in one place, a function of time and not of the number of events: a remote that repeats 20 times a second and one that sends no repeat at all go as fast.
  2. No event left in the queue is played after the key-up, late frames included.
  3. The first and the last row; Up as well as Down; another key, a dialog or a refresh in the middle.
  4. No picture is asked for while it lasts; the pill says "412 of 2,000"; the pictures come once the focus rests. No empty tile without its title.
  5. Channel lists of 2,000 rows and a series' episodes too. Lists of 100 items or fewer, and touch, don't change.

## 3. Contracts and types
No frozen contract. In `packages/ui`: `TileProps.passing?: boolean` (a tile draws its words only), `PosterCardProps.passing`, `ImagePipeline.hold(): Unsubscribe`. `VirtualProps` is unchanged: a list with a `pillText` races.

## 4. Doc sections that apply
05 §2.9 (motion), §5.3 rule 5; `packages/ui/src/virtual/DESIGN.md` §5 to §10; `packages/focus/DESIGN.md` §13. **Updated here:** 05 §5.3 rule 5 and the line of §4.7; PRD US-14 AC2 (a note); `virtual/DESIGN.md` §17 (new), §2, §6, §8, §10, §16; `focus/DESIGN.md` §4.1, §13.

## 5. The rhythm, and why this one
A step every 125 ms: a row from 0.4 s, a screen from 2 s, then from 4 s the share of the list that crosses the whole of it in 7 s. `RACE`, in `virtual/race.ts`, holds every number.
- **The PRD wins over 05** (AGENTS.md), so a screen comes after 2 s and not 1.5. 05 is corrected.
- **AC2 alone takes 22 s for 2,000 films and 27 for 2,000 channels.** 05's target, about 10 s from end to end, needs a third pace. Its "five rows a step" is less than a screen of channels (10), so a slowdown there: a share of the list gives the same 10 s to both, and under 12 to any list.
- **8 steps a second:** the eye still reads the pill, and a TV has 125 ms to draw one.

## 6. What was decided
- **A repeat moves nothing.** It says that the key is still down; the steps are Salon's own, one a frame at most, and a late frame's are not made up for. Nothing is left to play at the key-up.
- **A remote with no repeats** races once it has shown that it sends key-ups; one that repeats and falls silent for a second has lost its key-up, and stops.
- **It ends** with the key-up, another key, Back, the first or last row, or the focus going elsewhere; the rest of the hold does nothing. Once the focus is out of the list its press is forgotten, because the key-up goes to whatever has the focus. It goes on through a refresh, from its film's new place.
- **What a step draws** is what it shows and no more: the window is the screen, no element comes or goes, a poster is its flat slot and its title. 100 ms after the rest: the focused row whole, the screen, then the rows beyond, two frames apart.
- **Where:** Up and Down on the TV, lists over 100 with a pill: Movies, Series, channels and their stars, the player's channels, a season of more than 100 episodes (it has a pill now).
- **Not there:** Left and Right (a row is six posters, and Home's rails are short); the laptop, whose keyboard repeats 30 times a second and which has a scrollbar; touch.

## 7. Files and lane
`packages/ui/src/virtual/`, `components/{cards,artwork,image-pipeline}`, `features/browse/browse-screen.tsx` (the poster's `passing`), `features/series-detail` (the pill). Outside the lane: `apps/web/src/diagnostics.ts` wraps the pipeline, so it passes `hold` on. The race is a lazy chunk of its own (`race-list.ts`), or the player's screen goes over its 60 KB. **Not touched:** `ui/shell` (UI-13b), but for one browser test, whose grid of 120 films is now 100 to keep one row a repeat; `packages/focus` (a comment and its design).

## 8. Dependencies
`US-11b`, `UI-04`, `CHORE-GRID-16` (#94), merged. Two leftovers of #94 are in a commit of their own.

## 9. Test plan
- **Unit (`race.test.ts`):** the rhythm with repeats every 33, 50, 110 and 200 ms and with none; crossing times; late frames and a heap of repeats; unflagged repeats, only `down`s, a lost key-up. `race-chunk.test.tsx`: one row a repeat until the race's code is here.
- **Component (`virtual-race.test.tsx`):** the place, the column, the pill; the short last row, the first row, the stars; another key, Back, a dialog, a refresh, a list that gets short; out of the list by its first row and back into it, by keys; what is rendered, held and drawn again; where nothing changes. Movies, Live TV and a season of 250 in their own tests.
- **Chromium (`grid-race.browser.test.tsx`):** 5 s of Down in 2,000 films with the real stylesheets: whole rows of titles at every step, no more tiles changed than a step shows, no poster asked for before the rest.
- **Owner (staging, the TV when chosen):** Movies and Live TV, Down held for 3 s and to the end, then Up; does it stop where the thumb says? Is the third pace too fast?

## 10. Budgets
≤ 100 ms from the key-up to rest, ≤ 1,500 elements in TV mode, first-download JS 150 KB, each lazy chunk 60 KB (the player's has 0.8 KB left on `main`, and the list is in it). Numbers in the PR.

## 11. Privacy and safety notes
None: no data, request, URL or log. Placeholders in the tests.

## 12. Out of scope, open points
- UNVERIFIED on a real TV: how each remote repeats, and one that sends a `down` and an `up` for every repeat (it isn't faster then). `RACE` is to be tuned there.
- The letter in place of the number when the order is A–Z (05 §5.3 rule 5), and an A–Z rail (`NAV-06`, Later).
- The rails of categories have no pill and don't race, however many they hold.
