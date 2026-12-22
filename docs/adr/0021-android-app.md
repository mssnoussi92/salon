# ADR-0021: Salon as an Android app, for the TV and for the phone

- **Status:** **Proposed** (2026-12-22). Nothing here is built. The owner's open questions are in §12.
- **Related:** the owner's decision of 2026-12-22 (the TV is the target; from now on Salon is designed to be an Android app, one for the phone and tablet and one for Android TV; its entry in the decisions log is still to be written); OD-21 (films kept on the phone), OD-20, OD-14 (device order), OD-10 (try first), OD-08 (the owner tests the real app); PRD `DIST-01`, `DIST-04`, `DIST-07`, `PLY-02`, `PLY-13`, `PLY-17`, `PLY-19`, `ACC-15`, `MOV-13`, `SET-06`, `SRV-13`, US-18, US-24, US-47; ADR-0001 item 7, ADR-0002, ADR-0005, ADR-0006, ADR-0008, ADR-0009, ADR-0013; risk AR17; 03 §3.4.5, §3.4.10, §7.3, §7.4, §8.2; 06 §5.3; 07 §6.2 row 12
- **Reading it:** `[n]` points to the sources in §13, all read on 2026-12-22. **UNVERIFIED** means that nobody can tell without the device.

## Context
- **What changes.** Until today the plan was one hosted web page, a thin launcher for the CHiQ (`DIST-07`, never built) and "an APK later". The owner now makes the TV the target and Android the main form of the app. The iPhone, the laptops and the LG keep the web version.
- **What exists.** A web app over plain HTTP: 35,000 lines of core without a DOM, 66,000 lines of interface (styles and texts included), 2,250 lines of focus engine, 3,300 lines of web adapters. The core already has the ports this needs: `PlayerEngine` with `media3` in `ENGINE_IDS`, `HttpTransport.kind: 'native'`, `SecretStore` with `os-keystore`, `PlatformId: 'android-apk'`.
- **What the browser can't do for us.**
  - Chromium builds for Android with **AC-3, E-AC-3 and DTS audio off** (HEVC with a hardware decoder is on) [1]. Chromium 159 has no `audioTracks` on `<video>` and answers "no" to a `.ts` file (checked here): no choice of the language inside a film, and live only through hls.js. It does accept an mkv with H.264 and AAC.
  - A provider that sends no CORS headers can't be read by a page at all. Two of the panels we studied send them, three are unknown (docs/09).
  - No screen lock control, no Keystore, no download that survives the page (ADR-0013: no secure context).
  - The hosted page needs the home server to start.
- **What we don't know.** The CHiQ's exact model, its Android and WebView versions and its memory. One CHiQ data sheet (L32D6C) says Android 11, four Cortex-A55 cores and **1 GB of memory** [2]; other models have 2 GB. Assume the small one until the app itself reports it.

## Options

| | (a) Thin WebView, hosted page (`DIST-07`) | **(b) Web app inside the APK, native player under it** | (c) Native rewrite (Compose, Compose for TV) |
|---|---|---|---|
| The interface | The web one | The web one, the same on every device | A second one, in Kotlin; the web one stays for the iPhone, the laptops and the LG |
| New code | Very little | The bridge, the player, the shell: a few thousand lines (estimate) | The 66,000 lines of interface again, plus the 35,000 of core, or a JavaScript engine to host the core |
| Home server off | Nothing opens | Opens and plays; search and phone-to-TV need the server | As (b) |
| Formats | The browser's: no AC-3 or E-AC-3, no in-file track choice, `.ts` only inside HLS | Media3: HLS, MPEG-TS over HTTP, MP4, Matroska, AVI container; H.264, HEVC, AC-3, E-AC-3, DTS **where the device has a decoder or a receiver** [3][4]; SubRip, SSA, WebVTT, PGS, VobSub and DVB subtitles from inside the file [4] | As (b) |
| Audio passthrough | No [1] | Yes, when the TV or receiver announces the format (UNVERIFIED on the CHiQ) | As (b) |
| Deinterlacing | The device's decoder decides | The same: ExoPlayer has no software deinterlacer (UNVERIFIED on the CHiQ) | As (b) |
| Frame-rate matching | No | Seamless from Android 11; a visible mode switch only if the TV's own setting allows it [5] | As (b) |
| Zapping time | hls.js reads a playlist, then whole segments | Media3 starts after 1 s of media [4], and can read the live `.ts` directly, on one connection. Gain UNVERIFIED | As (b) |
| D-pad smoothness | The WebView's | The WebView's, but **the picture no longer goes through it** | Better in principle, not for free: one Compose app had 49 to 77 % late frames on a 2016 TV with 2 GB [6] |
| Start | WebView start, then the network | WebView start, files from the APK. UNVERIFIED | Probably the fastest |
| Memory | One WebView, video buffers inside it | One WebView plus the player's buffers, which we cap | The lowest |
| Updates | The page, at once | A new APK, signed and installed (§7) | As (b) |
| A team of agents | Small | Four lanes, and the web app stays testable in CI without a device | Two interfaces to design, build, translate and test, for ever |

