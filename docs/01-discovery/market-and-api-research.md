# 01 — Market & technical research (Discovery)

> **Historical discovery input; name, releases and some decisions are superseded by [`../decisions-log.md`](../decisions-log.md).** The product is now called **Salon** (OD-04); releases are Step A / v0.1 / v0.2 / Later (OD-03); the current scope is in [`../02-prd.md`](../02-prd.md). This file is kept as written on 2026-12-07 and is not maintained.

| | |
|---|---|
| Role | Market & Technical Research Analyst |
| Date | 2026-12-07 |
| Status | Draft for team review |
| Inputs | `docs/00-context.md` (source of truth), web research (sources in §6) |
| Feeds | Product Owner (feature scope), Architect (source layer, playback strategy), UX (remote patterns), Tech lead (stack choices) |

**How to read this:** every important claim carries a link, either inline or as a number pointing to §6. `UNVERIFIED:` marks things the team must test on the real devices before relying on them. Much of the IPTV web is SEO or affiliate spam. I used official docs (LG, Android, WebKit, Capacitor, Firecore), code (Jellyfin, client libraries) and reputable news sites (TorrentFreak, Phoronix) wherever I could. Competitor details come from weaker sources and are labelled as such.

---

## 0. TL;DR: the 15 findings that change decisions

1. **LG webOS apps do not receive CH+/CH− or the number keys.** LG staff said so in 2025 and again in 2026, "regardless of which remote you use". The 2026 Magic Remote (MR26) has no number keys at all [W7][W8]. Apps do get the arrows, OK, Back (461), the colour keys (403–406) and the media keys. **Impact:** journey J3 and features LIVE-02/LIVE-03 in `feature-brainstorm.md` need an LG variant. Zap with Up/Down while the player is showing and no overlay is open, and enter channel numbers on an on-screen number pad. The Android TV remote may still deliver these keys (UNVERIFIED, see §3.2).
2. **The webOS `<video>` element uses the TV's own media pipeline.** It plays MKV, TS, AVI, HEVC, AC-3 and E-AC-3 directly. Jellyfin's web client hard-codes webOS as able to play all of these [W5], and LG's format tables agree [W3]. DTS is missing on webOS 5–22 [W5]. **So on LG, the plain `<video src>` path covers almost the whole catalogue, with no hls.js and no relay.**
3. **The LG TV's webOS version decides a lot.** The engine is Chromium 79 (webOS 6, 2021), 87 (22), 94 (23), 108 (24), 120 (25) or 132 (26) [W1]. HLS v7 is native from webOS 5 [W2]. **Open question for the owner: which LG model and year?**
4. **LG Developer Mode now lasts 1000 hours** (about 41 days, not 50 h as older posts say). It can be extended from the Developer Mode app. When it expires, the app is uninstalled [W10][W11]. Community scripts renew it automatically through an unofficial LG endpoint, which the M920q could call on a cron [W12].
5. **Android TV: no maintained Capacitor plugin wraps Media3 for TV.** Plan a thin custom plugin (Kotlin) that opens a native Media3 player. Media3 plays MP4, MKV, TS and HLS, **but not AVI** [A4]. Audio decoding for AC-3, E-AC-3, DTS and TrueHD can be added with the FFmpeg decoder extension (a prebuilt GPLv3 artifact exists) [A5][A6].
6. **Capacitor 8 (December 2025) is the current major version.** It needs minSdk 24 (Android 7.0) and compile/target SDK 36 [A1][A2]. By default the WebView origin is `https://localhost`. That makes plain-`http` provider calls, logos and streams **mixed content** [A3]. Decide on day one: set `androidScheme: "http"`, or route API calls through native HTTP. This choice changes the origin, so it also changes where web storage lives.
7. **Media3 does not follow HTTP⇄HTTPS redirects by default.** If the provider's 302 load-balancer redirect ever changes scheme, playback fails silently unless `setAllowCrossProtocolRedirects(true)` is set [A7].
8. **iPhone: the web app must be served over plain `http`.** Under `https`, Safari blocks or auto-upgrades the provider's `http` media and API calls, and the provider's HTTPS is broken (Cloudflare 521). Plain `http` means **no secure context**, so no service worker, no WebCrypto `subtle`, no `crypto.randomUUID()` and no Wake Lock [I6]. Design without them, or proxy everything through the M920q under HTTPS (see §3.3).
9. **iOS 17.1+ has ManagedMediaSource (MMS).** hls.js ≥1.5 and mpegts.js ≥1.8.0 can run on iPhone [I1][I3][B1]. MMS needs `disableRemotePlayback` or an AirPlay HLS fallback source [I2]. Apple still recommends native HLS, and so do I. Use MMS only where it adds something, such as live `.ts`.
10. **iPhone cannot play MKV or AVI, and HEVC only with the `hvc1` tag** [W5]. The cheapest workarounds are a hand-off to **Infuse**, which returns the playback position through `x-success` so resume stays in sync [I4], or to **VLC** (`vlc-x-callback://x-callback-url/stream?url=…`) [I5]. The ffmpeg relay on the M920q is the full fix.
11. **Xtream JSON is loosely typed and differs between panels.** Numbers arrive as strings, IDs mix strings and numbers, empty objects arrive as `[]` (a PHP `json_encode` artefact), EPG titles are base64, and timeshift times use the **server's** timezone [X1][X2][X3][X5]. One normalising adapter must absorb all of this.
12. **`max_connections = 1` is the hardest product constraint.** Zapping must fully stop the previous stream before starting the next. Two people in the household cannot watch at once on one account, so multi-account support matters (UNVERIFIED: how fast this panel frees a slot).
13. **Stalker portals need custom headers** (MAC cookie, MAG User-Agent, Bearer token) that a browser cannot set across origins [X6]. A future Stalker source therefore needs the native layer or the home server as a proxy. The source interface must allow for that (§2.13).
14. **Rights holders are now targeting player apps.** In March 2026, during the T20 Cricket World Cup, 36 IPTV player apps were removed from Google Play and the App Store, including IPTV Smarters Pro, XCIPTV and Televizo. TiviMate left Google Play in July 2026 [L3][L4]. The CJEU *Filmspeler* ruling makes pre-configured access to infringing sources the bright line [L1]. **Our rule: ship nothing, configure nothing, and share nothing outside the household** (§4).
15. **UX to copy:** TiviMate-style EPG grid and mini-guide, Smarters-style home tiles, "continue watching" rows, and **setup from the phone** (IBO's web portal, TIVRA's phone setup) so nobody types a password with a TV remote. **UX to avoid:** paywalled basics, device-activation fees, ads, and freezing on very large lists.

---

## 1. Competitive analysis

### 1.1 Landscape

| Player | Main platforms | Business model | Source types | Known for |
|---|---|---|---|---|
| **TiviMate** | Android TV / Google TV / Fire TV; separate, limited mobile app [C1] | Free tier plus Premium; lifetime about $33.99 for up to 5 devices, unlocked through a "Companion" app [C1] | M3U, Xtream (Stalker: UNVERIFIED) | Best-in-class EPG grid and live-TV ergonomics; recordings; delisted from Google Play in July 2026 [L3] |
| **IPTV Smarters Pro** | Android, iOS, many smart-TV builds [C2] | Free with ads; paid tier removes ads [C3] | M3U, Xtream | The "dashboard tiles" UX (Live / Movies / Series / Catch-up); widely white-labelled by providers |
| **XCIPTV** | Android / Android TV | Free; often rebranded by providers | Xtream-first, M3U | Copes with very large playlists [C4]; choice of player engine (UNVERIFIED) |
| **OTT Navigator** | Android / Android TV | Free tier plus subscription [C2] | M3U, Xtream, Stalker (UNVERIFIED) | Most features of all: multi-view, PiP, recording, flexible catch-up; busier UI [C2] |
| **Sparkle TV** | Android TV | Free plus premium [C2] | M3U, Xtream | Modern, polished look; few settings; no DVR [C2] |
| **iMPlayer** | Android, Android TV, iPhone/iPad [C5][C6] | Freemium subscription [C6] | M3U, Xtream | Netflix-like VOD UI, catch-up, offline downloads on mobile, Trakt (mobile 2.5.0, 2026) [C5] |
| **IBO Player (Pro)** | LG, Samsung, Android, iOS [C7] | About 7-day trial, then a one-time fee of about €8 **per device MAC** (secondary source) [C7] | M3U, Xtream, added **through a web portal** using the device MAC and key [C7] | Popular on LG/Samsung store TVs; setup from a phone or PC |
| **Televizo** | Android / Android TV | Free plus subscription [C2] | M3U, Xtream | Clean, fast zapping; light on weak devices; no DVR [C2] |
| **GSE Smart IPTV** | iOS, iPadOS, tvOS (paid), Android [C8] | Free with in-app purchases; Apple TV version is paid [C8] | M3U, Xtream, XMLTV EPG, many protocols (RTMP, RTSP, UDP…) [C8] | Breadth of formats; Chromecast; dated UI; mixed support reviews [C8] |
| **Purple Player** | LG, Samsung, Android (UNVERIFIED) | MAC-activation model similar to IBO (UNVERIFIED) | M3U, Xtream (UNVERIFIED) | Little reliable information found; treat as an IBO-style store-TV player |

