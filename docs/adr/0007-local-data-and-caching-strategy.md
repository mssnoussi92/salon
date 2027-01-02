# ADR-0007: Local data and caching

- **Status:** Accepted (2026-12-07)
- **Related:** PRD D4, D8, LIB-05, US-08 AC5, US-55, §5.5, E4, E6; architecture §4.3, §5; ADR-0008, ADR-0019; CTO C-9, M-4

## Context
- The **library** (favourites, progress, watched state, category choices, content languages) must survive daily account replacements, so it's keyed by provider host, never by username. It must be ready for a later sync, and it must never be evicted to make room.
- The **catalogue** (categories and per-category lists) must open instantly from a cache, refresh in the background, and stay under **50 MB per provider host**. It's disposable.
- There's no secure context, so `navigator.storage.persist()` and `estimate()` aren't available.
- Native shells change the origin. A later APK should keep the same storage code (IndexedDB in the WebView) and only move the secrets to the Keystore.

## Decision
1. **Three IndexedDB databases with different lifecycles:**

   | Database | Contents | Lifecycle |
   |---|---|---|
   | `salon-library` | Accounts, secrets (web only), favourites, progress, category preferences (including content-language overrides), source preferences (including the content-language selection), item preferences, settings (including track preferences), learned format failures | Durable, versioned, migrated, **never evicted**. Main thread. |
   | `salon-cache` | Categories (with their language tags, and what their names say for Salon's own categories), per-category lists (compact `ItemSummary[]`, one record per category), oversize markers, details, EPG, size budget | Disposable. Owned by the data worker. On a version change it's dropped and rebuilt, never migrated. |
   | `salon-diag` | Logs, perf events, key log, counters | Ring buffers. Main thread. |

   `localStorage` holds only a tiny boot marker (`salon.boot`) for UI mode and eviction detection.
2. **Three namespaces:**
   - **Library scope** = `libraryKey`. It equals the account's credential-free `sourceKey` (provider scheme, host and port) at creation and is kept by "replace in place".
   - **Account scope** = `accountId`: secrets, status, catalogue cache, `indexRef`.
   - **Device scope**: settings, learned failures, logs.

   An `ItemKey` is `libraryKey|kind|providerId`. **No library record ever contains a username, a password or a stream URL.**
3. **Caching policy: stale-while-revalidate** with TTLs:
   - categories 6 h, category contents 12 h, details 24 h, series details 6 h before the next episode, now/next 5 min
   - cached data is shown immediately; the worker revalidates and compares a content hash, and only notifies the UI if something changed
   - in-flight requests are deduplicated
4. **Budget and eviction.** About 50 MB per `sourceKey`, least recently used category first. On `QuotaExceededError`, 25 % of the cache is evicted and the write retried once, then the app falls back to memory. Library writes evict the cache first. The library is never evicted.
5. **Ready for sync, without sync code.** Every library record has `updatedAt` and a `deletedAt` tombstone (kept 90 days). That's all: **no `changesSince`/`applyRemote` code is written before sync itself is built** (Later, CTO M-4). The timestamps and tombstones are cheap and avoid a data migration when sync arrives. *(AM-88: it arrives with `SYNC-01`, part 1 of [ADR-0025](0025-salon-anywhere.md); its §5 has the rules.)*
6. **Secrets go through the `SecretStore` port:**
   - web: an IndexedDB store with no in-page encryption, because without `crypto.subtle` the key would sit next to the data (PRD S2)
   - Android APK (Later): the Android Keystore
   - webOS packaged app (Later): IndexedDB
7. **Eviction detection.** If `salon.boot.installId` and `meta.installId` disagree, the app shows the first-launch screen (with "Import a backup" once export/import exists, v0.2).
8. **Export/import** (`LIB-08`, v0.2) uses a versioned JSON format whose record shapes match the ones sync will use. Import runs in one transaction: all or nothing.
9. **Content-language data is library data** (ADR-0019). The selection (the four switches) lives in `sourcePrefs`, and per-category overrides live in `categoryPrefs`, both keyed by `libraryKey`. So they survive account replacement on the same host, exactly like favourites. Overrides also store the category's name, so they can be matched again if a panel renumbers its categories.

## Consequences
- **Positive:**
  - "Clear catalogue cache" can never touch the library.
  - Replacing a trial account keeps the library and the language choices, and opens instantly from the stale cache, which is keyed by `accountId`.
  - Sync is cheap to add later.
  - One storage implementation for every shell.
- **Negative:**
  - Two accounts on the same host don't share a catalogue cache. That's correct, because their channel packages may differ, but the second account's first opening is slower.
  - Three databases mean three connections to manage.
  - IndexedDB compound keys can't hold `undefined`; missing parts are stored as `''`.
- **Follow-up:** the tech lead implements the `Db` contract (architecture §3.4.7) over idb.

## Alternatives considered
- **`localStorage` for everything:** rejected. It's synchronous, blocks the UI and holds only about 5 MB.
- **One database for both library and cache:** rejected. It invites accidental eviction and couples migrations to disposable data.
- **SQLite (WASM) on the device:** rejected. It's a large download for a weak TV, and IndexedDB is enough.
- **Keying the library by account:** rejected. Daily trial churn would wipe favourites and language choices (PRD D4).
- **Keying the catalogue cache by host:** rejected. It could show categories another account's package doesn't include.
- **Writing the sync seams now (`changesSince`, `applyRemote`):** rejected (CTO M-4). Untested code for a feature that doesn't exist yet.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Databases renamed `salon-library`, `salon-cache`, `salon-diag` and the boot marker `salon.boot` (three databases confirmed, C-9). Sync: keep `updatedAt` and tombstones only, no `changesSince`/`applyRemote` code before sync is built. Export/import is v0.2. New decision 9: content-language selection and overrides are library data keyed by `libraryKey`. | OD-03, OD-04, CTO C-9, M-4, OD-01, ADR-0019 |
| 2026-12-25 | §1: `salon-cache` keeps what a category's name says (themes, years, countries) with its language tags. One version stands for both rules; when it changes the stored names are read again, with no request. No change of the database's version: an older record is still valid. | AM-54; `US-72` PR 2a |
| 2027-01-02 | §5: sync is designed, and its first delivery is `SYNC-01` (ADR-0025 part 1, accepted). The dates and the removal marks are used as they are; a removal not sent yet isn't pruned at 90 days. Nothing changes on a device before it is built. | OD-37; ADR-0025; AM-88 |