- **Nobody has published a fair comparison of a WebView and Compose on a cheap TV.** That row is judgment, not measurement.
- **The pattern in (b) is known.** Cobalt, the engine of YouTube on TVs, recommends the video in its own layer under the interface: when it's drawn in the interface's loop, a slow interface can drop the video's frames [7]. Android recommends `SurfaceView` for smoother video, HDR, and the panel's full resolution on TVs that upscale the interface [9]. Jellyfin's phone app is its web client in a WebView with a native player [8].
- **The counter-example is known too.** Jellyfin's **TV** app is a separate, native one [8]. That's option (c) for the TV, and the reason for the first line of §1.5.

## Decision (proposed)

### 1. Option (b): one APK, the web build inside, Media3 under it
1. **One Gradle project, `apps/android`, one APK** for the phone, the tablet and the TV: one activity with both `LAUNCHER` and `LEANBACK_LAUNCHER`, neither a touchscreen nor leanback required [10]. No Capacitor: we'd use little of it, and none of its plugins does this. It replaces `platform-capacitor`, `apps/android-tv` and `apps/android-launcher` of ADR-0002.
2. **The layers,** from back to front: a black window, a `SurfaceView` for the picture, Media3's subtitle view, the WebView with a transparent background. The page paints everything except the picture.
3. **TV or phone is told, not guessed.** The app reads `UiModeManager` and tells the page `tv` or `touch`; the user-agent table stays for browsers.
4. **`DIST-07` is dropped.** Its duties (`US-18d`, `US-18e`, `US-45b`) move into the app. Building it first would cost a second key ceremony, a second package name and a third origin, for the browser's formats.
5. **What would change this decision,** in the order we'd see it:
   - on the real CHiQ, with the new look, a move of the focus misses the PRD's limit (M5: half within 100 ms, nine in ten within 150 ms), or Android closes the app for memory → first lighter effects and smaller lists; then **the TV alone** goes to Compose for TV, on the same player, bridge and core contracts. The phone stays as it is;
   - the WebView on that TV is older than Chromium 79 and can't be updated → the same;
   - the picture shows through wrongly (a hole, a flash, a wrong size) on one device → that device gets the player as its own full-screen activity (`native-fullscreen`, already in the port) with plain native controls.

### 2. The page's address inside the app
**`http://appassets.androidplatform.net/`**, served by `WebViewAssetLoader` with `setHttpAllowed(true)` [11]. **This is a one-way door:** the page's storage belongs to this exact address, so changing it later empties the library.

- **Why not `https`, the default.** The provider is plain HTTP. We checked with the repository's Chromium (159) and the mock provider, the page and its data worker served on each scheme:

  | Page | API call, page and worker | Images over HTTP |
  |---|---|---|
  | `http`, provider sends CORS | works | work |
  | `http`, no CORS | blocked | work |
  | `https`, CORS or not | blocked as mixed content | blocked |

  `MIXED_CONTENT_ALWAYS_ALLOW` is said to lift the last row in a WebView, but Android "strongly discourages" it [12], and it would give the APK a secure context the other devices don't have: two baselines instead of one (ADR-0013).
- **The usual objection to `http` is an attacker on the network answering for the page.** Here nothing for that host ever reaches the network: the app answers every request for it, with a 404 when the file isn't in the APK, never "let it through". The host is also refused for cleartext in the network security config, if a first test shows that this doesn't block the intercepted requests (UNVERIFIED).
- The app adds the CSP of 03 §7.3 to each page and worker it serves.
- Chrome's new local-network checks would block an `http` page from home addresses; **WebView has them switched off** in its source [13]. Calls to the home server still go through the native transport (item 3).
- **First-day test:** that the data worker's script and its requests work through the loader on both devices (UNVERIFIED).

### 3. The network
- **Cleartext is allowed to every host** through a network security config, as in ADR-0009: the provider's hosts are typed by the user and change. (`usesCleartextTraffic` is on its way out; the config file isn't [14].)
- **The provider's API** keeps the worker's `fetch` where the provider sends CORS. Where it doesn't, the `native` transport takes over for that account, with the same `maxBytes`, scheduler and redactor. It passes through the page's main thread, since the bridge exists in frames, not in workers.
- **The home server** (companion) always goes through the native transport: it sends no CORS headers by design (03 §7.4), and the phone-to-TV login uses `PUT` with a body.
- **The home server becomes optional.** Its address is a setting, asked for when a feature needs it, never at the first start.

