# 00 — Project context (source of truth for the team)

Product name: **Salon** (owner decision OD-04; technical identifiers are lowercase `salon`). Owner: the project owner (single user/household).

The owner's later decisions are recorded in [`decisions-log.md`](decisions-log.md) (OD-01 onwards, newest first). They and §6 below win over every other document (precedence rule in [`README.md`](README.md)). This file keeps the starting facts; where a later decision or measurement changed one, the line says so.

## 1. Vision
A **generic, content-free IPTV player** for the owner's own devices. It ships with **no video, no channel list, no default server, no logos, no playlists**: on first launch the user sees a **login screen** and enters their own provider details (server URL + username + password). Accounts change often (e.g. 24-hour test accounts), so switching or replacing accounts must be quick. Legally the app is a neutral player, like VLC or IPTV Smarters; the user is responsible for the content their account gives access to.

Requirements stated by the owner: **responsive**, **fast**, **clean and extensible architecture**, **industry best practices**.

The household watches content in **French, Arabic and English**, plus content in other languages when it has subtitles (OD-01). The menus are in **English and French** in v0.1 (OD-02).

## 2. Target devices
| Device | Platform | Notes |
|---|---|---|
| LG smart TV | webOS browser in v0.1, if it passes the go criteria at the Step A go/no-go. A packaged .ipk via LG Developer Mode only if it fails them (OD-02 D-9); otherwise Later. | Remote control: D-pad plus the Magic Remote pointer. Back key code 461. Model and webOS version are detected by the G0a probe (OD-02 D-7). |
| CHiQ Android TV | Android TV / Google TV. In v0.1, the **`DIST-07` WebView launcher**: a thin APK with no app code that opens the hosted web app (OD-02 D-2). A native ExoPlayer/Media3 APK is Later. | Sideloaded with adb, which already works from the laptop. The launcher APK is built in GitHub Actions and signed on the laptop (OD-02 D-3). |
| iPhone | iOS Safari (website, "Add to Home Screen"), reached over the tailnet at home and away | No Mac is available, so a native iOS build isn't possible. Safari plays HLS natively; it can't play `.mkv`. |
| Laptop / desktop | Any modern browser | For development and occasional use. |

## 3. Provider API facts (measured on a real account, 2026-12-07)
The provider speaks the **Xtream Codes API**, the de-facto standard for IPTV panels.
- Base: `http://<host>:<port>/player_api.php?username=U&password=P[&action=...]`
  - No action: `user_info` (status, exp_date, is_trial, max_connections, allowed_output_formats) and `server_info` (url, port, https_port, server_protocol, timezone).
  - `get_live_categories`, `get_vod_categories`, `get_series_categories`
  - `get_live_streams[&category_id=X]`, `get_vod_streams[&category_id=X]`, `get_series[&category_id=X]`
  - `get_vod_info&vod_id=X`, `get_series_info&series_id=X`
  - Standard (not yet observed): `get_short_epg&stream_id=X&limit=N`, `get_simple_data_table&stream_id=X`, `xmltv.php` (full EPG), catch-up `/timeshift/U/P/<duration>/<start>/<id>.ts`
- Stream URLs:
  - Live: `http://host:port/live/U/P/<stream_id>.m3u8` (or `.ts`)
  - Movie: `http://host:port/movie/U/P/<vod_id>.<container_extension>`
  - Series episode: `http://host:port/series/U/P/<episode_id>.<ext>`
  - Each responds with **302** to a load-balancer URL carrying a short-lived encrypted token (`/play/vod/<token>.mp4?lvtoken=...`). The token changes on every request, so the original URL must be re-requested each time. Range requests (206) work.
- Playlist (M3U) alternative: `get.php?username=U&password=P&type=m3u_plus&output=m3u8|ts`
- **CORS: `Access-Control-Allow-Origin: *`** on API responses, so browsers can call the API directly. (CORS on the stream chain is checked in Step A, G0-4.)
- **Plain HTTP only.** The advertised `https_port` returns Cloudflare 521, so it doesn't work. Pages served over HTTPS can't load these streams (mixed content).
- `allowed_output_formats`: `m3u8`, `ts`. `max_connections`: **1** (only one stream at a time per account).
- Catalogue size on this account: **71,234 movies** (73% mp4, 27% mkv, some avi), **8,573 series**, about 17 KB of live categories. A full `get_vod_streams` response is **24 MB of JSON**; `get_series` is 6.5 MB.
- About 350 categories (181 live, 103 film, 67 series) whose names mix language prefixes, bilingual English and Arabic names and several subtitle and dubbing markers. The provider sends no audio or subtitle track information (OD-01).
- Item fields include `stream_icon` / `cover` (often TMDB URLs such as `image.tmdb.org/t/p/w400/...`), `rating`, `added`, `category_id`, `container_extension`, `tmdb` id.
- Different providers may be slower or larger, and some only offer M3U playlists. The design should allow **other source types later** (M3U URL, Stalker portal), so the source layer must be pluggable.

