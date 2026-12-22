# ADR-0021: Salon as an Android app, for the TV and for the phone

- **Status:** **Proposed** (2026-12-22; revised the same day after an independent review). Nothing is built. `AND-00` measures the TV before anything depends on this choice. The owner's questions are in §12.
- **Related:** the owner's decision that the TV is the target and Salon becomes an Android app (OD-22, item 4; its entry arrives with `UI-12`); OD-21, OD-14, OD-10, OD-08; PRD `DIST-01`, `DIST-04`, `DIST-07`, `PLY-02`, `ACC-15`, `MOV-13`, `SET-06`, M1, M3, M5, M10, US-47; ADR-0001, 0002, 0005, 0006, 0008, 0009, 0013, 0018; 03 §7; 06 §5.3
- `[n]` points to §13. **UNVERIFIED** means that nobody can tell without the device.

## Context
- **Today:** one hosted web page; a thin launcher for the CHiQ (`DIST-07`), never built; "an APK later". The iPhone, the laptops and the LG keep the web version.
- **What a browser can't do for us:** AC-3 and E-AC-3 sound (off in Chromium's Android builds [1]); the languages inside a film (no `audioTracks`); providers without CORS (three of five are unknown, docs/09); a lock on the screen's sleep, a Keystore, downloads; starting without the home server.
- **The core is ready:** `media3` is an engine ID, and the HTTP and secrets ports have native kinds.
- **Unknown:** the CHiQ's model, Android and WebView versions, and memory. One CHiQ sheet says Android 11, four Cortex-A55 cores, **1 GB** [2]. We plan for that one.

## Options

| | (a) Thin WebView, hosted page | **(b) Web app in the APK, native player under it** | (c) Native rewrite (Compose) |
|---|---|---|---|
| Interface | The web one | The web one, everywhere | A second one; the web one stays for the iPhone, laptops and LG |
| New code | Very little | Bridge, player, shell: a few thousand lines (estimate) | 66,000 lines of interface again, and 35,000 of core to port or to host |
| Home server off | Nothing opens | Opens and plays; no search, no phone-to-TV | As (b) |
| Formats | The browser's | Media3: HLS, `.ts`, MP4, mkv, AVI; H.264, HEVC, AC-3, E-AC-3 **where the device decodes them** [3]; subtitles inside the file [4] | As (b) |
| Passthrough, frame rate | No | Yes, if the TV allows it [5] | As (b) |
| Deinterlacing | The device's decoder | The same; ExoPlayer has none of its own | The same |
| Zapping | A playlist, then whole segments | Starts after 1 s of media [4]; reads `.ts` directly. Gain UNVERIFIED | As (b) |
| Arrows, start, memory | The WebView's | The WebView's, but the picture no longer goes through it | Better in principle; one Compose app had 49 to 77 % late frames on a 2016 TV [6] |
| Updates | At once | A signed APK | A signed APK |

Nobody has published a fair WebView and Compose comparison on a cheap TV: `AND-00` makes ours. Known uses of (b): YouTube's TV engine recommends the video in its own layer [7]; Jellyfin's phone app is a web client with a native player. Known use of (c): Jellyfin's **TV** app is native [8].

## Decision (proposed)

### 1. Option (b)
1. **One Gradle project, `apps/android`, one APK** for phone, tablet and TV: one activity with `LAUNCHER` and `LEANBACK_LAUNCHER`, no touchscreen or leanback required [9]. No Capacitor. The app tells the page `tv` or `touch` (`UiModeManager`).
2. **Layers,** back to front: black window, `SurfaceView` [10], Media3's subtitles, transparent WebView.
3. **`DIST-07` is dropped;** its duties move into the app.
4. **Two names that can never change,** because storage, updates and Google's registration hang on them:
   - the application id: **`household.salon.app`** (`household` isn't an internet domain, so it borrows nobody's name; `.salon` is one), with `household.salon.app.staging` beside it;
   - the page's address (§2).
5. **`AND-00` decides.** Its limits, measured on the CHiQ:

