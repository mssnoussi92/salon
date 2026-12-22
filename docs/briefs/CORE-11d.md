# CORE-11d: Contract PR, the raw name in a library record (`ItemSnapshot.name`)

| | |
|---|---|
| Release / milestone | v0.1, round 15 (OD-19); asked for by `US-29b` part 2 (#70) |
| Priority, size | S; S |
| Lane, author | Contracts; TL (`core/domain/library.ts`), with its consumer `core/app/library` (L3) |
| Reviewer | A different agent, for L3 and L6 (`ui/features/home` reads it) |
| Design PR first? | No: one optional field |
| Brief written by, date | TL for the orchestrator, 2026-12-22 |
| Status | In review (PR #73) |

## 1. Goal
A saved film or series keeps the provider's raw name beside its clean title, because matching across the accounts reads the raw name. #70 could not change a contract, so it stored the name under a type of its own. The contract gets the field and that type goes. Nothing changes in what is stored, read or shown.

## 2. Acceptance criteria (from the task)
1. `ItemSnapshot` has the field below, word for word. `StoredSnapshot` is gone; `savedNameOf` reads the field without a cast and stays exported.
2. A record written by #70's code, and an older one without the field, are read the same. `cleanSnapshot` still keeps `name` only when it is text.
3. No comment or document says that the field waits for a contract PR, and the export's example (03 §5.4) shows it.

## 3. Contracts and types
**Proposed in this PR,** in `core/domain/library.ts`, `ItemSnapshot`; everything else is frozen and unchanged:
```ts
/** The provider's raw name of a film or a series, when its clean title is another text. */
readonly name?: string;
```

## 4. Doc sections that apply
03 §5.2 (it lists `name` since #70), §5.4 (the export file); `US-29b` §3, §7.

## 5. Files and lane
`core/domain/library.ts`, `core/app/library/{records,snapshot}.ts`, their tests, 03 §5.4, the brief of `US-29b`. **Must not touch:** `ui/features/home` (`US-69b` part 2 is there), docs/07, the decisions log.

## 6. Dependencies
`US-29b` part 2 (#70), merged. `US-29b` part 3 starts after this.

## 7. Test plan
`stored-name.test.ts`: the rows of #70 as literal text, stored and read. Its commit comes first and passes on #70's code; the contract's commit leaves it as it is. `contracts.test.ts`: the type, and a record without the field.

## 8. Budgets
Types only: the bundles don't change.

## 9. Privacy and safety notes
The raw name is the provider's text, in the household's own library, as #70 stores it. Invented names in the tests.

## 10. Out of scope
Cleaning the titles saved before #70 (`US-29b` part 3, §10.5 of its brief); the export itself (`LIB-08`).

## 11. Open points
None.
