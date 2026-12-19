# 01 — Feature brainstorm (Discovery)

> **Historical discovery input; name, releases and some decisions are superseded by [`../decisions-log.md`](../decisions-log.md).** The product is now called **Salon** (OD-04); releases are Step A / v0.1 / v0.2 / Later (OD-03); the current scope is in [`../02-prd.md`](../02-prd.md). This file is kept as written on 2026-12-07 and is not maintained.

| | |
|---|---|
| **Stage** | Discovery (planning only, no code) |
| **Role** | Product Owner |
| **Date** | 2026-12-07 |
| **Status** | Draft v1, input for the prioritisation session |
| **Source of truth** | [`../00-context.md`](../00-context.md) |

**Purpose.** List every feature this app could have, wide first and then deep, **before** we prioritise anything. The value and effort columns are first guesses to feed the prioritisation session. They are not commitments and not a roadmap.

---

## 0. How to read this document

**Device codes**

| Code | Device |
|---|---|
| `LG` | LG webOS TV (TV browser first, packaged `.ipk` via Developer Mode later) |
| `ATV` | CHiQ Android TV / Google TV (sideloaded APK with a native player) |
| `iPh` | iPhone, Safari "Add to Home Screen" web app (LAN or Tailscale) |
| `PC` | Laptop/desktop browser |
| `TV` | `LG` + `ATV` |
| `All` | All four |
| `Owner` | Administration by the owner (laptop + home server) |

**Value**: `H` = core to the vision, or the household would miss it within a week. `M` = clearly useful, used regularly. `L` = occasional, niche or "nice touch".

**Effort** (relative size for our AI-agent dev team, including tests and device checks): `S` ≤ 1 day · `M` = 2–4 days · `L` = 1–2 weeks · `XL` = more than 2 weeks, or a new subsystem.

**Dependency notation**

| Notation | Meaning |
|---|---|
| `api:user_info` | `player_api.php?username=USER&password=PASS` with no action (returns `user_info` + `server_info`) |
| `api:<action>` | `player_api.php?...&action=<action>`, e.g. `api:get_vod_info` |
| `api:xmltv.php` | Full XMLTV EPG endpoint |
| `url:live` / `url:movie` / `url:series` / `url:timeshift` | Stream URL families (all answer with a 302 to a short-lived tokenised URL) |
| `srv:host` / `srv:relay` / `srv:sync` / `srv:cache` / `srv:epg` | Optional home-server components on the M920q (web hosting, ffmpeg relay, sync service, catalogue cache/index, EPG service) |
| `plat:` | A platform capability (browser API, Android API, webOS API) |
| `ext:` | A third-party service used with the owner's own key (TMDB, OpenSubtitles) |
| Feature ID (e.g. `LIB-05`) | Depends on another feature in this document |
| `—` | No special dependency |

**Labels**: **[MOONSHOT]** = ambitious or "crazy" idea, kept on purpose. **[DECIDE]** = needs an owner decision (legal, privacy, cost). **UNVERIFIED:** = an assumption not yet tested on our provider or devices.

---

## 1. Product framing

### 1.1 Working name
"StreamDeck TV" clashes with Elgato's *Stream Deck* product name. **Recommendation: use "FamilyTV"** as the working name. It matches the repository folder, it says what the product is for, and it's easy for non-technical family members to remember. (No trademark search done; this is a private household app, so it matters little.)

### 1.2 Facts that shape the feature set
These measured facts from `00-context.md` explain many of the features and values below.

| Fact (measured) | Consequence for features |
|---|---|
| **Content-free**: no default server, lists or logos | First launch is an empty "add your account" screen. No demo content, ever. A legal "neutral player" note in About. |
| **`max_connections` = 1** | Only one stream at a time **per account**, across the whole household. No pre-buffering of neighbouring channels, no multiview on one account, no "preview while playing". The app must **release the connection** when idle or hidden. "Who is using the account?" and "take over" become high value. The relay must never open a second upstream connection. |
| **302 to a short-lived token** on every stream URL | Never cache resolved URLs. Re-request the original URL on every play, retry, stall and long pause. Seeking within one session works (range requests return 206). |
| **Plain HTTP only** (the HTTPS port is broken) | The web app must be served over **HTTP**, so it isn't a "secure context" on LAN/Tailscale addresses: no service worker, no Web Push, no WebCrypto, no clipboard read. Some other APIs may also be blocked (UNVERIFIED: Media Session). An optional **HTTPS mode** would need every stream proxied through the home server (`SRV-12`). |
| **Huge catalogue**: 71,234 films (24 MB JSON), 8,573 series (6.5 MB) | Never download the full lists on a TV. Load per category. Global search and "recently added" need either an on-device index built in the background or a **server-built index**. Grouping duplicates and filtering by language become very valuable. |
| **27 % MKV, some AVI** | The iPhone (Safari) can't play roughly a quarter of the films directly. Fixes: relay remux (`SRV-02`), or the much cheaper "Open in VLC" handoff (`PLY-13`). Each title needs a playability badge. |
| **24-hour accounts churn** | Switching or replacing an account must take seconds. Library items (favourites, resume points) must **not** be tied to the account, or they're lost every day. |
| **CORS `*`** on the API | Browsers can call the provider directly, so the server is optional for the basics. |
| **Remote control is the main input on 2 of 4 devices** | D-pad focus, Back key behaviour, number keys and colour keys are first-class features, not polish. |

### 1.3 Playback capability, first guess (to verify)
**UNVERIFIED as a whole.** The architect should confirm it with a small test page and test APK on the real devices.

| Format | LG webOS (web) | CHiQ ATV (Media3) | iPhone Safari | PC Chrome |
|---|---|---|---|---|
| Live HLS `.m3u8` | Likely native | Yes | Native | Via hls.js |
| Live MPEG-TS `.ts` | Via mpegts.js if MSE works (UNVERIFIED) | Yes | No (needs HLS) | Via mpegts.js |
| MP4 H.264/AAC | Yes | Yes | Yes | Yes |
| MKV | UNVERIFIED | Yes | **No** | Partial (UNVERIFIED) |
| AVI | UNVERIFIED | Likely (UNVERIFIED) | **No** | No |
| HEVC video | Likely (TV hardware) | Likely (chip dependent) | Yes in MP4 (tag dependent, UNVERIFIED) | Hardware dependent |
| AC3/EAC3 audio | Likely | Decode or passthrough (UNVERIFIED) | Likely (UNVERIFIED) | Usually no |

---

## 2. Personas and jobs-to-be-done

```mermaid
flowchart LR
  subgraph Household
    P1["P1 Owner on the couch"]
    P3["P3 Adult family member"]
    P4["P4 Kids and their parents"]
  end
  P2["P2 Owner on the iPhone, away"]
  P5["P5 Guest"]
  P6["P6 Owner as admin"]
  P1 --> TVs["LG TV and CHiQ TV with remotes"]
  P3 --> TVs
  P4 --> TVs
  P5 --> TVs
  P2 --> PH["iPhone Safari via Tailscale"]
  P6 --> LAP["Laptop + home server"]
```

### P1 — The owner on the couch
- **Context:** evening sessions of 1–3 hours on the CHiQ Android TV or the LG TV, using the remote only. Very technical: set everything up and doesn't mind settings, but hates friction.
- **Goals:** get to a live channel or the next episode in seconds. Manage accounts that change almost daily. See a catalogue cut down to the languages the household understands.
- **Frustrations with typical IPTV apps:** typing URLs with a remote; endless unsorted categories in many languages; slow loading of giant catalogues; cryptic errors when a trial expires; favourites lost when the account changes.
- **Jobs-to-be-done:**
  - *When* I sit down in the evening, *I want* to be watching my usual channel or my next episode within 10 seconds, *so that* it feels like normal TV.
  - *When* my test account is about to expire, *I want* to swap in new credentials without retyping on the TV and without losing my favourites, *so that* the switch doesn't cost me the evening.
  - *When* the catalogue has 70,000 films in many languages, *I want* to see only what we can understand, *so that* browsing is enjoyable.
  - *When* something doesn't play, *I want* to know whether the cause is the provider, the account or the app, *so that* I fix the right thing.

### P2 — The owner on the iPhone, away from home
- **Context:** Safari home-screen app over Tailscale, on 4G/5G or hotel Wi-Fi. Short sessions. Safari plays HLS but not MKV/AVI. It has to be plain HTTP. If the TV at home is playing, the phone can't play on the same account.
- **Goals:** watch a live match or finish a film; check, replace or add accounts; keep an eye on the household setup.
- **Jobs-to-be-done:**
  - *When* a match starts while I'm out, *I want* live TV in a few taps at a data-friendly quality, *so that* I don't miss it.
  - *When* I paused a film on the TV, *I want* to continue it on the phone at the same second.
  - *When* someone at home holds the only connection, *I want* to see who it is and decide who gets it.
  - *When* a new trial account arrives by message, *I want* to paste it once and have every device updated.

### P3 — Adult family member (non-technical)
- **Context:** uses the TVs with the remote and may prefer French (possibly Arabic). Never opens settings.
- **Goals:** familiar channels at fixed numbers; "their" series continuing where they left off; no dead ends.
- **Jobs-to-be-done:**
  - *When* I turn on the TV, *I want* my channels in the same order with the same numbers every day.
  - *When* something breaks, *I want* a message in my language that tells me what to do, or that it isn't my fault.
  - *When* I watch my series, *I want* my progress kept separate from other people's.