| Measured | Limit | If it fails |
|---|---|---|
| Key press to focus on a list of 2,000: 100 moves idle, 100 over a 1080p video | P50 ≤ 100 ms, P90 ≤ 150 ms (M5) | Lighter look, measure again. Still failing **and the plain Compose grid passes:** the TV alone goes to Compose, on the same player and core. The grid fails too: native wouldn't help, the look must get lighter |
| Frames lost in 10 min of video with the overlay moving, against the same run with the WebView hidden | At most 1 in 1,000 more (proposed) | The player becomes its own full-screen activity on that device (`native-fullscreen`, already in the port) |
| The video's layer in `dumpsys SurfaceFlinger` | `DEVICE` | As above |
| App plus renderer memory on a 1 GB TV | ≤ 280 MB, Google's limit [11] | Smaller buffers and lists, then as for the focus |
| 2 hours, 20 zaps, 3 trips Home | No kill | As above |
| WebView version | ≥ 83 | Update it; if the TV can't, the TV goes to Compose |
| Cold start | M1: P50 ≤ 2.5 s, P90 ≤ 4 s | Recorded; it doesn't decide alone |

### 2. The page's address inside the app
**`http://appassets.androidplatform.net/`,** through `WebViewAssetLoader` with `setHttpAllowed(true)` [12]. The page's storage belongs to it: **changing it empties the library.**

