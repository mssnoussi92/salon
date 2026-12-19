# FND-10b: Working agreement, rest (PR template, lane map, bug template, device checklists)

| | |
|---|---|
| Release / milestone | v0.1 M0 |
| Priority, size | E; S (07 §4.1 row 10) |
| Lane, author | QA + DL; written by OPS for the orchestrator (`.github/` is L1, `docs/qa/` is L9) |
| Reviewer | A different agent; QA reviews `docs/qa/`, the DL the rest |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-08; to be reviewed by the DL |
| Status | Done (PR #10, merged 2026-12-08) |

## 1. Goal
Finish the working agreement that `FND-10a` started (`AGENTS.md`, the brief template): every PR carries the same checklist, every agent can look up who owns a path, every defect is filed the same way with a severity, and every device session starts from the same checklist.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.1 FND-10b:** "Working agreement, rest: PR template (budgets, SEC-08, "ADR needed?", "port changed?", mock-data screenshots), the lane map as a document, bug template with severities, device checklist templates in `docs/qa/`"
- **07 §8.2 DoD:** "The PR checklist is complete: budgets, SEC-08, "ADR needed?", "port changed?", a trace or screenshot for UI changes **with mock data only**."
- **07 §9.10 Template:** "device and browser, `buildId`, UI mode and language; steps, expected and actual; the **Diagnostics report text** (already redacted) or the `/qa/r` run ID; a photo or video if visual; severity (§8.5)."
- **07 §8.5 severities:** P1 Blocker, P2 Major, P3 Minor, P4 Trivial, with their meaning and rule.
- **Orchestrator:** PR template with Refs, budgets, SEC-08, "ADR needed?", "port or contract changed?", mock-data-only screenshots, an UNVERIFIED list; `docs/lanes.md` links to AGENTS.md and 07 §7 rather than duplicating; `.github/ISSUE_TEMPLATE/bug.yml`; one checklist file each for TV, iPhone and desktop in `docs/qa/`, from 07 §9.5 and §9.9. The templates render on GitHub (UNVERIFIED until merged).

## 3. Contracts and types
- **Severity names:** 07 §8.5 names them **P1–P4** (the orchestrator's task said S1–S4). The bug form uses P1–P4 so that one name is used everywhere (§8.3, §9.6, §9.10 already say P1, P2, P3). Nothing to propose.
- The bug form has no free-form credential field; it asks for the Diagnostics report (already redacted) or the `/qa/r` run ID, and a required "no credentials, hosts, tailnet names or personal data" tick.

## 4. Doc sections that apply
07 §1.2 (PR workflow), §7.1–§7.2 (lanes, hotspots), §8.2 (DoD), §8.5 (severities), §9.5 (device matrix), §9.9 (checklists per milestone), §9.10 (defect handling); AGENTS.md (lanes, non-negotiables); 04 §7.4 (PR titles); 02 §5.1 (budgets).

## 5. Files and lane
- **New:** `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/bug.yml`, `docs/lanes.md`, `docs/qa/checklist-tv.md`, `docs/qa/checklist-iphone.md`, `docs/qa/checklist-desktop.md`.
- **Changed:** `AGENTS.md` and `docs/README.md` (one link each to `docs/lanes.md` and `docs/qa/`).

## 6. Dependencies
FND-01 (the repository exists). Labels (`bug`, `sev:*`) belong to `FND-01`; the form asks GitHub for the `bug` label, which GitHub skips if it does not exist (UNVERIFIED).

## 7. Test plan
- `bug.yml` parses as YAML and follows the issue-forms schema (keys checked by hand).
- After the merge, the orchestrator opens "New issue" and "New pull request" once to see both templates render (UNVERIFIED until then).
- No device checks: the checklists are used in the next owner session.

## 8. Budgets
None for the item. The PR template repeats the size budgets (150 KB first JS, 60 KB per screen, 30 KB CSS, 400 KB first load, gzip).

## 9. Privacy and safety notes
Every template repeats non-negotiable 2: no real credentials, provider hosts, user names, tailnet names or personal data in PRs, issues, screenshots or checklist notes; screenshots use mock data only; device photos must not show the TV's account screens.

## 10. Out of scope
Labels and the Project board (`FND-01`); the milestone report template; filling in any checklist; changing a severity rule or a checklist line (those belong to 07).

## 11. Open points
1. **Labels (DL, `FND-01`):** a `bug` label and one per severity (`sev:P1` … `sev:P4`) would let the board filter; issue forms cannot set a label from a dropdown, so triage sets the severity label by hand.
2. **CODEOWNERS:** not added. All agents act through the owner's single GitHub login (DL-15), so GitHub cannot request reviews per lane; `docs/lanes.md` is the lookup instead.
3. **Paths 07 §7.1 doesn't name (DL):** `apps/web/vite.config.ts` and `apps/web/package.json` are marked L1 (the build, `FND-07`), the rest of `apps/web/src/` L5 (the composition root). Both marked "proposed" in `docs/lanes.md`.
4. **Filled-in checklists (DL, QA):** where a completed session record lives (an issue per session, or the milestone report). The templates say "the session record" until then.
