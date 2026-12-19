# CORE-10: `CatalogueService`

| | |
|---|---|
| Release / milestone | v0.1 M1 (M1.1 walking skeleton; 07 §4.2 row 22) |
| Priority, size | E; S |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (BE-1, whose `DataClient` it calls; or FE-1, whose WSK-01 root and screen models use it); the TL for the open points |
| Design PR first? | no: `CatalogueService` is frozen (CORE-01) and the service is a thin follower over the frozen `DataClient` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-09 (no TL brief existed); review: TL |
| Status | Done (PR #49, merged 2026-12-09) |

## 1. Goal
Screen models get the catalogue through one service that always means "the active account": they never hold an `AccountId`, never import `core/data`, and their revalidation listeners keep working across an account switch. WSK-01 and the first feature screens (US-19, US-26, US-33, US-23b) build on it.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **07 §4.2 row 22:** "`CatalogueService` (contract in `packages/core/src/app/catalogue.ts`): the screen models' only way to the catalogue. `categories`, `items`, `movieDetail`, `seriesDetail`, `nowNext` and `onRevalidated` from the active account's `CatalogueRepository`, following the active account (`SessionService.active`; in `WSK-01`, the root's own store), so listeners move with an account switch."
- **Contract (`app/catalogue.ts`, 03 §3.4.4):** "each call goes to the account active when it is made, and `onRevalidated` listeners move with an account switch (US-07 AC2). The signatures and rules are CatalogueRepository's. […] With no active account a call rejects with AppFailure(UNKNOWN, op)."
- **03 §3.4.3:** "Every rejection across it is an `AppFailure` […] An aborted call rejects at once on the calling side with `AppFailure(UNKNOWN, op)` and tells the worker to abort; there is no `ABORTED` code."
- **US-07 AC2:** "Given something is playing, when I switch, then playback stops and the connection is released **before** the switch (`PLY-27`)." (The service follows the switch SessionService makes after that; it stops nothing itself.)
- **Checks** (orchestrator's task):
  1. The active account comes from an injected store: `SessionService.active` once CORE-11a exists, the composition root's own store in WSK-01.
  2. A call still waiting for an account that is no longer active is rejected, never answered with that account's data.
  3. Aborts propagate: the caller's `AbortSignal` reaches the `DataClient` as is.
  4. Every rejection is an `AppFailure`; no credential or stream URL in any result or log.
  5. Unit tests with a fake `DataClient`; core coverage floor (85 % lines, 80 % branches for `app`) or better.

## 3. Contracts and types
- **Frozen, used as is:** `CatalogueService` (`app/catalogue.ts`); `DataClient`, `CatalogueRepository`, `Cached`, `LoadOpts`, `Revalidated` (`data/api.ts`); `ReadableStore`, `Unsubscribe`, `Logger` (`ports`); `AccountId`, `AppFailure`, `fail`, `toAppError`, `OperationId` (`domain`). No contract change.
- **New in `core/app` (L3, not a contract), exported from `@salon/core/app`:**
  - `createCatalogueService(deps: CatalogueServiceDeps): CatalogueService`, with `{ data: Pick<DataClient, 'catalogue'>; active: ReadableStore<ActiveAccount | null>; log: Logger }`.
  - `ActiveAccount = { readonly id: AccountId }`: only `id` is read, so `SessionService.active` (`ActiveSession` carries `id`, 03 §3.4.4) plugs in as is, and WSK-01's root keeps a `writable<ActiveAccount | null>(null)` it sets after `openSession`.
- **Ops** (03 §3.4.3's table): `categories` → `load-categories`; `items` → `load-category`; `movieDetail`, `seriesDetail` → `load-detail`; `nowNext` → `load-epg`.

## 4. Doc sections that apply
03 §3.4.3 (Data API, abort rule), §3.4.4 (`CatalogueService`, `SessionService.active`), §3.5 (stores, revalidation without jumps), §4.3 (cancellation), §4.9 (switching accounts); CORE-07c's brief (`DataClient` over the RPC; `onRevalidated` follows an account's sessions); `ports/store.ts` (the `Unsubscribe` rules).

## 5. Files and lane
- **May write:** `packages/core/src/app/catalogue-service.ts` and its test (new), one export line in `packages/core/src/app/index.ts`, this brief.
- **Must not touch:** the frozen contracts; `core/data`, `core/rpc`, `core/worker` (L2); `apps/web` (WSK-01 wires the service); docs/07.

## 6. Dependencies
CORE-07c (`DataClient` over the worker RPC), CORE-03 (logger): merged. CORE-11a (`SessionService.active`) comes later and plugs in without a change here.

## 7. Test plan
- **Unit (Node, `core`), fake `DataClient`:** each method goes to the active account's repository with its arguments and options object as given (signal, priority, `forceRefresh`, `maxAgeMs`) and returns its answer as is; no active account → `UNKNOWN` with the method's op and nothing called; a switch (to another account or to none) rejects the waiting calls at once and drops their late answers, failures included; a store change that keeps the account (status, countdown) changes nothing; a store listener that runs before the service's own and calls it already reaches the new account; AppFailures pass as they are, foreign throws become `UNKNOWN` with no message; `onRevalidated`: one upstream subscription while listeners exist, moved at a switch, none with no account, events of a previous account dropped (even late ones), a listener that throws is logged with the store only, the `Unsubscribe` rules, a listener that switches accounts stops the rest of that event.
- **Unit (Node, `core`), real RPC:** the service over `connectDataClient` / `serveDataClient` and the in-process channel, with a fake runtime: listeners move from A to B through `closeSession`/`openSession`; a call for A waiting at the switch rejects; an abort reaches the worker's handler.
- **E2E, device checks:** none; the owner's staging test sees it with WSK-01.

## 8. Budgets
None of its own: a few hundred bytes in the first JS (03 §3.4.4), measured with WSK-01's build.

## 9. Privacy and safety notes
The service holds no secret and builds no URL: it passes the `DataClient`'s answers on as they are (the source already dropped credentialed images, 03 §3.4.2). It logs one thing, a revalidation listener that threw, with the store name only. A foreign rejection becomes `UNKNOWN` through `toAppError`, which copies no message (rule 12). No secure-context API, no timer.

## 10. Out of scope
`SessionService`, `activate` and stopping playback before a switch (CORE-11a, US-07); `clear` (the services that own it); `searchCached` (v0.2, SearchService); wiring in `apps/web` (WSK-01); a `'main'` data runtime (OD-08).

## 11. Open points
1. TL: a call dropped by a switch rejects `UNKNOWN` with its op while its own signal isn't aborted, so a screen still open would show the error. The router leaves catalogue screens at a switch (US-07 AC1: Home shows the new account), so none is; the other rule, a promise that never settles, would leave awaits hanging.
2. TL: the dropped call's request is left to its signal and to `closeSession(old)`, which 03 §4.9 runs before the new account becomes active (CORE-07c disposes the old repository, aborting its work); the service doesn't abort it itself, so a caller without a signal keeps pinning its shared request (CORE-07b).
3. TL: `onRevalidated` subscribes once the account is active, even before its session opens: over the RPC the main side filters by account and the worker forwards from each `openSession` (CORE-07c). A `'main'` runtime would need the same forwarding; none exists (OD-08).
