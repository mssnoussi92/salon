# AND-02: The shell of the Android app

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-01`, before `AND-04` |
| Priority, size | M; L, in **three pull requests**: `AND-02a`, `AND-02b`, `AND-02c` |
| Lane, author | L7 Playback and platform; PLT. One file in L1's folder: `.github/workflows/android.yml` (docs/lanes.md announces it) |
| Reviewer | A different agent, with BE-1's eyes for `AND-02c` |
| Design PR first? | no: ADR-0021 and the contract are the design |
| Brief written by, date | PLT for the orchestrator, 2026-12-26 |
| Status | In review: `AND-02a` #250, `AND-02b` #252, `AND-02c` #254 |

## 1. Goal
The one Android app of ADR-0021 exists: phone, tablet and Android TV, with Salon's web build inside, and everything around the page that isn't the player. It is built and tested in GitHub Actions only; nothing is downloaded or built on the laptop, nothing is installed on a device.

## 2. Acceptance criteria
**ADR-0021, Delivery, AND-02:** "The shell: loader, refusal of §2, CSP, navigation lock, Back, keys, insets, banner, screen on, WebView check, §10's rules, silent console with its Logcat test, CI". Each is a test that passes or fails:

| # | Check | PR | Proved by |
|---|---|---|---|
| 1 | The page is `http://appassets.androidplatform.net/`, its files come from the APK, a missing one is a 404 | a | unit, emulator |
| 2 | Nobody on the network can answer for that host: a redirect to it fails, its own files still load | a | emulator |
| 3 | The app sends 03 §7.3's CSP with `connect-src 'self'` on the page and its worker, and the WebView obeys | a | unit, emulator |
| 4 | Navigation elsewhere, `window.open` and downloads go nowhere | a | emulator, with a server that must hear nothing |
| 5 | WebView under 83: one native screen says so with the version found, and opens the store's page; the page isn't loaded | a | emulators with a really old WebView (Android 9) and with none (Android 8) |
| 6 | The renderer's loss (`chrome://crash`) gives a new WebView on the same screen; three in two minutes: a screen with "Try again" | a | emulator, unit |
| 7 | Logcat holds neither `USER` nor `PASS` after failed calls, posters, a worker's error and console lines | a | emulator |
| 8 | Nothing to Google, nothing in a backup, no debugging port (§10) | a | unit (manifest) |
| 9 | Only the app's own page, main frame, reaches `SalonNative`: not another origin, not a frame of the page | b | emulator |
| 10 | Every message of `messages.json` is taken or refused as the contract says, same code and same fields | b | unit |
| 11 | Back goes to the page once `hello` has come; before it, Back leaves | b | emulator |
| 12 | One key press has one way: `keydown` or `key`, never both, never none | b | emulator, all keys of the remote |
| 13 | `insets`, `lifecycle` (`hidden` first, the WebView paused 2 s later), screen on | b | unit, emulator |
| 14 | A bridge message leaves its type and numbers in the log, nothing else | b | unit, emulator |
| 15 | `/native/`, `http.send`, `http.abort` as in §3 | c | unit with a local server, emulator from the worker |