Useful open-source reference implementations (to read, not to fork blindly):
- **IPTVnator** (MIT, Electron + Angular). Supports M3U, Xtream and Stalker. It also ships a **self-hosted PWA with a Docker backend** whose sync of favourites, recents and progress is opt-in. That is the closest analogue to our "apps work alone, the server adds extras" idea [C9].
- **Jellyfin web client `browserDeviceProfile.js`**: the best public codec-capability table per platform (webOS, Tizen, Safari) [W5].
- **Kodi `pvr.iptvsimple`**: the de-facto spec for M3U attributes and catch-up URL templates [M1].

### 1.2 Feature matrix

Legend: ✓ yes · P = Premium/paid only · ✗ no · ? not confirmed. Confidence is **medium to low**: built from store listings, one Troypoint guide and vendor blogs [C1–C8]. Use it to see patterns, not to make claims about any one app.

| Feature | TiviMate | Smarters | XCIPTV | OTT Nav | Sparkle | iMPlayer | IBO | Televizo | GSE | Purple |
|---|---|---|---|---|---|---|---|---|---|---|
| Xtream login | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (portal) | ✓ | ✓ | ? |
| M3U URL | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (portal) | ✓ | ✓ | ? |
| Multiple playlists | P | ✓ | ? | ✓ | ? | ✓ | ✓ | ✓ | ✓ | ? |
| EPG grid guide | ✓ | basic | ✓ | ✓ | ? | ✓ | ? | ✓ | ✓ (timeline) | ? |
| Catch-up | P | ✓ | ✓ | ✓ | ? | ✓ | ? | ? | ? | ? |
| Recording (DVR) | P | limited | ? | ✓ | ✗ | ? | ✗ | ✗ | ? | ? |
| Multi-view | ? | some builds | ? | ✓ | ✗ | ? | ? | ✗ | ? | ? |
| Movies/Series UI | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (strong) | ✓ | ✓ | ✓ | ✓ |
| Favourites | P | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ? |
| Parental PIN | P | ✓ | ? | ✓ | ? | ? | ✓ | ? | ✓ | ? |
| External player | P | ✓ | ✓ | ✓ | ? | ? | ? | ? | ? | ? |
| Cross-device sync / Trakt | ✗ (mobile app separate) | ✗ | ✗ | ? | ✗ | Trakt (mobile) | ✗ | ? | ✗ | ? |
| Runs on LG webOS | ✗ | ? (separate TV app) | ✗ | ✗ | ✗ | ? | ✓ | ✗ | ✗ | ✓? |
| Runs on iPhone | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ | ? |

**Gap we can fill:** no single player covers **LG + Android TV + iPhone** with **shared favourites, history and resume** and **no paywall**. That is exactly this project's niche.

### 1.3 What users love and hate (synthesised)

**Love**
- A real TV-guide grid that feels like cable (TiviMate) [C1][C10].
- Fast channel switching and a light footprint on cheap sticks (Televizo) [C2].
- Separate, poster-rich Movies and Series sections with metadata (Smarters, iMPlayer) [C2][C5].
- Catch-up that "just works" from the guide when the provider supports it [C10].
- Favourites used as the main list, plus hidden and reordered groups (TiviMate) [C1].

**Hate**
- **Paywalled basics.** Free TiviMate cannot even add a favourite [C1]. Device-activation fees per TV (IBO, Purple) [C7].
- **Ads** in free builds, including full-screen ads when changing channel (Smarters) [C3].
- **Large lists freeze or crash the app**, especially during EPG updates with 40,000+ entries [C4]. Our account has 71k movies, so this is the main performance risk.
- **Typing credentials with a TV remote** (TIVRA and IBO both market phone-based setup as the fix) [C2][C7].
- **Wrong EPG times** caused by timezone offsets [X4].
- **Apps vanishing from stores** and fake "premium" mods [C1][L3].
- **No sync between TV and phone** (the TiviMate mobile app is separate and more limited) [C2].
- Buffering, which is usually the provider but gets blamed on the app [C3]. Clear error messages help here.

### 1.4 UX patterns worth copying (prioritised for this project)

| # | Pattern | Seen in | Our adaptation | Device caveat |
|---|---|---|---|---|
| 1 | **Setup from phone** (QR or short code) | IBO portal, TIVRA [C2][C7] | The TV shows a QR code and the phone opens a page on the M920q (LAN or tailnet) to enter the server, user and password, which are pushed to the TV. Manual entry on the TV stays as a fallback. | Needs the optional server; must never become a public portal (§4) |
| 2 | **Home dashboard tiles** Live / Movies / Series / Search plus account expiry banner | Smarters | Tiles plus "Continue watching" and "Recently added" rows | — |
| 3 | **Mini-guide over video**: OK opens a channel list with now/next while the stream keeps playing | TiviMate [C1] | Same; Up/Down in the list, OK to switch | — |
| 4 | **Zapping** within the current group, plus a "previous channel" toggle | TiviMate, Televizo | Up/Down in the player (no overlay) zaps; a dedicated key toggles to the last channel | **LG: no CH±/digits** → on-screen number pad (§3.1) |
| 5 | **EPG grid** with channels down the left, time across, a now-line, and catch-up badges on past programmes | TiviMate, OTT Nav | V2 (needs bulk EPG, ideally pre-processed by the server) | Weak TVs: virtualise rows |
| 6 | **Continue watching** with per-item progress bar and auto-next episode | iMPlayer, Netflix-style apps | V1 | Needs a stable item ID per source (§2.10) |
| 7 | **Favourites as a group**, plus hide/reorder groups and hide adult groups by default | TiviMate | V1 favourites; hiding and reordering in V1.x | — |
| 8 | **Resume last channel on start** | TiviMate (premium) | Setting, off by default (one connection!) | `max_connections = 1` |
| 9 | **Account card**: expiry date, active/max connections, trial flag | Smarters | Always visible in account switcher | Fields are strings (§2.7) |
| 10 | **External player hand-off** | Smarters, OTT Nav, TiviMate | iPhone: Infuse/VLC for MKV/AVI; Android: intent to VLC as fallback | §3.3 |

### 1.5 Anti-patterns to avoid
- Busy settings-first UIs (OTT Navigator, GSE). Use sensible defaults and keep advanced settings behind one screen.
- Loading the whole VOD catalogue on start-up on a weak TV. Load one category at a time and use a server-side index (§2.9).
- Silent failures. Always say *why*: expired account, connection limit, format not supported on this device, or provider down.
- Any default server, demo playlist, channel logo pack or "get a subscription" link (§4).

---

## 2. Xtream Codes API: full surface, quirks, and adapter guidance

Xtream Codes (XC) was the original panel. Today most providers run clones or successors (for example **XUI.one**, which adds `xui`, `version` and `revision` to `server_info` [X2]). There is **no official spec**. The tables below merge community references [X1][X3][X7] with the shapes the `@iptv/xtream-api` TypeScript client uses [X2], and with what we measured on the real account (`00-context.md` §3).

### 2.1 Base and authentication
- `GET http://provider.example:8080/player_api.php?username=USER&password=PASS[&action=…]`
- Credentials go in the query string (stream URLs carry them in the path). They end up in logs, referrers and history. **Never log full URLs. Mask `USER`/`PASS` in every error report.**
- A failed login usually returns HTTP 200 with `{"user_info":{"auth":0}}`. Some panels return 401/403, an empty body or an HTML page instead [X1][X8]. Treat all of these as "authentication failed / server error" and tell them apart only for the message shown to the user.

### 2.2 Player API actions