### 4. The native player as one more engine
1. **Port change (contract PR).** `presentation` gains `'underlay'`: the engine draws under the page. `VideoHost` then stands for a rectangle on the screen instead of a `<video>` element. `PlayerEngine` itself doesn't change; the `media3` engine in `packages/platform-android` turns each method into a message and each message into an event.
2. **Capability rows as data.** Two families, `android-apk-tv` and `android-apk-touch`, replace today's placeholder. `media3` comes first for everything; an external player is the way out. The app reports the device's decoders and audio outputs, and the table starts from "expected", never "verified". hls.js stays out of the APK once Media3 has proved itself on both devices.
3. **The lease stays in the page** (ADR-0005 §1). The native side adds a second lock of its own:
   - one player object for the app; a `load` while the previous stream is open closes it first, then opens;
   - `released` is sent when the data source is closed, not when `stop` was called;
   - every `load` carries a sequence number, and events of an older one are dropped;
   - the player stops within 2 s when the app is hidden (US-47), except in picture-in-picture or when the person asked for sound only;
   - the page dies or reloads: the player stops.
4. **What it gives that hls.js, mpegts.js and `<video>` don't:** AC-3 and E-AC-3, tracks and subtitles inside mkv and mp4, `.ts` without a muxer in JavaScript, HTTP status codes on every engine (US-24 and US-46 get real reasons), no autoplay refusal, no CORS for streams, a decoder fallback list (`PLY-19`), and memory we can cap (starting value 32 MB on the TV; to be measured).
5. **What it takes away:** the page can't read, blur, round, fade or scroll the picture (§9), and a player bug is now debugged in two languages.
6. **AVI, DTS and MPEG-2** depend on the device's decoders. A software decoder (FFmpeg) must be built by hand; the ready-made one from Jellyfin is GPL-3.0 and behind Media3's version. Not now; a separate decision under PRD §5.6.

### 5. The bridge
**One object, `SalonNative`, through `WebViewCompat.addWebMessageListener`,** allowed for the one origin of §2. It's injected only where the origin matches, and each message says which origin and which frame it comes from [15]. `addJavascriptInterface` (planned for `DIST-07`) is visible to **every frame**, and the app can't tell which one is calling [16]. A device whose WebView lacks the listener gets the "Update Android System WebView" screen.

**Rules:** JSON text, one `type` and one `id` per message; schemas in `core/ports`, checked on both sides; an unknown type gets an error, never a guess; a protocol number in the first exchange. **S** marks a message that carries a secret.

| Page → app | Content |
|---|---|
| `hello` | protocol, build |
| `player.load` **S** | seq, address, live or file, container hint, start, muted |
| `player.play`, `.pause`, `.seek`, `.mute`, `.release` | seq, value |
| `player.selectAudio`, `.selectText` | seq, track id or none |
| `player.layout` | rectangle in CSS pixels, fit, subtitle lift, subtitle size |
| `session.meta` | title, subtitle, live or not (shown on the lock screen) |
| `session.mode` | picture-in-picture allowed, sound only allowed |
| `http.send` **S**, `http.abort` | id, method, address, headers from a fixed list, body, size and time limits |
| `secrets.get`, `.set` **S**, `.delete` | account id |
| `downloads.add`, `.pause`, `.resume`, `.remove`, `.list` | §8; `add` carries the address with empty places for the name and password |
| `app.openExternal` **S** | address and type, for another player (`PLY-13`, after the warning of `SEC-04`) |
| `app.saveFile`, `app.update`, `app.exit` | export file; check or install; leave |

| App → page | Content |
|---|---|
| `hello.ok` | protocol, app version, Android version, WebView version, memory, `tv` or `touch`, decoders, audio outputs |
| `player.firstFrame`, `.playing`, `.paused`, `.stalled`, `.ended`, `.released` | seq |
| `player.time` | seq, position, duration, twice a second |
| `player.tracks` | seq, audio and text tracks: id, language, label, codec, playable or not |
| `player.error` | seq, the port's kind, HTTP status, a code. **Never an address or an exception text** |
| `key`, `back` | keys the WebView doesn't deliver; Back |
| `lifecycle`, `insets`, `media` | shown or hidden, screen margins, a command from a headset or the lock screen |
| `http.head`, `http.body` **S**, `http.error`, `secrets.value` **S** | answers |
| `downloads.changed` | item, state, bytes |

**How a stream address crosses.** The core builds it, as everywhere (ADR-0004), and it exists only in `player.load`. On the native side it's held in memory in a type whose text form is `<redacted>`, given to the player, and dropped at `release`. Never in `SavedState`, a notification, the media session, a crash text or Logcat; Media3's own logging is off in release builds, and exceptions are reduced to a code before they leave the player. A unit test plays the mock's address and searches the whole log for `USER` and `PASS`.

