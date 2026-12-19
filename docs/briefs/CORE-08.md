# CORE-08: `salon-library`, `LibraryRepository`, the web `SecretStore` and the eviction canary

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.2 core and accounts; 07 §4.2 row 30) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (BE-1, who owns the `Db` adapter and `salon-cache`; or PLT, who puts the `SecretStore` in `createWebPlatform()`); the TL for the open points |
| Design PR first? | no: `LibraryRepository`, `SecretStore`, the `Db` port and the library records are frozen (CORE-01) |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-09 (no TL brief existed); review: TL |
| Status | In review (PR #53) |

## 1. Goal
The durable half of local data (ADR-0007 §1): the `salon-library` database with its versioned schema, the repository the library services (CORE-11b, CORE-18b) build on, the store that keeps account secrets on the web, and the start-up check that tells the app the browser threw its data away. CORE-11a (accounts) and CORE-11b (favourites, progress) wait for it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 30:** "`salon-library` schema v1 and migrations; `LibraryRepository` with `updatedAt` and tombstones (**no** `changesSince`/`applyRemote`); `sourcePrefs` and `categoryPrefs` stores; the web `SecretStore`; the eviction canary" (LIB-05, ACC-15, ADR-0007 §5).
- **ADR-0007 §5:** "Every library record has `updatedAt` and a `deletedAt` tombstone (kept 90 days). That's all: no `changesSince`/`applyRemote` code is written before sync itself is built." **§6:** "web: an IndexedDB store with no in-page encryption". **§7:** "If `salon.boot.installId` and `meta.installId` disagree, the app shows the first-launch screen".
- **03 §5.7:** "`salon-library` has an integer `schemaVersion`. `onupgradeneeded` runs ordered migration functions `migrations[n](tx)`. Each one is tested against a fixture database of the previous version. **No migration deletes library data.**"
- **03 §6.5:** "At start-up the app compares `salon.boot.installId` (localStorage) with `meta.installId` (IndexedDB). If either is missing while the other exists, or the library is empty although `salon.boot` says accounts existed, the app shows the first-launch screen"; "On a library write: evict the cache first, then retry. **The library is never evicted**."
- **US-08 AC5** (`LIB-05`): "Every library record is keyed by `normalised host + kind + provider id`, and **no library record contains a username or password**. QA checks this by inspecting the device storage." **Exit criterion M1-4:** "Storage inspection: library records hold no user name, password or stream URL."
- **US-10 AC1:** "Credentials are stored only in this device's storage for the app's address." **AC3:** "Remove all accounts from this device" (`SecretStore.clear()`).
- **Checks** (orchestrator's task): over the frozen `Db` port (CORE-07a's idb adapter; core tests on an in-memory `Db` that honours the port, as CORE-07b did); an open or a delete that fails with `UNKNOWN`, details `IndexedDB AbortError` (the browser cleared the origin's data, PR #41) is tried once more, for `salon-library` and for the US-53 reset; say whether `salon-cache` needs the same; a storage-inspection test; core coverage floor (85 % lines, 80 % branches for `app`) or better.

## 3. Contracts and types
- **Frozen, implemented or used as is:** `LibraryRepository` (`data/api.ts`); `SecretStore`, `Db`, `DbTx`, `DbSchema`, `StorageFactory`, `UpgradeFn`, `Clock`, `Logger`, `CapabilityMemo` (`ports`); `Favourite`, `LibrarySnapshot`, `ItemSnapshot`, `Progress`, `ProgressInput`, `CategoryPref`, `SourcePrefs`, `ItemPrefs`, `Tombstoned`, `SourceSecrets`, `Account`, the IDs and `fail`/`toAppError`, codes `STORAGE_FULL`, `STORAGE_LOST`, `UNKNOWN`, ops `start`, `load-library`, `save-library`, `clear-progress` (`domain`); `upgradeInSteps` (`data`). No contract change.
- **New in `core/app/library` (L3, not contracts), exported from `@salon/core/app`:** `SALON_LIBRARY_VERSION` (1), `LIBRARY_MIGRATIONS`, `LIBRARY_STORES`, `LIBRARY_INDEXES`, `upgradeSalonLibrary`, `openLibraryDb({ storage, clock, log })`; `createLibraryRepository({ db, clock, log, evictCache? }): LibraryStore` (`LibraryRepository` plus `pruneTombstones()`), `TOMBSTONE_TTL_MS`; `createLibrarySecretStore({ db })`; `createInstallCanary({ db, boot, randomBytes, clock, log })`, `BOOT_MARKER_KEY` (`'salon.boot'`), `BootStorage` (what `window.localStorage` already is), `InstallCheck`; `retryAfterStorageAbort(clock, run, log?)`, `isStorageAbort`, `STORAGE_ABORT_RETRY_MS`.
- **`salon-library` v1** (03 §5.3): `meta` (`key`), `accounts` (`id`; `by_order`), `secrets` (`accountId`), `favourites` (`itemKey`; `by_lib_kind_added`, `by_updated`), `progress` (`itemKey`; `by_lib_updated`, `by_series`, `by_updated`), `categoryPrefs` (`[libraryKey, kind, categoryId]`; `by_lib`), `sourcePrefs` (`libraryKey`), `itemPrefs` (`itemKey`), `settings` (`key`), `capabilityMemo` (`[profileId, container, video, audio, engine]`, the frozen `ports/capabilities.ts` key). `meta` holds `schemaVersion`, `installId`, `deviceId`, `createdAt` as `{ key, value }`. `salon.boot` = `{ v: 1, installId, uiMode?, accounts? }`.

## 4. Doc sections that apply
ADR-0007 §1, §2, §4–§7, §9; 03 §3.4.3 (`LibraryRepository`), §3.4.7 (ports), §4.6 (progress), §5.1–§5.3, §5.6, §5.7, §6.5; PRD US-08 AC5, US-10, US-25 AC2, US-40 AC2/AC4/AC5, US-53; CORE-07a §3 and §11 (error mapping, partial schema), PR #41 (AbortError).

## 5. Files and lane
- **May write:** `packages/core/src/app/library/**` (new), one export line in `packages/core/src/app/index.ts`, this brief.
- **Must not touch:** the frozen contracts; `core/data` and `platform-web/db` (L2); `platform-web` and `createWebPlatform()` (L7, which wires the `SecretStore`); `apps/web` (FE-1 wires the canary and the repository); docs/07.

## 6. Dependencies
CORE-07a (idb `Db`), CORE-03 (redactor), CORE-07b (the in-memory `StorageFactory` used by core tests): merged. CORE-09a's `progressState` isn't merged: the repository applies 03's rule (watched at 95 %, in progress after 60 s) until it lands.

## 7. Test plan
- **Unit (Node, `core`), in-memory `StorageFactory`, test clock, recording logger:** the v1 schema on a new database, a v1 database reopened (no step, data kept), a newer version on disk and a partial schema (refused, nothing deleted), the `upgradeInSteps` runner with a test v2 step over the v1 fixture database; every repository method (order, kind filter, tombstones, un-delete, newest first, in-progress, limit, key checks, snapshot clean-up, timestamps from the clock, quota → `evictCache` → one retry, ops); tombstone pruning at 90 days; the `SecretStore` (copy of known fields, get, delete, clear, protection); the canary's every case (new, kept, library gone, marker gone, mismatch, accounts gone, a broken `localStorage`, `uiMode` kept, `noteAccounts`, `forget`); the AbortError retry (once, after a pause on the clock, other errors not retried).
- **Storage inspection:** every store but `secrets` is scanned after a full round of writes made with placeholder credentials and a stream-like URL: no user name, password or stream path anywhere.
- **E2E, device checks:** none; the owner's staging test exercises it once CORE-11a and the root wire it.

## 8. Budgets
A few KB in the first JS once wired (main thread), measured with the item that wires it. One readonly transaction at open for the schema check.

## 9. Privacy and safety notes
Secrets only in `secrets`, behind `SecretStore`; no library record copies a field it doesn't know, and an image URL the redactor would change (a stream path, credential parameters, user info) is dropped. Logs carry codes, ops and store names only. `crypto.getRandomValues` comes in as `randomBytes` (rule 6); `localStorage` is not a secure-context API.

## 10. Out of scope
`AccountService` and the `accounts` records (CORE-11a); `LibraryService`, the badge index, the write pacing (CORE-11b); the visibility function (CORE-18b); settings and learned failures (their items); export/import (US-41, v0.2); sync; the US-53 reset service and its screen; wiring in `apps/web` and `createWebPlatform()`.

## 11. Open points
1. TL: 03 §3.2 puts `LibraryRepository` in `core/data` (L2), but 07 gives CORE-08 to BE-2 (L3): it lives in `core/app/library`, as CORE-03 put `salon-diag` in `core/app/diagnostics`. It imports only `domain`, `ports`, `data` and the redactor, so it can move.
2. TL: 03 §5.3 keys `capabilityMemo` by four parts; the frozen `ports/capabilities.ts` by five (with `engine`). The contract wins.
3. TL/PO: `salon.boot` gains `accounts?: boolean` (03 §6.5's "salon.boot says accounts existed"); CORE-11a calls `noteAccounts`. Only the marker gone while the library is intact is reported `lost` too (03 §6.5): the root may prefer to repair it silently.
4. TL: timestamps are the repository's: `updatedAt` (and a `deletedAt` the caller asks for) come from the `Clock`, never from the caller.
5. UNVERIFIED: the AbortError race (PR #41) was never reproduced; the 250 ms pause before the retry is a guess. `salon-cache` already deletes and reopens after any failed open, which covers one AbortError; it needs no change.
