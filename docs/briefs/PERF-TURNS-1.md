# PERF-TURNS-1: accounts that never answer don't hold up the others

| | |
|---|---|
| Release / milestone | v0.1, a follow-up of the review of PR #221 |
| Priority, size | H; M |
| Lane, author | L2 and L3; BE-1. Announced: `ui/features/home/accounts.ts` (L6) and the root pass the clock |
| Reviewer | A different agent |
| Design PR first? | no |
| Status | Merged (#226), with the three later points of its review (#242) |

## 1. Goal
The household has 22 accounts. One that answers shows its films, series and channels within a few seconds, however many others hang.

## 2. Cause
A call that got no answer kept its place until its time-out (10 s for names, 30 s for a list) and its three repeats, in each of the places where accounts wait for one another:
1. the data runtime's 4 requests, all accounts together: 4 silent servers hold them all;
2. the accounts' turns (4; Home 3), kept until the whole call ends: up to 47 s for names, 127 s for a list;
3. an entry of Movies or Series: one account after another, 3 s for each silent one;
4. an entry of Salon's list: two servers at once, 3 s for each silent one.

## 3. Checks
1. 19 of 22 silent, the two that answer last in the order: their films, series and channels are asked for within 8 s.
2. A server that answers after 20 s still joins; for a rail and an entry of Movies or Series nothing is asked twice.
3. Leaving the page ends what waits.
4. Never more than 24 requests open, 4 to one server, 4 bodies read at once.

## 4. Rules and files
The rule and its numbers: ADR-0020 §1.6 (AM-73). Code: `core/data/request-scheduler.ts`, `core/app/sources` (`turns.ts`, `limits.ts`, `pool.ts`, `lookup.ts`, `account-catalogues.ts`, `cards/entry.ts`), `core/app/salon/reading.ts`. No port and no Data API type changes.

## 5. Open points
- The comment of `RequestScheduler` in `core/ports/http.ts` still says "at most 4 requests at a time": a contract PR.
- Search asks the home server for its indexes 4 at a time (`SEARCH_LIMITS.accountsAtOnce`): one server, left as it was.
- A server that begins an answer and never ends it keeps its slot until the time-out.
- UNVERIFIED: the owner's TV and phone, the Android app's `/native/` with 24 requests open, real servers that hang.