| Action | Required params | Optional | Returns |
|---|---|---|---|
| *(none)* | — | — | `{user_info, server_info}` |
| `get_live_categories` | — | — | `[{category_id, category_name, parent_id}]` |
| `get_live_streams` | — | `category_id` | live channel list |
| `get_vod_categories` | — | — | categories |
| `get_vod_streams` | — | `category_id` | movie list (**24 MB unfiltered on our account**) |
| `get_vod_info` | `vod_id` | — | `{info, movie_data}` |
| `get_series_categories` | — | — | categories |
| `get_series` | — | `category_id` | series list (6.5 MB unfiltered) |
| `get_series_info` | `series_id` | — | `{seasons, info, episodes}` |
| `get_short_epg` | `stream_id` | `limit` (default 4) | `{epg_listings:[…]}` now/next |
| `get_simple_data_table` | `stream_id` | — | `{epg_listings:[…]}` all programmes for the channel, with `now_playing` and `has_archive` flags |

Sources: [X1][X3][X7]. There is no paging or `limit`/`offset` for lists in the de-facto API. (Some client libraries page on the client side [X2]; UNVERIFIED whether any panel pages on the server.) **Watch the name:** it is `get_simple_data_table`. One documentation source misspells it `get_simple_date_table`, which caused bugs for at least one developer [X9].

### 2.3 Response shapes (normalised field list)

**`user_info`** [X1][X2]: `username`, `password`, `message` (provider notice, may be empty), `auth` (0/1), `status` (`Active` | `Banned` | `Disabled` | `Expired`; treat any other value as "unknown, show raw"), `exp_date` (Unix seconds **as a string**, or `null` = no expiry), `is_trial` (`"0"`/`"1"`), `active_cons`, `created_at`, `max_connections` (often a string), `allowed_output_formats` (for example `["m3u8","ts"]`; our account has no `rtmp`).

**`server_info`** [X1][X2]: `url`, `port`, `https_port`, `server_protocol`, `rtmp_port` (all strings), `timezone` (IANA name, **needed for timeshift**), `timestamp_now` (number), `time_now` (`Y-m-d H:i:s`); XUI adds `xui`, `version` and `revision`. Do not trust `https_port`: ours returns Cloudflare 521.

**Category**: `category_id` (string), `category_name`, `parent_id` (number, 0 = root).

**Live stream**: `num`, `name`, `stream_type` (`live`), `stream_id` (number), `stream_icon`, `epg_channel_id` (XMLTV id, may be empty), `added` (Unix seconds as a string), `category_id` (string), `category_ids` (array, XUI), `custom_sid`, `tv_archive` (0/1), `tv_archive_duration` (days), `direct_source`, `thumbnail` [X1][X2].

**VOD stream (list item)**: `num`, `name`, `title`, `year`, `stream_type` (`movie`), `stream_id`, `stream_icon` (often a TMDB URL), `rating` (0–10, number or string), `rating_5based`, `added`, `category_id`, `category_ids`, `container_extension` (`mp4` / `mkv` / `avi`…), `custom_sid`, `direct_source`, plus optional `genre`, `plot`, `cast`, `director`, `release_date`, `episode_run_time`, `youtube_trailer`, and `tmdb` (measured) [X2].

**`get_vod_info`** → `info` {`tmdb_id`, `name`, `o_name`, `cover_big`, `movie_image`, `backdrop_path[]`, `plot`/`description`, `cast`/`actors`, `director`, `genre`, `releasedate`/`release_date`, `duration_secs`, `duration` (HH:MM:SS), `bitrate`, `rating`, `age`, `mpaa_rating`, `country`, `youtube_trailer`, `subtitles[]`, `video{}`, `audio{}`} plus `movie_data` {`stream_id`, `name`, `container_extension`, `added`, `category_id`…} [X1][X2]. **`video`/`audio` (ffprobe-style codec info) is what we need to pick a playback route before pressing Play**, for example HEVC, or DTS on an iPhone. UNVERIFIED: whether our provider fills these fields.

**Series list item**: `series_id`, `name`, `title`, `year`, `cover`, `plot`, `cast`, `director`, `genre`, `releaseDate` **and** `release_date`, `last_modified`, `rating` (string), `rating_5based`, `backdrop_path[]`, `youtube_trailer`, `episode_run_time`, `category_id`, `category_ids` [X2].

**`get_series_info`** [X2][X5]:
```json
{
  "seasons": [{ "id": 1, "season_number": 1, "name": "Season 1", "episode_count": 10,
                "overview": "", "air_date": null, "cover": "", "cover_big": "", "vote_average": 0 }],
  "info": { "name": "…", "cover": "…", "plot": "…", "backdrop_path": [], "…": "…" },
  "episodes": {
    "1": [{ "id": "12345", "episode_num": "1", "title": "…", "season": 1,
            "container_extension": "mkv", "added": "1700000000", "custom_sid": "", "direct_source": "",
            "subtitles": [],
            "info": { "duration_secs": 2700, "duration": "00:45:00", "plot": "…", "movie_image": "…",
                      "rating": 0, "tmdb_id": 0, "bitrate": 0, "video": {}, "audio": {} } }]
  }
}
```
- `episodes` is keyed by **season number as a string**. The episode `id` (a string) is the ID used in `/series/USER/PASS/<id>.<ext>`.
- `seasons` can be empty or incomplete even when `episodes` has data. Build seasons from the `episodes` keys and use `seasons` only for decoration. (Common client practice; UNVERIFIED on our provider.)

**EPG listing** (`get_short_epg` / `get_simple_data_table`) [X1][X2]: `id`, `epg_id`, `channel_id`, `title` (**base64**), `description` (**base64**), `lang`, `start` / `end` (`Y-m-d H:i:s` in **server local time**), `start_timestamp` / `stop_timestamp` (Unix seconds, **string or number**), and in the full table `now_playing` (0/1) and `has_archive` (0/1).

### 2.4 Stream URL formats

| Kind | URL |
|---|---|
| Live (HLS) | `http://provider.example:8080/live/USER/PASS/<stream_id>.m3u8` |
| Live (MPEG-TS) | `http://provider.example:8080/live/USER/PASS/<stream_id>.ts` (also `/USER/PASS/<stream_id>` on some panels [X3]) |
| Movie | `http://provider.example:8080/movie/USER/PASS/<stream_id>.<container_extension>` |
| Episode | `http://provider.example:8080/series/USER/PASS/<episode_id>.<container_extension>` |
| Catch-up | `http://provider.example:8080/timeshift/USER/PASS/<duration_min>/<YYYY-MM-DD:HH-MM>/<stream_id>.ts` (or `.m3u8`) [X3][X4] |

Catch-up details:
- `duration` is in **minutes**. `start` is in the **server's archive timezone**, not UTC [X4]. Convert from the EPG `start_timestamp` with `Intl.DateTimeFormat` and `server_info.timezone`.
- A second start format, `YYYYMMDD-HH`, is reported for some panels [X3]. Use the first one and fall back to the second only after a failure. UNVERIFIED: which one our panel accepts.
- Only channels with `tv_archive = 1` are eligible, inside `tv_archive_duration` days. Programmes with `has_archive = 1` can be played.
- I found no evidence of a `timeshift.php` query-string variant. Treat it as unsupported unless a panel proves otherwise.

Measured on our account (`00-context.md`): every stream URL answers **302** to a short-lived tokenised load-balancer URL. **Always request the original URL at play time.** Never cache or prefetch the redirect target; prefetching might even use up the single connection slot (UNVERIFIED). Range requests work (206), so seeking in MP4 is fine.

### 2.5 `xmltv.php` and `get.php`
- **XMLTV EPG:** `xmltv.php?username=USER&password=PASS` (some panels accept `&prev_days=N&next_days=N` [X3]). Standard XMLTV with times like `20251224120000 +0000`. Match `<channel id>` to the live stream's `epg_channel_id` (or `tvg-id` in M3U). For a large provider this file can be **tens of MB**. Parse it on the **M920q**, never on the TV.
- **M3U playlist:** `get.php?username=USER&password=PASS&type=m3u_plus&output=m3u8|ts` (`type` can also be `m3u` or `m3u8`; `output=rtmp` is legacy) [X3]. With 80k+ entries this is a heavy fallback. Use it only when `player_api.php` is unavailable.

