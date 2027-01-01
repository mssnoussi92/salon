# AND-03b: Logins in the Keystore, and the library's copy

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-03`, **before the first install of the real "Salon"** |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform; PLT. Three small changes in L3's and L5's files (§5), one step in L1's `android.yml` |
| Reviewer | A different agent, one that starts from "how could this lose the accounts, or show a login?" |
| Design PR first? | no: ADR-0021 §2 and §10 and the contract of `AND-01` |
| Brief written by, date | PLT for the orchestrator, 2027-01-01 |
| Status | In review: #273, after `AND-04` (#267) |

## 1. Goal
In the Android app, an account's login is encrypted with a key that Android keeps and never gives out, and the page's database has only the account's id. The app also keeps a copy of the library in its own files, so a WebView that loses its storage loses neither the accounts nor the favourites, places and settings.

## 2. Acceptance criteria
- **ADR-0021, Delivery:** "Logins in the Keystore, the library's copy (§2). **Before the first install of the real "Salon":** logins moved later would be missing after a rollback".
- **§2:** "**the app keeps a regular copy of it in its private files, without the logins,** and a new page with an empty library reads that". **§10:** "**Nothing leaves with a backup**".

| # | Check | Proved by |
|---|---|---|
| 1 | AES-256-GCM, a key that can't be exported, one file and one key for each account, a new IV each time, the account's id as associated data | unit, emulator |
| 2 | An account survives the app being stopped, then the loss of the WebView's storage; its login is in none of the page's databases | page; emulator, two processes |
| 3 | A key that is gone, a damaged file, a file moved to another account: that login is `failed`, the others read on, nothing is deleted; typed again, it works | unit, emulator, page |
| 4 | Never plain text, whatever the app answers | unit, page |
| 5 | The copy: whole or not at all, the one before it kept, no login in it | unit, emulator, page |
| 6 | The copy never comes back over a library that has met it, even an emptied one | page |
| 7 | No backup or transfer takes the files, the databases or the preferences | unit, on the merged manifest and the rules |
| 8 | Logcat has no login, account id or library | unit, emulator |
| 9 | A login that a test build left in plain storage is moved once; the plain one goes only after the Keystore's was read back | page |

## 3. Contracts and types
**Frozen:** `secrets.*`, `library.*` (`core/ports/native.ts`), `SecretStore`, `StorageFactory`.

**The logins** (`Logins.kt`). `noBackupFilesDir/logins/<account>` holds a version, the name of its key in the Android Keystore, the IV and the login. One key each, so a broken one costs one login and removing an account destroys its key. A key's name is drawn at random: Android 11 logs it. **Each writing makes a new key, and the old one goes only once the new file is in place** (Android 8 to 11 delete a key before they make another of the same name): until then the old login still opens. The keys ask for no screen lock: a TV has none.

| What happens | The app says | The page does |
|---|---|---|
| Nothing kept for this account | `secrets.value null` | `undefined` |
| Something kept, and its key is gone or refuses (asked twice) | `error failed`; the file stays | `STORAGE_LOST`: see below |
| The login can't be written | `error failed` | The save fails, and the login that was there still opens |

**One lost login closes one account** (the web too, `core/app/accounts`):
- The start opens the next account that has its login. The one that was in use stays the one wanted, for when its login is back.
- In Accounts the lost one says "Login lost" and "Replace its details to use it again". Nothing is sent to the provider for it.
- **Typed or received again**, the same server and user name is the same account (ADR-0012 §9). A lost one's user name can't be compared, and its login may be back at the next start, so **nothing takes its place unless the person says so, by its name**:
  - *The phone's code:* ADR-0012 §10's offer, unticked: "Replace “Papa” (login lost) with this account". Left so, the account goes beside it.
  - *"Save it here too", on the phone that sends:* nobody is asked, so a new account.
  - *The add form:* the card says that nobody can tell, with two keys: **Save as a new account** (focused) and **Replace “Papa”**. The first one in Accounts' order, when several are lost there.
- With no login left at all, Welcome asks for one, by the same form and the same rule.

**The page's store** (`platform-android/src/secrets`): `createNativeSecretStore({ bridge, db })`. It is the plain `SecretStore` port, so a second source (OD-33: the home server) can be put beside it later; nothing of that is built. Logins found in `salon-library/secrets` are written in the Keystore, read back, compared, then deleted there. One that didn't move is used from where it is and tried again at the next start. The plain one wins: only an older build writes it, after a rollback.

**The library's copy** (`LibraryCopy.kt`; `platform-android/src/library`). `createKeptStorage({ storage, bridge, clock, buildId })` wraps IndexedDB's `StorageFactory`; the rest of the app doesn't know of it.
- **What it holds:** the file of Export library (US-41: favourites, places, ticks, languages and sorts, sound and subtitle choices), **every** device setting, and the accounts' records: id, name, order, and **the provider's server address**, which the keys of favourites and places have too. **Not in it:** user names, passwords, a stream's address, the account's status, the search index. A picture, a setting or an account's name that holds a login is left out; while a login can't be read, no picture's address goes in. 5 MB at most, by the export's own rule.
- **When it is read:** only by a library without the mark `meta.appCopy`, one that has never met the copy: new, or begun again after a loss. It is merged as an import is, before the page reads anything. Each account that isn't here comes back with its id, so its login fits; not one whose login the person removed since, nor one typed again meanwhile. Then the mark is written. **With the mark, the library is the page's own, and the copy is never read.**
- **When it is written:** 30 s after the last change (so not during a film, whose place is written every few seconds; a zap alone doesn't count), soon after the app is hidden, and once after each start.
- **A copy that can't be read is never written over.** It is asked for twice, then at each start; until it has been read, or found to be none, nothing is saved. Two damaged files are none: they can't be read at any later time either. The app itself asks twice for the last one, 200 ms apart, before it gives the one before; and it refuses to save while the last one can't be read.
- **On the disk:** gzip, whose checksum tells damage. The new one is on the disk before the last becomes the one before. A damaged last is never kept; the one before serves. An empty copy erases both.
- **Reset app** empties the copy first, then deletes the library, then the logins. If the copy can't be emptied, nothing is deleted. Stopped before the logins, the next start clears them: no copy and no account, so they are nobody's.

**The wiring** (`apps/web`). `accounts.ts` takes `createLibrarySecretStore` from `platform/index.ts`, and the app's `android/platform.ts` gives the Keystore's under that name. `android/start.ts` gives `startApp` the kept storage. **The two go together:** the second moves the logins that the first reads.

## 4. Doc sections that apply
ADR-0021 §2, §7.4, §10, §11 · 03 §5.4, §5.6, §6.5 · [AND-03](AND-03.md) §3 (what can't be lost goes in a new store: the mark is a new record of `meta`, and no record gains a field).

## 5. Files and lane
- **May write:** new files in `apps/android` and `packages/platform-android`; the lines of `Bridge.kt` and `MainActivity.kt` that hand the messages over; `no_backup.xml`; `android.yml` (the two runs of check 2); the few lines of the wiring in `apps/web/src/{platform,android}`.
- **Other lanes, small:** L3: `core/app/accounts` (the start; a replace no longer needs to read the old login), `core/app/handoff` (the offer above), `core/app/library/backup-types.ts` (a narrower type). L5: `apps/web/src/session.ts` (which account the card asks about), `accounts.ts` (the next row). L6: `ui/features/{accounts,onboarding,handoff}` (the words above, the card's second key).
- **A trap that was there:** with one login missing, the start said `storage-lost`, and then the next account saved removes **all** the others first. It now says so only when no account has its login.
- **Must not touch:** the rest of `packages/ui`, the contract.

## 6. Dependencies
`AND-02`, `AND-03` (#266), `AND-04` (#267), all merged.

## 7. Test plan
- **JVM:** `KeptRulesTest` (real files and AES, keys in memory), `BridgeRulesTest` (order, log lines).
- **Emulators:** `KeptTest` asks the bridge. `SalonTest` is Salon itself: it signs in, and looks for the login in every database of the page; then, in a second run with the app stopped in between, the account is there, and there again once the WebView's storage is deleted.
- **Page:** real `salon-library` on the in-memory storage and the fake app: loss, start after start, refusals, a stop between two writes, Reset app. `apps/web/src/android/kept.test.ts`: the same through the app's own start, and a login that can't be read at one start and can at the next, with somebody else's account saved in between. The three ways of §3 each have a test with another user name; the card, one on every screen of 05 §3.
- **Device checks** (Fold 4, CHiQ): an account opens after a restart; a film's place after a power cut.

## 8. Budgets
The web's first download grows by the few bytes of the start and of the check card. On the TV: how long one Keystore answer and one copy of a large library take is UNVERIFIED.

## 9. Privacy and safety notes
Rules 2, 12 and 13. A bridge message is logged by its type and number. A failure is a code: an exception's own words could hold an account's id or a path. The copy says which provider the household uses; it stays in the app's private files.

## 10. Out of scope
The home server's vault; other words on the Welcome screen; a list of the logins kept (the contract has none).

## 11. Open points
- **The same account saved as a new one** while its login couldn't be read is there twice once it can: one of the two is removed in Accounts.
- **A last copy that can't be read for longer than the two tries** isn't taken in later: once it can be read, it becomes the one before, then goes with the next copy.
- **Follow-ups of the review** (not in #273): an account typed again while the copy couldn't be read, then removed on purpose, comes back once the copy is read; a word in Diagnostics when the copies have been blocked for several starts; keys that no file names, to be swept at a start.
- While one login can't be read, the copy has every account's host for its name, and no picture.
- **Export and Import** (US-41) refuse while a login can't be read, as their check of the pictures needs it. `AND-11` brings files to the app.
- "This browser deleted…" and "reload the page" (Welcome, an account's Status) are the web's words: L6, with `AND-05a`.
- The plain logins of a test build are deleted from IndexedDB; when the WebView's own files forget them is UNVERIFIED. Only test builds ever wrote any.
- UNVERIFIED: a real loss of the WebView's storage, a power cut during a write, the CHiQ's Keystore.
