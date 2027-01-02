# ADR-0021: Salon as an Android app, for the TV and for the phone

- **Status:** **Accepted by the owner** (2026-12-22, in chat: §12), after two independent reviews. `AND-00` has measured the TV (2026-12-24, §1.5): today's page is too slow there, a bare page isn't. So the TV's lists were rebuilt on the web (`UI-21`, OD-28), and pass on the TV (2026-12-25): one interface for every device. Compose, the plan B of [ADR-0023](0023-tv-screens-in-compose.md), isn't started.
- **Related:** OD-28 (the TV's lists rebuilt on the web first); OD-22 (the TV is the target, and Salon becomes an Android app; `UI-12`, #79); OD-21, OD-20, OD-14, OD-10, OD-08; PRD `DIST-01`, `DIST-04`, `DIST-07`, `PLY-02`, `ACC-15`, `MOV-13`, `SET-06`, M1, M3, M5, M10, US-47; ADR-0001, 0002, 0005, 0006, 0008, 0009, 0013, 0018; 03 §7; 06 §5.3
- `[n]` points to §13. **UNVERIFIED** means that nobody can tell without the device.

## Context
- **Today:** one hosted web page, and a thin launcher for the CHiQ (`DIST-07`), never built. The iPhone, the laptops and the LG keep the web version.
- **What a browser can't do for us:** AC-3 and E-AC-3 sound (off in Chromium's Android builds [1]); the languages inside a film (no `audioTracks`); providers without CORS (three of five are unknown, docs/09); a lock on the screen's sleep, a Keystore, downloads; starting without the home server.
- **The CHiQ runs Android TV 11.** Its memory and its WebView version were unknown here; one CHiQ sheet with Android 11 says four Cortex-A55 cores and **1 GB** [2]. `AND-00` has measured both since (§1.5).

## Options

| | (a) Thin WebView, hosted page | **(b) Web app in the APK, native player under it** | (c) Native rewrite (Compose) |
|---|---|---|---|
| Interface | The web one | The web one, everywhere | A second one, beside the web one |
| New code | Very little | Bridge, player, shell: a few thousand lines (estimate) | 66,000 lines of interface again; 35,000 of core to port or to host |
| Home server off | Nothing opens | Opens and plays; no search, no phone-to-TV | As (b) |
| Formats | The browser's | Media3: HLS, `.ts`, MP4, mkv, AVI; H.264, HEVC, AC-3, E-AC-3 **where the device decodes them** [3]; subtitles in the file [4] | As (b) |
| Frame rate; sound passed on to an amplifier | No | Yes, if the TV allows it [5] | As (b) |
| Zapping | A playlist, then whole segments | Starts after 1 s of media [4]; reads `.ts` directly. Gain UNVERIFIED | As (b) |
| Arrows, start, memory | The WebView's | The WebView's, but the picture no longer goes through it | Better in principle; one Compose app had 49 to 77 % late frames on a 2016 TV [6] |
| Updates | At once | A signed APK | A signed APK |

Nobody has published a fair WebView and Compose comparison on a cheap TV: `AND-00` makes ours. YouTube's TV engine recommends the video in its own layer, as (b) does [7]. Jellyfin uses (b) on the phone and **(c) on the TV** [8].

## Decision

### 1. Option (b)
1. **One Gradle project, `apps/android`, one APK** for phone, tablet and TV: one activity with `LAUNCHER` and `LEANBACK_LAUNCHER`, no touchscreen or leanback required [9]. No Capacitor. The app tells the page `tv` or `touch` (`UiModeManager`).
2. **Layers,** back to front: black window, `SurfaceView` [10], Media3's subtitles, transparent WebView.
3. **`DIST-07` is dropped;** its duties move into the app.
4. **Two names that can never change,** because storage, updates and Google's registration hang on them:
   - the application id: **`household.salon.app`** (`household` isn't an internet domain, so it borrows nobody's name; `.salon` is one), with `household.salon.app.staging` beside it;
   - the page's address (§2).
5. **`AND-00` and `UI-21` have decided: web screens on the TV too.** The limits, measured on the owner's TV. **They are written here only** (amended 2026-12-24, AM-44):