### 2.6 Other surfaces (not needed for V1, listed for completeness)
- `panel_api.php`: a legacy "everything in one response" call plus `action=get_epg`. Often disabled on modern panels (UNVERIFIED). **Do not use it:** the response is enormous.
- `enigma2.php`: an XML API for Enigma2 set-top boxes, with base64 text [X3].
- `portal.php`: a Stalker/MAG-compatible portal that some XC panels expose (§2.12).
- `api.php`: the **admin** API, IP-restricted. Not for players. Never call it.

### 2.7 Quirks: normalisation rules for the adapter

| Quirk | Example | Rule |
|---|---|---|
| Numbers as strings | `max_connections: "1"`, `is_trial: "0"`, `exp_date: "1767225600"`, `rating: "7.2"` | Parse with `toInt`/`toFloat`, accepting `number \| string \| null \| ""` [X2][X5] |
| Mixed ID types | `stream_id: 123`, `category_id: "12"`, episode `id: "4567"` | **Store every ID as a string** internally |
| Null and missing | `exp_date: null` (unlimited), `epg_channel_id: ""`, missing `year` | Every field optional; `""` → undefined |
| Empty object sent as `[]` | `info: []`, `episodes: []` | PHP `json_encode` turns an empty associative array into `[]`. Accept `[]` wherever an object is expected. **Also:** if a panel's season keys happen to be `0..n` in order, `episodes` arrives as a JSON **array**, so accept both shapes [X5] |
| Base64 EPG | `title: "TmV3cw=="` | Decode base64 → **bytes → UTF-8** (`atob` alone garbles accented French titles). Fall back to the raw text if decoding fails or produces mostly control characters [X5] |
| Duplicate field names | `releaseDate` and `release_date`, `o_name` and `name_o`, `plot` and `description`, `cast` and `actors` | Coalesce in a fixed order |
| Time strings in server time | `start: "2026-12-07 20:00:00"` | Use `*_timestamp` only; ignore the local-time strings |
| Dates in `added` | Unix seconds as a string, or a formatted date on some panels [X5] | Parse defensively; sort by it for "recently added" |
| Non-JSON bodies | HTML error page, empty body, `null` | Check the content and fail with a typed error [X8] |
| Image URLs | `""`, `http://…`, TMDB `https://image.tmdb.org/…` | Placeholder art; lazy-load; on Android do not rely on mixed content (§3.2) |
| Category order | Panel order ≠ alphabetical | Keep the panel order as the default (providers curate it) |
| Adult categories | Some items carry `is_adult` (XUI) [X5] | Hide behind the parental setting (PAR) |

### 2.8 Connection limits, rate limiting, User-Agent
- **`max_connections` counts concurrent *streams*, not API calls** (UNVERIFIED: we measured `max_connections: 1` but did not test what happens when it is exceeded). Panels usually refuse a second stream, or cut the first. HLS sessions are tracked by "last segment read" and cleaned up later [X3, AI-generated source, low confidence]. **So:**
  1. Stop and fully detach the previous stream before starting a new one (abort hls.js/mpegts.js, `removeAttribute('src'); load()` on `<video>`, `release()` in Media3).
  2. On a refused start, retry with backoff (for example 1 s, 2 s, 4 s), then show "This account is already playing on another device".
  3. Never preview-play tiles, never pre-resolve stream redirects, and never run two players at once (no multi-view on 1-connection accounts).
- **Rate limits:** none are documented. Panels have **flood protection on failed logins** (IP bans) [X3]. Never retry authentication in a loop. Cache catalogues. Request `get_short_epg` only for the rows on screen, debounced, with a few requests at a time.
- **User-Agent filtering:** panels support per-user UA allow lists and global UA block lists [X8]. Browsers **cannot** set `User-Agent` (a forbidden header). Native Media3 and the server relay can. Our provider works from browsers (CORS `*` measured), so this is a risk only for future providers. Design the native player and relay so a UA can be configured per source.
- **CORS on streams (UNVERIFIED, important):** `<video src>` does not need CORS. **hls.js and mpegts.js do**, because they fetch segments with XHR/fetch, and the 302 target (load balancer) must also send `Access-Control-Allow-Origin`. We only measured CORS on `player_api.php`. Test the `/live/…m3u8` → `/play/…` chain before choosing MSE players for the laptop or the iPhone.

### 2.9 What the measured catalogue means
- 71,234 movies (24 MB JSON) cannot be loaded and `JSON.parse`d on a 2021 LG TV without risking memory exhaustion (the LG browser "may be closed if there is insufficient memory" [W9]).
- **Device-only mode:** request lists **one category at a time** (`category_id=X`), cache them per account in IndexedDB with a TTL, and search only what has been loaded. The UI must say so: "Searching loaded categories".
- **Server mode:** the M920q fetches the full catalogue nightly and serves a compact index (id, title, year, category, poster, extension) as gzip or brotli JSON, or as SQLite FTS-backed search endpoints. This gives the "TVs open instantly" extra from `00-context.md` §5.

### 2.10 Recommendations for the source layer
- **One internal domain model** (`Account`, `Category`, `Channel`, `Movie`, `Series`, `Season`, `Episode`, `Programme`), with IDs that are stable **per source**: `sourceId + kind + providerId`. Favourites and resume points key on this. When a 24-hour test account is replaced on the **same** provider, the IDs usually stay the same, so favourites can survive. (UNVERIFIED across providers; offer "re-link by title" later.)
- **Never store a stream URL.** Store `(kind, id, ext)` and build the URL at play time from the current account's credentials.
- **The adapter owns all quirks** (§2.7). Everything above the adapter sees clean, typed data.

### 2.11 M3U / M3U Plus format (for a future M3U source)
- Header: `#EXTM3U x-tvg-url="…"` (also `url-tvg` in the wild), optional `tvg-shift` and `catchup-correction` defaults [M1].
- Entry: `#EXTINF:-1 tvg-id="…" tvg-name="…" tvg-logo="…" tvg-chno="…" group-title="…" catchup="…" catchup-days="…" catchup-source="…",Display Name`, then the URL on the next line [M1][M2].
  - `tvg-id` maps to the XMLTV `channel id`; `group-title` can be `;`-separated (Kodi) [M1]; `radio="true"`; `tvg-shift` is in hours.
  - Catch-up modes: `default` (full template in `catchup-source`), `append` (query appended to the live URL), `shift` (`?utc={utc}&lutc={lutc}`), `flussonic`/`fs`, `xc` (build an Xtream timeshift URL), and `vod` [M1][M2].
  - Placeholders: `{utc}`/`${start}`, `{utcend}`/`${end}`, `{lutc}`/`${now}`/`${timestamp}`, `{duration}`/`{duration:X}`, `{offset:X}`, `{Y}{m}{d}{H}{M}{S}`, `{catchup-id}` [M1].
  - Days fallback order: `catchup-days` → `timeshift` → `tvg-rec` → `catchup-time`/86400 [M2].
- `#EXTGRP:` (group for the following lines), `#EXTVLCOPT:http-user-agent=…` and `http-referrer=…` (per-stream headers, so native player or server only), and `#KODIPROP:` [M1].
- M3U has **no VOD metadata or series structure** beyond `group-title`. Xtream M3U Plus exports put movies and series in groups, so an M3U source gives a poorer Movies/Series experience. That is fine for a fallback.

### 2.12 Stalker / Ministra portal basics (for a future source)
- MAC-based authentication (`00:1A:79:…` style). Portal at `http://portal.example/c/` → API `…/portal.php` or `…/stalker_portal/server/load.php` (discovery varies) [X6].
- Flow [X6][X3]:
  1. `?type=stb&action=handshake&token=&JsHttpRequest=1-xml`, with headers `Cookie: mac=…; stb_lang=en; timezone=Europe/Paris`, a MAG `User-Agent` and `X-User-Agent: Model: MAG250; Link: WiFi` → `js.token`
  2. `type=stb&action=get_profile` (device params such as `sn`, `device_id`, `signature`) with `Authorization: Bearer <token>`
  3. Live: `type=itv&action=get_genres`, `get_ordered_list&genre=…&p=N` (paged), `get_all_channels`
  4. Play: `type=itv&action=create_link&cmd=<encoded cmd>` → `js.cmd`/`js.url` (often a one-time URL)
  5. VOD and series: `type=vod|series&action=get_categories|get_ordered_list&category=…&p=N`; seasons and episodes through `movie_id`/`season_id`
  6. Keepalive: `type=watchdog&action=get_events`; tokens expire (about 1 h in one client) [X6]