### P4 — Kids (and the parents behind them)
- **Context:** TVs, possibly a parent's phone. Young kids may not read well.
- **Kid's job:** *When* I want cartoons, *I want* to find them myself with big pictures and little reading.
- **Parent's job:** *When* the kids use the TV, *I want* them to reach only kids' content and to stop at bedtime, *so that* I don't have to supervise.

### P5 — Guest
- **Context:** a visiting friend or relative, typically for one event such as a football match.
- **Guest's job:** *When* I visit, *I want* to put the match on without learning the app.
- **Owner's job (about guests):** *When* a guest uses the TV, *I want* them unable to see credentials, history or adult content, and unable to change settings.

### P6 — The owner as household admin
- **Context:** laptop (Linux, browser, adb), Proxmox home server.
- **Jobs-to-be-done:**
  - *When* I release a new version, *I want* every TV to update without cables or long procedures.
  - *When* a family member says "it doesn't work", *I want* a diagnostics view that tells me why, even remotely.
  - *When* the server is off or broken, *I want* the TV apps to keep working on their own.

---

## 3. Key user journeys

Each journey lists the steps, the **moments of truth** (where the experience is won or lost) and the features involved, by ID.

### J1 — First launch and login (owner, CHiQ TV)
1. The app opens on the content-free welcome screen: "Add your IPTV account" (`ONB-01`).
2. The owner picks a way to enter the details: type with the remote (`ONB-02`, `ONB-04`), or "Use my phone" with a QR code if the home server is set up (`ONB-05`).
3. On the phone, the owner pastes the provider link received by message, and Smart paste fills all three fields (`ONB-03`).
4. The app calls `player_api.php` and shows a check card: *Active · expires in 23 h 41 min · trial · 1 connection · formats m3u8, ts* (`ONB-06`). Failures get specific messages (`DIAG-03`).
5. The owner names the account ("Trial Monday") (`ACC-01`) and optionally runs the 3-step setup: content languages, adult lock + PIN, start screen (`ONB-07`).
6. Home appears. Live categories (17 KB) load first; film and series categories load only when opened (`PERF-01`).

**Moments of truth:** typing a URL with a remote; the first error message; time to first picture. **Target:** install to first live picture in under 3 minutes with phone help.

```mermaid
flowchart TD
  A["First launch: empty welcome"] --> B{"How to enter details?"}
  B -->|"Remote"| C["Form + TV keyboard with URL shortcuts"]
  B -->|"Phone (server present)"| D["QR code on TV, paste link on phone"]
  C --> E["Check account: user_info"]
  D --> E
  E -->|"Active"| F["Status card + nickname"]
  E -->|"Wrong login / expired / unreachable"| G["Specific error + how to fix"]
  G --> B
  F --> H["Optional quick setup: languages, PIN, start screen"]
  H --> I["Home: live first, the rest loads lazily"]
```

### J2 — Replacing an expiring 24-hour account
**Trigger:** the expiry chip turns amber (under 6 h) and a banner appears (`ACC-04`, `NOTIF-01`), or the server sends a phone alert (`NOTIF-02`). The owner receives new trial details by message on the iPhone.
1. On the iPhone: Accounts → "Trial Monday" → **Replace** → paste the new link (`ACC-03`, `ONB-03`).
2. The app checks the new credentials (`ONB-06`).
   - **Same host:** replaced in place. Favourites, history, resume points and hidden categories are all kept (`LIB-05`).
   - **Different host:** saved as a new account, and the app offers to carry favourites over by TMDB id or name (`LIB-06`).
3. With the sync server, the TVs get the new credentials within seconds (`SYNC-02`). Without it, the TV shows a QR code ("update from phone", `ONB-05`), or the owner types them in.
4. The old credentials are archived (`ACC-07`). The TV uses the new account at the next play, or right away if the current stream fails (`ACC-05`).

**Moments of truth:** no retyping on the TV; nothing lost; the whole thing takes under a minute.

```mermaid
flowchart TD
  A["Expiry warning or playback fails"] --> B["Owner pastes new link on iPhone"]
  B --> C["Check new credentials"]
  C -->|"Invalid"| X["Explain why, keep old account"]
  C -->|"Valid, same host"| D["Replace in place: library kept"]
  C -->|"Valid, other host"| E["New account + offer to migrate favourites"]
  D --> F{"Sync server available?"}
  E --> F
  F -->|"Yes"| G["All devices updated automatically"]
  F -->|"No"| H["TV: scan QR or type once"]
  G --> I["Old credentials archived"]
  H --> I
```

### J3 — Zapping live TV (family member, LG remote)
1. The app opens straight on the last channel (`LIVE-15`), or on Live → favourites list "Main" (`LIVE-09`).
2. CH+/CH− zaps within the list (`LIVE-02`). The info banner shows now/next for 4 s (`LIVE-06`, `EPG-01`).
3. Typing "12" shows an overlay "12 · Channel name" and switches after 1.5 s (`LIVE-03`).
4. OK opens the in-player channel list with now/next, while the current channel keeps playing (`LIVE-04`).
5. A dedicated key flips back to the previous channel (`LIVE-05`). Green opens the guide (`NAV-04`, `EPG-02`).
6. If a channel fails, the app retries once automatically (`LIVE-08`), then says "This channel isn't working right now" and offers "Next channel" (`DIAG-03`, `LIVE-17`).

**Moments of truth:** zap time; never a dead end; Back never exits the app by accident (`NAV-02`).

### J4 — Finding a film
- **Path A, "I know the title":** Search (`SRCH-01`) → type "amel" (or use voice, `SRCH-06`) → results grouped by type with clean titles (`MOV-05`) and versions merged (`MOV-08`) → detail page (`MOV-02`) → Play.
- **Path B, "something for tonight":** Home "Recently added" (`HOME-03`) or Movies → filter by language, genre, rating ≥ 7 and "plays on this device" (`MOV-03`, `HOME-02`) → trailer (`MOV-07`) → Watch later (`MOV-09`) or Play.
- **On the iPhone**, a badge says "MKV". The owner picks "Play via home server" (`SRV-02`) or "Open in VLC" (`PLY-13`) (`MOV-04`).

**Moments of truth:** search over 71k titles must answer in under 1 second on the TV, which needs `SRCH-03` or `SRCH-04`; results mustn't drown in duplicates and other languages.

### J5 — Binge-watching a series
1. Home shows "Up next: Show — S02E05" (`HOME-01`, `SER-03`). OK plays at once, resuming if the episode was started (`LIB-02`).
2. A "Skip intro" button appears during the learned intro window (`SER-07`).
3. At the credits, "Next episode in 10 s" appears (`SER-04`). The next episode's metadata is already loaded; its URL is requested only at play time (`SER-10`).
4. After 3 episodes in a row, "Still watching?" (`SER-05`), so the single connection isn't held all night (`PLY-27`).
5. A "sleep at end of episode" timer is available from the quick menu (`PLY-11`, `NAV-07`).
6. At the end of a season it moves to the next season. At the end of the series it shows "Finished" and marks it watched (`SER-06`).

### J6 — Resuming on another device
Without the server, resume points stay on each device. That gap is the main reason for the sync service (`SRV-09`).

```mermaid
sequenceDiagram
  participant TV as Living-room TV
  participant S as Home server (sync)
  participant P as iPhone
  participant X as Provider
  TV->>X: Play film (uses the single connection)
  loop Every ~10 s, and on pause or stop
    TV->>S: Progress for item = 34:12
  end
  P->>S: App opens. What is in progress?
  S-->>P: Film X at 34:12, still playing on Living-room TV
  P->>P: Ask "Continue here? (stops the TV)"
  P->>S: Take over
  S-->>TV: Stop request
  TV->>X: Close stream
  TV->>S: Final progress = 34:20
  P->>X: Request original movie URL (fresh token)
  X-->>P: 302 redirect to tokenised URL
  P->>P: Play from 34:20 (direct, or via relay if MKV)
```

Features: `LIB-02`, `SYNC-01`, `SYNC-04`, `SYNC-05`, `SYNC-06`, `PLY-14`, `SRV-02`.

### J7 — Account expired or connection limit reached
```mermaid
flowchart TD
  A["Playback fails, or app opens"] --> B["Call user_info"]
  B -->|"No response"| C{"Other hosts saved for this account?"}
  C -->|"Yes"| C1["Try next host (ACC-08)"]
  C -->|"No"| C2["Provider unreachable: check internet, show uptime, retry later"]
  B -->|"auth = 0"| D["Wrong password or account deleted: Replace account"]
  B -->|"status Expired"| E["Expired on date: switch to a valid account or replace"]
  B -->|"status Banned / Disabled"| F["Disabled by provider: switch account"]
  B -->|"Active, all connections used"| G["Another device is using this account"]
  G --> G1["Show which device / Stop it and play here / Retry in 30 s"]
  B -->|"Active, connection free"| H["Stream-level problem"]
  H --> H1["Try other format / relay / external player / send report"]
```

Features: `DIAG-01`, `DIAG-03`, `ACC-05`, `ACC-08`, `SYNC-05`, `SYNC-06`, `LIVE-11`, `PLY-13`, `DIAG-07`.
**UNVERIFIED:** how the provider signals "connection limit reached" (HTTP code or response body), whether `user_info` returns `active_cons`, and how long a closed stream still counts as a connection. The retry delay depends on this.

### J8 — A child watches cartoons (short)
The child picks the Kids avatar (`PAR-01`) and sees a home with big posters from the allowed categories only (`PAR-04`). Settings, search outside the allowed list and adult categories aren't visible (`PAR-02`). At bedtime the app stops with a friendly message (`PAR-07`).

