# CORE-01b: Contract PR, a copy from another account and its origin (`PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId`)

| | |
|---|---|
| Release / milestone | v0.1, round 13 (the Fold 4 part 2, OD-14 item 4 step 1 and its foundations); ADR-0020 §8 row 1. No row in 07 §4 yet: the orchestrator's task of 2026-12-20 |
| Priority, size | M; S |
| Lane, author | Contracts; TL (`packages/core/src/ports/playback.ts` only) |
| Reviewer | A different agent; PLT (L7, the controller and the zapper) and FE (L6, `features/player`, `features/live`) read the consumers' side |
| Design PR first? | No: ADR-0020 (design PR #16) is the design; this PR writes its §6 |
| Brief written by, date | TL for the orchestrator, 2026-12-20, from ADR-0020 §3, §4, §6, §8, OD-14 item 4 and OD-15 |
| Status | In review (PR #23) |

## 1. Goal
Add the two optional fields ADR-0020 needs to play another saved account's copy of what the person chose, and to zap across accounts in grouped Live TV, so `PLY-28`, `US-65` and `US-67` can build on a frozen contract. Nothing behaves differently yet: no caller sets the fields, and the controller, the zapper and the UI ignore them until `PLY-28`.

## 2. Acceptance criteria (copied, not linked)
- **ADR-0020 §6:** "In `packages/core/src/ports/playback.ts` only: … `PlayOrigin` … `ZapEntry.accountId` … `PlayContext.origin`". "Nothing else changes: not the Data API, `CatalogueService`, the domain types, the ids or the error codes."
- **ADR-0020 §8 row 1:** "Contract PR: `PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId` (§6); 03 §3.4.5".
- **OD-14 item 4:** "matching by normalised name, and the source in use is always shown"; "one stream per screen, with the lease released before another account's stream opens; each account counts its own connections".
- **OD-15 items 1–3:** "All accounts" is the default view, every saved account takes part (expired or disabled ones excepted). Read here as: nothing in the chooser or in Home across accounts needs another `ports/playback.ts` field (a Continue-watching item of another account plays as a plain `PlayContext` of that account, with no origin).
- **Checks:**
  - the three additions are exactly ADR-0020 §6's code block, doc comments included; no other contract line changes;
  - type-level tests (`expectTypeOf`): both new fields are optional; a `PlayContext` and a `ZapEntry` written before still type-check, and code written before still reads the new ones; only `origin` and `accountId` were added; `PlayOrigin`'s fields and which are required;
  - `pnpm typecheck` compiles every consumer and every exhaustive record or switch over these types unchanged; `pnpm verify` green; `pnpm knip` no worse than `main`; `pnpm build && pnpm build:check` with the budgets unchanged; CI green.

## 3. Contracts and types
**Proposed in this PR** (contract PR: TL plus PLT and FE review), in `core/ports/playback.ts`, as ADR-0020 §6 writes them:
```ts
export interface PlayOrigin {
  readonly accountId: AccountId;
  readonly itemKey: ItemKey;
  readonly item: ItemSummary;
  readonly seriesId?: string;              // the origin's series: progress and next episode
  readonly langHint?: readonly LangTag[];  // the origin's tags: the progress record's snapshot
}
interface ZapEntry { /* …as now… */ readonly accountId?: AccountId }   // absent: the list's account
interface PlayContext { /* …as now… */ readonly origin?: PlayOrigin }  // present: a copy plays
```
Meaning (the doc comments, abridged): with an `origin`, `accountId`, `item`, `itemKey`, `seriesId` and `langHint` are the copy's (resolve, lease, classifier, `PlayInfo`, banner, track hints); `zapList` stays the origin's; the library writes under `origin.itemKey` with the origin's snapshot; the next episode follows `origin.seriesId`; no busy retry; a zap builds its context with no origin, from `entry.accountId ?? ctx.origin?.accountId ?? ctx.accountId`; previous channel keeps a copy's context whole. **Frozen, unchanged:** everything else in `core/ports`, `core/domain`, `core/data/api.ts`, `core/app/catalogue.ts`.

## 4. Doc sections that apply
- ADR-0020 §3 (other sources, §3.3 the copy's context, §3.9 the library and previous channel), §4.8 (zapping across accounts), §6 (the code block), §7 (who implements what), §8.
- 03 §3.4.5: the types, updated here (a listed edit); its prose about the policy is `DOC-0020`'s.
- decisions-log OD-14 item 4, OD-15.

## 5. Files and lane
- **May write:** `packages/core/src/ports/playback.ts` (the three additions only), `packages/core/src/ports/contracts.test.ts` (type tests), `docs/03-architecture.md` §3.4.5 and its status line, this brief. ADR-0020 §6 only if its code block needed a correction (it did not).
- **Must not touch:** `core/app/playback` (L7: `zap.ts`, the zapper, `next-episode.ts`, the resume saver, the busy retry read the fields in `PLY-28`), `ui/features/*` (L6), docs/05 and ADR-0020's status (`DOC-0020`), docs/07 (orchestrator).

## 6. Dependencies
ADR-0020 (#16, merged; its status line still says Proposed until `DOC-0020` updates it). Unblocks `PLY-28`, `US-65`, `US-67`.

## 7. Test plan
- **Type level** (`packages/core/src/ports/contracts.test.ts`, proved by `pnpm typecheck`, run by Vitest): the `Before` shapes copied from CORE-01 are mutually assignable with the new ones; required keys unchanged; added keys exactly `origin` and `accountId`; `PlayOrigin` has exactly its five keys, three required. A mutation check (making `origin` required) fails these tests.
- **Whole repository:** `pnpm verify` (every consumer compiles, every test unchanged and green).
- **Device checks:** none (no behaviour change).

## 8. Budgets
No bundle change: types only, erased at build. Report the `pnpm build:check` lines in the PR.

## 9. Privacy and safety notes
`PlayOrigin` holds ids and the item's summary, like `PlayContext`: no URL, secret, host or nickname. Non-negotiables at risk later, not here: 4 (one stream: a copy starts through the one lease) and 12 (no `AccountId` or nickname in logs, ADR-0020 §1.4).

## 10. Out of scope
Any behaviour: reading `origin` or `ZapEntry.accountId` in the controller, the zapper, the library, the next episode or the UI (`PLY-28`, `US-65`, `US-67`); the policy prose in 03 and the 05 sections (`DOC-0020`); new error codes or Data API changes.

## 11. Open points
- DL: `US-67` (zapping across accounts) needs the zapper to honour `ZapEntry.accountId`, which ADR-0020 §7 gives to `PLY-28`; §8 lists `US-67` as needing 19d, `CORE-01b` and `DOC-0020` only. Add `PLY-28` (or its zapper part) to `US-67`'s needs, or a grouped row's CH± would play from the list's account.
- TL (`DOC-0020`): ADR-0020's status line and the ADR README still say Proposed although #16 merged.
