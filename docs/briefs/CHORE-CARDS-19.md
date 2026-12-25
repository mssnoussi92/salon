# CHORE-CARDS-19: An account that was only busy, and three missing tests

| | |
|---|---|
| Release / milestone | v0.2, round 18, after `CHORE-CARDS-18` |
| Priority, size, lane | S; S; L7 Playback, PLT, with listed edits in L5 (`ui/shell/touch`) and L2 (one test of `platform-web/db`). Reviewer: a different agent. No design PR |
| Written, status | PLT for the orchestrator, 2026-12-24. In review (PR #146) |

What the review of #143 left. Each point is a commit with a test that fails without it; no contract, no dependency, no new words.
1. **`ACCOUNT_BUSY` doesn't leave a film's or an episode's copy out until the person leaves the player:** it says nothing about the copy. The account's mark of five minutes (ADR-0020 §3.3) says when it may start by itself again. A fails, B is busy, C plays for an hour and breaks: B is tried, once, and if it is still busy the run ends. Within the five minutes B isn't asked again, nor is a busy next copy of the account that failed.
2. **Ask me still offers a copy that failed** when the next one stops (test only).
3. **Two accounts on one server** give their copies the same key: one still takes over from the other (test only).
4. **A category's choices behind ⋯ on touch** (`openChoices`, `ui/shell/touch/title-line.tsx`) say it when their chunk doesn't come, as the player's sheets do (`CHORE-SIZE-18`): the same words for 8 s, and the next tap asks again. Two taps open one sheet.
5. **"A write past the real quota"** (`platform-web/src/db/idb-db.test.ts`) reached its 15 s in 2 of 68 loaded runs. It writes 1 MB in place of 4: 45 ms in place of 144. Why it ran out of its time wasn't found: 300 repeats of the old one on busy cores, beside other files, had no step above 1.5 s. Its limit stays: if it comes back, look for a wait that is never answered (UNVERIFIED), not for a slow one.
