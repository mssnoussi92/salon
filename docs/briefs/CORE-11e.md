# CORE-11e: Contract PR, the wide picture in a library record, and the channel watched last

| | |
|---|---|
| Release / milestone | The new look (07 §6.1, row 2a), beside `UI-13a`; asked for by `UI-14` §3 (J1, OD-22) |
| Priority, size | M; S |
| Lane, author | Contracts, TL (`core/domain/library.ts`); L3, BE-2 (`core/app/library`) |
| Reviewer | A different agent, for L3 and L6 (`UI-14`, `UI-16` and `UI-19` read it) |
| Design PR first? | No: one optional field and one small record |
| Brief written by, date | TL for the orchestrator, 2026-12-23 |
| Status | In review (PR #85) |

## 1. Goal
Two pieces of data the new Home needs: the address of a film's or a series' wide picture beside its poster, and the channel watched last, with its date, so that it has its place in the row "Continue" after a restart. Nothing on screen changes here: `UI-14` shows both.

## 2. Acceptance criteria (from the task)
1. `ItemSnapshot.backdrop?: string`. A record without it stays valid, nothing is migrated. It is checked as the poster's address is (an address with credentials is dropped, the log says so without it), stored and read back, and asks for no picture by itself.
2. **A write that knows no backdrop keeps the one its record has:** the player saves a position every few seconds from an item that has none, and must not wipe what the page saved.
3. The channel watched last: its server (`LibraryKey`), `ItemKey`, snapshot and epoch ms. **One record per device.** After a restart it is there, with its date.
4. Written once a channel **has played 60 s**, not at a step of a zap. Never a progress record (US-40 AC5).
5. Gone with its account (the last saved account of its server deleted, replaced by another server without its library, Remove all accounts), with Clear watch progress and with Reset app.
6. Hidden, as the other rows are (US-16 AC4, AC5; US-69 AC3): its category hidden or its language off; adult while adult categories are hidden; its server not one of those shown.
7. No port changes, and no change on any screen.

## 3. Contracts and types
**Proposed in this PR,** in `core/domain/library.ts`; everything else there is frozen and unchanged:
```ts
interface ItemSnapshot { /* … */ readonly backdrop?: string }
interface LastChannel extends LibrarySnapshot { readonly kind: 'live'; readonly watchedAt: number }
```
**L3's own,** what the screens read (null: nothing to show):
```ts
LibraryService.lastChannel: ReadableStore<LastChannel | null>                // the account in use
AccountsLibrary.lastChannel: ReadableStore<OnAccount<LastChannel> | null>    // All accounts
SnapshotExtras.backdrop?: string                                             // for UI-16's favourites
```
**Stored** as a device `Setting` in `salon-library`, so no store and no migration: `{ key: 'live.lastChannel', value: LastChannel | null, updatedAt }`.

**Decisions**
- **`LibraryKey`, no `AccountId`,** as every library record: Replace keeps it with the library, and `playsFrom` (ADR-0020 §10.4) says which account plays it. So with two accounts on one server, it stays until the second one goes, as that server's favourites do.
- **One per device, not one per account.** The row wants the channel watched last, and one per account would be the start of a history. The cost: with one account shown alone (US-69), a channel watched last on another server isn't there, and comes back with that account. With All accounts it is always there.
- **60 s** is the rule films have (`PROGRESS_RULE.startedAfterSec`): below it nothing counts as begun. The count goes on through a recovery; another channel, a pause, a stop or a failure starts it again. It runs on the `Clock` port, from the controller's `state`.
- **One write per count,** at 60 s. A device plays one thing at a time, so that date sorts as the end of the watch would.
- **What the person chose:** another account's copy counts as its origin, as for resume points (ADR-0020 §3.9).
- **Clear watch progress** clears it whatever its server: positions belong to a server, this record to the device.

## 4. Doc sections that apply
03 §4.6, §5.1 to §5.4; ADR-0007 §1, §2; ADR-0020 §3.9, §10; 05 §4.5; US-16, US-40, US-53, US-69.

## 5. Files and lane
- **May write:** `core/domain/library.ts`, `core/app/library/**`. Outside the lane, because the record would not exist without them: `apps/web/src/{app,stored-setting,data-privacy,grouped-live-parts}.ts` and their tests; 03 and 05 (small).
- **Must not touch:** `core/ports`, `ui/**`, `core/app/playback`, docs/07, the decisions log.
- **New files:** `core/app/library/last-channel.ts` and its test.

## 6. Dependencies
CORE-11b, CORE-11c, CORE-19e, US-35 (`createStoredSetting`), all merged. `UI-12` (#79) for the documents.

## 7. Test plan
- **Unit:** the type (`contracts.test.ts`); the field through `snapshot.ts`, the repository (a position that has none, a credential) and the service; `last-channel.test.ts`: 60 s, a zap, a recovery, a pause, a film, a copy, an account that goes, a damaged value.
- **Service:** `lastChannel` in `library-service.test.ts` (each way to hide it) and `accounts-library.test.ts` (its account, each server's own choices, one account alone).
- **Root:** `data-privacy.test.ts` and `app.test.ts` (watched, restarted, cleared; the account deleted).
- **E2E, device checks:** none; `UI-14` has them.

## 8. Budgets
First download 150 KB (147.0 on main): the writer and the store must be there from the start, because any channel may be the last one. The size is in the pull request.

## 9. Privacy and safety notes
The record holds a server key, an ID, a name, a logo and a date, as a favourite does: no user name, password or stream URL. Logs carry codes only. It never leaves the device, and nothing here makes a request.

## 10. Out of scope
Showing it (`UI-14`); "When Salon opens" (`UI-19`, J14); writing a backdrop from the pages (`UI-16`); the export (`LIB-08`), which decides whether the record goes in the file.

## 11. Open points
- **`UI-16`, for the row "Continue":** its records are written by the player from `PlayContext.item`, which has no backdrop (a frozen port). A favourite gets one through `SnapshotExtras`; a film or an episode begun and never starred has no way in yet. Proposed there: a call of the `LibraryService` that notes a page's backdrop for the item's next records.