### 6. Android's own surfaces

| Surface | Phone and tablet | TV |
|---|---|---|
| Picture-in-picture | Yes, automatic on leaving since Android 12 | **No.** Only from Android 14, and Google says media playback isn't allowed in it on a TV [17] |
| Lock screen, notification, headset keys | Yes, through `MediaSessionService` [18] | The media session, for the remote's play and pause keys |
| Sound only | When the person asks ("Keep the sound"); the stream still counts as one | No |
| Screen stays on | While the picture moves, off when paused | Same |
| Back | `OnBackPressedCallback` → `back` → the page goes up one level, or answers that it's at the root and the app leaves. No key code: from Android 16 it's no longer delivered to apps that target it [19]. The history trap of ADR-0006 isn't used in the APK | Same |
| Screen edges, fold | Drawn edge to edge. `env(safe-area-inset-*)` works in a WebView from version 136 full screen, 144 everywhere [20]; the app sends `insets` for older ones. Folding only resizes the page, never restarts it | Overscan margins in the page |
| Home screen | Icon | Banner and entry; "Your apps" |
| "Continue watching" row | — | **Not worth building now.** The interface for it loses support on Google TV in the second half of 2027, and its successor is for partners [21]. Whether a sideloaded app appears at all is UNVERIFIED. It would also put titles on the TV's shared home screen |
| Voice search | The keyboard's microphone | The same in our search field (UNVERIFIED on the CHiQ). Salon in the TV's global search needs a catalogue the system can query: no (AGENTS.md rule 5) |
| Links | A `salon:` link. A home `http://` address can't be a verified link: the check reads an `https` address [22] | — |

### 7. Installing, updating, and Google's rules
1. **First install:** `adb` from the laptop, or the file from the home server (`SRV-13`). **Updates (`SET-06`):** the app reads a small file on the home server, says "A new version is ready", downloads and hands it to Android's `PackageInstaller`. Android refuses an update signed with another key. From Android 12, an app updating itself may need no tap if it targets a recent version; before, the system asks each time [23].
2. **The web code never updates by itself.** A page fetched over plain HTTP and given this bridge would let anyone on the network run code with our secrets. Every change is a signed APK. The price: a fix needs a signature on the laptop. The staging site stays the fast place to test the interface, and a second app, **"Salon staging"**, sits next to the real one with its own name, package and storage.
3. **Google's developer verification** [24][25]:
   - since 30 September 2026 in Brazil, Indonesia, Singapore and Thailand, and only for installs from participating stores, on phones and tablets;
   - "in 2027" for every app on certified devices worldwide. **No month is official.** Nothing official is said about TVs;
   - **`adb` installs stay exempt;**
   - a free account ("limited distribution") exists for personal use: no identity document, up to **50 devices** that accept it by a link or a QR code. It needs a Google account with two-step verification and a payments profile with a legal name and address. The full account costs $25 and an identity document;
   - without an account or `adb`, there is a one-time "advanced" path on the device with a 24-hour wait;
   - an app is registered with its signing key: **losing the key means losing the app's name** (DR-27).
4. **Samsung's Auto Blocker,** on by default on recent phones, blocks installs from outside the stores and commands by USB cable [26]. It has to be off for each install, and may turn itself on again.
5. **Play Protect** may offer to scan an unknown app, and blocks some that ask for permissions used in fraud (SMS, accessibility) [27]. We ask for none of them.
6. **Android 17** asks for permission to reach home addresses, but only for apps that target it (37). We target 36 first [28].

### 8. Films and episodes kept on the phone
This answers OD-21's "an ADR chooses the way": **the app, on the phone and tablet only.**

1. **Media3's `DownloadService`:** it resumes a file, waits for Wi-Fi or a charger, and can be told to stop with a reason and keep what it has [29]. The cached file plays through the same player.
2. **A download is a stream, and watching always wins.** The lock of §4 is per account and shared: a `player.load` for that account stops the download, waits for its connection to close, then opens the picture. The download goes on after playback, and after a pause: one panel we studied held a slot for at least 30 s. One download at a time per account. When another screen of the home plays that account, the phone waits (07 §6.5 row 1); before that exists, a refusal or a cut makes it wait and try later.
3. **Credentials.** Media3 stores each download's address in its database. We give it `salon-media://<account>/<item>` instead. The real address is put together at each opening from a template with empty places for the name and password, which stay encrypted with a key from the Android Keystore (`ACC-15`).
4. **Time.** Android stops this kind of background work after 6 hours a day unless the person opens the app [30]. A provider that sends at reading speed makes a 2-hour film take 2 hours. The screen must say so.
5. **Space.** Storage private to the app, invisible to the gallery, deleted with the app. It keeps 2 GB free, shows what each film takes, and deletes a watched episode the next day if that option is on.
6. **Without the network or the server** the app opens on "On this phone": the page is in the APK, and the titles and resume points are on the device.
7. Nothing on the TV, nothing on the server, nothing shared to other apps.

