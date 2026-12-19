# CORE-04d: the byte guard, the fetch HttpTransport and the web Clock

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 9) |
| Priority, size | M; M (was S) |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | PLT (07 §4.2: "BE-1 (PLT reviews)"); the TL for the open points |
| Design PR first? | no: `HttpTransport`, `HttpRequest`, `HttpResponse`, `Clock`, `SourceDeps` and the error codes are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-09; review: TL |
| Status | Done (PR #47, merged 2026-12-09) |

## 1. Goal
A device never parses, or even finishes downloading, a category above its profile's limit: the Xtream source puts the limit on every item list it sends, the transport stops reading past it, and the repository's oversize marker (CORE-07b) keeps the next visit from downloading it again. With it come the two web adapters the data worker needs: the real `fetch` transport behind the RequestScheduler and the browser `Clock`.

## 2. Acceptance criteria (copied)
- **07 §4.2 row 9:** "**Byte guard:** `HttpRequest.maxBytes` from the profile's `limits.maxCategoryBytes`, abort before parsing, `CATEGORY_TOO_LARGE` with an oversize marker. **Also the web adapters** (TL, at the `CORE-01` freeze): the platform-web fetch `HttpTransport` (streamed byte counter, timeouts, abort, `retryAfterMs`) and the web `Clock`."
- **ADR-0004 §7:** "Every device `listItems` request carries `maxBytes`, taken from the device profile's `limits.maxCategoryBytes` … The transport counts bytes while it reads the body (`Content-Length` when present, otherwise a streamed counter) and aborts as soon as the limit is passed, before parsing. The source raises `CATEGORY_TOO_LARGE` with the approximate size, and the cache remembers the category as oversize so the next visit shows the message without downloading again."
- **US-26 AC5:** "Given a category bigger than the device can safely load …, then the device stops downloading it before parsing … It doesn't download it again on the next visit."
- **ports/http.ts:** "Any HTTP status resolves. Failures reject with an AppFailure for `request.op`: `PROVIDER_UNREACHABLE` (timeout, DNS, refused connection), `DEVICE_OFFLINE` (the device reports offline), `CATEGORY_TOO_LARGE` with `approxBytes` (past `maxBytes`). After an abort the promise rejects too." `timeoutMs`: "The whole exchange, body included". `retryAfterMs`: "when the transport could read it … only if the provider lists it in `Access-Control-Expose-Headers`".
- **03 §3.4.2:** "An HTML page or a body that isn't JSON raises the typed error `NOT_XTREAM`" (the source's job: the transport hands any body over).
- **Orchestrator:** tests in the platform-web browser project against QA-02's mock on an ephemeral port (`startMockProvider` in the global setup), CORS on: `huge` trips the guard; latency and error injection drive timeouts, 429 and 5xx; `Retry-After` exposed and not exposed. Core tests of the guard wiring with `FixtureTransport`. No credential in any error or log.

## 3. Contracts and types
- **Frozen, consumed as is:** `HttpTransport`, `HttpRequest`, `HttpResponse` (`ports/http.ts`), `Clock` (`ports/clock.ts`), `SourceDeps.maxCategoryBytes`, `CapabilityLimits.maxCategoryBytes` and `START_MAX_CATEGORY_BYTES` (`ports/capabilities.ts`), `fail`, `AppFailure`, the codes. No contract change.
- **New (platform-web, L2):** `createFetchTransport(deps: FetchTransportDeps): HttpTransport` with `{ clock: Pick<Clock, 'now' | 'after'>; isOnline?: () => boolean; fetch?: FetchFunction }`; `createWebClock(): Clock`.
- **Changed (core/sources/xtream):** `listItems` sends `maxBytes`; `createXtreamProvider` throws `RangeError` for a `maxCategoryBytes` that isn't a positive number.
- **Mock provider (test-fixtures, L2):** config `chunkedApi` (default false: `player_api.php` answers without `Content-Length`), counter `preflights`, and a `fetch` suite in the browser global setup.

## 4. Doc sections that apply
ADR-0004 §4, §7; 03 §3.3, §3.4.2, §3.4.7, §6.1, §6.2, §7.3 (`Referrer-Policy: no-referrer`, `connect-src`); 04 §6.3, §6.4 (FetchTransport against the mock server); PRD US-26 AC5, US-55 AC4.

## 5. Files and lane
- **May write:** `packages/core/src/sources/xtream/**`, `packages/core/src/data/*.test.ts`, `packages/platform-web/src/http/**` (the fetch transport) and `packages/platform-web/src/clock/**` (the web Clock): the folders `docs/lanes.md` leaves to this brief; `packages/test-fixtures/**`; this brief.
- **Outside the lane, one line:** the two export lines in `packages/platform-web/src/index.ts` (PLT's file).
- **Must not touch:** frozen contracts, `core/capabilities`, `apps/web` (its `browserClock` stays FE-1's; see 11.4), docs/07.

## 6. Dependencies
CORE-04b, CORE-06, CORE-07b (the oversize marker), PLT-03 (the limits), QA-01b, QA-02: all merged. The data worker that composes them is CORE-07c.

## 7. Test plan
- **Unit (`core`):** the provider puts `maxBytes` on item lists only (not on category lists, details, now/next or the server's `listAllItems`); the device fallback; the RangeError; the CATEGORY_TOO_LARGE of the transport passes on unparsed. The repository test checks the limit reaches the transport through the scheduler.
- **Fixtures (`tools`):** the provider made by the factory with each profile's `limits.maxCategoryBytes` (`capabilityProfileFor`), FixtureTransport behind the RequestScheduler: the `huge` category stops just past the limit with both guard modes (streamed and `Content-Length`), sent once and never retried; a 5,000-film category opens under the TV limit. The mock's new switch and counter.
- **Browser (`platform-web`, real Chromium, mock on an ephemeral port, CORS on):** `huge` with and without `Content-Length`; any status resolves (200, 404 HTML, 429, 503); `Retry-After` exposed and not; timeouts before the headers and while the body is read; the caller's abort before the headers and while reading; refused connection, cut body, CORS closed, offline; redirects (`finalUrl`); no preflight; no credential in any error; the no-stream fallback. The web Clock with real and fake timers.
- **E2E, device checks:** none here. The owner's staging test covers it through US-26; Chromium 79 is checked by compat lint and es-check only (see 11.1).

## 8. Budgets
Worker code only, about 2 KB gzip. No new request; the guard removes the largest ones.

## 9. Privacy and safety notes
Rules 5, 6, 7, 12. The request URL holds the password: the transport never logs, and its errors carry only a code, the op, `approxBytes` and the fixed detail `timeout`, never a message from `fetch`. `credentials: 'omit'`, `referrerPolicy: 'no-referrer'` (03 §7.3), `cache: 'no-store'` (no credential-bearing URL or category body in the HTTP cache: our cache is IndexedDB, ADR-0007), no custom header (a simple CORS request: panels need not answer preflights). Plain `http:` only; no secure-context API.

## 10. Out of scope
The data worker's composition (CORE-07c); the "too big" screen (US-26); the paged companion decorator (CMP-05); the conformance suite (CORE-05); swapping `apps/web`'s `browserClock` (FE-1).

## 11. Open points
1. UNVERIFIED on Chromium 79 and the TVs: whether `Content-Length` is readable on a cross-origin answer (the streamed counter is the normal path either way), and `cache: 'no-store'` adding no preflight (true on the test Chromium: the mock counts none).
2. **Device without a limit (TL):** a device provider composed without `maxCategoryBytes` takes the smallest starting limit (TV, 4 MB), so the guard is never off; a value that isn't a positive number throws.
3. **Guard on every status (TL):** the limit applies to any answer's body, error pages included (they are read and dropped).
4. **FE-1:** `apps/web/src/clock.ts` can use `createWebClock()`, which also handles delays past 2^31−1 ms (a plain `setTimeout` fires those at once).
5. The no-stream fallback (`arrayBuffer()`) still downloads the whole body before checking it; no engine on the support list lacks `Response.body` (Chromium 43, Safari 10.1).