- **Implication:** browsers cannot send the `Cookie`/`User-Agent` headers cross-origin, and portals rarely send CORS headers. **Stalker therefore needs the native layer (Android) or the M920q as a proxy.** Keep it out of V1.

### 2.13 Pluggable source layer: proposed shape (input for the Architect)

```mermaid
flowchart LR
  UI["UI / features"] --> Repo["Catalogue repository (cache, search, favourites keys)"]
  Repo --> SI{{"Source interface"}}
  SI --> XC["XtreamSource (V1)"]
  SI --> M3U["M3uSource (later)"]
  SI --> STK["StalkerSource (later, needs proxy)"]
  XC --> T1["Transport: browser fetch"]
  M3U --> T1
  STK --> T2["Transport: native HTTP (Capacitor) or home-server proxy"]
  Repo -.->|"optional"| SRV["Home-server index (nightly)"]
```

The interface should declare **capabilities**, not just methods:
`{ hasVodInfo, hasSeries, hasShortEpg, hasXmltv, hasCatchup, needsCustomHeaders, maxConnections }`, plus `buildPlayUrl(item, opts)` and `buildCatchupUrl(channel, programme)`. The UI greys out features a source cannot do, and the transport layer chooses browser fetch, native HTTP or the server proxy based on `needsCustomHeaders`.

---

## 3. Platform constraints

### 3.1 LG webOS TV

**Engine per webOS year** (official [W1]):

| webOS TV | Year | Engine |
|---|---|---|
| 26 | 2026 | Chromium 132 |
| 25 | 2025 | Chromium 120 |
| 24 | 2024 | Chromium 108 |
| 23 | 2023 | Chromium 94 |
| 22 | 2022 | Chromium 87 |
| 6.x | 2021 | Chromium 79 |
| 5.x | 2020 | Chromium 68 |
| 4.x | 2018–19 | Chromium 53 |
| 3.x | 2016–17 | Chromium 38 |

Check the version on the TV under *Settings → General → TV information*. **The build target must match the oldest TV we support.** Chromium 79 has no optional chaining at runtime without transpiling, no `structuredClone`, and so on. Treat **Chromium 79** as the floor until the owner confirms the model year.

**Media** [W2][W3][W5]:
- HLS: v3 (webOS 1–3.5), v5 (4.x), **v7 (5.0 and later)**. Not supported: `EXT-X-PROGRAM-DATE-TIME`, `EXT-X-DATERANGE`, I-frame playlists and others. Only PTS discontinuities are supported. **Playback rates other than 1.0 are not supported**, so seek-based skip is the only option (no 2×/4× fast-forward). Live seek works from webOS 3.0.
- MSE and EME: supported since webOS 3.x (W3C Recommendation-level from webOS 5).
- Containers and codecs (webOS 6.0 table): MKV (H.264, HEVC, VP9, AV1; AC-3, E-AC-3, AAC, **DTS**), MP4 (H.264, HEVC, AV1; AC-3, E-AC-3, AAC), TS (H.264, HEVC, MPEG-2; AC-3, E-AC-3, AAC), AVI (Xvid, H.264; MP3, AC-3). HEVC up to 4K60 Main10 on UHD models [W3].
- **Jellyfin's webOS profile** (field-tested): MKV, TS, AVI and HEVC play directly; AC-3 and E-AC-3 are supported, including inside HLS; **DTS is disabled for webOS 5–22** and probed for 23 and later [W5]. Forum threads also report HEVC 10-bit and HDR quirks on some models [W6].
- UNVERIFIED: whether the **LG web browser** (as opposed to a packaged app) uses the same media pipeline for MKV. Assume the packaged app is the reliable path on LG.

**Remote keys** [W4][W7][W8][W13]:

| Key | keyCode | Notes |
|---|---|---|
| ← ↑ → ↓ | 37 38 39 40 | — |
| OK | 13 | — |
| Back | 461 | Default handling goes through `history`; set `disableBackHistoryAPI: true` in `appinfo.json` to handle it yourself. Exit with `webOS.platformBack()` (system popup on webOS 6+) or `window.close()` [W14] |
| Red / Green / Yellow / Blue | 403 / 404 / 405 / 406 | Present on remotes that have them |
| Play / Pause / FF / Rew / Stop | 415 / 19 / 417 / 412 / 413 | Conventional remote; the webOS 6 emulator reports different codes, so test on hardware [W13] |
| **CH+ / CH−** | — | **Not available to apps** (LG staff, January 2025) [W7] |
| **Digits 0–9** | — | **Not available to apps "regardless of which remote"** (LG staff, August/October 2026); the MR26 remote has no number keys [W8] |

- **Magic Remote:** pointer mode sends mouse events; pressing an arrow switches to 5-way mode; shaking the remote switches back. Listen to the `cursorStateChange` event. **Every feature must work in both modes** [W4].
- Text input uses the system virtual keyboard [W15]. One forum report says a password field fails on first focus on webOS 25 (UNVERIFIED) [W16]. Phone-based setup (§1.4) avoids the problem.

**Packaging and installation:**
- A packaged `.ipk` (`appinfo.json`, built with the `ares-*` CLI) installs through **Developer Mode**. You need a free LG developer account. Key-server pairing uses port 9922 and user `prisoner` [W10].
- Developer Mode lasts **1000 h** and can be extended from the app (only while the session is still active). When it expires, sideloaded apps are **removed**. It also switches off after 10 reboots without a network. One developer account can be signed in on **only one TV at a time** [W10][W11].
- Auto-renewal: community scripts call an unofficial `ResetDevModeSession` endpoint with the session token. Home Assistant users run them nightly [W12]. The M920q could run this from cron. UNVERIFIED and unofficial: it may break without warning.
- **Homebrew Channel:** an unofficial store whose persistence features need **root**. Rooting depends on a firmware exploit that LG patches over time [W17]. **Not recommended**: fragile and risky. Plan B is the LG browser.
- Packaged apps run from `file://`. **Cookies are not supported**, and the HTTP cache does not survive app exit [W1]. Use `localStorage`/IndexedDB. Cross-origin fetches work with the provider's `Access-Control-Allow-Origin: *`.
- LG browser (hosted web app over LAN `http`): there is no mixed-content problem (http → http), but there is no app icon, the D-pad and pointer behaviour is less controllable, and the browser can be killed under memory pressure [W9].

**Recommendation (LG):** a packaged `.ipk` as the primary path, using native `<video src>` for every format, Chromium 79 as the build floor, and our own spatial navigation with Up/Down zapping and an on-screen number pad. The LG browser is the zero-install fallback. Automate Developer Mode renewal from the M920q.

### 3.2 Android TV (CHiQ): Capacitor plus a native player

**Capacitor 8** (released 8 December 2025) [A1][A2]: minSdk **24** (Android 7.0), compile/target SDK **36**, Android Studio Otter (2025.2.1) or later, built-in edge-to-edge `SystemBars`. UNVERIFIED: the CHiQ's Android version (≥ 7 needed) and the version of its Android System WebView. Read both from `navigator.userAgent` on first run and log them in diagnostics.

**Cleartext and mixed content** [A3]:
- `server.androidScheme` defaults to **`https`**, so the page origin is `https://localhost`. The provider is plain `http`, so `fetch`, `<img>` logos and `<video>` sources become mixed content. `android.allowMixedContent` exists but is documented as "not intended for use in production".
- **Recommendation:** set `androidScheme: "http"` (origin `http://localhost`) and allow cleartext in the Android network security config (Android 9+ blocks cleartext by default). Video plays in native Media3, which ignores WebView mixed-content rules anyway. Decide this **before** the first install, because the origin determines where IndexedDB and localStorage live. UNVERIFIED: that `http://localhost` with cleartext allowed lets the WebView fetch `http://provider.example` without mixed-content blocking. This is the first thing to test.
- Alternative: `CapacitorHttp` (native `fetch`, no CORS or mixed-content limits). Keep it for sources that need custom headers (Stalker, UA-filtered providers).

