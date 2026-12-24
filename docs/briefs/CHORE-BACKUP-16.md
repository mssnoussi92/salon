# CHORE-BACKUP-16: The backup file's name, and what its reviews left

| | |
|---|---|
| Release / milestone | v0.2 V2.3, round 16 (after `US-41`) |
| Priority, size | S; S (an orchestrator chore, no row in 07 §4) |
| Lane, author | L6 Features; FE-3, with listed edits in L3's `core/app/library` |
| Reviewer | A different agent; also for L3 (`library-repository.ts`) |
| Design PR first? | no |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-23 |
| Status | In review (PR #114) |

## 1. Goal
Export and Import library ([US-41](US-41.md), [US-41b](US-41b.md)) are on staging. This closes what their reviews (#107, #111) and the orchestrator's check there left: the household can tell which downloaded file holds its passwords, the screen never seems to say more than it did, and an import that is stored never answers that it failed.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **Name (decided by the orchestrator).** A file that holds accounts is `salon-backup-with-passwords-YYYY-MM-DD.json`; any other keeps `salon-backup-YYYY-MM-DD.json`. 05 §4.12 says so.
2. Ticking or unticking **Include accounts** takes the last export's outcome away. The status region that empties is not announced as something.
3. `LibraryStore.runImport` catches and logs each `onStored` listener on its own: one that throws can't make the import answer `failed`, nor delete the secrets of accounts that are stored.
4. A test fails when `await deps.flush()` is taken out of the export, and one when it is taken out of the import. The comment "on both tries" is right, and the test of the emptied file input can fail.
5. French agrees: "d'entre elles" after "marques « Vu »" alone; what had no room in 5 MB, pictures alone included.
6. Settings' paths are in a file of their own, so its tables of rows leave the first download. The PR gives the figure before and after, and names what else could leave cheaply, without doing it.

## 3. Contracts and types
No frozen type changes, nor the file's format. The feature's own: `backupFileName(at, withPasswords)`; the message `settings.import.newer` takes `{ n, marks }`.

- **The name follows the file, not the box:** `made.accounts > 0`. With the box ticked and no account to write, the file has no password and keeps the plain name.
- **The box turned while the file is being made:** the outcome is a toast, as when Settings was left. Under the box it would read as criterion 2's mistake.
- **An emptied region:** the two regions (`role="status"`) stay in the page with no child, neither text nor icon. By default a live region tells additions and new text, not removals.
- **After the import's transaction** everything is stored, so a rejection of `runImport` means that nothing was. The log line has the code only.

## 4. Doc sections that apply
05 §4.12 (updated here), §7.7; 03 §4.6 (paced positions), §5.4; 04 §1.5 B6 (first download).

## 5. Files and lane
- **Writes:** `ui/features/settings/**` (new: `paths.ts`), 05 §4.12, this brief, US-41b's status.
- **Listed edits:** `core/app/library/library-repository.ts` with its test and `backup.test.ts` (L3); one import line in `ui/features/onboarding/{welcome-model.ts,test-support.tsx,account-form-test-support.tsx}`; `apps/web/src/backup.browser.test.ts`.
- **Must not touch:** the contracts, `core/data`, `core/app/{search,accounts,sources}`, `server/`, 07, the decisions log.

## 6. Dependencies
US-41a (#107) and US-41b (#111): merged.

## 7. Test plan
- **Core:** the app's own `LibraryService` with a position waiting, then an export and an import; a listener that throws, over the repository and over a whole import.
- **Component:** both names; the box and the outcome; the emptied regions; the box turned meanwhile; an input that holds its file until it is emptied. **Words:** the French agreements.
- **Real browser:** both names in the downloads; the input emptied in Chromium.
- Each new test was seen to fail with its line of code taken out.
- **Device check** (owner): the two names in the Fold's downloads.

## 8. Budgets
First download 150 KB: 148.2 before, 147.8 after (0.4 less). All CSS 45 KB: 41.4, no style added. Settings' chunk 60 KB: 21.0 before, 21.3 after.

## 9. Privacy and safety notes
The name says that a file holds passwords, never whose. Nothing new is logged but a code.

## 10. Out of scope
The other modules of the first download (named in the PR only), the tick box in the kit (`UI-19`), the same guard for the other writes of the repository.

## 11. Open points
- **L3:** `onStored` listeners are still unguarded after an ordinary write (`tell`): one that throws would make a stored star answer that it failed. No listener does today.
- **UNVERIFIED:** what a real screen reader says when the region empties (checked in the DOM and in Chromium's accessibility tree only).
