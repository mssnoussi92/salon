# CORE-04b: Xtream account check, categories and per-category items

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 8) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2, who writes `AccountService` and `SessionService` in L3); the TL for the open points |
| Design PR first? | no: `SourceProvider`, `SourceCallOpts`, `HttpTransport` are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #39, merged 2026-12-08) |

## 1. Goal
The network half of the Xtream source, first part: `checkAccount`, `listCategories` and `listItems` (one category, as pages) on the frozen ports, sending every request through the `HttpTransport` it is given (the CORE-06 scheduler in the data runtime). Every quirk QA-01b's fixtures carry is normalised into the domain types; bad entries are skipped and counted; every failure is an `AppFailure` with a 03 §6.1 code. CORE-04c completes the provider (details, now/next, `resolvePlayback`, `listAllItems`, `capabilities`, `factory.create`), then CORE-07b caches what this returns.

## 2. Acceptance criteria (copied)
- **07 §4.2 row 8:** "Account check, categories, per-category items as pages, every quirk normalised, bad items skipped and counted" (ONB-06, PERF-01, ACC-04).
- **US-55 AC1:** "Lists are requested one category at a time. No device requests the full, unfiltered film or series list."
- **US-55 AC6:** "The Xtream adapter absorbs every quirk listed in the research (§2.7) … Each quirk has an automated test with sample data. A broken item is skipped and logged; it never breaks a list."
- **US-04 AC2** (the source's part): "`auth = 0`, or HTTP 401 or 403" → `AUTH_REFUSED`, "no automatic retry". **AC3:** Expired, Banned, Disabled are told apart (`state`). **AC4:** "timeout, a network error or HTTP 5xx (including Cloudflare 52x)" → `PROVIDER_UNREACHABLE` / `PROVIDER_DOWN`. **AC5:** "a response that isn't JSON, or an HTML page" → `NOT_XTREAM`. **AC1, AC6:** expiry, trial, max connections, allowed formats in `AccountStatus`.
- **US-09 AC2:** "`exp_date` is `null`" → no expiry (`expiresAt: null`). **AC3:** "the difference between `server_info.timestamp_now` and the device's time" → `clockOffsetMs`.
- **03 §6.1:** `ACCOUNT_EXPIRED` = "`status = Expired`, or `exp_date` before the server's time"; `ACCOUNT_DISABLED` = Banned or Disabled.
- **03 §3.4.2 adapter rules:** IDs as strings; numbers from `number | string | null | ""`; `""` → undefined; `[]` accepted for `{}`; duplicate fields merged in a fixed order; HTML or non-JSON → `NOT_XTREAM`; a broken item skipped and counted (`DATA_PARTIAL` in the log); `direct_source` and unknown fields dropped; image URLs only `http:`/`https:`, dropped when they hold a credential.
- **SourceCallOpts** (ports/source.ts): "The adapter copies both into every HttpRequest it sends for the call."
- **Checks (orchestrator's task):** each request carries the op of its 03 §6.2 row and the caller's priority and signal; no credential in any returned object or error detail; one test per quirk against `FixtureTransport`; 429 and 5xx mapped after the scheduler's retries.

## 3. Contracts and types
- **Frozen, consumed as is:** `SourceProvider`, `SourceCallOpts`, `SourceDeps` (`ports/source.ts`); `HttpTransport`, `HttpRequest`, `HttpResponse` (`ports/http.ts`); `AccountStatus`, `Category`, `ItemSummary`, `AppFailure`, `fail`, `toAppError`, `ErrorCode` (`core/domain`). No contract change.
- **New in `core/sources/xtream` (L2, not a contract):** `createXtreamProvider(session, deps)` → `XtreamProvider` = the `SourceProvider` members implemented so far (`type`, `sourceKey`, `checkAccount`, `listCategories`, `listItems`, `secretsForRedaction`); `XTREAM_PAGE_SIZE` (500, the companion's page size, ADR-0011 §7).
- **Requests:** `player_api.php?username=…&password=…[&action=…][&category_id=…]` on the config's `baseUrl`. Account check: op `check-account`, endpoint `player_api`, 10 s, `retry: 'never'`. Category lists: `load-categories`, `get_live_categories` / `get_vod_categories` / `get_series_categories`, 10 s. Items: `load-category`, `get_live_streams` / `get_vod_streams` / `get_series` with `category_id`, 30 s.
- **Failures:** 401/403 → `AUTH_REFUSED`; 429 and 5xx (after the scheduler's retries) → `PROVIDER_DOWN` with `httpStatus` (and `retryAfterMs`); other non-2xx, an empty, `null`, HTML or non-JSON body, or an unexpected shape → `NOT_XTREAM`; `{"user_info":{"auth":0}}` on any call → `AUTH_REFUSED`; the transport's own failures (`PROVIDER_UNREACHABLE`, `DEVICE_OFFLINE`, `CATEGORY_TOO_LARGE`, the abort's `UNKNOWN`) pass through.

## 4. Doc sections that apply
03 §3.4.2 (ports, adapter rules), §4.2 (login flow), §4.3 (per category), §6.1 (codes), §6.2 (rows, lanes); ADR-0004 §3, §5, §7; research §2.3, §2.7; PRD US-04, US-09, US-55; QA-01b's manifest.

## 5. Files and lane
- **May write:** `packages/core/src/sources/xtream/**`, `packages/test-fixtures/src/xtream/provider.test.ts` (L2 since OD-08), this brief.
- **Must not touch:** frozen contracts, `core/data` (the scheduler is used as is), `core/app`, docs/07.

## 6. Dependencies
CORE-04a, CORE-06, QA-01b (all merged). `@salon/core` can't depend on `@salon/test-fixtures` (it depends on the core), so the fixture tests live in the fixtures package, as CORE-04a's did.

## 7. Test plan
- **Unit (`core` project):** the value readers (table-driven), the account and list normalisers on literal bodies, the provider over a hand-written fake transport (request fields, opts copied, status mapping, pages, abort between pages, credential-free output and errors).
- **Fixtures (`tools` project):** every `XTREAM_FIXTURES` entry for the account and the lists, through the provider over `FixtureTransport` behind the real `RequestScheduler`: expected IDs in panel order, skipped counts in the log; every scenario (refused, expired, disabled, banned, unknown status, HTML, empty, `null`, truncated, 429 and 503 after 3 retries, account check never retried, timeout, unreachable, offline, reset, abort); the 2,000-channel category in 4 pages; no unfiltered list request.
- Coverage ≥ the `core/sources` floor (90 % lines, 85 % branches). **E2E, device checks:** none (the owner's staging test covers it through WSK-01).

## 8. Budgets
Worker code (≈ 32 KB worker budget, 04 §2): a few KB. At most 4 requests at a time is the scheduler's.

## 9. Privacy and safety notes
Rules 2, 5, 12: credentials only in the request URL; never in a returned object, an error, `details` or a log field (the account message and image URLs holding one are dropped). An empty or malformed category ID is refused before any request, so no unfiltered list is ever asked for. Logs: `DATA_PARTIAL` with op, endpoint, kind, category ID and counts only.

## 10. Out of scope
Details, now/next, `resolvePlayback`, `listAllItems`, `capabilities()` and `xtreamFactory.create` (CORE-04c); `maxBytes` from the profile (CORE-04d); clean titles (US-29b); `langTags` (CORE-18a's classifier, in the data worker); throttling account checks (CORE-11a); caching (CORE-07b).

## 11. Open points
1. **`create()` moves to CORE-04c** (TL): `SourceProvider.resolvePlayback` is required, and it is CORE-04c's. CORE-04a's brief said CORE-04b adds it.
2. **429 after the retries → `PROVIDER_DOWN`** (TL): 03 §6.1 has no provider row for 429; it behaves like a 5xx (Retry, backoff).
3. **401/403 on a list call → `AUTH_REFUSED`**, as on the account check (TL).
4. UNVERIFIED: `exp_date` `0`/`"0"` means "no expiry" (`null`); a list call answered with `user_info` (Expired, Banned) instead of a list; `auth: 0` together with `status: "Expired"` read as `AUTH_REFUSED` (refused first); `added` as a formatted date read as UTC; `title` from the provider's `title` field until clean titles; series `addedAt` from `last_modified`.
