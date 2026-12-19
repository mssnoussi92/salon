# CORE-07c: Data worker entry and `DataClient`

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 13) |
| Priority, size | M; S |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2, whose `CatalogueService` and `SessionService` call the `DataClient`; or FE-1 for the `main.ts` lines); the TL for the open points |
| Design PR first? | no: `DataClient` is frozen (CORE-01) and the RPC is CORE-02's |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-09 (no TL brief existed); review: TL |
| Status | Done (PR #48, merged 2026-12-09) |

## 1. Goal
The data worker runs for real: one classic worker per page serves the frozen `DataClient` over CORE-02's RPC, with the Xtream source (CORE-04a–c), one `RequestScheduler` (CORE-06), the `CatalogueRepository` (CORE-07b) and `salon-cache` in the worker's IndexedDB (CORE-07a). The main thread starts it with the device profile's limits and gets a `DataClient` back, so CORE-10, CORE-11a and WSK-01 build on it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 13:** "Data worker entry (classic worker) and `DataClient`. The `dataRuntime: 'main'` path, and a parity test, only if the owner's device test shows a profile needs it (OD-08: `worker` on every profile)."
- **US-55 AC3** (PERF-05): "Any response over 500 KB is parsed and cleaned up in a background worker, off the main thread."
- **ADR-0008 §4:** "The main thread opens a session with the account's secrets, and the worker keeps them in memory only until `closeSession` or the page unloads. Stream URLs are built in the worker without any network call, through the RPC."
- **03 §3.4.10:** "The data runtime gets the profile's `limits` (`maxCategoryBytes`, `cacheBudgetBytes`) from CORE-07c's boot message."
- **03 §3.4.3:** "The worker forwards its log entries on CORE-02's own event channel, redacted with the secrets it holds; the main thread redacts again."
- **Checks** (orchestrator's task, and CORE-02's notes for this item):
  1. The worker composes the source, the scheduler, the repository and the idb `Db`; every provider is created with `role: 'device'` and the profile's `maxCategoryBytes` (the provider sets `maxBytes` from it with CORE-04d's byte guard); the repository gets `cacheBudgetBytes`.
  2. The runtime takes the raw transport as a dependency; the entry composes platform-web's adapters (CORE-04d's brief §10 hands the worker's composition to this item): `createWebClock()`, `createFetchTransport({ clock })` (the byte guard, timeouts, abort, `retryAfterMs`) and `createIdbStorage({ clock })`.
  3. On the worker's `error` event the main side calls the RPC client's `close()`: every waiting call rejects with `UNKNOWN`.
  4. `workerLog.onEntry(server.forwardLog)`; the worker logger redacts with every secret the runtime holds (open sessions, drafts being checked); the main side passes entries to its logger's `ingest`.
  5. The `serveDataClient` race: an `openSession` still in flight when `close()` or `closeSession(sameAccount)` runs does not subscribe afterwards (a closed flag plus a per-account ticket).
  6. Core unit tests for the composition; a browser test that starts the real worker entry and round-trips calls, one of them against QA-02's mock provider.
  7. `pnpm build && pnpm build:check`: first JS within 150 KB with `@salon/core/rpc` now in it; the worker chunk measured.

## 3. Contracts and types
- **Frozen, used as is:** `DataClient`, `OpenSessionRequest`, `CatalogueRepository` (`data/api.ts`); `SourceFactory`, `SourceProvider`, `HttpTransport`, `StorageFactory`, `DbName`, `Clock`, `Logger`, `LogEntry`, `CapabilityLimits`, `START_MAX_CATEGORY_BYTES` (`ports`); `fail`, `AccountId` (`domain`). No contract change.
- **New in `core/worker` (L2, not a contract), exported as `@salon/core/worker`:**
  - `createDataRuntime(deps): DataClient` with `{ transport, clock, log, storage, deleteDatabase?, limits, sources? (default [xtreamFactory]), onSecrets?, random? }`.
  - `connectDataWorker(worker, { limits, log?, onFailed? }): RemoteDataClient` (main end): posts the boot message, connects CORE-02's client, `onLog` → `log.ingest`, `error` → `close()`.
  - `serveDataWorker(scope, { transport, clock, storage, deleteDatabase? })` (worker end): waits for the boot message, makes the worker logger and the runtime, serves them.
  - Boot message: `{ salonDataBoot: 1, limits: { maxCategoryBytes, cacheBudgetBytes? } }`, the main thread's first message. Bad limits fall back to the TV profile's 4 MB, with a warning.
- Calls for an account with no open session reject with `UNKNOWN` and the call's op. Opening an account again replaces its session.

