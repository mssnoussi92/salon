# CORE-02: Worker RPC

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 4) |
| Priority, size | E; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2: CORE-03's log channel and the services that call `DataClient`); the TL for the open points |
| Design PR first? | no: the Data API is frozen (CORE-01) and the RPC is internal to L2 |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #32, merged 2026-12-08) |

## 1. Goal
The main thread and the data worker talk through one small typed RPC (ADR-0008 §3, ADR-0017): calls with results, server-to-client events, `AbortSignal` that reaches the worker, and every rejection an `AppFailure`. The frozen `DataClient` is served through it, so CORE-07c only writes the worker entry and wires `new Worker()`. The in-process transport exists for tests only.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 CORE-02:** "Worker RPC: request/response, events, `AbortSignal`, `AppError` serialisation. The in-process transport exists **for tests only**." M1 exit table: "Request/response, events, `AbortSignal` and `AppError` serialisation round-trip in tests; the in-process transport exists for tests only".
- **03 §3.4.3:** "Every rejection across it is an `AppFailure`, serialised by `core/rpc` (`CORE-02`). An aborted call rejects at once on the calling side with `AppFailure(UNKNOWN, op)` and tells the worker to abort; there is no `ABORTED` code. [...] CORE-02 never logs or counts it. The worker forwards its log entries on CORE-02's own event channel, redacted with the secrets it holds; the main thread redacts again."
- **Checks** (orchestrator's task):
  1. A call resolves with the server's value; only plain, structured-cloneable data crosses (`Map` included, for `nowNext`).
  2. A rejection is always an `AppFailure`. An `AppFailure` or a well-formed `AppError` keeps its code, op and known fields; anything else (an `Error` with a URL in its message, a string) arrives as `UNKNOWN` with the method's op, with no message or other field.
  3. Abort: an already aborted signal sends nothing; an abort while in flight rejects at once with `AppFailure(UNKNOWN, op)` without waiting for the worker, tells the worker, whose handler's signal aborts. A late result is dropped. Nothing about an abort is logged.
  4. Events: the server emits on a channel, the client's listeners for that channel get the payload. The log channel carries worker `LogEntry`s; the main side passes them to `AppLogger.ingest`, which redacts again (test with CORE-03's logger on both sides).
  5. Unknown method (also `constructor`, `__proto__`, `toString`): the client gets `AppFailure(UNKNOWN, op)`. A malformed message gets an error reply when it carries a call id, and is otherwise dropped with a warning naming only its kind. Foreign messages on the port are ignored. Logs never hold arguments or results.
  6. The `DataClient` round-trips every method through the in-process transport and through a real `MessageChannel` (Node's structured clone), including `catalogue(id).onRevalidated` for that account only.
  7. `pnpm verify` green; coverage at the core/rpc floor (85 % lines, 80 % branches).

## 3. Contracts and types
- **Frozen (CORE-01), consumed as is:** `DataClient`, `CatalogueRepository`, `Revalidated`, `LoadOpts` (`data/api.ts`); `AppError`, `AppFailure`, `fail`, `isAppError`, `toAppError`, `OperationId` (`domain/errors.ts`); `Logger`, `LogEntry`, `LOG_LEVELS`, `Unsubscribe` (`ports`); `AbortSignal`, `AbortController` (`env.d.ts`). No contract change.
- **New in `core/rpc` (L2, not a contract), exported as `@salon/core/rpc`:**
  - `RpcPort`: `postMessage(message)`, `addEventListener('message', l)`, `removeEventListener(...)`, optional `start()`. A `Worker`, a worker's `self` and a `MessagePort` fit it; no DOM type in the core.
  - `RpcMethod { op: OperationId; signal?: { at: number; kind: 'arg' | 'options' } }` and `RpcMethods<Api>`: one row per method, shared by both sides. The op names the failure of an abort, a lost or unknown call.
  - `createRpcClient(port, methods, { log? })` → `{ call(method, ...args), on(channel, listener), close() }`; `createRpcServer(port, methods, impl, { log? })` → `{ emit(channel, payload), close() }`. The client's `close()` rejects the calls still waiting and tells the server to abort them; the server's `close()` aborts its running calls and answers each with an error, so no call waits forever.
  - `connectDataClient(port, { log? })` → `DataClient & { onLog(listener), close() }`; `serveDataClient(port, data: DataClient, { log? })` → `{ forwardLog: (entry) => void, close() }` (`forwardLog` is a function property, so `workerLog.onEntry(server.forwardLog)` works as is). Wire format: `{ rpc: 1, kind: 'call' | 'abort' | 'result' | 'error' | 'event', ... }`.
- **Tests only, not exported:** `createInProcessChannel()` → `{ port1, port2 }` in `rpc/in-process.ts`: asynchronous delivery and a copy of every message that refuses functions, symbols and class instances (stricter than structured clone). Left out of `@salon/core/rpc`, so production code can't import it; core's tests import it by path.
- Ops of the `DataClient` rows (open point 1): `openSession` `start`, `closeSession` `switch-account`, `checkDraft` and `checkAccount` `check-account`, `resolvePlayback` `play`, `categories` `load-categories`, `items` `load-category`, `movieDetail` and `seriesDetail` `load-detail`, `nowNext` `load-epg`, `clear` `clear-cache`.

## 4. Doc sections that apply
- ADR-0008 §3–§5 (typed facade; credentials stay in the worker; one runtime per profile), ADR-0017 (in house, about 150 lines; in-process transport for tests).
- 03 §3.3 (what crosses: commands and compact view items), §3.4.3 (the paragraph above), §6.1 (`AppError`), §6.6 (the worker forwards its log entries).
- 04 §3 (Worker RPC row), §6.7 (coverage floor), §7.3 (`unknown` at boundaries, `AbortSignal` on I/O, logging through the port).

## 5. Files and lane
- **May write:** `packages/core/src/rpc/**` (new), this brief. **Outside the lane, one line:** `"./rpc"` in `packages/core/package.json` `exports` (04 §7.1 lists it in the public surface; `packages/core/package.json` is shared core config).
- **New files:** `rpc/{protocol,client,server,data-client,in-process,index}.ts` and their tests `rpc/{rpc,in-process,data-client}.test.ts`.
- **Must not touch:** the frozen contracts; `app/diagnostics` (CORE-03, L3: used as is in tests); `apps/web/src/data-worker.ts` and the worker runtime (CORE-07c); docs/07.

## 6. Dependencies
CORE-01 (Done). CORE-03 (merged) for the log-channel test. CORE-07c consumes this.

## 7. Test plan
- **Unit (Node, `core` project):** the generic client and server over the in-process channel (results, every error shape, aborts in each state, events, close, unknown and malformed messages, a value that can't be cloned, a recording `Logger`); the in-process channel (async FIFO delivery, copies, refusals); the `DataClient` binding with a fake `DataClient` (every method, signals reach the handler, revalidation per account, the log channel with CORE-03's logger on both sides, close on both ends), each scenario over the in-process channel **and** over Node's real `MessageChannel` (structured clone, so an `AbortSignal` or an `AppFailure` that reached the port would fail the test).
- **E2E, device checks:** none here. The owner's staging test sees it once CORE-07c wires the worker.

## 8. Budgets
About 1.5 KB of the first download (04 §3: RPC client on main, server in the worker). Measured on this branch with Vite (ES2019, minified, gzip): `connectDataClient` 1.52 KB, `serveDataClient` 1.28 KB, without `domain/errors` and `ports` (about 0.7 KB more, which the app ships anyway). Nothing in `apps/web` imports it yet, so `pnpm build:check` sees it with CORE-07c. One message per call, one per result, one per abort.

## 9. Privacy and safety notes
- `openSession` and `checkDraft` carry secrets and `resolvePlayback` returns a stream URL: the RPC never logs arguments, results or a foreign error's message (rule 12). A warning names only a method or a message kind.
- A foreign error crosses only as `toAppError`'s known fields.
- No secure-context API, no DOM, no timer, no `eval` (rules 6, 11).

## 10. Out of scope
The worker entry, the data runtime that implements `DataClient` in the worker, restarting a crashed worker (CORE-07c); `searchCached` (v0.2); a `'main'` runtime and its parity test (only if a device needs it, ADR-0008 §5); transferables.

## 11. Open points
1. TL: the op of each `DataClient` row (§3), above all `openSession` → `start` (also used when switching) and `closeSession` → `switch-account`.
2. TL: arguments and results are typed by the shared table, not schema-checked: both ends are the same build and the port is our own worker's. Only envelopes are checked.
3. CORE-07c: on the worker's `error` event, call the client's `close()`, which rejects the calls still waiting with `UNKNOWN`. If CORE-07c's tests need the in-process channel outside `packages/core`, it adds the export then (same lane).
4. UNVERIFIED: the size inside the real web build (§8 was measured on a separate bundle): nothing in `apps/web` imports `@salon/core/rpc` until CORE-07c, so the budget check sees it only then.