### 9. What the interface must respect from now on
This holds for the new look (`UI-13` to `UI-20`) **before** any Android code exists.

**The player screen**
1. The picture is **behind** the page. On the player, the page's own background, the shell's and the player's are transparent. Today `base.css`, `player.module.css` `.player` and `.video` paint them opaque: one switch (`data-picture="under"` on the root) turns them off.
2. The picture has a plain rectangle that the page declares. It doesn't scroll, animate, zoom, rotate, fade or get round corners: its place reaches the player through the bridge, a moment after the page has moved. Fade with a dark sheet above it. On an upright phone it stays fixed at the top.
3. No effect that needs the picture's pixels: no `backdrop-filter`, no blend mode, no glass effect, no thumbnail or colour taken from it. Panels over the picture are a solid colour or a dark scrim.
4. Until the first frame, the page shows its own image or black, and removes it on the engine's signal.
5. Subtitles may be drawn by the app: the page says how high to lift them and how large. No design depends on `::cue`.
6. Audio and subtitle menus come from the engine's `tracks`, never from `<video>`. They allow a track that is listed but can't be played on this device.
7. No feature touches the `<video>` element directly.

**Everywhere**
8. Everything works with arrows, OK and Back. No action only on hover, long press, a coloured key or a number key.
9. One Back, one level. The focused element is always visible, and there is always one.
10. Heights come from `--viewport-block-size`, margins from `--safe-area-*`. No raw `100vh` (19 lines in 15 style files today). TV screens keep the overscan margin.
11. The size changes while the app runs: folding, turning, split screen. Nothing is measured once.
12. Only `transform` and `opacity` move. Few large shadows, few stacked transparent layers, no large blur: the TV may have 1 GB of memory. Posters are asked for at the size shown.
13. No assumption about the address: no `location.port`, no `/api` on the same origin, no "server" in the first run. Every screen has a state without the home server.
14. Images come over HTTP from the provider, may be missing or slow, and always have a drawn placeholder.
15. Fonts, icons and texts are in the build.
16. No secure-context feature (ADR-0013). What the phone app adds (downloads, picture-in-picture) is shown from a capability, never from "is it Android?".

