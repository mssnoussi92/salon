# CHORE-SCREEN-20: The TV's long pages move without the arrows

| | |
|---|---|
| Release / milestone | v0.2, round 20 |
| Priority, size, lane | M; S; L6 Features, FE-2, with FE-1's page scroll and one base style (L5), listed in the PR. Reviewer: a different agent. No design PR |
| Written, status | FE-2 for the orchestrator, 2026-12-25. In review (PR #159) |

**Goal.** From the owner's test: their TV's own browser moves a cursor or sends touches, so no arrow reaches the page, and on the TV layout only the focus moved a page longer than the screen. Diagnostics stopped above **Test the keys**. No new dependency, no scroll container, no change of the arrows, the focus or the header.

1. **One piece of code, `ui/shell/pointer-scroll.ts`,** for every page that moves by one transform: Settings and its panes, Audio and subtitles, the licences, Diagnostics (all through `usePageReveal`), Home. A finger's drag moves the page with it (its lift is no click), the wheel by its own px, and the cursor held 0.3 s at the screen's upper or lower 5 % makes it glide, half a screen a second, until it leaves, presses or the page ends. Under a header the slide of 11 rem comes first, as with the arrows. The next arrow starts from the focus, as always, and shows it even if it has nowhere to go. Nothing moves under a dialog.
2. **Accounts and Content languages** fit the screen, their list turns by itself: the finger and the edges turn it through the wheel it already hears, a row at a time.
3. **Settings, Diagnostics section:** the row says "Open diagnostics", with what is in it. Words only.
4. **Diagnostics on TV:** **Test the keys** is on the title's line, before **Show report as text**. Not a row under the title: that would push the formats out of the one picture that has them all (`US-52b`). The formats' box takes the focus in its place, so Down shows the section whole as before.

## What the lists and walls need for the same (`UI-21`)
- **A list** (`virtual/virtual-view.tsx`, transform mode) knows its offset, its length and its view: a `move(px, transition)` that clamps, writes, marks the view as moved by hand (`wheeled`) and refreshes the rows, given to `usePointerScroll({ move })`, makes it follow a finger to the px. Then `turn()` and the `list` option go, and with them the wait of Accounts, Content languages, the logs, the episodes, Live TV and the walls.
- **A rail** needs the same on the other axis: a drag sideways. A page's drag looks at the vertical move only, so the two don't meet.
- **Two on one screen** (Live TV's categories and channels): the one under the finger or the cursor moves.
