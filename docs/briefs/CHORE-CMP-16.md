# CHORE-CMP-16: A list is weighed before it is parsed

| | |
|---|---|
| Release / milestone | v0.2 V2.2 (07 §5 row 11a), before `CORE-16` lets a device ask for builds |
| Priority, size | E; S |
| Lane, author | L4 Companion; BE-1 |
| Reviewer | The TL (ADR-0011 §1: a worker or a child process) |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-23, from the review of #98 (remark 5) and AM-33 |
| Status | In review (PR #108) |

## 1. Goal
A provider can end the whole companion, a phone's transfer to a TV included: `JSON.parse` of 15 MB of `[[],[],…` takes far more memory than the text, outside the reach of the worker's heap limit. So each answer is weighed while it arrives, and one that would need too much is refused before it is parsed. That build fails, and nothing else.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-23)
1. "one pass over the text that counts what costs memory (objects, arrays, values, long strings, characters outside Latin-1 that double a string's size), an estimate of the heap it will need, and a refusal above a limit (the state's error: `CATEGORY_TOO_LARGE`), so that no answer of a provider can abort the process."
2. "Outside strings only: a title full of brackets is not an array; escaped quotes."
3. "Measure first: the real cost per value kind on Node's version here […] in the worker with its real limits; keep the table in the pull request."
4. "The two catalogues, and one a quarter larger than the largest known, must pass with room; every shape that aborts today must be refused."
5. "Its own cost: at most 100 ms for 24 MB."
6. "Say what remains possible after this", and propose the wording for ADR-0011 §1: a worker or a child process.

7. Found while measuring, and the same defect: the step after the parsing ended the process too, for 12 MB of films with 30 new words or 30 categories each. The file's maker gets limits, and the matcher's rows are weighed before they are packed.
8. Found by the review of #108, and the same defect again: 100 MB of category names in three lists, when the file's header is written, and one key of 60 MB with an escape in it. The categories are counted while they are read, by what they take of the header, and a key has the limit of a string.

## 3. Contracts and types
None changed. `CATEGORY_TOO_LARGE` is a frozen code; the log line's `details` says `too-heavy`, a fixed word.

## 4. Doc sections that apply
`server/companion/src/modules/search-index/DESIGN.md` §6 (the worker's memory), §7, §9; ADR-0011 §1, §6; ADR-0010 §3; 03 §7.2.

## 5. Files and lane
- **Writes:** `server/companion/src/modules/search-index/weigh.ts` (new) and the build's files that use it (`outbound.ts`, `build.ts`, `index-worker.ts`, `index-file.ts`), their tests, `DESIGN.md`.
- **Must not touch:** `module.ts` and the search route (`CMP-03b`), `core/sources`, `core/data`.

## 6. Dependencies
`CMP-03a` (#91, #92, #93, #98, #100): merged.

## 7. Test plan
- **Unit:** what each kind of value weighs, brackets and quotes inside strings, escapes, an answer cut anywhere between two chunks.
- **Against the engine:** each hostile shape is parsed in a process of its own, and takes no more than its weight. This is the test that a new Node has to pass.
- **The real worker:** the shapes that ended the process are a failed build with `CATEGORY_TOO_LARGE`, and the next build is good.
- **`pnpm companion:memory`,** both catalogues: the peak is not higher than before.

## 8. Budgets
At most 100 ms for 24 MB; the build's peak stays under 300 MB (ADR-0011 §6). The web app isn't affected.

## 9. Privacy and safety notes
Rules 12 and 13. The weigher keeps numbers, never a text; a refusal is a code and a fixed word.

## 10. Out of scope
A streaming parser (it needs another `HttpResponse`), a child process, the search route.

## 11. Open points
- **TL, in the review:** the wording of ADR-0011 §1 and AM-37 (the worker stays), and the new limit: about 100,000 films in one list, where the build managed 115,000 before (`DESIGN.md` §7).
- **UNVERIFIED:** CT 110's own times (`CMP-04`), and that the kernel's kill of a child process would stop the unit (`DESIGN.md` §6).