**Native player** [A4][A5][A6][A7][A8]:
- No maintained Capacitor plugin targets Media3 on Android TV (`capacitor-video-player` has been unmaintained since Capacitor 6). **Write a thin plugin:** `play({url, title, startPositionMs, headers?, subtitles?})` opens a full-screen **Media3 player Activity**, which sends `progress`, `ended` and `error` events back to JS for resume and auto-next. A separate Activity is the simplest robust choice. It gets correct D-pad handling, media keys, MediaSession, and no WebView compositing issues.
- Formats: MP4, Matroska, MPEG-TS, FLV, HLS (TS and fMP4 segments), DASH. **AVI is not supported**. Use an intent to VLC, or the server relay (remux to MKV or MP4), for the few AVI titles.
- Audio: decoders depend on the device (`MediaCodec`). For AC-3, E-AC-3, DTS and TrueHD without passthrough, add the FFmpeg decoder extension. The prebuilt `org.jellyfin.media3:media3-ffmpeg-decoder` (1.9.0+1, built against Media3 1.9.0) is **GPLv3**: fine for a private household app, but flag it if the app is ever distributed.
- Set `DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)` because of the 302 load balancer, plus an optional User-Agent per source.

**Leanback requirements** [A9]:
- A `LEANBACK_LAUNCHER` intent filter (without it the app **does not appear** on the TV home screen)
- `android:banner` at 320×180 px xhdpi, with text in the image
- `<uses-feature android:name="android.software.leanback" android:required="false"/>`
- `<uses-feature android:name="android.hardware.touchscreen" android:required="false"/>`

**D-pad in the WebView:**
- Arrow keys and Enter arrive as `keydown` (37–40, 13). The WebView does **not** give you TV-grade spatial navigation [A10]. Use a JS focus manager such as **Norigin Spatial Navigation**, which lists webOS among its targets [A11]. One focus system then serves LG, Android TV and the desktop.
- Back: Capacitor's App plugin `backButton` event.
- CH±, digits, colour and media keys: intercept them in `MainActivity.dispatchKeyEvent` and forward them to JS as custom events. UNVERIFIED which of these reach the WebView natively on the CHiQ remote. If they do, the Android TV build can offer real CH±/digit zapping that LG cannot.

### 3.3 iPhone (Safari and Home Screen web app)

| Topic | Fact | Source |
|---|---|---|
| HLS | Native in `<video>`; HEVC only in fMP4 HLS (not TS-HLS); HEVC files need the `hvc1`/`dvh1` tag | [W5] |
| Progressive | MP4/MOV with H.264/AAC ✓; **MKV ✗, AVI ✗, raw MPEG-TS ✗** | [W5] |
| MSE | **ManagedMediaSource** since Safari/iOS 17.1; classic MSE still absent on iPhone; MMS needs `disableRemotePlayback = true` **or** an AirPlay HLS `<source>` alternative | [I1][I2] |
| hls.js / mpegts.js | hls.js ≥1.5 uses MMS on iOS 17.1+; mpegts.js ≥1.8.0 does too (and MSE-in-Worker on Safari 18) | [I3][B1] |
| Autoplay | Muted autoplay is allowed; sound needs a user gesture; use `playsinline`, otherwise iPhone forces fullscreen | [I7] |
| Fullscreen | The element Fullscreen API exists **only on iPad**; on iPhone use `video.webkitEnterFullscreen()` | [I6b] |
| Home Screen app | Since iOS 26 every Home Screen site opens as a web app by default; storage is **separate from Safari**; Wake Lock in installed web apps since 18.4 | [I6b] |
| Secure context | Service workers, Web Push, `crypto.subtle`, `crypto.randomUUID()` and Wake Lock **require HTTPS** (or localhost) | [I6] |

**The http vs https dilemma (the core iOS decision):**

```mermaid
flowchart TD
  A["How to serve the web app to the iPhone?"] --> B["Option A: plain http from the M920q (LAN IP / tailnet IP)"]
  A --> C["Option B: https via Tailscale certs, with the M920q proxying provider API + streams"]
  B --> B1["Provider http calls work directly (no mixed content)"]
  B --> B2["No service worker, no WebCrypto subtle, no randomUUID, no Wake Lock"]
  C --> C1["Secure context: offline shell, push, WebCrypto"]
  C --> C2["Every byte of video goes through the M920q; the server becomes mandatory for iPhone"]
```

**Recommendation:** **Option A for V1** (plain http on LAN or tailnet; matches `00-context.md`). Avoid secure-context APIs in shared code: use `crypto.getRandomValues` for IDs and no service-worker features. Option B stays possible later because the relay already exists. UNVERIFIED: whether "Open as Web App" works for a plain-`http` origin on the owner's iOS version; Firt's notes do not say [I6b].

**External player hand-off** (no native iOS build is possible without a Mac):
- **Infuse** (iPhone, iPad, Apple TV, Mac, Vision; Infuse 8.4.7+): `infuse://x-callback-url/play?url=<enc>&position=<s>&filename=<name>&sub=<enc>&x-success=<cb>&x-error=<cb>`. `x-success` returns `lastPlayedUrl` and `position` (seconds), **so resume can be written back** [I4]. Our callback would be an `http://…/return?…` page of the web app. UNVERIFIED: whether Infuse accepts an `http` callback URL.
- **VLC for iOS:** `vlc-x-callback://x-callback-url/stream?url=<enc>&x-success=<cb>&x-error=<cb>` (also `download?url=…&filename=…`; plain `vlc://<url>` asks "stream or download"). There are known bugs with repeated callbacks and with opening while VLC is already playing [I5]. VLC returns no position.
- Both receive the **credential-bearing URL**. That is acceptable on the owner's own phone, but say so in the UI help text.

### 3.4 Desktop browsers
- **HLS:** Chrome desktop has no native HLS in stable as far as I found (a built-in demuxer is being tested behind a flag) [B4]. Use **hls.js** (MSE) for live `.m3u8` and **mpegts.js** for live `.ts` (sub-second latency, H.264/HEVC/AAC/AC-3/E-AC-3; not MPEG-2 video) [B1]. Both need CORS on the stream chain (§2.8).
- **HEVC:** Chrome 107+ when the OS or hardware decodes HEVC [B2]; Firefox varies (UNVERIFIED on Linux).
- **MKV:** Firefox **145+** plays Matroska (AVC, HEVC, VP8/9, AV1, AAC, Opus, Vorbis; FLAC/MP3/PCM audio added in 160) [B3]. Chromium often plays H.264/AAC MKV but does not officially support it (UNVERIFIED).
- Desktop is a development target. The relay covers whatever does not play.

### 3.5 Playback support matrix (planning baseline)

✓ plays directly · R = needs the M920q relay (remux or transcode) · X = hand-off to an external app · ✗ no · ? = test.

| Content (our catalogue) | LG packaged app `<video>` | Android TV Media3 | iPhone Safari | Desktop Chrome | Desktop Firefox |
|---|---|---|---|---|---|
| Live HLS `.m3u8` (H.264/AAC) | ✓ (HLS v7) | ✓ | ✓ native | ✓ hls.js | ✓ hls.js |
| Live raw `.ts` | ✓? (Jellyfin: TS direct play) | ✓ | ✓? mpegts.js on MMS (iOS 17.1+); prefer `.m3u8` | ✓ mpegts.js | ✓ mpegts.js |
| MP4 H.264/AAC (73% of VOD) | ✓ | ✓ | ✓ | ✓ | ✓ |
| MP4 HEVC | ✓ | ✓ if HW decoder ? | ✓ only `hvc1` tag; else R | ✓ if OS HEVC | ? |
| MKV H.264 (part of 27%) | ✓ | ✓ | **R or X** | ✓? (unofficial) | ✓ (145+) |
| MKV HEVC | ✓ | ✓ if HW decoder ? | **R or X** | R | ✓? (145+ with OS HEVC) |
| AC-3 / E-AC-3 audio | ✓ | ✓ (device or FFmpeg ext) | ✓? in MP4/HLS | ✗ → R (audio transcode) | ✗ → R |
| DTS audio | ✗ webOS 5–22, ✓? 23+ | ✓ FFmpeg ext | ✗ → R | ✗ → R | ✗ → R |
| AVI (Xvid/MPEG-4 ASP) | ✓ | ✗ → R or VLC intent | **R or X** | ✗ → R | ✗ → R |
| Catch-up (`/timeshift/…`) | ✓ (`.m3u8` or `.ts`) | ✓ | ✓ (`.m3u8`) | ✓ | ✓ |

**Routing rule for the app** (input for the Architect):

