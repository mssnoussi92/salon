# CHORE-PLAYER-15: the player on the phone after round 14, and small points of its reviews

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch, round 15 (the Fold 4 first, OD-14) |
| Priority, size | S; M |
| Lane, author | L5 Shell and design system, L6 `ui/features/player`; FE-1 |
| Reviewer | A different agent; the PO for §11 |
| Design PR first? | no |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-22 |
| Status | In review (PR #71) |

## 1. Goal
Finish the player on a phone held upright, which the owner tests first: a Last channel icon that can't be read as Back, every control on one line, and a live banner that doesn't jump as a channel starts. With it, the small points the reviews of #59, #64 and #65 left open: the channel list over the video when an account fails, grey words on the TV's white focus fill, and the Staging badge over titles and buttons.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-22)
1. **OD-19 (owner):** on touch, Last channel has an icon of its own, in the sprite's style, that can't be taken for Back, Refresh or Rotate; with its word where there is room. TV and the desktop keep their arrow and look as today. The spoken name stays. 05 §2.10 and §4.11.4 say which icon.
2. Under 600 px wide **Next episode** shows its icon only, with the same spoken name. Every control of the seek row is on one line, whole, at least 44 px, at 344 and 412 px in both languages, also with Previous and Next film and long times.
3. The phone's live banner keeps its clock (US-23 AC1), and the card keeps its height while a channel starts, with a long account name at 344 px too.
4. The list over the video: when every account of an entry fails, **Replace details** is about the account that failed. An account left out is asked again when the list is opened again, without a new stream and without holding the rows. A test for `railKey` (#65).
5. TV: words on the white focus fill have 4.5:1 ("On" in Content languages, "Changed by you"), fixed in the shared component, every screen that uses it looked at.
6. The Staging badge hides no title and no button on the phone (staging only; production has none).
7. The comment above `LastChannel` is true again.
8. With one saved account nothing of the several-accounts feature shows (US-69 AC8). The player's chunk grows by at most 0.5 KB.

## 3. Contracts and types
None changed. `ChannelGuide.across` (the player's own) gains `failing`, as Live TV's has. No new string.

## 4. Doc sections that apply
- 05 §2.8 (focus), §2.10 (icons), §4.11.3 (banner, the list over the video), §4.11.4 (phone player), §4.6 (accounts left out), §5.8 (touch targets).
- **Updated here:** 05 §2.8 (three words), §2.10 (the icon, the count of icons), §4.11.3 (the list), §4.11.4 (the row, the seek row, the banner, two frames).

## 5. What was decided
- **The icon:** two straight arrows one over the other, right then left: there and back again (`last-channel`). Tried beside two screens, a clock's return arrow, a loop and a U-turn: the round ones read as refresh or −10, the U-turn as Back. It isn't mirrored in a right-to-left layout.
- **Next episode** stays the kit's button; under 600 px the stylesheet gives it the round buttons' look and hides its word from the eye only.
- **The banner under 600 px.** One account: the name and the clock, and a second line that "Starting…" takes, kept while empty (the card is about 7 px taller at rest). Two or more: the name has the first line to itself; the account, "Starting…" and the clock share a line across the card. A nickname of about 15 letters is whole at 344 px while a channel starts, and any that fits the line is whole once it plays. From 600 px the row is one line, as on TV.
- **What still changes the card's height:** now and next, when the guide answers (about 0.3 s after the press). US-23 AC3 asks for no empty boxes, so their room isn't kept.
- **Asked again:** opening the list reads the last answer's missing accounts again behind the rows, and the categories' too; closing and opening while that runs doesn't start it over. When nobody answers, the rows, the categories and their lines stay.
- **The focus fill** turns the two greys inverse for everything inside it (`focus-ring.css`), so a component drawn later is right too. The older overrides in single components stay: they also dim disabled words.
- **The Staging badge on touch** is turned and sits on the end edge, in the page's 16 px margin, under the top bar's height.

## 6. Files and lane
- `packages/ui/src/features/player/`: `controls.tsx`, `player.module.css`, `banner.tsx` (comment), `guide-model.ts`, `guide.tsx`, tests. `packages/ui/src/icons/`. `packages/ui/src/styles/focus-ring.css`. `packages/ui/src/shell/shell.module.css` (the badge) and its header test. `packages/ui/src/features/errors/`: `AboutAccount` moves into `app-error-panel.tsx`, unchanged (§9). `docs/05-ux-design.md`.
- **Not touched:** contracts, `apps/web`, `server/`, the other features' folders.

## 7. Dependencies
US-22, US-36, US-65, US-67b, CHORE-LIVE-15 (#65), BUG-PLY-14 (#64). All merged.

## 8. Test plan
- **Chromium (`ui-layout`):** the seek row with Next episode at four sizes in both languages; the banner's height and clock before and while a channel starts, at six sizes, with one account, two, and a long nickname; the badge on nothing; each word of the kit's rows, tabs and selects on the TV fill at 4.5:1.
- **Component and model:** Last channel's icon by mode; an account asked again, failing again, still being read; the categories the same; the account a failure is about, and where Replace details leads; entries that join leave the focus on its entry (fails with #65's `railKey` change reverted).
- **Owner (staging, the Fold 4, French, two accounts or more):** Live TV, zap: the card doesn't jump but for the programmes; Last channel is ⇄; an episode's row is one line, folded and unfolded.

## 9. Budgets
Player chunk 56.9 of 60 KB gzip on `main`, at most +0.5 KB: 57.4 here. `AboutAccount` in a file of its own was a chunk too small to compress (482 B); beside the panel it wraps it costs less, and Live TV and Content languages lose 0.3 and 0.4 KB. First-download JS 150 KB, CSS 15 KB on entry and 45 KB in all. Numbers in the PR.

## 10. Privacy and safety notes
None: no new data, URL, host or log. Asking an account again is one list request through the same service (one category at a time); no stream. Placeholders in the tests.

## 11. Out of scope, open points
- **Seen, not changed:** on the TV fill, icons that carry a colour (the playing mark, the in-use check) have under 3:1; their words are read. UX to say whether they turn inverse too.
- Under a grouped list on touch, the categories take the list's place, so nothing says there that an account is awaited or left out (#65's review, UX).
