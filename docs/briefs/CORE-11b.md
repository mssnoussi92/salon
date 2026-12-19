# CORE-11b: `LibraryService` (favourites, progress, watched state, the adult switch, the badge index)

| | |
|---|---|
| Release / milestone | v0.1 M2 (M2.1 Browse; 07 §4.3 row 7) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (FE-2, who builds US-16 Home and US-25 on it; or FE-3, US-31 and US-39); the TL for the open points |
| Design PR first? | no: the records and `LibraryRepository` are frozen (CORE-01, CORE-08); the service is L3's own |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-11, from 07 §4.3 row 7; review: TL |
| Status | In review (PR #68) |

## 1. Goal
The household's library for the active provider host, in memory and on the main thread: favourite channels, films and series, the progress and watched state of films and episodes, and an O(1) badge per item for the grids. Home (US-16, this round) draws Continue watching and the Favourites rows from it, filtered through the one visibility rule (CORE-18b), with no category request. Later items build on it: US-25, US-39 (the stars), US-31 (markers), US-40 (Resume from), PLY-01b (saving the position).

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.3 row 7:** "`LibraryService`: favourites, progress, watched state, the adult switch, the O(1) badge index; lists filtered through the visibility function" (LIB-01 to LIB-03, LIB-05, PAR-02).
- **03 §3.5:** "`library.index` | LibraryService | per active `libraryKey` | `Map<ItemKey, { fav, pct, watched }>` loaded on activation, for O(1) badges on grids". **03 §4.6:** "coalesce (at most 1 write per item per 5 s, flush on pause, Back, hidden)"; "put progress (updatedAt, watched when 95 % or more …)"; "update library.index (badges) and emit libraryChanged"; Continue watching: "newest first, limit 20, in progress only".
- **US-16 AC2:** "Continue watching (films and episodes, newest first), Up next (series), Favourite channels, Favourite films, Favourite series." **AC4:** "Rows show only items from the active account's provider host. Rows draw from saved details (name, poster, duration), so they don't need to load categories." **AC5:** "Rows leave out items from categories that the language choices (US-63) or the adult rule (US-49) hide."
- **US-25 AC2:** "Favourites keep the order in which they were added." **AC3:** "Favourites survive restarting the app and replacing the account on the same host. They display from saved details". **US-39 AC2:** "Favourite films and series appear in Home's rows and in a 'Favourites' category inside Movies and Series."
- **US-40 AC1:** "the position is saved every 10 s while playing, and also on pause, on Back or exit, on an error, and when the page is hidden." **AC2:** "more than 60 s and less than 95 % … **Resume from 42:10**". **AC4:** "up to 20. Each can be removed from the row." **AC5:** "Live channels never create resume points." **US-31 AC1:** a bar between 60 s and 95 %, the Watched tick "at 95 % or more, or when playback reached the end".
- **US-49 AC1:** hidden by default: "categories whose name contains a whole word from the adult keyword list … items marked `is_adult = 1`". **AC2:** "**Show adult categories**, off by default."
- **Checks** (orchestrator): wired in `apps/web/src/app.ts` and exposed to features as `AppServices.library`, the way `catalogue` is; recording progress from the controller is PLY-01b's (a seam here); unit tests at or above the core floor (85 % lines, 80 % branches for `app`).

## 3. Contracts and types
- **Frozen, used as is:** `LibraryRepository` (`data/api.ts`); `Favourite`, `LibrarySnapshot`, `ItemSnapshot`, `Progress`, `ProgressInput`, `ItemSummary`, `Category`, `ItemKey`, `LibraryKey` (`domain`); `ReadableStore`, `Clock`, `Logger`, `Lifecycle` (`ports`); ops `load-library`, `save-library`, `clear-progress`. **No contract change.**
- **New in `core/app/library/` (L3, exported from `@salon/core/app`):** `createLibraryService({ active, library?, languages, clock, log, lifecycle? })` → `LibraryService`: `state` (`libraryKey`, `loaded`), `ready()`; `badges: ReadableStore<BadgeIndex>` (`get(itemKey)` → `LibraryBadge { fav, progress: ProgressState, pct? }`, O(1)); `continueWatching` and `favourites.{live,movie,series}` (stores of visible records); `isFavourite`, `progressOf`, `resumeAt`; `setFavourite`, `toggleFavourite`; `recordProgress(input, { ended? })`, `flush()`, `removeProgress`, `clearProgress`; `showAdult`, `setShowAdult`; `dispose()`. Constants `PROGRESS_WRITE_GAP_MS` (5 s), `CONTINUE_WATCHING_LIMIT` (20). Helpers `itemSnapshotOf(item, extras)`, `librarySnapshotOf(libraryKey, item, extras)`, `adultCategoryRule(keywords?)`.
- **Ended:** `ProgressInput` has no "reached the end" field, so an ended item is saved at its end (position = duration, or duration = position when unknown), which the repository's rule stamps `watched`.

## 4. Doc sections that apply
03 §2.3 (components), §3.4.4, §3.5 (`library.index`), §4.6 (resume and favourites); PRD US-16, US-25, US-31, US-39, US-40, US-49; UX §4.5 (Home rows); CORE-08 (repository), CORE-09a (`progressState`, `progressShare`, `isAdultCategory`), CORE-18b (`isItemVisible`, `setShowAdult`).

## 5. Files and lane
- **May write:** `packages/core/src/app/library/**` (new service files), one export block in `library/index.ts`; this brief.
- **Small listed edits outside the lane:** `packages/ui/src/shell/types.ts` (FE-1: `AppServices.library` and `.languages`, two lines); `apps/web/src/app.ts` (FE-1: the ContentLanguageService and the LibraryService created after the CatalogueService, handed to the shell, flushed and disposed at `stop`) and one test in `apps/web/src/app.test.ts`.
- **Must not touch:** the frozen contracts; `core/app/playback` (PLY-01b records progress); the features; docs/07.

## 6. Dependencies
CORE-08, CORE-09a, CORE-18b, CORE-10, CORE-11a: merged.

## 7. Test plan
- **Unit (Node, `core`), on CORE-08's in-memory library and the test clock:** load per host and host switch (a record of another host stays out); the page session (no library); a read that fails; favourites in the order added, re-added at the end, kinds apart, a failed write put back; the badge index (fav, bar with its share, tick, nothing below 60 s, O(1) lookups, changes only when a badge changes); progress pacing (the first write at once, one write per item per 5 s with the latest position, `flush`, `hidden` and `frozen`), ended, live refused, invalid input logged with a code only; Continue watching (in progress only, newest first, 20, visible only, removed, cleared); visibility (an unticked category, adult items and the adult switch); records made while the host loads.
- **Root (happy-dom):** the services reach screens through `AppServices`; a favourite survives a restart.
- **Device checks:** none here; the owner sees it with US-16 Home.

## 8. Budgets
A few KB in the main bundle. Memory: every live favourite and progress record of the active host (a few hundred bytes each). No work on a timer except one 5-s pacing timer per item being played.

## 9. Privacy and safety notes
Records are copies of known fields (`cleanSnapshot`): no credential, user name or stream URL (US-08 AC5). Logs carry codes, ops and kinds only, never a title or a URL. No secure-context API.

## 10. Out of scope
Calling `recordProgress` from the PlaybackController (PLY-01b); the Up next row and its rule (US-34); the screens and stars (US-16, US-25, US-31, US-39, US-40); the adult keyword list editor (US-49 / Settings); orphan rescue (US-39 AC3, `LIB-06` Later); export/import (v0.2).

## 11. Open points
1. **Seam for PLY-01b:** call `library.recordProgress(input)` every 10 s, then `recordProgress` + `flush()` on pause, Back, error and hidden; `{ ended: true }` at the end. `recordProgress` never throws; `flush()` never rejects. The service also flushes on `hidden` and `frozen` itself.
2. **PO:** Continue watching lists each episode in progress; one card per series is left to US-34.
3. **TL:** US-39 AC3 (a favourite gone from the catalogue isn't shown) needs the category's list; the rows show every saved favourite until then.
4. UNVERIFIED: memory and timing with thousands of progress records on the reference TV.