- **Why not `https`:** the posters are plain HTTP. From an `https` page Chromium 159 blocked the mock's API calls and images; from an `http` page both worked. Allowing mixed content is "strongly discouraged" [13]. `http` also keeps one baseline with the other devices (ADR-0013).
- **Nobody on the network may answer for that address.** The app answers every request for it, with a 404 when a file is missing. That isn't enough: **the app isn't asked about the target of a redirect** [14]. So the network security config **must** refuse cleartext to that host. The review tried it on WebView 109: the app's own answers still arrive. `AND-00` checks it on the CHiQ.
- The app sends the CSP of 03 §7.3 with the page and its worker.
- **Way out** (replaces ADR-0018's, which needs the server): if a WebView ever refuses `http` pages, the page moves to `https` on the same host, images go through §3 too, and a page left at the old address hands over the library.

### 3. The network
1. **Every API call goes through the app.** The page or its worker asks `/native/…` on its own address and puts the real one in a header; the app fetches it and streams the answer back. One way for every provider, with or without CORS, usable from the worker, and no address for Chromium to log. The app follows redirects itself, and enforces `http(s)` only, a fixed list of headers and `maxBytes`. From the worker on the CHiQ: UNVERIFIED, checked by `AND-00`.
2. **`PUT`** (the phone-to-TV login) goes through the bridge: the loader never sees a body.
3. **Posters** load directly, with the WebView's own cache. Cleartext is allowed to every host but §2's, as in ADR-0009.
4. **The home server is optional:** its address is a setting, asked for when a feature needs it.

### 4. The player: one more engine
- **Port change:** `presentation: 'underlay'`; `VideoHost` stands for a rectangle. `PlayerEngine` doesn't change. Two capability families, TV and touch, with `media3` first and another app as the way out.
- **The lease stays in the page** (ADR-0005), with a second lock in the app:
  - one player; a new `load` closes the old stream before it opens;
  - `released` means that the connection is closed;
  - events of an older `load` are dropped;
  - the player stops within 2 s when the app is hidden (US-47), except in picture-in-picture or sound only;
  - it stops when the page reloads or its renderer dies.
- **It brings** real HTTP errors, no autoplay refusal, and buffers we can cap (32 MB on the TV to start with). **It costs** two languages to debug.
- AVI, DTS and MPEG-2 depend on the device's decoders. No FFmpeg: the ready-made build is GPL-3.0 (PRD §5.6).

### 5. The bridge
**`SalonNative`, through `addWebMessageListener`,** for §2's origin and the main frame only [15]. `addJavascriptInterface` is visible to every frame, with no way to tell who calls [16]. **It needs WebView 83:** in 81 it exists for development only [17].

JSON messages with a type, an id and a schema in `core/ports`, checked on both sides; an unknown type is an error. **S** = carries a secret.

| Page → app | App → page |
|---|---|
| `hello` | `hello.ok`: versions, memory, `tv` or `touch`, decoders, outputs |
| `player.load` **S**: seq, address, live or file, start, muted | `player.firstFrame`, `.playing`, `.paused`, `.stalled`, `.ended`, `.released`: seq |
| `player.play`, `.pause`, `.seek`, `.mute`, `.selectAudio`, `.selectText`, `.release` | `player.time`, `.tracks` |
| `player.layout`: rectangle, fit, subtitle lift and size | `player.error`: kind, HTTP status, code; **never an address or an exception's text** |
| `session.meta`: title, line, live; `session.mode`: picture-in-picture, sound only | `media`: play, pause, stop, seek, **nothing else** |
| `http.put` **S**, `http.abort` | `http.answer` **S** |
| `secrets.get`, `.set` **S**, `.delete` | `secrets.value` **S** |
| `downloads.add`, `.pause`, `.resume`, `.remove`, `.list` | `downloads.changed` |
| `app.openExternal` **S**, `.saveFile`, `.update`, `.exit` | `key`, `back`, `lifecycle`, `insets` |

**A stream's address** exists only in `player.load`. The app keeps it in memory in a type that prints `<redacted>` and drops it at `release`: never in saved state, the media session, a crash text or Logcat.

**Logcat.** When a call fails, Chromium writes the full address in it, name and password included (seen on WebView 109 with a provider without CORS). §3 removes that case. For the others, release builds return `true` from `onConsoleMessage`, and a test on an emulator makes calls fail, the worker's included, then searches `adb logcat` for `USER` and `PASS`.

### 6. Android's own surfaces

| | Phone, tablet | TV |
|---|---|---|
| Picture-in-picture | Yes | No: Google doesn't allow media in it on a TV [18] |
| Lock screen, headset, remote's media keys | `MediaSessionService` [19]: play, pause, stop, seek | The remote's keys |
| Sound only | When the person asks; it still counts as one stream | No |
| Screen on | While the picture moves | Same |
| Back | `OnBackPressedCallback` → `back`; the page goes up one level or lets the app leave. The history trap of ADR-0006 isn't used. Apps that target Android 16 no longer get the key [20] | Same |
| Edges, fold | `env(safe-area-inset-*)` from WebView 136 or 144 [21], `insets` before; folding never restarts the page | Overscan margins |
| "Continue watching" row | — | Not now: its interface ends on Google TV in the second half of 2027 [22] |
| Voice | The keyboard's microphone | The same (UNVERIFIED). Not in the TV's global search: it would need a full catalogue |

**`salon:` links.** A link only opens a screen; it never changes the server or sends an account without a confirmation showing the address. A home `http://` address can't be a verified link [23].

### 7. Installing, updating, going back
1. **First install** with `adb`, or from the home server. **Updates** (`SET-06`): the app sees a new version on the home server and hands it to Android, which refuses another signature. Since Android 12 this may need no tap [24].
2. **Web code never updates by itself:** a page fetched over plain HTTP and given this bridge would hand our secrets to the network.
3. **`versionCode`** = minutes from 2026-01-01 00:00 UTC to the build (Android's limit is 2,100,000,000 [25]). A later build always has a higher number.
4. **A rollback is the old code rebuilt with a higher `versionCode`; each release can open the database of the next one.** Today it can't: IndexedDB refuses an older version number (`VersionError`). So databases only gain things, and an older build opens the version it finds. This is part of `AND-03`.
5. **Google's developer verification** [26]. In force since 30 September 2026 in four countries, for some stores, on phones and tablets. **"In 2027" everywhere,** with no month, and nothing official about TVs. After that, an unregistered app can be **neither installed nor updated** outside `adb` or a one-time "advanced" setting with a 24-hour wait. A free account registers up to 50 devices; it asks for a legal name and address. A lost signing key can't be registered.
6. **Samsung's Auto Blocker** must be off during an install [27]. Play Protect may offer a scan [28].
7. **Target 36.** 37 asks for permission to reach home addresses [29].

### 8. Films and episodes kept on the phone (OD-21)
**The way is this app, on the phone and tablet only.**
- Media3's `DownloadService` resumes, waits for Wi-Fi, and stops with a reason while keeping what it has [30]. Android allows it 6 hours a day in the background [31].
- **A download is a stream, and watching always wins:** `player.load` stops the download of that account, waits until its connection is closed, then opens. One download at a time per account; a pause before it goes on (a panel held a slot for 30 s).
- Media3's database holds `salon-media://<account>/<item>`, never an address. The real one is built at each opening from a template and the login in the Keystore.
- Private storage, 2 GB always left free. The app opens on "On this phone" without a network.

### 9. What the interface must respect from now on
**docs/05 §3.7 holds the rules** (it arrives with `UI-12`): nothing painted behind the player's controls, a still and plain picture rectangle, nothing that reads the picture, sizes that change while running, a state without the server. Three more, for the code:
1. Subtitles may be drawn by the app: the page gives their lift and size, and nothing depends on `::cue`.
2. Track menus come from the engine's `tracks`, and no feature touches `<video>` itself.
3. No `location.port`, and no `/api` taken for granted on the page's address.

### 10. Versions, privacy, build, tests
- **Lowest: Android 8 (26) and WebView 83.** Below 83 the app shows one native screen: the version found, "Update Android System WebView", and a button to its Play Store page. The web version keeps its floor of Chromium 79.
- **Versions,** each at least 14 days old, and a set that builds with `compileSdk 36`: Media3 1.11.1, androidx.webkit 1.18.0, activity 1.13.0, core 1.18.0 (1.19 asks for 37), Android Gradle Plugin 9.5.3, Gradle 9.9.3, Kotlin 2.5.0, Robolectric 4.18.1, build-tools 36.0.0, JDK 17 [32]. Apache-2.0, Robolectric MIT.
- **Nothing goes to Google** (ADR-0001 item 5, M10): `EnableSafeBrowsing=false`, `MetricsOptOut=true`, `setUsePlatformDiagnostics(false)` [33]. Google advises to keep Safe Browsing on; it protects people who browse, and this page never leaves the app's own host, while the check can send Google partial fingerprints of the addresses it meets.
- **Nothing leaves with a backup:** `allowBackup=false` isn't enough from Android 12, where some makers still copy the data to a new phone; `dataExtractionRules` excludes everything, for the cloud and for transfers [34].
- **`onRenderProcessGone`:** stop the player, throw the WebView away, build a new one, come back to the same screen. Tested with `chrome://crash` [33].
- **CI** builds an unsigned APK and holds no secret. The laptop signs it (06 §5.3).
- **Tests:** Playwright with a fake `SalonNative`; the engine contract tests; Robolectric for the bridge, the lock and redaction; an emulator, by hand first, nightly later (`AND-07`). Size: 3 to 6 MB (estimate).

### 11. Threat model

| Risk | Answer |
|---|---|
| The provider's login is read on the wire | **Unchanged:** the provider has no HTTPS |
| Code injected from the network | Page, worker and styles come from the APK; §2's refusal; CSP |
| A false update | Android checks the signature. The first install has no such check: use `adb` |
| The provider's answers | Data, never HTML. `http(s)` only: never `file:`, `content:`, `intent:` |
| A frame or another page reaches the bridge or `/native/` | No foreign frame (CSP); origin and main frame checked; the page never leaves its host; `/native/` needs a header only our own page can send |
| A fault in our page (XSS) | It could play, download and read secrets, as today. No message runs code or opens a file |
| Another app | One exported activity, for `salon:` links; the media session shows titles only and takes four commands |
| A lost phone | Private storage, no backup, the Keystore from `AND-03b` on |
| Logs | §5 |
| The signing key | Two offline copies, never in CI or on the server. Where they are isn't written in the repository |

## Consequences
- **Positive:** one interface everywhere; Salon works with the server off; sound and languages that a browser refuses; downloads and picture-in-picture without a second app.
- **Negative:** the TV still depends on a WebView, **the strongest objection**; each release is signed and installed; Kotlin enters the project; a new address means a new, empty library (`LIB-08` and the phone-to-TV code fill it).
- **Amends, once accepted:**
  - ADR-0001 item 7 (the way: §8). ADR-0002 (`apps/android`, `packages/platform-android` replace three planned packages). ADR-0005 (`underlay`; Media3 comes now). ADR-0006 (no history trap in the app). ADR-0009 (the CHiQ row, the app's address, updates). ADR-0013 (its baseline holds in the app too). **ADR-0018** (its exit path covers the web version only; the app's is §2).
  - **07 DL-2** (the launcher, and "no Capacitor APK before Later"): replaced by `AND-00` to `AND-05a`.
  - PRD: `DIST-01`, `DIST-04`, `PLY-02`, `ACC-15`, `SET-06` come forward, `DIST-07` goes; US-18's launcher criteria move to the app; US-47 gains "sound only".
  - **AGENTS.md** (the orchestrator changes it with the owner's decision): "What Salon is" (devices, releases); rule 4 (the app's second lock); rule 8 (WebView 83 for the app); rule 11 (the app sends the CSP); rule 12 (Logcat); rule 15 (Gradle's versions follow the 14 days); the layout and lane L7 (`apps/android`, `packages/platform-android`, no `apps/android-launcher`); the build and signing commands.

## Alternatives considered
- **(a) now, (b) later:** most of the launcher's work would be thrown away.
- **(b) with the hosted page:** dies with the server, and gives the bridge to a page from plain HTTP.
- **The player in its own activity:** needs second controls, list, banner and end cards. Kept as the way out.
- **`TextureView`:** more power, less exact timing [10].
- **Two APKs, or Google Play:** two names and builds; a review of an app that opens any address.

## Delivery (a new section for docs/07)
Sizes as in 07 §4.0. The plan's file isn't edited here.

| # | ID | Item | Size | Depends on | Role |
|---|---|---|---|---|---|
| **0** | **AND-00** | **Measure the real TV** (§1.5), [brief](../briefs/AND-00.md). Built in GitHub Actions with a debug key and its own id, then thrown away. **Before AND-01, and before `UI-13b` freezes the TV's stage** | M | the owner: about 15 minutes, and the TV left on | PLT |
| **1** | AND-01 | Contract PR: `underlay`, two families, the bridge's schemas, the fake `SalonNative` | M | 0, this ADR accepted | TL |
| | INF-4a, INF-4b | Signing tools on the laptop; the key and its copies | S + S | the owner | OPS |
| | AND-02 | The shell: loader, refusal of §2, CSP, navigation lock, Back, keys, insets, banner, screen on, WebView check, `onRenderProcessGone`, §10's privacy and backup rules, silent console with its Logcat test, CI | L | AND-01 | PLT |
| | AND-03 | `platform-android`: composition, bridge, `/native/`, `PUT`, server address, databases that survive a rollback | M | AND-01 | PLT, BE-1 |
| | AND-04 | The player: Media3, the lock, the engine, its capability rows, redaction | L | AND-02 | PLT |
| | AND-05a | On today's player: transparent page, picture rectangle | S | AND-04 | FE |
| | | **→ "Salon staging" on the Fold, then on the CHiQ** | | | the owner |
| **2** | AND-05b | The player in the new look: track menus, subtitles | M | AND-05a, `UI-18` | FE |
| | AND-06 | The device's facts in Diagnostics | S | AND-04 | PLT |
| | AND-07 | Nightly tests on an Android TV emulator [35] | M | AND-05a | OPS |
| | AND-08 | Updates from the home server (question 5) | M | step 1 | PLT |
| | AND-03b | Logins move from the page's storage (as on the web) to the Keystore | S | AND-03 | PLT |
| | AND-09 | Phone: picture-in-picture, lock screen, sound only | M | step 1 | PLT |
| | AND-10 | TV: frame rate, passthrough | M | step 1 | PLT |
| | AND-11 | Export and import files, open in another app | S | step 1 | PLT |
| **3** | AND-12 | Downloads, design PR first | L | AND-03b, AND-09 | PLT |
| | AND-13 | "On this phone" | L | AND-12, `UI-16` | FE |
| | AND-14 | Next episodes kept, watched ones deleted | M | AND-13 | FE, PLT |

**What the first app already does better than the browser:** it opens from the TV's home screen and with the server off, plays AC-3 and E-AC-3 where the TV can, picks the household's language inside a film, reads every provider, keeps the screen on, and Back goes up one level.

## 12. Questions for the owner
1. **Do we go with this?** The same screens as today in a real Android app, with Android's own player. If the arrows are slow on the CHiQ even with a lighter look, the TV's screens are remade in Android's own way. That costs about as much as the whole new look a second time, for the TV alone, and every later screen is then made twice. That's why we measure first.
2. **May we measure on the TV?** About 15 minutes with you, then the TV stays on for about 3 hours. The computer controls the TV over the home network during that time, for this test only.
3. **Who keeps the two copies of the app's signature?** Tell us in the chat; the place isn't written here. If all copies are lost, the app must be deleted and installed again on each device.
4. **What is the CHiQ's model?** On the label at the back, or in Settings → About.
5. **In 2027 Google will want to know who makes each app.** From then on, an app without an account can't be installed **or updated**, except from the laptop or after a special setting on each device. So updates that arrive by themselves need the free account, with your name and address at Google. We suggest: from the laptop for now, and decide before we build the updates (`AND-08`).
6. **On the phone, should the sound go on when the screen is off?** Suggested: only when you ask for it.
7. **Is there a soundbar or an amplifier on the CHiQ?** It decides whether we work on surround sound.

## 13. Sources
Read on 2026-12-22. The date is the page's own; "dev" is developer.android.com.
1. `media/media_options.gni`, Chromium's main branch that day
2. CHiQ L32D6C, a seller's copy of the sheet, no date. Not known to be the owner's model
3. dev/media/media3/exoplayer/supported-formats, 2026-11-16
4. Media3 1.11.1 source (`MatroskaExtractor`, `DefaultLoadControl`), 2026-09-11
5. dev/media/optimize/performance/frame-rate, 2026-12-22
6. github.com/Flow-Tube/Flow/issues/2311, 2026-11-23 to 30; one user's report
7. developers.google.com/youtube/cobalt, `howto_decode_to_texture`, 2026-06-30
8. github.com/jellyfin/jellyfin-android and /jellyfin-androidtv
9. dev/training/tv/get-started/create, 2026-12-15
10. dev/media/media3/ui/surface, 2026-12-02
11. dev/training/tv/playback/memory, 2026-09-15: 280 MB in total on a 1 GB TV, 200 MB without the files
12. dev/reference/androidx/webkit/WebViewAssetLoader.Builder, 2026-12-08
13. dev/reference/android/webkit/WebSettings, 2026-12-17
14. dev/reference/android/webkit/WebViewClient, 2026-12-17: "only called for the initial resource URL, not any subsequent redirect URLs"
15. dev/reference/androidx/webkit/WebViewCompat, 2026-12-16
16. dev/privacy-and-security/risks/insecure-webview-native-bridges, 2026-10-23
17. `SupportLibWebViewChromiumFactory.java`, Chromium tags 81.0.4044.138 (development only) and 83.0.4103.106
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

The test of §2 used the repository's Chromium and mock provider, with placeholder credentials. The WebView 109 observations are the reviewer's.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-22 | While still Proposed: `AND-00` and its limits, WebView 83, API calls through the loader, the refusal of §2 made mandatory, silent console, nothing to Google, no backup, the fixed names, rollback, a smaller first version; shortened | Independent review |
