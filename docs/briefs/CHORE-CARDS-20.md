# CHORE-CARDS-20: What is left before a screen shows the cards

| | |
|---|---|
| Release / milestone | v0.2, before `US-71` b |
| Priority, size, lane | S; S; L7 Playback, PLT, with listed edits in L3 (`core/app/sources/cards`, `core/app/library`) and L6 (`ui/features/player`). Reviewer: a different agent. No design PR |
| Written, status | PLT for the orchestrator, 2026-12-25. In review (PR #182) |

Five points of earlier reviews, each checked on `main` first. What still holds is a commit with a test that fails without it. No contract, no dependency, no new words.
1. **A copy that played without a picture stays out when the next one stops:** already so since `CHORE-CARDS-18` (`failedHere`). Nothing to change.
2. **A copy begun in an earlier session counts as played:** already so since `CHORE-CARDS-18` (`isBegun`), the wiring in `apps/web` included. Nothing to change.
3. **Next film, then Previous film within 400 ms:** the copy picked by hand comes back since `CORE-20`'s PR 4. Two things didn't: the failure's offers with Other sources…, and the account's next copy when it began to play meanwhile, which stayed under "Starting…".
4. **A copy chosen in another account that fails before its first picture:** the panel's account, date and Replace details are that one's since `CHORE-CARDS-18`. Its file format wasn't: "This video is MP4" was said of the film on screen while the copy that failed was an MKV.
5. **A title doesn't become visible because an account went away** (ADR-0020 §10.3, AM-63). The mark was lost when the account that said it was removed, and when the player's record replaced a marked one. Now a record keeps its mark, and one judged adult by another account's record gets the mark itself, its date unchanged.
