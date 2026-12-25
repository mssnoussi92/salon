# CHORE-SEC-22: SEC-08 scans what is pushed, not only the files checked out

| | |
|---|---|
| Priority, size | E; S |
| Lane, author | L1 Toolchain and infra; OPS |
| Reviewer | A different agent |
| Brief written by, date | OPS for the orchestrator, 2026-12-25 |
| Status | In review (PR #183) |

## Goal
The repository is public (OD-12), so a push publishes. SEC-08 read the files that were checked out, and the review of #178 pushed two things past it to a local remote: an address in one commit that the next commit removes, and a branch that wasn't checked out. CI never sees the first, and sees the second only once it is public.

## Acceptance criteria
1. `node tools/sec08-scan.ts push <address>` takes git's lines from stdin. For each ref that isn't deleted it reads the commits that the remote doesn't have: the files each one adds or changes, their paths (a submodule's too), the messages, and who wrote and committed them. The rules are the `repo` rules, and for the fixtures also theirs, on their paths too. Binary files are skipped, as before; UTF-16 is read, and a file whose name says text but that can't be read as text is a finding. In an author's or committer's address, a computer's name (`user@laptop`) is a finding too; GitHub's no-reply addresses aren't.
2. The hook runs it before the question to the build container, in every case, with and without `SALON_BUILD_BOX`. A finding refuses the push. So does anything that can't be read.
3. A finding names the commit, the file and the rule, never the text it found. When the file's path holds that text, its id stands for it (`git show <id>`).
4. Commits that are on the remote already are not read: a merge of `main` brings nothing new. The remote itself says what it has (`git ls-remote`), not the tracking refs, which can hold what was never pushed there. A commit it has that isn't in this clone can't be left out: more is read, never less. No answer refuses the push.
5. Under 5 s on a usual branch (10 commits, 50 files) on a quiet laptop.
6. `build-box.sh --free` gives up after 20 s on a container that is alive but stuck, and answers 75.

## Files and tests
`tools/sec08-scan.ts`, `tools/git-hooks/pre-push`, `infra/bin/build-box.sh`, their tests, and the lines on the hook in docs/04 §7.4, §7.6 and docs/06 §1.8. The hook's tests are real pushes to a local bare remote; the two cases of the review come first.

## Good to know
- The hook uses the scanner beside itself, so that a branch from before this item is scanned too. A branch that changes the scanner or its list of allowed files is pushed with its own: `git -c core.hooksPath=tools/git-hooks push`.
- After a finding, one more commit doesn't help. Amend, or `git reset --soft` and commit again.

## Out of scope
The formats of tokens and credentials in every pushed file and message: a later item. As before, they are looked for in the build and the fixtures only.
