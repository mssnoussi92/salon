# ADR-0023: The TV's screens in Compose, over our TypeScript core

- **Status:** **Proposed** (2026-12-24). A study: no code. It becomes a decision when three facts are in (§6) and the owner has answered §6's questions.
- **Related:** [ADR-0021](0021-android-app.md) §1.5 (the limits, and "the TV alone goes to Compose"); OD-22; ADR-0002, 0003, 0005, 0014; [05](../05-ux-design.md) §3.7, §5; 07 §6.1; `AND-00`, `UI-13b` (#84)
- `[n]` points to §7. **UNVERIFIED** means that nobody has measured it. MB are those of `AND-00`'s table (1,024 KB).

## Context
`AND-00`, part 1, on the owner's TV (Android TV 11, a low-RAM device), 2026-12-24. Same paint in both, halo and 1.08 included; Compose had Android's own font and nothing of Salon behind it.

| Measured | Limit | The page | Compose |
|---|---|---|---|
| Key to the focus, 5,000 films over the video, P50 / P90 | 100 / 150 ms | **354 / 440** | 31 / 49 |
| The same, 2,000 channels | 100 / 150 ms | **217 / 323** | 39 / 47 |
| Arrow held 100 times, over the video: channels; films | 100 rows, stops within 100 ms | **79 to 89; 33 to 40 rows** | 100 rows, 47 ms; **43 to 49 rows, 211 ms** |
| Frames lost at the screen, more than the video alone | 1 per 1,000 | **41.2** (decoder dropped 131) | **23.5** (decoder dropped 1) |
| Memory over the video, all processes | 280 MB [1] | **419**, of which 220 for graphics | 151 |

**Compose fails two rows as well:** the arrow held on the wall of films, and the frames. The two-hour run and a lighter page are being measured. Google gives 280 MB for TVs of 1 GB [1]; this one has a little more, and we keep 280 to be careful.

## 1. The options for the TV

| | (a) The web page, lighter | **(b) Compose over our core** | (c) Compose, core ported to Kotlin |
|---|---|---|---|
| Speed | Must become 3.5 times faster over the video. UNVERIFIED | Measured, but with no core behind it | As (b) |
| Memory | The app already takes 210 to 218 with the page hidden, so about 65 MB are left to draw with; the page uses 220 today | 252 to 281 **calculated** (§2) | About 150 |
| The look | The cuts of 05 §3.7: lamp's light, halo, 1.08, fades | Halo, 1.08 and gradient: measured. The rest UNVERIFIED | As (b) |
| Written twice | Nothing | The TV's views (§4) | Views **and** 41,000 lines of core, 17,000 of view models, 66,000 of core tests: every rule kept twice, for ever |
| Size | M to try; no promise | L for the base, then M or L per screen | Several L before the first screen |

**(d) Also looked at**
- **A page without a framework:** no evidence that Preact is the cost. A move already redraws only what changed (#94), and the memory is in graphics. No.
- **Web for the still screens, Compose for the lists and the player:** (b)'s way in (§5), and may last for Settings.
- **React Native for TV** [2]: keeps TypeScript, but the views are rewritten all the same and a large framework comes with them. No.
- **The core on the home server:** the TV would stop opening when the server is off (ADR-0003). No.

## 2. How the TypeScript core would run

**What it asks of its host** (`packages/core/src`). No DOM, `fetch`, `Intl` or `setTimeout`: `env.d.ts` declares the few web globals it may use.

| Need | Where | In a page | In a bare engine |
|---|---|---|---|
| Timers, clock | port `ports/clock.ts` | `platform-web/clock` | Kotlin adapter |
| Network, byte limit, `Retry-After` | port `ports/http.ts` (already has the kind `native`) | `/native/` (ADR-0021 §3) | Kotlin adapter |
| Database: three of them, indexes, ranges, all-or-nothing `tx` | port `ports/storage.ts`; `platform-web/db` | IndexedDB, unchanged | **SQLite behind the same port:** a table per store, values in JSON, keys encoded so that they sort. L |
| Worker | `rpc/*`, `worker/*`, `data-worker.ts` | unchanged | `rpc/in-process.ts` exists, but one thread then does everything; or two engines |
| `AbortController` | about 48 files | there | To write, S |
| `URL`, `URLSearchParams` | `sources/xtream/{paste,provider,server-url,values}.ts` | there | To write or bundle |
| `TextDecoder` | `sources/xtream/epg.ts` (UTF-8), `app/playback/subtitle-file.ts` (UTF-16, Windows-1256 and 1252) | there | Kotlin |
| `normalize`, `\p{L}` | `domain/text/{normalise,clean-title}.ts`, `sources/xtream/{values,paste}.ts` | there | In the engine's Unicode tables; to test |
| Random bytes; secrets | passed in by the caller; port `ports/secrets.ts` | there; Keystore | Kotlin |
| `Intl` | **only in `packages/ui`:** `i18n/{format,numbers,plural}.ts`, `browse/sort.ts`, `accounts/status-facts.ts` | there | Ask Android, or do without |

**The hosts compared**

| | **Hidden page, no screens** | JavaScriptSandbox [3] | QuickJS in the APK [4] | Hermes [5] | V8 in the APK [6] |
|---|---|---|---|---|---|
| Speed on arm64 [7] | V8 with its compiler: 1 | V8; compiler UNVERIFIED | 17 to 102 times slower | 9 to 53 times slower | 1, or 4 to 62 without its compiler |
| Memory | 122 to 130 MB for today's whole page, calculated; without screens **UNVERIFIED** | Its own process. Less than a WebView, says Google [3], with no figure | Small. UNVERIFIED | Small. UNVERIFIED | UNVERIFIED |
| Added to the APK, per processor type | 0 | 0 | 0.7 to 1.0 MB | 1.8 to 2.6 MB, and our own C++ | About 26 MB |
| Missing | Nothing | All of the right column above. Before WebView 143 (this TV's is older) the core can answer but can't speak first [8] | All of it | Most of it | All of it |
| Licence, upkeep | The system's | Apache-2.0, Google | Apache-2.0; engine MIT; one small project | MIT, Meta | Apache-2.0, active |

**What the speed means for us.** Reading 5,000 films with clean titles takes 0.2 to 0.3 s on the laptop (`US-29b` §8). If the TV is ten times slower, V8 needs 4 to 6 s there for 10,000. An interpreter 14 to 21 times slower again on regular expressions would need **one to two minutes** (calculated, UNVERIFIED), unless titles are cleaned only for the rows on screen. `US-26` AC4 allows 3 s for the first posters of 5,000 films.

**Chosen to try first: the hidden page.** `AND-02` and `AND-03` build it anyway: loader, CSP, `/native/`, database, worker. And the screens not redrawn yet open in the same WebView, on the same library.
- **Compose never waits for JavaScript to move the focus.** It owns focus, scrolling and pictures; the core gives data and takes commands. One message costs 1.3 ms (measured).
- **One Kotlin interface, `CoreHost`** (send, receive, restart), stands between the screens and the engine, so that the host can change without touching a screen.
- **Rows travel in pages ahead of the focus;** a 12 MB list never crosses.
- **If the renderer dies,** Android tells the app [9], the film goes on (Media3 is in the app's process), and the core starts again. It must then take over the stream that plays: new work in `PlaybackController`, under the same single lease.

**Its three risks.** *Memory:* Compose (130 to 151) + renderer (75 to 83) + the WebView's share of the app (about 47, by subtraction) = **252 to 281 MB**, before real lists and pictures. A page without screens must be lighter; by how much is what we don't know. *Timers:* Chromium slows them in hidden pages, to one a minute after 5 minutes [10]; whether that touches a WebView behind Compose is UNVERIFIED (way out: Android's clock behind the `Clock` port). *Start:* the page alone took 2.5 s; Compose can show its frame before.

## 3. The smallest experiment: `AND-00b` (brief)

| | |
|---|---|
| **Question** | Can the real core run behind a Compose screen on this TV, and in which host? |
| **Size, role** | M; PLT with BE-1. On `AND-00`'s branch and tools (`apps/android-measure`), never merged; mock provider inside the app; no account, no network |
| **Step 1: the host** | One bundle: the Xtream adapter reads a real-shaped category, cleans titles, stores it. 5,000 films, then 10,000 (12 MB at most). Run in **(H1)** a bare hidden page with its worker and **(H2)** JavaScriptSandbox, storage in memory. **(H3)** QuickJS only if H1 fails |
| **Step 2: one screen** | The wall of films in Compose, rows from the real `CatalogueService` through step 1's best host, 1080p video playing. Then: open one web screen, hide it, measure again |
| **Out** | The look, the other screens, a finished protocol, SQLite |

| Measured, video playing | Limit (proposed) |
|---|---|
| Memory of all processes, after 10 minutes and after the web screen was shown and hidden | ≤ 280 MB; **≤ 250 wanted**, to leave room for the real screens |
| Key to focus on the wall, also **while the list is being read** | P50 ≤ 100, P90 ≤ 150 ms |
| Arrow held 100 times | 100 rows, stops within 100 ms (Compose alone fails today: fix it here or lower the rule) |
| 5,000 films: first rows | ≤ 3 s the first time, ≤ 1 s from the cache |
| A timer of 1 s and one of 4 minutes, hidden for 15 minutes | Late by less than 1 s |
| The renderer killed by hand | The film goes on; the core answers within 3 s |

**Reading it.** H1 passes: (b) with the hidden page. H1 fails on memory only: H2 or H3, with SQLite (one more L). Every host fails: move the list's path alone (fetch, parse, clean titles) to Kotlin and measure again before anyone speaks of (c). The owner lends the TV for about 40 minutes, then it works alone.

## 4. What is written twice, and what isn't
Lines on `main` today (`311d79e`), without tests.

| | Lines | On the TV in Compose |
|---|---|---|
| Core: domain, sources, data, services, playback rules | 41,400 | **Shared,** unchanged |
| View models (`features/**/*.ts`, no DOM, no Preact) | 17,100 | **Shared.** They already are stores and commands (`ScreenModel`, ADR-0014 §4). To do: snapshots that fit in a message, and 5 models that import a `.tsx` |
| Messages, English and French | 3,600 | **Shared:** the core's side builds the sentence, Compose shows it |
| Colours, sizes, durations; icons | 210 properties; 51 icons | **Generated** for Kotlin from `tokens.css` and `sprite.svg` |
| The player | AND-04 | **Shared:** Media3, the lock, redaction |
| Views (`.tsx`) and styles | 23,200 + 13,300 | **Twice,** for the TV's part only |
| Focus engine, virtual lists | 2,300 + 2,200 | **Twice:** Compose has its own; our rules (05 §5) are applied to it |
| Loading and keeping pictures | Small | **Twice** |

**What keeps the two from drifting apart**
1. **A Kotlin view decides nothing.** What to show, in which order, with which words: the view model. A rule found in a view is a review defect, on both sides.
2. **One contract:** the snapshots and commands are schemas in the core (contract PR). TypeScript tests write sample messages from the real models; Kotlin tests read the same files. CI fails if one side moves alone.
3. **One script of keys per screen** (05 §5's focus rules as data), played on the web's TV mode and on Compose.
4. **Generated files are checked in CI** (tokens, icons), and every screen's PR shows Compose beside its picture in [docs/design](../design/README.md).
5. Nothing secret in a snapshot: no stream URL, no login. Poster addresses are never logged.

## 5. The plan

**Starts now, whatever is decided**

| Item | What of it |
|---|---|
| `UI-13b` (#84) | The logic (stage, Back, `onHold`, window, side sheets) and **the laptop's half**. Not the TV's frame |
| `UI-14` to `UI-19` | Phone, Fold, laptop, on `UI-13c`'s stage. Two wait for their data items, as in 07 §6.1. Rules still in a `.tsx` move to the view model on the way |
| AND-01 | As it stands: the phone needs the bridge in every option. The screens' contract comes after it (`TV-01`) |
| INF-4a, 4b; AND-02, 03, 04 | As they stand. AND-02 gains one line: on the TV the WebView may be behind |
| `AND-00b` | §3, after the 2-hour run |

**Changes if (b) is decided**

| Order | Item (proposed) | Size | Replaces, on the TV |
|---|---|---|---|
| 1 | `TV-01` Contract PR: snapshots and commands, `CoreHost`, sample messages; Live TV as the model | M | — |
| 2 | `TV-02` The core without screens: a second root beside `apps/web/src/app.ts`, restart, taking over a stream | L | — |
| 2 | `TV-03` The base in Compose: tokens, font, icons, focus signs, wall, table, lists, side sheet, pictures, going to a web screen and back | L | `UI-13b`'s TV frame |
| 3 | `TV-04` Live TV and the live player | L | `UI-17`, `UI-18` first half |
| 3 | `TV-05` Home | M | `UI-14` |
| 3 | `TV-06` The player for films and episodes: keys, tracks, failures, ends | M | `UI-18` second half |
| | **→ first version on the owner's TV** | | |
| 4 | `TV-07` Movies and Series: grids and pages | L | `UI-15`, `UI-16` |
| 5 | `TV-08` Accounts' sheet and Search; then Settings, sign-in, languages, Diagnostics, or they stay web | L | `UI-19`, `US-37` |

- `AND-05a` and `AND-05b` are then for the phone and the tablet only; on the TV `TV-04` and `TV-06` do their work. `AND-07`'s emulator also runs the Compose tests. `UI-20` measures the web without the TV.
- **The web's TV mode stays** as it is, in the new paint: for the LG, and for the screens the TV still opens. Its new frame is decided at the LG's turn.
- **The first version:** Home (Continue, the last channel, favourites), Live TV with its categories, and the player with zapping, tracks and failures. That is an evening of television. **Still web, and slower:** Movies, Series and their pages, Search, Settings, accounts, "Receive from my phone". They open only while nothing plays; a film chosen there plays in the new player.
- Kotlin, Compose and its TV library (stable since 2026-05-06 [11]) enter `toolchain-lock` in `TV-03`, each at least 14 days old.

## 6. Recommendation
**(b): Compose for the TV's screens, over the TypeScript core running in a hidden page, behind `CoreHost`.** The page would have to be 3.5 times faster and draw with a third of its graphics memory, before the richer look the owner asked for; Compose passes the focus limits with a wide margin. (b) keeps 62,000 lines common and writes the TV's views a second time. (c) writes everything twice, and only memory could justify it.

**Decide when three facts are in:** the lighter page's figures, Compose's two hours, `AND-00b`.

**What would make it wrong**
- **The lighter page passes every limit** with a look the owner accepts: stay with (a). One interface costs half of two.
- No host fits in 280 MB, or Android slows or kills the hidden page.
- Compose can't be cured of its two failures. The frame count itself needs a second look: the video alone loses 88 per 1,000 at the screen and none in the decoder.
- The team can't follow two interfaces: if a second screen in a row ships on the phone and waits on the TV, stop and reconsider.

**Questions for the owner**
1. From then on, each new screen is drawn twice, once for the TV and once for everything else. New features will reach the TV later or cost more. Do you accept that for a fast TV?
2. In the first version, Movies, Series, Search and Settings open on the TV as today, slower and in the older layout. Is that good enough to start, or do you want Movies and Series first?
3. May we use the TV once more, about 40 minutes with you, then an evening alone?
4. In the TV's Play Store, does "Android System WebView" offer an update? Please look, but don't install it yet: it would change what we measured.

## 7. Sources
Read on 2026-12-24. The date is the page's own; "dev" is developer.android.com.
1. dev/training/tv/playback/memory, 2026-09-15 (also ADR-0021 [11])
2. github.com/react-native-tvos/react-native-tvos, 0.88.2-0, 2026-12-16
3. dev/develop/ui/views/layout/webapps/jsengine; androidx.javascriptengine 1.1.1, 2026-09-23
4. github.com/dokar3/quickjs-kt 1.1.4, 2026-12-18 (sizes read in its library); bellard/quickjs, 2026-06-04
5. github.com/facebook/hermes, `doc/Features.md`; `hermes-android` 260318099.0.9 on Maven Central (sizes read in it)
6. github.com/caoccao/Javet 6.0.5, 2026-12-13: 104 MB for four processor types. J2V8 has no recent release
7. zoo.js.org, `engines.json`, builds of 2026-03: RegExp, EarleyBoyer, DeltaBlue, Splay. A public benchmark on another machine, not our code
8. Chromium source, `android_webview/js_sandbox/service`, branch 7499 (WebView 143), where message ports appear; before, the only function offered is `consumeNamedDataAsArrayBuffer`
9. dev/develop/ui/views/layout/webapps/managing-webview (`onRenderProcessGone`, renderer priority)
10. developer.chrome.com/blog/timer-throttling-in-chrome-88, 2021-01
11. dev/jetpack/androidx/releases/tv: tv-foundation 1.0.0 and tv-material 1.1.0, 2026-05-06

**UNVERIFIED, together:** every "calculated" figure of §1 and §2; the memory of any host without screens; timers in a hidden WebView; the engines' speed on our code; graphics memory given back when a web screen is hidden; the experiment's limits, which are proposals.
