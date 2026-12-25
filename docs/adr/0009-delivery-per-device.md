# ADR-0009: Delivery per device

- **Status:** Accepted (2026-12-07)
- **Related:** context §2, §6; PRD D1, D10, `DIST-01`–`DIST-07`, `SRV-01`, `SRV-20`, US-17, US-18, US-62, §6.1, §9.1; research §3.1–§3.3; architecture §2.5, §3.4.10, §8.2; ADR-0010, ADR-0013, ADR-0018; decisions log OD-02, OD-03; infrastructure §3.9 (staging channel)

## Context
The owner decided on **one web app first**, hosted on the M920q (context §6), with native shells added later "as extensibility". The devices:
- **LG webOS TV:** the browser now. A packaged `.ipk` through Developer Mode later, or earlier if the LG browser fails the G0a go criteria (OD-02 D-9). Developer Mode lasts 1000 h and must be renewed; if it lapses, the app and its data are deleted.
- **CHiQ Android TV:** Android TV browsers commonly turn the D-pad into a mouse cursor, swallow Back and can't keep a launcher shortcut (CTO M-6). The owner chose the **WebView launcher (`DIST-07`) as the default route** (OD-02 D-2). An APK with Media3 comes Later. Builds are command-line only, never Android Studio.
- **iPhone:** Safari only, because there's no Mac. HTTPS pages can't load the provider's HTTP streams.
- **Laptops:** any browser.

A browser's storage belongs to the exact origin, so each device must always use one fixed address. Production and staging must never share storage (CTO B-1).

## Decision

| Device | v0.1 (order inside v0.1: both TVs first, then the iPhone) | Later |
|---|---|---|
| LG TV | The web build in the **LG browser** at `http://<lan-address>/`, pinned or bookmarked. **Go criteria at G0a** (all must hold, CTO M-7): live HLS and MP4 play through the 302; Back reaches the page without leaving it; a 2,000-item category scrolls and a 5,000-item category parses without a reload; IndexedDB survives a TV power-off; Salon opens in ≤ 3 presses from the TV's Home. **If any of the first four fails:** a thin packaged app (`WOS-ipk`) that opens the hosted origin comes forward, with the Developer Mode keep-alive (owner accepted the lapse risk, D-9). | **`.ipk`** bundling the same web build (`file://` origin, `disableBackHistoryAPI: true`, key 461 handled as `keydown`, `webOS.platformBack()` to exit). Developer Mode renewed by a timer on the server (`SRV-14`, unofficial endpoint, UNVERIFIED). |
| Android TV, Android phone and tablet | The web build in the device's browser. The `DIST-07` launcher that stood here was never built (ADR-0021 §1). | **Salon's Android app** ([ADR-0021](0021-android-app.md)): one APK for the three, with the web build inside and Android's own player under it. The page has an address of its own in the app, which never changes (ADR-0021 §2), so it is a new origin. **It opens and plays when the server is off.** On the TV its screens are web screens too (`UI-21`, measured on 2026-12-25; ADR-0023). |
| iPhone | **Home Screen web app** at the **tailnet** address `http://salon.<tailnet>.ts.net/`, both at home and away (one origin). Tailscale stays on (VPN On Demand, D-15). | Same, plus the relay and sync |
| Laptop | Any recent browser, LAN or tailnet | Same |

1. **One web build serves every device in v0.1.** At run time, `DeviceInfo.family` (from a user-agent table, as data) chooses the key-map profile, the capability profile and the UI-mode hint. Shells differ **only** in their composition root and adapters.
2. **Plain HTTP only.** No secure context, by design (ADR-0013). The tailnet encrypts traffic to and from the iPhone. The exit path, if a target browser ever blocks or keeps warning about our origin, is the deferred HTTPS mode (ADR-0018).
3. **Fixed addresses: four origins** (CTO C-10, C-11).

   | Channel | LAN | Tailnet |
   |---|---|---|
   | Production | `http://<lan-address>/` (port 80, no port in the URL) | `http://salon.<tailnet>.ts.net/` |
   | Staging | `http://<lan-address>:8080/` | `http://salon.<tailnet>.ts.net:8080/` |

   - The CT has a reserved LAN address and a stable MagicDNS name (infrastructure §1.4).
   - Staging is a different origin, so it has separate storage and can't damage the household's library. **Staging only ever sees the dedicated QA account** (D-8).
   - From v0.2 each companion instance advertises its own channel's two origins (`/api/v1/capabilities.appOrigins`) for the handoff QR code.
   - **No address is ever baked into a build.** The Android app asks for the home server's address when a feature needs it, and stores it (ADR-0021 §3).
