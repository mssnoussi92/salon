# ADR-0023: The TV's screens: web lists rebuilt first, Compose as plan B

- **Status:** **Accepted, closed by (a)** (2026-12-25): the rebuilt web lists pass on the owner's TV ([ADR-0021](0021-android-app.md) §1.5 has the figures), so every device keeps one interface and plan B isn't started. §4 stays as it was written, for the case where a later measure says otherwise. The order of §2 is the owner's decision (OD-28); the technique and the limits are the orchestrator's part.
- **Related:** [AND-00's results](../qa/and-00-results.md); [ADR-0021](0021-android-app.md) §1.5 (the limits); OD-28, OD-22; ADR-0003, 0005, 0006, 0014; [05](../05-ux-design.md) §3.7, §5; 07 §6.1; `UI-13b` (#84)
- `[n]` points to §6. **UNVERIFIED** means that nobody has measured it. MB are 1,024 KB.

## Context
The first version of this ADR (2026-12-24) recommended Compose. Then the last measures came in, on the owner's TV: Android TV 11, 1,349 MB of memory, a low-RAM device.

| Over the video | Limit | Salon's page | Without its effects | **A bare page** | Compose |
|---|---|---|---|---|---|
| Focus on 5,000 films, P50 / P90 | 100 / 150 ms | 354 / 440 | 269 / 400 | **49 / 70** | 31 / 49 |
| Focus on 2,000 channels | 100 / 150 ms | 217 / 323 | 126 / 224 | **49 / 63** | 39 / 47 |
| Arrow held on the films: rows; stops after | 100 of 100; 100 ms | 32 to 34; 11.7 s | 32 to 36; 10.9 s | **100**; 174 ms | 42 to 51; 149 ms |
| Frames lost at the screen, more than the video alone | 1 per 1,000 | 41 | not measured | not measured | **23** |
| Memory after 5 minutes | 280 MB on a 1 GB TV [1] | 419 and rising | 347 | 306 and rising | 151; 158 in 2 hours |

- **The WebView isn't the obstacle:** a page passes every limit of the focus on this TV.
- **The effects count, and more on the list than on the wall.** Without them about half of the distance to the bare page goes away on the channels, 15 to 28 % on the films. Salon's page still fails: on the idle list by its P90 (164 ms) and the held arrow only.
- **The rest is how Salon's lists and walls are drawn.** In the page without effects the focus has changed after 10 to 19 ms, but the picture is ready only after 70 to 217; in the bare page after 15 to 22. Scripts take 9 to 31 ms of it and style to paint 1 to 6, so most of the wait has no name yet on the TV. This is the likely reading, not a proof: the bare page has nothing else of Salon either. `UI-21` starts with a trace that names it.
- **Neither is without fault.** Over the video the bare page stops 174 and 287 ms after a held arrow, not 100. Compose fails two rows: its wall loses a third of the presses, about half over the video, and it loses frames at the screen.

## 1. The options, compared again

| | **(a) The web lists rebuilt** | (b) Compose over our core | (c) Compose, core ported to Kotlin |
|---|---|---|---|
| Focus | Shown possible, in flat colours and with nothing behind. With the real look **UNVERIFIED** | Shown, in Salon's paint, with nothing behind | As (b) |
| Memory | At least 306 for the bare page; the real one UNVERIFIED | 252 to 288, **calculated** (§4) | About 160 |
| Interfaces | **One, for every device** | Two: the TV's views again, and every later screen twice | Two, and 41,000 lines of core, 17,000 of view models and 66,000 of tests kept twice |
| First cost | One prototype (L); the other screens then use the same lists | Contract, headless core and base (M + L + L) before the first screen | Several L before the first screen |
| If it fails | We lose the prototype, unless its lists still help the LG | We keep two interfaces for nothing | The same, worse |

**Not chosen:** a page without any framework (the technique is in the rows, and Preact can stay around them, UNVERIFIED); React Native for TV [2] (the views again, and a large framework); the core on the home server (the TV would no longer open without it, ADR-0003). **(c)** only if no engine can run the core on the TV.

## 2. Decision
1. **First (a):** `UI-21` rebuilds the TV's list and wall in `packages/ui` with the bare page's technique and the real look "Le salon", and is measured on the same TV, with the limits of ADR-0021 §1.5.
2. **It passes: one interface for every device,** and Compose is dropped.
3. **It fails: plan B, (b),** if the owner still accepts its price, every new TV screen made twice (OD-28). It starts with `AND-00c` (§4). Nobody works on it before.

**The technique** (`tools/android-measure/page/bare.js`, on `AND-00`'s branch):
- rows are recycled, and each is a layer of its own, painted once when it is filled;
- the focus is one frame above the rows: a move shifts two layers and repaints nothing;
- what isn't the focus (the next row, the pictures) waits for the frame after. **The words that name the item don't wait:** they change in the same frame as the focus (05 §2.14), unlike in the bare page;
- no picture is asked for while an arrow is held.

## 3. What the prototype must show
**The limits are in ADR-0021 §1.5, and only there:** focus, held arrow, frames, video layer, memory, two hours, zaps, trips Home. This section says what is measured with them.

1. **The real look, whole.** `UI-13a`'s paint with halo and 1.08, **and the lamp's light and the arch's window** as [docs/design](../design/README.md) has them. `UI-13a` has neither, and they are the first and the last effect in 05 §3.7's order. They may be drawn as a still stage; the window's picture may come later than its words, as 05 §2.14 has it. A result without them doesn't close this ADR.
2. **If the look is too slow,** its effects go in the order of 05 §3.7, each with its price, and it is measured again.
3. **Salon's own data and view models,** on the list of channels and the wall of films, idle and over the video.
4. **The rules stay:** the focus (05 §5, ADR-0006), French and Arabic titles, the engine floor, the CSP.
5. **The bare page's own miss,** the stop after a held arrow over the video, needs an answer. A clue: on the films it had 22 slow frames, with 33 ms from style to paint. If only that row is left, it comes back to the orchestrator; nobody lowers it alone.

**On memory, care:** the bare page had reached 306 MB after five minutes and was still going up, on the wall of films, so 350 leaves less room than it seems. That no page of ours could stay under 280 is a guess from that one page. The size and the number of pictures kept are the first things to cut.

## 4. Plan B, ready: Compose over the TypeScript core
**What the core asks of its host.** It has no DOM, `fetch`, `Intl` or `setTimeout`. Through ports: a clock (`ports/clock.ts`), the network (`ports/http.ts`), three databases (`ports/storage.ts`), secrets (`ports/secrets.ts`). Directly: `AbortController`, `URL`, `TextDecoder` and Unicode's `normalize`. `Intl` is only in `packages/ui`.

| | **Hidden page in the WebView** | JavaScriptSandbox [3] | QuickJS [4], Hermes [5] | V8 in the APK [6] |
|---|---|---|---|---|
| Speed [7] | V8 with its compiler: 1 | V8; compiler UNVERIFIED | 9 to 102 times slower | 1; without its compiler 4 to 62 times slower |
| Memory | 122 to 130 MB for today's page, calculated; without screens UNVERIFIED | Its own process, no figure published | Small, UNVERIFIED | UNVERIFIED |
| Added to the APK | Nothing | Nothing | 0.7 to 2.6 MB | About 26 MB |
| To write for the host | Nothing of the above | All of it, the database on SQLite (L). Before WebView 143, and this TV has 142, the core can't speak first [8] | The same | The same |

**The hidden page first:** `AND-02` and `AND-03` build it anyway, and the screens not redrawn yet open in it. An interpreter would need one to two minutes for 10,000 films with clean titles (calculated, UNVERIFIED). Compose owns focus and scrolling and never waits for JavaScript; one Kotlin interface, `CoreHost`, hides the engine; if the renderer dies, the film goes on [9] and the core starts again. **Risks:** memory, 252 to 288 MB before real pictures (Compose 130 to 158, renderer 75 to 83, the WebView's share of the app about 47); timers slowed in a hidden page [10].

**Shared and twice.** Shared: the core (41,400 lines), the view models (17,100), the messages (3,600), the player; colours, sizes and icons are generated. Twice: the TV's part of the views and styles (23,200 + 13,300 lines for every device), focus, lists, pictures. Against drift: a Kotlin view decides nothing; one contract of snapshots and commands, whose sample messages both sides test; one script of keys per screen; each screen beside its picture in [docs/design](../design/README.md).

### The experiment that would come first: `AND-00c` (M; PLT with BE-1; nobody runs it now)
Can the real core run behind a Compose screen on this TV? On `AND-00`'s branch and tools, mock provider in the app, never merged.
1. **The host:** the Xtream adapter reads 5,000 then 10,000 films (12 MB at most), cleans their titles and stores them, in a bare hidden page and in JavaScriptSandbox; in QuickJS only if the page fails.
2. **One screen:** the wall in Compose, fed by the real `CatalogueService`, video playing. Then a web screen opened and hidden, and measured again.

| Measured | Limit (proposed) |
|---|---|
| Memory, all processes, after 10 minutes and after the web screen | ADR-0021's limit; 280 wanted |
| Focus, also while the list is being read; arrow held | ADR-0021's limits. Compose alone fails the held arrow today |
| First rows of 5,000 films | 3 s the first time, 1 s from the cache (US-26 AC4) |
| Timers of 1 s and 4 minutes, hidden for 15 minutes | Late by less than 1 s |
| The renderer killed by hand | The film goes on; the core answers within 3 s |

**Then, in order:** the contract with `CoreHost` (M); the core without screens (L); the base in Compose (L); Live TV (L), Home (M) and the player for films (M), which make the first version; Movies and Series (L); the rest, or it stays web (L).

## 5. What would make this wrong, and the owner
- **The real look costs what the bare page saved.** Then effects go first, then plan B.
- **The page passes five minutes and not two hours.** Memory decides as much as speed.
- **The technique doesn't fit the shared lists:** if the TV needs components that no other device uses, part of (a)'s advantage is gone. Say so in `UI-21`'s design.
- **For the owner, only if `UI-21` fails:** plan B or not. Each new screen of the TV is then made twice, so features reach the TV later or cost more; and a first version where Movies, Series, Search and Settings stay in the slower web screens. For `UI-21`: the TV again, for the same measure and an evening of two hours.

## 6. Sources
Read on 2026-12-24. The date is the page's own; "dev" is developer.android.com. The measures: [the results](../qa/and-00-results.md). Line counts: `main` at `311d79e`, without tests unless said.
1. dev/training/tv/playback/memory, 2026-09-15 (also ADR-0021 [11])
2. github.com/react-native-tvos/react-native-tvos, 0.88.2-0, 2026-12-16
3. dev/develop/ui/views/layout/webapps/jsengine; androidx.javascriptengine 1.1.1, 2026-09-23
4. github.com/dokar3/quickjs-kt 1.1.4, 2026-12-18, Apache-2.0; bellard/quickjs, 2026-06-04, MIT
5. github.com/facebook/hermes, MIT; `hermes-android` 260318099.0.9 on Maven Central. Needs our own C++
6. github.com/caoccao/Javet 6.0.5, 2026-12-13, Apache-2.0: 104 MB for four processor types
7. zoo.js.org, `engines.json`, builds of 2026-03, arm64: RegExp, EarleyBoyer, DeltaBlue, Splay. Another machine, not our code
8. Chromium source, `android_webview/js_sandbox/service`, branch 7499 (WebView 143), where message ports appear
9. dev/develop/ui/views/layout/webapps/managing-webview (`onRenderProcessGone`)
10. developer.chrome.com/blog/timer-throttling-in-chrome-88, 2021-01. Whether it touches a WebView behind Compose is UNVERIFIED