### J9 — A guest puts the match on (short)
The owner switches to Guest (`PAR-05`), or the guest picks it. Guest mode shows Live and Favourites only, records no history, and hides accounts and settings behind the PIN (`PAR-03`). When the guest leaves, the app returns to the owner's profile.

---

## 4. Feature brainstorm

```mermaid
mindmap
  root((FamilyTV))
    Get started
      Onboarding
      Accounts and sources
      Navigation and remote
    Watch
      Home and discovery
      Live TV
      EPG
      Catch-up
      Movies
      Series
      Search
      Player
    Make it mine
      Library
      Profiles and parental
      Personalisation
      Sync
    Run well
      Performance and caching
      Settings
      Diagnostics
      Notifications
      Security and privacy
    Reach everyone
      Accessibility
      Languages and RTL
      Distribution
    Home server
      Relay
      Catalogue cache
      Sync service
      EPG service
```

### 4.1 Onboarding (ONB)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| ONB-01 | Content-free welcome | First launch shows only "Add your IPTV account" and a one-line neutral-player note: no demo content, no default server. | All | H | S | — |
| ONB-02 | Xtream login form | Server URL, username, password. Trims spaces, adds a missing `http://`, strips a pasted `/player_api.php` or `/get.php`, keeps the port. | All | H | S | `api:user_info` |
| ONB-03 | Smart paste | Paste any provider link (`get.php?username=USER&password=PASS...`, `player_api.php?...`, or a stream URL like `http://provider.example:8080/live/USER/PASS/1.ts`) and all fields fill in. | All (mostly iPh, PC) | H | S | — (manual paste; automatic clipboard reading needs a secure context, so it's unavailable on HTTP) |
| ONB-04 | Remote-friendly keyboard | On-screen keyboard with shortcut keys (`http://`, `:8080`, `.com`, recently used hosts) and show/hide password. | TV | H | M | `plat:` system keyboard quality on webOS (UNVERIFIED) |
| ONB-05 | Log in on the TV with your phone | The TV shows a QR code and a 6-digit code. The phone opens a page on the home server, the owner pastes the details there, and the TV receives them. | TV + iPh | H | L | `srv:sync` |
| ONB-06 | Account check before saving | Calls the API and shows status, expiry, trial flag, max connections, allowed formats and server timezone. Wrong details get a clear error. | All | H | S | `api:user_info` |
| ONB-07 | Guided first-run setup | Three optional steps: preferred content languages, adult lock + PIN, start screen. | All | M | M | `HOME-02`, `PAR-02` |
| ONB-08 | Remote cheat-sheet | One overlay explaining OK, Back, colour keys, number keys and CH+/−. Can be reopened from Settings. | TV | M | S | — |
| ONB-09 | Restore from backup | Import accounts, library and settings from a backup file, a QR code or the home server. | All | M | S | `LIB-08`, `srv:sync` optional |

### 4.2 Accounts and sources (ACC)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| ACC-01 | Multiple saved accounts | List of accounts with nickname, masked host, status badge and expiry. | All | H | M | `api:user_info` |
| ACC-02 | Quick switch | Switch the active account from a global menu in 3 key presses or fewer, without restarting the app. | All | H | S | `NAV-07` |
| ACC-03 | Replace in place | Paste new credentials into an existing account. Nickname, favourites, history and hidden categories are kept. | All | H | M | `LIB-05` |
| ACC-04 | Expiry countdown | Header chip "expires in 3 h 12 min". Amber under 6 h, red under 1 h. | All | H | S | `api:user_info` `exp_date` |
| ACC-05 | Fail over to another account | When the active account is expired or at its connection limit, offer to switch to the next valid saved account and retry (or do it automatically if enabled). | All | H | M | `api:user_info` |
| ACC-06 | Accounts health board | All accounts re-checked when the screen opens (throttled): status, expiry, active/max connections, last check time. | All | M | S | `api:user_info` (`active_cons` UNVERIFIED) |
| ACC-07 | Archive expired accounts | Archive automatically N days after expiry, with undo. Never delete silently. | All | L | S | — |
| ACC-08 | Several server URLs per account | Store the alternative hosts/ports providers often give, and try the next one automatically on failure. | All | M | S | — |
| ACC-09 | Per-account options | Preferred live format (m3u8/ts), EPG URL override, custom User-Agent (ATV only), free-text notes. | All | M | S | `plat:` browsers can't set the User-Agent header |
| ACC-10 | M3U playlist source | Add an M3U URL as a second source type through the pluggable source layer. Large lists are parsed in a worker or on the server. | All | M | L | `srv:cache` recommended for big lists |
| ACC-11 | Local M3U file | Import a `.m3u` file from the device. | PC, ATV | L | M | `ACC-10` |
| ACC-12 | Stalker portal source | MAC-address based portals as a third source type. | All | L | XL | Stalker portal API |
| ACC-13 | Trial journal | Log of past accounts (provider label, dates, quality notes) to remember which provider worked well. | All | L | S | — |
| ACC-14 | **[MOONSHOT]** Unified multi-provider catalogue | Merge several active accounts into one catalogue, remove duplicates by TMDB id, and pick a working source at play time. | All | L | XL | `srv:cache`, `tmdb` field |
| ACC-15 | Protected credential storage | Android Keystore on ATV. On the web, the best possible without WebCrypto (HTTP isn't a secure context), or the server vault (`SRV-11`). | All | H | M | `plat:` secure context |

### 4.3 Navigation and remote input (NAV)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| NAV-01 | Spatial D-pad navigation | Predictable focus movement across rows and grids, a clearly visible focus ring, and focus restored when returning to a screen. | TV, PC | H | L | — |
| NAV-02 | Consistent Back key | Back (webOS key 461, Android back) always goes up one level. In the player it first hides overlays. From Home it asks before exiting. | TV | H | S | `plat:` key codes |
| NAV-03 | Magic Remote pointer | Hover focuses, click selects, wheel scrolls. Switching between pointer and D-pad works without glitches. | LG | M | M | `plat:` webOS pointer events |
| NAV-04 | Colour-key shortcuts | For example Red = favourite, Green = guide, Yellow = audio, Blue = subtitles, shown as on-screen hints. | TV | M | S | `plat:` colour key codes |
| NAV-05 | Media keys | Play/pause/stop/fast-forward/rewind on remotes and keyboards. | TV, PC | M | S | `plat:` |
| NAV-06 | Fast scrolling | Key-repeat acceleration, page jumps and an A–Z letter rail in long lists. | TV | H | M | — |
| NAV-07 | Global quick menu | Long-press OK (or the Menu key): switch account or profile, search, sleep timer, settings. | TV | M | S | — |
| NAV-08 | Touch gestures | Swipe to seek, double-tap for ±10 s, swipe down to close the player, pull to refresh. | iPh | M | M | — |
| NAV-09 | Keyboard shortcuts | Space, arrows, F for fullscreen, M for mute, `/` for search. | PC | L | S | — |
| NAV-10 | Voice input | Remote microphone for search on Android TV. | ATV | M | M | `plat:` Android speech recognition (UNVERIFIED on CHiQ) |
| NAV-11 | Phone as remote and keyboard | A page on the iPhone controls the TV app (D-pad, typing, play/pause) through the home server. | TV + iPh | M | L | `srv:sync` (WebSocket) |
| NAV-12 | Gamepad support | Gamepad navigation on Android TV. | ATV | L | S | — |

### 4.4 Home and discovery (HOME)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| HOME-01 | Home rows | Continue watching, Up next (series), favourite channels, recently added films/series, recently watched channels. | All | H | M | `LIB-*`, `added` field |
| HOME-02 | Content-language filter | Detect language/country tags in category names (for example `FR -`, `[EN]`, `AR:`) and keep only the household's chosen languages across the whole app. | All | H | M | Category naming convention (UNVERIFIED on this provider) |
| HOME-03 | Recently added | Global and per-category "new" rows from the `added` timestamp, plus a "NEW" badge for items under 7 days old. | All | H | M | Full lists, or `srv:cache` |
| HOME-04 | Top-rated rows | Rows sorted by `rating`, with junk/zero ratings filtered out. | All | M | M | Full lists, or `srv:cache` |
| HOME-05 | Genre rows | Rows built from the `genre` in film details, or from TMDB genres. | All | M | M | `api:get_vod_info` in bulk, or `srv:cache` |
| HOME-06 | Hero banner | Large backdrop of a continue-watching or featured title. | All | L | M | `api:get_vod_info` `backdrop_path` |
| HOME-07 | Surprise me | Random playable film matching filters (language, genre, minimum rating, under 2 h). | All | L | S | — |
| HOME-08 | "On now" events | Row of live programmes matching keywords (football, news) from the EPG. | All | M | L | `EPG-04` |
| HOME-09 | Editable home | Add, remove and reorder rows; pin any category as a row. | All | M | M | — |
| HOME-10 | Duplicate grouping | The same title in several categories or qualities appears once, with a version picker on the detail page. | All | M | L | `tmdb` field, `MOV-05` |
| HOME-11 | "Because you watched" | Local recommendations from the genres and cast of watched titles. | All | L | L | `srv:cache` or `ext:tmdb` |
| HOME-12 | **[MOONSHOT]** Collections and franchises | "All films in the series X", using TMDB collections and limited to titles that exist in the catalogue. | All | L | L | `ext:tmdb`, `srv:cache` |
| HOME-13 | **[MOONSHOT]** Year in review | Fun stats per profile: hours watched, top channels and genres. | All | L | M | `LIB-*` |

### 4.5 Live TV (LIVE)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| LIVE-01 | Channel browser | Categories, then a channel list with number, logo and now/next title. | All | H | M | `api:get_live_categories`, `api:get_live_streams&category_id`, `EPG-01` |
| LIVE-02 | Full-screen zapping | CH+/CH− (or Up/Down) in the player switches channel within the current category or favourites list. | All | H | M | `url:live` |
| LIVE-03 | Number entry | Type 1–4 digits; an overlay shows the target channel; it switches after ~1.5 s or on OK. | TV | H | S | `num` field |
| LIVE-04 | In-player channel list | OK opens a side list over the playing video, so you can browse and switch without leaving the player. | TV, PC | H | M | — |
| LIVE-05 | Previous channel | One key flips between the current and the previous channel. | All | H | S | — |
| LIVE-06 | Info banner | Channel name, number and logo; current programme with a progress bar; next programme; clock; catch-up badge. | All | H | S | `EPG-01` |
| LIVE-07 | Fast zap tuning | Reuse one player instance, start with low-latency settings, show the logo and a spinner instantly. Target: picture within 3 s (UNVERIFIED achievable). | All | H | M | — (no pre-buffering: 1 connection) |
| LIVE-08 | Auto-reconnect | On a stall or drop, re-request the original URL for a fresh token, with backoff and a "Reconnecting…" overlay. | All | H | M | `url:live` 302 behaviour |
| LIVE-09 | Favourite channel lists | Several named lists ("Sports", "News", "Kids"); zapping stays inside the active list. | All | H | M | `LIB-01` |
| LIVE-10 | Custom numbering | Give your own numbers to your list (1–99) so number entry matches habit. | All | M | M | `LIVE-09` |
| LIVE-11 | Live format choice | HLS (m3u8) or MPEG-TS per account or channel, with automatic fallback when one fails. | All | M | M | `allowed_output_formats`; `plat:` mpegts.js on PC/LG (UNVERIFIED on LG) |
| LIVE-12 | Quality grouping | Collapse "Channel SD/HD/FHD/4K/HEVC" into one entry, with a preferred-quality rule per device. | All | M | M | Name heuristics |
| LIVE-13 | Logo fallback | Generated initials tile when `stream_icon` is missing or broken. | All | M | S | — |
| LIVE-14 | Zap history | List of the last 20 channels watched. | All | M | S | — |
| LIVE-15 | Start on last channel | Optional: launching the app resumes the last channel, like a normal TV. | TV | M | S | — |
| LIVE-16 | Live preview while browsing | The focused channel plays in a small window inside the channel list. It uses the single connection, so moving focus works like zapping. | TV, PC | M | M | `max_connections` |
| LIVE-17 | Dead-channel detection | Remember failures per channel; badge or auto-hide channels that fail again and again. | All | M | M | Local stats (or `srv:cache`) |
| LIVE-18 | Radio mode | Audio-only channels get a now-playing card and a dimmed screen. | All | L | S | — |
| LIVE-19 | Programme reminders | "Remind me" or "switch me when X starts" (in-app). | All | M | M | `EPG-01`/`EPG-02` |
| LIVE-20 | Pause live | Pause and resume a few minutes behind live, using the player buffer or catch-up. | ATV, PC | M | L | `plat:` Media3 buffer; `CU-01` |
| LIVE-21 | **[MOONSHOT]** Multiview | 2–4 channels on one screen. Each stream needs its own connection, so this works only with several accounts. Decoding several streams on TVs is UNVERIFIED. | TV, PC | L | XL | Several active accounts |
| LIVE-22 | **[MOONSHOT] [DECIDE]** Personal DVR | Record a live programme on the home server. | TV | L | XL | `srv:` + storage; conflicts with "the relay stores nothing" |
| LIVE-23 | Event/PPV handling | Hide empty event channels outside their event time. | All | L | M | Name heuristics, EPG |
| LIVE-24 | **[MOONSHOT]** Best-source picker | When a channel exists several times, measure which variant starts fastest and stalls least, and use that one by default. | All | M | L | `LIVE-12`, `LIVE-17` |

### 4.6 EPG / TV guide (EPG)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| EPG-01 | Now/next | Fetch the short EPG lazily, only for visible channels; cache it for a few minutes; decode base64 titles (UNVERIFIED encoding on this provider). | All | H | M | `api:get_short_epg` (UNVERIFIED on this provider) |
| EPG-02 | Grid guide | Channels × time grid, D-pad friendly, jump ±1 day, "now" line. | All | M | L | `api:get_simple_data_table` or `srv:epg` |
| EPG-03 | Programme details | Description, times, genre, with actions Watch / Remind / Watch from start. | All | M | S | `EPG-01`/`EPG-02`, `CU-03` |
| EPG-04 | Server EPG ingestion | Nightly download of the full XMLTV, split into small per-channel, per-day JSON files. | TV, iPh | M | L | `srv:epg`, `api:xmltv.php` |
| EPG-05 | External XMLTV source | A user-supplied XMLTV URL, matched by `epg_channel_id`, with manual re-mapping. | All | L | M | `srv:epg` recommended |
| EPG-06 | Time offset | Automatic from the server timezone, with a manual ±hours override. | All | M | S | `api:user_info` (`server_info.timezone`) |
| EPG-07 | Programme search | "When is the match?" across the next 7 days. | All | M | M | `srv:epg` |

### 4.7 Catch-up (CU)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| CU-01 | Catch-up badges | Show which channels have an archive, and for how many days. | All | M | S | `tv_archive`, `tv_archive_duration` fields (UNVERIFIED on this provider) |
| CU-02 | Watch past programmes | Pick a past programme in the guide and play it. | All | M | M | `url:timeshift`, `EPG-02` |
| CU-03 | Start over | Restart the current programme from its beginning. | All | M | M | `url:timeshift` |
| CU-04 | Seek inside catch-up | Seeking re-requests the timeshift URL with a new start time. | All | M | M | `url:timeshift` |
| CU-05 | Catch-up on the iPhone | Timeshift streams are `.ts`, so the iPhone needs an HLS variant (UNVERIFIED that one exists) or the relay. | iPh | M | M | `srv:relay` |

### 4.8 Movies (MOV)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| MOV-01 | Category browser | Categories and a poster grid, loaded per category. A TV never downloads the full 24 MB list. | All | H | M | `api:get_vod_categories`, `api:get_vod_streams&category_id` |
| MOV-02 | Film detail page | Poster, backdrop, year, duration, genre, rating, plot, cast, director; Play / Resume / Start over; Favourite; Trailer. | All | H | M | `api:get_vod_info` |
| MOV-03 | Sort and filter | Sort by recently added, A–Z, rating, year. Filter by genre, year, minimum rating, language, and "plays on this device". | All | H | M | Category list (+ `srv:cache` for the whole catalogue) |
| MOV-04 | Playability badge | Per-device warning such as "MKV: needs the relay or VLC on iPhone", "HEVC" or "AC3 audio", based on the container and codec data. | iPh, PC, LG | H | S | `container_extension`, `api:get_vod_info` video/audio fields (UNVERIFIED) |
| MOV-05 | Clean titles | Strip language prefixes, quality tags and years from displayed names; keep the raw name on the detail page. | All | H | M | Heuristics |
| MOV-06 | Smaller posters | Rewrite TMDB image URLs to a smaller size (for example `w185` for grids, `w780` for backdrops) per device. | All | H | S | TMDB image URL pattern |
| MOV-07 | Trailer | Play the trailer referenced in the film details. | All | M | M | `api:get_vod_info` `youtube_trailer`; `plat:` YouTube embed on the webOS browser (UNVERIFIED) |
| MOV-08 | Version picker | Choose between 4K / FHD / original-language-with-subtitles / multi-audio versions of the same TMDB id. | All | M | M | `tmdb` field, `HOME-10` |
| MOV-09 | Watch later | A watchlist, separate from favourites. | All | M | S | `LIB-*` |
| MOV-10 | Watched state | Progress bars and "watched" ticks on posters. | All | H | S | `LIB-02` |
| MOV-11 | Cast browsing | Select an actor to see their other films in this catalogue. | All | L | L | `srv:cache` (bulk details) or `ext:tmdb` |
| MOV-12 | Similar titles | TMDB recommendations, filtered to what exists in the catalogue. | All | L | L | `ext:tmdb`, `srv:cache` |
| MOV-13 | **[MOONSHOT] [DECIDE]** Download for offline | Save a film on the ATV or laptop before a trip. Safari on the iPhone can't do it. | ATV, PC | L | XL | Storage; provider terms |

### 4.9 Series (SER)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SER-01 | Series browser | Categories and a poster grid, loaded per category. | All | H | M | `api:get_series_categories`, `api:get_series&category_id` |
| SER-02 | Series detail page | Season tabs and an episode list (thumbnail, title, duration, plot, watched state). | All | H | M | `api:get_series_info` |
| SER-03 | Continue series | One button, "Play S02E05" or "Resume S02E04 at 12:30", on the detail page and on Home. | All | H | M | `LIB-02` |
| SER-04 | Autoplay next episode | Countdown card at the credits with Play now / Cancel. | All | H | M | — |
| SER-05 | "Still watching?" | After N autoplayed episodes or X hours, pause and ask. | All | M | S | `SER-04` |
| SER-06 | Mark watched | Mark an episode, season or whole series as watched or unwatched. | All | M | S | `LIB-*` |
| SER-07 | Skip intro (learned) | Per series, remember where the user skipped to on the first episode, then offer a "Skip intro" button in that window. | All | M | M | — |
| SER-08 | **[MOONSHOT]** Automatic intro/credits detection | The server compares audio fingerprints across a season's episodes to find intros and credits. | All | L | XL | `srv:` compute |
| SER-09 | New episodes | Detect new episodes of followed series nightly; "New episode" badge and row. | All | M | L | `srv:cache` |
| SER-10 | Just-in-time next episode | Prefetch the next episode's metadata (not the stream: only one connection) and request its URL at play time. | All | H | S | `api:get_series_info` |
| SER-11 | Series variants | Group the same series listed under several language categories. | All | L | M | Heuristics, `tmdb` field |

### 4.10 Search (SRCH)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SRCH-01 | Unified search | One search across channels, films and series, with grouped results. | All | H | L | Full catalogues, or the `srv:cache` index |
| SRCH-02 | Forgiving matching | Ignores accents, case, punctuation, prefixes and quality tags; tolerates small typos ("amelie" finds "Amélie"). | All | H | M | `MOV-05` |
| SRCH-03 | Server search index | Compact index built nightly; TVs query the server and get small responses. | TV | H | L | `srv:cache` |
| SRCH-04 | On-device index | Compressed index stored on the device (IndexedDB on the web, SQLite on ATV), refreshed in the background. Works without the server. | All | M | L | `plat:` storage quota (UNVERIFIED on webOS) |
| SRCH-05 | Remote-optimised input | Letter grid with predictions; results update after each letter; T9-style entry on the number keys. | TV | M | M | — |
| SRCH-06 | Voice search | Microphone on the ATV remote. iPhone keyboard dictation works for free. | ATV, iPh | M | M | `NAV-10` |
| SRCH-07 | Recent searches | The last 10 queries, per profile. | All | M | S | — |
| SRCH-08 | Search filters | Type, language, year, "plays on this device". | All | M | M | `MOV-04` |
| SRCH-09 | Search by person | Find titles by actor or director. | All | L | L | `srv:cache` (bulk details; provider rate limits UNVERIFIED) |
| SRCH-10 | Arabic-aware matching | Treat alef/hamza variants as the same letter; ignore diacritics and tatweel. | All | M | S | — |
| SRCH-11 | **[MOONSHOT]** Natural-language search | "French comedies from the 90s rated over 7", turned into filters by a local model on the server. | All | L | XL | `srv:` compute |

### 4.11 Library: favourites, history, resume (LIB)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| LIB-01 | Favourites | One key (Red, or long-press) adds or removes a channel, film or series. | All | H | S | — |
| LIB-02 | Resume points | Save the position every ~10 s, on pause and on exit; offer "Resume from 42:10 / Start over". | All | H | M | — |
| LIB-03 | Continue watching | Row with progress bars; an item leaves the row once ~95 % is watched, or on request. | All | H | S | `LIB-02` |
| LIB-04 | Watch history | Chronological list; remove an item; clear all; pause history (incognito). | All | M | S | — |
| LIB-05 | Account-independent identity | Identify items by provider host + type + stream id (falling back to TMDB id or clean name), so the library survives replacing a 24 h account. | All | H | M | UNVERIFIED: stream ids are the same across accounts on the same panel |
| LIB-06 | Orphan rescue | When a favourite disappears from the catalogue, show it greyed out with "find it again" (by TMDB id or name). | All | M | M | `LIB-05` |
| LIB-07 | Lists and ordering | Reorder favourites; group them into folders. | All | M | M | — |
| LIB-08 | Export / import | JSON backup of the library and settings. | All | M | S | — |
| LIB-09 | Per-profile library | Each profile has its own favourites, history and resume points. | All | M | M | `PAR-01` |

### 4.12 Player (PLY)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| PLY-01 | Unified player controls | Play/pause, seek bar with elapsed and remaining time, ±10 s/±30 s, title; the same layout on every device; controls hide automatically. | All | H | L | — |
| PLY-02 | Native Android TV player | Media3/ExoPlayer for MKV, AVI, HEVC, AC3/EAC3, TS and embedded subtitles. | ATV | H | L | `plat:` native plugin + Media3 |
| PLY-03 | Web playback engine | Native HLS on Safari and webOS, hls.js on PC, mpegts.js for live TS on PC; chosen per device. | LG, iPh, PC | H | M | `plat:` MSE (ManagedMediaSource on iPhone UNVERIFIED) |
| PLY-04 | Audio tracks | Choose the audio language and remember the choice. | All | H | M | `plat:` HTML audio track API is limited (UNVERIFIED on webOS); hls.js and Media3 support it |
| PLY-05 | Embedded subtitles | Choose a subtitle track (HLS WebVTT; MKV text subtitles on ATV). | All | H | M | `plat:` |
| PLY-06 | Preferred languages | Automatically pick audio and subtitles from household preferences (for example French audio, Arabic subtitles), per profile. | All | H | S | `PLY-04`, `PLY-05` |
| PLY-07 | External subtitles | Load SRT/VTT from a file or URL, or search OpenSubtitles; convert SRT to VTT. | All | M | L | `ext:opensubtitles` (owner's key); `srv:` optional |
| PLY-08 | Subtitle style and sync | Size, colour, background, position; timing offset in 0.1 s steps. | All | M | M | — |
| PLY-09 | Aspect and zoom | Fit, fill, 16:9, 4:3, stretch, zoom. | All | M | S | — |
| PLY-10 | Playback speed | 0.5× to 2× for films and series. | All | L | S | — |
| PLY-11 | Sleep timer | 15/30/60/90 min, or end of episode/film; fade out, stop and release the connection. | All | M | S | `PLY-27` |
| PLY-12 | Picture-in-picture | Safari PiP on the iPhone, browser PiP on PC, Android PiP on ATV (UNVERIFIED on CHiQ). | iPh, PC, ATV | M | M | `plat:` |
| PLY-13 | Open in an external player | Android intent to VLC / MX Player / Just Player; "Open in VLC" on the iPhone via VLC's URL scheme (a cheap way to play MKV without the relay); "Copy stream URL" on PC. | ATV, iPh, PC | H | S | `plat:` VLC installed; the URL contains credentials (`SEC-04`) |
| PLY-14 | Stall and token recovery | On an error or stall, re-request the original URL (fresh token) and seek back to the last position. Redirected URLs are never cached. | All | H | M | 302 token behaviour |
| PLY-15 | Stats overlay | Resolution, codec, bitrate, buffer, dropped frames, and whether playback is direct or via the relay. | All | M | S | — |
| PLY-16 | AirPlay / Cast | AirPlay from iPhone Safari (built in). Chromecast from Chrome on PC to the Google TV (UNVERIFIED: Chromecast built in on CHiQ; Cast may need HTTPS). | iPh, PC | M | M | `plat:` |
| PLY-17 | Audio passthrough | Send AC3/EAC3/DTS untouched to a soundbar or AV receiver. | ATV | M | M | `plat:` Media3, HDMI |
| PLY-18 | Frame-rate matching / HDR | Switch the TV refresh rate to match the content. | ATV | L | L | `plat:` Android display modes |
| PLY-19 | Decoder fallback | Switch between hardware and software decoding for problem streams. | ATV | M | S | Media3 |
| PLY-20 | Buffer profiles | "Fast start" or "stable" buffering, per device or network. | All | M | S | — |
| PLY-21 | Now-playing info | Title and artwork on the iOS lock screen / Control Center and in Android TV's now-playing card. | iPh, ATV | L | M | `plat:` Media Session (secure-context requirement UNVERIFIED) |
| PLY-22 | Background audio | Keep audio playing when the iPhone screen locks (for example, listening to a match). | iPh | L | M | `plat:` iOS web limits (UNVERIFIED) |
| PLY-23 | Volume levelling / dialogue boost | Compressor that tames loud ads and lifts quiet dialogue. | All | L | M | `plat:` Web Audio / Media3 audio processor |
| PLY-24 | Chapters | Navigate MKV chapters. | ATV | L | M | Media3 |
| PLY-25 | **[MOONSHOT]** Seek thumbnails | Server-generated preview images on the seek bar. | All | L | XL | `srv:relay` |
| PLY-26 | **[MOONSHOT]** AI subtitles | The server generates or translates subtitles with speech-to-text when none exist in the wanted language. | All | L | XL | `srv:` compute (real-time on CPU UNVERIFIED) |
| PLY-27 | Release the connection | Stop the stream when the app is hidden, the TV turns off, or after N hours without input on live, which frees the single connection for other devices. | All | H | S | `plat:` lifecycle/visibility events |

### 4.13 Profiles and parental controls (PAR)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| PAR-01 | Profiles | Owner, Family, Kids, Guest, each with an avatar and its own library and settings; optional profile picker at launch. | All | M | L | — |
| PAR-02 | Adult content lock | Detect adult categories by keyword (plus manual flags); hide them from Home and search; open only with the PIN. | All | H | M | Heuristics |
| PAR-03 | Settings and accounts PIN | Protect accounts, credentials and parental settings with a PIN. | All | H | S | — |
| PAR-04 | Kids profile | Allow-list of categories and channels, a kids-style home, no search outside the allow-list. | All | H | M | `PAR-01` |
| PAR-05 | Guest mode | No history, no access to accounts or settings, optionally Live only; returns to the owner's profile afterwards. | TV | M | M | `PAR-01` |
| PAR-06 | Unlock window | A PIN unlock lasts X minutes or until the app closes. | All | M | S | — |
| PAR-07 | Screen time and bedtime | Daily limit and allowed hours for the Kids profile. | TV | L | M | `PAR-04` |
| PAR-08 | Age-rating filter | Hide films above an age rating (from TMDB; Xtream rarely provides one). | All | L | L | `ext:tmdb` (coverage UNVERIFIED) |
| PAR-09 | PIN reset | Reset by re-entering an account password, or from the home server's admin page. | All | M | S | `SRV-10` optional |
| PAR-10 | Lock a single item | Lock any one channel or title. | All | M | S | — |

### 4.14 Personalisation (PERS)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| PERS-01 | Hide categories | Per type and persistent, plus a bulk "hide everything except languages X and Y". | All | H | S | `HOME-02` |
| PERS-02 | Reorder categories | Pin categories and reorder them. | All | M | M | — |
| PERS-03 | Hide by keyword | Hide categories or channels whose names contain given words (for example "24/7", "PPV"). | All | M | S | — |
| PERS-04 | Rename | Local nicknames for categories and channels. | All | L | S | — |
| PERS-05 | Start screen | Home, Live (last channel), Movies or Search. | All | M | S | — |
| PERS-06 | Themes | Dark (default), true black, high contrast; accent colour. | All | L | S | — |
| PERS-07 | Layout density | Poster size; grid or list for channels. | All | L | S | — |
| PERS-08 | Custom logos | Pick a replacement logo for a channel. | All | L | S | — |
| PERS-09 | Clean-titles toggle | Show the raw provider names or the cleaned names. | All | M | S | `MOV-05` |
| PERS-10 | Idle screensaver | Slow backdrops and a clock after inactivity in the menus, to protect OLED screens. | TV | L | S | — |

### 4.15 Multi-device sync (SYNC)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SYNC-01 | Library sync | Favourites, history and resume points synced through the home server. Works offline first and merges later. | All | H | L | `srv:sync` |
| SYNC-02 | Account sync | Add an account on the iPhone and it appears on the TVs; replaced credentials spread to every device. | All | H | M | `srv:sync`, `SEC-*` |
| SYNC-03 | Settings sync | Hidden categories, order, languages, PINs (stored hashed). | All | M | M | `srv:sync` |
| SYNC-04 | Continue on this device | Opening another device offers "Continue Film X from 34:12 (Living-room TV)". | All | H | M | `srv:sync` |
| SYNC-05 | Who is watching | Live list of household devices currently playing, per account. | All | H | M | `srv:sync` |
| SYNC-06 | Take over | "Stop on Living-room TV and play here": the server tells the other app to stop, then this one starts, within the one-connection limit. | All | H | M | `srv:sync` (push / WebSocket) |
| SYNC-07 | Send to TV | Pick something on the iPhone and it starts on the chosen TV. | TV + iPh | M | L | `srv:sync` |
| SYNC-08 | Device management | Name devices, see when each was last seen, revoke a device. | All | M | S | `srv:sync` |
| SYNC-09 | Serverless fallback | Move the library and accounts between devices with a QR code or a backup file. | All | L | S | `LIB-08` |
| SYNC-10 | Conflict rules | Per item, last write wins by timestamp; resume = latest timestamp; favourites = union with deletion markers. | All | H | M | `srv:sync` (design detail) |
| SYNC-11 | **[MOONSHOT]** Watch together | Synchronised playback on two devices (for example with family in another home). Each device needs its own connection/account. | All | L | XL | `srv:sync` |

### 4.16 Performance and caching (PERF)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| PERF-01 | Load per category | Fetch only the category being opened; never the full 24 MB list on a TV. | All | H | S | `category_id` parameter |
| PERF-02 | Local catalogue cache | Cache with a TTL that shows stored data at once and refreshes it in the background (IndexedDB / SQLite), so reopening is instant. | All | H | M | `plat:` storage |
| PERF-03 | Virtualised lists | Render only the visible rows and tiles (thousands of channels and posters). | All | H | M | — |
| PERF-04 | Image pipeline | Lazy loading, small sizes, placeholders, limited parallel downloads, memory caps. | All | H | S | `MOV-06` |
| PERF-05 | Background parsing | Parse large JSON in a Web Worker / background thread so the UI never freezes. | All | H | M | `plat:` Workers on webOS (version UNVERIFIED) |
| PERF-06 | Nightly server pre-cache | Fetch, normalise, split per category and compress; TVs download small ready-made files. | TV | H | L | `srv:cache` |
| PERF-07 | Delta updates | Download only items added since the last sync (by `added`). | All | M | M | `srv:cache` |
| PERF-08 | Image proxy | The server resizes and caches posters and logos as WebP, and works around broken or slow logo hosts. | TV | M | M | `srv:cache` |
| PERF-09 | Request throttling | Limit parallel provider calls and back off on errors, so we never look like abuse. | All | H | S | — |
| PERF-10 | Prefetch on focus | Prefetch film details when a poster stays focused for more than 0.5 s. | All | M | S | `api:get_vod_info` |
| PERF-11 | Low-end mode | No blur, backdrops or animations; switched on automatically on slow devices. | TV | M | S | — |
| PERF-12 | Performance budgets | Targets such as: cold start to usable Home ≤ 3 s with a cache; focus move ≤ 100 ms; zap ≤ 3 s (feasibility UNVERIFIED). | All | H | S | — (non-functional requirement) |
| PERF-13 | Offline browsing | Catalogue and library stay browsable without internet, with a clear "no connection" message on Play. | All | M | S | `PERF-02` |

### 4.17 Settings (SET)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SET-01 | Playback settings | Live format, buffer profile, autoplay next, default languages, decoder (ATV). | All | H | S | — |
| SET-02 | Display settings | UI language, theme, text size, 12/24 h clock, EPG offset. | All | M | S | — |
| SET-03 | Home server settings | Server address; switch sync / relay / cache on or off; "Test" button. | All | M | S | `srv:*` |
| SET-04 | Data and privacy | Clear cache or history, export/import, reset the app. | All | M | S | — |
| SET-05 | About and legal | Version, open-source licences, disclaimer: "neutral player; you are responsible for the content of your account". | All | H | S | — |
| SET-06 | App updates | Check the home server for a newer APK / IPK / web build and offer to install it. | TV | M | M | `srv:host`; `plat:` Android install permission |
| SET-07 | Advanced settings | Log level, User-Agent (ATV), developer stats. | All | L | S | — |
| SET-08 | What's new | Short changelog shown after an update. | All | L | S | — |

### 4.18 Diagnostics (DIAG)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| DIAG-01 | Account status | Status, expiry date and countdown, trial flag, active/max connections, allowed formats, creation date, server timezone and time. | All | H | S | `api:user_info` |
| DIAG-02 | Connection test | API reachable, login OK, latency; a stream URL redirects (302) and the first bytes arrive; repeated for each alternative host. | All | H | M | `api:user_info`, `url:*` |
| DIAG-03 | Clear error messages | Turn failures into plain words plus an action: expired, disabled, wrong password, connection limit reached, provider down (Cloudflare 52x), no internet/DNS, mixed content, unsupported format. | All | H | M | UNVERIFIED: exact responses for "limit reached" |
| DIAG-04 | Speed test | Measure download speed from the provider (range request on a film) against typical bitrates. Warns that it uses the single connection. | All | M | M | Range requests (206) |
| DIAG-05 | Device capability report | What this device can decode (HLS, TS, MKV, HEVC, AC3), using the browser's format checks or Media3. | All | M | S | `plat:` |
| DIAG-06 | Network path | Direct or via relay; LAN, Tailscale or internet. | All | M | S | `srv:*` |
| DIAG-07 | Logs and reports | Local log viewer; send a report with credentials removed to the home server. | All | M | M | `srv:*`, `SEC-02` |
| DIAG-08 | Provider uptime history | The server checks the API every N minutes and charts outages. | Owner | M | M | `srv:*` |
| DIAG-09 | Server self-test | Container health, ffmpeg + Quick Sync available, disk space, cache age. | Owner | M | S | `srv:*` |

### 4.19 Accessibility (A11Y)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| A11Y-01 | Readable from the couch | Minimum font sizes, a strong focus ring, safe margins for TV overscan. | TV | H | S | — |
| A11Y-02 | Text size | Three text sizes. | All | M | S | — |
| A11Y-03 | Screen readers | Labels for VoiceOver (iPhone), TalkBack (ATV) and LG's Audio Guidance (API UNVERIFIED). | All | M | M | `plat:` |
| A11Y-04 | Reduced motion | Follow the system setting, or switch it on in the app. | All | L | S | `plat:` |
| A11Y-05 | Colour-blind-safe status | Use icons and text, not just red/green. | All | L | S | — |
| A11Y-06 | Simple mode | For less technical relatives: big tiles, with only Live, Favourites and Continue watching. | TV | M | M | `PAR-01` |
| A11Y-07 | Audio description / SDH | Label and prefer these tracks when the stream has them. | All | L | S | `PLY-04`, `PLY-05` |

### 4.20 Languages and RTL (I18N)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| I18N-01 | String catalogue | All UI text in translation files from day one; English first. | All | H | S | — |
| I18N-02 | French | Full French translation. | All | H | S | `I18N-01` |
| I18N-03 | Arabic + RTL | Mirrored layout, with D-pad left/right meaning mirrored in the focus engine. | All | M | L | `NAV-01` |
| I18N-04 | Locale formatting | Dates, times and durations through the browser's `Intl` API, with a fallback if old webOS lacks it (UNVERIFIED). | All | M | S | `plat:` |
| I18N-05 | Mixed-direction titles | Arabic titles display correctly in an English UI, and the reverse. | All | M | S | — |
| I18N-06 | Bundled fonts | Ship fonts covering Latin and Arabic, since TV system fonts may lack Arabic. | TV | M | S | — |

### 4.21 Notifications (NOTIF)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| NOTIF-01 | In-app expiry alert | Banner at launch and while browsing when less than X hours remain, with a "Replace account" action. | All | H | S | `api:user_info` |
| NOTIF-02 | **[DECIDE]** Phone alerts from the server | Expiry, provider down and new episodes pushed to the owner's phone through a self-hosted push service (e.g. ntfy) or a Telegram bot. | iPh | M | M | `srv:*`; external channel to choose |
| NOTIF-03 | New-episode alerts | For followed series. | All | M | M | `SER-09` |
| NOTIF-04 | Programme reminders | In-app toast: "The match starts in 5 min — Watch". | All | M | M | `LIVE-19` |
| NOTIF-05 | Android TV "Watch Next" | Continue-watching items on the Google TV home screen. | ATV | M | M | `plat:` Watch Next API (UNVERIFIED on the CHiQ launcher) |
| NOTIF-06 | Web Push to the iPhone | Only possible in an HTTPS home-screen app (iOS 16.4+), so only with `SRV-12`. | iPh | L | M | `SRV-12` |

### 4.22 Home server extras (SRV)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SRV-01 | Web hosting | Serve the web build over plain HTTP on the LAN and Tailscale, from one small LXC container. | iPh, LG, PC | H | M | Proxmox LXC, Tailscale |
| SRV-02 | Remux relay | MKV/AVI → HLS by copying the streams (no re-encoding) when the codecs are compatible. Stores nothing. | iPh, PC, LG | H | L | ffmpeg |
| SRV-03 | Transcode relay | HEVC → H.264 and AC3/EAC3/DTS → AAC with Quick Sync, only when needed. | iPh, PC, LG | H | L | ffmpeg, iGPU passthrough to the LXC |
| SRV-04 | Seekable relay | Seeking works through the relay (ffmpeg restarts at the new offset; range requests on the source). | iPh, PC | H | L | `SRV-02` |
| SRV-05 | Single-connection guard | At most one upstream stream per account; a new session ends the old one. | All | H | S | `max_connections` |
| SRV-06 | Mobile-data profile | Transcode to a lower bitrate (e.g. 720p at ~2–3 Mbps) for the iPhone away from home. | iPh | M | M | `SRV-03`; home upload bandwidth (UNVERIFIED) |
| SRV-07 | Catalogue cache and index | Nightly fetch per account; normalised, split, compressed and searchable. Backs `PERF-06` and `SRCH-03`. | All | H | L | — |
| SRV-08 | EPG service | XMLTV ingestion and per-channel slices. Backs `EPG-04`. | All | M | L | `api:xmltv.php` |
| SRV-09 | Sync service | Accounts, library, settings and presence. Backs `SYNC-*`. | All | H | L | — |
| SRV-10 | Admin page | Status, cache age, relay sessions, account health, logs, disk usage. | Owner | M | M | — |
| SRV-11 | Credential vault | Optional: credentials stored encrypted on the server and handed to devices after pairing. | All | M | M | `SEC-*` |
| SRV-12 | **[DECIDE]** HTTPS mode | Serve the app over Tailscale HTTPS and proxy every API call and stream through the server. This unlocks service workers, Web Push and WebCrypto, but every stream then uses the home connection. | iPh, PC | M | L | Tailscale HTTPS certificates, `SRV-02` |
| SRV-13 | App distribution | Host the latest APK/IPK with a QR download page and an adb install helper. | TV | M | S | — |
| SRV-14 | LG Developer Mode keep-alive | Remind the owner to renew, or renew automatically, the LG Developer Mode session, which expires (duration UNVERIFIED). | LG | M | S | LG developer account |
| SRV-15 | Backups | The sync database is backed up (Proxmox backup / ZFS snapshot) and restoring it has been tested. | Owner | M | S | Proxmox |
| SRV-16 | API caching proxy | Cache provider API responses; fewer calls and one outgoing IP. | All | M | M | — |
| SRV-17 | **[MOONSHOT]** Own-media source | Offer the owner's own files (home videos) as another source type. | All | L | L | Pluggable source layer |
| SRV-18 | **[MOONSHOT]** Home automation hooks | For example, dim the lights when a film starts. Needs a home-automation system; none is mentioned in the context. | TV | L | M | UNVERIFIED: no home automation known |

### 4.23 Security and privacy (SEC)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| SEC-01 | No third-party telemetry | No analytics or crash-reporting services; logs stay on the devices or the home server. | All | H | S | — |
| SEC-02 | Credential redaction | USER/PASS masked in the UI, logs, error reports and diagnostics, including inside stream URLs. | All | H | S | — |
| SEC-03 | Private server only | The server is reachable only on the LAN and Tailscale, never port-forwarded; the sync API requires a device token. | All | H | S | Tailscale |
| SEC-04 | Share warnings | Any feature that exposes a stream URL (copy, external player) warns that it contains the password. | All | H | S | — |
| SEC-05 | No runtime CDNs | Fonts and libraries are bundled, so the app works offline and leaks nothing to third parties. | All | M | S | — |
| SEC-06 | App lock | Optional PIN to open the app on a shared phone or laptop. | iPh, PC | L | S | — |
| SEC-07 | Third-party keys on the server | TMDB/OpenSubtitles keys stay on the server when it exists. | All | M | S | `srv:*` |

### 4.24 Distribution and platforms (DIST)
| ID | Feature | Description | Devices | Value | Effort | Dependencies |
|---|---|---|---|---|---|---|
| DIST-01 | Android TV APK | Launcher banner, TV-only manifest, sideloaded with adb. | ATV | H | M | `plat:` Android TV launcher |
| DIST-02 | LG packaged app | Browser bookmark first; optional `.ipk` via Developer Mode for better key handling and performance. | LG | M | L | `plat:` webOS SDK, `SRV-14` |
| DIST-03 | iPhone home-screen app | Icon, splash screen, standalone display, safe areas around the notch. | iPh | H | S | `plat:` iOS web app meta tags |
| DIST-04 | Android phone/tablet | The same APK with a touch layout (a free bonus device). | Android phone | L | M | `PLY-02` |
| DIST-05 | Future targets | Keep the architecture open for Fire TV, Samsung Tizen and Apple TV. No work now. | — | L | XL | Pluggable platform layer |

---

## 5. Considered and rejected or parked

| Idea | Decision | Why |
|---|---|---|
| Built-in demo channels, default playlists, a default server or logos | **Rejected** | Breaks the content-free principle that keeps the app a neutral player. |
| Automatically creating or rotating trial accounts with providers | **Rejected** | Abuses provider trials and their terms. We only *remind* and make replacement fast. |
| Sharing accounts outside the household | **Rejected** | Out of scope; provider terms. |
| Exposing the server to the internet (port forwarding, public HTTPS) | **Rejected** | Security. Tailscale covers remote access. |
| Third-party analytics or crash-reporting services | **Rejected** | Privacy; we use the home server's logs instead. |
| Pre-buffering neighbouring channels for instant zapping | **Rejected (technical)** | `max_connections` = 1. |
| Native iOS app | **Parked** | No Mac. A cloud macOS build plus sideloading might work (UNVERIFIED) but isn't worth it now. |
| Desktop wrapper (Electron/Tauri) | **Rejected** | The browser is enough on laptops. |
| Personal DVR (`LIVE-22`), offline downloads (`MOV-13`) | **Parked [DECIDE]** | Legal/provider-terms questions, storage, and they conflict with "the relay stores nothing". |
| Scraping provider panels or websites for extra data | **Rejected** | Fragile and against provider terms. Enrichment, if any, comes from TMDB with the owner's own key. |

---

## 6. Signals for the prioritisation session (not decisions)

### 6.1 Feature count by area
| Area | Features | Value H | Value M | Value L |
|---|---|---|---|---|
| Onboarding (ONB) | 9 | 6 | 3 | 0 |
| Accounts and sources (ACC) | 15 | 6 | 4 | 5 |
| Navigation and remote input (NAV) | 12 | 3 | 7 | 2 |
| Home and discovery (HOME) | 13 | 3 | 5 | 5 |
| Live TV (LIVE) | 24 | 9 | 11 | 4 |
| EPG / TV guide (EPG) | 7 | 1 | 5 | 1 |
| Catch-up (CU) | 5 | 0 | 5 | 0 |
| Movies (MOV) | 13 | 7 | 3 | 3 |
| Series (SER) | 11 | 5 | 4 | 2 |
| Search (SRCH) | 11 | 3 | 6 | 2 |
| Library (LIB) | 9 | 4 | 5 | 0 |
| Player (PLY) | 27 | 9 | 10 | 8 |
| Profiles and parental controls (PAR) | 10 | 3 | 5 | 2 |
| Personalisation (PERS) | 10 | 1 | 4 | 5 |
| Multi-device sync (SYNC) | 11 | 6 | 3 | 2 |
| Performance and caching (PERF) | 13 | 8 | 5 | 0 |
| Settings (SET) | 8 | 2 | 4 | 2 |
| Diagnostics (DIAG) | 9 | 3 | 6 | 0 |
| Accessibility (A11Y) | 7 | 1 | 3 | 3 |
| Languages and RTL (I18N) | 6 | 2 | 4 | 0 |
| Notifications (NOTIF) | 6 | 1 | 4 | 1 |
| Home server extras (SRV) | 18 | 7 | 9 | 2 |
| Security and privacy (SEC) | 7 | 4 | 2 | 1 |
| Distribution and platforms (DIST) | 5 | 2 | 1 | 2 |
| **Total** | **266** | **96** | **118** | **52** |

### 6.2 The owner's planned V1 (from `00-context.md`), mapped to IDs
| Planned V1 item | Feature IDs |
|---|---|
| Login with several saved accounts | `ONB-01`, `ONB-02`, `ONB-03`, `ONB-06`, `ACC-01`–`ACC-05` |
| Live TV | `LIVE-01`–`LIVE-06`, `LIVE-08`, `LIVE-09`, `EPG-01` (now/next only) |
| Movies | `MOV-01`–`MOV-06`, `MOV-10` |
| Series | `SER-01`–`SER-04`, `SER-10` |
| Search | `SRCH-01`, `SRCH-02`, plus **one of** `SRCH-03` (server) / `SRCH-04` (on-device), an architecture choice |
| Favourites and resume | `LIB-01`–`LIB-03`, `LIB-05` |
| Remote-friendly player | `PLY-01`–`PLY-06`, `PLY-14`, `PLY-27`, `NAV-01`, `NAV-02` |
| Enablers the list doesn't name but V1 needs | `PERF-01`–`PERF-05`, `PERF-09`, `DIAG-01`, `DIAG-03`, `I18N-01`, `SEC-01`, `SEC-02`, `SET-05`, `A11Y-01`, `DIST-01`, `DIST-03`, `SRV-01` |

**PO opinion for the session:** three items outside the stated V1 have very high value for little effort and deserve a debate: `HOME-02`/`PERS-01` (language filter + hiding categories: makes a 71k catalogue usable), `PLY-13` (Open in VLC: MKV on the iPhone without building the relay) and `ACC-04`/`NOTIF-01` (expiry countdown: 24 h accounts are daily life).

### 6.3 Quick wins (value H, effort S)
38 features. Most of them belong in any first release, whatever else gets chosen:

- **Accounts:** `ONB-01` content-free welcome, `ONB-02` login form, `ONB-03` Smart paste, `ONB-06` account check, `ACC-02` quick switch, `ACC-04` expiry countdown, `NOTIF-01` in-app expiry alert, `DIAG-01` account status.
- **Watching:** `LIVE-03` number entry, `LIVE-05` previous channel, `LIVE-06` info banner, `MOV-04` playability badge, `MOV-06` smaller posters, `MOV-10` watched state, `SER-10` just-in-time next episode, `LIB-01` favourites, `LIB-03` continue watching, `PLY-06` preferred languages, `PLY-13` open in an external player, `PLY-27` release the connection.
- **Control and polish:** `NAV-02` consistent Back key, `PAR-03` settings PIN, `PERS-01` hide categories, `SET-01` playback settings, `SET-05` about and legal, `A11Y-01` readable from the couch, `I18N-01` string catalogue, `I18N-02` French, `DIST-03` iPhone home-screen app.
- **Performance:** `PERF-01` load per category, `PERF-04` image pipeline, `PERF-09` request throttling, `PERF-12` performance budgets.
- **Security:** `SEC-01` no third-party telemetry, `SEC-02` credential redaction, `SEC-03` private server only, `SEC-04` share warnings; `SRV-05` single-connection guard (once the relay exists).

### 6.4 Big bets (value H, effort L or XL)
13 features. These are the expensive foundations; the architecture has to make them cheap to build and safe to change:

| ID | Feature | Effort | Why it's big |
|---|---|---|---|
| `NAV-01` | Spatial D-pad navigation | L | Everything on the TVs depends on it; RTL (`I18N-03`) changes it again. |
| `PLY-01` | Unified player controls | L | One UI over 3 playback engines (native HLS, hls.js/mpegts.js, Media3). |
| `PLY-02` | Native Android TV player | L | Native plugin plus a bridge to the web UI. |
| `SRCH-01` | Unified search | L | 71k + 8.5k + channels; must be fast on weak TVs. |
| `SRCH-03` | Server search index | L | Depends on `SRV-07`. |
| `ONB-05` | Log in on the TV with your phone | L | Pairing flow, needs the server. |
| `SYNC-01` / `SRV-09` | Library sync + sync service | L + L | Offline-first merge rules (`SYNC-10`), device tokens. |
| `PERF-06` / `SRV-07` | Nightly pre-cache + catalogue index | L + L | Per-account jobs, splitting, compression, deltas. |
| `SRV-02` / `SRV-03` / `SRV-04` | Remux, transcode, seekable relay | L × 3 | ffmpeg + Quick Sync in an LXC, seeking, single-connection guard. |

### 6.5 Features that need the home server
- **Need the server** (can't exist without it): `ONB-05`, `NAV-11`, `ACC-14`, `HOME-08`, `HOME-12`, `LIVE-22`, `EPG-04`, `EPG-07`, `CU-05`, `MOV-12`, `SER-08`, `SER-09`, `SRCH-03`, `SRCH-09`, `SRCH-11`, `PLY-25`, `PLY-26`, `SYNC-01`–`SYNC-08`, `SYNC-10`, `SYNC-11`, `PERF-06`–`PERF-08`, `SET-03`, `SET-06`, `DIAG-06`–`DIAG-09`, `NOTIF-02`, `NOTIF-03`, `NOTIF-06`, `SEC-07`, and all `SRV-*`.
- **Better with the server** (work without it, but slower or heavier on the device): `ONB-09`, `ACC-10`, `HOME-03`–`HOME-05`, `HOME-11`, `LIVE-17`, `EPG-02`, `EPG-05`, `MOV-03`, `MOV-11`, `SRCH-01`, `PLY-07`, `PAR-09`, `DIST-02`.
- **What this means:** the owner's planned V1 works **without the server**, with two exceptions: resuming on another device (`SYNC-04`) and fast whole-catalogue search on a weak TV (`SRCH-03`; the alternative is the on-device index `SRCH-04`). The iPhone and the LG browser still need `SRV-01` just to load the web app. This supports the rule "the TV apps work on their own; the server adds extras".

---

## 7. Open questions for the owner
1. **Content languages:** which languages does the household actually watch? This sets the default for `HOME-02` and `PLY-06`.
2. **Household:** who uses the TVs? Are there kids, and how old? Do we need profiles and parental controls in V1 or later?
3. **Guests:** how often do guests use the TVs? (Guest mode `PAR-05`.)
4. **Sound:** is there a soundbar or AV receiver on the CHiQ or the LG? (Passthrough `PLY-17`.)
5. **LG TV:** model, year and webOS version? This decides AirPlay, HEVC support, Developer Mode behaviour and browser capabilities.
6. **Credentials on the server:** may the home server store account credentials, encrypted, so all devices get them automatically (`SYNC-02`, `SRV-11`)?
7. **Phone alerts:** is a phone alert for expiring accounts wanted? Through which channel: self-hosted ntfy, a Telegram bot, or email (`NOTIF-02`)?
8. **DVR and downloads:** wanted at all, given the legal and provider-terms questions (`LIVE-22`, `MOV-13`)?
9. **Home upload speed:** what is it? It decides whether relaying films to the iPhone away from home is realistic (`SRV-02`, `SRV-06`).
10. **Third-party keys:** are you willing to create free TMDB and OpenSubtitles API keys for enrichment and subtitles (`MOV-11`, `MOV-12`, `PLY-07`)?
11. **Name:** is "FamilyTV" acceptable as the working name?

---

## 8. UNVERIFIED assumptions to test (handoff to the architect and QA)

| # | Assumption | How to check | Features affected |
|---|---|---|---|
| U1 | `user_info` includes `active_cons` | Inspect the API response | `ACC-06`, `DIAG-01`, J7 |
| U2 | `get_short_epg` works and its titles/descriptions are base64-encoded | One API call on a channel that has an `epg_channel_id` | `EPG-01`, `LIVE-06` |
| U3 | Live streams carry `tv_archive` / `tv_archive_duration`, and the timeshift URL format works | Inspect `get_live_streams`; play one timeshift URL | `CU-*` |
| U4 | Stream ids are identical across two accounts on the same panel | Compare `get_live_streams` from two trial accounts | `LIB-05`, `ACC-03` |
| U5 | What "connection limit reached" looks like (HTTP code/body), and how long a closed stream still counts | Start a second stream while one is playing; stop and retry | `DIAG-03`, `SYNC-06`, `SRV-05` |
| U6 | Category names carry language/country tags | Inspect the category lists | `HOME-02`, `PERS-01`, `MOV-05` |
| U7 | `get_vod_info` includes video/audio codec details | Inspect a few films (MP4 and MKV) | `MOV-04` |
| U8 | LG webOS browser: native HLS, MSE/mpegts.js, MKV, HEVC, AC3, Web Workers, IndexedDB quota, remote key codes (browser versus packaged app) | Small test page on the TV | `PLY-03`, `LIVE-11`, `PERF-05`, `SRCH-04`, `NAV-*` |
| U9 | iPhone Safari over HTTP: ManagedMediaSource, Media Session, PiP and background audio in standalone mode, opening VLC from a home-screen app | Test page on the iPhone over Tailscale | `PLY-03`, `PLY-12`, `PLY-13`, `PLY-21`, `PLY-22` |
| U10 | CHiQ: Android PiP, built-in Chromecast, Watch Next row, voice search | Test APK + settings check | `PLY-12`, `PLY-16`, `NOTIF-05`, `NAV-10` |
| U11 | LG TV: AirPlay 2 support; Developer Mode session duration | Check the TV menus and the Developer Mode app | `PLY-16`, `SRV-14`, `DIST-02` |
| U12 | Home upload bandwidth is enough to relay one stream to the iPhone | Speed test from outside the home | `SRV-02`, `SRV-06` |
| U13 | Zapping in under 3 s and a cold start in under 3 s are achievable on the TVs | Measure with the first prototype | `LIVE-07`, `PERF-12` |
