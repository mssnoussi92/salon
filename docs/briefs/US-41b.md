# US-41b: Export and import, the screen

| | |
|---|---|
| Release / milestone | v0.2 V2.3 (07 §5 row 17) |
| Priority, size | S; S, the second half of [US-41](US-41.md) |
| Lane, author | L6 Features; FE-3 |
| Reviewer | A different agent; also for L5's root (`app.ts`, one line) |
| Design PR first? | No: 05 §4.12 gives the rows and the words, US-41 §11 what else there is to say |
| Brief written by, date | FE-3 for the TL, 2026-12-23 |
| Status | Done (PR #111). Since [CHORE-BACKUP-16](CHORE-BACKUP-16.md) a file with the accounts has another name |

## 1. Goal
The household takes its favourites, resume points and choices from one device to another without a server: **Export library** and **Import library** in Settings → Data and privacy, over the service US-41a made. `UI-19` redraws Settings later, so this uses today's rows and tokens and adds as little style as it can.

## 2. Acceptance criteria (copied)
- **US-41 AC1:** "On the phone or desktop, Settings has **Export library**. It downloads a JSON file with favourites, resume points, watched states, the content-language choices and category ticks (US-63), and settings, including the track preferences (US-44). Accounts are left out unless **Include accounts (contains passwords)** is ticked, which shows a warning."
- **US-41 AC2:** "Importing merges with what's there: favourites are combined, and for resume points the most recent one wins. The app reports how many items were added. A file that isn't valid is rejected, with nothing changed."

## 3. Contracts and types
None changes. The screen takes `BackupService` (`@salon/core/app`, US-41 §3) as `SettingsData.backup?`, the feature's own type. Absent, both rows are hidden.

**Where the rows show.** The root gives the service where the browser keeps a library **and** the device has a file picker: the data `subtitleFilesFor` already holds for "Load a subtitle file…" (PLY-07a): desktops, iPhone, Android phones and tablets; no TV. In the TV's layout (`?ui=tv` on a laptop) the section hides them too. A TV shows nothing in their place: its other four rows are unchanged.

**The download.** A `Blob`'s address behind a detached `<a download>`, clicked (`save-file.ts`). No secure-context API: over plain HTTP neither the file system's window nor the share sheet exists. The address is revoked after 60 s, not at once: WebKit reads it after its own "Do you want to download?". The name is `salon-backup-2026-12-23.json`, the day by this device's calendar, and nothing about the household.

**The file window.** A hidden `<input type="file" accept=".json,application/json">` that the row clicks, as the player's. It is emptied after each choice, or the browser would not report the same file twice.

**What it says.** One sentence per fact, from counts and codes (`backup-words.ts`), with plurals in both languages. Where the report has one count of Watched marks for new and updated positions together, "Added 5 resume points." is followed by "2 of them are more recent than the ones this device had." The other password is named with **Replace details of “Backup”**, which opens US-08's form: the file never replaces a password.

**One at a time.** The two rows share the "running" state of the section's other actions, kept for the page's life: a long import left behind goes on, Settings opened again still says "Importing…", and the outcome is a toast.

## 4. Doc sections that apply
05 §4.12 (updated here), §4.14.1, §5.3, §7.7; ADR-0013 (plain HTTP); 03 §5.4, §7.3 (CSP).

## 5. Files and lane
- **May write:** `ui/features/settings/**`. New: `backup-model.ts`, `backup-rows.tsx`, `backup-words.ts`, `save-file.ts` and their tests.
- **Outside the lane:** `apps/web/src/app.ts` (hands `App.backup` to Settings), `app.test.ts`, `backup.browser.test.ts`, 05 §4.12.
- **Must not touch:** the service, `core/**`, `server/`.

## 6. Dependencies
US-41a (#107), UI-08, US-53, US-08, PLY-07a: all merged.

## 7. Test plan
- **Component** (`backup.test.tsx`): where the rows show; the box off at each opening; the file's name, content and revoked address; each outcome; nothing chosen; the focus; the status regions; one action at a time; Settings left meanwhile; keys; French.
- **Words** (`backup-words.test.ts`): plurals and every sentence, in both languages.
- **Real browser, whole app** (`backup.browser.test.ts`): a file through the real input while the film just left has a position waiting to be written and another comes during the import; a reload; the Blob read back from its address.
- **By hand, with scripts, on the test build with the server's CSP:** Chromium 79, today's Chromium and WebKit; results in the PR.
- **Device checks** (owner): the download on the iPhone, in Safari and in the Home Screen app; the file window on the Fold.

## 8. Budgets
All CSS +0.3 KB at most (41.3 of 45 on main); the Settings chunk within 60 KB; first download within 150 KB. The PR has the figures.

## 9. Privacy and safety notes
The file with accounts holds passwords in clear text: the box is off at each opening, and its warning says so. The screen logs nothing; the text goes to the download, is kept in no store, and leaves memory with its address. The chosen file's name is never shown or logged. No request, no new host.

## 10. Out of scope
A file on the TV, restore on the first run (`ONB-09`), encryption, sync, the new look (`UI-19`).

## 11. Open points
- **UNVERIFIED, owner:** what an iPhone's Home Screen app does with a download. WebKit on Linux saves the file; iOS may show a preview with a share button instead. If it doesn't work: export from Safari can't stand in, since its storage is another one.
- **UNVERIFIED, owner:** whether the Fold's file window lists the file under the `.json` filter; if it greys it out, widen `accept`.
- **`AND-11` (PLT):** the Android app's WebView saves no Blob by itself; `saveFile` is the one function to replace (`app.saveFile`, ADR-0021).
- **PO:** Welcome has no way to Settings, so a new device signs in once before it can import. PRD §5.5 and 03 §6.4 suggest an import on the first screen when data was lost: that is `ONB-09`'s, Later.
- **PLT:** `subtitleFilesFor` now answers "has a file picker"; a wider name would fit it.
