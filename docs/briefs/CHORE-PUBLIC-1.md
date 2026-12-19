# CHORE-PUBLIC-1: Prepare `main` to become the first commit of the public repository

| | |
|---|---|
| Release / milestone | v0.1 (side run next to US-07, US-08, US-10) |
| Priority, size | E; S (an orchestrator chore for OD-12, no row in 07 §4.3) |
| Lane, author | L1 Toolchain and infra; OPS. For this item OPS also edits the doc lines named in §5, as the orchestrator authorised |
| Reviewer | A different agent; the TL also reviews (infra, a gate) |
| Design PR first? | no |
| Brief written by, date | OPS for the orchestrator, 2026-12-18 |
| Status | In review (PR #122) |

## 1. Goal
Owner decision OD-12 (decisions-log, merged as #120): the code becomes public through a fresh repository `salon` made from one commit of the cleaned `main`; the current repository becomes the private `salon-archive`. Before that commit exists, `main` must hold no household details, transcripts must stop being committed, a gate must keep such details from coming back, and the docs must stop calling the repository private.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **LAN addresses:** `git grep -n -E '192\.168\.[0-9]+\.[0-9]+'` finds no real LAN address in a tracked file. Placeholders `<router-address>`, `<pve1-address>`, `<salon-address>`, `<lan-subnet>` (or `<lan-address>`), used consistently in docs/00, docs/06, `tools/gate0-probe` (README, `index.html`), `infra/local.env.example`, the Caddyfile comment, `tools/deploy.test.ts` and anything else the grep finds. The documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) and the scanner's own fake addresses (`tools/sec08-scan.test.ts`) stay. A value needed at run time comes from the git-ignored `infra/local.env`; `infra/render.sh`, `infra/bin/infra-push.sh` and `scripts/deploy.sh` still work: their tests pass and their `--dry-run` runs (never a real push or deploy).
2. **Transcripts:** the files in `infra/transcripts/` are removed from the index (`git rm --cached`; the orchestrator keeps a copy, the archive keeps the history); `infra/transcripts/` is fully git-ignored; docs/06 (§8.1 and nearby), `infra/README.md`, the messages of `infra-push.sh` and `review-transcript.sh`, `docs/briefs/FND-04.md` and docs/09's links no longer say reviewed transcripts are committed (they are kept on the laptop; the ones before OD-12 are in the private `salon-archive`). `docs/decisions-log.md`, docs/07 and `AGENTS.md` are not edited.
3. **Privacy gate:** a mode of `tools/sec08-scan.ts` scans every tracked text file (`git ls-files`) for private or tailnet IPv4 addresses, `*.ts.net` names that are not placeholders (`TAILNET`, `<tailnet>`, `tailXXXX`), home-folder paths (`/home/<name>/`, `/Users/<name>/`; generic ones such as `/home/deploy` allowed) and e-mail addresses outside an allowlist (GitHub noreply, `noreply@anthropic.com`, example domains; systemd units such as `name@instance.service` are not e-mails). The scanner's own fixtures are allowlisted. A finding names the file, line and rule, never the matched text. Unit tests. It runs in `pnpm verify:fast` (the pre-push hook) and in CI (`ci.yml`) as `pnpm sec08:repo`, and passes on this branch.
4. **Wording:** "private repository `salon`" and the like in docs/00, docs/04, docs/06 and anywhere else outside the three files above become the public repository (OD-12); where a doc gave a reason for keeping it private, it says what OD-12 changed.
5. **Nothing else:** no product code change beyond test lines that hold an address.

## 3. Contracts and types
None (no contract touched). New in `tools/sec08-scan.ts` (L1): the `repo` scope; `scanRepo(repoRoot, files): Finding[]`; `REPO_ALLOWED_FILES`; the rule ids `home-path` and `email` added to `RuleId`.

## 4. Doc sections that apply
- decisions-log OD-12: the decision and its rules (household details, transcripts, the gate).
- 06 §3.7 (the `infra/` tree, `.gitignore`), §6.4 (logs), §7 (checklist), §8.1 (how every step runs), §8.2 step 0 and Handover.
- 04 §7.4 and §7.6 (the pre-push hook, gate G11), and "Where CI runs".

## 5. Files and lane
- **May write (L1):** `tools/sec08-scan.ts` and its test, `tools/deploy.test.ts` (one address), `tools/git-hooks/pre-push` (comment), `tools/eslint-rules/create-rule.ts` (comment), `tools/gate0-probe/{README.md,index.html}` (addresses only), `package.json` scripts, `.github/workflows/ci.yml`, `.gitignore`, `.prettierignore`, `infra/**`.
- **Doc lines (authorised for this item):** docs/00, 02, 03, 04, 06, 08, 09, `docs/adr/0002`, `docs/adr/0015`, `docs/briefs/{FND-04,FND-09}.md`, this brief.
- **Must not touch:** `docs/decisions-log.md`, docs/07, `AGENTS.md`, product code, the accounts side run's files.

## 6. Dependencies
OD-12 merged (#120). Runs next to US-07, US-08 and US-10 and shares no file with them.

## 7. Test plan
- **Unit (`tools`):** `sec08-scan.test.ts`: each rule fails on a planted value and passes its placeholders and generic values; the allowlist; findings carry file, line, column and rule but never the text; binary files, symbolic links and deleted files are skipped; `main(['repo'])` scans tracked files only, fails without printing, and needs a git work tree. `deploy.test.ts` with the documentation address.
- **Scripts:** `bash -n` and `shellcheck` on the infra scripts; `infra/render.sh --env infra/local.env.example`; `infra-push.sh --dry-run` for a host and a CT step (with a throwaway `local.env` copied from the example); `scripts/deploy.sh --dry-run`.
- **Gates:** `pnpm sec08:repo` clean; `pnpm verify`; `pnpm build && pnpm build:check`; `pnpm knip` no worse than `main`.

## 8. Budgets
None (no web-bundle change). The scan of about 1,200 tracked files takes well under a second.

## 9. Privacy and safety notes
- The point of the item: no LAN address, home folder, tailnet name or e-mail in a tracked file. The scanner never prints what it matched (AGENTS.md rules 2 and 12).
- `infra/local.env.example` holds documentation addresses (RFC 5737), so it still parses, renders and drives the deploy tests; its comments name the placeholders.
- Removing the transcripts from the index doesn't remove them from history: the fresh repository (one commit) leaves the history behind, as OD-12 decided.

## 10. Out of scope
Rewriting history; creating the new repository or renaming the old one (orchestrator, after the side run); a licence (owner, OD-12 item 7); removing the server's layout or the router model from docs/06; redaction of LAN addresses and home folders by `review-transcript.sh` (proposed in the PR, not done).

## 11. Open points
- docs/07 (§1 working agreement rule 7, row INF-3) and decisions-log (C-16, D-6) still say transcripts are committed; OD-12 supersedes them (orchestrator's files).
- Whether the router model (FRITZ!Box) and the server model in docs/00 and docs/06 count as "what the design needs" under OD-12 item 4 (owner).