| Measured | Limit | If it fails |
|---|---|---|
| Key to the frame that shows the focus, pictures loading: Salon's list of 2,000 channels and its wall of films, idle and over a 1080p video | P50 ≤ 100 ms, P90 ≤ 150 ms (M5) | **`UI-21`:** the TV's lists and walls rebuilt on the web, with the real look, and measured again. Too slow with the look: its effects go in the order of 05 §3.7. Still failing: the TV alone goes to Compose, on the same player (plan B, ADR-0023), once the owner has said so (OD-28) |
| An arrow held: 100 repeats at 50 ms | The focus stops within 100 ms (05 §5.3, rule 5), and all 100 rows have moved | As above |
| Frames dropped **by the decoder** in 5 min of video with the overlay moving, against the same run without the page. The count at the screen is recorded only. *(2026-12-25, AM-62)* When the two hours are measured too, they decide this row | At most 1 in 1,000 more (**set by us,** below) | The player becomes its own full-screen activity on that device (`native-fullscreen`, already in the port) |
| The video's layer in `dumpsys SurfaceFlinger` | `DEVICE` | As above |
| Memory of all the app's processes over the video, page or Compose: the highest reading **of the two hours** | **≤ 350 MB on this TV** (**set by us,** below). On a TV of 1 GB: ≤ 280, Google's limit [11] | Smaller buffers and lists; then Compose, if it passes |
| 2 hours, 20 zaps, 3 trips Home | No kill while the app is in front; over the 2 hours, 98 % of the film played (proposed) and no player error | As above |
| WebView version | ≥ 83 | Update it; if the TV can't, the TV goes to Compose |
| The worker runs from the APK and reads 12 MB with its headers from `/native/` (§3) | Yes | No worker: the data runtime runs in the page (03, GA-1). No `/native/`: the page makes the calls, by the bridge, in pieces |
| A redirect to the app's own host is refused, its files still load (§2) | Yes | The page lives at `https` from the first version (§2, way out) |
| Cold start | M1: P50 ≤ 2.5 s, P90 ≤ 4 s | Recorded; it doesn't decide alone |

**Two limits are ours, set on 2026-12-24.**
- **350 MB.** Google's 280 is for a TV of 1 GB, and it gives no figure for one of this size, 1,349 MB. The same share would be about 370; we stay under it, because Android calls this TV low-RAM and Google wants little graphics memory (30 to 40 MB on 1 GB, where the bare page below had 140). It is judged on the two hours, because after five minutes Salon's page and the bare one were still going up. That Android leaves the app alone at 350 is UNVERIFIED: the two hours tell.
- **The decoder's count.** `AND-00` counted at the screen, with the same limit. There the video alone loses 88 frames per 1,000 while its decoder drops none, so that count isn't understood, and neither the page nor Compose passes it.

**`AND-00`'s outcome (2026-12-24; [every figure](../qa/and-00-results.md)).** Against the limits as they stood that day, nobody passes every row:
- **Salon's page fails** the focus (P50 151 to 354 ms), the held arrow and the frames (41 more per 1,000 at the screen, and its decoder dropped 131), and takes 419 MB. Without its effects it is faster but still fails: P50 94 and P90 164 ms on the list of channels, P50 126 to 269 elsewhere.
- **Compose passes** the focus (P50 25 to 39 ms) and the two hours (158 MB at most). **It fails two rows:** an arrow held on the wall of films, where it moves 62 to 69 rows of 100, 42 to 51 over the video, and stops 102 to 211 ms after the key; and the frames, 23 more per 1,000 at the screen (its decoder dropped one).
- **A bare web page, which nobody had planned, passes** the focus (P50 38 to 49 ms) and moves every row. **It fails** the stop after a held arrow over the video (174 and 287 ms). It had reached 306 MB after five minutes. Its frames at the screen and its two hours weren't measured.
- The rest passes: the video's layer, the zaps, the trips Home, the WebView, the worker, `/native/`, the redirect. The cold start misses its P50 by 40 ms.

**`UI-21`'s outcome (2026-12-25; [every figure](../qa/and-00-results.md) §6): the web stays.** The rebuilt lists with the whole look, on the same TV, P50 / P90 in ms. **Three rows are over their limits;** below the table, why they don't decide:

| | Before | **Rebuilt** | Limit |
|---|---|---|---|
| 2,000 channels | 151 / 217 | **66 / 83** | 100 / 150 |
| 2,000 channels over the video | 217 / 323 | **90 / 118** | 100 / 150 |
| 5,000 films | 258 / 319 | **66 / 83** | 100 / 150 |
| 5,000 films over the video | 414 / 506 | **129 / 171: over** | 100 / 150 |
| 1,800 categories over the video | 167 / 242 | **164 / 236: over** | 100 / 150 |
| Five minutes over the video: frames dropped by the decoder | 131 in all | **2.7 per 1,000: over** | 1 per 1,000 |
| Two hours over the video: frames dropped by the decoder; memory; film played | not measured | **0.1 per 1,000; 311 MB at most; 99.9 %** | 1 per 1,000; 350 MB; 98 % |

"Before" is Salon's page on 2026-12-24 for the channels, and measured again on the 25th for the films and the categories (the films had 237 / 284 and 354 / 440 the day before).

- **The look changes no row's result.** Over the video, where it was measured, the light, the window, the halo and the slide cost 1 ms at P50, and 4 (films) to 11 ms (channels) at P90.
- **The films over the video:** no screen of Salon shows that wall over a video. It is looked at again if one ever does.
- **The categories over the video,** which Salon does show: the tool pressed every 400 ms and a category opens 300 ms after the key is up, so nearly every press waited behind an opening. `UI-21b` makes the rail wait at the remote's own pace. That it is enough on the TV is UNVERIFIED, and so is the rail without a video: both at the next occasion.
- **A held arrow** goes faster and faster in the rebuilt lists (05 §5.3), so it moves 187 to 434 rows, where the limit asks for 100. It stops within the limit by the median of its holds, 27 to 82 ms after the key; the slowest single hold took 112, over the video.
- **The frames of the five minutes** are over the limit, with two freezes of the page (2.2 s and 0.3 s); the video alone lost none. The two hours, at the same pace of presses, gave 0.1 per 1,000, and none in their first five minutes. **From here on the two hours decide this row** (AM-62), as they do for the memory: a household watches for hours. The likely cause is the tool, which read the film's layer all the time in the five minutes and not in the two hours: UNVERIFIED.

**Compose can't call our TypeScript core:** it would need a JavaScript engine in the app, or a port. The measure leaves that out, so it shows native at its best.

### 2. The page's address inside the app
**`http://appassets.androidplatform.net/`,** through `WebViewAssetLoader` with `setHttpAllowed(true)` [12]. The page's storage belongs to it: **changing it empties the library.**

