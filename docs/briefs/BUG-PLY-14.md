# BUG-PLY-14: on a phone, the live bottom row whole, and the account that plays readable

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch, round 14 (the Fold 4 first, OD-14), before the owner's test |
| Priority, size | M; S |
| Lane, author | L6 Features; FE-2 |
| Reviewer | A different agent; the PO for the open points (§11) |
| Design PR first? | no |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-22 |
| Status | In review (PR #64) |

## 1. Goal
Two layout defects of the player on touch, found by the review of US-67b (#57). At 412 px in French, once **Last channel** shows, the live bottom row is wider than the screen and Full screen is cut by its edge (x 399 to 447). And with several saved accounts, the title and the live banner cut the account's name, just when grouped Live TV zaps from one account to another.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-22)
1. Every control of the live bottom row is whole, on screen and at least 44 px (05 §5.8) at 344, 360, 412, 700, 882 (882×344, the folded phone sideways) and 884 px wide, in English and French, with and without Last channel, with every other optional control on screen (List, Audio, Subtitles, ⋯ More with Other sources). Full screen and the channel buttons stay on the row.
2. On touch the channel's name may be cut with an ellipsis; the account that plays stays readable, in the title and in the banner.
3. Layout tests in Chromium that fail on `main`. TV and the desktop unchanged.
4. Films and series looked at in the player at 344 and 412 px (Previous and Next film, Next episode, resume): fixed only if a control is cut.

## 3. Contracts and types
None changed. No new string.

## 4. Doc sections that apply
- 05 §4.11.4 (phone player), §4.11.3 (the banner), §4.11.8 (Previous and Next film lose their words when short of room), §2.10 (icon-only buttons are allowed in the player), §3.1 (phone upright: under 600 px), §5.8.
- **Updated here:** 05 §4.11.3 (a few words) and §4.11.4 (one bullet, two sentences), as 05 didn't say what gives way.

## 5. What was decided
- **Last channel gives way.** On a phone upright it keeps its arrow and loses its word; its accessible name still says "Last channel: ‹channel›". It is what `main` did under 380 px, and what Previous and Next film do. The row with the word needs 463 px in French and about 438 in English, so the rule follows the phone's breakpoint (under 600 px) rather than a width of its own.
- **On touch the account doesn't shrink; the name does.** From 600 px both stay on one line, "Channel · Account". On a phone upright the account has a line of its own under the name, in the secondary size and without the dot, in the title and in the banner. In the banner "Starting…" and the clock share that line when they fit.
- The chips under the top bar move down by the title's second line.
- With one saved account nothing changes but Last channel's word.
- On the row there is no Audio, Subtitles or ⋯ More on touch: they are in the top bar, checked too.

## 6. Files and lane
- `packages/ui/src/features/player/`: `player.module.css`, `sources.module.css`, `controls.tsx`, `player-screen.tsx` (`data-source` on the player), `sources.tsx` (`useSourceName`), `banner.tsx` (comment); new `player-live-layout.browser.test.tsx`.
- `docs/05-ux-design.md` (§4 above).
- **Not touched** (US-67b's): `guide-model.ts`, `guide.tsx`, `types.ts`, `player-model.ts`.

## 7. Dependencies
US-22 (Last channel), US-65 (the source line), US-67b (#57, zapping across accounts; not needed to merge this).

## 8. Test plan
- **Chromium (`ui-layout`), `player-live-layout.browser.test.tsx`, 32 tests, 19 of them fail on `main`:** the row at the six widths, in both languages, with and without Last channel, and under a failure's and a stopped channel's panel; the account whole in the title and the banner with a long channel name, while the channel starts, on a film; the chip clear of the title; one saved account; TV at 1920×1080 and the desktop at 1366×768.
- The player's other layout and component tests stay green.
- **Owner (staging, the Fold 4, French, two accounts or more):** Live TV under All accounts, open a channel, zap to another account's: folded, the banner and the title name the account in full; all five buttons of the bottom row show, Full screen too.

## 9. Budgets
CSS only, but for one attribute and one small hook in the player's lazy chunk. Numbers in the PR.

## 10. Privacy and safety notes
None: no data, URL or log. Placeholders in the tests.

## 11. Out of scope, open points
- **PO:** ◄ alone beside ▲ ▼ may read as a fourth direction or as Back. Should Last channel have an icon of its own on the phone? The icon set (05 §2.10) has none that fits.
- **PO:** at 344 px an account of 13 letters or more sends the banner's clock to a third line. Should the phone's banner keep the clock at all (05 §4.11.4's wireframe draws none; US-23 AC1 asks for the time)?
- **Seen, not cut, not changed:** an episode's seek row at 344 and 412 px puts Full screen on a line of its own beside or under "Épisode suivant". Whole and big enough, but at 412 px it touches the button above it. An icon-only Next episode on the phone would fix it (PO).
- **TV and the desktop** keep the shared shrinking: a very long channel name can still cut the account there.
