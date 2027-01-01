# AND-03: The page's side of the Android app

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-01`, beside `AND-02` |
| Priority, size | M; M, in four pull requests |
| Lane, author | L7 Playback and platform; PLT. The databases' versions with L2 (BE-1's eyes) |
| Reviewer | A different agent; for the first pull request, one that starts from "how could this lose the accounts?" |
| Design PR first? | No: the contract is `AND-01`'s |
| Brief written by, date | PLT, 2026-12-26 |
| Status | #249 and #258, the databases: merged. #260, the package: merged. The composition, with its build, its checks and its test on the emulators (#266), and the home server's address (§3, pull request 4, #271): in review |

## 1. Goal
The web app's screens run inside the Android app: they say hello to it, reach the provider and the home server through it, and take Back, keys and lifecycle from it. Before that, and for the web too: going back to an older build keeps the household's accounts. **The web version doesn't change:** same first download, same behaviour, but for that one database rule.

## 2. Acceptance criteria
- **ADR-0021 §7.4:** "A rollback is the old code rebuilt with a higher `versionCode`; each release can open the database of the next one. … So databases only gain things, and an older build opens the version it finds. **Forward again,** the migration won't run twice: a newer build accepts records written by the older one, and never assumes that a migration touched them all."
- **ADR-0021 §3.1:** "Every API call goes through the app. The page or its worker asks `/native/…` on its own address, with the real one in a header"; **§3.2:** "`POST` and `PUT` … go through the bridge"; **§3.4:** "The home server is optional: its address is a setting, asked for when a feature needs it."
- **ADR-0021 §5:** messages "checked on both sides; an unknown type is an error".
- Checks: the scheduler's limits hold over `/native/` (24 open, 4 a server, 4 bodies); an abort, a time-out, the byte guard and each failure give the web's error codes; no address, login or message's content in a log, an error or a route; the web's built files are the same bytes with and without the Android composition.

## 3. Contracts and types
`core/ports/native.ts` and `core/schemas/native.ts`: **frozen**. `HttpTransport`, `Lifecycle`, `InputSource`, `StorageFactory`: signatures frozen; `StorageFactory.open` gains a rule, written at the port (pull request 1).

**Pull request 1: the databases.**
| Database | An older build finds a newer version | Forward again |
|---|---|---|
| `salon-library` | Opens it as it is, runs no step, checks that its own stores and indexes are there, writes its own records | No step runs. The newer build reads both kinds of records |
| `salon-diag` | The same | The same |
| `salon-cache` | Deletes it and builds its own, as today: it can always be read again from the provider | Dropped and rebuilt, as at every version change |

- **The rule for a step of `salon-library`:** it adds stores and indexes (never a unique one); it deletes, renames and changes nothing. A test runs every step on a filled database and compares each record before and after.
- **What can't be lost goes in a new store.** An older build writes a record with the fields it knows, so a field that a newer build added to an existing record may be erased, for good (tech lead's decision in the review of #249: said, not prevented, because keeping unknown fields costs bytes of the first download). A new field is only for what can be worked out again; an index on it is never the whole list. `AND-03b` follows this: nothing it must keep goes in a new field of an account's or a login's record.
- **The order of releases:** builds from before this pull request still refuse a newer version. So no version goes up before a build with the rule is the one a rollback returns to, on each channel.
- A database that disappears between the refusal and the second open ("Reset app" in another tab) is never made empty: that open is given up, and the usual retry builds it whole.

**Pull request 2: `packages/platform-android`** (imports `@salon/core`, and `platform-web`'s reading of a body)
| Part | What it does |
|---|---|
| The bridge | `hello`, then questions with their answers by `to`, in any order, each with a time limit; commands; events. A message that can't be read is refused with the contract's code, and the question it answered fails instead of waiting. Logs a type and numbers |
| The transport | `GET` → `/native/`; `POST`, `PUT` → `http.send`. Kind `native`. An abort also says `http.abort`, from the worker by way of the page |
| Lifecycle, input | `lifecycle` with `playsOn: false` → `hidden`; `back` and `key` → the input source, without the history trap; `app.exit` |
| The server's address | Typed by the person: `http(s)`, a host, a port, nothing else. Checked by asking its `/api/v1/capabilities`, then kept. None by default, none in the repository |

**Pull request 3: the composition.** `app.ts` takes what depends on the platform from one module, `apps/web/src/platform/`, which only re-exports on the web; the Android build puts its own in that place, with its own entry and worker, into `dist/android`.
- **The start** (`start.ts`): `hello`, then everything else. Before `hello.ok` no `GET` on `/native/` and no worker (AND-02's review: until then the app may still be ending the calls of the page before). A test holds the app's answer back and looks.
- **What can't start says so** (`start-failure.ts`), on the wall with its lamp low, in the device's language: the app is too old (the key closes it), something failed (the key tries again), or the page isn't in the app at all (words alone). At most one key, focused from the start, so a remote needs OK alone. Plain elements, no focus engine: it may be what failed. Its stylesheet isn't a `.module.css`, because one more of those would rename the web's classes.
- **The build:** `pnpm build` makes `dist/android` too, `pnpm build:check` checks it (04 §1.5 B12), and the APK packs it in place of the web's page. hls.js's worker, which no engine of this page uses, is left out.
- **On the emulators** (`SalonTest.kt`): Salon itself says hello, shows Welcome, signs in to an invented provider on the loopback through `/native/`, lists its categories; Logcat has neither the user name nor the password.

**Pull request 4: the home server's address,** typed by the person (05 §4.12.5): a page of the UI's, `features/home-server/`, behind a row of Settings → Accounts.
- **The ways to it:** the row; Receive from my phone on a TV, while there is no address or the server at it is silent (`apps/web/src/handoff.ts`); Search, which says what a server would add.
- **The address:** without a scheme, `http` and `https` are asked together and `http` wins. Without a port it is the scheme's own. **8080 is never tried by itself:** it is staging's here, and a household's device must not land there unseen. Staging is typed with its port.
- **After it is kept, the page loads again,** because its parts read the address at the start.
- **Nothing of it in the web's files:** what only the app shows is behind `import.meta.env.SALON_ANDROID` (`packages/ui/src/assets.d.ts` says how), its words included. Unit tests see the web; a test of the app's turns it on before its imports.

**The same two builds also say and do two things differently** (pull request 4):
- **Back on Home,** and on Welcome, leaves the app without a question (05 §5.2 row 10, J5): `app.exit`, which stops the stream. On a TV the first press goes to Home's first card, from the top line and the line under it too. A browser keeps "Leave Salon?".
- **The app's own words** where the web says "this browser" or "reload the page": "this device", "this app", "close Salon and open it again". Each is beside the web's in its catalogue. `ui/src/i18n/app-words.test.ts` refuses a new one that names a browser, but for the few that nobody meets in the app.

| `NativeHttpFailure` | The app's error (as the web's) |
|---|---|
| `offline` | `DEVICE_OFFLINE` |
| `timeout` | `PROVIDER_UNREACHABLE`, details `timeout` |
| `too-large` | `CATEGORY_TOO_LARGE` with `approxBytes` |
| `aborted` | `UNKNOWN` (the caller ignores it) |
| `unreachable`, `refused`, no answer of the app's | `PROVIDER_UNREACHABLE` |

## 4. Doc sections that apply
ADR-0021 §2 to §7, §9 to §11 · [AND-01](AND-01.md) §3, §11 · 03 §3.4.2, §3.4.7, §5.7, §6.2 · ADR-0020 §1.6 (the scheduler) · ADR-0007 §1.

## 5. Files and lane
- **May write:** `packages/platform-android/**`; `packages/platform-web` (`db` with L2, and exports of `http`); `apps/web/src/platform/`, `apps/web/src/android/`, its Vite configuration; the lines of `app.ts` that name an adapter; `tsconfig.json`, `vitest.config.ts`; `library-db.ts` and its test (comments and the rule); 03 §5.7.
- **Also, for the address** (L6's and L5's files, at the orchestrator's request): `ui/features/home-server/`, and the few lines that lead to it in `ui/features/{settings,search,onboarding}`, `ui/i18n/{en,fr}.ts`, `apps/web/src/{app,handoff}.ts`; the app's words in `ui`'s catalogues and the last line of `ui/shell/create-shell.ts`'s Back; 05.
- **Also, for the composition's build and its checks** (L1's and AND-02's files, at the orchestrator's request): `package.json`'s commands, `tools/check-android-build.ts`, `tools/sec08-scan.ts`, `.escheckrc.android`, `knip.json`, `.github/workflows/android.yml`, `apps/android/app/build.gradle.kts` (which page it packs), `apps/android/app/src/{androidTest,ear}`.
- **Must not touch:** `apps/android/app/src/main` (`AND-02`, `AND-04`), `core/ports/native.ts` and its schemas.

## 6. Dependencies
`AND-01` (merged). The Kotlin side of `/native/` and `http.send` is `AND-02c`, by `AND-02`'s author: until then the fake `SalonNative`, and a stand-in for `/native/`.

## 7. Test plan
- **Real IndexedDB in Chromium:** version 1 of the library written out by hand, as staging has it, with accounts and logins; an invented version 2; old and new builds in turn, twice; the same for `salon-diag` (now 2); the cache rebuilt; the database deleted between the two opens.
- **Unit, against the fake:** hello, an older, a newer and a stranger app; unknown and malformed messages; answers out of order, twice, of the wrong type; an app that stops answering; aborts; each failure; nothing secret in what is logged or thrown.
- **The scheduler over `/native/`:** 24, 4 and 4.
- **The two builds:** the web's files compared byte for byte with `main`'s, both built with one fixed `buildId`. By hand, at each pull request that touches what the two builds share.
- **The built page in a real Chromium,** with the app's CSP, the fake app and a stand-in for `/native/`: a TV at 1920×1080 and at 960×540 with a density of 2, a phone. By hand.
- **Device checks:** the emulators only; the owner's devices with `AND-04`'s player.

## 8. Budgets
Web first download: no growth from 2 and 3; from 1, the few bytes of the rule (148 of 150 KB today). The Android build has no download budget.

## 9. Privacy and safety notes
Rules 2, 5, 11, 12. The real address is in a header of a request to the page's own host, and in `http.send`. Neither is ever logged. `provider.example`, `USER`, `PASS` only.

## 10. Out of scope
The player's engine (`AND-04`): until it comes, the app's build plays nothing. Logins in the Keystore, the library's copy (`AND-03b`). Export and another app (`AND-11`). Any Kotlin of the app's own.

## 11. Open points
- **Send to TV** stays hidden on a phone without a server, as on the web: the way to the address is Settings or Search.
- **Production has no companion yet** (its `/api/*` answers 502): its address is refused with "not Salon's server … try again later" until its first promote.
- UNVERIFIED: an address typed with a real TV's keyboard, and a server over `https`.
- **On the phone, Back on Home leaves from wherever the page is scrolled:** "first the first card" (05 §5.2 row 10) is for a focus, and touch shows none.
- **The check card's "this account doesn't allow HLS"** is the web's too: the app's player takes MPEG-TS (`AND-04`).
- UNVERIFIED: what `(pointer: coarse)` says in an Android TV's WebView. Only the words of a start that failed before `hello.ok` read it, and a wrong answer changes their size.
- `insets` reaches the page and no style uses it yet (`AND-05a`).
- UNVERIFIED: 24 requests open at once through a WebView's `shouldInterceptRequest` (`AND-02c`).
