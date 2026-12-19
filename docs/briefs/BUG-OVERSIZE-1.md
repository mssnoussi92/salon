# BUG-OVERSIZE-1: An oversize marker blocks a category only while the device's limit is no larger

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch (owner's report on staging after round 10; OD-13 item 3) |
| Priority, size | M; S |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent; the TL for the stored-record change (`salon-cache` `oversize`) |
| Design PR first? | no: no port, contract or Data API change |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-19; review: TL |
| Status | In review (PR pending) |

## 1. Goal
On the Fold 4 the Films tab said "Cette catégorie est trop volumineuse pour cet appareil" (`CATEGORY_TOO_LARGE`). PLT-03b raises the TV profiles to 12 MB and gives Android phones 32 MB in the same round (OD-13 items 1 and 2), but a category refused once leaves an oversize marker for 6 h, stored in `salon-cache` and kept in memory for the session, and every visit until it expires rejects at once. Now a marker holds the byte limit that refused the category, and it blocks only while the device's current limit is no larger: a raised limit applies at once.

## 2. Acceptance criteria (from OD-13 and the orchestrator's task, 2026-12-19)
- **OD-13 item 3:** "A raised limit applies at once: an oversize marker recorded under a smaller limit than the device's current one no longer blocks the category."
- **AC1:** a marker recorded under 4 MB, then a session at 12 MB: the category downloads again, succeeds, and the marker goes.
- **AC2:** still too large at 12 MB: a new marker is recorded under 12 MB (new `approxBytes`, `seenAt`, `limitBytes`) and blocks from then on.
- **AC3:** a marker written by the old code (no limit in it) does not block under a larger limit.
- **AC4:** a marker that still applies keeps today's behaviour: no download, CATEGORY_TOO_LARGE at once with its `approxBytes`; the 6 h expiry is unchanged.
- **AC5:** the session's in-memory marker follows the same rule.
- **AC6:** Settings > Data and privacy > Clear catalogue cache (US-53, `clear('all')`) removes oversize markers too, stored and in memory; a test proves it.
- **AC7:** the Data API (`core/data/api.ts`) and every other contract stay unchanged; `core/capabilities` and the ports are not touched (PLT-03b's).

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `CatalogueRepository` (Data API), `CapabilityLimits.maxCategoryBytes`, `SourceDeps.maxCategoryBytes`, `AppError.approxBytes`. **No contract change.**
- **L2's own:** `CatalogueRepositoryDeps.maxCategoryBytes?: number`, the profile's limit, the same value the runtime gives the provider (`core/worker/runtime.ts`). Absent (a test, a server with no guard): no limit is known and every fresh marker blocks, as before.
- **Stored record** (`salon-cache` `oversize`, keyed `[accountId, kind, id]`): `{ accountId, kind, id, approxBytes?, limitBytes?, seenAt }`, for example `{ accountId: '<id>', kind: 'movie', id: '20', approxBytes: 4065536, limitBytes: 4000000, seenAt: 1765000000000 }`. `limitBytes` is new and optional: older records still read, so `SALON_CACHE_VERSION` stays 1 (a bump would drop the whole cache on every device for one field).
- **The rule:** a marker blocks when it is fresh (6 h, as before) and, when the limit is known, its `limitBytes` is at least the current limit. A marker without `limitBytes` can't tell which limit refused it, and neither can its `approxBytes` (just past the old limit after a streamed count, the whole size after a `Content-Length` refusal), so it doesn't block: the category is asked once more and the guard marks it again, with its limit. A lowered limit keeps a marker recorded under a larger one.

## 4. Doc sections that apply
- OD-13 (decisions log): the decision and its facts.
- ADR-0004 §7: the byte guard and the oversize marker.
- ADR-0007 §3: the TTLs (the marker lasts as long as a category list).
- 03 §5.3 `salon-cache` table, `oversize` row: its content gains `limitBytes` (a doc correction for the TL, listed in the PR).

## 5. Files and lane
- **May write:** `packages/core/src/data/catalogue-repository.ts`, `catalogue-cache.ts` and their tests, `packages/core/src/worker/runtime.ts` and its test, this brief.
- **Must not touch:** `core/capabilities`, `core/ports`, `core/domain`, `core/data/api.ts`, docs/03 and docs/07.
- **New files:** this brief only.

## 6. Dependencies
CORE-07b (the repository and its markers), CORE-07c (the runtime), CORE-04d (the guard's `approxBytes`): merged. PLT-03b raises the limits in parallel; this item works with any limit.

## 7. Test plan
- **Unit, `catalogue-repository.test.ts`** (fake source, in-memory storage, fake clock; sessions sharing one storage stand for a reload): AC1 (4 MB then 12 MB, within the 6 h), AC2 (refused again at 12 MB: the stored record, then blocked in this session and the next), a lower limit keeps blocking, AC3 (old-format records under 12 MB and under the same 4 MB), no limit known keeps today's behaviour, a stale list held back by a marker is refreshed behind once the marker no longer holds, AC4 (the 6 h test now checks `limitBytes`), AC5 (storage refuses the marker: the session's own blocks by its limit for 6 h, then expires), AC6 (`clear('all')` removes this account's and another account's stored markers and the session-only one; the next visits download).
- **Unit, `runtime.test.ts`:** the runtime gives the repository the profile's limit: a 4 MB runtime's refusal blocks a reload at 4 MB without a request, and a 12 MB runtime on the same storage downloads the category.
- **Bug reproduction:** the new repository tests fail on `main` (5 of them) and the runtime test fails without the runtime line.
- **Device check (owner, staging):** after PLT-03b, the Fold 4's Films tab opens the category that said "trop volumineuse", without waiting 6 h. UNVERIFIED until then.

## 8. Budgets
None: the change runs in the data worker; no CSS, no screen. The worker chunk grows by a few bytes.

## 9. Privacy and safety notes
Nothing new is logged or stored beyond a byte count. Non-negotiable 5 (never a full catalogue on a device) is untouched: the guard stays on every request; a non-blocking marker only lets the guard measure the category again under the current limit.

## 10. Out of scope
Raising the limits and the Android phone profile (PLT-03b), showing the first part of a too-large category (OD-13 item 4, Later), changing the 6 h TTL.

## 11. Open points
- TL: 03 §5.3's `oversize` row should read `{ approxBytes, limitBytes, seenAt }` with the rule above.
- Pre-existing, not changed: `clear('all')` clears the stored markers of every account but only the clearing session's in-memory markers; another account's session open in the same worker at that moment keeps its own until it closes. In v0.1 only the active account's session is open when Settings clears the cache.
