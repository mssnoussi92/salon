# CORE-01e: Contract PR, what an index build is doing, why it failed, and a way to stop it (`IndexStatus.step`, `IndexStatus.error`, `CompanionClient.index.cancel`)

| | |
|---|---|
| Release / milestone | v0.2 V2.2, before `CORE-16` (07 §5 row 13) |
| Priority, size | M; S |
| Lane, author | Contracts; TL (`core/ports/companion.ts`), with its consumers in L3 and L4 |
| Reviewer | A different agent, for the consumers: BE-2 (`CORE-16`) or BE-1 (`CMP-03a`) |
| Design PR first? | No: [CMP-03a](CMP-03a.md) §3 is the design, accepted in principle in the review of #91 |
| Brief written by, date | TL for the orchestrator, 2026-12-23 |
| Status | In review (PR #97) |

## 1. Goal
A device must be able to say what a build is doing and why one failed, and to stop one when a film starts. The companion's design has all three; the contract didn't. No screen and no service: `CORE-16` uses them.

## 2. Acceptance criteria
- Exactly three members are added to `core/ports`, with comments that say what they mean. No other contract line changes.
- `builtAt` present = the index can be searched, whatever the state. `step` only while `building`. A stopped build is `failed` **without** `error`.
- `cancel` is `POST /api/v1/index/builds/<indexId>/cancel` with `{}`; 204, also when nothing runs.
- `ensure` tells "later" (503 `build-running`, `Retry-After`) apart from "not there".
- A `step` or an `error` that a newer server added is dropped, and the rest of the status is read.
- The first download doesn't grow.

## 3. Contracts and types
**Proposed in this PR:**
```ts
interface IndexStatus { /* …as now… */
  readonly step?: 'categories' | 'live' | 'movie' | 'series' | 'saving'; readonly error?: ErrorCode }
interface CompanionClient { readonly index: { /* …as now… */ cancel(indexId: IndexId): Promise<void> } }
```
**"Later" needs no new member:** `ensure` rejects with `COMPANION_UNAVAILABLE`, `httpStatus: 503` and `retryAfterMs`, two fields `AppError` already has. `retryAfterMs` is what says "ask again then".

**Not contracts, L3's own:** `IndexStatusSchema` (`core/schemas`) and `createIndexCalls` (`core/app/companion`): `ensure`, `status` and `cancel`. The client of `CORE-12` had four `index` methods that only refused. They are gone, as its handoff methods went in [CORE-01c](CORE-01c.md): a fifth would have been paid for in the first download, and the real calls need Valibot, so they belong in a lazy chunk. `search` and `items` come with the routes that answer them (`CMP-03b`, `CMP-05`).

## 4. Files
`core/ports/companion.ts`, `core/schemas/{companion,index}.ts`, `core/app/companion/**`, their tests; `core/app/handoff/calls.ts` (two helpers move to `core/app/companion/answers.ts`, unchanged); `server/companion/src/modules/search-index/types.ts` (`IndexAnswer` is the contract's type now). Docs: 03 §3.4.8 and §6.2, ADR-0011 and `docs/adr/README.md` (AM-32), one line of `CMP-03a.md` §3.

## 5. Tests, budgets, privacy
- **Tests:** the exact types and that nothing else changed (`contracts.test.ts`); the schema against the port, unknown values, wrong ones; each call's request and what each answer means. No device checks.
- **Budgets:** first-download JS 147,828 → 147,780 B gzip; the lazy `capabilities-body` and `handoff-service` +37 and +40 B.
- **Privacy** (rules 2, 12): `ensure` sends the account's login. Nothing here logs, and a refusal names fields, never values.

## 6. Out of scope, open points
- When to ask, to stop and to ask again, and the words: `CORE-16`, `US-37`. The routes: `CMP-03a`, PR 4.
- **TL / `CORE-16`:** a dropped `error` leaves `failed` without a reason, which reads as "stopped". Reading it as `UNKNOWN` would keep the two apart.
