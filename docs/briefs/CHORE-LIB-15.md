# CHORE-LIB-15: the open points of the library across the accounts

| | |
|---|---|
| Release / milestone | v0.1, round 15, a follow-up of its technical part: before US-69b and US-69c use it |
| Priority, size | M; S |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent |
| Design PR first? | no |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-22, from the reviews of PR #58 (`CORE-11c`) and PR #56 (`CORE-19f`) |
| Status | In review (PR #NN) |

## 1. Goal
Close what the reviewers of `CORE-11c` and `CORE-19f` found, before a screen uses either: a card removed from Continue watching that comes back, a star that shows only after a reload, and healthy accounts left out when two rails are read at once. **No screen; nothing a person sees changes**, except in grouped Live TV: a star that the player puts in another server's library now shows there at once.

## 2. Acceptance criteria (checks)
1. **Removals and stars across libraries** (#58, re-review). Each order ends with what is stored, in memory too, and the removed card never comes back, not even for a moment:
   - a slow save of a film's position, a star (of another film, or of the same one, or two stars), the removal of that film: gone;
   - the save, then a removal that fails with `STORAGE_FULL`: the position saved meanwhile, not the older one;
   - a star taken off here while another service puts it on: what was stored last.
2. **Favourites of the grouped lists follow what is stored** (#56, suggestion 5; #58, suggestion 5): a channel, a film and a series starred, then cleared, in another account's library by another service: `starred`, `favourites()` and `onChanged` say it at once, for that kind only, with no library read again.
3. **One set of turns** (#56, suggestion 1): with 7 and 9 accounts, the live rail still being read and the film and series rails asked for: no account left out, no request aborted.
4. **Two generalised lines covered** (#56, suggestion 2): `hide` on a film category its panel renumbered moves the choice stored under its old ID; `service.favourites[kind].subscribe` (check 2, for a film and a series).

Every check failed on `main` before the change, except 4: the lines were right, so each was checked by putting `'live'` in place of the kind.

## 3. Contracts and types
- **Frozen, used as is:** `LibraryRepository`, `Favourite`, `Progress`. **No contract change.**
- **L3's own, changed:**
  - `LibraryServiceDeps.onStored` now gives a service everything stored in its library, **its own writes included**. While the service writes a record, its memory keeps what was asked there last; what is stored of that record meanwhile waits, and the last of it shows when the last of those writes ends. The app's own service has no `onStored` and behaves as before.
  - `GroupedListsDeps.records` also needs `onStored` (`LibraryStore`, which the root passes already).
  - `GroupedListsDeps.turns` (new, required) and `createAccountTurns(accounts)`: the root makes one for its pool.
- **Why not the one-line fix tried in the review** (let `accounts-library.ts` hear every position): the end state is right, but the removed card comes back first in the row between the save and the removal, and stars keep the same fault. The rule is in `LibraryService` because the grouped lists' favourites need it too.
- **US-69c:** give `createGroupedTitles` the `turns` that `grouped-live-parts.ts` makes for Live TV, not new ones.

## 4. Doc sections that apply
ADR-0020 §1.4 (four lookup sessions), §4.4, §4.7, §10.2, §10.5, §11.1; ADR-0019 §3 (renumbered categories).

## 5. Files and lane
- **May write:** `packages/core/src/app/library/**`, `packages/core/src/app/sources/**`, this brief, and the open points of `CORE-11c.md`, `CORE-19d.md` and `CORE-19f.md`.
- **Outside the lane:** `apps/web/src/grouped-live-parts.ts`, the line that makes the turns.
- **Must not touch:** the frozen contracts, `packages/ui`.

## 6. Dependencies
CORE-11c, CORE-19d, CORE-19f: merged. US-69b and US-69c come after this.

## 7. Test plan
Unit (Node, `core`), over the real salon-library, runtime and pool: `accounts-library.test.ts`, `library-service.test.ts`, `grouped-live-favourites.test.ts`, `grouped-titles.test.ts`, `grouped-live.test.ts`, `turns.test.ts`. Device checks: none.

## 8. Budgets
First download: 0.2 KB more (142.0 → 142.2 of 150), all of it in `library-service.ts`. Lazy `grouped-live-parts`: 9.0 → 9.1 KB. Reads and requests: none added.

## 9. Privacy and safety notes
No new shape, log line or host. Non-negotiable 5 is unchanged: no list is read that wasn't.

## 10. Out of scope
The screens (US-69b, US-69c). The pool's own limit when the finder or `AccountCatalogues` read at the same moment (`CORE-19d` open point 6).

## 11. Open points
1. **US-69b, US-69c:** turns are now shared, so four accounts that are down and still being tried for one section keep the other sections' further accounts waiting too (the account in use never waits). A screen that aborts its reads when it is left keeps that short.