### 10. Versions, build, signing, tests
- **Lowest Android: 8.0 (26).** The libraries accept 24. New WebViews stop at Android 10: Chrome 138 was the last for 8 and 9 [31]. The page's floor stays Chromium 79; below it the app shows how to update. WebView updates through the Play Store on Android TV too, if the TV has it (UNVERIFIED on the CHiQ).
- **Compile and target 36.** JDK 17 is enough, and the laptop has it. Target 37 later, with the local-network permission and its background-sound rules [32].
- **Pinned, each at least 14 days old on 2026-12-22:** Media3 1.11.1 (11 Sep), androidx.webkit 1.18.0 (21 Oct), androidx.activity 1.13.0 (11 Mar), androidx.core 1.19.1 (23 Sep), Android Gradle Plugin 9.5.3 (25 Nov; needs JDK 17 and Gradle 9.6 or later), Gradle 9.9.3 (27 Nov), Kotlin 2.5.0 (2 Dec), Robolectric 4.18.1 (18 Nov), build-tools 36.0.0. Too new today: Media3 1.11.2, Gradle 9.9.4, core 1.20.0. They go into `toolchain-lock.md` when the tech lead accepts them. All are Apache-2.0 except Robolectric (MIT) [33].
- **Size:** the web build is 1.9 MB, 0.6 MB compressed; Media3 and webkit are 5.3 MB before shrinking. Expect an APK of 3 to 6 MB (UNVERIFIED until built).
- **CI (`android.yml`), no secret:** `pnpm build`, Gradle builds an **unsigned** APK, unit tests, `SEC-08` on the APK's content. The APK is signed on the laptop only (06 §5.3), and the key has its two offline copies before the first install (`INF-4b`).
- **Tests:**
  - the page: Playwright, as today, with a fake `SalonNative` in the test build; the engine contract tests run against it too;
  - the native side: Robolectric for the bridge, the lock, redaction and downloads; Media3's test tools for the player;
  - nightly: an Android TV emulator (images exist up to Android 16 [34], and GitHub's runners allow KVM) installs the APK, plays the mock's film, sends arrows and Back, and takes pictures. An emulator says nothing about decoders, smoothness or passthrough.
- `allowBackup` off, WebView debugging off in release, one exported activity and the media session service.

### 11. Threat model

| Who or what | Risk | Answer |
|---|---|---|
| Someone on the network (everything is plain HTTP) | Reads the provider's login on the wire | **Unchanged,** as in every version of Salon: the provider has no HTTPS |
| | Injects code into the page | The page, the worker and the styles come from the APK only; nothing for that host reaches the network; CSP `script-src 'self'` |
| | Serves a false update | Android checks the signature and refuses an older version. The **first** install has no such check: use the laptop, or compare the fingerprint |
| The provider's answers | A hostile title or address | Data, never HTML (as today). The bridge accepts `http` and `https` only: never `file:`, `content:`, `intent:` |
| | A frame or a redirect that reaches the bridge | No frames (CSP `default-src 'self'`); the listener's origin rule; `isMainFrame` checked; the main frame never leaves the origin; a new window is refused |
| A fault in our page (XSS) | Uses the bridge | It could play, download or read secrets, as it can read them today. No message runs code, opens a file or starts an arbitrary intent. Sizes and rates are limited |
| Another app on the device | Calls us, or reads the media session | One exported activity that accepts only `salon:` links, checked; the session shows titles, never addresses |
| A lost phone | Downloads and login | Private storage, encrypted by Android; Keystore key; no backup. Same trust as the unlocked phone |
| Our own logs | An address or a password | §5: redacted type, codes only, a test that searches the log |
| The signing key | Lost, or stolen | Two offline copies; never in CI or on the server |

## Consequences
- **Positive:**
  - One interface, designed once, on every device; the iPhone, the laptops and the LG lose nothing.
  - Salon opens when the home server is off.
  - The formats and languages that fail in a browser today have a player.
  - Offline, picture-in-picture and the Keystore arrive without a second app.
  - Most of the work is in new folders, beside the new look.
- **Negative:**
  - The TV still depends on a WebView: the one strong objection to this choice.
  - Each release is signed and installed; "update at once" stays a web privilege.
  - Kotlin enters the project, with its own lane, tools and reviews.
  - A new address, so a new empty library: favourites come by export and import (`LIB-08`), accounts by the phone-to-TV code.
  - Google's 2027 rules may one day require an account in the owner's name.
- **What it amends when accepted:**
  - **ADR-0001 item 7:** the way is chosen (§8).
  - **ADR-0002:** `apps/android` and `packages/platform-android` replace three planned packages.
  - **ADR-0005:** `presentation: 'underlay'`; Media3 is no longer "Later"; its open point on AR17 is answered.
  - **ADR-0006:** Back through the app; no history trap in the APK.
  - **ADR-0009:** the CHiQ row (`DIST-07` dropped); a fifth origin; updates of the APK; the server's address asked for only when needed.
  - **ADR-0013:** its baseline stays true inside the APK, on purpose; what needs a secure context comes through the bridge.
  - **PRD** `DIST-01`, `DIST-04`, `PLY-02`, `ACC-15`, `SET-06`, `SRV-13` come forward; US-47 gains the "sound only" case; US-18's launcher criteria move to the app.
  - **AGENTS.md:** a lane for `apps/android`.

## Alternatives considered
- **(a) now, (b) later:** rejected. The launcher has never been built, and most of its work would be thrown away.
- **(b) with the hosted page instead of the bundled one:** rejected. It dies with the server, and a page from plain HTTP would hold the bridge.
- **The player in its own full-screen activity:** kept as the way out. As the first choice it needs a second set of controls, channel list, banner and end cards.
- **The picture inside the page (`<video>` over HTTP) with Media3 only for the rest:** rejected. Two ways to play, two ways to hold the one connection.
- **`TextureView`,** which could be moved and faded: rejected (more power, less exact timing, weaker HDR) [9].
- **(c) with the TypeScript core in a JavaScript engine:** rejected now. It keeps the core, and still builds the interface twice. It's the plan for the TV if §1.5 happens.
- **Two APKs, TV and phone:** rejected. Two names to register, two builds, the same code.
- **Google Play:** rejected (review, account, and the app opens addresses the user types).

## Delivery (a new section for docs/07)
Sizes and columns as in docs/07 §4. IDs are proposals; `AND-n` isn't used anywhere yet. The plan's file isn't edited here.

**Step 1: the first app on the Fold and on the CHiQ**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | AND-01 | **Contract PR:** `presentation: 'underlay'`, the two `android-apk` families, the bridge's message schemas, the fake `SalonNative` for tests | 03 §3.4.5, §3.4.10 | M | M | this ADR accepted | TL |
| 2 | INF-4a, INF-4b | Build tools on the laptop; the key and its two offline copies | O-20 | M | S + S | the owner | OPS, owner |
| 3 | AND-02 | **The shell:** Gradle project, the web build inside, loader, CSP, navigation lock, Back, keys, insets, screen on, banner, "update WebView" screen, `android.yml` | DIST-01, DIST-04 | M | L | 1 | PLT |
| 4 | AND-03 | **`platform-android`:** composition root, bridge client, native transport, Keystore, home server's address as an optional setting | ACC-15 | M | L | 1 | PLT, BE-1 |
| 5 | AND-04 | **The player:** Media3 behind the bridge, the lock, the engine adapter, contract tests, redaction test | PLY-02 | M | L | 1, 3 | PLT |
| 6 | AND-05 | **The player screen over the picture:** transparent layers, rectangle, subtitles, track menus. In the same item as `UI-18`, or right after it | §9 | M | M | 5, UI-18 | FE |
| 7 | AND-06 | Capability rows, and the device's facts in Diagnostics: WebView, memory, decoders, outputs | DIAG | M | S | 5 | PLT |
| 8 | AND-07 | Nightly smoke test on the Android TV emulator | replaces QA-07 | S | M | 6 | OPS |
| | | **→ The owner installs "Salon staging" on the Fold, then on the CHiQ** | OD-08 | | | 2 to 7 | owner |

**What this first app already does better than the browser:** opens from the TV's home screen as an app; opens with the home server off; plays AC-3 and E-AC-3 sound where the TV can; offers the languages and subtitles inside a film; reads providers without CORS; keeps the screen on; Back always goes up one level. **It does not yet:** update itself, download, or show picture-in-picture.

**Step 2: every day**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 9 | AND-08 | Updates from the home server | SET-06, SRV-13 | S | M | step 1 | PLT, OPS |
| 10 | AND-09 | Phone: picture-in-picture, lock screen, headset, sound only | US-47 | S | M | step 1 | PLT, FE |
| 11 | AND-10 | TV picture and sound: frame rate, passthrough, decoder fallback, from what the CHiQ reports | PLY-17, PLY-19 | S | M | step 1, the owner's test | PLT |
| 12 | AND-11 | Export and import files, "Open in another app" | LIB-08, PLY-13 | S | S | step 1 | PLT |

**Step 3: films kept on the phone**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 13 | AND-12 | Downloads: design PR first, then the service, the shared lock, the Keystore, space and resume | MOV-13 | S | L | AND-09 | PLT |
| 14 | AND-13 | "On this phone", the button on a film and an episode, the start without network | MOV-13 | S | L | 13, UI-16 | FE |
| 15 | AND-14 | Next episodes kept in advance, watched ones deleted | MOV-13 | C | M | 14 | FE, PLT |

**Not planned:** the TV's "Continue watching" row, global search, FFmpeg, target 37 (one S item when it's needed).

