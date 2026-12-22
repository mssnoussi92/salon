# CORE-01c: Contract PR, the handoff's envelope with several accounts (`HandoffEnvelope` version 2, `HandoffAccount`, `PUT`)

| | |
|---|---|
| Release / milestone | v0.2 V2.1, planned for round 14 (OD-16), made in round 15 (07 §4.9 row 30) |
| Priority, size | M; S |
| Lane, author | Contracts; TL (`core/ports`, `core/schemas`), with its consumers in L2, L3, L4 and `apps/web` |
| Reviewer | A different agent, for the consumers: BE-1 (the companion) or BE-2 (`core/app/handoff`) |
| Design PR first? | No: ADR-0012 §3, amended by `DOC-0012b`, is the design |
| Brief written by, date | TL for the orchestrator, 2026-12-22, from ADR-0012, `CMP-02` §3, `CORE-17` §3, the bodies and reviews of #46 and #49 |
| Status | In review (PR #68) |

## 1. Goal
One shape and one schema for what a phone sends to a TV. `CMP-02` and `CORE-17` were built before this contract PR, so the companion and the device each carried a copy of version 2 while core still said version 1. Core becomes version 2 and both copies go. Nothing changes on the wire or on a screen.

## 2. Acceptance criteria (copied, then the task's checks)
- **ADR-0012 §3:** "`{ v: 2, enc: 'none', accounts: [{ sourceType, nickname?, config, secrets }, …] }` // 1 to 20 accounts". "**Nobody reads a v1 envelope.** … The server answers 400 to any other `v`, and stores nothing." "A TV that can't read what it receives says so … and saves nothing."
- **ADR-0012, Consequences:** "`CompanionClient.handoff`'s methods, the error codes and the capabilities don't change."
- **Task 1–2:** core holds version 2, word for word the two copies; both copies go; the client of `CORE-12` refuses handoff calls no more; `calls.ts` loses the shapes it kept only until this contract.
- **Task 3:** "the phone and the TV may run different builds for a while, and staging's companion must keep answering today's app. Tests prove that what #46's and #49's code sent and read is still sent and read, byte for byte, and that a version 1 envelope is still refused as today."
- **Task 4:** the companion's bundle and the first download don't grow.

## 3. Contracts and types
**Proposed in this PR** (contract PR; ADR-0012 AM-28), in `core/ports`:
```ts
export interface HandoffAccount {
  readonly sourceType: SourceType; readonly nickname?: string;
  readonly config: unknown; readonly secrets: SourceSecrets;
}
export interface HandoffEnvelope {
  readonly v: 2; readonly enc: 'none';
  readonly accounts: readonly HandoffAccount[];   // 1 to 20, in the phone's order
}
interface HttpRequest { /* …as now… */ readonly method?: 'GET' | 'POST' | 'PUT' }
```
In `core/schemas`: `HandoffEnvelopeSchema` (version 2 only) and `HANDOFF_MAX_ACCOUNTS = 20`, both as the copies had them.
- **The two copies were the same:** schema, limits and key order. Only the type differed in form: the device wrote it read-only, as ADR-0012 does; the companion inferred it from the schema. The ADR's form is the contract.
- **Not contracts, L3's own:** `HandoffCalls` is now `CompanionClient['handoff']`. `HandoffRequest`, `HandoffHttp`, `HandoffAccountV2` and `HandoffEnvelopeV2` are gone. `CompanionClientLite` is the port without `handoff`.
- **Frozen, unchanged:** everything else in `core/ports`, `core/domain`, `core/data/api.ts`, `core/app/catalogue.ts`.

**`CORE-12`'s client.** Its three handoff methods only refused. They are gone from the client and from its type, rather than made to work there: the calls need Valibot, so the client could only have loaded them lazily, which adds 0.1 KB to the first download for a second way in that nobody uses. `createHandoffCalls` is the one implementation of `CompanionClient.handoff`, in the lazy chunk of S04 and S05, as before.

## 4. Doc sections that apply
ADR-0012 §1, §3, §6, Consequences; 03 §3.4.2 (`HttpRequest`), §3.4.8 (the client), §7.5 (bodies); 04 §7.3 (a port change needs an ADR).

## 5. Files and lane
- **Contracts:** `core/ports/{companion,http}.ts`, `core/schemas/{companion,index}.ts` and their tests.
- **Consumers:** `core/app/handoff/**` (`envelope.ts` becomes `session.ts`, with only the code and the session), `core/app/companion/**`, `server/companion/src/modules/**`, `server/companion/package.json` and three lines of the lockfile (`valibot` was there for the copy), `test-fixtures/src/xtream/transport.ts` (one type), `apps/web/src/{app,handoff-service}.ts` (types only).
- **Docs:** 03 §3.4.2 and §3.4.8, ADR-0012, `docs/adr/README.md`.
- **Must not touch:** screens, words, docs/07, the decisions log.

## 6. Dependencies
`CMP-02` (#46) and `CORE-17` (#49), merged.

## 7. Test plan
- **The wire,** `core/app/handoff/wire.test.ts` and `server/companion/src/modules/handoff-wire.test.ts`: the phone's `PUT`, the companion's answer, what the TV asks and reads, and both refusals of version 1, as literal text. Their commit comes first and passes on the old code; the contract's commit leaves both files as they are.
- **Contract:** `contracts.test.ts` (the exact types), `companion.test.ts` (schema against port, 0, 1, 20 and 21 accounts, versions 1 and 3).
- **By hand, not committed:** old and new phone, old and new companion bundle, old and new TV, all eight ways, on loopback.
- **Added for #46's review:** the wrong-code block lasts a minute from the fifth wrong code, not from an earlier one.
- **Device checks:** none.

## 8. Budgets
First-download JS 142,581 → 142,549 B gzip; `handoff-service` 7,235 → 6,942 B; the companion's `server.mjs` 39,941 → 39,647 B.

## 9. Privacy and safety notes
Non-negotiables 2 and 12: the envelope holds credentials. The schema's refusals still name fields, never values, and nothing here logs. Placeholders in every test.

## 10. Out of scope
A version 3 or encryption (ADR-0012 §4); `Retry-After` on a 429 (#46's review, suggestion 2: it would change the wire); #49's review items; `CompanionClient.index` (`CORE-16`).

## 11. Open points
- **Orchestrator:** 07 §4.9 row 30 and the `DOC-R14` line say this isn't done.
