# DOC-R15: the documents brought in line with rounds 14 and 15 (the library and the rails across the accounts)

| | |
|---|---|
| Release / milestone | v0.1, round 15's technical part (OD-18 item 3); follow-up of #53, #56, #58, #59 and #60 |
| Priority, size | M; S |
| Lane, author | TL (docs/03, docs/adr, docs/05's wording), with docs/07's rows for this round's items as the orchestrator's listed edit |
| Reviewer | A different agent: BE-2 (docs/03 and ADR-0020 against the code), or FE-3 (05 §4.7, which `US-69c` builds from) |
| Design PR first? | no: documents only, no code |
| Brief written by, date | TL for the orchestrator, 2026-12-22, from the open points of those PRs' briefs and reviews |
| Status | In review (PR #61) |

## 1. Goal
Rounds 14 and 15 built things the documents don't name, or describe otherwise. This item writes down what is on `main`, so that `US-69b`, `US-69c` and part 2 of `US-29b` start from documents that are right.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **docs/03** §2.3, §3.4.4 and §3.5 name `AccountsLibrary`, `LibraryStore.onStored` and `GroupedTitles` with `grouped-lists.ts`; §3.4.1: `cleanTitle`'s result has `langTags`; §6.4: `/api/*` answers 404 where the companion isn't installed, and 502 where it is installed and its channel has no release (production today).
2. **ADR-0020** §10.2: Up next also takes a series whose last episode is watched (US-34 AC2); §10.8: each other library is read whole; §11.2 and **05 §4.7**: the **From:** switch shows from two sources on, not two accounts, and a chosen source stays chosen when the account in use changes under "All accounts". A dated amendment line.
3. **docs/07:** a row for `CORE-19f`, and the state of `CORE-11c`, `CORE-19f` and `US-29b` part 1 (merged, nothing wired), in the form of the rows beside them. Nothing else in 07.
4. **docs/05** §4.3: `#/send` without the companion, as built in `US-05b`; §4.17: the status line names all the accounts of the server. The PO keeps what is built in both.
5. Every new sentence is checked against the code on `main`.

## 3. Contracts and types
None changed. The shapes added to 03 §3.4.4 are L3's own, copied short from `core/app/sources/types.ts`, `core/app/library/accounts-library.ts` and `library-repository.ts`.

## 4. Doc sections that apply
The ones above; with them, for the same facts: 03 §3.6 (the `#/send` row) and §4.11 (Home's row), 05 §4.3.2 (the words), §5.5 and §8.2 (the source switch), the ADR README (AM-26).

## 5. Files and lane
- **May write:** docs/03, docs/05, docs/07 (the rows above), ADR-0020, the ADR README, this brief.
- **Must not touch:** code; `AGENTS.md`, `docs/decisions-log.md`, docs/06 (what they need is in the PR body); docs/02 (the PO's: one proposal in the PR body).

## 6. Dependencies
#51, #53, #56, #58, #59, #60: merged. `CHORE-LIB-15` and `CHORE-TITLE-15` run at the same time in `core`: nothing here describes what they may change (the turns, what `onStored`'s listeners skip, words between pipes).

## 7. Test plan
- `pnpm format:check`, `pnpm sec08:repo`, the pre-push checks, CI.
- A throwaway script over the changed files: each table row has its header's number of cells, relative links and their files exist, and every French and English word added to 05 is the app's own message where the app has one.
- **Device checks:** none.

## 8. Budgets
None (no code).

## 9. Privacy and safety notes
Placeholders only. The server's state is told as docs/06 already tells it: no address, no tailnet name.

## 10. Out of scope
Any code or screen; the state of round 14's other rows in 07; 03 §2.3's missing `LibraryLanguages`; the open points in the PR body.

## 11. Open points
See the PR body: the lines `AGENTS.md`, the decisions log, docs/06 and docs/02 would need, and what the check against the code found elsewhere.