**With the new look:** §9 applies from `UI-13` on. Rows 1 to 5 write in new folders and can run beside `UI-13` to `UI-17`. Row 6 waits for `UI-18`, so the player is designed once.

## 12. Questions for the owner
1. **Do we go with this?** The same interface as today inside a real Android app, with Android's own player for the picture. If arrows feel slow on the CHiQ after we've lightened the look, only the TV part is rebuilt.
2. **May we prepare the laptop?** One download from Google (the build tools). Java and `adb` are already there.
3. **Where do the two copies of the signing key go?** Two USB sticks in two places are enough. Without them, a broken laptop means deleting the app and starting again on each device.
4. **What is the CHiQ's model?** It's on the label at the back, or in Settings → About. It tells us its memory before we draw heavy screens.
5. **In 2027 Google will want to know who makes an app.** Installing from the laptop by cable or Wi-Fi stays free of that. The free account avoids the laptop, and asks for a name and address at Google. We suggest: laptop now, decide when Google gives the date.
6. **On the phone, should the sound go on when the screen is off?** Suggested: only when you press "Keep the sound".
7. **Is there a soundbar or an amplifier on the CHiQ?** (Q16, still open.) It decides whether passthrough is worth the work.

## 13. Sources
All read on 2026-12-22. "Updated" is the date the page gives itself; "no date" means that it shows none.

