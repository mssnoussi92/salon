# CHORE-SIZE-18: Room in the player's chunk

| | |
|---|---|
| Release / milestone | v0.2, round 18 (room for `CORE-20`, `UI-18`, `CHORE-PLAYER-16`) |
| Priority, size, lane | M; M; L6 Features, FE-3, with L1's `tools/check-budgets` listed. Reviewer: a different agent. No design PR |
| Written, status | FE-3 for the orchestrator, 2026-12-24. In review (PR #129) |

**Goal.** `player-screen` is at 59.7 of its 60 KB. What a picture doesn't need to start leaves it. Nothing changes for the household.

## What is in the chunk (main, b083b17)
Each module replaced by nothing in a real build: its own bytes, minified / gzip. The player's own file is 30.8 KB; the rest is small files it shares with other screens.

| Modules | min / gz | Modules | min / gz |
|---|---|---|---|
| `player-model` | 12,257 / 4,409 | `gestures`, `touch` | 3,036 / 1,244 |
| `guide-model`, `guide` | 20,269 / 6,691 | `zapping` | 2,442 / 799 |
| `player-screen` | 10,350 / 3,395 | `next-card`, `still-watching` | 3,383 / 1,118 |
| `controls`, `seek-bar`, `keys` | 11,523 / 3,416 | `next-episode`, `autoplay` | 3,857 / 1,281 |
| `sources`, `sources-model` | 5,980 / 1,749 | `films`, `film-steps` | 3,569 / 1,159 |
| `track-menu`, `options-menu` | 3,823 / 1,559 | `banner`, `key-hint` | 2,331 / 642 |
| `stream-link`, `open-in-app`, `external` | 4,438 / 1,247 | `auto-line`, `subtitle-files` | 1,359 / 452 |
| `more-menu`, `sheet` | 3,421 / 1,628 | shared: `virtual-view`, `rows` | 19,460 / 6,286 |

With what only they bring, a build without the channel list is 17.7 KB lighter, without the sheets 10.8 more (their triggers and the failure's offers, about 3 of it, stay), without the fingers' part 1.2, without the ends 1.1.

## The cuts, a commit each
1. **The gate.** `LAZY_PARTS` says of which screen a module is a part (`partOf`) and refuses it in that chunk too; a text that is in no file of the build fails (#122's review).
2. **The channel list** (`guide-part`): only live TV has it. It is asked for with the player's screen when a channel opens, and the screen waits for both, as for the touch stage: OK is never early. A channel's start downloads what it did; a film's never has the list. `UI-18a`'s list goes in the same part.
3. **The sheets** (`sheets-part`): what a press opens. The menus of sound and subtitles, ⋯ More, the sources, the link, another app. Loaded once the picture has played for 2 s, and at once under a failure or a stop. `UI-18` puts its three side sheets there.
4. **The fingers** (`touch`): with the screen, on touch only, so the first touch has them. After a switch of the interface mode to Touch they come with the next film (US-15 AC2).
5. **A failed stylesheet** is asked for again (`tools/retry-styles.ts`). Found by hand: Vite's loader never does, so Try again brought a screen back without its styles, and a panel's part never came.

The first four columns are from before #127 (`CORE-20`), which took the chunk to its limit; the last two are with it:

| KB | Before | List | Sheets | Fingers | `main`, b1da777 | This branch on it | Limit |
|---|---|---|---|---|---|---|---|
| `player-screen` | 59.7 | 42.2 | 37.0 | 35.7 | 60.0 | **36.1** | 60 |
| First download | 144.6 | 144.4 | 144.4 | 144.4 | 144.8 | **144.6** | 150 |
| All CSS | 41.4 | 41.9 | 41.9 | 41.9 | 41.4 | **41.9** | 45 |

**Left out: the ends** (the next one's card, "Still watching?"). Their drawings alone gave 0.7 KB in a trial build, and about 0.45 with what waits for them, less than half of 1.1. A countdown could also have run unseen, and `UI-18b` rewrites both.

**Left alone:** the key hints (64 bytes); the live banner (0.6 KB: `UI-18a` deletes it); zapping, films and their steps (woven into the model: a key needs them in the first second).

## Checks (pass or fail)
1. A press while its part loads runs once, when it is there: the last press wins (List too: no sheet opens over the channel list), Back takes it back, and another channel, film, panel or dialog drops it. A chip says "Loading…"; the controls may leave meanwhile, as at any time.
2. A part that doesn't load says so in a toast, the picture plays on, and the next press asks again. A screen whose own part doesn't come shows the shell's "This screen didn't load" with Try again.
3. A gesture works at the first touch, also in the first film after a switch from Desktop or TV to Touch.
4. Each part's figure before and after is in its commit. No limit moves, and the first download doesn't grow.

**Tests.** Unit: the parts' loader, the gate. Component: a channel, a film, one after the other while the screen loads; Touch chosen between two films; each sheet pressed before its part, twice, then Back, then a failed load. In a real browser on the test build and the mock provider, by hand: TV by keys, phone by touch, the network slowed, each panel in the first second of a film, French and English.

**Files.** `ui/features/{player,tracks,live}`, `tools/{check-budgets,retry-styles}*`, `apps/web/vite.config.ts`, 04 §1.5 (B6, B7), 05 §4.11.6 (the two new words). Not touched: contracts, `core/`, `server/`, 07, the decisions log.

## Out of scope
Another look, another limit, a library, `CORE-20`'s lines in the player.
