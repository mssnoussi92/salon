# CORE-03: Logger and redactor; the `salon-diag` ring buffers

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 5) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (BE-1: the worker forwards its entries; FE-1: the composition root wires it); the TL (security: SEC-02) |
| Design PR first? | no: the `Logger`, `Redactor` and `Db` ports are frozen (CORE-01) |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #27, merged 2026-12-08) |

## 1. Goal
Every log line in the app goes through one redacting logger, so no username, password, MAC, token or stream URL ever reaches the in-memory log, `salon-diag` or the Diagnostics report. The logger keeps the last 500 entries in memory and the last 200 in `salon-diag`; the persisted ring helper also serves CORE-14's perf and key logs.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 CORE-03:** "Logger port and redactor (exact secrets, URL path patterns, query keys); `salon-diag` ring buffers" (SEC-02, DIAG-10).
- **US-58 AC2** (`SEC-02`): "Usernames and passwords are hidden in the UI, logs, error details and Diagnostics, including inside stream URLs (`/live/U•••/•••/123.m3u8`)."
- **US-52 AC3:** "The log contains **no credentials and no full stream URLs**; items are recorded only by kind and id."
- **03 §6.6:** "**Logger:** levels; an in-memory ring of 500 entries; the last 200 persisted in `salon-diag`. The worker forwards its entries to the main thread. Every entry goes through the **redactor**: exact strings from `secretsForRedaction()` of every saved account; path patterns `/(live|movie|series|timeshift)/<u>/<p>/` become `/$1/U•••/•••/`; the query parameters `username`, `password`, `token` and `lvtoken`." 03 §5.3: `salon-diag/logs` holds the "last 200 redacted entries". 03 §3.4 (Data API): the worker's entries are "redacted with the secrets it holds; the main thread redacts again".
- **Checks** (orchestrator's task; no change from OD-08 or the CORE-01 freeze beyond "consume the ports as they are"):
  1. Levels `debug < info < warn < error`; entries below the logger's level are dropped.
  2. In memory: the last 500 entries, oldest first. Persisted: the last 200, across sessions, through the frozen `Db` port only.
  3. Every message, field key and field value goes through the redactor, in the contract's order (exact secrets, path pattern, query keys); `setSecrets` replaces the list and re-redacts what is still in memory, and persisted entries are redacted again when read back.
  4. Fields stay scalars (the `LogFields` type); anything else that reaches the logger at run time (a forwarded worker entry) is dropped, never stringified.
  5. Property-style tests with seeded random placeholder secrets: no secret survives redaction, in plain, percent-encoded (also double-encoded, either hex case, `+` for space), JSON-escaped (`\"`, `\\`, `\/`, `\uXXXX`) or case-changed form, nor in the partial path forms `/live/<u>/<p>` (no trailing slash), `/live/<u>/` and `/live/<u>`.
  6. `pnpm verify` green; coverage at the core/app floor (85 % lines, 80 % branches).

## 3. Contracts and types
- **Frozen (CORE-01), consumed as is:** `Logger`, `LogFields`, `LogValue`, `LogLevel`, `LOG_LEVELS`, `LogEntry`, `Redactor`, `REDACTED_QUERY_KEYS`, `REDACTED_PATH_KINDS` (`ports/logger.ts`); `Db`, `DbTx`, `UpgradeFn`, `StorageFactory` (`ports/storage.ts`); `Clock`, `Unsubscribe`. No contract change.
- **New in `core/app/diagnostics` (L3, not a contract), exported from `@salon/core/app`:**
  - `createRedactor(): Redactor`; `MASK = '•••'`.
  - `createLogger({ thread, clock, redactor?, level?, capacity? }): AppLogger`, where `AppLogger extends Logger` adds `ingest(entry)` (a forwarded worker entry), `setSecrets(values)`, `redact(entry)`, `entries()`, `onEntry(listener)`, `clear()`. `LOG_MEMORY_CAPACITY = 500`.
  - `SALON_DIAG_VERSION = 1`, `DIAG_RING_CAPACITY = { logs: 200, perf: 50, keys: 50 }`, `upgradeSalonDiag` (drops and recreates `logs`, `perf`, `keys` keyed by `slot`, and `counters` keyed by `key`), `openDiagDb(storage)`, `createDiagRing(db, store)`: a fixed-slot ring (`slot = seq % capacity`, a head record at slot −1), one transaction per append.
  - `createLogPersistence({ logger, ring, clock, delayMs? })`: batches entries, writes them after 1 s (an `error` at once), `flush()` for `Lifecycle` `hidden`, `history()`, `clear()`, `stats()` (entries dropped by failed writes; after three failures in a row it stops for the session), `stop()`.
- Wiring (FE-1's composition root, CORE-07c's worker entry): main `createLogger({ thread: 'main' })` + `openDiagDb` + persistence, flushed on `hidden`; worker `createLogger({ thread: 'worker' })` whose `onEntry` forwards over CORE-02, and main calls `ingest`.

## 4. Doc sections that apply
- 03 §6.6 (the logger), §5.3 (`salon-diag`), §3.1 rule 6, §3.4 (the worker forwards, main redacts again), §2.3 (DiagnosticsService, main thread), §7.2.
- 04 §7.3 (logging only through the port, no `console`, timers through `Clock`), §1.6 (no regex lookbehind: iOS Safari 16.0–16.3).
- ADR-0007 §1 (`salon-diag`: ring buffers, main thread, dropped and recreated on a version change).

## 5. Files and lane
- **May write:** `packages/core/src/app/diagnostics/**` (new), the export line in `packages/core/src/app/index.ts`, this brief.
- **Must not touch:** the frozen contracts, `platform-web/db` (CORE-07a), the worker entry and CORE-02's channel (L2), `apps/web/src/main.ts` (FE-1), docs/07.

## 6. Dependencies
CORE-01 (Done). CORE-07a (the idb `Db`) isn't merged: the ring is tested against an in-memory fake `Db` in the test file.

## 7. Test plan
- **Unit (Node, `core` project):** the redactor's rules one by one, their order, idempotence, overlapping secrets, blank secrets ignored; a seeded generator (no new dependency) for the property tests of §2 check 5, with registered and unregistered secrets; the logger's levels, ring, field rules (secret keys masked, numbers that hold a secret masked, non-scalars dropped, lengths capped after redaction), `ingest`, `setSecrets` re-redaction, listeners; the ring against a fake `Db` (wrap-around, head record, two writers, clear, a version's upgrade); persistence with a fake `Clock` (batching, error flushes at once, a failed write counted and dropped, history redacted again).
- **E2E, device checks:** none. The owner's staging test sees it once the shell wires it.

## 8. Budgets
No size budget yet: nothing in `apps/web` imports it. One IndexedDB transaction per flush (at most one a second, plus errors).

## 9. Privacy and safety notes
- This item is rule 12's mechanism. Text is capped (message 500, value 200 characters, 16 fields) only after redaction, so a cut never leaves part of a secret the redactor saw.
- Limits (UNVERIFIED cases, for the TL): before `setSecrets` knows an account (validation of a new one), only the path, query and JSON rules protect it; a raw `/` inside an unregistered user name or password defeats the path rule; the legacy `/<u>/<p>/<id>` live form has no kind, so only the exact rule covers it.

## 10. Out of scope
Perf spans, P50/P90, counters and the key log (CORE-14); the Diagnostics screen (US-52a); the idb adapter (CORE-07a); the forwarding channel (CORE-02, CORE-07c); the server's pino logs (v0.2).

## 11. Open points
- TL: the redactor adds two forms 03 §6.6 does not list: URL user-info (`//U•••:•••@`) and the JSON/prose `"password":"…"` / `password: …` forms (Xtream's `user_info` echoes the credentials). Keep them?
- AccountService (CORE-11): while a new account is validated, add the draft's secrets to `setSecrets`, then drop them if it isn't saved.
- FE-1 (router): log a route as its pattern plus ID fields, not as the hash. `#/live/c/12` reads as a cut stream path and is masked (`#/live/U•••/•••`).
- Secrets match in any letter case, so a short one also masks the same letters inside words (`user` in `username`): more is hidden, nothing leaks.
