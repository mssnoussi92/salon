# AND-01: The Android app's contract

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-00`, before `AND-02` and `AND-03` |
| Priority, size | M; M |
| Lane, author | Contracts; TL. **Contract PR.** Data in L7 (`core/capabilities`), the fake in L2 (`packages/test-fixtures`) |
| Reviewer | A different agent, with PLT's eyes (`AND-02` to `AND-04`) and BE-1's (`AND-03`) |
| Design PR first? | This is it: types, schemas, a fake, their tests. No Kotlin, no Gradle, no screen |
| Brief written by, date | TL, 2026-12-25 |
| Status | In review (PR #155) |

## 1. Goal
The page and the Android app are written in two languages, by two agents, at the same time. This item fixes what they say to each other, so that each can be built and tested without the other: the player under a transparent page, the two device families, every message, and a fake app for the tests. **The web version doesn't change,** nor does its first download.

## 2. Acceptance criteria
- **ADR-0021, Delivery, AND-01:** "Contract PR: `underlay`, two families, the bridge's schemas, the fake `SalonNative`".
- **ADR-0021 §4:** "`presentation: 'underlay'`; `VideoHost` stands for a rectangle. `PlayerEngine` doesn't change. Two capability families, TV and touch, with `media3` first and another app as the way out."
- **ADR-0021 §5:** "JSON messages with a type, an id and a schema …, checked on both sides; an unknown type is an error."
- **ADR-0021 §10:** "Playwright with a fake `SalonNative`".
- Checks: a valid and a refused sample of every message, in one JSON file that Kotlin's tests read too; no `USER`, `PASS` or address in any refusal; the fake never has two streams open; no more bytes in the web's first download.

## 3. Contracts and types (proposed in this PR)
| What | Where |
|---|---|
| `presentation: 'embedded' \| 'underlay' \| 'native-fullscreen'` | `core/ports/player.ts` |
| Families **`android-app-tv`, `android-app-touch`** instead of the unused `android-apk` | `core/ports/device.ts` |
| Messages, limits, versions, `/native/`'s headers: types and constants | `core/ports/native.ts` |
| `readPageMessage`, `readAppMessage`: size, JSON, type, schema, in that order | `core/schemas/native.ts` |
| The app's rows: formats and keys, **apart from the web's tables** (the web never loads them) | `core/capabilities/android-app.ts` |
| The fake and `messages.json` | `packages/test-fixtures/salon-native/` |

- **How a family is known.** `window.SalonNative` exists: we are in the app. `hello.ok` says `tv` or `touch` (Android's own answer): that is the family. **Nothing is added to the user agent:** it would travel to every poster's host. The engine's version still comes from the user agent.
- **A message** is JSON text: `{ "type": "player.pause", "id": 12, "seq": 3 }`. `id` counts up on each side. An answer has `to`, the question's `id`.
- **The page speaks first** (the app can't before it has the page's first message). Until `hello`, everything else is refused, and Back leaves the app.
- **Versions.** Each side says the oldest and the newest protocol it speaks; both use the lower of the two newest. A new message or field raises `newest`; a changed meaning raises `oldest` too. Unknown **fields** are dropped, an unknown **type** is an error. No common version: only `app.exit` works, and the page says in plain words that the app must be updated. Page and app are in one APK, so this is for a page kept in a cache and for a rollback.
- **Errors, both ways:** `error` with `to`, a code (`malformed`, `too-large`, `unknown-type`, `invalid`, `not-ready`, `unsupported`, `no-app`, `cancelled`, `failed`) and at most the names of the wrong fields. Never a value. An `error` is never answered.
- **Sizes:** 64 Ki characters; 10 Mi and a little for the five that carry a file or a body. Checked before the JSON is read.
- **Secrets.** `NATIVE_SECRET_TYPES` lists the messages whose content never reaches a log: a log line has the type and the number, nothing else. **A stream's address** is in `player.load`, and in `app.openExternal`, which plays it in another app after the release (ADR-0021 marks it **S**). In no other, and never from the app to the page.
- **The second lock** (rule 4) is the app's: one player; a new `load` closes the old stream, then opens; events of an older load are dropped, **except `player.released`**, sent once for every load when its connection is closed, or the page's lease would wait for ever. Each command names its load (`seq`).
- **Back:** the app sends `back` and does nothing itself; the page goes up, or from Home sends `app.exit` (without a question: 05 §5.2 row 10). No history trap. **Keys:** `key` carries an action, and only for a key the WebView doesn't give the page: one press, one way.
- **Lifecycle:** `visible`, `small` (picture-in-picture), `hidden`, and `playsOn`. Hidden without `playsOn`: the page saves and releases, the app closes the stream itself after 2 s, and only then pauses the WebView. A load while hidden isn't opened. **Page reloaded or renderer lost:** the app closes the stream and forgets everything; the next `hello` starts again from zero.
- **Not in protocol 1, names kept:** `downloads.*` (`AND-12` has its own design PR) and `app.update` (`AND-08`, still a question to the owner). They are answered `unsupported`.
- **`/native/`** (every `GET`): the real address in `X-Salon-Url`; always 200 back, the real status in `X-Salon-Status`.

**What Compose would use,** if `UI-21` fails (ADR-0023): the hidden page runs the core and sends the same `player.*`, `session.*`, `secrets.*`, `library.*`, `http.*`, and gets the same `lifecycle` and `media`. Its screens take Back, keys and edges from Android themselves, so not `key`, `back`, `insets`. Lists and commands between the core and Compose would be new messages, protocol 2. `player.layout` is in the window's own pixels, so either can send it.

## 4. Doc sections that apply
ADR-0021 §2 to §6, §10, §11 · ADR-0023 §2 · [AND-00's results](../qa/and-00-results.md) §5 · 03 §3.4.5 to §3.4.7 · ADR-0005 §2, §5.

## 5. Files and lane
- **May write:** §3's files and the tests that list families; the amendments ADR-0021 names (ADR-0001, 0002, 0005, 0006, 0009, 0013, 0018, the PRD's rows, `docs/lanes.md`), and 03, 04, 05 where they speak of the launcher.
- **Must not touch:** `AGENTS.md`, `docs/07`, the decisions log (lines proposed in the PR); `packages/ui`, `apps/web/src/app.ts` (`UI-21`).

## 6. Dependencies
`AND-00`. What it measured on the household's TV: H.264, HEVC, VP9, MPEG-2 in hardware, no AV1; AC-3 and E-AC-3 by its own word, no DTS; a WebView far above the floor of 83; 1.3 ms a message; memory is the tight one (350 MB, ADR-0021 §1.5).

## 7. Test plan
- **Unit:** every sample of `messages.json` through both readers; sizes; versions; types against schemas; the app's rows; the fake: lock, 2 s, reload, Back, keys, an older and a newer app.
- **By hand, once:** the fake in the repository's Chromium through Playwright, with 03 §7.3's CSP.
- **Device checks:** none.

## 8. Budgets
First download of the web: no growth. A message costs 1.3 ms (measured): `player.time` at most 4 times a second.

## 9. Privacy and safety notes
Rules 2, 4, 12. Samples: `provider.example`, `USER`, `PASS`. The household's TV is never named.

## 10. Out of scope
Any Kotlin; `packages/platform-android`; the engine; the transparent page; changing `app.ts`; removing `DIST-07`'s `launcher.ts` (the test app on the TV uses its token until `AND-02` replaces it).

## 11. Open points and traps
**Traps `AND-00` paid for:**
1. After a decoder's error, `prepare()` on the same player isn't enough: a **new player**.
2. `defaultFocusHighlightEnabled = false`, or Android draws its own frame over ours.
3. A WebView can't save a Blob: `app.saveFile`.
4. The app can speak only through the reply proxy of the page's first message; a reload gives another one.
5. `addWebMessageListener` gives strings; the worker has no bridge, so its requests go through `/native/` and their cancelling through the page.
6. The listener is told `isMainFrame` with each message: the app checks it, the rule on the origin alone lets a frame of the same origin in.

**UNVERIFIED:** which keys the WebView keeps for itself (the TV's key test, `US-52b`); a 5 MB message; `onPause` held for 2 s when Android is in a hurry; DTS, AVI and AV1 on a phone; picture-in-picture without a pause of the page.
**Not decided here:** who draws a subtitle **file** the person picks (`AND-05b`): offered on neither family until then.
