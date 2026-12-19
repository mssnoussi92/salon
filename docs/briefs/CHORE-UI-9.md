# CHORE-UI-9: Small fixes from round 8 (a film's end, Full screen, Play/Pause in a reopen, the gap's position, the card's sub-label, "Trier par")

| | |
|---|---|
| Release / milestone | v0.1 M2 (round 9, fixes to round 8's screens) |
| Priority, size | M; S |
| Lane, author | L6 Features; FE-2 (listed edits in the kit, L5, and in `core/app/playback`, L7) |
| Reviewer | A different agent (FE-1 or PLT); the TL for the controller's change (DESIGN.md §7.3, §10) |
| Design PR first? | no: fixes only; no contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-13, from the round's task (no row in 07) |
| Status | In review (PR #112) |

## 1. Goal
Six faults found in round 8 (the orchestrator's click-through and the agents' notes). Fix each, with a test that fails before the fix, and look at the player and Home in the three modes. Fixes only: no new feature.

## 2. Acceptance criteria (from the task, as checks)
- **F1.** A film played to its end no longer says "Playback stopped / Nothing is playing now…": its panel says **"This film has ended"** ("Ce film est terminé") with **Back** (focused: OK goes back to the film's page, where the player was opened) and **Play again** (from the start). The last episode of a series, which has no next one, says **"This episode has ended"** the same way. An episode with a next one keeps US-36's panel; a stop from elsewhere keeps "Playback stopped".
- **F2.** Full screen over the video is a control with a button's shape, as 05 §4.11.4 draws it (the ⤢ sign): a round icon button, like ‹ Close and the phone's Audio and Subtitles, named "Full screen" / "Exit full screen". On the phone it sits where 05 draws it: at the end of a film's seek row, at the end of a live channel's bottom row; on the desktop, at the end of the top bar as before. Never on TV.
- **F3.** Play/Pause pressed while a seek's reopen (BUG-SEEK-1), or the long pause's, loads the stream sets the state the reopen ends in (paused or playing); the button shows that state at once.
- **F4.** Back (or any stop) during a recovery's wait between two tries empties the position store: nothing shows the film's last position while idle, nor while the next item starts.
- **F5.** On TV, a Continue watching card's sub-label never takes more than the two lines its rail keeps for it, focused or not, in English and French: it is cut with an ellipsis.
- **F6.** The sort menu's title has its own words: "Sort by" / "Trier par"; the select keeps "Sort: …" / "Tri : …".

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController` (`togglePause()`), `PlaybackState`, `PlayerView` (the feature's own). **No contract change.**
- L7's own: `togglePause()` during a reopen's `starting` (after the item's first frame) flips the reopen's `keepPaused`; `closeGap()` resets the position store. DESIGN.md §7.3 and §10 say so.
- The kit: two icons, `fullscreen` and `fullscreen-exit`, in the sprite (05 §2.10's set plus two; the wireframes already draw ⤢).

## 4. Doc sections that apply
05 §4.11.4 (phone player: ⤢ at the end of the seek row, "Full ⤢" in the live row), §4.11.6 (player states), §4.14.1 (panel in place: the first action is focused), §4.5 and §8.1 (Continue watching card: "32 min left" or "S02E04 · 12 min left"), §2.10 (icons), §4.7 (Sort ▾); `core/app/playback/DESIGN.md` §7.1, §7.3, §10; the US-36 and BUG-SEEK-1 briefs.

## 5. Files and lane
- **L6:** `packages/ui/src/features/player/**`, `packages/ui/src/features/browse/**`, this brief.
- **Listed edits:** `packages/ui/src/icons/{names.ts,sprite.svg}` and `packages/ui/src/components/cards.module.css` (L5: the two icons, the sub-label's clamp); `packages/core/src/app/playback/{controller.ts,DESIGN.md}` and its specs (L7: F3, F4).
- **Must not touch:** the frozen contracts, docs/07.

## 6. Dependencies
US-42, US-36, BUG-SEEK-1, PLY-01b, US-40, US-26: merged.

## 7. Test plan
- **Node (core, fake clock):** F3, Play/Pause during a far seek's reopen ends paused, and again ends playing; a paused film's reopen ends playing; the long pause's reopen ends paused; live and a first start ignore it. F4, Back during a recovery wait: idle with the position at 0; a newer play() during the wait: 0 before it starts.
- **happy-dom (ui):** F1, the film's ended panel (EN, FR), Back focused and leaving, Play again from the start; the last episode's; a stop from elsewhere unchanged. F2, Full screen is an icon button with its name, at the seek row's end and the live row's end on the phone, in the top bar on the desktop, none on TV. F3, the button flips at once while buffering and the controller is asked. F6, the menu's title.
- **Browser (ui-layout, Chromium, the real stylesheets):** F5, a Continue watching card on TV with a French episode sub-label keeps it to two lines.
- **Look:** a test build with the mock provider, Playwright screenshots of the player (film, live) and Home in TV, desktop and touch.
- **Device checks (owner):** Full screen on the Fold 4 (film and channel); a film played to its end.

## 8. Budgets
None new: two sprite symbols (a few hundred bytes, the sprite is fetched once); a few lines of JS.

## 9. Privacy and safety notes
Nothing logged or stored changes. Rule 4: Play/Pause during a reopen changes no stream (the reopen's one load). Rules 8 and 11: logical longhands, no flexbox gap, no inline style.

## 10. Out of scope
US-35's autoplay card; the phone's portrait player of 05 §4.11.4 (title and actions under the video, UI-06 / PLT-02); ⋯ More and the system full screen from it; a long user pause letting its connection go (DESIGN.md §15).

## 11. Open points
- UNVERIFIED: Full screen on the Fold 4's Chrome (the Fullscreen API on the player's element), and whether 05 §2.10 should list the two new icons (UX).
- A film's end: 05 has no words for it; "This film has ended" is the task's. Back first is this brief's choice (UX to confirm).
