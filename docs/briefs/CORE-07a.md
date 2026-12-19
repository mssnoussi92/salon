# CORE-07a: idb `Db` adapter in `platform-web`

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.2 core and accounts; 07 §4.2 row 11, §13 row 4) |
| Priority, size | E; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | PLT (07 §4.2); the TL for the dependency line and the error mapping |
| Design PR first? | no: the `Db`, `DbTx`, `DbSchema`, `UpgradeFn` and `StorageFactory` ports are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08 (no TL brief existed); review: TL |
| Status | Done (PR #28, merged 2026-12-08) |

## 1. Goal
The one IndexedDB implementation every shell uses (ADR-0007 §1): `salon-library`, `salon-cache` and `salon-diag` open through the frozen `StorageFactory` port, with versioned upgrades that are all or nothing, one-transaction calls, `Db.tx` for all-or-nothing work, and storage failures turned into `AppFailure`s. CORE-07b (cache), CORE-08 (library) and CORE-03 (diag) build their schemas on it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 11:** "idb `Db` adapter in `platform-web`, browser-mode tests" (ADR-0007). **07 §13 row 4:** "The `Db` port passes its browser-mode tests."
- **Frozen `ports/storage.ts`:** `Db` "A small promise wrapper over one open database (ADR-0007 §1). Its own calls run one transaction each. A write past the quota (`QuotaExceededError`) rejects with an AppFailure `STORAGE_FULL`, op `save-library`." `Db.tx`: "All or nothing: the transaction aborts if `fn` rejects." `UpgradeFn`: "Runs inside `onupgradeneeded`, with the version-change transaction: schema changes plus data migrations." The adapter "turns [DbKey, DbRange] into IndexedDB's own".
- **03 §5.7:** "`onupgradeneeded` runs ordered migration functions `migrations[n](tx)`." **03 §6.5 / 04 §7.3:** "Adapters turn every foreign error into one [AppError]."
- **Checks** (orchestrator's task, with OD-08 and the CORE-01 freeze):
  1. Open with a versioned upgrade; an upgrade from version 1 to 2 keeps the data and adds the new schema; a failed upgrade leaves version 1 untouched.
  2. `get`, `put`, `delete`, `query` (store or index, range, limit, reverse), `clear`; `tx` commits all or nothing.
  3. Quota, blocked and versionchange map to the codes the contract names (below); a real quota error in Chromium if it can be simulated, else UNVERIFIED.
  4. Close and delete for "Reset app" (US-53 AC2).
  5. No secure-context API (`navigator.storage.persist/estimate` banned); tests in the `platform-web` Vitest project (real Chromium through Playwright). `pnpm verify` green; platform-web coverage floor 70 % lines, 60 % branches.

## 3. Contracts and types
- **Frozen (CORE-01), implemented as is:** `StorageFactory`, `Db`, `DbTx`, `DbSchema`, `DbStoreSpec`, `DbIndexSpec`, `UpgradeFn`, `DbKey`, `DbRange`, `DbQuery`, `DbName`, `DB_NAMES` (`ports/storage.ts`); `Clock` (`ports/clock.ts`); `AppFailure`, `fail`, `STORAGE_FULL`, `UNKNOWN`, the ops `start`, `load-library`, `save-library`, `reset-app` (`domain/errors.ts`). No contract change.
- **New, `@salon/platform-web` (L2, not a contract):** `createIdbStorage({ clock, blockedTimeoutMs?, onBlocked?, onClosed? }): IdbStorage`, where `IdbStorage extends StorageFactory` adds `deleteDatabase(name)`, `deleteAll()` and `closeAll()`; `BLOCKED_TIMEOUT_MS = 5000`. The deadline runs from the first `blocked` event until the upgrade starts (`upgradeneeded`) or the request settles: a long upgrade after a short block still opens.
- **New, `@salon/core/data` (L2):** `upgradeInSteps(steps): UpgradeFn`, the ordered-migration runner of 03 §5.7 (`steps[0]` builds version 1, `steps[n]` migrates n → n + 1).
- **Error mapping** (the contract names only `STORAGE_FULL`; the rest are this adapter's choice, for the TL):

| Case | AppError |
|---|---|
| `QuotaExceededError` on a request, a commit or an upgrade | `STORAGE_FULL`, op `save-library` (contract) |
| Open blocked by another connection past `blockedTimeoutMs`; the stored version is newer (`VersionError`, a rollback); the upgrade failed, a `DbTx` call inside it included | `UNKNOWN`, op `start` (an `AppFailure` thrown by the `UpgradeFn` is kept); the database stays at its old version |
| The `UpgradeFn` awaited something other than a `DbTx` call, so the version-change transaction committed under it | `UNKNOWN`, op `start`, details `IndexedDB upgrade outlived its transaction`; the connection is closed |
| `versionchange` (another tab upgrades or deletes) or the browser closed the connection | the connection closes at once, `onClosed(name, 'versionchange' \| 'terminated')`; later calls reject `UNKNOWN` |
| Delete blocked past the deadline, or failed | `UNKNOWN`, op `reset-app` |
| Anything else | `UNKNOWN`, op `load-library` (reads) or `save-library` (writes); callers re-wrap when they know a sharper op |

`details` holds only `IndexedDB <DOMException name>` (or `IndexedDB blocked`, `IndexedDB connection closed`), never a message: a message can hold a key or a value.

## 4. Doc sections that apply
- ADR-0007 §1, §4, §7 (three databases, eviction, the library is never evicted); 03 §3.4.7 (the ports), §5.3 (stores), §5.7 (migrations), §6.1 (codes), §6.5 (quota); 04 §6.1 (browser-mode tests), §7.3 (errors, timers through `Clock`).

## 5. Files and lane
- **May write:** `packages/platform-web/src/db/**`, `packages/core/src/data/upgrade*.ts` and its export line, this brief.
- **Small edits outside the lane (announced in the PR):** `packages/platform-web/src/index.ts` (one export line, L7), `packages/platform-web/package.json` (`@salon/core` workspace, `idb` catalog 8.0.4, already in `toolchain-lock.md`) and `pnpm-lock.yaml` through `pnpm install`.
- **Must not touch:** the frozen contracts, the `salon-diag` schema (CORE-03 owns `upgradeSalonDiag`), the cache and library schemas (CORE-07b, CORE-08), `apps/web` wiring (FE-1), docs/07.

## 6. Dependencies
CORE-01 (Done). Nothing else. The web `Clock` (CORE-04d) isn't merged: the tests use a manual clock.

## 7. Test plan
- **Browser mode (`platform-web`, Chromium):** open, reopen, upgrade 1 → 2 with data kept, failed upgrade rolled back, `VersionError`; every `DbTx` call, keys and ranges, index queries, limit (whole, fractional, 0, negative, NaN, infinite, above 2³² − 1) and reverse; `tx` commit, rollback on rejection, a call after an outside await; a real quota error through CDP (`Storage.overrideQuotaForOrigin`, then `Storage.clearDataForOrigin`, because Chromium reads an origin's quota once, when its IndexedDB first opens) plus a stubbed `QuotaExceededError` on a request; blocked (deadline on the manual clock, the late connection closed, a slow upgrade after a short block still opens), versionchange, the browser closing the connection (CDP clear), close, delete, delete all.
- **Unit (`core`, Node):** `upgradeInSteps` with a fake schema.
- **E2E, device checks:** none; the owner's staging test exercises it once the shell wires it. IndexedDB on Chromium 79 is the nightly self-test's job (QA-05).

## 8. Budgets
idb ≈ 3.3 KB gzip full (04 §1.1), in the main bundle and the worker once wired. Nothing in `apps/web` imports `platform-web` yet.

## 9. Privacy and safety notes
Never logs (no Logger here) and never copies an exception message into an `AppError`. Values are stored as given: no record may hold a credential or a stream URL (ADR-0007 §2; the lint rule sees `Db` and `DbTx` as sinks). No `navigator.storage.*`.

## 10. Out of scope
The store schemas, eviction and retry (CORE-07b, CORE-08), `SecretStore` (CORE-08), the install marker and `STORAGE_LOST` (CORE-08), the reset-app service and its confirmation (US-53), wiring into the composition root and the worker.

## 11. Open points
- TL: confirm the error mapping above (blocked, `VersionError`, versionchange, read and write ops).
- TL: `StorageFactory` has no delete; "Reset app" gets `deleteAll()` from the adapter through the composition root. If the reset service lives in the core, the port would need `delete(name)` (contract change, not made).
- TL: a rollback to a build with a lower `salon-library` version fails to open (`VersionError`). Rule proposed: never lower a database version in a release.
- CORE-07b, CORE-08: an upgrade that outlived its transaction is refused, but the database stays at the new version with a partial schema, and the next open at that version won't run the upgrade again. `salon-cache` and `salon-diag` can delete and recreate themselves; `salon-library` has to rely on its migration tests (every step awaits only `DbTx` calls).
- Flake fixed (test only, branch `test/core-07a-quota-test-flake`): the real-quota test failed on main CI about one run in three, an open or a delete sent right after `Storage.clearDataForOrigin` rejecting with `IndexedDB AbortError`. The test now waits until the browser has closed the connections the clear kills, and retries that open or delete on AbortError (at most three times). For CORE-07b and CORE-08 (UNVERIFIED): when the browser clears or evicts the origin's data while the app runs, an open or a delete in flight can fail the same way (`UNKNOWN`, `start` or `reset-app`, details `IndexedDB AbortError`); the adapter doesn't retry.