```mermaid
flowchart TD
  P["User presses Play"] --> K{"Live or VOD?"}
  K -->|"Live"| L{"Device"}
  L -->|"LG / Android TV"| L1["Native player, .m3u8 (or .ts)"]
  L -->|"iPhone"| L2["Native HLS .m3u8"]
  L -->|"Desktop"| L3["hls.js .m3u8 (mpegts.js .ts if CORS ok)"]
  K -->|"VOD"| V{"Container + codecs playable on this device? (capability table + get_vod_info video/audio)"}
  V -->|"Yes"| V1["Direct URL (302 resolved by the player)"]
  V -->|"No, server available"| V2["Relay: remux to HLS, transcode audio/video only if needed (Quick Sync)"]
  V -->|"No, no server"| V3{"iPhone?"}
  V3 -->|"Yes"| V4["Offer Infuse / VLC hand-off"]
  V3 -->|"No"| V5["Clear message: format not supported on this device"]
```

The capability table must be data (per platform, per OS version), not `if` statements scattered through the code. Copy the idea from Jellyfin's device profiles [W5].

---

## 4. Legal framing for a content-free player

*Not legal advice. This is how established players position themselves and what has gone wrong for them.*

**How established players position themselves:**
- "Player only, no content": the app has no channels, no subscription and no playlists, and the user brings their own source. IPTV Smarters says it does not "endorse or guarantee" third-party use and does not sell subscriptions [L2]. Perfect Player and TiviMate use the same wording [L2][L3]. Store listings typically add "You are responsible for the content sources you choose to add" [L5].

**What courts and rights holders target:**
- **CJEU C-527/15 *Stichting Brein v Wullems* ("Filmspeler", April 2017):** selling a media player **pre-loaded with add-ons that link to knowingly infringing sources** is itself a "communication to the public". The court stressed the profit motive and the pre-configuration [L1].
- **Store takedowns are increasing:** 36 IPTV player apps were removed from Google Play and the App Store during the 2026 T20 Cricket World Cup, including Smarters Pro, XCIPTV and Televizo. The argument was that "players" are mainly used to load illegal lists [L4]. TiviMate left Google Play in July 2026 and is distributed as an APK [L3]. Earlier removals: IPTV Smarters (2019) and Perfect Player [L2].
- **End users are targeted too** in some EU countries. Italy (Law 93/2023) fined 2,282 IPTV subscribers €154–1,032 in spring 2025, and rights holders followed up with civil claims [L6].

**Rules for this project (proposed, for the Product Owner to adopt in an ADR):**
1. **Ship nothing:** no playlists, no default or example server URL that resolves, no demo account, no channel or sports logos, no provider names. Placeholders use the reserved `.example` domain only.
2. **Configure nothing:** no provider directory, no "recommended providers", no affiliate or "buy a subscription" links, no QR codes pointing to sellers.
3. **Neutral branding:** no TV channel, studio or sports-league marks in the name, icon, screenshots or docs. Screenshots use placeholder art.
4. **No circumvention:** no DRM removal, no geo-unblocking, no credential sharing, no stripping or rewriting of provider tokens beyond normal playback.
5. **Household only:** the M920q relay and sync are reachable **only** on the LAN and tailnet, never public. No multiplexing of one account to several viewers. That would break provider terms and is the "communication to the public" pattern. The relay passes streams through and stores nothing (as `00-context.md` §5 already states).
6. **Disclaimer** on the first-run and About screens: "This app is a media player. It contains no content. You are responsible for having the rights to the sources you add."
7. **No store publication** is planned (sideload only). If that ever changes, re-review: Google Play and App Store policy, the GPLv3 FFmpeg extension, TMDB attribution if we call the TMDB API ourselves, and the app name.
8. Metadata images: we only display what the provider returns (often TMDB URLs). If we later query TMDB directly, follow TMDB's API terms and attribution requirements (UNVERIFIED: current terms).

---

## 5. Open questions and device test checklist

**For the owner** (answers change decisions):
1. LG TV **model and year / webOS version**? (Sets the Chromium floor, DTS support and HLS features.)
2. CHiQ TV **model / Android TV version** (≥ 7.0 needed for Capacitor 8)? Does its remote have number and CH± keys?
3. iPhone **iOS version** (≥ 17.1 needed for MMS)? Is **Infuse** or **VLC** installed or acceptable?
4. Is it OK that MKV on the iPhone needs either the M920q relay or Infuse/VLC?

**Device tests for the first spike** (no production code; a throwaway test page or app):
- [ ] LG packaged app: `<video src>` for live `.m3u8`, live `.ts`, MP4, MKV (H.264 and HEVC), AVI. Each goes through the provider's 302.
- [ ] LG: log `keyCode` for every remote key, including colour, media, CH± and digits, to confirm [W7][W8] on this TV.
- [ ] Android TV WebView with `androidScheme: "http"`: `fetch` `player_api.php`, `<img>` an `http` logo, a test `<video src>`.
- [ ] Media3 test activity: MKV HEVC, AC-3, DTS (with and without the FFmpeg extension), AVI (expect a failure).
- [ ] CHiQ remote: which keys reach the WebView and which reach `dispatchKeyEvent`.
- [ ] iPhone over `http://<tailnet-ip>`: native HLS live, MP4 VOD through the 302, Add to Home Screen behaviour, Infuse `x-success` callback to an `http` URL.
- [ ] Provider: `Origin:` header test on `/live/…m3u8`, the 302 target and a segment (CORS for hls.js/mpegts.js); scheme of the 302 target (http or https?).
- [ ] Provider: start a second stream while one is playing, and time how long the slot stays busy after stopping.
- [ ] Provider: `get_short_epg`, `get_simple_data_table`, `xmltv.php` size, and whether any channel has `tv_archive = 1`.
- [ ] Provider: does `get_vod_info` fill `info.video` / `info.audio` (needed for routing before play)?

**Low-confidence areas in this document:** the competitor matrix (§1.2), Purple Player in general, the exact behaviour when `max_connections` is exceeded, the timeshift start-format variants, and Chromium MKV support.

---

## 6. Sources

**LG webOS**
- [W1] LG, *Web API and Web Engine* (engine per webOS version; cookies, cache): https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine
- [W2] LG, *Streaming Protocol and DRM* (HLS versions and tags, MSE/EME, playback rate): https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm
- [W3] LG, *AV Format on webOS TV 6.0*: https://webostv.developer.lge.com/develop/specifications/video-audio-60
- [W4] LG, *Magic Remote* (key codes, pointer vs 5-way): https://webostv.developer.lge.com/develop/guides/magic-remote
- [W5] Jellyfin, `browserDeviceProfile.js` (webOS/Safari capability logic): https://github.com/jellyfin/jellyfin-web/blob/master/src/scripts/browserDeviceProfile.js
- [W6] Jellyfin forum, *webOS codec support and errors*: https://forum.jellyfin.org/t-webos-codec-support-and-errors?pid=1333
- [W7] LG developer forum, *Cannot press Channel Up/Down* (staff answer, January 2025): https://forum.webostv.developer.lge.com/t/cannot-press-channel-up-down-to-trigger-an-event/18008
- [W8] LG developer forum, *[TV2026] Impossible to use number keys* (staff answers, 2026): https://forum.webostv.developer.lge.com/t/tv2026-impossible-to-use-number-keys/28325
- [W9] LG support, *[LG webOS TV] Enjoying Internet* (browser limits, memory): https://www.lg.com/lk/support/product-help/CT30012353-1437135223372
- [W10] LG, *Developer Mode app*: https://webostv.developer.lge.com/develop/getting-started/developer-mode-app
- [W11] webOS Homebrew, *Developer Mode* (1000-hour limit): https://www.webosbrew.org/devmode/
- [W12] Keeping Developer Mode alive (Home Assistant): https://elis.nu/blog/2022/07/keeping-webos-developer-mode-alive-with-home-assistant/ ; renew script: https://github.com/SR-Lut3t1um/Webos-renew-dev
- [W13] LG developer forum, *Keycodes for LG webOS standard and magic remote*: https://forum.webostv.developer.lge.com/t/keycodes-for-lg-webos-standard-and-magic-remote/239
- [W14] LG, *Back Button*: https://webostv.developer.lge.com/develop/guides/back-button
- [W15] LG, *Virtual Keyboard*: https://webostv.developer.lge.com/develop/guides/virtual-keyboard
- [W16] LG developer forum, *[WebOS25] Password input fails the first time*: https://forum.webostv.developer.lge.com/t/webos25-password-input-fails-the-first-time-when-the-field-is-focused/28289
- [W17] webOS Homebrew Channel: https://github.com/webosbrew/webos-homebrew-channel