4. **Updates** (`SRV-20`):
   - `index.html` and `/version.json` are served with `no-cache`.
   - Assets live under **`/r/<buildId>/`** and are cached for a year, immutable. The last 5 releases stay on disk, so apps that are already open can still lazy-load their chunks.
   - **`buildId` = `YYYYMMDD-HHMM-<git short sha>`**, the build time in UTC (CTO C-5). The product version (`0.1.0`, …) is shown next to it but is not part of the path.
   - Two symlinks choose what each channel serves: `web/current` (production) and `web/staging`. One command switches a channel after a health check: `salon-activate --channel staging|prod <buildId>`. Rollback switches it back in ≤ 1 min.
   - **Promote** means pointing production at a `buildId` already proven on staging. Nothing is rebuilt.
   - `version.json` carries `mode: 'production' | 'test'`. Test-mode builds (test hooks, the QA reporting client) may run on staging only; `salon-activate --channel prod` refuses them, and `SEC-08` runs on every production-mode build. Because `/r/` is shared, the **production site hides every release's own pages** (`*.html`, `version.json`, directory requests) under `/r/`; production's `index.html` and `/version.json` always come from `web/current`, so a test-mode build can't be opened on a production origin by its `/r/<buildId>/index.html` address (infrastructure §3.4).
   - The app checks `/version.json` when it returns to Home and offers a reload, never during playback.
   - The Android app never takes web code from the network: a new version of Salon is a new APK, signed by us, checked by Android (`SET-06`, `SRV-13`; ADR-0021 §7).
5. **Command-line builds only.** The web build runs from the command line. The Android app is built by Gradle in GitHub Actions, unsigned, and signed on the laptop (D-3; CT 112 isn't needed). `ares-package` for webOS also runs on the command line.
6. **Moving data between origins** (staging never; browser to `.ipk` or to the Android app): export/import (`LIB-08`, v0.2); sync Later. Before v0.2 a new origin starts empty, which is acceptable because v0.1 data is small (favourites, resume points, language choices).

## Consequences
- **Positive:**
  - Updates reach every browser with nothing to do on the device. The Android app is updated by a new APK.
  - One codebase.
  - Native shells cost only adapters.
  - Old chunks never 404 after a deploy.
  - Staging tests the exact bytes that production will serve.
- **Negative:**
  - In a browser, the app is down whenever the M920q is down (accepted, Q13). The Android app isn't.
  - The TV browsers' behaviour is UNVERIFIED until G0a.
  - Every new shell is a new origin, so data has to be moved.
  - The Android app gives a page a bridge to the device. Its page comes from the APK only, and ADR-0021 §5 and §11 say what the bridge refuses.
  - The Android app needs a signing key with two offline copies (owner), and a JDK on the laptop for signing (`INF-4a`, `INF-4b`).
- **Follow-up:** G0a decides the LG browser route (go criteria above). Infrastructure §3.9 designs the staging channel and the deploy scripts.

## Alternatives considered
- **HTTPS through Tailscale certificates, with every API call and stream proxied** (`SRV-12`): deferred, with a designed exit path (ADR-0018). Every stream would use the home connection and the server would become mandatory for everything.
- **Comparing 2–3 sideloaded CHiQ browsers first:** rejected (CTO M-6). It costs owner time and probably ends in the launcher anyway.
- **A separate container for staging:** rejected. An extra IP, tailnet node and runbook run aren't worth it for one household (CTO B-1).
- **A native iOS app:** impossible without a Mac.
- **APK first (the discovery's original plan):** overridden by the owner's web-first decision.
- **Homebrew Channel or rooting on LG:** rejected as fragile and risky.
- **Electron or Tauri on the laptop:** rejected; the browser is enough.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | §4: the production site hides each release's pages under the shared `/r/` tree, so test-mode builds can't be opened on a production origin. | Tech-lead review fix (AM-20) |
| 2026-12-07 | CHiQ launcher: cleartext allowed for every host (the provider's API, stream hosts and posters are plain HTTP and typed by the user); the origin rule moves into code (`shouldOverrideUrlLoading`, bridge only on the stored origin); the stored address is production for the household and staging for G0b and QA. Replaces "cleartext for the configured host only". | Tech-lead review fix (AM-20); OD-02 D-8; CTO M-6 |
| 2026-12-07 | Status set to Accepted. CHiQ: the `DIST-07` launcher is the default route, built in GitHub Actions and signed on the laptop. LG: G0a go criteria and the packaged-app fallback. Four origins (production and staging, LAN and tailnet); staging sees the QA account only. `buildId` = `YYYYMMDD-HHMM-<sha>`; `salon-activate --channel`; promote without rebuilding; test-mode builds never reach production. Release names v0.1 / v0.2 / Later; TVs before the iPhone. Bridge names `SalonHost` / `SalonLauncher/1`. Export/import is v0.2. | OD-02 D-2, D-3, D-8, D-9, D-15; OD-03; OD-04; CTO B-1, C-5, C-10, C-11, M-6, M-7, M-8 |
| 2026-12-25 | The Android TV's row is the Android app's, for the phone and the tablet too; it replaces the `DIST-07` launcher and the Capacitor APK, neither of which was built. Its page has its own address, its updates are new APKs, and it works without the server. The browsers' delivery doesn't change. | `AND-01`; OD-22; ADR-0021; AM-47 |