| n | What | Where, and its date |
|---|---|---|
| 1 | Chromium's media build flags: AC-3, E-AC-3 only for Cast devices and tvOS; DTS off; HEVC on for Android | `media/media_options.gni`, chromium.googlesource.com, main branch that day |
| 2 | CHiQ L32D6C data sheet | A seller's copy of the specification sheet (PDF), no date. Not known to be the owner's model |
| 3 | Media3 supported formats | developer.android.com/media/media3/exoplayer/supported-formats, updated 2026-11-16 |
| 4 | Media3 1.11.1 source: `MatroskaExtractor`, `AviExtractor`, `DefaultLoadControl` (1,000 ms before start) | github.com/androidx/media, tag 1.11.1, 2026-09-11 |
| 5 | Frame rate: `Surface.setFrameRate`, the user's "Match content frame rate" | developer.android.com/media/optimize/performance/frame-rate, updated 2026-12-22 |
| 6 | Late frames in a Compose app on a 2016 Android 9 TV, 2 GB | github.com/Flow-Tube/Flow/issues/2311, 2026-11-23 to 30. One user's report; fixes were under test |
| 7 | Cobalt and Starboard: "punch-through" video or decode-to-texture | developers.google.com/youtube/cobalt, `howto_decode_to_texture`, updated 2026-06-30 |
| 8 | Jellyfin on phones (web client, native player) and on TV (Kotlin) | github.com/jellyfin/jellyfin-android and /jellyfin-androidtv; jellyfin.org/posts/android-v2.3.0 |
| 9 | `SurfaceView` or `TextureView` | developer.android.com/media/media3/ui/surface, updated 2026-12-02 |
| 10 | TV manifest: `LEANBACK_LAUNCHER`, banner, touchscreen not required | developer.android.com/training/tv/get-started/create, updated 2026-12-15 |
| 11 | `WebViewAssetLoader`, `setHttpAllowed` | developer.android.com/reference/androidx/webkit/WebViewAssetLoader.Builder, updated 2026-12-08 |
| 12 | `setMixedContentMode` | developer.android.com/reference/android/webkit/WebSettings, updated 2026-12-17 |
| 13 | "Local Network Access restrictions should not be enforced in WebView" | `android_webview/browser/aw_field_trials.cc`, main branch that day; blink-dev, 2026-01-27 |
| 14 | `usesCleartextTraffic` to be deprecated | developer.android.com/about/versions/17/behavior-changes-17, updated 2026-12-22 |
| 15 | `addWebMessageListener` | developer.android.com/reference/androidx/webkit/WebViewCompat, updated 2026-12-16 |
| 16 | Native bridges: the risks | developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges, updated 2026-10-23 |
| 17 | Picture-in-picture on TV | developer.android.com/training/tv/get-started/multitasking, updated 2026-12-22 |
| 18 | `MediaSessionService` | developer.android.com/media/media3/session/background-playback, updated 2026-12-22 |
| 19 | Predictive back; Android 16 changes | developer.android.com/guide/navigation/custom-back/predictive-back-gesture, updated 2026-12-22 |
| 20 | WebView and insets: M136, M144 | developer.android.com/develop/ui/views/layout/webapps/understand-window-insets, updated 2026-12-22 |
| 21 | Watch Next loses support in the second half of 2027 | android-developers.googleblog.com, 2026-05-19 |
| 22 | App links need `https://<host>/.well-known/assetlinks.json` | developer.android.com/training/app-links/verify-applinks, updated 2026-12-22 |
| 23 | `USER_ACTION_NOT_REQUIRED` | developer.android.com/reference/android/content/pm/PackageInstaller.SessionParams, updated 2026-12-17 |
| 24 | Developer verification: guides and questions | developer.android.com/developer-verification/guides, updated 2026-11-30 to 12-03; its answers are dated 2026-06-08, 07-15, 11-10, 11-30 |
| 25 | `adb` exempt; the advanced path; the rollout | The same questions page, answers dated 2026-03-23 and 03-25; android-developers.googleblog.com, 2025-08-25 and 2026-03-30 |
| 26 | Auto Blocker | samsung.com support; 9to5google.com, 2024-07-23; androidauthority.com (One UI 8.5) |
| 27 | Play Protect | support.google.com/googleplay/answer/2812853, no date |
| 28 | Local network permission for target 37 | developer.android.com/privacy-and-security/local-network-permission, updated 2026-12-04 |
| 29 | Media3 downloads | developer.android.com/media/media3/exoplayer/downloading-media, updated 2026-12-04 |
| 30 | `dataSync` limit: 6 hours in 24 | developer.android.com/develop/background-work/services/fgs/timeout, updated 2026-12-22 |
| 31 | Chrome 138, the last for Android 8 and 9 | support.google.com/chrome, August 2025; WebView 139 listed for Android 10 and later on apkmirror.com. That WebView follows Chrome for 8 and 9 is likely, not stated |
| 32 | Android 17: background sound | developer.android.com/about/versions/17/changes/bg-audio, updated 2026-12-22 |
| 33 | Versions and dates | dl.google.com and repo1.maven.org, dates of the files; AGP 9.5 compatibility table on developer.android.com |
| 34 | Android TV emulator images | Google's `sys-img2-3.xml` lists for `android-tv` and `google-tv`, that day |

**The experiment of §2** ran on a laptop with Playwright's Chromium 159.0.8154.6, the repository's mock provider and placeholder credentials. Its script isn't kept in the repository. It shows what Chromium does, not what the WebView of a given TV does.

## Amendments
| Date | Change | Reference |
|---|---|---|
