# AND-03: The page's side of the Android app

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-01`, beside `AND-02` |
| Priority, size | M; M, in three pull requests |
| Lane, author | L7 Playback and platform; PLT. The databases' versions with L2 (BE-1's eyes) |
| Reviewer | A different agent; for the first pull request, one that starts from "how could this lose the accounts?" |
| Design PR first? | No: the contract is `AND-01`'s |
| Brief written by, date | PLT, 2026-12-26 |
| Status | Paused. #249 and #258: the databases, merged; #260: the package. The composition is on `feat/and-03-composition`, without a pull request: it builds and runs in Chromium, but ESLint passes its 4 GB on it. Next: bring that memory down, then the pull request |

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
- **Must not touch:** `apps/android` (`AND-02`), `core/ports/native.ts` and its schemas, `packages/ui`.

## 6. Dependencies
`AND-01` (merged). The Kotlin side of `/native/` and `http.send` is `AND-02c`, by `AND-02`'s author: until then the fake `SalonNative`, and a stand-in for `/native/`.

## 7. Test plan
- **Real IndexedDB in Chromium:** version 1 of the library written out by hand, as staging has it, with accounts and logins; an invented version 2; old and new builds in turn, twice; the same for `salon-diag` (now 2); the cache rebuilt; the database deleted between the two opens.
- **Unit, against the fake:** hello, an older, a newer and a stranger app; unknown and malformed messages; answers out of order, twice, of the wrong type; an app that stops answering; aborts; each failure; nothing secret in what is logged or thrown.
- **The scheduler over `/native/`:** 24, 4 and 4.
- **The two builds:** the web's files compared byte for byte with `main`'s.
- **Device checks:** none before `AND-02c`.

## 8. Budgets
Web first download: no growth from 2 and 3; from 1, the few bytes of the rule (148 of 150 KB today). The Android build has no download budget.

## 9. Privacy and safety notes
Rules 2, 5, 11, 12. The real address is in a header of a request to the page's own host, and in `http.send`. Neither is ever logged. `provider.example`, `USER`, `PASS` only.

## 10. Out of scope
The player's engine (`AND-04`): until it comes, the app's build plays nothing. Logins in the Keystore, the library's copy (`AND-03b`). Export and another app (`AND-11`). Any Kotlin.

## 11. Open points
- **The field where the person types the server's address** is a screen, so L6's: this item gives it the check and the keeping. Who takes it: the orchestrator.
- `insets` reaches the page and no style uses it yet (`AND-05a`).
- UNVERIFIED: 24 requests open at once through a WebView's `shouldInterceptRequest` (`AND-02c`).
