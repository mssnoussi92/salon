# CHORE-BUDGET-1: Split the CSS budget; where the CSS and the first download go

| | |
|---|---|
| Release / milestone | v0.1, round 12 (OD-14: the Fold 4 first) |
| Priority, size | E; S (an orchestrator chore, no row in 07 §4) |
| Lane, author | L1 Toolchain and infra; OPS. Listed edits: the B6 line of docs/04; CSS slimming in FE-1's `ui/styles` and `ui/components` if any is safe |
| Reviewer | A different agent; **the tech lead accepts the numbers** |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-19 |
| Status | In review (PR #17) |

## 1. Goal
The "CSS, all files ≤ 30 KB" budget stands at 29.9 KB, so the next screen breaks it, and the Fold 4 layouts (UI-06b) and the player work need room. Measure where the CSS goes, remove duplication where it is cheap and safe, and split the budget: the entry CSS (it blocks the first paint) keeps a tight limit, the total over lazy screens gets headroom. Report the first-download JS and what could leave it. No product change.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. The CSS is measured per built file, gzip, entry and lazy apart; the numbers are in the PR.
2. Real duplication is removed where it is cheap and safe, with no visual change, proved; or the PR shows why there is none worth removing.
3. `tools/check-budgets.ts` holds the entry CSS to a budget no higher than today's 30 KB, and all the CSS to a higher total, with the reason for each number.
4. docs/04's budget line matches; the PR says the tech lead must accept the numbers.
5. The first-download JS is reported (144.5 / 150 KB on `main` 7e33a10), with a proposal, not a change, of what could leave it.
6. `tools/check-budgets.test.ts` tests the new lines. `pnpm verify`, `pnpm build && pnpm build:check` green; knip no worse.

## 3. Contracts and types
None. `BUDGETS` (tools, not a contract) gains `entryCss: 15 * KB`; `css` becomes `45 * KB`.

## 4. Doc sections that apply
- PRD §5.1 resource budgets: "CSS, compressed ≤ 30 KB" (see §11: it needs the same change).
- 04 §1.5 B6 (budgets in gzip), §2.2 (first-download estimate), §7.6 G9.
- 03 §1.3, 04 §1.6: the engine floor (Chromium 79), which the CSS output must meet.

## 5. Files and lane
- **Writes:** `tools/check-budgets.ts` and its test, `.github/pull_request_template.md` (its budget line), this brief (L1).
- **Listed edit:** docs/04 §1.5 B6.
- **Not touched:** product code, any stylesheet (§11), `docs/07` (the orchestrator's: its §5 size row is in the PR body), docs/02 (the PO's).

## 6. Dependencies
FND-08 (`check-budgets`), merged. UI-06b and the player items of this round build on the new numbers.

## 7. Test plan
- **Unit (`tools`):** the entry CSS is the entry's and its static imports' stylesheets, a lazy screen's is not; all the CSS counts both; each line fails one byte over its limit and passes at it; a lazy stylesheet fails only the total; an entry stylesheet over 15 KB fails only the entry line; a stylesheet two first-download chunks list counts once; the CLI table prints both lines.
- **Build:** `pnpm build && pnpm build:check` prints the new lines; the built CSS is byte-identical to `main`'s (sha256 of every `.css`), so no screen can look different.
- **Device checks:** none.

## 8. Budgets
This item sets them: **entry CSS ≤ 15 KB** (11.8 today), **all CSS ≤ 45 KB** (29.9 today). Unchanged: first-download JS 150 KB, 60 KB per lazy chunk, 50 KB images, 400 KB first load, 5 KB licence list.

## 9. Privacy and safety notes
None: build tooling only, no data, no host. Non-negotiable 8 (the engine floor) came up while reading the CSS output (§11).

## 10. Out of scope
Moving code out of the first download (proposed in the PR only). Rewriting feature stylesheets. A CSS engine-floor gate. A per-screen CSS limit.

## 11. Findings and open points
- **Where the CSS goes:** 24 files, 29.9 KB gzip. Entry, 8 files, 11.8 KB: `index` 6.4 (tokens, base, focus ring, states, the shell, the header, the kit's rows, fields), button 1.2, choice 1.1, feedback 0.7, overlays 0.7, badges 0.6, virtual list 0.6, artwork 0.5. Lazy, 16 files, 18.1 KB: the player 2.9, then 0.5 to 1.5 each.
- **Duplication is small; the file split costs more.** All 24 files gzipped as one come to 19.2 KB: 10.7 KB of the 29.9 is gzip restarting its dictionary in each file. Declaration blocks repeated across files add up to 14 KB before compression, nearly all single spacing margins (the no-`gap` rule). Inside the entry CSS the largest repeat is 208 bytes before compression. The largest real duplicate is browse and live's two-pane layout (19 blocks, 2 KB before compression, about 30 % of each file), in two feature lanes and reworked by UI-06b now. So **no stylesheet changes in this PR**: in shared styles the saving would be under 0.1 KB gzip, against a cascade risk.
- **Pre-existing bug, engine floor (for the orchestrator):** Lightning CSS turns 4 selector lists that hold `:global(.is-focused)` into `:is(…)`, which Chromium 79 drops (`:is()` is Chromium 88). Three are in `components/rows.module.css` (episode/channel, account, order rows), one in `features/diagnostics/diagnostics.module.css`. On the TVs these focused rows keep grey secondary words on the white focus fill. Fix: one rule per selector, as `choice.module.css` does; then a `build:check` gate against `:is(`/`:where(` in the built CSS.
- **PRD §5.1 (PO), open:** its row "CSS, compressed ≤ 30 KB" must change as B6 did (entry ≤ 15 KB, all files ≤ 45 KB), or the tool now allows more than the PRD. Until the PO and TL accept, this PR is a proposal.
- **UNVERIFIED:** the headroom estimate (about 1 KB gzip per new lazy stylesheet) and the first-download savings in the PR body.
