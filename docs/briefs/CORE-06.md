# CORE-06: RequestScheduler

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 7) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (BE-2 or PLT, who writes the fetch transport); the TL for the open points |
| Design PR first? | no: the port is frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #21, merged 2026-12-08) |

## 1. Goal
One scheduler per data runtime that every provider API request goes through: at most 4 at a time, lanes in priority order, each request's timeout and retries from its op's 03 §6.2 row, backoff on network errors, 429 and 5xx. CORE-04b's Xtream source sends through it, so the "4 at a time" rule and the backoff hold for every request without the source knowing.

## 2. Acceptance criteria (copied, then adjusted as the task says)
- **07 §4.2 CORE-06** (row 7, as #18 changed it after the CORE-01 freeze): "`RequestScheduler`: ≤ 4 concurrent, priority lanes, timeouts of 10/30/15 s, backoff on 429 and 5xx (`Retry-After` through `HttpResponse.retryAfterMs` where the provider exposes it, otherwise 1, 2, 4 s), a refused login never retried. Account checks are paced by `SessionService` (`CORE-11a`), not here. **No circuit breakers.**"
- **US-55 AC4** (PRD): "Requests to the provider are limited: at most **4 at the same time**; the account check at most once every 30 s per account [SessionService]; after HTTP 429 or 5xx, retries wait 1, 2, 4 and then 8 s, with 3 retries at most; **a failed login is never retried automatically**".
- **03 §6.2:** "Lanes are served in priority order: user, then visible, then background. The scheduler takes a request's row (timeout, retries) from its `op`, one op per row, never from the provider's action name; the lane comes from the caller (`LoadOpts.priority` → `SourceCallOpts` → `HttpRequest.priority`), else the row's." "`Retry-After` is honoured, up to 8 s, when the transport can read it." "**No circuit breakers.**"
- **03 §3.4.3 (abort):** "An aborted call rejects at once on the calling side with `AppFailure(UNKNOWN, op)` [...] never logs or counts it."
- **Checks that pass or fail** (orchestrator's task):
  1. Never more than 4 requests in flight (`stats().inFlight`); a fifth waits in its lane.
  2. A waiting `user` request starts before `visible`, `visible` before `background`; first in, first out within a lane.
  3. The lane is `HttpRequest.priority`, else the op's row (also for a lane that doesn't exist, which only untyped data from the worker boundary could hold).
  4. The transport gets the row's `timeoutMs` (10 s account check, lists, details; 30 s contents; 5 s now/next; 15 s stream start), whatever the request carried.
  5. 429, 5xx and `PROVIDER_UNREACHABLE` are retried up to the row's count after 1, 2, 4 s plus jitter, or after `retryAfterMs` when the transport read it (up to 8 s); after the last retry the last 429 or 5xx response resolves.
  6. Never retried: `check-account` (a refused login, and every account check), `retry: 'never'`, `CATEGORY_TOO_LARGE`, `DEVICE_OFFLINE`, other statuses.
  7. An aborted request (already aborted, queued, in flight, or waiting for a retry) rejects at once with `AppFailure(UNKNOWN, op)`, frees its slot, and is neither logged nor retried. When one signal aborts a whole screen, none of its queued requests starts in a slot another of them freed.
  8. The body of every retried response is read once and dropped (the slot is held until it is).
  9. Timers go through the injected `Clock`; tests use a fake clock and never sleep. Coverage ≥ the core/data floor (85 % lines, 80 % branches).

## 3. Contracts and types (frozen, CORE-01; consumed as is)
- `HttpTransport`, `HttpRequest` (`timeoutMs`, `signal`, `maxBytes`, `priority?`, `retry?`, `endpoint`, `op`), `HttpResponse` (`status`, `finalUrl`, `contentType?`, `retryAfterMs?`, `text()`), `RequestScheduler extends HttpTransport { stats() }`, `REQUEST_PRIORITIES` (`core/ports/http.ts`).
- `Clock.after(ms, fn): Unsubscribe` (`core/ports/clock.ts`), `Logger` (`core/ports/logger.ts`), `AppFailure`, `fail`, `toAppError`, `OperationId` (`core/domain/errors.ts`).
- **New in `core/data` (L2, not a contract):** `createRequestScheduler({ transport, clock, log, random? })`, `MAX_CONCURRENT_REQUESTS = 4`, `REQUEST_POLICIES` (the 03 §6.2 rows by op, with a fallback row), `requestPolicy(op)`, `retryDelayMs(...)`.

## 4. Doc sections that apply
- 03 §6.2 (the rows), §3.3 (one scheduler per data runtime), §3.4.2 (`HttpTransport`, `RequestScheduler`), §3.4.3 (abort), §4.3 (the scheduler returns the body or "aborted before parsing"), §6.1 (codes and their retry column).
- ADR-0004 §4 (no circuit breakers), §7 (byte guard: never retried); ADR-0008 §1.
- 04 §6.2 (fake timers through the `Clock` port), §7.3 (coding standards).

## 5. Files and lane
- **May write:** `packages/core/src/data/request-policy.ts`, `request-scheduler.ts`, their tests, the export lines in `packages/core/src/data/index.ts`; this brief.
- **Must not touch:** the frozen contracts (`core/ports`, `core/domain`, `data/api.ts`); the fetch transport (`platform-web`, PLT); `SessionService` (CORE-11a, L3); docs/07 (the orchestrator edits it in PR #18).

## 6. Dependencies
CORE-01 (Done). The tests use a hand-written fake `HttpTransport` that the test answers one request at a time; QA-01b's `FixtureTransport` (merged in #25, after this PR opened) is for the source tests (CORE-04b).

## 7. Test plan
- **Unit (Node, `core` project):** a fake transport whose requests the test answers one by one (a status, a body, `retryAfterMs`, a rejection, a `text()` that rejects or never settles), a fake `Clock` advanced by hand, a recording `Logger`, a fixed `random`. One test per check in §2, plus: the response handed to the caller keeps `status`, `finalUrl`, `contentType`, `retryAfterMs` and its body; a foreign rejection becomes `UNKNOWN` without its message; no log field holds the URL.
- **E2E, device checks:** none. The owner's staging test covers it once CORE-04b and the fetch transport use it.

## 8. Budgets
At most 4 concurrent provider requests (US-55 AC4). Size: a few hundred bytes of the ≈ 32 KB worker budget (04 §2).

## 9. Privacy and safety notes
- The URL holds credentials: the scheduler never logs `url` or `finalUrl`; a retry logs `endpoint`, `op`, the status or code, the retry number and the delay, through the `Logger` (rule 12).
- A rejection is always an `AppFailure`; a foreign error becomes `toAppError(caught, op)`, so its message (which may hold a URL) is dropped.
- No secure-context API, no DOM, no `setTimeout` (rule 6, 04 §1.3).

## 10. Out of scope
Throttling account checks (CORE-11a); now/next's "at most 2 at a time" and "off for 1 hour after 3 failures" (CORE-07b, CORE-04c); the byte counter itself (the transport, CORE-04d); the fetch transport (PLT); circuit breakers (ADR-0004 §4); companion calls (main thread, v0.2).

## 11. Open points (TL)
- **Body read inside the scheduler.** The scheduler reads each response's body before resolving (the attempt ends when the body is read, 03 §4.3), so a byte-limit abort or a timeout while reading rejects `send()` instead of `text()`, a timeout while reading is retried like any network error, and a caller that forgets `text()` can't hold a slot. The caller's `text()` then returns the buffered body. Sources must catch both (the port already lets `send()` reject with either).
- **A `Retry-After` shorter than the backoff** still waits the backoff: the delay is the longer of the two, so a retry never comes sooner than either rule allows (03 §6.2 "honoured, up to 8 s"). 07's "where the provider exposes it, otherwise 1, 2, 4 s" could be read as "use it as is" (`Retry-After: 0` would retry at once): the TL confirms.
- **A `Retry-After` above 8 s ends the retries** (the caller gets that 429 or 5xx, with its `retryAfterMs`) instead of retrying at 8 s, sooner than the provider asked. The other reading of "honoured up to 8 s" is a cap.
- **The account-check lane.** `check-account` defaults to `user`; a status refresh should send `priority: 'background'`, but `DataClient.checkAccount` takes no priority: CORE-07c picks it.
- **The row's timeout replaces the request's own `timeoutMs`** (03 §6.2: the row comes from the op). The fallback row (10 s, no retry, `user`) serves an op without a row.
- **Waiting for a retry frees the slot** and the request re-enters the front of its lane, so four failing background requests never block a user request for 7 s. `stats().queued` counts it.
- UNVERIFIED: the fetch transport enforcing `timeoutMs` and honouring `signal` (PLT); a transport that never settles would hold its slot.
