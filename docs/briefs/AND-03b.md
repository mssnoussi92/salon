# AND-03b: Logins in the Keystore, and the library's copy

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-03`, **before the first install of the real "Salon"** |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform; PLT. Three small changes in L3's and L5's files (§5), one step in L1's `android.yml` |
| Reviewer | A different agent, one that starts from "how could this lose the accounts, or show a login?" |
| Design PR first? | no: ADR-0021 §2 and §10 and the contract of `AND-01` |
| Brief written by, date | PLT for the orchestrator, 2027-01-01 |
| Status | In progress; stands on `AND-04`'s branch (#267). The wiring (§3) comes after `AND-03` (#266) |

## 1. Goal
In the Android app, an account's login is encrypted with a key that Android keeps and never gives out, and the page's database has only the account's id. The app also keeps a copy of the library in its own files, so a WebView that loses its storage loses neither the accounts nor the favourites, places and settings.

## 2. Acceptance criteria
- **ADR-0021, Delivery:** "Logins in the Keystore, the library's copy (§2). **Before the first install of the real "Salon":** logins moved later would be missing after a rollback".
- **§2:** "**the app keeps a regular copy of it in its private files, without the logins,** and a new page with an empty library reads that". **§10:** "**Nothing leaves with a backup**".

| # | Check | Proved by |
|---|---|---|
| 1 | AES-256-GCM, a key that can't be exported, one file and one key for each account, a new IV each time, the account's id as associated data | unit, emulator |
| 2 | Write, kill the app, read | emulator, two processes |
| 3 | A key that is gone, a damaged file, a file moved to another account: that login is `failed`, the others read on, nothing is deleted; typed again, it works | unit, emulator, page |
| 4 | Never plain text, whatever the app answers | unit, page |
| 5 | The copy: whole or not at all, the one before it kept, no login in it | unit, emulator, page |
| 6 | The copy never comes back over a library that has met it, even an emptied one | page |
| 7 | No backup or transfer takes the files, the databases or the preferences | unit, on the merged manifest and the rules |
| 8 | Logcat has no login, account id or library | unit, emulator |
| 9 | A login that a test build left in plain storage is moved once; the plain one goes only after the Keystore's was read back | page |

## 3. Contracts and types
**Frozen:** `secrets.*`, `library.*` (`core/ports/native.ts`), `SecretStore`, `StorageFactory`.

**The logins** (`Logins.kt`). `noBackupFilesDir/logins/<account>` holds a version, the IV and the login, under the key `login.<account>` of the Android Keystore. One key each, so a broken one costs one login and removing an account destroys its key. The keys ask for no screen lock: a TV has none.

| What happens | The app says | The page does |
|---|---|---|
| Nothing kept for this account | `secrets.value null` | `undefined` |
| Something kept, and its key is gone or refuses (asked twice) | `error failed`; the file stays | `STORAGE_LOST`: the account stays in the list and doesn't open; Replace, or the phone's code, writes it again under a new key |
| The login can't be written | `error failed` | The save fails, and nothing is written anywhere |

**The page's store** (`platform-android/src/secrets`): `createNativeSecretStore({ bridge, db })`. It is the plain `SecretStore` port, so a second source (OD-33: the home server) can be put beside it later; nothing of that is built. Logins found in `salon-library/secrets` are written in the Keystore, read back, compared, then deleted there. One that didn't move is used from where it is and tried again at the next start. The plain one wins: only an older build writes it, after a rollback.

**The library's copy** (`LibraryCopy.kt`; `platform-android/src/library`). `createKeptStorage({ storage, bridge, clock, buildId })` wraps IndexedDB's `StorageFactory`; the rest of the app doesn't know of it.
- **What it holds:** the file of Export library (US-41: favourites, places, ticks, languages and sorts, sound and subtitle choices), **every** device setting, and the accounts' records: id, name, order, and **the provider's server address**, which the keys of favourites and places have too. **Not in it:** user names, passwords, a stream's address, the account's status, the search index. A picture, a setting or an account's name that holds a login is left out; while a login can't be read, no picture's address goes in. 5 MB at most, by the export's own rule.
- **When it is read:** only by a library without the mark `meta.appCopy`, one that has never met the copy: new, or begun again after a loss. It is merged as an import is, before the page reads anything. The accounts come back only to a library without any, each with its id, so its login fits; not one whose login the person removed since. Then the mark is written. **With the mark, the library is the page's own, and the copy is never read.**
- **When it is written:** 30 s after the last change (so not during a film, whose place is written every few seconds), soon after the app is hidden, and once after each start. Never by a library that couldn't read the copy, until the person has added an account again.
- **On the disk:** gzip, whose checksum tells damage. The new one is on the disk before the last becomes the one before. A damaged last is never kept; the one before serves. An empty copy erases both.
- **Reset app** empties the copy first, then deletes the library, then the logins. If the copy can't be emptied, nothing is deleted.

**The wiring, after `AND-03`** (`apps/web`; not in this pull request):
1. `platform/index.ts`: `export { createLibrarySecretStore as createSecretStore } from '@salon/core/app';`, and `accounts.ts` takes `createSecretStore` from there.
2. `android/platform.ts`: `export const createSecretStore: typeof Web.createSecretStore = ({ db }) => createNativeSecretStore({ bridge: app().bridge, db });`. **The port's `db` is then a `Db`, not a promise of one.**
3. `android/start.ts`: `const storage = createKeptStorage({ storage: page.storage ?? createIdbStorage({ clock }), bridge, clock, buildId });`, given to `startApp` as `storage`, and `storage.logTo(app.log)` beside `bridge.logTo(app.log)`.

2 and 3 go together: 3 moves the logins that 2 reads.

## 4. Doc sections that apply
ADR-0021 §2, §7.4, §10, §11 · 03 §5.4, §5.6, §6.5 · [AND-03](AND-03.md) §3 (what can't be lost goes in a new store: the mark is a new record of `meta`, and no record gains a field).

## 5. Files and lane
- **May write:** new files in `apps/android` and `packages/platform-android`; the lines of `Bridge.kt` and `MainActivity.kt` that hand the messages over; `no_backup.xml`; `android.yml` (the two runs of check 2).
- **Other lanes, small:** `core/app/accounts/account-service.ts` (L3): a replace no longer needs to read the old login. `core/app/library/backup-types.ts` (L3): the type asks only for what is read. `apps/web/src/accounts.ts` (L5): the next row.
- **A trap that was there:** with one login missing, the start said `storage-lost`, and then the next account saved removes **all** the others first. It now says so only when no account has its login.
- **Must not touch:** `apps/web/src/android` (`AND-03`), `packages/ui`, the contract.

## 6. Dependencies
`AND-02` (merged), `AND-04`'s branch. The page's side is tested with the fake app.

## 7. Test plan
- **JVM:** `KeptRulesTest` (real files and AES, keys in memory), `BridgeRulesTest` (order, log lines).
- **Emulators:** `KeptTest`, through the page, and `KeptAcrossTest`, in two runs with the app stopped in between.
- **Page:** real `salon-library` on the in-memory storage and the fake app: loss, start after start, refusals, a stop between two writes, Reset app.
- **Device checks** (Fold 4, CHiQ; after the wiring): an account opens after a restart; a film's place after a power cut.

## 8. Budgets
The web's first download grows by the few bytes of `accounts.ts`. On the TV: how long one Keystore answer and one copy of a large library take is UNVERIFIED.

## 9. Privacy and safety notes
Rules 2, 12 and 13. A bridge message is logged by its type and number. A failure is a code: an exception's own words could hold an account's id or a path. The copy says which provider the household uses; it stays in the app's private files.

## 10. Out of scope
The wiring; the home server's vault; other words on the Welcome screen; a list of the logins kept (the contract has none).

## 11. Open points
- **Typed as a new account** instead of Replace, a login that can't be read gives a second account on the same server: without its user name nobody can tell that they are one. Its favourites are the server's, so both show them; the dead one can be removed.
- **Export and Import** (US-41) refuse while a login can't be read, as their check of the pictures needs it. `AND-11` brings files to the app.
- "This browser deleted…" and "reload the page" on Welcome are the web's words: L6, with `AND-05a`.
- The plain logins of a test build are deleted from IndexedDB; when the WebView's own files forget them is UNVERIFIED. Only test builds ever wrote any.
- UNVERIFIED: a real loss of the WebView's storage, a power cut during a write, the CHiQ's Keystore.