## 3. Contracts and types
**Frozen** (`AND-01`): `core/ports/native.ts`, `core/schemas/native.ts`, `salon-native/messages.json`. The Kotlin tests read `messages.json` where it is.
- **Refused `unsupported` until their item:** `player.*` (`AND-04`), `secrets.*` and `library.*` (`AND-03b`), `app.openExternal` and `app.saveFile` (`AND-11`), `session.mode` other than `stop` (`AND-09`), and `http.send` until `AND-02c`. `features` is empty.
- **Three ids, one code:** `household.salon.app` ("Salon"), `household.salon.app.staging` ("Salon staging"), and **`household.salon.app.check`** ("Salon check"), which CI alone uses. The first two are built **unsigned** and not kept (signing is `INF-4`'s); the third is signed by a key the run makes and throws away, and is the artifact. It has one more folder of assets, `check/`, for the tests.
- **`versionCode`:** minutes from 2026-01-01 00:00 UTC (ADR-0021 §7.3). `versionName`: the web build's `buildId`.
- **`AND-02c`, the network** (ADR-0021 §3, the contract's `NATIVE_GET`, `http.send`, `http.abort`): always a 200 with the real status in a header, 403 without `X-Salon-Url`; `http(s)` only; the three headers of the list; the whole exchange within the timeout; `maxBytes` counted while it streams; redirects followed by the app, never from a public address to a home one; each failure by its name. `http.abort` ends a `GET` by its `X-Salon-Request` too. No address, header or exception text in a log.

## 4. Doc sections that apply
ADR-0021 §2, §3, §5, §6, §10, §11 · 03 §7.3 (the CSP) · AND-01 §11 (traps already paid for).

## 5. Files and lane
```
apps/android/   settings, build, gradle.properties; app/src/main (Kotlin, resources), app/src/check (test assets),
                app/src/test (Robolectric), app/src/androidTest (emulator)
.github/workflows/android.yml
```
Also: this brief, `docs/toolchain-lock.md` (Gradle's versions). **Must not touch:** the contract, `packages/platform-android` and `apps/web` (`AND-03`), `ci.yml`.

**Versions** (each at least 14 days old on 2026-12-26; the set `AND-00` built, without Compose and Media3): JDK 17, Gradle 9.9.3 by its checksum, Android Gradle Plugin 9.5.3 with Kotlin 2.5.0, build-tools 36.0.0, `minSdk 26`, `compileSdk` and `targetSdk 36`, androidx.webkit 1.18.0, activity 1.13.0, core 1.18.0; tests: Robolectric 4.18.1, JUnit 4.13.2, androidx.test runner 1.7.0 and ext-junit 1.3.0. **No Gradle wrapper:** the workflow fetches that one Gradle and checks its SHA-256.

**The workflow** has its own name and isn't required. It runs when `apps/android`, the contract or the workflow changes, and by hand. One job builds the web, the three apps and the unit tests; then the emulators, side by side: Android TV 11 (WebView 90), an Android 16 phone (in three jobs since 2027-01-02, streams, what is seen and heard, and the rest: on a slow machine the whole takes more than its ten minutes), Android 9 with a WebView under 83, and Android 8 without one. The tests start once the phone is calm: less than half of its processors' time used, three looks of 5 s in a row, 2.5 minutes at most. Android ends a run under test when the app doesn't answer for 5 s, whatever `hide_error_dialogs` says, and keeps no trace (`ActivityManagerService.inputDispatchingTimedOut`; seen on main, run 53251675700, with the phone at 99 %). So the tests themselves say what Salon's main thread did when it was silent for 3 s (`mainThreadSilent`), and the run what the phone did.

## 6. Dependencies
`AND-01` (done). `AND-03` writes the page's side at the same time: until it is there the app opens today's page, which can't reach a provider (`connect-src 'self'`). The tests speak to the bridge from an inert page of their own.

## 7. Test plan
§2's last column. The emulator's tests run on the release build, not debuggable, the same code as the two real apps.
**Device checks:** none now. "Salon staging" on the Fold, then on the TV, comes after `AND-05a`.

## 8. Budgets
The web's: none touched. Memory on the TV (350 MB, ADR-0021 §1.5) is measured with the player.

## 9. Privacy and safety notes
Rules 2, 3, 4, 11, 12, 13. No key, no secret, no address of a household. Test servers are on the emulator's own loopback; logins are `USER` and `PASS`. Pictures of the emulator show the welcome screen or test pages only.

## 10. Out of scope
The player and what turns the screen's lock on and off (`AND-04` calls the switch made here), the Keystore and the library's copy (`AND-03b`), picture-in-picture, the media session, updates, downloads, files, `salon:` links, R8 (with `AND-04`, when there is something to shrink), any signing.

## 11. Open points
- UNVERIFIED on a device: everything; the emulators' WebViews stand in for the TV's.
- The page has no way to ask for the phone's whole screen (hide the system's bars) in protocol 1. For `AND-05a`. TL.
- Frozen names (`household.salon.app`, the page's address) enter the code here: changing them later empties the library.
