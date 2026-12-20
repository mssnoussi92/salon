# CORE-19a: `SourceSessionPool` and `PlayHolds`; `SessionService` and `AccountService` through it

| | |
|---|---|
| Release / milestone | v0.1, round 13: several accounts together, step 1 "other sources" (OD-14 item 4, OD-15; ADR-0020 §8, order 1) |
| Priority, size | M; M (ADR-0020 §8) |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent: PLT (PLY-28 wires and uses `PlayHolds`) or BE-1 (the data runtime's sessions); the TL for the open points |
| Design PR first? | no: the design PR was ADR-0020-SOURCES (#16): the interfaces and `it.todo` specs in `core/app/sources/` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-20, from ADR-0020 §1 and §8 (07 has no row for it yet); review: TL |
| Status | In review (PR #25) |

## 1. Goal
One owner for the saved accounts' data sessions, so the household's other accounts can be read (the finder, CORE-19c; grouped Live TV, CORE-19d) and played (PLY-28) while one account is in use, without a switch, a cache clear or a lookup closing a session another part needs. The account services move onto it and do exactly what they did for one account.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **ADR-0020 §1.1:** "One `SourceSessionPool` on the main thread … the only caller of `DataClient.openSession` and `closeSession` for them. `SessionService` (the account in use), `AccountService` (clear cache), the finder, grouped Live TV and the play holds take holds from it: `hold(accountId, purpose)`, purpose `active`, `play`, `lookup` or `maintenance`." "A session opens at its first hold, with the secrets read from the `SecretStore` … Holds of one account share one open." "It closes when its last hold goes: at once after `active` and `maintenance` (a switch still wipes the old account's credentials at once, 03 §4.9), 10 min after the last use for `lookup` and `play`." "`play` holds have one owner, `PlayHolds` … Before every `resolvePlayback` for an account that isn't the active one, it takes a `play` hold on that account … It keeps one `play` hold, for the account playing. It lets it go when playback leaves that account … `failed` on that account keeps it." "A replace writes the new secrets to the `SecretStore` before the pool drops the account … `CORE-19a` keeps the order 'secrets first, then drop, then hold'."
- **ADR-0020 §1.3:** "Credentials come only from the `SecretStore`, read at the open and not kept by the pool … Never in a route, a log, the library or a report."
- **ADR-0020 §1.4:** "At most 4 lookup sessions besides the active one: past that, the least recently used session with only `lookup` holds closes. A session with a `play` hold never closes. Every session of an account closes at once when the account is removed or replaced … Remove all accounts and Reset close them all. Logs carry the purpose and a code, never a nickname, a host or an `AccountId`."
- **ADR-0020 §1.2, task:** a lookup session is an ordinary data session: one category list and at most 2 categories per account, through the byte guard and the one scheduler, never `listAllItems` (non-negotiable 5).
- **Specs** (`core/app/sources/sources.test.ts`): P1–P11 and H1–H9 turn from `it.todo` into passing tests, IDs kept. **Task:** every existing SessionService and AccountService test stays green; no UI; no contract change (CORE-01b is the contract PR).

## 3. Contracts and types
- **Frozen, used as is:** `DataClient.openSession`, `closeSession`, `resolvePlayback`, `catalogue` (`data/api.ts`); `SecretStore.get`; `Account`, `AccountId`, `OperationId`, `AppFailure`, codes `UNKNOWN`, `STORAGE_LOST` (`domain`); `Clock`, `Logger`, `ReadableStore`, `PlaybackState` (`ports`). **No contract change.**
- **L3's own, from the design PR, unchanged:** `SourceSessionPool`, `SessionHold`, `HoldPurpose`, `PoolLimits`, `SourceSessionPoolDeps`, `PlayHolds`, `PlayHoldsDeps` (`core/app/sources/types.ts`), `POOL_LIMITS` (`limits.ts`).
- **New:** `createSourceSessionPool(deps)` (`sources/pool.ts`; made once, by the account services); `createPlayHolds(deps)` (`sources/play-holds.ts`, exported from `@salon/core/app` with the limits and the shapes). `AccountServices` gains `pool` and `activeId: ReadableStore<AccountId | null>` (the account whose `active` hold has opened; null during a switch: `PlayHoldsDeps.activeId`). Internal `SessionCore`: `reopen(account, op)`, `clearCache(account, scope)` and `clearCacheNow(account, scope)` no longer take secrets (the pool reads them).

## 4. Doc sections that apply
ADR-0020 §1 (the pool, holds, privacy, limits), §7 (modules), §8 (this row); 03 §3.4.4 (the session services), §4.2 (replace in place), §4.9 (the switch); ADR-0008 §4 (credentials in the worker); ADR-0004 §5, §7 (device role, byte guard).

## 5. Files and lane
- **May write:** `packages/core/src/app/sources/**`, `packages/core/src/app/accounts/**` (L3), one export line in `packages/core/src/app/index.ts`; this brief.
- **Listed edits outside the lane:** none. The data worker needs no change: it already keeps one session per `AccountId` (CORE-07c). `apps/web/src/app.ts` is not touched (see §11).
- **Must not touch:** the frozen contracts; `core/app/playback` (PLY-28); `docs/03` and `docs/05` (DOC-0020); docs/07.

## 6. Dependencies
ADR-0020 design PR (#16) and CORE-11a: merged. Nothing waits on another round-13 item.

## 7. Test plan
- **Unit (Node, `core`), on fakes of the DataClient and the SecretStore and the test clock:** P1 (one open, shared while it waits), P4 (idle delay, `active`/`maintenance` at once, `active` at once even within a released `lookup`'s or `play`'s delay), P5 (the limit, LRU, idle before in use, `active`/`play` never, an open still waiting never), P6 (drop, ended, new secrets; the order of calls and answers: a drop during an open closes it after the open answers, and an open waits for a close of the same account still running, a re-hold from `ended` included), P7, P8 (STORAGE_LOST, UNKNOWN, failed open, nothing kept), P10 (log lines exactly), P11; H1–H9 over the pool (H1: a resolve for the active account lets the `play` hold go).
- **Account services over the real `salon-library`:** P2 (the switch through the pool, closing the old session at once even within a lookup's idle delay; `activeId` null while it runs), P3 (a lookup session that becomes active isn't opened again), P9 (clear cache under a `maintenance` hold keeps a lookup session and its idle delay); every existing CORE-11a test, unchanged.
- **The real data runtime:** P12, a lookup session beside the active one: its own device provider, the profile's byte guard on category contents (CATEGORY_TOO_LARGE), the one scheduler; no `listAllItems` on the device's DataClient or CatalogueRepository, no catalogue on a hold (type checks).
- **Device checks:** none; with one account in use nothing visible changes (the owner's next pass covers PLY-28 and US-65).

## 8. Budgets
The pool is in the first download (the SessionService starts at boot): about 1 KB gzip. `PlayHolds` isn't wired yet, so it is tree-shaken out. Request concurrency unchanged: the worker's one scheduler (4 at a time).

## 9. Privacy and safety notes
The pool reads secrets at the open and passes them to the worker; it keeps none, and the shapes hold no secret, host or nickname. Logs: `pool: session opened` {purpose}, `pool: session closed` {why}, `pool: session not opened` {purpose, code}; STORAGE_LOST isn't logged here (the finder logs it once per page, F12). Non-negotiables at risk: 4 (PlayHolds never starts a stream; the lease stays the controller's), 5 (the pool reads no catalogue), 12 (no stream URL kept or logged).

## 10. Out of scope
The finder and its 2-category bound (CORE-19c, F2), matching (CORE-19b), grouped Live TV (CORE-19d), the other-sources policy and the controller's `origin` (PLY-28), `PlayContext.origin` (CORE-01b), docs/03 sections (DOC-0020), the account chooser (round 14).

## 11. Open points
1. **PLY-28 (orchestrator):** `PlayHolds` is built and tested but not wired: with one account in use no resolve should go to another account, and wiring it now could change an edge case (a context kept from an account switched away from would open that account again instead of failing UNKNOWN; UNVERIFIED whether any path keeps one). PLY-28 wires it in `app.ts`: `late.resolver` read by the controller's resolver, then `createPlayHolds({ pool: services.pool, data, activeId: services.activeId, log })`, `follow(playback.state)`, `dispose()` at stop.
2. **TL, interpretations of ADR-0020 §1:** a `maintenance` hold that goes while a released `lookup`/`play` hold's idle delay runs lets that delay go on (P9: a clear never cuts a lookup session); an `active` hold that goes last closes at once even then (03 §4.9; P4, P2). The limit counts sessions held only by `lookup` or by nothing (in their idle delay, a played one included) and closes an idle one before one in use (P5). A resolve for the active account lets the `play` hold go (H1).
3. **Behaviour note:** a SecretStore that can't be read during a cache clear now gives "cache not cleared" with its code (or the US-53 failure), where it was treated as "no secrets". No test covered it.
4. UNVERIFIED: memory of several open sessions in the worker on the TVs (each one a provider and a repository); tested on Node only.
