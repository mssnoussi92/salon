# CORE-07b: `CatalogueRepository`

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 12) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2, who builds `CatalogueService` on it in CORE-10); the TL for the store layout and the open points |
| Design PR first? | no: `CatalogueRepository`, `Cached`, `LoadOpts`, `CacheRef`, `Revalidated` and the `Db` port are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08 (no TL brief existed); review: TL |
| Status | Done (PR #42, merged 2026-12-08) |

## 1. Goal
The data runtime's catalogue: categories, one category's contents, details and now/next for one open account session, served from `salon-cache` at once and refreshed behind (ADR-0007 §3), within 50 MB per source (§4). CORE-07c serves it over the worker RPC, CORE-10 wraps it for screen models.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 12:** "`CatalogueRepository`: stale-while-revalidate, TTLs, content hash, in-flight deduplication, 50 MB least-recently-used per source, quota handling."
- **US-55 AC1:** "Lists are requested one category at a time. No device requests the full, unfiltered film or series list." **AC2:** "The device caches each provider's categories (6 h) and category contents (12 h). Cached data shows immediately and is refreshed in the background. The screen changes only if the visible content changed." **AC5:** "The cache uses ≤ 50 MB per provider host. The categories used least recently are removed first. The library is never removed to make room."
- **ADR-0007 §3:** "categories 6 h, category contents 12 h, details 24 h, series details 6 h before the next episode, now/next 5 min"; "the worker revalidates and compares a content hash, and only notifies the UI if something changed"; "in-flight requests are deduplicated". **§4:** "On `QuotaExceededError`, 25 % of the cache is evicted and the write retried once, then the app falls back to memory."
- **US-23 AC3/AC4 (03 §6.2 `get_short_epg`):** "After 3 failures in a row, EPG requests for that provider stop for 1 hour"; "at most 2 requests at a time, and kept for 5 min" (CORE-06's brief left both to this item).
- **US-36 AC2:** "If the series details are more than 6 h old when the next episode starts, they're refreshed first" (`seriesDetail`'s `maxAgeMs`).
- **03 §4.3:** an oversize marker after `CATEGORY_TOO_LARGE`, "so the next visit shows the message without downloading again"; "if the refresh fails, the stale list stays"; "When the rules' `dataVersion` changes, the next load re-classifies."
- **Checks** (orchestrator's task): store `classifyCategory()`'s tags as `Category.langTags` and `CONTENT_LANGUAGE_RULES.dataVersion` as `rulesVersion`; handle CORE-07a §11's partial-schema risk; credentials never in a record; reads through CORE-04b's provider and CORE-06's scheduler; core tests on an in-memory `Db` that honours the port; core/data floor (85 % lines, 80 % branches) or better.

## 3. Contracts and types
- **Frozen, implemented or used as is:** `CatalogueRepository`, `Cached`, `LoadOpts`, `CacheRef`, `Revalidated` (`data/api.ts`); `SourceProvider`, `SourceCallOpts`, `Db`, `DbTx`, `StorageFactory`, `UpgradeFn`, `Clock`, `Logger`, `MB` (`ports`); `Category`, `ItemSummary`, `MovieDetail`, `SeriesDetail`, `Programme`, `AccountId`, `fail`, `toAppError` (`domain`). No contract change. `searchCached` (optional, v0.2) is not implemented.
- **New in `@salon/core/data` (L2, not contracts):** `createCatalogueRepository(deps): SessionCatalogue` (`CatalogueRepository` plus `dispose()`); `CatalogueSource` (the provider members it reads: `sourceKey`, `listCategories`, `listItems`, and the optional `getMovieDetail`, `getSeriesDetail`, `getNowNext`); `CATALOGUE_TTL_MS`, `DEFAULT_CACHE_BUDGET_BYTES` (50 × `MB`), `QUOTA_EVICTION_SHARE` (0.25), `NOW_NEXT_*`; `openCatalogueCache({ storage, deleteDatabase?, log })`, `upgradeSalonCache`, `SALON_CACHE_VERSION`, `CACHE_STORES`.
- **`salon-cache` v1** (dropped and rebuilt on a version change): `categories`, `items`, `details` hold `{ accountId, kind, id, data, rulesVersion? }` keyed `[accountId, kind, id]` (`id` is `''` for a kind's category list); `usage` holds one small record per cached entry, `{ accountId, store, kind, id, sourceKey, fetchedAt, hash, bytes, lastUsedAt }`, with the indexes `by_source_lastUsed`, `by_lastUsed`, `by_account`; `oversize` holds `{ accountId, kind, id, approxBytes, seenAt }`. No credential, URL with credentials or stream URL: the provider's domain objects only.

## 4. Doc sections that apply
ADR-0007 §1, §3, §4; ADR-0004 §5, §7; ADR-0019 §1; 03 §3.4.3, §4.3, §5.3, §5.7, §6.2, §6.5; PRD US-55, US-23 AC3–AC4, US-36 AC2.

## 5. Files and lane
- **May write:** `packages/core/src/data/` (new: `catalogue-repository.ts`, `catalogue-cache.ts`, `now-next.ts`, `shared-flights.ts`, `content-hash.ts`, the in-memory storage for tests, their tests), its `index.ts` export lines, this brief.
- **Must not touch:** the frozen contracts, `core/sources` (CORE-04c completes the provider), `platform-web/db` (CORE-07a), the worker entry and `DataClient` (CORE-07c), `CatalogueService` (CORE-10), docs/07.

## 6. Dependencies
CORE-04b, CORE-06, CORE-07a, CORE-18a: done. CORE-04c (details, now/next) isn't merged: those calls use the port's optional members, tested with a fake source; with CORE-04b's provider they reject `UNKNOWN`, op `load-detail`, or answer no programme.

## 7. Test plan
- **Unit (Node, `core`):** a fake source the test answers, a fake `Clock`, a recording `Logger`, and an in-memory `StorageFactory` that honours the port (IndexedDB key order, compound keys and indexes, ranges, limit, reverse, all-or-nothing `tx`, a quota that raises `STORAGE_FULL`, versions and upgrades, a partial schema). One test per criterion: TTLs per kind, the hash (no event when unchanged), dedup and aborts, LRU budget across accounts of one source, quota evict-and-retry then memory, oversize markers, rules re-classification, clear, dispose, EPG limits, the partial-schema recovery.
- **Integration (Node, `core`):** the repository over CORE-04b's provider behind CORE-06's real scheduler and a fake transport with placeholder JSON: tags stored, no credential in any record, a too-large category downloaded once.
- **E2E, device checks:** none; the owner's staging test exercises it once CORE-07c and CORE-10 wire it.

## 8. Budgets
04 §2: worker bundle ≈ 32 KB gzip; this adds a few KB (measured when CORE-07c bundles the worker). Hashing and JSON sizing run in the worker; their speed on the TVs is UNVERIFIED.

## 9. Privacy and safety notes
Logs carry codes, ops, kinds, store names, provider IDs and counts only, never a URL or a name. No `crypto.subtle` (rule 6): the content hash is a 64-bit non-cryptographic string hash. Never calls `listAllItems` (rule 5); an empty category ID is refused.

## 10. Out of scope
The worker entry, RPC wiring and `DataClient` (CORE-07c); `CatalogueService` (CORE-10); the byte counter and the web transport (CORE-04d); details and EPG parsing (CORE-04c); library writes evicting the cache (CORE-08); `searchCached` (v0.2).

## 11. Open points
- TL: 03 §5.3's layout adjusted, and with it ADR-0007 §1 (which lists "EPG" and "size budget" among `salon-cache`'s contents): the LRU and budget data live in a small `usage` record per entry, so a read touches `lastUsedAt` without rewriting a multi-MB list and the budget is summed in the write's transaction (no running total in a `budget` store that could drift); now/next stays in memory (5 min) instead of an `epg` store that would need pruning.
- TL: the hash covers the whole stored value, not only "ids, names and images": any visible change (a rating, a year) swaps the list. `Revalidated.changed` is always `true`: an unchanged revalidation emits nothing.
- TL: an oversize marker lasts 6 h (the category-list TTL); `forceRefresh` downloads again, and a download that succeeds removes the marker (in memory and stored).
- PO: the EPG pause is per repository (one account session), not shared by two accounts of one host.
- UNVERIFIED: hashing and sizing time for a 4 MB category on the TVs; byte estimate = JSON length (UTF-16 units), not IndexedDB's own size.