## 4. Infrastructure available
Facts as of the read-only preflight on 2026-12-07 (OD-05).
- **Home server**: Lenovo ThinkCentre M920q running **Proxmox VE 9.3** (9.3.1 at the preflight; host `pve1`, LAN `<pve1-address>`, bridge `vmbr0`, SSH works from the laptop).
  - Intel i7-9700 (8 cores, 8 threads), 31 GB RAM, about 455 GB ZFS (`local-zfs`) plus `local` directory storage.
  - Intel UHD 630 iGPU at `/dev/dri/renderD128`. It can be passed into an LXC for ffmpeg transcoding through **VAAPI** (not Quick Sync; 06 R-7, CTO C-14).
  - At the preflight: no VMs or containers, no templates, Tailscale not installed on the host (it goes inside CT 110 only), Proxmox firewall disabled, and **no backup target other than the same disk** (OD-05). Step A creates CT 110 `salon` at `<salon-address>` (06 §1).
- **Home LAN**: one /24 network, `<lan-subnet>` (FRITZ!Box router).
- **Tailscale**: the owner has a tailnet (the laptop is on it). The iPhone and the server join it, so the app can be reached securely from outside the home without exposing anything publicly. Placeholder in documents: `salon.<tailnet>.ts.net`.
- **Laptop** (dev machine): Linux Mint 22.3, no sudo in automation. The ufw firewall is active.
  - **Node.js 26.14** and the **GitHub CLI `gh`** (logged in) are installed (OD-05).
  - **No JDK** (`keytool` and `apksigner` are missing; OD-05 corrects the earlier note of a JDK 17). A JDK is needed only to sign the Android app. (amended 2027-01-01: a Temurin JDK 17 and the Android build-tools are in the home folder, `INF-4a`)
  - The Android SDK tools with adb, and an Android 13 emulator, are in user space (as noted at the project start; the emulator wasn't re-checked at the preflight).

## 5. Ideas already discussed with the owner (historical)
These were the starting ideas. Sections 6 and [`decisions-log.md`](decisions-log.md) OD-03 replaced them with the release plan Step A / v0.1 / v0.2 / Later.
- Server extras:
  1. Hosts the web build over plain HTTP for every device (LAN plus Tailscale). **Adopted** (§6).
  2. Optional **ffmpeg relay** (VAAPI) that remuxes or transcodes `.mkv`/HEVC to HLS so the iPhone can play everything. It stores nothing; it only passes the stream through while you watch. **Later.**
  3. Optional **sync** of favourites, watch history and resume points across devices. **Later.**
  4. Optional **catalogue search index** on the server. **v0.2** (built on request, not nightly; ADR-0011).
- Credentials never leave the user's devices, except to the provider and (optionally) to the owner's own server, in memory only (OD-02 D-10).
- The first scope idea (login with multiple saved accounts, Live TV, Movies, Series, search, favourites, resume, a remote-friendly player) is now split between v0.1 (everything but search) and v0.2 (search, logging in on the TV from the phone). French menus moved into v0.1; the Arabic interface with right-to-left layout stays Later.

## 6. Owner decision (2026-12-07): web app first, served from the M920q
- **The first release (now v0.1, OD-03) is one web app**, hosted on the M920q (LXC) over plain HTTP. Devices reach it on the LAN, and through Tailscale when away. It must run well on **all** devices:
  - iPhone: Safari (Home Screen app)
  - LG: the webOS browser
  - CHiQ: the system WebView, through the `DIST-07` launcher (OD-02 D-2)
  - laptop: any browser
- **Native shells come later, as extensibility,** not in v0.1 scope:
  - an Android TV APK with a native player for mkv (the `DIST-07` launcher is the exception: a thin shell with no app code, in v0.1)
  - an LG .ipk (thin shell), brought forward only if the LG browser fails its go criteria (OD-02 D-9)
  The architecture must make adding them cheap: same web app, platform adapters for player, keys and storage.
- The laptop is slow: **no Android Studio**. APKs are built with command-line tools (Gradle) **in GitHub Actions** on the public repository `salon` (OD-12, which replaced OD-02 D-3's private repository; the build container CT 112 isn't needed), not in an IDE on the laptop. Signing happens on the laptop.
- Consequence: the server is **required** for v0.1, since it hosts the app. In v0.1 it runs Caddy only (production and staging sites). The companion service (search, phone-to-TV login) arrives in v0.2; the relay and sync stay optional and Later.

## 7. Team conventions
- All deliverables are Markdown files in `docs/` (Architecture Decision Records go in `docs/adr/NNNN-title.md`). Agents start from [`AGENTS.md`](../AGENTS.md) and one brief per work item in [`briefs/`](briefs/README.md).
- Never write real credentials, server hosts or personal data into documents. Use placeholders such as `http://provider.example:8080`, `<provider-host>`, `USER`, `PASS`, `<lan-address>` and `<tailnet>`.
- Be concrete and opinionated. Recommend one option and justify it; list alternatives only briefly. Flag uncertainties explicitly (UNVERIFIED) instead of guessing.
