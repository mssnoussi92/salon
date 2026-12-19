# Work-item briefs

One brief per backlog item, as `docs/briefs/<ID>.md` (for example `docs/briefs/US-20.md`, `docs/briefs/CORE-04b.md`). A brief is what an implementation agent reads, together with [`AGENTS.md`](../../AGENTS.md), to do the item **without loading the whole planning set** (CTO review M-9, decisions log OD-03).

## Rules
- **Written when the item becomes Ready**, as part of the Definition of Ready ([`07-delivery-plan.md`](../07-delivery-plan.md) §8.1). The tech lead (TL) writes technical items; the product owner (PO) writes story items; the other one reviews it.
- **At most two pages** (about 120 lines). If it needs more, the item is too big: split it.
- **Self-contained.** Copy what the agent needs: the acceptance criteria word for word, the exact types and error codes, the budgets. Links are for background, not for required reading. Section 4 lists the only document sections the agent may need to open.
- **Faithful.** A brief never changes a decision. If writing it shows that two documents disagree, apply the precedence rule (`AGENTS.md`) and tell the orchestrator; don't pick a side quietly.
- **Placeholders only.** No real credentials, hosts, user names, tailnet names or category names (ADR-0001).
- **Kept current.** If the scope changes during review, the brief is updated in the same PR. When the item is Done, its status line says so; the brief stays as the record.
- **L items with design judgment** (`US-11a` focus engine, `UI-04` virtualiser, `PLY-01a` PlaybackController, `CMP-03a` index builds, and any other the TL names) get a brief for the **design PR** first (interfaces and tests, no implementation), then a second brief, or an updated one, for the implementation.

## Template
Copy everything below the line into `docs/briefs/<ID>.md` and fill in every section. Write "none" rather than deleting a section.

---

```markdown
# <ID>: <title>

| | |
|---|---|
| Release / milestone | Step A · v0.1 M<n> · v0.2 V2.<n> |
| Priority, size | M · S · E · C; S · M · L (07 §4.0) |
| Lane, author | L<n> <lane name>; <role> (FE-1, BE-2, PLT, …) |
| Reviewer | <role, a different agent>; the TL also reviews contract, security, infra and dependency changes |
| Design PR first? | yes / no |
| Brief written by, date | TL or PO, YYYY-MM-DD; reviewed by <PO or TL> |
| Status | Ready · In progress · Done (PR #n, buildId) |

## 1. Goal
Two or three sentences: what changes for the household or for the code base, and why now.

## 2. Acceptance criteria (copied, not linked)
Copy each criterion word for word from its source and keep its ID, for example:
- **US-20 AC3** (PRD §4, E3): "…"
- **Exit criterion M2-2** (07 §4.3): "…"
For technical items without a PRD story, write each criterion as a check that passes or fails.

## 3. Contracts and types
- The exact TypeScript signatures, IDs and error codes the item implements or consumes, pasted from `core/ports`, `core/domain` or the Data API.
- Say whether each one is **frozen** (consume it as is) or **proposed in this PR** (then it is a contract PR: TL plus one agent per consuming lane review it).
- Data shapes (stored records, `version.json`, beacon parameters, capability rows) with an example using placeholders.

## 4. Doc sections that apply
The only sections the agent may need, each with one line on why:
- ADR-00NN §n: …
- 03 §n.n: …
- 05 §n.n (screen S<n>, state …): …

## 5. Files and lane
- **May write:** paths inside the lane.
- **Must not touch:** paths of other lanes; cross-lane changes go through a PR to that lane's owner (07 §7.2).
- **New files:** names and where they go.

## 6. Dependencies
- Items that must be Done, or the fake to code against meanwhile.
- Gate 0 results it relies on (check ID, value, from `docs/09-gate0-results.md`).

## 7. Test plan
- **Unit / component / browser-mode:** what each level proves, and the fixtures or mock-provider scenarios used.
- **E2E:** only if the item is a P1 journey or a TV-only behaviour (Back, focus, zap): spec name and tag (`@p1`, `@tv`).
- **Device checks** for the next owner session (they make the item "Done, device pending").
- Every bug fix adds a test that reproduces it.

## 8. Budgets
The numbers that apply, copied: first-download and per-screen size (gzip), timings from PRD §5.1, element count (≤ 1,500 in TV mode), memory, request concurrency. "None" is a valid answer.

## 9. Privacy and safety notes
- Does the item touch credentials, a new host, logs, storage, URLs or reports? How does it stay redacted?
- Which non-negotiables in `AGENTS.md` are most at risk here (for example 4: one stream; 5: no full list; 9: QA account on staging only)?
- New network hosts must be on the allowlist (US-58 AC1).

## 10. Out of scope
What a reasonable agent might add but must not.

## 11. Open points
Questions for the TL or PO, and UNVERIFIED assumptions, each with who answers it.
```

---

## Writing a good brief: checklist
- [ ] An agent could finish the item from this brief and `AGENTS.md` alone.
- [ ] Every acceptance criterion is copied, with its source ID.
- [ ] Types are exact, and frozen or proposed is stated.
- [ ] The test plan says which level proves each criterion.
- [ ] Budgets and privacy notes are filled in, even if the answer is "none".
- [ ] Two pages or less.