## 4. Doc sections that apply
ADR-0008 (§1, §4, §5), ADR-0017; 03 §3.3, §3.4.3, §3.4.10, §6.4 ("Worker can't start"), §6.6; 04 §1.5 B3, B6, B8; CORE-02's brief §11 (points 3, 4); CORE-03's brief (wiring); CORE-06's brief (the account-check lane).

## 5. Files and lane
- **May write:** `packages/core/src/worker/**` (new), `packages/core/src/rpc/data-client.ts` (the race), `apps/web/src/data-worker.ts` and its browser test next to it, `packages/test-fixtures/mock-provider/vitest-global-setup.ts` (one mock suite), this brief.
- **Outside the lane, small:** `"./worker"` in `packages/core/package.json` `exports` (04 §7.1 lists it); `apps/web/src/main.ts` (L5: the worker start, replacing FND-07's readiness mark as its comment planned); `vitest.config.ts` (L1: the browser project runs `apps/web/src/**/*.browser.test.ts`, focus-ui skips them); `apps/web/package.json` (L1: `@salon/platform-web` as a dependency).
- **Must not touch:** the frozen contracts; `CatalogueService` (CORE-10); the services; docs/07.

## 6. Dependencies
CORE-02, CORE-03, CORE-04a–d, CORE-06, CORE-07a, CORE-07b, PLT-03: merged. The worker uses CORE-04d's fetch transport and web `Clock` from platform-web; the main thread keeps UI-01's `apps/web/src/clock.ts` (swapping it is FE-1's, CORE-04d brief §10).

## 7. Test plan
- **Unit (Node, `core`):** the runtime over the real Xtream provider, the real scheduler, a fake raw transport with placeholder JSON and the in-memory storage: open, replace, close (secrets wiped from the redactor), the open/close race, draft checks, every call without a session, the device role and the limits reaching the provider and the budget, a `salon-cache` that fails to open; the boot message; both ends over a real `MessageChannel` (not the in-process channel: it hands a message to the listeners there when it was posted, a real port to those there when it arrives), with CORE-03's logger on both sides (no `PASS` in any forwarded entry); the worker failing (`error` → waiting calls reject `UNKNOWN`, `onFailed` once); an uncaught error after the boot; the `serveDataClient` race over both channels.
- **Browser (Chromium, `platform-web` project):** the real entry (CORE-04d's fetch transport and web `Clock`) against QA-02's mock provider: it boots, opens a session (IndexedDB in the worker), checks the account and builds a stream URL with no request; it loads categories and one category, and a second worker (as after a reload) serves both from `salon-cache` with no request; with the TV's 4 MB limit the mock's 6 MB category fails `CATEGORY_TOO_LARGE` across the RPC (with `approxBytes`), and the next visit at once; a worker that can't load closes the client.
- **E2E, device checks:** none here; the owner's staging test (M1 exit 1) sees it with WSK-01. GA-1 on the TVs stays UNVERIFIED.

## 8. Budgets
First JS ≤ 150 KB gzip (PRD §5.1), the worker in it (04 B6). 04 §2: worker ≈ 32 KB gzip. Measured with `pnpm build:check` on this branch (PR body).

## 9. Privacy and safety notes
- Secrets cross only in `openSession` and `checkDraft`, stay in the worker's memory, and are wiped on `closeSession`; the RPC never logs arguments or results (rule 12). The worker logger redacts with exactly the secrets held.
- An uncaught error in the worker is logged without its message (it may hold a URL) and kept from closing the client; an error before the boot finishes reaches the main side.
- No secure-context API, no `blob:` worker (`worker-src 'self'`), no `eval`; the classic worker is one IIFE file (rules 6, 11).

## 10. Out of scope
The fetch transport and the web `Clock` themselves (CORE-04d; this item only composes them); the main thread's clock (FE-1); restarting a failed worker and the error screen (WSK-01, CORE-13); the main logger and its persistence (FE-1, WSK-01); `CatalogueService` (CORE-10); `searchCached` (v0.2); the `'main'` runtime and its parity test.

## 11. Open points
1. TL: `catalogue(id).clear('account')` without an open session rejects `UNKNOWN`; removing an account that isn't active (CORE-11a) must open a session first, or a later change lets the runtime clear by account.
2. TL: no memory-only cache when `salon-cache` can't open (03 §6.4): `openSession` rejects with the open's failure (op `start`); the next `openSession` tries again.
3. TL: `checkAccount` uses its row's lane (`user`): `DataClient.checkAccount` takes no priority (CORE-06 brief).
4. PLT: `main.ts` picks the profile with `capabilityProfileFor(detectDevice({ userAgent }))` until `createWebPlatform()` exists (iOS `standalone` not read; both iOS rows have the same limits).
5. UNVERIFIED: a classic worker with IndexedDB on the TVs (GA-1); the worker's start time on Chromium 79.
