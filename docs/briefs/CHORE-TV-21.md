# CHORE-TV-21: Small things seen on the TV's rebuilt lists

| | |
|---|---|
| Release / milestone | v0.2, round 21 |
| Priority, size, lane | M; S; L5 with L6's `features/live` and `features/browse`, as `UI-21`. FE-1. Reviewer: a different agent. No design PR |
| Written, status | FE-1 for the orchestrator, 2026-12-25, from its pictures of staging (three mock accounts, French, 960 × 540). In review (PR #171) |

**Goal.** `UI-21`'s lists (then only in the household's test app or with a switch in the address; on every TV since `UI-21c`) without what is plainly wrong at first sight, before the owner looks at them on their TV. Nothing changes elsewhere.

1. **The wall's words end before the choices** (05 §3.6). Under All accounts "From" stands beside "Sort", and "2 series" and the language chip lay under it. The title gives way, never the facts nor the chips. Live TV's words already end before ⋯: a test holds it.
2. **A list that fits stands still.** Under All accounts the list's box was as tall as the old rows, without the gaps of the new ones, so five channels moved up from the fourth.
3. **The focused poster's light is behind it,** at the size of 05 §2.8, and under the wall's words. It had a poster's size, up and to the side.
4. **By hand** (`CHORE-SCREEN-20`): a finger moves the four lists to the px, a cursor held at the screen's edge glides them, each in its own column. The wheel as before. Today's lists keep the wheel only.

**Tests.** In a real Chromium: the boxes of the words and of the choices with one and with two, a short and a long account name, both directions, Latin and Arabic; the list of five and of twenty; the light's box; a finger, the wheel, the edge. UNVERIFIED on the TV.
