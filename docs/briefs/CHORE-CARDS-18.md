# CHORE-CARDS-18: What the reviews of a copy that fails left

| | |
|---|---|
| Release / milestone | v0.2, round 18, after `CORE-20` and before `US-71` (whose screens note a card) |
| Priority, size, lane | M; M; L7 Playback, PLT, with listed edits in L3 (`core/app/errors`) and L6 (`ui/features/{player,errors}`). Reviewer: a different agent. No design PR |
| Written, status | PLT for the orchestrator, 2026-12-24. In review (PR #143) |

**Goal.** Five points from the reviews of #127, #134 and #138. What Salon starts by itself comes to an end, the title keeps to the copy that really played, and the failure's panel says what happened and to which account. With one saved account nothing changes.

## Acceptance criteria (each has a test that fails without its fix)
1. **By itself, a film's or an episode's copy that failed isn't started again** until the person leaves the player, whichever account it is in and whether or not it had shown a picture. So two copies that both stop can't follow each other without end. A copy the person chooses, and Try again, always start. When none is left, the panel says so as today, and an account whose copies are all left out is named in "Also tried".
   - Ask me offers what it did: nothing starts by itself there.
   - A failure of the device's own network doesn't count: it says nothing about the copy.
   - A channel isn't concerned: an evening of zapping stays in the player, and a channel's source comes back.
2. **A copy begun in an earlier session counts as played** (`cards.choice(card).begun`): when it doesn't start and the next copy fails too, it keeps its place. The minute goes on in its record, and the title opens it the next time.
3. **Sound without a picture** says so, in plain words, in place of "This video is MP4, which this device can't play". The actions stay. No codec is named: the player isn't told it. Three lines at most on a phone (344 px) and on the TV, in French.
4. **The account on the panel is the one that failed**, for a channel too: its status, its expiry date, Replace details. (Films and episodes: done by #134.)
5. **Two cases only read in the code have their test:** an Ask me run whose offers are only in other accounts keeps the second try of a start that hangs; the end screen's offer goes while a dialog is open, and the panel takes the focus once it closes.

## Files
`core/app/playback/{other-sources,classify,types}`, `core/app/errors/table`, `platform-web/engines/html5-engine` (one field), `ui/features/{player,errors}`, `apps/web/src/other-sources-parts.ts`; cards' and playback's DESIGN.md, ADR-0020 §3, 05 §4.11.7 and §4.14.2, `CORE-20`'s brief. Not touched: contracts, `core/app/smart`, `core/capabilities`, `ui/features/diagnostics`, 07, the decisions log.

## Out of scope
Naming the codec; learning which copies a device plays; a card on a screen (`US-71`).