**Android TV**
- [A1] Ionic, *Announcing Capacitor 8* (8 December 2025): https://ionic.io/blog/announcing-capacitor-8
- [A2] Capacitor, *Updating plugins to 8.0* (minSdk 24, SDK 36): https://capacitorjs.com/docs/updating/plugins/8-0
- [A3] Capacitor, *Configuration* (`androidScheme`, `cleartext`, `allowMixedContent`): https://capacitorjs.com/docs/config
- [A4] Android, *Media3 ExoPlayer supported formats*: https://developer.android.com/media/media3/exoplayer/supported-formats
- [A5] Maven Central, `org.jellyfin.media3:media3-ffmpeg-decoder`: https://central.sonatype.com/artifact/org.jellyfin.media3/media3-ffmpeg-decoder/
- [A6] npm, `capacitor-video-player` (Capacitor 6, unmaintained): https://npmjs.com/package/capacitor-video-player
- [A7] Android, `DefaultHttpDataSource.Factory` (cross-protocol redirects): https://developer.android.com/reference/androidx/media3/datasource/DefaultHttpDataSource.Factory
- [A8] Android, *ExoPlayer troubleshooting* (cleartext): https://developer.android.com/media/media3/exoplayer/troubleshooting
- [A9] Android, *Get started with TV apps* (Leanback launcher, banner, features): https://developer.android.com/training/tv/get-started/create
- [A10] Chrome, *Spatial navigation guidance*: https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/spatial-navigation
- [A11] Norigin Spatial Navigation: https://github.com/NoriginMedia/norigin-spatial-navigation

**iOS / Safari**
- [I1] WebKit, *WebKit Features in Safari 17.1* (MMS on iPhone): https://webkit.org/blog/14735/
- [I2] Same article (AirPlay alternative / remote playback requirement); also https://www.radiantmediaplayer.com/blog/at-last-safari-17.1-now-brings-the-new-managed-media-source-api-to-iphone.html
- [I3] hls.js releases (MMS on iOS 17.1+): https://github.com/video-dev/hls.js/releases
- [I4] Firecore, *Infuse API for third-party apps (x-callback-url)*: https://support.firecore.com/hc/en-us/articles/215090997
- [I5] VLC for iOS x-callback-url patch (vlc-devel, 2014): https://mailman.videolan.org/pipermail/vlc-devel/2014-October/099830.html ; known issues: https://code.videolan.org/videolan/vlc-ios/-/issues/809
- [I6] MDN, *Features restricted to secure contexts*: https://developer.mozilla.org/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts
- [I6b] Maximiliano Firtman, *iOS PWA compatibility notes*: https://firt.dev/notes/pwa-ios/
- [I7] WebKit, *New `<video>` Policies for iOS*: https://webkit.org/blog/6784/new-video-policies-for-ios/

**Browsers**
- [B1] mpegts.js README (codecs, MMS from v1.8.0, Worker MSE): https://github.com/xqq/mpegts.js
- [B2] Bitmovin, *Google adds HEVC support to Chrome*: https://bitmovin.com/google-adds-hevc-support-chrome ; caniuse HEVC: https://caniuse.com/hevc
- [B3] Mozilla Bugzilla 1991752 (MKV in Firefox 145): https://bugzilla.mozilla.org/show_bug.cgi?id=1991752 ; Phoronix, Firefox 160: https://phoronix.com/news/Firefox-160-Released
- [B4] Windows Report, *Chrome on Desktop to finally support native HLS playback*: https://windowsreport.com/chrome-on-desktop-to-finally-support-native-hls-playback/

**Xtream / M3U / Stalker**
- [X1] Community *Xtream Codes player API documentation*: https://drm-free.duckdns.org/thegame_1980/xui-one-api-docs/src/branch/main/xtream-codes-player-api-documentation.md
- [X2] `@iptv/xtream-api` TypeScript types: https://cdn.jsdelivr.net/npm/@iptv/xtream-api@1.4.1/dist/types/index.d.ts
- [X3] Community *Endpoint reference* and *IPTV patterns* (partly AI-generated; low confidence): https://drm-free.duckdns.org/thegame_1980/xtream-codes-api-documentation/src/branch/master/ENDPOINT_REFERENCE.md ; https://drm-free.duckdns.org/thegame_1980/xtream-codes-api-documentation/src/branch/master/IPTV_PATTERNS_AND_INTEGRATIONS.md
- [X4] UniPlayer, *Archive & catch-up: M3U and Xtream specification*: https://uniplayer.net/docs/specs/catchup/
- [X5] `crispy-xtream` Rust crate (base64 fallback, loose types): https://docs.rs/crate/crispy-xtream/0.1.1/source/src/parse.rs ; https://docs.rs/crate/crispy-xtream/0.1.1/source/src/types.rs ; Go client with `map[string][]Episode`: https://pkg.go.dev/github.com/pbergman/xtream-codes-go
- [X6] `crispy-stalker` Rust crate (portal protocol): https://docs.rs/crate/crispy-stalker/0.1.1/source/src/client.rs
- [X7] Ourcodeworld, Xtream API overview: https://ourcodeworld.com/articles/read/5408/index.html
- [X8] Xtream panel docs (UA checks) and Emby/NextPVR forum reports: https://drm-free.duckdns.org/thegame_1980/xtream-codes-api-documentation/src/branch/master/XTREAM_CODES_API_DOCUMENTATION.md ; https://forums.nextpvr.com/showthread.php?tid=64230
- [X9] Inmatrix, *IPTV: The Xtream Codes saga (part 2)* (naming pitfall): https://inmatrix.com/blog/iptv_the_xtream_codes_saga_part_2.shtml
- [M1] Kodi `pvr.iptvsimple` README (M3U attributes, catch-up modes, placeholders): https://github.com/kodi-pvr/pvr.iptvsimple/blob/Omega/README.md
- [M2] UniPlayer catch-up spec (as X4)

**Competitors**
- [C1] Troypoint, *TiviMate guide*: https://troypoint.com/tivimate/
- [C2] TIVRA, *TiviMate alternatives (2026)* (vendor blog, biased): https://tivratv.com/blog/tivimate-alternatives.html
- [C3] Trustpilot, IPTV Smarters Pro reviews: https://ca.trustpilot.com/review/smarterspro.co
- [C4] m3u.codes, *Best IPTV players 2026* (large playlists): https://m3u.codes/guides/best-iptv-players/
- [C5] APKMirror, iMPlayer Mobile 2.5.0 (Trakt): https://www.apkmirror.com/?p=13408069 ; App Store: https://apps.apple.com/app/id6695725513
- [C6] AlternativeTo, iMPlayer: https://alternativeto.net/software/implayer-iptv-player/about/
- [C7] IBO Player on the App Store: https://apps.apple.com/in/app/ibo-player/id1547652240 ; activation and fee (secondary): https://iptv-smarters-pro.ai.studio/guides/iptv-smarters-pro-vs-ibo-player/
- [C8] GSE Smart IPTV Pro on the App Store: https://apps.apple.com/gb/app/gse-smart-iptv-pro/id1055456071
- [C9] IPTVnator: https://github.com/4gray/iptvnator
- [C10] Trustpilot, TiviMate reviews: https://uk.trustpilot.com/review/tivimate.org

**Legal**
- [L1] CJEU C-527/15 *Filmspeler* summaries: https://ipkitten.blogspot.com/2017/04/breaking-cjeu-in-filmspeler-rules-that.html ; https://www.scl.org/3906-filmspeler-and-the-expansion-of-communication-to-the-public/
- [L2] TorrentFreak, *IPTV Smarters removed from Google Play* (2019): https://torrentfreak.com/popular-iptv-smarters-app-removed-from-google-play-following-complaint/ ; Perfect Player: https://torrentfreak.com/google-play-removes-perfect-player-after-bogus-copyright-complaint-191019/
- [L3] free-codecs.com, *TiviMate has vanished from the Play Store again* (28 July 2026): https://free-codecs.com/news/tivimate-has-vanished-from-the-play-store-again.htm
- [L4] 4gnews, *36 IPTV apps removed from Android and iOS* (5 March 2026): https://4gnews.pt/iptv-pirata-36-apps-muito-populares-desapareceram-do-android-e-ios/
- [L5] Example store disclaimer (DuneIPTV listing): https://play.google.com/store/apps/details?id=com.duneiptv.app
- [L6] TorrentFreak, *Italy fines over 2,200 pirate IPTV subscribers* (May 2025): https://torrentfreak.com/italy-fines-over-2200-pirate-iptv-subscribers-in-new-crackdown-250516/