- **Why not `https`:** the posters are plain HTTP. From an `https` page Chromium 159 blocked the mock's images and API calls; from an `http` page both worked. Allowing mixed content is "strongly discouraged" [13].
- **Nobody on the network may answer for that address.** The app answers every request for it, with a 404 when a file is missing. That isn't enough: **the app isn't asked about the target of a redirect** [14]. So the network security config **must** refuse cleartext to that host. On WebView 109 the app's own answers still arrive (the review); on the CHiQ: §1.5.
- The app sends the CSP of 03 §7.3 with the page and its worker, **with `connect-src 'self'`:** since §3 they call nothing else directly, and a forgotten direct call fails in the tests.
- **Way out** (replaces ADR-0018's, which needs the server): if a WebView ever refuses `http` pages, the page moves to `https` on the same host, and pictures go through the app too (§3.3). The old page can't run any more to hand over its library, so **the app keeps a regular copy of it in its private files, without the logins,** and a new page with an empty library reads that.

### 3. The network
1. **Every API call goes through the app.** The page or its worker asks `/native/…` on its own address, with the real one in a header; the app fetches it and streams the answer back. One way for every provider, CORS or not, and no address for Chromium to log. UNVERIFIED from the worker (§1.5).
   - **The answer is always 200.** A `WebResourceResponse` can't carry a 3xx [36], while our port promises any status. The real status, the final address, `Retry-After` or the kind of failure travel in headers.
   - The app enforces the timeout itself, `http(s)` only, a fixed list of headers and `maxBytes`. It follows redirects itself, **never from a public address to a home one;** the player follows the same rule.
   - Before the headers arrive, the app probably can't see that a call was cancelled (inference): the page tells it with `http.abort`.
2. **`POST` and `PUT`** (the TV's code, the phone's answer to it, search) go through the bridge: the loader never sees a body.
3. **Posters** load directly, with the WebView's own cache. Cleartext is allowed to every host but §2's, as in ADR-0009. An `<img>` can't send a header: pictures through the app (§2) would need a path of their own, which answers with pictures only.
4. **The home server is optional:** its address is a setting, asked for when a feature needs it.

### 4. The player: one more engine
- **Port change:** `presentation: 'underlay'`; `VideoHost` stands for a rectangle. `PlayerEngine` gains one option: `load` may open paused (AM-85). Two capability families, TV and touch, with `media3` first and another app as the way out.
- **The lease stays in the page** (ADR-0005), with a second lock in the app:
  - one player; a new `load` closes the old stream before it opens;
  - `released` means that the connection is closed;
  - events of an older `load` are dropped, except its `released`: it comes once for every load, or the page's lease would wait for ever;
  - the player stops within 2 s when the app is hidden (US-47), except in picture-in-picture or sound only;
  - it stops when the page reloads or its renderer dies.
- **It brings** real HTTP errors, no autoplay refusal, and buffers we can cap (32 MB on the TV to start with).
- **Dolby sound (AC-3, E-AC-3), DTS, AVI and MPEG-2 depend on the device's own decoders;** a TV without a soundbar has nothing else, and `AND-00` lists what it has. Without the decoder, Salon takes another audio track of the same film if there is one, else says so in plain words. No FFmpeg: the ready-made build is GPL-3.0 (PRD §5.6).

### 5. The bridge
**`SalonNative`, through `addWebMessageListener`,** for §2's origin and the main frame only [15]. `addJavascriptInterface` is visible to every frame, with no way to tell who calls [16]. **It needs WebView 83:** in 81 it exists for development only [17].

JSON messages with a type, an id and a schema, checked on both sides; an unknown type is an error. **The contract is `core/ports/native.ts`** (types, versions, sizes) with its schemas in `core/schemas/native.ts` (`AND-01`); both languages test the same samples. The table is its summary. **S** = carries a secret.

| Page → app | App → page |
|---|---|
| `hello`: protocol, build | `hello.ok`: protocol, versions, memory, `tv` or `touch`, what this app has, decoders, outputs |
| `player.load` **S**: seq, address, live or file, start, muted, paused | `player.firstFrame`, `.playing`, `.paused`, `.stalled`, `.ended`, `.released`: seq |
| `player.play`, `.pause`, `.seek`, `.mute`, `.selectAudio`, `.selectText`, `.release` | `player.time`, `.tracks` |
| `player.layout`: rectangle, fit, subtitle lift and size | `player.error`: kind, HTTP status, code; **never an address or an exception's text** |
| `session.meta`: title, line, live; `session.mode`: picture-in-picture, sound only | `media`: play, pause, stop, seek, **nothing else** |
| `http.send` **S** (`POST`, `PUT`), `http.abort` | `http.answer` **S** |
| `secrets.get`, `.set` **S**, `.delete`, `.clear`; `library.save`, `.load` | `secrets.value` **S**; `library.copy` |
| `downloads.add`, `.pause`, `.resume`, `.remove`, `.list`: names only, fields with `AND-12` | `downloads.changed`: the same |
| `app.openExternal` **S**, `.saveFile` **S**, `.exit`; `.update`: name only, fields with `AND-08` | `key`, `back`, `lifecycle`, `insets` |
| `error`: a code and the names of the wrong fields, never a value | `error`: the same; `ok`: done, for what has nothing else to answer |

**A stream's address** exists only in the two messages that play it: `player.load`, and `app.openExternal` for another app, after the release. The app keeps it in memory in a type that prints `<redacted>` and drops it at `release`: never in saved state, the media session, a crash text or Logcat.

**Logcat.** When a call fails, Chromium writes the full address in it, name and password included (seen on WebView 109). §3 removes that case. For the others, release builds return `true` from `onConsoleMessage`; an emulator test makes calls fail, the worker's included, then searches `adb logcat` for `USER` and `PASS`.

### 6. Android's own surfaces

| | Phone, tablet | TV |
|---|---|---|
| Picture-in-picture | Yes | No: Google doesn't allow media in it on a TV [18] |
| Lock screen, headset, remote's media keys | `MediaSessionService` [19]: play, pause, stop, seek | The remote's keys |
| Sound only | When the person asks; it still counts as one stream | No |
| Screen on | While the picture moves | Same |
| Back | `OnBackPressedCallback` → `back`; the page goes up one level or lets the app leave. The history trap of ADR-0006 isn't used. Apps for Android 16 no longer get the key [20] | Same |
| Edges, fold | `env(safe-area-inset-*)` from WebView 136 or 144 [21], `insets` before; folding never restarts the page | Overscan margins |
| "Continue watching" row | — | Not now: it ends on Google TV in the second half of 2027 [22] |
| Voice | The keyboard's microphone | The same (UNVERIFIED); not in the TV's global search |

**`salon:` links.** A link only opens a screen; it never changes the server or sends an account without a confirmation showing the address. A home `http://` address can't be a verified link [23].

### 7. Installing, updating, going back
1. **First install** with `adb`, or from the home server. **Updates** (`SET-06`): the app sees a new version on the home server and hands it to Android, which refuses another signature. Since Android 12 this may need no tap [24].
2. **Web code never updates by itself:** a page fetched over plain HTTP and given this bridge would hand our secrets to the network.
3. **`versionCode`** = minutes from 2026-01-01 00:00 UTC to the build (Android's limit is 2,100,000,000 [25]). A later build always has a higher number. One CI run builds "Salon staging" and "Salon" from the same commit with the same number: what was tested is what gets installed.
4. **A rollback is the old code rebuilt with a higher `versionCode`; each release can open the database of the next one.** Today it can't: IndexedDB refuses an older version number (`VersionError`). So databases only gain things, and an older build opens the version it finds. **Forward again,** the migration won't run twice: a newer build accepts records written by the older one, and never assumes that a migration touched them all. Part of `AND-03`.
5. **Google's developer verification** [26]. **"In 2027" everywhere,** with no month, and nothing official about TVs. An unregistered app can then be **neither installed nor updated** outside `adb` or a one-time "advanced" setting with a 24-hour wait. A free account covers 50 devices and asks for a legal name and address.
6. **Samsung's Auto Blocker** must be off during an install [27]. Play Protect may offer a scan [28].
7. **Target 36.** 37 asks for permission to reach home addresses [29].

### 8. Films and episodes kept on the phone (OD-21)
**The way is this app, on the phone and tablet only.**
- Media3's `DownloadService` resumes, waits for Wi-Fi, and stops with a reason [30]; 6 hours a day in the background at most [31].
- **A download is a stream, and watching always wins:** `player.load` stops that account's download, waits until its connection is closed, then opens. One download at a time per account; a pause before it goes on (a panel held a slot for 30 s).
- Media3's database holds `salon-media://<account>/<item>`, never an address. The real one is built at each opening, with the login from the Keystore.
- Private storage, 2 GB always left free. Without a network the app opens on "On this phone".

### 9. What the interface must respect from now on
**docs/05 §3.7 holds the rules** (it arrives with `UI-12`). Three more, for the code:
1. Subtitles may be drawn by the app: the page gives their lift and size, and nothing depends on `::cue`.
2. Track menus come from the engine's `tracks`, and no feature touches `<video>` itself.
3. No `location.port`, and no `/api` taken for granted on the page's address.

### 10. Versions, privacy, build, tests
- **Lowest: Android 8 (26) and WebView 83.** Below 83 one native screen says so, with the version found, and opens WebView's Play Store page. The web version keeps its floor of Chromium 79.
- **Versions,** each at least 14 days old, and a set that builds with `compileSdk 36`: the list in [AND-00](../briefs/AND-00.md) §5 without Compose, and Robolectric 4.18.1 [32]. Apache-2.0, Robolectric MIT.
- **Nothing goes to Google** (ADR-0001 item 5, M10): `EnableSafeBrowsing=false`, `MetricsOptOut=true`, `setUsePlatformDiagnostics(false)` [33]. Google advises to keep Safe Browsing on; but this page never leaves its host.
- **Nothing leaves with a backup:** `allowBackup=false`, and from Android 12 `dataExtractionRules` that exclude everything, for the cloud and for transfers to a new phone [34].
- **`onRenderProcessGone`:** stop the player, throw the WebView away, build a new one, come back to the same screen. Where the TV has no separate renderer process (`AND-00` tells), the whole app stops, and starts again there. Tested with `chrome://crash` [33].
- **CI** builds the two apps unsigned (§7.3) and holds no secret. The laptop signs them (06 §5.3).
- **Tests:** Playwright with a fake `SalonNative`; the engine contract tests; Robolectric for the bridge, the lock and redaction; an emulator, by hand first, nightly later (`AND-07`).

### 11. Threat model

| Risk | Answer |
|---|---|
| The provider's login is read on the wire | **Unchanged:** the provider has no HTTPS |
| Code injected from the network | Page, worker and styles come from the APK; §2's refusal; CSP |
| A false update | Android checks the signature. The first install has no such check: use `adb` |
| The provider's answers | Data, never HTML. `http(s)` only: never `file:`, `content:`, `intent:`. No redirect to a home address (a poster's still can, but nobody can read the answer) |
| A frame or another page reaches the bridge or `/native/` | No foreign frame (CSP); origin and main frame checked; the page never leaves its host; `/native/` needs a header only our own page can send (§3.3 for pictures) |
| A fault in our page (XSS) | It could play, download and read secrets, as today. No message runs code or opens a file |
| Another app | One exported activity, for `salon:` links; the media session shows titles only and takes four commands |
| A lost phone | Private storage, no backup, the Keystore from the first real install on (`AND-03b`) |
| Logs | §5 |
| The signing key | Two offline copies, never in CI or on the server. Where they are isn't written in the repository |

## Consequences
- **Positive:** one interface everywhere, open with the server off; what a browser refuses (Context); picture-in-picture and downloads without a second app.
- **Negative:** the TV still depends on a WebView, **the strongest objection**; each release is signed and installed; Kotlin, a second language, enters the project; the app starts with an empty library (`LIB-08` and the phone-to-TV code fill it).
- **Amends** (done with `AND-01`, 2026-12-25, but for AGENTS.md and 07, which are the orchestrator's):
  - **OD-14 item 1, OD-20 item 3** (the device order): §12.
  - ADR-0001 item 7 (the way: §8). ADR-0002 (`apps/android`, `packages/platform-android` replace three planned packages). ADR-0005 (`underlay`; Media3 comes now). ADR-0006 (no history trap in the app). ADR-0009 (the CHiQ row, the app's address, updates). ADR-0013 (its baseline holds in the app too). **ADR-0018** (its exit path covers the web version only; the app's is §2).
  - **07 DL-2** (the launcher, no APK before Later): replaced by `AND-00` to `AND-05a`.
  - PRD: `DIST-01`, `DIST-04`, `PLY-02`, `ACC-15`, `SET-06` come forward, `DIST-07` goes; US-18's launcher criteria move to the app; US-47 gains "sound only".
  - **AGENTS.md** (the orchestrator, with the owner's decision): "What Salon is" (devices, order); rules 4 (second lock), 8 (WebView 83 for the app), 11 (the app sends the CSP), 12 (Logcat), 15 (Gradle's versions); the layout and lane L7 (`apps/android`, `packages/platform-android`, no `apps/android-launcher`); the build and signing commands.

## Alternatives considered
- **(a) now, (b) later:** throws the launcher away.
- **The player in its own activity:** second controls, list and banner. Kept as the way out.
- **`TextureView`:** more power, less exact timing [10].
- **Two APKs; Google Play:** two builds; a review of an app that opens any address.

## Delivery (a new section for docs/07)
Sizes as in 07 §4.0. docs/07 points here for them.

| # | ID | Item | Size | Depends on | Role |
|---|---|---|---|---|---|
| **0** | **AND-00** | **Done** (2026-12-24, [results](../qa/and-00-results.md)). **Measure the real TV** (§1.5), [brief](../briefs/AND-00.md). Built in GitHub Actions with a throwaway key and its own id, never merged. **Before AND-01, and before `UI-13b` freezes the TV's stage** | M | the owner: about 25 minutes, then the TV alone, in two parts | PLT |
| **1** | AND-01 | Contract PR: `underlay`, two families, the bridge's schemas, the fake `SalonNative`. [Brief](../briefs/AND-01.md) | M | 0 | TL |
| | INF-4a, INF-4b | Signing tools on the laptop; the key and its copies | S + S | the owner | OPS |
| | AND-02 | The shell: loader, refusal of §2, CSP, navigation lock, Back, keys, insets, banner, screen on, WebView check, §10's rules, silent console with its Logcat test, CI | L | AND-01 | PLT |
| | AND-03 | `platform-android`: composition, bridge, `/native/`, `POST` and `PUT`, server address, databases that survive a rollback and the way forward | M | AND-01 | PLT, BE-1 |
| | AND-04 | The player: Media3, the lock, the engine, its capability rows, redaction | L | AND-02 | PLT |
| | AND-05a | On today's player: transparent page, picture rectangle | S | AND-04 | FE |
| | | **→ "Salon staging" on the Fold, then on the CHiQ** | | | the owner |
| | AND-03e | **Receive from another device** on a phone and a tablet (ADR-0012 §11, AM-83): the household's accounts are in the phone's browser, and the app has a storage of its own. [Brief](../briefs/AND-03e.md) | S | AND-03, AND-05a | FE |
| | AND-03b | Logins in the Keystore, the library's copy (§2). **Before the first install of the real "Salon":** logins moved later would be missing after a rollback | S | AND-03 | PLT |
| **2** | AND-05b | The player in the new look: track menus, subtitles. [Brief](../briefs/AND-05b.md) | M | AND-05a, `UI-18` | FE |
| | AND-06 | The device's facts in Diagnostics | S | AND-04 | PLT |
| | AND-07 | Nightly tests on an Android TV emulator [35] | M | AND-05a | OPS |
| | AND-08 | Updates from the home server (§12) | M | step 1 | PLT |
| | AND-09 | Phone: picture-in-picture, lock screen, sound only | M | step 1 | PLT |
| | AND-10 | TV: frame rate | S | step 1 | PLT |
| | AND-11 | Export and import files, open in another app | S | step 1 | PLT |
| **3** | AND-12 | Downloads, design PR first | L | AND-03b, AND-09 | PLT |
| | AND-13 | "On this phone" | L | AND-12, `UI-16` | FE |
| | AND-14 | Next episodes kept, watched ones deleted | M | AND-13 | FE, PLT |

**`UI-21`'s result is there** (2026-12-25), so `AND-02` and what follows may start, in the order of 07. `INF-4b` waits for the owner's answer about the copies (§12).

**Device order** (§12): the TV is the target (OD-22), so the CHiQ moves ahead of the companion's next items and of the iPhone. The Fold stays the first test device: it is in the owner's hands. The LG stays last.

## 12. What the owner was asked, and what is still open
Asked and answered in the chat on 2026-12-22, recorded by the orchestrator:

| Asked | Answer |
|---|---|
| One Android app for the TV and the phone: the screens stay web screens, with Android's own player under them. The TV is measured first. **The price if the measure fails,** as the owner was told: the TV's screens may have to be made a second time. In full: in Android's own way, about the whole new look again, and every later screen twice | **Yes** |
| May we measure on the CHiQ? 25 minutes with the owner, then the TV alone (3 hours in one go, when it was asked) | **Yes.** The owner asked whether the TV can be used meanwhile: `AND-00` now has two parts, and using the TV simply stops one |
| Which Android the TV has | Android TV 11 |

**The device order was announced, not asked:** the orchestrator told the owner that the CHiQ goes ahead of the iPhone and of the companion's next items, unless the owner objects; the answer raised no objection (OD-22 item 8).

**Still open, not asked yet:**
1. **Who keeps the two copies of the app's signature** (`INF-4b`). The place isn't written here. If all are lost, the app must be deleted and installed again on each device.
2. **Google's developer verification** (§7.5): in 2027 an app needs a free account there, with a legal name and address, or `adb`, or a special setting on each device.
3. **Updates that arrive by themselves** (`AND-08`) depend on 2. Suggested: from the laptop for now, and decide before that item.
4. Sound that goes on when the phone's screen is off (`AND-09`). Suggested: only when the person asks for it.

## 13. Sources
Read on 2026-12-22. The date is the page's own; "dev" is developer.android.com.
1. `media/media_options.gni`, Chromium's main branch that day
2. CHiQ L32D6C, a seller's copy of the sheet, no date; not known to be this TV
3. dev/media/media3/exoplayer/supported-formats, 2026-11-16
4. Media3 1.11.1 source (`MatroskaExtractor`, `DefaultLoadControl`), 2026-09-11
5. dev/media/optimize/performance/frame-rate, 2026-12-22
6. github.com/Flow-Tube/Flow/issues/2311, 2026-11-23 to 30; one user's report
7. developers.google.com/youtube/cobalt, `howto_decode_to_texture`, 2026-06-30
8. github.com/jellyfin/jellyfin-android and /jellyfin-androidtv
9. dev/training/tv/get-started/create, 2026-12-15
10. dev/media/media3/ui/surface, 2026-12-02
11. dev/training/tv/playback/memory, 2026-09-15
12. dev/reference/androidx/webkit/WebViewAssetLoader.Builder, 2026-12-08
13. dev/reference/android/webkit/WebSettings, 2026-12-17
14. dev/reference/android/webkit/WebViewClient, 2026-12-17 (`shouldInterceptRequest`)
15. dev/reference/androidx/webkit/WebViewCompat, 2026-12-16
16. dev/privacy-and-security/risks/insecure-webview-native-bridges, 2026-10-23
17. `SupportLibWebViewChromiumFactory.java`, Chromium tags 81.0.4044.138 and 83.0.4103.106
18. dev/training/tv/get-started/multitasking, 2026-12-22
19. dev/media/media3/session/background-playback, 2026-12-22
20. dev/guide/navigation/custom-back/predictive-back-gesture, 2026-12-22
21. dev/develop/ui/views/layout/webapps/understand-window-insets, 2026-12-22
22. android-developers.googleblog.com, 2026-05-19
23. dev/training/app-links/verify-applinks, 2026-12-22
24. dev/reference/android/content/pm/PackageInstaller.SessionParams, 2026-12-17
25. dev/studio/publish/versioning, 2026-12-11
26. dev/developer-verification/guides (faq, limited-distribution), 2026-11-30 to 12-03; android-developers.googleblog.com, 2026-03-30
27. samsung.com support; 9to5google.com, 2024-07-23
28. support.google.com/googleplay/answer/2812853, no date
29. dev/privacy-and-security/local-network-permission, 2026-12-04
30. dev/media/media3/exoplayer/downloading-media, 2026-12-04
31. dev/develop/background-work/services/fgs/timeout, 2026-12-22
32. File dates and each library's `aar-metadata` on dl.google.com and repo1.maven.org; AGP 9.5's compatibility table on dev
33. dev/develop/ui/views/layout/webapps/managing-webview, 2026-12-15; `ExoPlayer.java`, Media3 1.11.1
34. dev/identity/data/autobackup, 2026-12-15
35. Google's `sys-img2-3.xml` lists for `android-tv` and `google-tv`, that day
36. dev/reference/android/webkit/WebResourceResponse, 2026-12-17: 100 to 299 and 400 to 599 only

§2's test: the repository's Chromium and mock provider. The WebView 109 observations are the reviewer's.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-22 | `AND-00` first, WebView 83, API calls through the loader, §2's refusal, silent console, privacy, fixed names, rollback, a smaller first version | Independent review |
| 2026-12-22 | `POST`, `/native/`'s answer, the library's copy, forward after a rollback, the Keystore earlier, the device order (proposal); `AND-00` compares like with like | Second look |
| 2026-12-22 | **Accepted by the owner;** §12 says what was asked and what is still open; Android TV 11 | The owner, in chat |
| 2026-12-23 | §1.5: the 2 hours also ask for 98 % of the film: a picture that stops loses no frame and would have looked perfect | `AND-00`'s dry runs and the code's review |
| 2026-12-24 | §1.5: `AND-00`'s outcome; the way out is `UI-21`, then Compose; memory 350 MB on this TV, on the two hours; frames by the decoder's count. What may start before `UI-21`'s result | OD-28, [results](../qa/and-00-results.md), AM-44 |
| 2026-12-25 | §4, §5: the contract is written (`core/ports/native.ts`). What it adds to the table: `error` both ways, `ok`, `secrets.clear`; `app.saveFile` is a secret (an export may hold logins); `released` comes for every load; a stream's address is in `app.openExternal` too, which the table already marked **S**; the downloads and the updates keep their names and get their fields later | `AND-01`; AM-47 |
| 2026-12-25 | §1.5: `UI-21`'s outcome on the TV: the web stays for the TV's screens, with three rows over their limits and why they don't decide. New: the two hours decide the row of the dropped frames | OD-28, [results](../qa/and-00-results.md), AM-62 |
| 2027-01-02 | §4, §5: protocol 2. `player.load` says whether the stream opens **paused**: its picture shows, no sound from the first moment, and the app asks Android for the sound only at `player.play`. Absent, it plays. An app of protocol 1 drops the field and plays, and the page pauses at the first picture as before, so the page sends it to any app. `PlayerEngine.load` has the same option. A call needs no message more: after 30 s the page itself stops the film and keeps its place, and Play again goes on from there | `AND-04`; AM-85 |
