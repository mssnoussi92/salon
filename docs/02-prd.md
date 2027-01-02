# 02 — Product Requirements Document (PRD)

| | |
|---|---|
| **Stage** | Requirements (planning only, no code) |
| **Role** | Product Owner |
| **Date** | 2026-12-07 (v1); consolidated the same day with owner decisions OD-01 to OD-05 and the CTO review (v2) |
| **Status** | v2, consolidated. The owner decisions in [`decisions-log.md`](decisions-log.md) outrank this document ([`README.md`](README.md), precedence rule). Amended 2026-12-20 (`DOC-0020`) for OD-14 and OD-15: `ACC-05` moves to v0.1, `ACC-14` gets a v0.1 lite, `NAV-08` a v0.1 lite; new epic E12 (US-65 to US-69); §5.1's CSS row. Amended 2026-12-21 (`DOC-0012b`) for OD-16 and OD-17: the phone-to-TV handoff comes forward to round 14 with several accounts at once (`ONB-05`, `SRV-19`, J2, US-05, US-08, US-09); new story US-70, previous and next film (`MOV-14`). Amended 2026-12-22 for OD-20 and OD-21 (`PERS-11`, `MOV-13`, L9, Q18), and for OD-22: what follows from the pictures (US-09 AC4, US-16 AC2, US-23 AC2, US-26 AC2, US-27 AC1, AC2 and AC4, US-29 AC3, US-33 AC2, US-40 AC2, US-65 AC1, AC2, AC3 and AC5, US-69 AC1, §5.1's fonts, placeholder and logo rows), and the changes the owner said yes to, J1 to J18 of UX §5.4 (US-05 AC9, US-09 AC1, US-12 AC3 and AC5, US-16 AC1 and AC2, US-34 AC1 and AC2, US-42 AC1 and AC3, US-63 AC1, US-65 AC1, US-66 AC1, US-69 AC1, US-70 AC1 and AC9). Amended 2026-12-23 for what the second pictures settled: US-23 AC2, US-34 AC1, US-35 AC1, US-65 AC3 and AC5, US-70 AC6; for OD-23, the search in every account: `ACC-14`, US-37 AC3, US-69 AC7; and for OD-24 to OD-26 (`CORE-20`): new story US-71, one card per film and per series (`MOV-08`, `ACC-14`, US-69 AC3 and AC7, US-70 AC2). Proposed 2026-12-24 with its design: the story US-64, smart categories (`PERS-10`, `MOV-03`, `HOME-04`, `HOME-05`). Amended 2026-12-24: US-64 AC7 (OD-27), US-37 AC4 (one more refresh after a change of the rules, AM-40), and the idle screensaver is `PERS-12`. Added 2026-12-25 with their design (OD-29, OD-30, [ADR-0024](adr/0024-salon-categories.md)): the stories US-72, Salon's own categories (`PERS-13`), and US-73, the film database (`MOV-15`); with them US-58 AC1, US-64 AC2 and AC3, L7 and L8; US-73 AC5 the same day for OD-31. |
| **Inputs** | [`00-context.md`](00-context.md), [`decisions-log.md`](decisions-log.md), [`08-cto-review.md`](08-cto-review.md), [`adr/0019-content-languages.md`](adr/0019-content-languages.md), and the historical discovery documents in [`01-discovery/`](01-discovery/) |
| **Feeds** | Architect, tech lead (stack), UX/UI designer, QA, delivery plan |

**Product name: Salon** (OD-04). It means the living room in French, and the same word (صالون) is used in Arabic. The earlier working names are retired. Technical identifiers are lowercase `salon`: the container `salon` (CT 110), the tailnet name `salon.<tailnet>.ts.net`, paths under `/srv/salon` and `/etc/salon`, the env prefix `SALON_`, and the IndexedDB databases `salon-library`, `salon-cache` and `salon-diag`.

**How to read this document**
- **Feature IDs are stable.** They come from the feature brainstorm (it uses `PLY`, not `PLR`, for the player). IDs added here are marked **(new)**. An ID is never renumbered or reused.
- **MoSCoW** and the **release slices** (Step A, v0.1, v0.2, Later) are defined in §3.1. The old R1 / R2 / R3 slicing is gone (OD-03). "Later (was R2)" in the catalogue is the old order; 07 §6 replaces it (OD-20).
- **UNVERIFIED:** marks an assumption we haven't tested yet. Most of these are checked by **G0a**, the device test in Step A, or by **G0b** inside v0.1 (§9.1).
- **"Per device"** means per browser origin: the app's storage belongs to the exact address (scheme + host + port) a device uses to open it.
- Placeholders only: `http://provider.example:8080`, `USER`, `PASS`, `<server-lan-address>` (CT 110 on the home LAN), `<tailnet>`.
- Text changed after the CTO review carries a short note such as "(amended, OD-01)" or "(C-7)" where the reason isn't obvious. Superseded text has been replaced, not kept beside the new version.

---

## 0. Summary

**v0.1 "Watch" in one sentence.** One static web app is served by Caddy from a small container (CT 110) on the M920q, over plain HTTP on the LAN and the tailnet. It opens in the LG TV's web browser, on the CHiQ through a tiny WebView launcher, in Safari on the iPhone (as a Home Screen app) and in laptop browsers. It supports Xtream Codes accounts only and covers:
- several saved accounts, typed or pasted, replaced in place without losing the library
- a first-run step, **"What does your family watch?"**, that hides the categories in languages the household doesn't watch
- Live TV, Movies and Series, with **language chips** (FR, AR, EN, Sub, Dub AR) on titles
- favourites and resume
- a player built for the remote, which picks French, Arabic or English audio and turns subtitles on when the audio is in another language
- menus in **English and French**

**Both TVs come first:** they go to production as soon as they pass, then the iPhone follows (OD-03).

**v0.2 adds the companion service** on the same server: logging in on the TV from the phone (the first v0.2 item), search across the whole catalogue (Arabic-aware), export and import of the library, faster scrolling and the device report.

**Later (not in v0.1 or v0.2):** sync between devices, the mkv relay, a native APK player, the TV guide grid and catch-up, profiles, kids and guest modes and the PIN, Arabic menus (right-to-left), M3U sources, and the packaged LG app, unless the LG browser fails G0a (§9.1).

**Step A comes before v0.1:** the server bootstrap with a production and a staging channel, and **G0a**, a hand-written probe page opened on all four devices (§9.1).

### Key PO decisions

| # | Decision | Why |
|---|---|---|
| D1 | **v0.1 is the hosted web app** (`00-context.md` §6). On the CHiQ it runs inside a tiny WebView launcher (`DIST-07`) that holds no app code (OD-02 D-2). A native APK with its own player comes Later. | Owner decision; one codebase; updates reach every device with no action on the device. Android TV browsers commonly turn the D-pad into a mouse cursor and swallow Back (CTO M-6). |
| D2 | **(amended, OD-03) The v0.1 server only serves files:** Caddy with a production site and a staging site. **The companion service arrives in v0.2**, with two jobs: the phone-to-TV handoff (`SRV-19`, first) and the whole-catalogue search index (`SRV-07` lite). **Credentials stay in server memory only and are never written to disk** (OD-02 D-10). | The smallest useful first release. Both companion jobs remove real pains (typing passwords with a remote, searching 71,000 films on a weak TV), but watching comes first. |
| D3 | **Search covers the whole catalogue and runs on the server (v0.2).** No device ever downloads the full 24 MB film list. If the companion is down, search covers the categories cached on the device, and says so. v0.1 has no search: you browse by category, sort A–Z or by date added, and the language step trims the catalogue to what the household watches. | A 24 MB `JSON.parse` on a 2021 LG browser risks the page being killed (research §2.9). |
| D4 | **The library doesn't depend on the account** (`LIB-05`) from the first day. Items are keyed by provider host + kind + id, never by username. The content-language choices are keyed the same way. | 24-hour trial accounts churn daily. Adding this later would mean migrating everyone's data. |
| D5 | **MKV and AVI on the iPhone use "Open in VLC"** (`PLY-13`, v0.1). The ffmpeg relay comes Later. | It costs about a day, versus weeks for the relay. |
| D6 | **On LG, zapping uses Up/Down, and there is no number entry before Later.** | LG doesn't pass CH± or the number keys to apps (research TL;DR 1). |
| D7 | **(amended, OD-02) English and French menus in v0.1** (`I18N-02`), with every string in translation files from the start. The language follows the device, with an override in Settings. Arabic menus with a right-to-left layout come Later; the CSS uses direction-neutral properties from the start, so they need no layout rewrite. | The owner chose French in v0.1 (about 1 day of work). |
| D8 | **Accounts, favourites, resume points and language choices are stored per device.** Sync comes Later. A JSON export and import is the safety net from v0.2 (`LIB-08`). | Keeps v0.1 small; sync needs credential decisions. G0a checks that TV storage survives a power-off (§9.1). |
| D9 | **Adult categories are hidden by default.** There is no PIN in v0.1 (OD-02 D-13). | Cheap protection on shared family TVs. |
| D10 | **Each device always uses one fixed address.** TVs: `http://<server-lan-address>/`. iPhone and laptop: `http://salon.<tailnet>.ts.net/`. Production has no port in the URL; the staging copy on `:8080` is for testing only (C-10). | Browser storage belongs to the address. If the address changes, the device loses its accounts and library. |
| D11 | **(amended, CTO M-1) Gate 0 is split.** **G0a** (Step A) is a hand-written probe page with no toolchain, opened on all four devices, plus provider probes from the laptop; its go/no-go settles the LG and CHiQ routes. **G0b** (inside v0.1) proves that the real build boots, survives a 2,000-item category and plays an MP4 on both TVs. | The riskiest assumptions are tested first, and cheaply (§9.1). |
| D12 | **(new, OD-01) Content languages: French, Arabic and English, plus other languages when they're subtitled.** A "What does your family watch?" step hides the rest (US-63). The player prefers FR → AR → EN audio and turns on AR → FR → EN subtitles for other languages (US-44). Titles carry language chips (US-29). Search is Arabic-aware from its first release (US-38, v0.2). | The provider has about 350 categories in many languages, named with no single scheme. Prefix-only hiding isn't enough. |
| D13 | **(new, OD-04) The product is called Salon.** | Neutral and short, and the same word in French and Arabic. |

---

## 1. Vision, goals, non-goals, success metrics

### 1.1 Vision
> **One calm, fast player for the whole household on every screen. Bring your own account; nothing is included.**

For a household that watches IPTV in French, Arabic and English on an LG TV, an Android TV, an iPhone and laptops, Salon is a **content-free** player. It works the same way on every screen, survives daily account changes without losing anything, shows only the languages the household watches, and stays fast on weak TVs. TiviMate, Smarters and IBO each cover only some of these devices, and some charge per device. Salon covers **LG, Android TV and the iPhone with one app**. It has no paywall and no ads, and it sends nothing to third parties.

### 1.2 Goals

| # | Goal | What "done" looks like (v0.1 unless stated) |
|---|---|---|
| G1 | Replace the household's third-party IPTV apps on all four device types | The owner uses only Salon for two weeks once v0.1 reaches the iPhone (M11) |
| G2 | Fast on weak TVs | The performance budgets in §5.1 are met on the reference TV |
| G3 | Changing accounts is painless | v0.1: replacing an account in place keeps favourites, progress and language choices. v0.2: sending a new account from the phone to a TV and watching again takes **≤ 2 min** (M7) |
| G4 | Never a dead end | Every failure shows a specific message with a next step (M9) |
| G5 | Private and content-free | Nothing ships with the app. Credentials go only to the provider (and, from v0.2, to the owner's server, in memory only) (M10) |
| G6 | Extensible | Native shells and new source types (M3U) can be added Later without rewriting the features (§5.9) |
| G7 | **(new, OD-01) The catalogue speaks the household's languages** | After the language step, the lists show French, Arabic, English and subtitled categories plus the "not sure" ones, and subtitles turn on by themselves for other-language content where the device exposes them (M14) |

### 1.3 Non-goals
- **No content of any kind:** no playlists, demo servers, logos, provider names, "recommended providers" or links to buy a subscription (§7).
- **No public service:** no internet exposure, no other households, no store publication, no sharing of accounts.
- **No native iOS app** (there's no Mac). The iPhone gets the web app.
- ~~No feature race with TiviMate or OTT Navigator.~~ **Replaced by OD-09 (2026-12-12):** Salon aims to be better than the other IPTV apps, not limited to the provider's data (subtitles from other sources, smart categories, recommendations later). Every feature still works on every screen.
- **No third-party analytics, crash reporting or CDNs.**
- **Not in v0.1 or v0.2** (planned Later, see §3): sync, relay and transcoding, native shells other than the CHiQ launcher, the TV guide grid, catch-up, profiles and the parental PIN, the Arabic interface (right-to-left), number entry and colour keys, M3U and Stalker sources, picture-in-picture, Chromecast, phone notifications, HTTPS mode.
- **Not planned:** recording (DVR) is parked as a [DECIDE] item for legal and storage reasons. Films and episodes kept on the phone are in the plan since OD-21. Multiview is impossible on 1-connection accounts.

### 1.4 Success metrics (v0.1, and v0.2 where stated)
There's no telemetry, by design (`SEC-01`). We measure in two ways:
- **Automatic timings:** the on-device performance log (`DIAG-10`).
- **A manual acceptance protocol:** at least 10 samples per metric per device. Zap time and time to first frame are measured from a 60 fps phone video of the screen.

**Reference TV:** the slower of the two TVs, decided at G0a. The provider's own delay is recorded separately, so the app isn't blamed for it.

| # | Metric | Target | How it's measured |
|---|---|---|---|
| M1 | Cold start to an interactive Home, with a warm cache (reference TV) | P50 ≤ 2.5 s · P90 ≤ 4 s | `DIAG-10`, 10 launches |
| M2 | Live **time to first frame (TTFF)** | P50 ≤ 3 s · P90 ≤ 5 s | `DIAG-10`, 20 starts across 5 categories |
| M3 | **Zap time** (key press to first frame of the new channel) | P50 ≤ 3 s · P90 ≤ 5 s (feasibility UNVERIFIED, U13) | 60 fps video, 20 zaps |
| M4 | VOD time to first frame (MP4) | P50 ≤ 4 s · P90 ≤ 7 s | `DIAG-10`, 10 titles |
| M5 | Focus response (key press to visible focus move) | P50 ≤ 100 ms · P90 ≤ 150 ms | 60 fps video, 20 moves on a 2,000-item grid |
| M6 | **(v0.2)** Search response (after the user stops typing) | P90 ≤ 1 s | `DIAG-10`, 20 queries |
| M7 | Replacing an account and watching again | **v0.2:** ≤ 2 min end to end (phone, then 1 TV, then watching). **v0.1:** recorded as a baseline (typing on the TV) | Timed task, done by the owner |
| M8 | Plays that start without a manual retry. Excludes provider-side failures (expired account, provider down, title removed) and formats the device can't play. | ≥ 95 % | `DIAG-10` counters over 2 weeks of household use |
| M9 | Failures that show a specific message (never a generic "Error") | 100 % | QA checklist that triggers each failure in §4, US-51 |
| M10 | Privacy | 0 requests to hosts outside the allowed list; 0 credentials in logs or in the build | Network log of a full session; `SEC-08` |
| M11 | Adoption | The owner uses Salon as the **only** IPTV app on all four device types for 2 weeks in a row | Owner's report, after v0.1 reaches the iPhone |
| M12 | Family usability | A non-technical household member (P3) can open the app, play a favourite channel, zap and get back to Home on each TV, unaided, at the first try | Observed task |
| M13 | Stability | 0 page crashes or forced reloads in a 4-hour live test and a 30-minute browsing test on each TV | QA endurance runs |
| M14 | **(new, OD-01) Language fit** | With the default switches, the owner needs **≤ 15 corrections** (ticks or unticks, all three sections together) to get the category lists they want. UNVERIFIED target, set from the captured catalogue (about 210 of 351 categories kept by the rules). | The owner's count during the first run on the first TV |

---

## 2. Personas and prioritised user journeys

### 2.1 Personas
The full personas are in [discovery §2](01-discovery/feature-brainstorm.md#2-personas-and-jobs-to-be-done). This section sets their priority.

| Persona | Priority | In v0.1? | Main devices | What v0.1 must give them |
|---|---|---|---|---|
| **P1** Owner on the couch | **Primary** | Yes | LG, CHiQ (remote) | Fast zapping, the next episode with one press, replacing accounts without losing favourites (and without typing on the TV, from v0.2) |
| **P2** Owner on the iPhone, away | Secondary | Yes, after both TVs | iPhone via Tailscale | Live TV in a few taps, finishing a film. MKV opens in VLC. Streams come straight from the provider, so the home upload isn't used. |
| **P3** Adult family member (not technical) | Secondary | Yes | TVs | Same channels in the same order, only in the languages they watch, menus in French or English, clear messages, no dead ends |
| **P6** Owner as household admin | Secondary | Partly | Laptop + server | One-command updates that reach every device without touching it; a staging copy to check a version first; a Diagnostics screen |
| **P4** Kids and their parents | Deferred (Later) | Only "adult categories hidden by default" | TVs | Kids profile, bedtime |
| **P5** Guest | Deferred (Later) | No | TVs | Guest mode |

### 2.2 Prioritised journeys
The journeys are defined in [discovery §3](01-discovery/feature-brainstorm.md#3-key-user-journeys). They are ranked here by how often they happen and how much they hurt today.

| Rank | Journey | How often | Shape in v0.1 | Next step |
|---|---|---|---|---|
| 1 | **J3** Zapping live TV | Daily, everyone | Up/Down zapping (CH± where the device delivers it), the channel list over the video, previous channel, now/next when the provider has it. **No number entry on LG.** | Later: number entry and colour keys |
| 2 | **J5** Binge-watching a series | Daily | "Up next" on Home, resume, the next episode plays after a countdown, "Still watching?", subtitles on by themselves for other-language series | Later: skip intro |
| 3 | **J2** Replacing an expiring 24-hour account | Daily while using trials | Replace in place keeps the library and the language choices. The new details are typed on the TV (system keyboard) or pasted on the phone or laptop. | **v0.2:** send from the phone to the TV with a code. Later: sync, so you replace once and every device updates |
| 4 | **J4** Finding a film | Several times a week | Browse the categories left after the language step, sort A–Z or by date added, language chips, the playability badge, VLC on the iPhone | **v0.2:** search across the whole catalogue, Arabic-aware. Later: filters and "recently added" |
| 5 | **J7** Expired account or connection limit reached | Weekly | A specific message, with "Replace" and "Switch account" | Later: who is watching, and take over |
| 6 | **J1** First launch | Once per device | Welcome, login by form or smart paste, the account check card, then **"What does your family watch?"** | **v0.2:** login from the phone. Later: guided setup |
| 7 | **J6** Resuming on another device | Weekly | **Not in v0.1:** each device keeps its own library | **v0.2:** export/import as the workaround. Later: sync |
| 8 | **J8** Kids, **J9** Guest | — | Not before Later | Later |

### 2.3 How the journeys change

**J1 in v0.1: first launch, with the language step** (`ONB-01`, `ONB-02`, `ONB-06`, US-63)
```mermaid
flowchart LR
  W["Welcome<br/>(no account)"] --> F["Add account<br/>form, or smart paste<br/>on phone and laptop"]
  F --> C["Account check card<br/>status, expiry, trial"]
  C -- "Save" --> Q{"Content languages already<br/>chosen for this provider host?"}
  Q -- "no (first account on this host)" --> L["What does your family watch?<br/>4 switches + review list"]
  Q -- "yes (same host, or a replacement)" --> H["Home"]
  L -- "Save and continue" --> H
```

**J2 in v0.1: replace in place** (`ACC-03`, `LIB-05`). Accounts → the expiring account → **Replace details**. On a TV the new details are typed with the system keyboard; on the phone or laptop they're pasted. The account check runs, and on the same host the nickname, favourites, resume points and language choices all stay.

**J2 with the companion: the phone sends its accounts to the TV** (round 14, OD-16; `ONB-05`, `SRV-19`, `ACC-03`)
```mermaid
sequenceDiagram
  participant TV as TV (Salon)
  participant S as M920q companion
  participant P as Phone (Salon)
  participant X as Providers
  TV->>S: Ask for a code (Receive from my phone)
  S-->>TV: Code 482913, valid 10 min
  P->>P: Accounts, Send to TV: tick Trial Tuesday, Backup and Spare (or All)
  P->>S: Send the three accounts with code 482913
  TV->>S: Poll for code 482913 (every 2 s)
  S-->>TV: The accounts (read once, then deleted from memory)
  TV->>X: Check each account (user_info)
  TV->>TV: One row per account with its result: Trial Tuesday new, Backup already here, Spare new
  TV->>TV: Keep 3 accounts: two saved, Backup updated in place
```
When a new trial comes for the server of an expired one, its row offers to take the old account's place, so the household doesn't collect dead accounts (US-05 AC10).

**J3 on LG:** zap with Up/Down while the player is showing and no overlay is open. OK opens the channel list. Left goes back to the previous channel. There's no number entry until Later, when an on-screen number pad arrives.

**J7:** the messages in US-51 cover every branch of the J7 flow (discovery §3). "Who is using the account" and "Take over" need the sync service, so they come Later.

---

## 3. Scope, release slices and feature catalogue

### 3.1 Definitions

**MoSCoW** rates a feature's importance to the product as a whole.

| Code | Meaning |
|---|---|
| **M** Must | The release it's planned for can't ship without it. |
| **S** Should | Important. Either in v0.1 or v0.2 as a candidate for cutting (§3.5), or an early Later item. |
| **C** Could | Valuable. Later, if there's capacity. |
| **W** Won't, in this horizon | Parked, a moonshot or rejected. |

**Release slices** (OD-03, which replaces the R1 / R2 / R3 slicing)

| Slice | Content | Server |
|---|---|---|
| **Step A** "Setup + device test" | Not a release. The CT 110 bootstrap with a **production and a staging channel**. **G0a**: the hand-written probe page at `/probe/` opened on the LG, the CHiQ, the iPhone and the laptop, plus the provider probes (`GZ-03`) from the laptop with the QA account. It ends with the go/no-go on the LG browser and the CHiQ route (§9.1). | Caddy only |
| **v0.1 "Watch"** (the commitment) | The web app on the LG (browser), the CHiQ (`DIST-07` launcher), the iPhone (Home Screen app) and desktop browsers. **Both TVs first:** production as soon as they pass, then the iPhone. **G0b** runs inside it. | Caddy only: static production and staging sites; `/api/*` answers 404 |
| **v0.2** | The companion service: phone-to-TV login (first), whole-catalogue search (Arabic-aware), export/import, fast scrolling, the device report. | + companion, with a production and a staging instance |
| **Later** | Everything else, in the phases of [07 §6](07-delivery-plan.md) (OD-20). "Later (was R2)" and "Later (was R3)" in the catalogue are the old order and no longer count. | + sync database, media container |
| **"v0.1 lite → Later"** | A smaller version ships in v0.1 (described in the notes); the rest comes Later. "v0.2 lite → Later" works the same way. | |
| **"v0.1 cond."** | Built in v0.1 only if G0a shows it's needed: `I18N-06` (bundled Arabic font), and `DIST-02` with `SRV-14` (packaged LG app) if the LG browser fails a go criterion (OD-02 D-9). | |

### 3.2 Release roadmap
```mermaid
flowchart LR
  A["Step A<br/>CT 110: Caddy, production + staging<br/>G0a probe on 4 devices<br/>provider probes<br/>LG and CHiQ go/no-go"] --> V1["v0.1 Watch<br/>both TVs first, then the iPhone<br/>language step, track preferences<br/>English + French menus<br/>CHiQ launcher, G0b<br/>server: Caddy only"]
  V1 --> V2["v0.2<br/>companion (production + staging)<br/>phone-to-TV login first<br/>whole-catalogue search, Arabic-aware<br/>export/import, device report"]
  V2 --> L["Later<br/>sync, mkv relay, native APK,<br/>PIN, EPG grid, catch-up, profiles,<br/>Arabic menus, M3U, packaged LG app"]
  A -. "LG browser fails a go criterion (D-9)" .-> IPK["Packaged LG app<br/>comes forward into v0.1"]
```

### 3.3 v0.1 at a glance
```mermaid
flowchart LR
  subgraph LAN["Home LAN"]
    LG["LG TV<br/>web browser"]
    ATV["CHiQ Android TV<br/>DIST-07 WebView launcher"]
    subgraph M920q["M920q (Proxmox)"]
      CT["CT 110 salon<br/>Caddy: production site (port 80)<br/>and staging site (port 8080)<br/>static files only in v0.1"]
    end
  end
  iPh["iPhone<br/>Safari Home Screen app"] -- "Tailscale" --> CT
  PC["Laptop<br/>browser"] --> CT
  LG --> CT
  ATV --> CT
  LG -- "API + streams, direct" --> PRV["IPTV provider<br/>(the household's own Xtream account)"]
  ATV -- "API + streams, direct" --> PRV
  iPh -- "API + streams, direct" --> PRV
  PC -- "API + streams, direct" --> PRV
```
- **Video never passes through the server**, and in v0.1 the server never sees a credential.
- **If the server is off, the app doesn't open** on any device. That's a consequence of the web-first decision, accepted by the owner (Q13). A native APK (Later) removes this dependency on the CHiQ.
- **Production and staging** (OD-02 D-4, CTO B-1): production answers at `http://<server-lan-address>/` and `http://salon.<tailnet>.ts.net/`; staging answers at the same two names on port `8080`. Staging is where a build is checked before the same build is promoted to production, **with the QA account only** (OD-02 D-8). Household devices never open staging, because each address has its own storage.
- **v0.2** adds the companion in the same container, as two instances (production and staging). It fetches the full lists from the provider on demand to build the search index, with the credentials in memory only.

### 3.4 Explicitly out of v0.1
**In v0.2, not v0.1** (OD-03):
- the companion service: no Node process on the server in v0.1
- logging in on the TV from the phone (`ONB-05`, `SRV-19`): built in round 14, before the rest of the companion (OD-16)
- search (`SRCH-01`, `SRCH-02`, `SRCH-03` lite, `SRCH-10`, `SRV-07` lite)
- export and import of the library (`LIB-08`)
- faster scrolling while a key is held (`NAV-06`)
- the device capability report on the Diagnostics screen (`DIAG-05`); the G0a probe records the same facts in Step A

**Later** (neither v0.1 nor v0.2):
- sync across devices (`SYNC-*`)
- the relay and transcoding (`SRV-02`–`SRV-06`)
- native shells (`DIST-01`, `DIST-02`), except the CHiQ launcher (`DIST-07`, v0.1) and the packaged LG app if G0a brings it forward (D-9)
- the EPG grid and catch-up (`EPG-02`+, `CU-*`)
- profiles, kids and guest modes, and the PIN (`PAR-01`, `PAR-03`–`PAR-10`; OD-02 D-13)
- the Arabic interface with a right-to-left layout (`I18N-03`)
- number entry and colour keys (`LIVE-03`, `NAV-04`)
- several favourite lists (`LIVE-09` full)
- watch history (`LIB-04`)
- "recently added" rows (`HOME-03`)
- filters (`MOV-03` full)
- downloaded (external) subtitles (`PLY-07`)
- picture-in-picture and casting
- M3U and Stalker sources
- notifications outside the app
- HTTPS mode (`SRV-12`, costed in ADR-0018)

### 3.5 v0.1 cut order
If v0.1 runs late, cut these **Should** items in this order. Each one moves to v0.2 or Later without breaking another story. **Musts are never cut, and neither are the owner's decisions:** the language step (US-63), built-in subtitles (`PLY-05`), preferred languages (`PLY-06`), French menus (`I18N-02`), mixed-direction titles (`I18N-05`), the CHiQ launcher (`DIST-07`) and the adult lock (`PAR-02` lite).
1. `MOV-05` clean titles: show the provider's raw names instead. **The language chips stay**, because they come from the category classifier in US-63.
2. `EPG-01` now/next (it's also hidden by itself if G0a shows `get_short_epg` doesn't work)
3. `SER-04` / `SER-05` autoplay of the next episode and "Still watching?" for episodes (the 4-hour live check in US-47 stays)
4. `LIVE-05` previous channel
5. `PLY-04` the audio track menu. The automatic audio choice (`PLY-06`) and the subtitle menu (`PLY-05`) stay; the menu shares their code, so the saving is small.
6. `NAV-05` media keys: the on-screen controls already do everything

(amended, OD-01 / OD-03) Previously on this list and now elsewhere: `PLY-05` is a Must; `LIB-08`, `NAV-06` and `DIAG-05` moved to v0.2; `PERS-01` became part of US-63, a Must.

**Order inside v0.1 (OD-03):** the v0.1 Musts pass on the LG browser and the CHiQ launcher → production for the TVs → the iPhone Home Screen app and desktop browsers → v0.1 complete.

### 3.6 Feature catalogue

#### Onboarding (ONB)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| ONB-01 | Content-free welcome | M | v0.1 | |
| ONB-02 | Xtream login form | M | v0.1 | Cleans up the URL that was typed in |
| ONB-03 | Smart paste | M | v0.1 | Manual paste only: reading the clipboard automatically isn't possible over HTTP |
| ONB-04 | Remote-friendly keyboard | C | Later (was R3) | v0.1 uses the system keyboard; `ONB-05` (round 14) avoids typing |
| ONB-05 | Log in on the TV with your phone, with one or several saved accounts | M | v0.2, **round 14** (OD-16) | **Narrowed:** a one-time code through `SRV-19`, kept in memory only. Doesn't need sync. **The companion's first item** (OD-03): typing accounts on a TV is the biggest remaining pain. (amended 2026-12-21, OD-16) The phone ticks the saved accounts to send, with "All"; the TV checks each one and the person keeps all or some; a known account is updated, not copied (US-05). |
| ONB-06 | Account check before saving | M | v0.1 | |
| ONB-07 | Guided first-run setup | C | Later (was R2) | The content-language step (US-63) is the only first-run step in v0.1 |
| ONB-08 | Remote cheat-sheet | S | Later (was R2) | |
| ONB-09 | Restore from backup | C | Later (was R3) | v0.2 has the import in `LIB-08` |

#### Accounts and sources (ACC)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| ACC-01 | Multiple saved accounts | M | v0.1 | At least 20 per device |
| ACC-02 | Quick switch | M | v0.1 | ≤ 4 presses; ≤ 3 later with `NAV-07` |
| ACC-03 | Replace in place | M | v0.1 | |
| ACC-04 | Expiry countdown | M | v0.1 | |
| ACC-05 | Switch to another account when one fails | S | v0.1 (OD-14; was Later) | (amended 2026-12-20) Other sources: when a stream fails, Salon finds the same film, episode or channel in the other saved accounts and offers it ("Ask me"), switches by itself (the default since OD-22, J9), or does nothing, by a setting (US-65, US-66; [ADR-0020](adr/0020-several-accounts-together.md) §3). The messages in `DIAG-03` still offer "Switch account". |
| ACC-06 | Accounts health board | C | Later (was R2) | |
| ACC-07 | Archive expired accounts | C | Later (was R3) | |
| ACC-08 | Several server URLs per account | C | Later (was R2) | |
| ACC-09 | Per-account options | C | Later (was R3) | A custom User-Agent only works in native shells |
| ACC-10 | M3U playlist source | S | Later (was R3) | The source layer must allow it from v0.1 (§5.9) |
| ACC-11 | Local M3U file | C | Later | |
| ACC-12 | Stalker portal source | W | Later | Needs native HTTP or a server proxy |
| ACC-13 | Trial journal | W | Later | |
| ACC-14 | [MOONSHOT] One catalogue across several providers | W | v0.1 lite → companion | (amended 2026-12-20, OD-14, OD-15) v0.1 lite: the account chooser with **All accounts** by default, grouped Live TV, Home from every account, one rail across the accounts for Movies and Series (US-67, US-68, US-69; [ADR-0020](adr/0020-several-accounts-together.md)). ~~One card per title waits for the companion (OD-14 step 3).~~ (amended 2026-12-23, OD-23) The search of v0.2 covers every account that takes part, from its first day (US-37). (amended 2026-12-23, OD-24) One card per film and per series comes in v0.2, on the device (US-71). |
| ACC-15 | Protected credential storage | M | v0.1 → Android app | v0.1: the browser's storage for the app's address, with honest limits (§5.6). (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) In the Android app: Android's Keystore, before its first real install (`AND-03b`). A server vault, if approved: Later. |

#### Navigation and remote input (NAV)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| NAV-01 | Spatial D-pad navigation | M | v0.1 | On desktop, the arrow keys stand in for the D-pad |
| NAV-02 | Consistent Back key | M | v0.1 | An app-managed screen stack plus one history "trap" entry (US-12, ADR-0006). Includes "Back jumps to the top of a long grid" (US-12 AC5). |
| NAV-03 | Magic Remote pointer | M | v0.1 | |
| NAV-04 | Colour-key shortcuts | S | Later (was R2) | UNVERIFIED whether browsers deliver these keys |
| NAV-05 | Media keys | S | v0.1 | Where the browser or the Android app delivers them |
| NAV-06 | Fast scrolling | S | v0.2 lite → Later | v0.2: scrolling speeds up while a key is held. Later: A–Z letter rail. ("Back jumps to the top" moved to `NAV-02`, US-12 AC5.) |
| NAV-07 | Global quick menu | C | Later (was R2) | |
| NAV-08 | Touch gestures | C | v0.1 lite → Later (OD-14 item 2) | (amended 2026-12-20) v0.1 lite: in the player, double-tap to seek, a vertical swipe for the volume, a sideways swipe on live (US-42c). Swipe down to close and pinch stay Later. |
| NAV-09 | Keyboard shortcuts | C | Later (was R2) | |
| NAV-10 | Voice input | C | Later | Needs a native shell. iPhone keyboard dictation already works. |
| NAV-11 | Phone as a remote | C | Later | |
| NAV-12 | Gamepad | W | Later | |
| **NAV-13** (new) | UI mode detection (TV / touch / desktop), with a manual override | M | v0.1 | See US-15 |

#### Home and discovery (HOME)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| HOME-01 | Home rows | M | v0.1 lite → Later | v0.1: Continue watching, Up next, favourite channels, films and series, and section tiles (the Search tile arrives with search in v0.2). Later: "recently added" rows. |
| HOME-02 | Content-language filter: "What does your family watch?" | M | v0.1 | **Owner decision OD-01.** One step after the first login on a provider host, plus Settings → Content languages. Merged with `PERS-01` into US-63. Replaces the prefix-only filter, which isn't enough for this provider. |
| HOME-03 | Recently added | S | Later (was R2) | Built from the server index (v0.2 or later) |
| HOME-04 | Top-rated rows | S | v0.2 | Comes with smart categories (`US-64`, OD-09) |
| HOME-05 | Genre rows | S | v0.2 | Comes with smart categories (`US-64`, OD-09), where the provider gives genres |
| HOME-06 | Hero banner | C | Later (was R3) | |
| HOME-07 | Surprise me | C | Later (was R3) | |
| HOME-08 | "On now" events | C | Later | Needs the EPG service |
| HOME-09 | Editable Home | C | Later (was R3) | |
| HOME-10 | Duplicate grouping | C | Later (was R3) | |
| HOME-11 | "Because you watched" | W | Later | |
| HOME-12 | [MOONSHOT] Collections | W | Later | |
| HOME-13 | [MOONSHOT] Year in review | W | Later | |

#### Live TV (LIVE)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| LIVE-01 | Channel browser | M | v0.1 | Shows the current programme only if `EPG-01` works |
| LIVE-02 | Full-screen zapping | M | v0.1 | Up/Down in the player on every device; CH± where it's delivered |
| LIVE-03 | Number entry | S | Later (was R2) | Number keys where they're delivered, and an on-screen number pad on LG |
| LIVE-04 | Channel list over the video | M | v0.1 | |
| LIVE-05 | Previous channel | S | v0.1 | |
| LIVE-06 | Info banner | M | v0.1 | Name, number, logo and clock; now/next when `EPG-01` is available |
| LIVE-07 | Fast zap tuning | M | v0.1 | Includes waiting for the last of several quick presses before tuning |
| LIVE-08 | Auto-reconnect | M | v0.1 | |
| LIVE-09 | Favourite channel lists | M | v0.1 lite → Later | v0.1: one "Favourites" list. Later: several named lists. |
| LIVE-10 | Custom numbering | C | Later (was R2) | |
| LIVE-11 | Choice of live format | S | Later (was R2) | v0.1 uses `m3u8` only |
| LIVE-12 | Quality grouping | C | Later (was R3) | |
| LIVE-13 | Logo fallback | S | v0.1 | |
| LIVE-14 | Zap history | C | Later (was R2) | |
| LIVE-15 | Start on the last channel | C | Later (was R2) | Off by default, because of the single connection |
| LIVE-16 | Live preview while browsing | C | Later | Would use the single connection |
| LIVE-17 | Dead-channel detection | C | Later (was R3) | |
| LIVE-18 | Radio mode | C | Later (was R3) | |
| LIVE-19 | Programme reminders | C | Later (was R3) | |
| LIVE-20 | Pause live | C | Later | |
| LIVE-21 | [MOONSHOT] Multiview | W | Later | |
| LIVE-22 | [DECIDE] Personal DVR | W | Later | Parked for legal and storage reasons |
| LIVE-23 | Event/PPV handling | C | Later | |
| LIVE-24 | [MOONSHOT] Best-source picker | W | Later | |

#### EPG and catch-up (EPG, CU)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| EPG-01 | Now/next | S | v0.1 | **Only if G0a confirms `get_short_epg` works (G0-6, U2).** Otherwise it's hidden, with no error. |
| EPG-02 | Grid guide | S | Later (was R3) | |
| EPG-03 | Programme details | C | Later (was R3) | |
| EPG-04 | Server EPG ingestion | C | Later (was R3) | |
| EPG-05 | External XMLTV source | C | Later | |
| EPG-06 | Time offset | C | Later (was R3) | v0.1 shows UTC timestamps in local time, so no offset is needed |
| EPG-07 | Programme search | C | Later | |
| CU-01 | Catch-up badges | C | Later (was R3) | Only if G0a shows archives exist (U3) |
| CU-02 | Watch past programmes | C | Later (was R3) | Same condition as CU-01 |
| CU-03 | Start over | C | Later (was R3) | Same condition as CU-01 |
| CU-04 | Seek inside catch-up | C | Later (was R3) | Same condition as CU-01 |
| CU-05 | Catch-up on the iPhone | C | Later (was R3) | Needs an HLS timeshift URL or the relay |

#### Movies (MOV)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| MOV-01 | Category browser | M | v0.1 | |
| MOV-02 | Film detail page | M | v0.1 | No trailer |
| MOV-03 | Sort and filter | S | v0.1 lite → v0.2 | v0.1: sorting within a category. v0.2: filters saved as smart categories over the whole catalogue (`US-64`, OD-09). |
| MOV-04 | Playability badge | M | v0.1 | Based on the container, plus the codecs when the provider gives them |
| MOV-05 | Clean titles and language chips | S | v0.1 | Clean names **plus language chips** (FR, AR, EN, Sub, Dub AR) on cards and detail pages (OD-01). First item on the cut list (§3.5); the chips stay even then, because they come from US-63's category classifier. |
| MOV-06 | Smaller posters | M | v0.1 | |
| MOV-07 | Trailer | C | Later (was R3) | Loads YouTube (a third party), only when the user asks |
| MOV-08 | Version picker | C | v0.2 (was Later, R3) | (amended 2026-12-23, OD-24) The versions of a film that the accounts have are behind its one card, in the page's and the player's **Sources** (US-71) |
| MOV-09 | Watch later | C | Later (was R2) | |
| MOV-10 | Watched state | M | v0.1 | |
| MOV-11 | Cast browsing | M | v0.2 (was W, Later) | **OD-33:** photos and roles on a film's or a series' page; OK on an actor opens what the household's accounts have (US-75) |
| MOV-12 | Similar titles | W | Later | |
| MOV-13 | Download for offline | C | Later (OD-21) | Films and episodes, on the phone only; an ADR chooses the way (07 §6.2) |
| **MOV-14** (new) | **Previous and next film from the player** | S | v0.1, round 14 | OD-17: the neighbours in the list the film was opened from; buttons, channel keys, sideways swipe; the end card names the next film and waits (US-70) |
| **MOV-15** (new) | **Film database (TMDB)** | M | v0.2 | **OD-29:** the genre, the year and the rating that a provider leaves empty, asked by the home server with the owner's key (US-73) |
| **MOV-16** (new) | **Films and series by the language they were made in, and by year** | M | v0.2 | **OD-33, OD-34:** the original language and the country from the film database; seven languages, four Arabic regions, years and decades, a Top 500 (US-74) |

#### Series (SER)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| SER-01 | Series browser | M | v0.1 | |
| SER-02 | Series detail page | M | v0.1 | |
| SER-03 | Continue series | M | v0.1 | |
| SER-04 | Autoplay the next episode | S | v0.1 | |
| SER-05 | "Still watching?" | S | v0.1 | Ships together with `SER-04` |
| SER-06 | Mark watched | C | Later (was R2) | |
| SER-07 | Skip intro (learned) | C | Later (was R3) | |
| SER-08 | [MOONSHOT] Automatic intro detection | W | Later | |
| SER-09 | New episodes | C | Later (was R3) | |
| SER-10 | Next episode loaded just in time | M | v0.1 | |
| SER-11 | Series variants | C | Later | |

#### Search (SRCH)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| SRCH-01 | Unified search | M | v0.2 | Channels, films and series, through the companion (OD-03) |
| SRCH-02 | Forgiving matching | M | v0.2 | |
| SRCH-03 | Server search index | M | v0.2 lite → Later | v0.2: the index is built on demand when needed. Later: rebuilt every night (`PERF-06`). |
| SRCH-04 | On-device index | C | Later | Only if the server index turns out not to be enough |
| SRCH-05 | Remote-optimised input | C | Later (was R2) | v0.2 search on the TV uses the system keyboard |
| SRCH-06 | Voice search | C | Later | iPhone dictation already works with search (v0.2) |
| SRCH-07 | Recent searches | C | Later (was R2) | |
| SRCH-08 | Search filters | C | Later (was R2) | |
| SRCH-09 | Search by person | W | Later | |
| SRCH-10 | Arabic-aware matching | M | v0.2 | **Owner decision OD-01: ships with search.** Ignores hamza and alef variants, ة/ه, ى/ي, diacritics and tatweel; the Arabic or the Latin part of a name finds it (US-38, ADR-0019). |
| SRCH-11 | [MOONSHOT] Natural-language search | W | Later | |

#### Library (LIB)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| LIB-01 | Favourites | M | v0.1 | |
| LIB-02 | Resume points | M | v0.1 | |
| LIB-03 | Continue watching | M | v0.1 | |
| LIB-04 | Watch history | S | Later (was R2) | |
| LIB-05 | Library independent of the account | M | v0.1 | |
| LIB-06 | Find lost favourites again | C | Later (was R2) | |
| LIB-07 | Lists and ordering | C | Later (was R2) | |
| LIB-08 | Export / import | S | v0.2 | On the phone and the laptop. The safety net until sync exists. Carries the content-language choices and the track preferences. |
| LIB-09 | Library per profile | C | Later (was R3) | |

#### Player (PLY)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| PLY-01 | Player controls, the same on every device | M | v0.1 | |
| PLY-02 | Android's own player (Media3) | S | Android app, step 1 | (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) In the Android app, on the TV, the phone and the tablet, under the same screens: more formats, Dolby sound where the device decodes it, the languages inside a film (`AND-04`) |
| PLY-03 | Web playback engine | M | v0.1 | |
| PLY-04 | Audio tracks | S | v0.1 | Only where the playback engine exposes tracks (§6). Late on the cut list (§3.5). |
| PLY-05 | Built-in subtitles | M | v0.1 | **Not cuttable** (OD-01). Needed when subtitles are separate tracks; burned-in subtitles need nothing. G0a checks which. |
| PLY-06 | Preferred languages | M | v0.1 | **Owner decision OD-01.** Audio FR → AR → EN; subtitles on, in the order AR → FR → EN, when the audio is in another language. Both orders can be changed. Applied after the stream loads, because the provider sends no track information. |
| PLY-07 | External subtitles | M | v0.1 (file) + v0.2 (online) | **OD-09:** v0.1 `PLY-07a` loads a `.srt`/`.vtt` file where the device has a file picker; v0.2 `PLY-07b` searches an online service through the companion. Chrome shows no subtitle track inside MP4, MKV or WebM files (OD-09 evidence) |
| PLY-08 | Subtitle style and timing | C | Later (was R3) | |
| PLY-09 | Aspect and zoom | C | Later (was R2) | |
| PLY-10 | Playback speed | W | Later | Not supported on LG |
| PLY-11 | Sleep timer | C | Later (was R2) | |
| PLY-12 | Picture-in-picture | C | Later (was R2) | |
| PLY-13 | Open in an external player | M | v0.1 | VLC on the iPhone; an Android "open with" request on Android, from the browser or from the app; copying the link on desktop |
| PLY-14 | Recovery from stalls and expired tokens | M | v0.1 | |
| PLY-15 | Stats overlay | C | Later (was R2) | In v0.1, `DIAG-10` records the timings |
| PLY-16 | AirPlay / Cast | C | Later (was R2) | |
| PLY-17 | Audio passthrough | C | Later (was R2) | Needs a native APK |
| PLY-18 | Frame-rate matching / HDR | W | Later | |
| PLY-19 | Decoder fallback | C | Later (was R2) | Needs a native APK |
| PLY-20 | Buffer profiles | C | Later (was R3) | |
| PLY-21 | Now-playing info | C | Later (was R3) | |
| PLY-22 | Background audio | C | Later (was R3) | |
| PLY-23 | Volume levelling | W | Later | |
| PLY-24 | Chapters | W | Later | |
| PLY-25 | [MOONSHOT] Seek thumbnails | W | Later | |
| PLY-26 | [MOONSHOT] AI subtitles | W | Later | |
| PLY-27 | Release the connection | M | v0.1 | |

#### Profiles and parental controls (PAR), personalisation (PERS)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| PAR-01 | Profiles | C | Later (was R3) | |
| PAR-02 | Adult content lock | S | v0.1 lite → Later | v0.1: hidden by default, with a Settings switch and no PIN (OD-02 D-13). Later: behind the PIN. |
| PAR-03 | PIN for settings and accounts | S | Later (was R2) | Not in v0.1 (OD-02 D-13: no answer yet, so the default applies). Comes forward if the owner says children use the TVs unsupervised (Q7). |
| PAR-04 | Kids profile | C | Later (was R3) | |
| PAR-05 | Guest mode | C | Later (was R3) | |
| PAR-06 | Unlock window | C | Later (was R2) | |
| PAR-07 | Screen time and bedtime | C | Later | |
| PAR-08 | Age-rating filter | W | Later | |
| PAR-09 | PIN reset | C | Later (was R2) | |
| PAR-10 | Lock a single item | C | Later (was R3) | |
| PERS-01 | Hide categories | M | v0.1 | **Merged into US-63** (OD-01): ticks per category in the review list, plus "Hide this category" from a category's options (US-48). The prefix filter is dropped. |
| PERS-02 | Reorder categories | C | Later (was R2) | |
| PERS-03 | Hide by keyword | C | Later (was R2) | |
| PERS-04 | Rename | C | Later (was R3) | |
| PERS-05 | Start screen | C | v0.1, with `UI-19` (OD-22, J14; was Later) | "When Salon opens": Home (the default) or the last channel, at a fresh start only (`UI-19c`; UX §4.12) |
| PERS-06 | Themes | W | Later | One dark theme only |
| PERS-07 | Layout density | C | Later (was R3) | |
| PERS-08 | Custom logos | W | Later | |
| PERS-09 | Clean-titles switch | C | Later (was R2) | |
| PERS-10 | Smart categories (saved filters) | M | v0.2 | **OD-09:** rating ≥ N, year, language chips, genre; built from the companion's whole-catalogue index (`US-64`) |
| PERS-11 | "You may like" recommendations | C | Later (07 §6.2, OD-20) | **OD-09:** from the household's own watch history, computed on the home server, no outside service (`REC-01`) |
| PERS-12 | Idle screensaver | C | Later | `PERS-10` until 2026-12-24, an ID that smart categories had too |
| **PERS-13** (new) | **Salon's own categories** | M | v0.2 | **OD-29:** one list for all accounts, a language and a theme each, Arabic first; by default in place of the provider's categories, which stay one step away (US-72) |

#### Sync (SYNC)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| SYNC-01 | Library sync | S | After the actors' pages (OD-33) | Decided: yes, one library for the household, at home (OD-37): part 1 of [ADR-0025](adr/0025-salon-anywhere.md), [brief](briefs/SYNC-01.md) |
| SYNC-02 | Account sync | S | Later (was R2) | Decided: yes, encrypted, at home (Q5, OD-33, OD-37): part 1 of [ADR-0025](adr/0025-salon-anywhere.md), after the library |
| SYNC-03 | Settings sync | C | Later (was R2) | |
| SYNC-04 | Continue on this device | S | Later (was R2) | |
| SYNC-05 | Who is watching | S | Later (was R2) | |
| SYNC-06 | Take over | S | Later (was R2) | |
| SYNC-07 | Send to TV | C | Later (was R3) | |
| SYNC-08 | Device management | C | Later (was R2) | |
| SYNC-09 | Moving data without the server | C | Later (was R3) | The file export in `LIB-08` (v0.2) covers the basic case |
| SYNC-10 | Conflict rules | S | Later (was R2) | |
| SYNC-11 | [MOONSHOT] Watch together | W | Later | |

#### Performance (PERF), settings (SET), diagnostics (DIAG)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| PERF-01 | Load per category | M | v0.1 | |
| PERF-02 | Local catalogue cache | M | v0.1 | |
| PERF-03 | Virtualised lists | M | v0.1 | Only the visible rows and tiles are rendered |
| PERF-04 | Image pipeline | M | v0.1 | |
| PERF-05 | Parsing in the background | M | v0.1 | |
| PERF-06 | Nightly pre-cache on the server | S | Later (was R2) | Needs credentials stored on the server (`SRV-11`, Q5) |
| PERF-07 | Delta updates | C | Later (was R3) | |
| PERF-08 | Image proxy | C | Later (was R3) | Also removes the third-party image requests (§5.6) |
| PERF-09 | Request throttling | M | v0.1 | |
| PERF-10 | Prefetch on focus | C | Later (was R2) | |
| PERF-11 | Low-end mode | S | v0.1 | On by default in TV mode |
| PERF-12 | Performance budgets | M | v0.1 | See §5.1 |
| PERF-13 | Offline browsing | C | Later (was R2) | |
| SET-01 | Playback settings | S | Later (was R2) | In v0.1, the playback settings are "Autoplay next episode" (`SER-04`) and the audio and subtitle language orders (`PLY-06`) |
| SET-02 | Display settings | C | Later (was R2) | In v0.1, the UI-mode override (`NAV-13`) and the interface language (`I18N-02`) are the display settings |
| SET-03 | Home server settings | S | Later (was R2) | |
| SET-04 | Data and privacy | S | v0.1 | |
| SET-05 | About and legal | M | v0.1 | |
| SET-06 | App updates | C | Android app, step 2 | (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) The Android app sees a new version on the home server and hands it to Android (`AND-08`). The web app updates itself (`SRV-20`). |
| SET-07 | Advanced settings | C | Later (was R3) | |
| SET-08 | What's new | C | Later (was R3) | |
| DIAG-01 | Account status | M | v0.1 | |
| DIAG-02 | Connection test | C | Later (was R2) | |
| DIAG-03 | Clear error messages | M | v0.1 | Includes the "Switch account" action |
| DIAG-04 | Speed test | C | Later (was R3) | |
| DIAG-05 | Device capability report | S | v0.2 | In Step A, the G0a probe page records the same facts for each device (OD-02 D-7) |
| DIAG-06 | Network path | C | Later (was R2) | |
| DIAG-07 | Logs and reports | C | Later (was R2) | |
| DIAG-08 | Provider uptime history | C | Later (was R3) | |
| DIAG-09 | Server self-test | C | Later (was R3) | |
| **DIAG-10** (new) | **On-device performance log:** records start-up, time to first frame, zap and search timings, split into the app's part and the network/provider part | S | v0.1 | |

#### Accessibility (A11Y), languages (I18N), notifications (NOTIF)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| A11Y-01 | Readable from the couch | M | v0.1 | |
| A11Y-02 | Text size | C | Later (was R2) | |
| A11Y-03 | Screen readers | S | v0.1 lite → Later | v0.1: every control has a name, plus a VoiceOver test on the iPhone. Later: TalkBack and LG Audio Guidance. |
| A11Y-04 | Reduced motion | C | Later (was R2) | TV mode already uses very little animation |
| A11Y-05 | Colour-blind-safe status | S | v0.1 | A design rule that costs nothing |
| A11Y-06 | Simple mode | C | Later (was R3) | |
| A11Y-07 | Audio description / SDH | C | Later | |
| I18N-01 | String catalogue | M | v0.1 | Plus CSS that works right-to-left (§5.8) |
| I18N-02 | French | M | v0.1 | **Owner decision (OD-02):** English and French in v0.1, about 1 day of work |
| I18N-03 | Arabic + right-to-left | C | Later (was R3) | Comes forward if someone at home is at ease only in Arabic (Q19) |
| I18N-04 | Local formatting of dates, times and durations | S | v0.1 | |
| I18N-05 | Titles that mix writing directions | M | v0.1 | **Owner decision OD-01:** most category names and many titles mix Arabic and Latin script |
| I18N-06 | Bundled fonts | C | v0.1 cond. | Only if G0a shows Arabic text doesn't display correctly in a TV's browser or WebView (G0-12) |
| NOTIF-01 | In-app expiry alert | M | v0.1 | |
| NOTIF-02 | [DECIDE] Phone alerts from the server | C | Later (was R3) | |
| NOTIF-03 | New-episode alerts | C | Later (was R3) | |
| NOTIF-04 | Programme reminders | C | Later (was R3) | |
| NOTIF-05 | Android TV "Watch Next" row | C | Later | |
| NOTIF-06 | Web Push to the iPhone | W | Later | Needs HTTPS mode |

#### Home server (SRV), security (SEC), distribution (DIST)
| ID | Feature | Pri | Release | Notes |
|---|---|---|---|---|
| SRV-01 | Web hosting | M | v0.1 | v0.1 is Caddy only: a production site and a staging site (`:8080`) in CT 110 (OD-03, OD-02 D-4) |
| SRV-02 | Remux relay | S | Later (was R2) | MKV becomes HLS for the iPhone, without re-encoding |
| SRV-03 | Transcode relay | C | Later (was R3) | |
| SRV-04 | Seeking through the relay | S | Later (was R2) | |
| SRV-05 | Single-connection guard | S | Later (was R2) | Ships with the relay |
| SRV-06 | Mobile-data profile | C | Later (was R3) | |
| SRV-07 | Catalogue cache and index | M | v0.2 lite → Later | v0.2: built on demand, with credentials held in memory only during the build. Later: rebuilt every night. |
| SRV-08 | EPG service | C | Later (was R3) | |
| SRV-09 | Sync service | S | Later (was R2) | |
| SRV-10 | Admin page | C | Later (was R3) | |
| SRV-11 | Credential vault | S | Later (was R2) | Decided: yes, sealed, with a key file on the server (Q5, OD-37): part 1 of [ADR-0025](adr/0025-salon-anywhere.md), after the library and its backup |
| SRV-12 | [DECIDE] HTTPS mode | W | Later | Costed and deferred (ADR-0018); its trigger is a target browser that blocks or keeps warning about our plain-HTTP origins; or a public address, which is only proposed: part 2 of [ADR-0025](adr/0025-salon-anywhere.md) (OD-37) |
| SRV-13 | App distribution | C | Later (was R2) | Ships with a native APK |
| SRV-14 | LG Developer Mode keep-alive | C | Later; v0.1 cond. | Ships with the packaged LG app, and comes forward with it if the LG browser fails a G0a go criterion (OD-02 D-9) |
| SRV-15 | Backups | S | Later (was R2) | Ships with the sync database. (Nightly container backups to `local` exist from Step A, OD-02 D-5; that's operations, not this feature.) |
| SRV-16 | API caching proxy | C | Later (was R3) | |
| SRV-17 | [MOONSHOT] Own-media source | W | Later | |
| SRV-18 | [MOONSHOT] Home automation hooks | W | Later | |
| **SRV-19** (new) | **Account handoff relay:** a one-time 6-digit code; 1 to 40 accounts kept in memory only, read once, and deleted after 10 minutes at most | M | v0.2, **round 14** (OD-16) | Makes `ONB-05` possible. Runs in the companion (production and staging instances). |
| **SRV-20** (new) | **Updates with no device action:** deploy and roll back with one command; devices get the new version at their next load | M | v0.1 | Deploy to staging, promote the same build to production, and roll back: one command each |
| SEC-01 | No third-party telemetry | M | v0.1 | |
| SEC-02 | Credentials hidden everywhere | M | v0.1 | |
| SEC-03 | Private server only | M | v0.1 | From v0.2, the companion also refuses requests from outside the LAN and the tailnet |
| SEC-04 | Warnings before sharing a link | M | v0.1 | Needed by `PLY-13` |
| SEC-05 | No CDNs at run time | M | v0.1 | |
| SEC-06 | App lock | C | Later (was R3) | |
| SEC-07 | Third-party keys kept on the server | C | Later (was R3) | |
| **SEC-08** (new) | **Content-free build check:** the build fails if it contains hostnames outside an allowed list, anything that looks like a credential, or images other than the app's own icons | M | v0.1 | |
| DIST-01 | Salon's Android app on the TV | S | Android app, step 1 | (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) One app for the TV, the phone and the tablet: the same screens, Android's own player under them, open with the home server off (US-18 AC5) |
| DIST-02 | Packaged LG app (`.ipk`) | C | Later; v0.1 cond. | Comes forward only if the LG browser fails a G0a go criterion (§9.1, OD-02 D-9): a thin packaged shell that opens the hosted origin, plus `SRV-14`. About 3 + 2 agent-days and 30 minutes of owner setup (UNVERIFIED estimate). |
| DIST-03 | iPhone Home Screen app | M | v0.1 | |
| DIST-04 | The same app on an Android phone or tablet | C | Android app, step 1 | (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) With picture-in-picture and sound only from step 2 (`AND-09`) |
| DIST-05 | Future platforms | W | Later | |
| **DIST-06** (new) | **Opening the app on the TVs, at a fixed address:** a stable LAN address and tailnet name, a shortcut on each TV, and setup notes | M | v0.1 | |
| **DIST-07** (new) | ~~WebView launcher for the TV~~ | — | Dropped | (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) Never built: the Android app (`DIST-01`) takes over its duties. **Where this document still names the launcher, read that app;** where it says that the launcher holds no code or shows "Can't reach the Salon server", that no longer applies: the app has its own files and opens without the server. |

**Sizes.** **v0.1:** 85 IDs (69 Must, 16 Should), plus `I18N-06` if G0a calls for it, and `DIST-02` with `SRV-14` if the LG browser fails a go criterion (D-9). About 30 of them are enablers backed by the non-functional requirements (PERF, SEC, A11Y, I18N, SRV) or take a day or less each. **v0.2:** 10 IDs (7 Must, 3 Should). (amended 2026-12-21, OD-16, OD-17) `ONB-05` and `SRV-19` are built in round 14, and `MOV-14` (Should) is new in v0.1. (amended, OD-03) The old R1 had 91 IDs: search, the phone handoff, export/import, fast scrolling and the device report moved to v0.2, while the language work (OD-01), the French menus and the CHiQ launcher moved in.

---

## 4. User stories with acceptance criteria (v0.1 and v0.2)

The stories are grouped into twelve epics. Every v0.1 and v0.2 feature ID is covered at least once (see Appendix A). **A story is v0.1 unless its heading says v0.2**; where one story spans both, each AC says which. Acceptance criteria (AC) are written as Given/When/Then. "Reference TV" and the budgets are defined in §5.1.

### E1 — Onboarding and accounts

#### US-01 · Content-free first launch — `ONB-01` (M)
*As a new user (P1), I want a clean "add your account" screen, so that I know what to do and can see that the app contains nothing of its own.*
- **AC1** Given no account is saved on this device, when the app opens, then the only actions are **Add account** and **About**; with the companion, also **Receive from my phone** (TV mode, only when the companion answers; round 14; in the Android app a phone and a tablet have **Receive from another device**, `AND-03e`). No channel, poster, logo, provider name or working URL appears.
- **AC2** Given the welcome screen, then a one-line note says that Salon is a player with no channels or videos and that you add your own account. It links to About (`SET-05`). The final wording is up to UX.
- **AC3** Given the server field, then its placeholder text uses only the reserved example domain (`http://provider.example:8080`).

#### US-02 · Log in with the form — `ONB-02` (M)
*As P1, I want to type my provider details once and have small mistakes fixed for me, so that the login works first time.*
- **AC1** Given I type ` provider.example:8080/ ` (with spaces), when I submit, then the server becomes `http://provider.example:8080`: spaces trimmed, `http://` added, trailing slash removed, port kept.
- **AC2** Given I enter a URL ending in `/player_api.php?...` or `/get.php?...`, then the path and query are removed from the server field, and the username and password are filled in from it (`ONB-03`).
- **AC3** Given I enter `https://…`, then it's kept as entered.
- **AC4** Given a field is empty, then Submit is disabled and the missing field is named.
- **AC5** Given TV mode, then every field and button can be reached with the D-pad. OK opens the system keyboard. The password is masked, with a **Show** switch.

#### US-03 · Smart paste — `ONB-03` (M)
*As P1 on my phone or laptop, I want to paste whatever the provider sent me, so that all three fields fill in by themselves.*
- **AC1** Given I paste any of the following, then the server, username and password fill in and are shown for confirmation before the check runs:
  - (a) `http://provider.example:8080/get.php?username=USER&password=PASS&type=m3u_plus&output=ts`
  - (b) `…/player_api.php?username=USER&password=PASS`
  - (c) a stream URL such as `…/live/USER/PASS/1234.ts`, or the same with `/movie/` or `/series/`
- **AC2** Given a pasted message with labelled lines, then the fields fill in. Labels are matched without regard to case:
  - server: `url`, `host`, `server`, `serveur`, `portal`
  - username: `username`, `user`, `login`, `utilisateur`
  - password: `password`, `pass`, `mot de passe`

  If a field is missing, it gets the focus. No other text is guessed.
- **AC3** Given the app runs over plain HTTP, then pasting uses only the system's normal paste action. The app never reads the clipboard by itself.
- **AC4** Given text that isn't recognised, then nothing already typed is overwritten, and a hint lists the accepted formats.

#### US-04 · Account check before saving — `ONB-06` (M)
*As P1, I want to see the account's status before I save it, so that I know it works and when it expires.*
- **AC1** Given valid credentials, when I submit, then within 10 s a check card shows the status, the expiry date and countdown (or "No expiry"), whether it's a trial, the maximum connections and the allowed formats. It offers **Save** and a nickname field, pre-filled with the host and today's date.
- **AC2** Given `auth = 0`, or HTTP 401 or 403, then it says "Username or password was refused" and the form stays filled. **There's no automatic retry**, because providers block repeated failed logins.
- **AC3** Given the status is Expired, Banned or Disabled, then a specific message shows, with the date when it's known, and the account isn't saved.
- **AC4** Given a 10 s timeout, a network error or HTTP 5xx (including Cloudflare 52x), then it says "Provider not reachable" and offers **Retry** and **Save anyway**. An account saved this way is checked again the next time it's used.
- **AC5** Given a response that isn't JSON, or an HTML page, then it says "This address doesn't answer like an Xtream server" and gives tips.
- **AC6** Given `allowed_output_formats` doesn't include `m3u8`, then a warning says "Live TV may not play in this version" (live TV plays as HLS only).
- **AC7** Given I press **Save** on a provider host with no content-language choice yet, then the language step opens (US-63 AC1); otherwise Home opens.

#### US-05 · Receive accounts from my phone — `ONB-05`, `SRV-19` (M, round 14)
(rewritten 2026-12-21, `DOC-0012b`: OD-16 brings the handoff forward and lets it carry several accounts; [ADR-0012](adr/0012-phone-to-tv-account-handoff.md) amended) Without the companion, the TV gets accounts by typing (US-02).
*As P1 on the couch, I want to send the accounts saved on my phone or laptop to the TV, all at once if I like, so that I never type a password with a remote.*
- **AC1** (amended) Given TV mode and a companion that offers the handoff, when I choose **Receive from my phone** (on the welcome screen, in the account form, next to **Add account** in Accounts, or on the expiry banner), then the TV shows a 6-digit code, a QR code linking to the app's "send" page with the code filled in, and how long the code stays valid (10 min). (amended 2027-01-02, `AND-03e`: in the Android app a phone and a tablet have the same, **Receive from another device**, but on the expiry banner; the QR code only where there is room)
- **AC2** (amended) Given the code, when I open Accounts, then **Send to TV** on my phone or laptop, then:
  - my saved accounts show with a checkbox each, and **All** first; I tick one, several or all of them (40 at most; 20 before 2026-12-24), enter the code and send. An expired, disabled or refused account can't be ticked. Opened from one account's menu, that account comes ticked
  - new details can be sent too, from there or from the QR page: the phone runs `ONB-06` on them first
  - the TV receives the accounts within **3 s** and lists them (AC9)
- **AC3** (amended; **Replace** was the default before OD-16) Given a received account has the same server and the same user name as an account saved on the TV, then keeping it **updates** that account in place: its name, place, favourites, progress and language choices stay, and no copy is added. If its check fails or gets no answer, the saved account stays as it was.
- **AC4** Given a code has been used once, or 10 min have passed, then the server has deleted the accounts. Using the code again says it doesn't work any more.
- **AC5** Given 5 wrong codes from the same address within a minute, then the server refuses further attempts from that address for 1 minute.
- **AC6** Given accounts in transit, then the server keeps them **in memory only**. They're never written to disk or to any log. QA checks the logs and the disk after a transfer.
- **AC7** (amended) Given no companion answers, or it doesn't offer the handoff, then **nothing of it shows** on any device (no disabled button), and typing the details by hand works as without it. The one exception is the page behind the address `#/send` (an old QR code, or typed by hand): it says that sending needs the home server. If the companion stops answering while a handoff screen is open, that screen says so and offers to type the details. On the phone, a send that got no answer never says that nothing was sent: it says to look at the other device first.
- **AC8** (amended, A3 / OD-02 D-11) End-to-end encryption with a key pair generated on the TV is **not built now**: the same server receives the same credentials in plain form to build the search index, and serves the app's code. The message format is versioned, so encryption can be added later (ADR-0012).
- **AC9** (new) **The TV checks, then I choose.** Given accounts have arrived, then the TV shows one row per account and checks each one with its provider (`ONB-06`, 10 s, never retried). Each row shows its result. Active accounts are ticked; an expired, disabled or refused one can't be kept and says why; a new one whose provider didn't answer can be ticked by hand. I press **Keep ‹n› accounts**, focused on arrival, or untick some first. **Nothing is saved before that press,** and leaving asks first. (amended 2026-12-22, OD-22, J11 in UX §5.4, and 2026-12-26, ADR-0012 §8.1: a TV that has no account yet keeps them by itself when every one answered Active, and says how many and which; when one needs a decision, it asks as above)
- **AC10** (new) **Nothing saved goes without asking.** Given a received account is new and **its check answered Active**, and the TV has a saved account on the same server that is expired, disabled or refused, or has under 6 h left, then its row offers **Replace “‹nickname›” with this account**, not ticked. Ticked, it takes that account's place (US-08). Unticked, both are kept. A saved account that a received account matches (AC3) is never offered, and each saved account is offered on one row only: the first such new account, in the phone's order.
- **AC11** (new) After **Keep**, a toast says how many accounts were saved and updated. The account in use stays the same; if there was none, or it is **still out after the ticked accounts are saved**, the first account kept as Active is used. So an account in use that was just updated or replaced stays in use (US-08 AC1). The language step (US-63) opens once at most, for that account's server.

#### US-06 · Several saved accounts — `ACC-01` (M)
*As P1, I want to keep several accounts, so that I can use the one that works today.*
- **AC1** Given saved accounts, when I open Accounts, then each row shows:
  - the nickname
  - the host, partly hidden (for example `http://pro…:8080`)
  - a status badge with text and an icon
  - the expiry countdown
  - a marker on the active account
- **AC2** Given 40 saved accounts (20 before 2026-12-25: the owner's household has 22), then the list stays usable and smooth. UNVERIFIED with 40 on a TV.
- **AC3** I can rename and delete an account. Deleting asks for confirmation and doesn't delete the library, because the library is keyed by host (`LIB-05`).
- **AC4** Given Accounts opens, then each account's status is refreshed at most **once every 30 s** (`PERF-09`).

#### US-07 · Quick switch — `ACC-02` (M)
*As P1, I want to switch accounts in a few presses, so that a dead account doesn't stop the evening.*
- **AC1** Given I'm on any top-level screen, when I open the menu, then Accounts, then pick an account, then it takes **≤ 4 presses**, and Home shows that account's catalogue within **2 s** (cached) without reloading the page. (With two or more saved accounts, US-69 AC9 amends this.)
- **AC2** Given something is playing, when I switch, then playback stops and the connection is released **before** the switch (`PLY-27`).
- **AC3** Given the account I switch to is expired or unreachable, then the switch still happens, and Home shows the status banner with **Replace**. Nothing fails silently.

#### US-08 · Replace an expiring account in place — `ACC-03`, `LIB-05` (M)
*As P1, I want to drop new trial details into my existing account, so that my favourites and progress stay.*
- **AC1** Given a saved account "Trial Monday", when I choose **Replace** and type or paste new credentials that pass the check (or receive them from the phone and tick **Replace “Trial Monday”**, US-05 AC10), then the nickname, the account's place in the list and whether it's active all stay the same, and the old credentials are deleted.
- **AC2** Given the new credentials use the **same host** (same scheme, host and port), then favourites, resume points, watched states, the content-language choices and my category ticks (US-63) all stay and work, with no action needed.
- **AC3** Given a **different host**, then a warning says "Different server: favourites and progress from ‹old host› won't match". It offers **Save as a new account** (the default) and **Replace anyway**.
- **AC4** Given the new credentials fail the check, then the old credentials are kept, unchanged.
- **AC5** (`LIB-05`) Every library record is keyed by `normalised host + kind + provider id`, and **no library record contains a username or password**. QA checks this by inspecting the device storage.
- **UNVERIFIED (U4):** stream ids are the same across accounts on the same panel. Checked at G0a (G0-9).

#### US-09 · Expiry countdown and alert — `ACC-04`, `NOTIF-01` (M)
*As P1, I want to see when the account expires, so that I replace it before it cuts out in the middle of a film.*
- **AC1** Given the active account expires within 7 days, then the header shows a chip such as "Expires in 3 d 4 h" or "23 h 41 min". It turns amber under 6 h and red under 1 h, and always has an icon and text, never colour alone. (amended 2026-12-22, OD-22, J3 and J16 in UX §5.4. On the TV: from 6 h the header carries the warning mark on its accounts icon, beside the name when one account is chosen, and the time left shows while the remote is on it and in Home's line; before that the time left stands on the account's row in the chooser and in Accounts. On the phone and the Fold: the round accounts button carries the mark from 7 days, and the time left is on the account's row in its sheet)
- **AC2** Given `exp_date` is `null`, then Accounts shows "No expiry" and the header shows no chip.
- **AC3** The countdown corrects for a wrong device clock. At each check, the app stores the difference between `server_info.timestamp_now` and the device's time. The countdown is then within ±1 min of the truth.
- **AC4** (`NOTIF-01`) Given the active account has less than 6 h left, when the app starts or the 6 h mark passes, then a banner offers **Replace**, **Receive from my phone** (TV mode, with the companion, round 14) and **Switch account**. **Dismiss** hides it until the next start, or until the 1 h mark. (amended 2026-12-22, OD-22, the orchestrator's proposal: the banner is one line, and OK or a tap on it opens a sheet with those actions; UX §4.5)
- **AC5** Given the account expires while the app is open, then the expired state shows at the next play or at the next status refresh (at least every 30 min).

#### US-10 · Credential storage — `ACC-15` (M)
*As the owner, I want my credentials to stay on my devices, so that they don't leak.*
- **AC1** Credentials are stored only in this device's storage for the app's address. They never appear in the app's own page URLs, in logs, or in exported files, unless the user ticks **Include accounts (contains passwords)**.
- **AC2** Passwords are masked on every screen. Showing one needs an explicit **Show**, and it's masked again after 30 s or when the screen is left.
- **AC3** Settings has **Remove all accounts from this device** (`SET-04`).

### E2 — Navigation, Home and app shell

#### US-11 · D-pad navigation — `NAV-01` (M)
*As P1 or P3 with a remote, I want focus to move where I expect, so that I never get lost.*
- **AC1** Given TV mode, then exactly one element has the focus at any time, the focus ring meets §5.7, and the arrow keys move the focus to the next item in that direction: by position along rows, grids, lists and menus, and to the nearest control in forms and dialogs (C-8).
- **AC2** Given I leave a screen and come back to it with Back, then the focus returns to the item I left and the scroll position is restored.
- **AC3** Given a dialog is open, then the focus stays inside it until it closes.
- **AC4** Given a desktop browser, then the arrow keys, Enter, and Escape (or Backspace outside text fields) act as the D-pad, OK and Back. Every TV flow can then be tested on the laptop.
- **AC5** Focus moves within **100 ms (P50)** on the reference TV.
- **AC6** The focus never lands on an element that's hidden or off screen; the element scrolls into view first.

#### US-12 · Back key — `NAV-02` (M)
*As P3, I want Back to always go back one step, so that I never leave the app by accident.*
- **AC1** Given any screen except Home, when I press Back (key 461 on LG, Android Back through the `DIST-07` launcher, Escape on desktop, or the browser's back button or gesture), then the app goes up exactly one level: from an overlay to its screen, and from a screen to the previous screen.
- **AC2** Given the player with controls showing, then the first Back hides the controls and a second Back leaves the player. A VOD position is saved first.
- **AC3** Given Home, when I press Back, then the app asks "Leave Salon?" with **Stay** as the default. A single press never leaves the app. (amended 2026-12-22, OD-22, J5 in UX §5.4: in the Android app, on the TV and on the phone, Back on Home's first item leaves without a question, as Android's own apps do; in a browser the question stays)
- **AC4** (rewritten, C-7 / A2) Given the app runs in a browser, then:
  - the browser's own back button, and a TV browser's history Back, do exactly what the Back key does
  - reloading the page reopens the current screen (the player reopens as the item's detail page, §5.5)
  - screen URLs hold only IDs, never credentials
  - the app keeps its own screen stack and adds **at most one** entry to the browser history (the "trap" entry, ADR-0006), however many screens are opened. That is what lets a screen consume a Back (AC2, AC5) instead of leaving.
- **AC5** (moved from US-14 AC3, C-15) Given a grid or a long list scrolled past its first row, when I press Back, then the focus jumps to the first item and the view scrolls to the top. A second Back leaves the screen. (amended 2026-12-22, OD-22, J4 in UX §5.4: on the TV, in Live TV, Movies and Series, Back scrolls to the top and puts the focus on the open section in the top line, from anywhere below it; a second Back goes to Home)
- **UNVERIFIED (G0a, GA-3):** how each TV delivers Back: key 461, a history step (`popstate`), or both. The key-map data records it per device.

#### US-13 · Magic Remote pointer — `NAV-03` (M)
*As P1 on the LG, I want the pointer and the arrows to work together, so that I can use either one.*
- **AC1** Given pointer mode, then hovering over an item focuses it, clicking activates it, and the wheel scrolls rows and grids.
- **AC2** Given I switch between the pointer and the arrows, then the focus continues from the last item the pointer was on. It doesn't jump to the top, and two items never look focused at once.
- **AC3** Every TV-mode action works with the pointer alone, and every action works without the pointer.

#### US-14 · Media keys and fast scrolling — `NAV-05` (S, v0.1), `NAV-06` (S, v0.2)
*As P1, I want the remote's media keys and long lists to behave the way a TV does.*
- **AC1** (v0.1) Given the browser or the launcher delivers Play, Pause, Stop, Fast-forward or Rewind, then they control the player as labelled. The G0a probe's key log records which keys each device delivers; from v0.2 the device report (`DIAG-05`) lists them too.
- **AC2** (v0.2) Given a grid of more than 100 items, when I hold Down, then the focus speeds up: one row per repeat at first, then one screen per repeat after 2 s. When I let go, the focus stops within 100 ms and doesn't overshoot. (amended 2026-12-23, `US-14b`: on the TV; Up as well as Down; lists as well as grids; "a repeat" is Salon's own step, 8 a second whatever the remote sends; from 4 s a step grows so that any list is crossed in under 12 s: UX §5.3 rule 5)
- **AC3** Moved to US-12 AC5 (C-15), so "Back jumps to the top" doesn't depend on this Should story.

#### US-15 · UI mode — `NAV-13`, `PERF-11` (M / S)
*As any user, I want the layout to suit my device, so that a TV looks like a TV app and a phone looks like a phone app.*
- **AC1** TV mode is picked automatically when the browser identifies itself as a TV (webOS, Android TV or Google TV, including the `DIST-07` launcher's WebView; the exact list is fixed from the user agents the G0a probe records). Touch mode is picked when the main pointer is a finger. Desktop mode is used otherwise.
- **AC2** The mode can be forced in Settings and with the URL parameter `?ui=tv|touch|desktop`. The choice is remembered on that device.
- **AC3** (`PERF-11`) TV mode uses the 10-foot layout (§5.3), turns the focus system on and keeps effects light: no blur, no animated shadows, transitions of 150 ms or less.
- **AC4** Switching mode keeps the current screen and data.

#### US-16 · Home — `HOME-01` (M)
*As P1, I want Home to show what I'm in the middle of, so that I can get back to it with one press.*
- **AC1** Given an account added with no history yet, then Home shows tiles for Live TV, Movies, Series, Accounts and Settings (a Search tile joins them in v0.2). (amended 2026-12-22, OD-22, J1 in UX §5.4: the tiles show only then; they go as soon as Home has any row) At start-up it loads **only the live categories** (`PERF-01`).
- **AC2** Given there's progress, then Home shows these rows in this order: Continue watching (films and episodes, newest first), Up next (series), Favourite channels, Favourite films, Favourite series. Empty rows are hidden. (amended 2026-12-22, OD-22, item 1 of the owner's choice: the favourite channels show as the evening's programmes; UX §4.5) (amended 2026-12-22, OD-22, J1 and J2 in UX §5.4: Continue watching and Up next are one row, "Continue", one list by date, the last thing watched first; a next episode takes the date its series was last watched. On the TV and the laptop the channel watched last joins it, never further than second; on the phone and the Fold that channel stands in the slot at the foot instead. On the TV Down opens the evening at once)
- **AC3** Home is usable within **2.5 s (P50)** of a launch with a warm cache, on the reference TV.
- **AC4** Rows show only items from the active account's provider host. Rows draw from saved details (name, poster, duration), so they don't need to load categories.
- **AC5** Rows leave out items from categories that the language choices (US-63) or the adult rule (US-49) hide. (amended 2026-12-25, `CORE-18c`, AM-48: what I starred or began stays, on Home and in Favourites, whatever language Salon reads in its category's name. Only a category that I unticked myself, the adult rule and my choice of accounts take it away)
- **AC6** Given I resume the channel watched last, from its card, from the slot or at the start ("When Salon opens"), then it plays at once and changes as if I had chosen it in Live TV: Up, Down, CH±, the swipe and the channel list use the list it was watched from. If that list is gone, or none was kept: the favourites when it is one of two or more, then the category where Live TV would show it (Salon's own, or the providers'), then its provider's category. A press made before the list is there waits for it. (added 2027-01-02, the owner's remark of that day: a resumed channel couldn't be changed. The list it was watched from wins over the favourites, which came first until then)

#### US-17 · iPhone Home Screen app — `DIST-03` (M)
*As P2, I want Salon to open like an app on my iPhone.*
- **AC1** Given Safari on the iPhone, not opened from the Home Screen, then a tip explains **Share → Add to Home Screen**. It's shown once.
- **AC2** Given it's opened from the Home Screen, then it fills the screen (no browser bars), with the Salon icon and name and a dark launch screen. Content stays clear of the notch and the home indicator.
- **AC3** The layout works in portrait and landscape (§5.3).
- **AC4** Help explains that the Home Screen app keeps its own data and is the supported way to use Salon on the iPhone. **UNVERIFIED (G0-3):** whether iOS deletes this data if the app isn't used for a while.

#### US-18 · Opening the app on the TVs, at a fixed address — `DIST-06`, `DIST-07` (M)
*As the owner, I want each device to open Salon the same way every day, so that its saved data is never lost.*
- **AC1** (C-10) The production app has one fixed address per network, with **no port in the URL**: `http://<server-lan-address>/` on the LAN (the TVs use it) and `http://salon.<tailnet>.ts.net/` on the tailnet (the iPhone and the laptop). Neither changes when the server or the router restarts. The staging copy answers on port `8080` at the same two names. It's for testing with the QA account only, and no household device bookmarks it.
- **AC2** Setup notes cover each TV:
  - LG: open the address in the web browser and pin it to the TV's Home launcher, if the browser offers that (UNVERIFIED, G0a)
  - Android TV: install Salon's Android app (AC5). A TV browser only until then.
- **AC3** Given a device always uses the same address, then its accounts and library survive server restarts and app updates.
- **AC4** The iPhone uses the **tailnet address both at home and away**, so it has one origin and one storage. Tailscale stays on (VPN On Demand, OD-02 D-15).
- **AC5** (`DIST-01`, `DIST-04`) (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) The Android app, one for the TV, the phone and the tablet:
  - appears on the Android TV home screen with a banner, and opens Salon full screen from its own files, **with the home server on or off**. It asks for the server's address when a feature needs it (search in every account, the phone-to-TV code); nothing is baked into the build.
  - allows plain HTTP to any host, because the provider's API, its stream hosts (after the 302) and its posters are plain HTTP on hosts the user types and that change. **The one exception is the page's own address,** which nobody on the network may answer for. The page never leaves it, and the app's bridge answers only there.
  - gives the page every remote key Android delivers, including Back and the media keys, each press once; a long press on Home still leaves the app
  - plays with Android's own player (`PLY-02`), one stream at a time, and closes the stream by itself if the page hasn't done it 2 s after the app is hidden (US-47)
  - hands a stream to another app (VLC) when the page asks (`PLY-13`)
  - never takes its screens from the network: a new version of Salon is a new APK (`SET-06`)
- **AC6** The app's unsigned APK is built in CI (GitHub Actions, OD-02 D-3) and signed on the laptop with a key that has two offline copies (OD-02 D-2). No IDE is needed.

### E3 — Live TV

#### US-19 · Channel browser — `LIVE-01`, `LIVE-13` (M / S)
*As P3, I want to find my channels quickly.*
- **AC1** Live opens with the categories in the provider's order, minus hidden ones (US-63, `PAR-02`). If they're cached they appear at once, and they refresh in the background.
- **AC2** Opening a category loads only that category (`category_id`). Each channel shows its number, logo and name, and the current programme title when `EPG-01` is available.
- **AC3** (`LIVE-13`) A missing or broken logo is replaced by a tile with the channel's initials, without the layout jumping.
- **AC4** A category of 2,000 channels scrolls at **≥ 30 fps** on the TV, with **≤ 1,500 page elements** (`PERF-03`).
- **AC5** "Favourites" is the first category when it isn't empty.

#### US-20 · Zapping — `LIVE-02`, `LIVE-07` (M)
*As P1, I want to change channels the way I do on normal TV, and quickly.*
- **AC1** Given a live channel is playing and no overlay is open, then **Up** plays the next channel and **Down** the previous one, within the list I started from (a category or Favourites; for a resumed channel, US-16 AC6). It wraps around at both ends.
- **AC2** Given the device delivers ChannelUp/ChannelDown (or PageUp/PageDown on desktop), then they do the same.
- **AC3** Given I press Up several times with gaps under 400 ms, then the banner updates **within 100 ms** of each press, but only the **last** channel's stream is requested, 400 ms after the last press.
- **AC4** Given a zap, then the previous stream is completely stopped and detached **before** the new request goes out. The network log shows no two stream requests at the same time.
- **AC5** Zap time is **P50 ≤ 3 s / P90 ≤ 5 s** (M3), provider permitting. The app's own share is ≤ 300 ms.

#### US-21 · Channel list over the video — `LIVE-04` (M)
*As P1, I want to browse channels without stopping what's on.*
- **AC1** Given live playback, when I press OK (TV) or the list button (touch or pointer), then a side list opens over the video, showing the current list with the playing channel focused. The video keeps playing.
- **AC2** Up/Down moves through the list without changing channel. OK switches channel and closes the list. Back closes the list.
- **AC3** Left from the list opens the category list, so I can change category without leaving the player.
- **AC4** The list closes by itself after 10 s without input.

#### US-22 · Previous channel — `LIVE-05` (S)
- **AC1** Given I watched channel A and then switched to B, when I use "previous channel" (TV: **Left** in the player with no overlay; touch or pointer: a button in the controls), then A plays. Doing it again goes back to B.
- **AC2** It works even when A and B are in different categories.

#### US-23 · Info banner with now/next — `LIVE-06`, `EPG-01` (M / S)
*As P3, I want to see what's on.*
- **AC1** Each time a channel starts or I zap, a banner shows for 4 s: number, name, logo and the time of day. It appears within **100 ms** of the key press, before the video starts.
- **AC2** Given `get_short_epg` returns data for the channel, then the banner adds the current programme (title, start and end times, progress bar) and the next programme's title. Titles are decoded from base64 as UTF-8, so French accents and Arabic text display correctly. (amended 2026-12-22, OD-22, the orchestrator's proposal: the banner shows the hour the programme ends, the thread and the next one's title, without its hour; the start and the end of each programme are in the channel's evening, one press further; UX §4.11.3) (amended 2026-12-23, UX §2.17: that list is headed "Tonight" from 18:00 and "Today" before)
- **AC3** Given there's no EPG data or the endpoint fails, then the programme part is simply left out (no error, no empty boxes). After 3 failures in a row, EPG requests for that provider stop for 1 hour.
- **AC4** EPG data is requested only for visible channels and the channel being zapped to, at most 2 requests at a time, and kept for 5 min.
- **AC5** Times are shown in the device's local time, using the `*_timestamp` fields.

#### US-24 · Auto-reconnect — `LIVE-08` (M)
- **AC1** Given a live stream stalls for **more than 8 s** or reports an error, then the app shows "Reconnecting…" and requests the **original** URL again to get a fresh token. It makes up to 3 attempts, waiting 1 s, 2 s and then 4 s.
- **AC2** Given all attempts fail, then the app shows a `DIAG-03` message with **Retry**, **Next channel** and **Back**, and stops retrying by itself.
- **AC3** A zap or Stop during reconnecting cancels it immediately.
- **AC4** The redirected (tokenised) URL is never stored.

#### US-25 · Favourite channels — `LIVE-09` lite, `LIB-01` (M)
- **AC1** From the channel list (TV: the options action on the focused channel; touch: a star) and from the player's controls, I can add or remove a channel from **Favourites** in **≤ 2 presses**.
- **AC2** Favourites keep the order in which they were added (reordering comes Later). Zapping that starts from Favourites stays within Favourites.
- **AC3** Favourites survive restarting the app and replacing the account on the same host. They display from saved details, so no category needs to load.

### E4 — Movies

#### US-26 · Film categories and grid — `MOV-01`, `MOV-03` lite (M / S)
- **AC1** Categories appear in the provider's order, minus hidden ones (US-63, US-49). Opening a category requests only that category. **No device ever requests the full, unfiltered `get_vod_streams` list.** QA checks the network log.
- **AC2** Each poster in the grid shows the clean title, the year when known, a watched or progress marker, a playability badge when relevant, and the language chips (US-29). (amended 2026-12-22, OD-22, the orchestrator's proposal: on TV the clean title and the year of the focused poster stand in large above the grid, not under each poster; on the phone, the Fold and the laptop they stay under each poster, as in the app before the new look; UX §2.16, §4.7)
- **AC3** Sorting within a category: **Provider order** (default), **Recently added**, **A–Z**, **Rating**. The choice is remembered on the device.
- **AC4** For a 5,000-film category, the first posters appear within **3 s uncached and 1 s cached** on the reference TV. The list is processed in a background worker, and no task blocks the screen for more than 200 ms.
- **AC5** (CTO m-11) Given a category bigger than the device can safely load (a byte limit per device profile, set from the G0a memory measurements), then the device stops downloading it before parsing and shows "This category is too big to open on this TV" with Back. It doesn't download it again on the next visit. From v0.2 such a category opens page by page through the home server instead.

#### US-27 · Film detail — `MOV-02` (M)
- **AC1** Opening a film shows at once what the list already knows (poster, title, year, rating). It then adds the details from `get_vod_info` as they arrive: plot, genre, duration, cast, director and backdrop. That's one request per film, cached for 24 h. (amended 2026-12-22, OD-22, the orchestrator's proposal: the page shows the plot cut to two or three lines, and the whole plot, the director and the cast are in "About this film", opened from the plot or from More, the same on every device; UX §4.8)
- **AC2** Actions: **Play**; or **Resume from mm:ss** plus **Start over** when there's a resume point; **Favourite**; and **Open in…** where `PLY-13` offers it. (amended 2026-12-22, OD-22, the orchestrator's proposal: the button says **Resume**, with its place and the hour the film ends beside it, and **Start over** is called **From the start**; UX §4.8)
- **AC3** Missing fields are left out. "undefined", "null" and a rating of "0" are never shown.
- **AC4** When the provider's raw name differs from the clean title, it's shown in small text (`MOV-05`). (amended 2026-12-22, OD-22, the orchestrator's proposal: in "About this film", UX §4.8)

#### US-28 · Playability badge — `MOV-04` (M)
*As P2 on the iPhone, I want to know before pressing Play whether a film will play here.*
- **AC1** Given the device capability table (which is data, not code) says a container can't play on this device (for example MKV or AVI on the iPhone), then the grid and the detail page show a badge such as "Plays in VLC". The main action becomes **Open in VLC**, with **Try here anyway** as the second choice.
- **AC2** Given `get_vod_info` provides codec details (UNVERIFIED, U7) and a codec isn't supported, then the badge names the problem. Examples: HEVC without the `hvc1` tag on the iPhone, AC-3 audio on desktop Chrome ("Likely no sound: AC-3"), DTS on LG webOS 22 or older.
- **AC3** Given the capability isn't known, then no badge is shown. If playback then fails with a format error, `DIAG-03` says "This format doesn't play on this device" and offers the external player. The app remembers the failure for that device, container and codec, so similar titles get the badge.
- **AC4** Badges never block anything: the user can always try.

#### US-29 · Clean titles and language chips — `MOV-05` (S)
*As P1 or P3, I want readable titles, and to see each title's language before I press Play.*
- **AC1** Displayed names drop the usual language and country tags (`FR -`, `[EN]`, `|AR|`, `AR:`), subtitle and dubbing markers (`[مترجم]`, `VOSTFR`, `[AR-DUB]`…) and quality tags (`4K`, `FHD`, `HD`, `HEVC`, `x265`). A year in brackets moves to the year field. (amended 2026-12-26, OD-34: so does a year alone after the last dash or pipe, `Title - 2026`, when the provider's own field gives none)
- **AC2** (amended, OD-01) **Language chips.** Cards and detail pages show the title's languages as small text chips, in this fixed order: **FR**, **AR**, **EN**, **Sub** (subtitled), **Dub AR** (dubbed into Arabic). The chips come from the tags of the item's category (US-63's classifier), plus any marker removed from the item's own name (ADR-0019 §5). Another language gives no chip. Chips are text, never colour alone (`A11Y-05`), and have spoken names ("French", "Subtitled", "Dubbed in Arabic"). A card shows at most two chips (more become a count such as "+2"); inside a category's own grid, chips that the whole category shares are left off the cards, because the category already says it. Detail pages, the TV focus line, Home rows and search results show them all (UX §4.18).
- **AC3** Nothing is lost: the other removed tags (quality, `MULTI`…) appear as small chips on the detail page, and the raw provider name shows there in small text when it differs (US-27 AC4). (amended 2026-12-22, OD-22, the orchestrator's proposal: both are in "About this film" or "About this series", one press or tap from the page; UX §4.8)
- **AC4** A test set of at least 200 realistic, anonymised names is cleaned correctly in **≥ 95 %** of cases, as judged by the PO. If cleaning would leave an empty name, the raw name is used.
- **AC5** (v0.2) Search finds titles by both the raw name and the clean name.
- **AC6** If this story is cut (§3.5), raw names are shown, and **the language chips stay**: they come from US-63, not from name cleaning.

#### US-30 · Smaller posters — `MOV-06`, `PERF-04` (M)
- **AC1** TMDB image URLs (`image.tmdb.org/t/p/<size>/…`) are rewritten to these sizes:

  | Use | Size |
  |---|---|
  | Grid | `w185`, or `w342` when the pixel ratio is 2 or more and not in TV mode |
  | Detail poster | `w342` |
  | Backdrop on TV and phone | `w780` |
  | Backdrop on desktop | `w1280` |
- **AC2** Other image URLs are used as they are. A failed image shows a placeholder and is tried once per session at most.
- **AC3** Images load only for what's on screen plus one screen ahead, **6 at a time at most**. Requests for tiles that have scrolled away are cancelled or moved to the back of the queue.

#### US-31 · Watched state — `MOV-10` (M)
- **AC1** A poster shows a progress bar when more than 60 s and less than 95 % has been watched. It shows a **Watched** tick (an icon with an accessible label) at 95 % or more, or when playback reached the end.
- **AC2** The same markers appear on episodes (`SER-02`).

#### US-70 · Previous and next film from the player — `MOV-14` (S) (OD-17, round 14)
(new 2026-12-21, `DOC-0012b`) The screens and the words are in [`05-ux-design.md`](05-ux-design.md) §4.11.2 and §4.11.8.
*As P2, I want to go to the next film of the category without leaving the player, so that looking for something to watch works as on live TV.*
- **AC1** **The controls.** Given a film is open in the player and its list has a film after or before it, then the bottom bar has **Next film** and **Previous film** on touch, with a pointer and on TV. On a TV remote with channel keys, CH+ opens the next film and CH− the previous one; on the desktop, PageUp and PageDown do. (amended 2026-12-22, OD-22, J7 in UX §5.4: on TV **Next film** stays a key in the bar, after Audio and Subtitles, and **Previous film** is in **More**; CH+ and CH− stay the shortcuts of both)
- **AC2** **The order.** The list is the grid the film was opened from, in its category, with its sort and its filters. A film opened from elsewhere (Home, Continue watching, search, a favourite, a reload) uses its own category, in the provider's order, **with the same visibility rule as the Movies grid**: an item marked adult isn't in it while **Show adult categories** is off (US-49 AC1), so Next film, Previous film and the swipe never open a film that Movies hides. If the film playing is itself hidden, there's no list (AC8). Under All accounts it's the category of the account the film comes from (US-69). (amended 2026-12-23, OD-24: with US-71 it's the category's cards, in the grid's order, whichever account each opens from)
- **AC3** **The swipe.** On a film, a sideways swipe on the picture opens the next film (to the left) or the previous one (to the right), as it changes the channel on live TV (US-42c). (amended 2027-01-02, the owner's first test of the app: a drag on the time changed the film) **Only once the controls are gone,** and only when it is meant: at least a quarter of the picture's width, and at least twice as far across as up or down. With the controls on the screen a finger never changes the film by a swipe. A sideways drag on the seek bar, or anywhere in the low part where it stands, moves the time, for a film and for an episode, and brings the controls back if they were gone. Live TV keeps its swipe (05 §5.8).
- **AC4** **Where a film starts.** The film left behind keeps its position (US-40), and each film opens where I left it, as from its page. So swiping back resumes the first film where it was.
- **AC5** **One stream.** The change goes through the player's one-stream lease: the current stream is released before the next one is asked for. The new title shows within **100 ms** of the press; after several quick presses only the last film is opened, **400 ms** after the last one. Nothing is asked for in advance: no stream URL, no second category.
- **AC6** **At the end of a film,** a card names the next film, with **Play next film** (focused), **Play again** and **Back**. **It never starts by itself**; autoplay is for episodes (US-35). The stream is already released. (amended 2026-12-23, UX §4.11.2: the wall and the table say it, instead of a card)
- **AC7** **At the ends of the list** there's no Next film on the last one and no Previous film on the first one; the keys and the swipe say so and nothing stops. A list doesn't start over.
- **AC8** **With no list** (a category too big for this device, `CATEGORY_TOO_LARGE`, or one that didn't load), the player is as without this story: no buttons, no card. The device never loads more than the film's own category for this.
- **AC9** Given the film fails to play, then **Previous film** and **Next film** stay in the bottom row (US-51c), so a film this device can't play can be passed. (amended 2026-12-22, OD-22, J7 in UX §5.4: on TV **Next film** stays a key of the failure screen and **Previous film** is in **More**, as while a film plays)
- **AC10** Back leaves the player for the page of the film now playing.

#### US-71 · One card per film and per series, across the accounts — `MOV-08` (C), `ACC-14` lite (L) (OD-24, v0.2)
(new 2026-12-23, `CORE-20`. AC1, AC3, AC5, AC8 to AC10: decided by the owner, OD-25, and OD-26 for 4K (its order is the orchestrator's reading, told to the owner); the rest is the PO's draft, in review with the design) The design and its measures: [`cards/DESIGN.md`](../packages/core/src/app/sources/cards/DESIGN.md), [ADR-0020](adr/0020-several-accounts-together.md) §13.
*As P2, I want to see a film once, whichever of our accounts have it, so that I choose a film and not a subscription.*
- **AC1** **One card.** Given two or more accounts take part under All accounts, then the copies of a film whose title and year agree are one card in Movies, and those of a series one card in Series, whatever the account, the language or the quality (OD-25 item 1). The title is the clean one the lists show (US-29 AC1), so two posters never show the same title and the same year. Two films of one title and two years are two cards; a film and a series are never one.
- **AC2** **No year.** Given a copy without a known year, then it never joins a copy that has one. It joins another account's copy without a year when the title and the language agree and each of the two accounts has only one by that title in that language. Two accounts on one server have the same copies: each copy is on one card.
- **AC3** **The grid.** Opening a category shows the films of the account in use as soon as its own grid would (US-26 AC4), without waiting for another account; the others' join it, and the count grows (OD-25 item 4). **Nothing moves under the focus or a finger**, and no card on screen changes its picture or its title. In Provider order what comes later is added at the end; in another order, a film that belongs above what is on screen waits until the grid is back at its top or left.
- **AC4** **What a card shows:** one picture, title and year, the account in use's when it has the film; the language chips of all its copies (at most two on the poster, all in the line that names the focused film); the bar, the **Watched** tick and the star of the title, whichever copy they came from. No account is named on a card.
- **AC5** **What it opens:** the copy last begun, one chosen in Sources included (for a series, the one whose episode was played last); else one in the household's first language; else the account in use's, whatever its language; else one in the household's next languages, in their order (OD-25 item 2). A copy known not to play now (its account is busy, or this device can't read its format) comes after those that can. Of one account's copies in one language, the one named 4K, UHD or 2160p is tried first, then the provider's order; HEVC, H.265, HDR and 8K in a name count neither way (OD-26). When it doesn't start, AC6 says what follows. The page names the account it reads.
- **AC6** **The others are one list, Sources,** the player's own (US-65): every copy of the card at once, by account, with its quality and its language. An account that isn't on the card is looked in when the list opens, and a copy found there says "Year unknown" or "Other language version" as today (US-65 AC1). Choosing one plays it, from the minute reached; once it plays, it is the copy last begun, which the card opens the next time (AC5), and for a series the account that goes on with the next episode. A copy of another account that Switch automatically plays isn't: nobody chose it. **When a copy doesn't start, or stops** (OD-26), the same account's next copy in that language comes before any other account's, by the setting "When a stream fails": it plays by itself, it is offered as "Play another version", or nothing happens. It counts as one of the tries (US-65 AC2), it goes on at the same minute, and once it plays it is the copy last begun. A busy, expired or refused account isn't asked again: the other accounts come at once. A copy known not to play here (its codecs, once the page has read them) counts as one that failed, without being asked for. On the TV it takes at most four presses from the page's first key; on the phone it is a key of the page.
- **AC7** **Continue watching, Up next and Favourites** show a title once; Up next goes on from the episode played last, in its own account. An episode saved before this version doesn't say its series' year: it joins when only one series of that title is known, else it stays an entry of its own until it is played again. Opened on another copy, it goes on at the same minute when the two run alike (within 1 %), at the same share when they differ by up to 5 %, else from the start.
- **AC8** **The star is the title's** (OD-25 item 3): starring sets it in the library of every account that has the title, and unstarring clears it in all of them. "Remove from Continue watching" removes the title.
- **AC9** **An account that goes away takes nothing with it** (OD-25 item 3): when a title with a known year is left, its minute is kept in the library of every account whose copy is on its card. An account added later, also after the first one ended, gets the star and the minute of such a title when it is next opened, starred or played, as long as the ended account is still saved. Removed before that, what only it knew is lost. No library is changed by an update, and no record is deleted by joining.
- **AC10** **Series.** The page shows the seasons of one account, and Sources the others. An episode is the same in two accounts when the season and the number agree and both have the same numbers in that season so far. When the account that the series plays from has no next episode and another one has it, the end screen offers it, names that account and waits for OK (OD-25 item 5). The next episode of the account that plays starts as in US-35.
- **AC11** **The bound.** One category is held at a time, of Movies or of Series; at most 10,000 copies on a TV and an iPhone and 20,000 elsewhere, all accounts together; one list is read at a time; the byte guard stays on. An account that doesn't fit, whose list is too large, or that fails isn't joined: the **From** switch then shows (US-69 AC3), with the joined accounts as one of its rows. All of it works without the companion.
- **AC12** Given one saved account, or one account chosen, nothing of this shows and nothing of it is read or written. Except in the Top 500, in Best rated (US-74) and on an actor's page (US-75), where a title is there once with one account too (UX §4.7.1, OD-35; §4.9.1): its card is the copy that comes first in the usual order, and each copy has its own card in every other entry. Given All accounts with only one account taking part because the others have ended, the lists, the pages and Home are that account's as today, and AC8 and AC9 still hold for a title that is opened, starred, played or removed there: the ended accounts' libraries are read.

#### US-64 · Smart categories — `PERS-10` (M), `MOV-03`, `HOME-04`, `HOME-05` (S) (OD-09 item 3, v0.2)
(new 2026-12-24, `US-64`'s design: **a proposal,** in review with it; what OD-09 item 3 decides is the owner's, the rest is the PO's draft) The design and its measures: [`smart/DESIGN.md`](../packages/core/src/app/smart/DESIGN.md).
*As P1, I want the films that answer my own question ("in French, good, recent"), wherever the provider filed them, so that I choose among films I may like and not among 70,000.*
- **AC1** **What one is.** A smart category is a saved filter over the whole catalogue of films or of series: a lowest rating, years (the last N, or from and to), languages by the chips of US-29, genres, and categories to leave out. All its conditions are met; of several languages or genres, one is enough. A title that doesn't say (no year, no rating, no genre) isn't in a filter that asks about it.
- **AC2** **Without any setting** there are five at most, by the household's languages: for films **Top rated** (8 and more), **Recent films in French** (7 and more, this year and the three before it; in the first language of the household that an account shows) and **Dubbed into Arabic** (when Arabic is shown); for series **Top rated** and **Dubbed into Arabic**. Each can be hidden. (amended 2026-12-25, OD-29: with US-72 these five are entries of Salon's list: Top rated, Dubbed into Arabic, and the years and New arrivals in place of Recent films) One for which every account that takes part has answered, and none has a title, isn't offered the next time the section opens; an account that hasn't answered keeps it there. It is offered again when an account, an index or what the household hides changes.
- **AC3** **Where they show.** In the rails of Movies and Series, after Favourites and before the provider's categories; the very first opening still lands on the provider's first category (amended 2026-12-25: with US-72, on the first entry of the household's first language). On Home, one row at the foot when it has something to show (two at most, chosen by the household); it is never waited for and never moves the focus.
- **AC4** **The order** is one: the titles added last come first. The rating says who is in, never who is first: the providers' ratings aren't measured, and a film rated 10 by its only viewer isn't in "Top rated" (a rating above 9.5 counts as none).
- **AC5** **Several accounts.** Under All accounts a title is one card, by the rule of US-71 AC1; two copies without a year stay two cards. The list comes a page at a time, 500 cards at most, and while the person is among the cards, none on screen moves or changes its picture (US-71 AC3), and those just below stay in the list, also when an account that answers late has a newer copy of them: only a film that wasn't there, and is newer, waits until the grid is back at its top or left. With one account chosen, or one alone that takes part, only its titles, and no copies are joined: HD and 4K are two posters (US-71 AC12).
- **AC6** **What the household hides stays hidden:** content languages (US-63), hidden categories (US-48) and adult titles (US-49), by the same rule as the lists and the search.
- **AC7** **When an account can't answer** (no index yet, refused, busy, no answer in 3 s), the others' titles show, and one line at the foot of the grid says which account is missing and, when it is known, when it will be there. When no account can, the grid says so, with **Try again** or the way to prepare the list. (amended 2026-12-24, OD-27) Opening a smart category asks for the missing index, or for one of more than 24 h, by OD-23 item 2's rules: never beside something that plays on this device, and stopped when something starts. A row on Home never asks for one. Without the companion there are no smart categories at all, and nothing says that there could be.
- **AC8** **Make your own,** on the phone, the tablet and the laptop: a name, the conditions of AC1, and how many titles each account has for them while one chooses. Twenty at most. A genre is offered only when an account's lists have genres. **On the TV one only chooses among them;** nothing is typed with the remote.
- **AC9** **Kept** on the device, and in the backup file (US-41). One that a newer Salon wrote with a condition this one doesn't know isn't shown, rather than shown without that condition; it is lost if the household changes its smart categories on that older Salon.
- **AC10** No device ever holds a catalogue for this: the filter is answered on the home server, one account per request, and the server isn't told which accounts belong together and keeps no filter.

#### US-72 · Salon's own categories — `PERS-13` (M) (OD-29, v0.2)
(new 2026-12-25, with its design, [ADR-0024](adr/0024-salon-categories.md): what OD-29 and OD-30 decide is the owner's, the rest is the PO's)
*As P1, I want one list of categories for all our accounts, in our languages and by what they are about, so that I look for "Arabic sport" and not for the way each subscription writes it.*
- **AC1** **One list.** Given one or more accounts take part, Live TV, Movies and Series show Salon's categories: a language, then a theme in it (ADR-0024 §1), each with what every account has of it. A category that the household sees is in at least one of them, also when its name says nothing Salon knows ("Others"); an account that was added brings its own without any setting. Whoever answers first, the entries keep their order, and none appears or goes under the focus: an account that answers late adds to the entries there are. Under **Others,** its lists can be chosen by the names their providers gave them.
- **AC2** **The order** is Arabic, French, English to start with, then Subtitled, Language not said, and Other languages when they are shown. The household can change the order of the three; the order of the sound (US-44) doesn't change with it.
- **AC3** **Short, and a way between languages.** A language has at most 12 entries; past that, always the same themes stand together in Others. On the TV, Left on the rail opens the list of the languages: from an Arabic entry to French takes three presses, to English four, and lands on the same theme when that language has it. No entry is empty.
- **AC4** **A name without a language** is shown under **Language not said**, by its theme; when the home server answers, its films and series also by their own genre. When its own titles, or nearly all other lists of its account, say one language, it is in that language instead, after the lists that say it themselves. That guess gives no language chip and hides nothing. (amended 2026-12-26, OD-34: of films and series, a list with subtitles is under Subtitled alone; an Arabic list whose name says that its films are from elsewhere is under Other languages, or under French or English when it says that too; one dubbed into Arabic stays under Arabic)
- **AC5** **What is hidden stays hidden:** a category hidden by hand (US-48), by the content languages (US-63) or as adult (US-49) gives nothing to any of Salon's categories. When the household shows adult lists, they are in one category of their own, the last, and in no other: no year, no New arrivals, no Others, no genre. A list that the household showed by hand is always in one.
- **AC6** **The provider's categories are one step away:** the last row of the rail opens them as they are today, the sheet of an entry names the lists it is made of and opens each, and a setting shows them first.
- **AC7** **While an entry is read.** Its first rows are there as soon as a provider's category would be. The foot says how many lists of how many are read; the count is "and more" until all are. Nothing on screen moves or changes its place; Sort waits until the list is whole. At most one list at a time is asked of a server, and two accounts of one server are read as one only when their lists are the same; when they differ, each is read, so that no channel is missing. A TV holds at most 5,000 channels, or 10,000 copies of films or series; past that the foot says so and leads to the provider's categories.
- **AC8** **Zapping** (US-20) goes through the channels that the entry had when the channel was chosen, in its order, and starts over at the end. A line of ornaments is no channel.
- **AC9** **Films by year.** Movies has a category for this year and for each of the two before it, all languages together, newest added first. When the home server answers, each has its genres under it, one of which can be chosen. A film whose year is known is only in its own. **Left on a year** gives that year in one of the household's languages, with its own genres: "French comedies of 2025" can be found.
- **AC10** **A country** can be chosen where Arabic lists name two or more, and only that country's lists are then read: as a row under the open entry, whose choice is kept (OD-30).
- **AC11** **Without the home server** all of this works from the names of the lists, but for what only it can answer: Top rated, a genre under a year, a year that no list names. While there is no index, or one is being prepared, the lists of the entry are there; a grid is never empty because of it.
- **AC12** **What the household did stays:** favourites, what it hid or showed, its order in a grid, its own smart categories (US-64). Taking one of Salon's categories off the rail hides nothing of what is in it elsewhere; Salon says so, and Settings brings it back.
- **AC13** No name of a category, a channel or a film leaves the device for this. The rules are checked by numbers alone (ADR-0024 §8).

#### US-73 · What the provider leaves empty, from a film database — `MOV-15` (M) (OD-29, `CMP-06`, v0.2)
(new 2026-12-25, with ADR-0024 §9)
*As P1, I want the genre, the year and the rating of films whose provider gives none, so that "Films 2026, comedy" shows the comedies.*
- **AC1** **Only what is empty.** Given a film or a series without a genre, a year or a rating, and a sure match (the provider's TMDB number, when the title agrees with it and the year is the same or the one beside it; or one single answer with the same title and the same year, looked for also when that number isn't confirmed; or, for a title that has only a name, one single title of that name, in a language that its lists may hold), then the home server uses TMDB's for Salon's categories and the smart ones. What the provider says is never changed. Without a sure match nothing is.
- **AC2** **What leaves the house** is a title, its year or its TMDB number, and the owner's key, from the home server alone. When someone opens the page of a film, a series or an actor, that one's TMDB number is sent at that moment: so TMDB learns which page was opened in this home, and when. No device ever asks TMDB for this, and no request names a provider, an account or anyone in the home.
- **AC3** **Without a key** nothing is asked, and everything else works. When the owner takes the key away, all that came from TMDB is deleted, and no backup of the home server has it. When it is only missing where it should be, Diagnostics says so.
- **AC4** **Nothing is kept more than 6 months:** a fact is asked again after 150 days, and deleted at 180 when it wasn't. It stays on the server: no page, favourite or backup on a device holds one.
- **AC5** **Slowly, and never in the way** (OD-31): one request at a time, 4 a second at most. Titles never asked about are asked at any hour; facts to ask again wait for the night, between 01:00 and 07:00. When TMDB says to wait, it waits; when it keeps saying so, it stops until the next night. It gives way to an index being built, and a page and a search keep their limits while it asks.
- **AC6** **About** shows TMDB's logo, smaller than Salon's, and the notice its terms ask for, whenever a key is there.

(amended 2027-01-01, AM-77: AC1, the year beside and the search by name after a wrong number; 2027-01-02, AM-81: AC1, a name alone; 2027-01-02, AM-84: AC2, the pages that are opened, US-75)

#### US-74 · Films and series by the language they were made in, and by year — `MOV-16` (M) (OD-33, OD-34, `CMP-08`, v0.2)
(new 2027-01-01, with ADR-0024 §1.1 to §1.3, §6.1; the words are a proposal until the pull request is approved)
*As P1, I want the Arabic films of 2024, and among them the Egyptian ones, without the American films that a provider put in its Arabic lists.*
- **AC1** **The language a title was made in.** Given the home server with the film database's key, each film and each series is under one of Arabic, French, English, Turkish, Asian, Indian, Spanish and other, by its original language, whatever list it is in. A dubbed or subtitled copy is where its film was made.
- **AC2** **Inside Arabic:** Egyptian, Tunisian, Khaliji, Syrian and Lebanese, by the country; a title of two of them is in both. One of another Arab country, or of none that is known, is in Arabic alone.
- **AC3** **By year:** in each of these, one entry a year from 2020 to this year, then one a decade, then those whose year isn't known. The provider's year goes first, then the film database's, then the list's.
- **AC4** **What the database doesn't know** is placed by the provider's list, as the lists' names say it (US-72), and under "Language not said" when they say nothing. Every title that the household sees is in at least one entry. A list that is subtitled, dubbed or "foreign" never makes a title Arabic.
- **AC5** **Filters:** a genre, a rating, "available in French", "available in Arabic". An entry that has no title with them isn't shown.
- **AC6** **A Top 500** of films and one of series, by the film database's ratings weighted by the number of votes, with titles that the household's accounts have. No adult title, concert or documentary is in it.
- **AC7** **Without the home server, without the key,** or while an index isn't sorted yet: the entries of US-72, from the lists' names. Nothing waits for it, and no device keeps what the database says.
- **AC8** **Live TV doesn't change.** What the household hid, its favourites and its own filters stay as they are.

#### US-75 · The actors of a film or a series, and what we have with them — `MOV-11` (M) (OD-33, `UI-23`, v0.2)
(new 2027-01-02, with ADR-0024 §9.2; the owner's answers: OD-36)
*As P1, I want to see who plays in a film, and with one press all that we have with that actor.*
- **AC1** **On a film's or a series' page,** given the home server with the film database's key and a title that it knows: up to twenty actors in the order of the credits, each with a photo, the name as the database writes it, and the role. Without a photo, two initials.
- **AC2** **OK on an actor** opens their page: the photo, the name, and the films and the series of every account in the view, one card a title, with one account too, the newest first, without what the household hides.
- **AC3** **Two people of one name are two people:** an actor is known by the film database's number, never by the name.
- **AC4** **Back** returns to the same actor in the row, and from a film of theirs to the same card.
- **AC5** **When something is missing** (the home server, its key, the film in the database) the page is today's, without a word and without a wait. On an actor's page, what couldn't be read is said, and never taken for "none".
- **AC6** **A device keeps nothing of it** once the app is closed, and asks the home server only. The film database learns which pages are opened in this house, never by whom, on which device or from which provider's account.

### E5 — Series

#### US-32 · Series categories — `SER-01` (M)
- **AC1** These work as in US-26 (AC1 to AC4), using `get_series_categories` and `get_series&category_id`. **No device requests the full, unfiltered `get_series` list.**

#### US-33 · Series detail — `SER-02` (M)
- **AC1** Seasons are built from the keys of `episodes`, which can arrive as an object or as an array, and are sorted by number. The `seasons` array is used only for decoration.
- **AC2** Each episode shows its number, its title ("Episode N" if there's none), its duration when known, the start of its plot, and a progress or watched marker. (amended 2026-12-22, OD-22, the orchestrator's proposal: on TV the card shows the number and the marker, the title and the hour it ends stand above for the focused one, and the plot is under More; UX §4.9)
- **AC3** The season picker works with the D-pad. It opens on the season of the next episode to watch.
- **AC4** A season with more than 200 episodes is virtualised.

#### US-34 · Continue series — `SER-03` (M)
- **AC1** The main button follows these rules:

  | Situation | Button |
  |---|---|
  | The last episode played is in progress | **Resume S2 E4 at 12:30** |
  | Otherwise, a next episode exists | **Play S2 E5** |
  | Every episode is watched | **Watch again from S1 E1** |
  | Nothing has been watched | **Play S1 E1** |

  (amended 2026-12-23, UX §7.6: the short name of an episode is written "S2 E5" everywhere, "S2 É5" in French, instead of "S02E05")

  (amended 2026-12-22, OD-22, J8 in UX §5.4: on TV there is no main button: the series' page opens with the focus on that same episode, in the row of episodes, and OK plays it)
- **AC2** The same item appears in Home's **Up next** row and plays with one OK. (amended 2026-12-22, OD-22, J1 in UX §5.4: in Home's row "Continue", at the date the series was last watched, so an episode finished last night has its next one at the head of the row)
- **AC3** "Next" means the next episode number, then the next season. It crosses season boundaries.
- **AC4** (added 2027-01-01, `US-34b`, the owner's remark after testing the real app) **The seasons and the episodes are one key away while an episode plays.** A key in sight, **Episodes**, right after Next episode and also on the last episode, opens the list of the seasons and the episodes on the one that plays; choosing another plays it at once from where it was left, through the same lease (one stream). The list is that of the account that plays; when no list can be read, the key isn't there. In Home's row "Continue", the sheet of a begun episode's card has **See the series**, as a next episode's has; on the TV that sheet opens by holding OK, a shortcut only. (UX §4.5, §4.11.1, §4.11.4, §5.9, §6.3)

#### US-35 · Autoplay next and "Still watching?" — `SER-04`, `SER-05` (S)
- **AC1** In the last 15 s of an episode (when the duration is known), or when it ends, a card shows "Next: S2 E5 in 10 s" with **Play now** (focused) and **Cancel**. At zero it plays the next episode. **Cancel** or Back stays on the episode that ended. (amended 2026-12-23, UX §7.6: the short name "S2 E5" instead of "S02E05")
- **AC2** A Settings switch, **Autoplay next episode** (on by default), turns this off. This story is for episodes only: a film never starts by itself (US-70 AC6).
- **AC3** After **3 episodes autoplayed in a row with no input**, the next autoplay is replaced by "Still watching?" with **Continue** and **Stop**. If nobody answers within **60 s**, playback stops and the connection is released.
- **AC4** The next episode's details are already loaded (`SER-10`). Its stream URL is requested only when it starts.

#### US-36 · Next episode loaded just in time — `SER-10` (M)
- **AC1** While an episode plays, the next one is worked out from the series details already loaded. No stream URL for it is requested before it starts (checked in the network log).
- **AC2** If the series details are more than 6 h old when the next episode starts, they're refreshed first.

### E6 — Search (v0.2)

#### US-37 · Search across the whole catalogue — `SRCH-01`, `SRCH-03` lite, `SRV-07` lite (M, v0.2)
(v0.1 has no search; OD-03.)
*As P1, I want to type a few letters and find any channel, film or series, even on the LG.*
- **AC1** Search can be reached from Home and from the menu in **≤ 2 presses**. There's one input field. Results are grouped into Channels, Films and Series, **up to 50 of each**.
- **AC2** With the index ready, results appear **≤ 1 s (P90)** after the user stops typing (a 300 ms pause), on the reference TV.
- **AC3** (amended 2026-12-23, OD-23) Given an account being searched has no index yet, or its index is more than 24 h old, then:
  - the device asks the companion API to build or refresh it, sending the account's credentials over the private network
  - the server holds the credentials **in memory only, while the build runs**
  - a first build for the measured catalogue finishes within **120 s**
  - meanwhile, search covers the categories cached on the device and shows "Full search ready in about a minute"
- **AC4** The index contains no credentials. Its ID is computed on the server, as an HMAC of the host and the username or, if G0-9 shows that replacement accounts share stream ids, of the host and a catalogue fingerprint, so a replacement account reuses the index (A4, CTO m-10). It's deleted after 30 days without use. It's refreshed at most once every 6 hours per account, and once more when a new version of Salon reads titles or languages by other rules (AM-40): only when a build is asked for, never by itself.
- **AC5** Given the companion API can't be reached, then search covers the categories cached on this device and says "Searching only categories you've opened".
- **AC6** Categories hidden by the language choices (US-63) and adult categories (`PAR-02`) are left out of the results.
- **AC7** Choosing a result opens the same detail page or player as browsing does.
- **AC8** **No device ever downloads the full, unfiltered film or series list.** QA checks the network log.

#### US-38 · Forgiving and Arabic-aware matching — `SRCH-02`, `SRCH-10` (M, v0.2)
- **AC1** Matching ignores case, accents, punctuation and the tags `MOV-05` removes. "amelie" finds "Amélie", and "spider man" finds "Spider-Man".
- **AC2** Each word can match the start of a title word: "harr pot" finds "Harry Potter".
- **AC3** Words of 5 letters or more tolerate one typing mistake: "pirats" finds "Pirates".
- **AC4** Ranking: an exact title first, then titles that start with the query, then titles with a word that starts with it, then near matches. Ties go to the most recently added.
- **AC5** (`SRCH-10`, OD-01) **Arabic letter forms are equal:** أ, إ, آ and ٱ match ا; ة matches ه; ى matches ي. "احمد" finds "أحمد", "مدرسه" finds "مدرسة", and "مصطفي" finds "مصطفى".
- **AC6** (`SRCH-10`) **Diacritics, tatweel and invisible marks are ignored:** "مُترجَم" and "مـترجم" both find "مترجم". Direction marks and zero-width characters in provider names never stop a match.
- **AC7** (`SRCH-10`) **Both halves of a bilingual name are searchable:** for `French Movies | أفلام فرنسية`, both "french" and "افلام" find it. A query can mix scripts.
- **AC8** (`SRCH-10`) A word without the article finds the word with it ("مدينة" finds "المدينة"), and Arabic-Indic digits match Latin digits ("٢٠٢٤" finds "2024").
- **AC9** The same normalisation (ADR-0019 §7) runs in the server index and in the device's fallback search (US-37 AC5), so results don't change when the companion is down, only their coverage. It's tested with a fixture of at least 50 Arabic and mixed-script placeholder names, never real provider data.
- **Out of scope:** transliteration, where a Latin query finds an Arabic-only name ("almadina" finding "المدينة"). It may come Later.

### E7 — Library

#### US-39 · Favourites — `LIB-01` (M)
- **AC1** The favourite switch is available on channels (US-25) and on film and series detail pages, **≤ 2 presses** from the item. Its state shows as an icon with a label.
- **AC2** Favourite films and series appear in Home's rows and in a "Favourites" category inside Movies and Series.
- **AC3** If a favourite disappears from the catalogue, it stays saved but isn't shown. Finding it again ("orphan rescue", `LIB-06`) comes Later.

#### US-40 · Resume points and Continue watching — `LIB-02`, `LIB-03` (M)
- **AC1** For films and episodes, the position is saved every **10 s** while playing, and also on pause, on Back or exit, on an error, and when the page is hidden.
- **AC2** Opening an item watched for more than 60 s and less than 95 % offers **Resume from 42:10** (focused) and **Start over**. (amended 2026-12-22, OD-22, the orchestrator's proposal: the words are **Resume**, with its place beside it, and **From the start**; UX §4.8)
- **AC3** Resuming starts within **±5 s** of the saved position.
- **AC4** The Continue watching row lists items in progress, newest first, **up to 20**. Each can be removed from the row.
- **AC5** Live channels never create resume points.

#### US-41 · Export and import — `LIB-08` (S, v0.2)
- **AC1** On the phone or desktop, Settings has **Export library**. It downloads a JSON file with favourites, resume points, watched states, the content-language choices and category ticks (US-63), and settings, including the track preferences (US-44). Accounts are left out unless **Include accounts (contains passwords)** is ticked, which shows a warning.
- **AC2** Importing merges with what's there: favourites are combined, and for resume points the most recent one wins. The app reports how many items were added. A file that isn't valid is rejected, with nothing changed.
- **AC3** The file has a version number (`schemaVersion`) and its format is documented, so the later sync can import it.

### E8 — Player

#### US-42 · Player controls — `PLY-01`, `NAV-05` (M)
- **AC1** For films and episodes, the controls show the title, play/pause, a seek bar with elapsed and remaining time, −10 s and +10 s, the audio and subtitle menu (when available), the favourite switch and close. The layout is the same on every device, adapted to its input. (amended 2026-12-22, OD-22, J7 in UX §5.4: on TV, −10 s, play/pause and +10 s are done with the arrows and OK, without buttons on the screen, and the favourite switch is in **More**; the buttons come back with a pointer)
- **AC2** TV: OK toggles play/pause and shows the controls. Left/Right skip −10/+10 s; holding the key speeds this up to 30 s and then 60 s steps. The controls hide after 5 s without input.
- **AC3** Touch: a tap shows or hides the controls, and buttons are at least 44 pt. (amended 2026-12-22, OD-22, J17 in UX §5.4: on the unfolded Fold held upright the controls and the list stand under the picture and stay; after 8 s without a touch they dim, still readable, and the next touch only lights them again. Full screen gives the picture alone) On the iPhone, full screen may use the system player. **UNVERIFIED (G0-3):** how much of our own overlay is possible there.
- **AC4** Seeking always jumps to a position. There's no fast-forward by playback speed, because LG supports only normal speed.
- **AC5** Live: no seek bar. The controls show the channel information and the list button.
- **AC6** There's only one player, reused for every play. Two video elements never load at the same time.

#### US-43 · Choosing the web playback engine — `PLY-03` (M)
- **AC1** The playback engine comes from the capability table (data):
  - the built-in `<video>` player when it can play the stream type (for example HLS on Safari and LG)
  - otherwise the hls.js library for HLS
  - `<video src>` for regular film files
- **AC2** hls.js, and any other engine library, is loaded **only** on devices that need it. It's never part of the first download.
- **AC3** If the chosen engine fails with a format or cross-origin (CORS) error, the app tries the next option in the table once, then shows a `DIAG-03` message.
- **AC4** The performance log (`DIAG-10`) records which engine each play used; from v0.2 the device report (`DIAG-05`) shows it too.

#### US-44 · Audio and subtitle tracks, preferred languages — `PLY-04` (S), `PLY-05` (M), `PLY-06` (M)
*As P1 or P3, I want French, Arabic or English sound, and subtitles when the sound is in another language, without opening a menu every time.*
- **AC1** (`PLY-04`) Given the engine exposes more than one audio track (for example Safari with HLS, or hls.js), then the controls offer an **Audio** menu listing tracks by language name ("Track 2" if there's none). The choice is remembered for that item.
- **AC2** (`PLY-05`) Given the engine exposes text subtitles (HLS WebVTT, or the browser's own text tracks), then a **Subtitles** menu offers Off plus each track by language name. The choice is remembered for that item.
- **AC3** Given the engine exposes no tracks (for example MKV files in most browsers), then the menus are hidden, never shown empty. Burned-in subtitles need nothing: they're part of the picture. *(Amended by OD-09: where the device has a file picker, the Subtitles menu is always offered on films and episodes, with **Load a subtitle file…** (`PLY-07a`); the Audio menu keeps this rule.)*
- **AC4** (`PLY-06`, OD-01) **Preferred audio.** The provider sends no track information, so the choice is made **after the stream loads**, when the engine reports its tracks. The app picks the first audio track whose language is in the audio order, **Français → العربية → English** by default. If no track has a recognised language, the engine's default track stays.
- **AC5** (`PLY-06`) **Subtitles on by themselves.** When the audio is in another language, the app turns on the first subtitle track in the subtitle order, **العربية → Français → English** by default. When the audio is in a preferred language, subtitles stay off. When no subtitle track matches, or the audio language can't be told, subtitles stay off.
- **AC6** (`PLY-06`) **When tracks carry no language** (the common case), the category's tags decide (ADR-0019 §6): a **Sub** tag means "another language", so subtitles turn on if a track exists; an FR, AR, EN or Dub AR tag means "a preferred language", so they stay off.
- **AC7** (`PLY-06`) The choice never reloads the stream. It's applied again if the track list changes (live HLS can add tracks late), unless I picked a track during this playback. A choice I made earlier for the same item (AC1, AC2) wins over the orders.
- **AC8** (`PLY-06`) **Settings → Playback → Audio and subtitles** shows both orders and a switch, **Subtitles for other languages** (on). Each order lists Français, العربية and English and can be rearranged with the remote (move up, move down) or by touch. Changes apply from the next play. The settings belong to the device; the v0.2 export carries them.
- **AC9** If G0a shows that subtitled content (`[مترجم]`, "English Sub") carries its subtitles as tracks that a device's engine can't expose (for example inside MKV), then on that device the detail page of an item with a **Sub** chip and that container says "Subtitles may not show on this device", and offers the external player where there is one (`PLY-13`). The rule is capability data, not code.
- **QA:** the three OD-01 test items (one `[مترجم]` film, one "English Sub" episode, one `.mkv` film) are played on every device at each release, and the result (subtitles shown and chosen by themselves, shown only by hand, or missing) is recorded.

#### US-45 · Open in an external player — `PLY-13`, `SEC-04` (M)
*As P2, I want MKV films to open in VLC, so that a quarter of the catalogue isn't off-limits on the iPhone.*
- **AC1** iPhone: **Open in VLC** is the main action for films VLC must play (`MOV-04`) and a secondary action for every film and episode. It opens VLC with the **original** stream URL through `vlc-x-callback://x-callback-url/stream?url=<encoded>`. If VLC hasn't opened after 2 s, a hint suggests installing it. **UNVERIFIED (G0-3):** that this works from a Home Screen app.
- **AC2** CHiQ: **Open in another app** asks Android to open the stream in another app, through the `DIST-07` launcher's bridge (or an `intent:` URL if a browser is used instead). It's hidden if G0a shows it doesn't work on that route.
- **AC3** Desktop: **Copy stream link**. Because the Clipboard API needs a secure context, the fallback shows the link in a field the user can select and copy.
- **AC4** The first time on each device, a warning says: "This link contains your account password. Only open it in apps you trust." It has **Don't show again**.
- **AC5** Help states the limitation: watching in VLC doesn't update the resume point.

#### US-46 · Recovery from stalls and expired tokens — `PLY-14` (M)
- **AC1** Given a film or episode stalls for **more than 10 s**, or there's a network or media error, then the app requests the **original** URL again (fresh token) and jumps back to the last known position (±2 s). It makes up to 3 attempts, waiting 1, 2 and 4 s, and shows "Reconnecting…" meanwhile.
- **AC2** Given playback was paused for **more than 5 min**, when I press Play, then the app reloads from the original URL at the paused position. This avoids a failure on an expired token. **UNVERIFIED:** how long tokens last (G0-5).
- **AC3** Redirected (tokenised) URLs are never stored.

#### US-47 · Release the connection — `PLY-27` (M)
*As the household, we want a device that isn't being watched to free the account's single stream.*
- **AC1** Given playback, when the page is hidden (another app opened, the TV switched input, the screen locked, the tab hidden), then the stream stops and the player lets go of its source **within 2 s**. A film or episode position is saved first. (amended 2026-12-25, OD-22, [ADR-0021](adr/0021-android-app.md)) **On a phone or a tablet, the Android app has two exceptions:** the film goes on in the picture-in-picture window, or by its **sound only** when the person asked for that. Either still counts as the account's one stream. Never on a TV.
- **AC2** Given live playback with **no input for 4 h**, then "Still watching?" appears. If nobody answers within 60 s, playback stops.
- **AC3** Leaving the player with Back always stops the stream and lets go of the source. Coming back to the player starts again with a fresh URL.
- **AC4** Once playback has stopped, the network log shows no further requests to stream URLs.

The playback states every engine must follow:
```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Starting: play item, request ORIGINAL url
  Starting --> Playing: first frame
  Starting --> Failed: error or 15 s timeout
  Playing --> Recovering: stall (8 s live, 10 s VOD) or error
  Recovering --> Playing: fresh url works (max 3 tries)
  Recovering --> Failed: tries used up
  Playing --> Releasing: zap, Back, page hidden, idle timeout, account switch
  Starting --> Releasing: zap or Back
  Recovering --> Releasing: user action
  Releasing --> Idle: source detached, position saved
  Failed --> Idle: DIAG-03 message shown
```

### E9 — Content control

#### US-48 · Hide one category — `PERS-01` (M), folded into US-63
(amended, OD-01) The prefix filter (old AC2) is removed: this provider's category names follow no single prefix scheme. Choosing categories is now US-63. What stays here is the shortcut for one category.
- **AC1** On any category (TV: the options action; touch: a long press or the "⋯" button), **Hide this category** hides it from the lists, from Home and, from v0.2, from search, for this provider host. It's the same as unticking it in the review list (US-63 AC5), and it can be ticked again there.
- **AC2** After hiding, a short confirmation says where to bring it back ("Settings → Content languages").
- **AC3** Hidden categories stay hidden after the account is replaced on the same host (US-63 AC9).

#### US-49 · Adult categories hidden by default — `PAR-02` lite (S)
- **AC1** These are hidden by default, for every newly added provider, in the lists, on Home and (from v0.2) in search:
  - categories whose name contains a whole word from the adult keyword list (for example `xxx`, `adult`, `18+`, `+18`), ignoring case. The list can be changed.
  - items marked `is_adult = 1`
- **AC2** Settings has **Show adult categories**, off by default. Settings also says that a PIN comes in a later version (OD-02 D-13).
- **AC3** A category flagged by mistake can be shown again on its own, without showing all the others.
- **AC4** Adult categories never appear in the content-language review list (US-63). The adult rule is checked first, so no language choice can show them.

#### US-63 · "What does your family watch?" — `HOME-02`, `PERS-01` (M) (new, OD-01)
*As P1, I want the app to show only the categories in the languages my family watches (French, Arabic, English, and anything subtitled), so that about 350 provider categories become a list we actually use.*

It appears once per provider host, as a step after the first successful login on that host, and any time in **Settings → Content languages**. [ADR-0019](adr/0019-content-languages.md) describes the classifier and the visibility rule; UX §4.17 designs the screen (S20).
- **AC1** **When the step opens.** Given I save an account (US-04) on a provider host (scheme + host + port) that has no content-language choice yet, then "What does your family watch?" opens before Home. Given the host already has a choice (a second account, or a replacement on the same host, US-08), then the step is skipped and Home opens. (amended 2026-12-22, OD-22, J11 in UX §5.4, ADR-0012 §8.1: a TV without any account that receives its first ones from the phone skips the step and keeps the defaults; the step stays in Settings)
- **AC2** **Four switches:** **Français**, **العربية**, **English** and **Subtitled** (the last one in the interface language). Each language name is written in its own language and script. All four are **on** by default, which is the household's answer (OD-01). Each switch shows its state in words, never colour alone.
- **AC3** **Pre-ticked by the classifier.** Every live, film and series category is ticked or unticked by the keyword rules (ADR-0019 §1–2), with no request beyond the three category lists:
  - a category whose tags match a switched-on choice is ticked (Français → FR; العربية → AR and Dub AR; English → EN; Subtitled → Sub)
  - a category with no language signal is ticked and grouped under **Not sure** (kids and anime categories often look like this)
  - a category tagged only with other languages is unticked
  - adult categories never appear here; they follow US-49
- **AC4** **Classifier checks.** Unit tests on placeholder names (never real category names) must give these results:

  | Category name (placeholder) | Section | Result |
  |---|---|---|
  | `FR \| Action` | Movies | Français, ticked |
  | `French Movies \| أفلام فرنسية` | Movies | Français only: the Arabic half doesn't make it Arabic |
  | `Tunisia تونس` | Live | العربية (a country name, used for live only) |
  | `Turkish Series [مترجم]` | Series | Subtitled, ticked |
  | `English Sub` | Series | Subtitled, **not** English |
  | `Cartoons [مدبلج]`, `Kids [AR-DUB]`, `Series MODBLJ` | Series | Dub AR, ticked by العربية |
  | `DE \| Filme`, `Germany` | Movies, Live | Unticked |
  | `Kids`, `Anime` | Any | Not sure, ticked |

  On the anonymised fixture made from the captured catalogue (placeholder names that keep each name's pattern), at least **95 %** of categories get the result the PO expects.
- **AC5** **The review list.** Beside the switches (TV) or below them (phone), one list per section, each with its count of ticked categories over the total, for example **Live 113/181 · Movies 61/103 · Series 40/67**. Inside a section, categories are grouped as **Your languages**, **Not sure** and **Other languages**, in the provider's order within each group. OK (TV) or a tap ticks or unticks one category, and the section count updates within 100 ms. Ticking never moves the row, so the focus stays put.
- **AC6** **Switches and ticks together.** Turning a switch off unticks the categories that only it ticked; turning it on ticks them again, within 300 ms for 350 categories on the reference TV. A category I ticked or unticked by hand keeps my choice whatever the switches do, and is marked "Changed by you".
- **AC7** **Saving the first-run step.** **Save and continue** is focused when the step opens, so accepting the defaults is one press. It saves the switches and my changes, then opens Home. Back does the same: the step never blocks the way to Home, and Settings can change it later.
- **AC8** **The effect.** Unticked categories disappear from the Live, Movies and Series category lists and from Home's rows; from v0.2 they're also left out of search (US-37 AC6). Nothing is deleted: favourites and resume points in an unticked category come back when it's ticked again.
- **AC9** **Kept across accounts.** The switches and my changes belong to the provider host (keyed like the library, `LIB-05`), so they survive replacing or adding an account on the same host. A different host gets its own step. A category that the provider renumbers keeps my choice if its name is unchanged.
- **AC10** **Settings → Content languages** is the same screen, showing the current choices. Changes apply at once, like other settings. It adds **Reset to automatic**, which removes my changes after a confirmation and keeps the switches.
- **AC11** **When the lists can't load.** If the category lists don't load within 10 s, the step shows the switches only, with "The category lists didn't load. Your choice will apply as soon as they do." **Save and continue** still works, and the review list fills in when the lists load later.
- **AC12** **Speed.** The step is usable within **2 s** of **Save** when the category lists are cached, and within **5 s** when they aren't, on the reference TV. Classifying about 350 names takes **≤ 100 ms** in the background worker (UNVERIFIED; measured at G0b).
- **AC13** **Per device.** Each device makes its own choice; there's no sync before Later. From v0.2, export and import carry it (`LIB-08`).
- **AC14** **Rules as data.** The keyword rules are data with a version number, shown in Diagnostics. When the rules change, every category is classified again, and my changes stay.

### E10 — Diagnostics and settings

#### US-50 · Account status — `DIAG-01` (M)
- **AC1** Accounts → an account → **Status** shows:
  - the status
  - the expiry date and countdown, and whether it's a trial
  - active and maximum connections (active only if the provider gives it; U1)
  - the allowed formats and the creation date
  - the server's time zone and time
  - when it was last checked

  **Check now** can be used once every 30 s at most.
- **AC2** The host and username are partly hidden. The password is never shown on this screen.

#### US-51 · Clear error messages — `DIAG-03` (M)
*As P3, I want to know what went wrong and what to do about it.*
- **AC1** Each condition below shows its plain-language message and actions. The main message never shows a generic "Error" or a raw code; codes go under **Details**.
- **AC2** When the message is about an expired or busy account, and another saved account is Active, it includes **Switch account**.
- **AC3** **Details** never contains credentials (`SEC-02`).

| Condition | How it's detected | Message (EN, wording by UX) | Actions |
|---|---|---|---|
| Wrong login | `auth = 0`, HTTP 401 or 403 on the account check | "Username or password was refused." | Replace, Switch account |
| Expired | `status = Expired` or `exp_date` in the past | "This account expired on ‹date›." | Replace, Receive from my phone (TV, with the companion), Switch account |
| Banned / disabled | `status` | "The provider has disabled this account." | Replace, Switch account |
| **Account busy** (connection limit) | The stream is refused while the account check says Active (the start-failure classifier, architecture §6.3). `active_cons` is not used: Diagnostics shows it for information only, because it can be wrong (decisions-log OD-08). UNVERIFIED (U5): exactly how the provider signals this. | "This account is already playing on another device. It allows 1 stream at a time." | Retry (one automatic retry after 3 s first), Switch account |
| Provider unreachable | Timeout, DNS failure, connection refused | "Can't reach the provider. Check the internet connection or try again later." | Retry |
| Provider down | HTTP 5xx, Cloudflare 52x | "The provider's server is having problems (‹code›)." | Retry |
| Device offline | `navigator.onLine === false` and the request fails | "This device is offline." | Retry |
| Format not supported | Media format or decoding error | "This video's format (‹MKV›) doesn't play on this device." | Open in VLC / another app, Back |
| Title removed | HTTP 404 on the stream | "This title is no longer available from the provider." | Back |
| Not an Xtream server | Response isn't JSON | "This address doesn't answer like an Xtream server." | Edit |
| Companion API down (v0.2) | API unreachable | Non-blocking notice: "Search is limited right now." | — |

#### US-52 · Diagnostics screen — `DIAG-10` (S, v0.1), `DIAG-05` (S, v0.2)
- **AC1** (v0.1) Settings → **Diagnostics** shows the app version and build date, the UI mode (and whether it was chosen automatically), the interface language, and the version of the content-language rules (US-63 AC14).
- **AC2** (`DIAG-10`, v0.1) A performance log keeps the last 50 events: app start to usable Home, Play to first frame (live and VOD, with the playback engine used), zap to first frame, opening a category and, from v0.2, search. Each event shows the app's share and the network or provider's share where they can be measured, with a P50/P90 summary.
- **AC3** The log contains **no credentials and no full stream URLs**; items are recorded only by kind and id.
- **AC4** **Show report as text** displays the report for copying. Nothing is uploaded anywhere.
- **AC5** (`DIAG-05`, v0.2) The screen adds the device report: the browser identification (user agent), the screen size and pixel ratio, the formats the browser reports it can play (HLS, H.264 MP4, HEVC, MKV, AC-3, E-AC-3, from `canPlayType` and the media checks) and the remote keys received during this session. Until then, the G0a probe page records these facts for each device (OD-02 D-7). (amended 2026-12-24, `US-52b`) **The keys are those of a key test, not of the session:** **Test the keys** opens it, each key then shows with its name, its code and what Salon does with it, and does nothing else; Back ends it, or 30 seconds without a key. No key is recorded outside it: a session's keys can hold a password typed on the remote, and the report is made to be sent. What Salon's own table believes stands beside the browser's answer where the two differ.

#### US-53 · Data and privacy settings — `SET-04` (S)
- **AC1** Settings offers **Clear catalogue cache**, **Clear watch progress**, **Remove all accounts from this device** and **Reset app**. Each asks for confirmation and says what will be lost.
- **AC2** After **Reset app**, the app is back in its first-launch state (`ONB-01`).

#### US-54 · About and legal — `SET-05` (M)
- **AC1** About shows the name, the version and build date, the disclaimer (§7), the list of open-source licences, and the sentence "Salon sends nothing to anyone except your provider and your home server."
- **AC2** About can be reached from the welcome screen and from Settings.

### E11 — Enablers backed by the non-functional requirements

#### US-55 · Loading and caching the catalogue — `PERF-01`, `PERF-02`, `PERF-05`, `PERF-09` (M)
- **AC1** Lists are requested one category at a time. No device requests the full, unfiltered film or series list.
- **AC2** The device caches each provider's categories (6 h) and category contents (12 h). Cached data shows immediately and is refreshed in the background. The screen changes only if the visible content changed.
- **AC3** Any response over 500 KB is parsed and cleaned up in a background worker, off the main thread.
- **AC4** Requests to the provider are limited:
  - at most **4 at the same time**
  - the account check at most once every 30 s per account
  - after HTTP 429 or 5xx, retries wait 1, 2, 4 and then 8 s, with 3 retries at most
  - **a failed login is never retried automatically**
- **AC5** The cache uses **≤ 50 MB per provider host**. The categories used least recently are removed first. The library is never removed to make room.
- **AC6** The Xtream adapter absorbs every quirk listed in the research (§2.7): numbers sent as strings, `[]` sent instead of `{}`, base64 EPG text, missing fields, and so on. Each quirk has an automated test with sample data. A broken item is skipped and logged; it never breaks a list.

#### US-56 · Virtualised lists and memory — `PERF-03`, `PERF-04` (M)
- **AC1** Any list or grid of more than 60 items renders only what's visible plus one screen either side. A page in TV mode has **≤ 1,500 elements**.
- **AC2** Images follow US-30. Images that are off screen are released, so image memory stays bounded.
- **AC3** On the reference TV, 30 min of browsing and zapping causes no page crash, and memory use (the JavaScript heap) grows by **≤ 15 MB**. This is measured in desktop Chrome slowed down 6 times as a stand-in, plus a long run on the TV itself.

#### US-57 · Performance budgets — `PERF-12` (M)
- **AC1** Each release (v0.1, v0.2) meets every budget in §5.1 on the reference TV, or the owner approves a written exception.
- **AC2** The size budgets in §5.1 are checked by the build, which fails if one is exceeded.

#### US-58 · Privacy and security basics — `SEC-01`, `SEC-02`, `SEC-03`, `SEC-05` (M)
- **AC1** (`SEC-01`) The app makes requests only to:
  - its own address
  - the provider hosts the user entered, and the servers they redirect to
  - the image hosts named in the provider's data

  (amended 2026-12-25, OD-29) The home server asks one address more, TMDB's, as US-73 says; a device never does.

  A network log of a full test session confirms this.
- **AC2** (`SEC-02`) Usernames and passwords are hidden in the UI, logs, error details and Diagnostics, including inside stream URLs (`/live/U•••/•••/123.m3u8`).
- **AC3** (`SEC-03`) The server answers only on the LAN and the tailnet, with no port forwarding on the router. From v0.2, the companion API refuses any request that doesn't come from the home LAN range or the tailnet range (`100.64.0.0/10`).
- **AC4** (`SEC-05`) Nothing is loaded from a CDN when the app runs. The server sends a Content-Security-Policy with `default-src 'self'`, `script-src 'self'` and `worker-src 'self'` (no `blob:` workers, C-3). It allows images, media and API calls over `http:`, because the provider hosts are whatever the user enters, and `media-src` keeps `blob:` for MSE playback.
- **AC5** The server also sends `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` and `frame-ancestors 'none'`.

#### US-59 · Content-free build check — `SEC-08` (M)
- **AC1** The build fails if its output contains any of these:
  - a hostname not on the allowed list (`provider.example`, the TMDB image pattern used for resizing, licence URLs)
  - a string that looks like a credential
  - an image other than the app's own icons (amended 2026-12-25, OD-29: and TMDB's logo in About, that one file by its hash)
  - playlist data or sample catalogue data
- **AC2** Test data uses placeholders only and is never part of the build.

#### US-60 · Accessibility basics — `A11Y-01`, `A11Y-03` lite, `A11Y-05` (M / S)
- **AC1** On both TVs, a checklist confirms the TV text sizes, focus ring, contrast and safe area from §5.7.
- **AC2** Every interactive element has an accessible name. On the iPhone, a VoiceOver test covers logging in, opening a film, playing, pausing and going back.
- **AC3** A status is always shown with text and an icon, never with colour alone.

#### US-61 · Interface languages and mixed-direction titles — `I18N-01`, `I18N-02`, `I18N-05` (M), `I18N-04` (S)
- **AC1** (`I18N-01`) No interface text is written directly into the code; a lint rule enforces this. A test language with accents and text 35 % longer than English fits without being cut off, on the TV and on the phone.
- **AC2** (`I18N-02`, OD-02) **The interface is complete in English and French.** The language follows the device (French when the browser's language starts with `fr`, English otherwise), and **Settings → Display → Interface language** (Automatic · English · Français) overrides it on that device. Switching takes effect at once, without a reload and without losing the current screen. The build fails if a French string is missing.
- **AC3** (`I18N-04`) Dates, times, numbers and durations follow the interface language, with a 24-hour clock in both: English "Tue 8 Dec, 21:40" and "1,240"; French "mar. 8 déc., 21:40" and "1 240" (exact output depends on the browser's `Intl` data, UNVERIFIED on Chromium 79). Durations read "1 h 52 min" in both. Plurals follow each language's rules (French uses the singular for 0 and 1).
- **AC4** (`I18N-05`, OD-01) **Titles that mix writing directions display correctly.** Provider text gets its direction from its own first strong letter (`dir="auto"`) and is isolated from the interface text around it. Given a fixture of mixed-script names (for example `French Movies | أفلام فرنسية`, `Tunisia تونس`, `[مترجم] Series Title 2`, an Arabic title followed by a year), each name shows its words in the right order, punctuation and numbers stay next to the words they belong to, and a cut name ends with its ellipsis at its own end. This holds in the English and the French interface.
- **AC5** The CSS uses direction-neutral ("logical") properties, enforced by a lint rule, so the Arabic interface (Later) doesn't need a layout rewrite.
- **AC6** If G0a shows that a TV can't display Arabic text (missing glyphs, or letters that don't join), `I18N-06` bundles an Arabic font for that device, loaded only when Arabic text is on screen and within the font budget (§5.1).

#### US-62 · Hosting and updates — `SRV-01`, `SRV-20` (M)
- **AC1** (C-2) The web app is served by Caddy from its own LXC container (CT 110) on the M920q, over plain HTTP on the LAN and the tailnet. It starts automatically when the host boots. Text files are sent **gzip-compressed only**: browsers accept brotli only over HTTPS.
- **AC2** Deploying a new version takes **one command**, and goes to the staging channel first. **Promoting** points production at the same build already checked on staging; nothing is rebuilt. Each device gets the new version the next time it opens or reloads the app, with nothing to do on the device. `index.html` is never cached; files with a content hash in their name are cached for a year.
- **AC3** Rolling production back to the previous build takes one command and **≤ 1 min**.
- **AC4** Given a new version is deployed while the app is open, then the app offers **Update available, reload** the next time the user returns to Home. It never does this during playback.
- **AC5** (v0.2) The companion runs as two instances, production and staging, deployed, promoted and rolled back the same way. Staging never receives household credentials, only the QA account (OD-02 D-8).


### E12 — Several accounts together (OD-14, OD-15)
(new 2026-12-20, `DOC-0020`) The household keeps several provider accounts (a main one, trials, a backup). These stories use them together without a companion. The design is in [ADR-0020](adr/0020-several-accounts-together.md); the screens and words in [`05-ux-design.md`](05-ux-design.md) §4.4–§4.17. With **one saved account** nothing in this epic shows: every screen is as before (US-69 AC8).

#### US-65 · Other sources when a stream fails — `ACC-05` (M)
*As P1, I want Salon to find what I was watching in my other accounts when it fails, so that a dead channel or an expired trial doesn't end the evening.*
- **AC1** Given two or more saved accounts and the setting "When a stream fails" on **Ask me**, when a film, an episode or a channel fails with a cause another account can help with (stream failed, title removed, account busy (in use elsewhere), expired, disabled or refused, provider down or unreachable, format not supported here) after the same-account tries (US-24, US-46), then the failure panel says "Looking in your other accounts…" and offers up to **3** "Play from “‹account›”" buttons, sure matches first, others labelled ("Year unknown", "Language not stated", "Other language version"), and **Other sources…**. Nothing plays by itself, and the focus stays on the panel's first action. (amended 2026-12-22, OD-22, the orchestrator's proposal: the panel is the player's failure screen, whose keys stay (US-51c, OD-14 item 3); on TV the offers are the first rows of the sheet behind the focused key **Choose the source**, as many presses as today, and on touch and the laptop they stay keys of their own; UX §4.11.7, §4.14)
- **AC2** Given the setting on **Switch automatically**, when such a failure happens, then Salon tries sure matches only, in the saved order of the accounts, at most 2 per account and 3 in all, each through the one-stream lease (the failed stream is released before the copy's first request); a copy that plays shows "Now playing from “‹account›”" for 4 s; if none plays, the panel shows the first failure with "Also tried: …", **Try again** and **Other sources…**. (amended 2026-12-22, OD-22, the orchestrator's proposal: the screen names the accounts tried and why each failed, with the player's keys and the focus on **Try again**; **Choose the source** opens the sheet; UX §4.14) (amended 2026-12-23, OD-26: with US-71 the same account's next copy of the card is the first try, before the other accounts: US-71 AC6)
- **AC3** Given the setting on **Do nothing**, then no other account is asked anything and the panel is US-51c's. (amended 2026-12-22, OD-22, the orchestrator's proposal: the failure screen without **Choose the source**; **More** still has the list of sources, named **Sources** since 2026-12-23)
- **AC4** Given the device is offline (`DEVICE_OFFLINE`) or the failure is unknown, then no other account is searched.
- **AC5** Given two or more saved accounts, when something plays, then the player's top line names the account playing ("‹title› · ‹account›"), and the player's ⋯ menu has **Other sources** (⋯ More stays once playback has failed, `CHORE-PLAYER-13`; the failure's own **Other sources…**, or **Choose the source** in the new look, leads there too): a sheet listing the source playing, then every other saved account with its copies or its state (Looking…, Not found, Too big for this device, Didn't answer, Expired, Disabled, Login missing, In use elsewhere). (amended 2026-12-23, UX §4.11.7: the list is named **Sources** everywhere. On TV, the laptop and the Fold it stands in the side sheet itself, under that heading, one row per account; on the phone one row opens it)
- **AC6** Given a copy from another account plays, then its resume points and the favourite button belong to the title chosen first, so Continue watching and Resume on the first account keep working; the account in use and the chooser's view don't change. (amended 2026-12-23, OD-25 item 2: with US-71 a version of the same card that the person chooses keeps its own; this stays for another account's copy that Switch automatically plays, for a copy that isn't on the card, and with one account chosen)
- **AC7** The search for a copy reads at most one category list and **2** categories per account, one category at a time through the size guard; it never asks for a whole catalogue (`listAllItems` stays server-only), and a zap, Back or a newer play cancels it.
- **AC8** Given a cause that concerns the whole account (expired, disabled, login refused, unreachable), then that account is left out of automatic tries for 10 min, and a start from it fails at once without a request, unless the user asks for it (Try again, or choosing it in the list).

#### US-66 · Settings for several accounts — `ACC-05`, `ACC-14` lite (S)
*As P1, I want to choose what happens when a stream fails and whether Live TV mixes my accounts, so that Salon behaves the way my household likes.*
- **AC1** Given two or more saved accounts, then Settings → Playback shows **When a stream fails** with **Switch automatically**, **Ask me** and **Do nothing**, each with a one-line explanation; the choice applies at once and is kept on the device. The default was **Ask me**. (amended 2026-12-22, OD-22, J9 in UX §5.4: it is **Switch automatically**, for channels, films and episodes alike; a household that has chosen keeps its choice. `CHORE-PLAYER-16` brings it to the app)
- **AC2** Given two or more saved accounts, then Settings → Accounts shows **Live TV from every account**, on by default; off, Live TV under All accounts shows the account in use's channels with the line "From “‹account›”" (US-67 AC7).
- **AC3** Given one saved account, then neither row shows.
- Note (plan): AC1 is built in round 13 (`US-66`); AC2 is built with grouped Live TV (`US-67`, ADR-0020 §8).

#### US-67 · Grouped Live TV — `ACC-14` lite (L)
*As P2, I want one Live TV with the channels of all our accounts, so that I don't need to know which account has which channel.*
- **AC1** Given the view **All accounts**, "Live TV from every account" on and two or more accounts taking part, then the Live TV rail has one entry per category across the accounts ("FR | Sports" and "fr - SPORTS" are one entry), Favourites first, then the account in use's categories in its order, then the others. (amended 2026-12-25, OD-29: with US-72 the section opens on Salon's categories, and this rail is "Provider's categories")
- **AC2** Given I open an entry, then one category per account is loaded, side by side, each through the size guard; an account that fails or is too big is left out with one quiet line at the list's foot, and the others show.
- **AC3** Given two accounts have the same channel with no conflicting language, then it is **one row** with "2 sources"; OK plays the first source (the account in use's first); CH± walks the entry's rows across accounts, and the player names the account playing.
- **AC4** Given a grouped row fails, then its other sources are offered (or tried) at once under US-65's setting, with no search.
- **AC5** Given I star a row, then the first source's favourite is set; unstarring clears every source's. Favourites stay saved per server (`LibraryKey`).
- **AC6** Given I hide a grouped category, then it is hidden on every account that has it, each under its own server's choices; Settings → Content languages can show it again (US-68).
- **AC7** Given the setting off under All accounts, or only one account taking part, then Live TV is the account in use's as before, with "From “‹account›”" when two or more are saved (amended 2027-01-02, `CMP-08`: when the account in use has ended, it is left out (US-69 AC5), and with one account left Live TV is that one's); given one account chosen, that account's, as before.
- **AC8** Now/next for a row comes from that row's own account, never from another provider's guide with this channel's ID.

#### US-68 · Content languages for each server — `ACC-14` lite, `PERS-01` (S)
*As P1, I want to fix the category choices of each of our servers, so that hiding a category in grouped lists can be undone.*
- **AC1** Given two or more servers among the saved accounts, then Settings → Content languages shows **Choices for: ‹accounts› ▾** above the switches; each entry is a server, named by its accounts' nicknames ("Trial Monday · Backup"), never by its address.
- **AC2** It starts on the server of the account in use; choosing another reloads the switches, counts and review list for that server, and **Reset to automatic** acts on that server only.
- **AC3** Given the server shown has two or more saved accounts, then the line "Accounts on the same server share these choices." shows. Given one server, or the first-run step, the chooser doesn't show.

#### US-69 · The account chooser: All accounts or one — `ACC-14` lite, `ACC-02` (M) (OD-15)
*As P2, I want to see everything from all our accounts by default and to pick one account when I want, so that the family sees one app, not three subscriptions.*
- **AC1** Given two or more saved accounts, then the header's account chip names the view, **All accounts** (the default) or one account's nickname, and opens the chooser: **All accounts** first, then each saved account in the saved order (status, countdown, "In use" on the account in use), then Add account and Manage accounts…. (amended 2026-12-22, OD-22, the orchestrator's proposal: on the phone and the Fold the chip is a round button at the end of the title's line of Home, Live TV, Movies and Series, with the chosen account's name; UX §4.4) (amended 2026-12-22, OD-22, J3 and J16 in UX §5.4. On the TV: the chip is an icon alone while All accounts are shown; when one account is chosen its name stays beside the icon, at rest too; while the remote is on it the chip always names the view. On the phone and the Fold: its sheet ends with **Settings**, in place of the ⚙ of today's header)
- **AC2** Given I choose an account, then Salon shows that account alone and makes it the account in use (US-07: playback stops first when the account changes); given I choose the account in use, only the view changes and playback goes on. Given I choose **All accounts**, then the view changes at once, the account in use stays, and nothing stops.
- **AC3** Under All accounts: Home's Continue watching, Up next and Favourites come from every taking-part account's library (library reads only, no catalogue request, US-16 AC4); Live TV is grouped (US-67); Movies and Series show one rail across the accounts and one account's category at a time, with a **From: ‹account› ▾** switch when the category has two or more sources (two accounts have it, or one account has it twice; its list then names the category too). A card opens its own account's detail page and plays from it. (amended 2026-12-23, OD-24: with US-71 Movies and Series show every account's films together, one card each, and **From** shows only for an account that couldn't be joined)
- **AC4** The view is kept on the device across reloads and is the same on every screen; it is never in a route or the library.
- **AC5** Under All accounts, an account that is expired, disabled or past its countdown is left out of the screens and marked "Left out of All accounts" in the chooser; it can still be chosen.
- **AC6** Under All accounts, the expiry chip shows the soonest-expiring taking-part account within 7 days and names it; Home shows at most two banners: the account in use's when it expired, and the soonest under 6 h, each named, with **Replace**.
- **AC7** Movies and Series under All accounts never hold more than one category of one account in memory (`CATEGORY_TOO_LARGE` stays on). (amended 2026-12-23, OD-24) With US-71 they hold one category at a time, of every account that has it, within US-71 AC11's bound: one card per title doesn't wait for the companion. (amended 2026-12-23, OD-23) The search of v0.2 covers every account that takes part, or the one chosen, and shows the same title once (UX §4.10); it doesn't wait either, and no longer names one account.
- **AC8** Given one saved account, then there is no All accounts row, no grouping, no account names on screens and no source line: everything is as before. Given two saved accounts of which only one takes part, the screens are that account's.
- **AC9** (amends US-07 AC1 for two or more saved accounts) From the first row of a top-level screen on TV, going back to All accounts and choosing the account in use each take **≤ 4 presses** (Up, Up, OK, OK: the list's focus starts on All accounts when one account is shown, on the account in use under All accounts); another account takes one Down more per row between. On touch and pointer, All accounts is 2 taps away (the chip, then the row). Whether that meets OD-15 item 2's "comes back with one tap" is open for the owner (ADR-0020 open question 5).
- **AC10** Changing the view clears focus memory for the lists it changes, and Home opens on its first row.

---

## 5. Non-functional requirements

### 5.1 Performance budgets
The **reference TV** is the slower of the LG browser and the CHiQ launcher's WebView, measured at G0a. Until then, assume a browser engine as old as Chromium 79, about 1.5 GB of RAM and a 1080p interface (UNVERIFIED). *(2026-12-24: the household's Android TV has been measured, 1,349 MB and a 1080p interface: [results](qa/and-00-results.md). The LG hasn't.)* Timings assume a healthy provider and a good wired or Wi-Fi connection. The provider's share is recorded separately in `DIAG-10`.

**Timings (P50 target / P90 limit)**

| Measure | P50 | P90 |
|---|---|---|
| Cold start to usable Home, warm cache (TV) | 2.5 s | 4 s |
| Cold start to usable Home, very first load with no cache (TV) | 5 s | 8 s |
| Key press to the app's own reaction (focus moves, banner appears) | 100 ms | 150 ms (banner: 200 ms) |
| Live: OK on a channel to first frame | 3 s | 5 s |
| Zap to first frame | 3 s | 5 s |
| App's own share before a stream request goes out | 300 ms | 500 ms |
| Film or episode: Play to first frame | 4 s | 7 s |
| Resume at a saved position to first frame | 5 s | 8 s |
| Opening a cached category (≤ 2,000 items) | 0.5 s | 1 s |
| Opening a category not yet cached | 3 s | 6 s |
| Search results after typing stops (v0.2) | 0.6 s | 1 s |
| Switching account until Home is usable | 2 s | 4 s |
| Receiving accounts from the phone (**Send** pressed to the TV's list shown) | 3 s | 5 s |
| Language step usable after **Save** (US-63 AC12), categories cached / not cached | 2 s | 5 s |

**Resource budgets**

| Resource | Budget |
|---|---|
| First JavaScript download (shell, Home, focus system, Xtream adapter), compressed | **≤ 150 KB** |
| Each screen's JavaScript, loaded when needed, compressed | ≤ 60 KB |
| Playback engine libraries (hls.js and others) | Loaded only on devices that need them; not part of the first download |
| CSS, compressed | Entry CSS ≤ 15 KB; all CSS ≤ 64 KB (45 until 2026-12-25, up to 70 while old and new screens lived side by side, 64 since `UI-20` deleted the old ones, 2026-12-26: for the tech lead to accept) (amended 2026-12-20, `DOC-0020`, 2026-12-25, `UI-21`, `UI-14` and `CHORE-BUDGET-3`, and 2026-12-26, `UI-20`; accepted in [`04-tech-stack.md`](04-tech-stack.md) B6) |
| Fonts | One bundled family, Rubik, for Latin and Arabic: **≤ 28 KB in the first download** (Latin, 27.6 KB measured) and **≤ 20 KB when Arabic text is on screen** (19.0 KB measured). (amended 2026-12-22, OD-22 item 6: the owner's written exception for US-57 AC1) On the screens of the prayer times and adhkar option only: one naskh typeface for the texts, ≤ 35 KB (30 KB measured). This replaces the Arabic font of `I18N-06`. |
| The app's own icons and images | ≤ 50 KB in total, SVG preferred |
| First load in total (excluding provider data and posters) | ≤ 400 KB |
| Memory (JavaScript heap) on the TV | ≤ 120 MB in normal use, ≤ 180 MB at peak. UNVERIFIED that this is enough for the LG browser; adjusted from the G0a measurements. |
| Memory growth over a 30-min test | ≤ 15 MB |
| Page elements in TV mode | ≤ 1,500 |
| Work that blocks the screen | No single task longer than 200 ms on the TV (50 ms on desktop) during navigation or playback start |
| Animation | ≥ 30 fps on the TV, ≥ 60 fps on the iPhone and desktop |
| Catalogue cache on the device | ≤ 50 MB per provider host |
| Requests to the provider at the same time | ≤ 4 API requests, ≤ 6 images, **1 stream** |

**Images**

| Use | Size |
|---|---|
| Grid poster | TMDB `w185` (TV, and pixel ratio 1); `w342` when the pixel ratio is 2 or more on phone or desktop. Shown about 180–240 px wide on a 1080p TV. |
| Detail poster | `w342` |
| Backdrop | `w780` on TV and phone; `w1280` on desktops 1440 px wide or more |
| Channel logo | As provided, shown at ≤ 120 px; ≤ 260 px in the TV's window (OD-22) |
| Placeholder | No image request. A channel: its initials on a plate. A film, a series or an episode: an ornament with its title (amended 2026-12-22, OD-22; UX §2.11) |

**Server (v0.2 companion API).** In v0.1 the server only serves static files.

| Measure | Budget |
|---|---|
| Static files on the LAN | ≤ 50 ms |
| Search query | ≤ 200 ms on the server (P95); response ≤ 50 KB |
| First build of an index | ≤ 120 s for the measured catalogue (about 31 MB of provider JSON) |
| Memory | (amended, C-1 / M-2, AM-36) As in the single budget table in ADR-0011 decision 6: build peak ≤ 300 MB, the indexes in memory ≤ 100 MB together per instance, production and staging instances inside CT 110 (1.5 GB, 2 cores). |

### 5.2 Minimum supported browsers
Each device needs a minimum browser version. "Secure context" means a page served over HTTPS or from `localhost`; ours is plain HTTP.

| Platform | Minimum | Notes |
|---|---|---|
| LG | The browser on **webOS 6, which uses Chromium 79** | Until the G0a probe records the real engine version (OD-02 D-7). The code is compiled down to this level, and nothing newer is used at run time without a fallback. |
| CHiQ | The system WebView inside the `DIST-07` launcher, with an engine at least equivalent to Chromium 79 | The G0a probe reads its version from the user agent. Whether Android updates it on this model is UNVERIFIED (CTO M-6). |
| iPhone | Safari on iOS 16 or later | The G0a probe records the iOS version (OD-02 D-7) |
| Desktop | The latest 2 major versions of Chrome, Edge and Firefox | |
| All | **No secure context** | So the app must not rely on: service workers, `crypto.subtle`, `crypto.randomUUID`, the Clipboard API, Wake Lock, Web Push. Media Session may also be missing. Detect each feature before using it. |

### 5.3 Layouts by screen type (CSS pixels)

| Layout | How it's chosen | Reference size | Rules |
|---|---|---|---|
| **TV** (10-foot) | TV mode (`NAV-13`), never by screen width alone | Designed at **1920×1080**, scaled to 1280×720 and 3840×2160 screens | Safe area of **5 %** on each edge (96 px left and right, 54 px top and bottom at 1080p). 6–7 posters per row. Text ≥ 24 px. Driven by focus; nothing depends on hovering. On 4K, the interface is the 1080p one scaled up and images stay at the sizes in §5.1. UNVERIFIED: the LG browser's screen size on a 4K panel (G0-1). |
| **Desktop** | Precise pointer (mouse) and width ≥ 1024 | 1366×768 up to 2560 wide | Poster columns fill the width at 160–220 px each. Hover effects are allowed but never needed. The keyboard works as a D-pad. |
| **Tablet** | Touch, width 600–1023 | 768–1024 | 4–6 columns. Touch targets ≥ 44 pt. |
| **Phone, portrait** | Touch, width < 600 | 360–430 wide | 3 poster columns, navigation bar at the bottom. The player sits at the top in 16:9 and turns to landscape for full screen. |
| **Phone, landscape** | Touch, height < 500 | 667–932 × 375–430 | The player fills the screen; side navigation for browsing. Respect the safe areas on the left and right. |

### 5.4 Input methods

| Input | Devices | Requirement |
|---|---|---|
| D-pad + OK + Back | LG, CHiQ | **Every feature works with these three alone** |
| Magic Remote pointer | LG | Every feature also works with the pointer alone (US-13) |
| Touch | iPhone, tablets | Every feature works by touch. No action needs hovering, a long press only, or a gesture only. |
| Keyboard and mouse | Desktop | The keyboard works as a D-pad (US-11). PageUp/PageDown change channel. Space plays and pauses. |
| Text | All | The system keyboard. On TVs, the phone handoff (`ONB-05`, round 14, with the companion) becomes the recommended way. |

**Default key map in TV mode.** UX may refine it, but must keep "every action works with the arrows, OK and Back alone".

| Where | Key | Action |
|---|---|---|
| Anywhere | Arrows / OK / Back | Move the focus / activate / go up one level |
| Long grid or list | Back | Jump to the top first, then leave (US-12 AC5) |
| Live player, nothing open | Up / Down (also CH+ and CH−, PageUp and PageDown) | Next / previous channel |
| Live player, nothing open | OK | Open the channel list |
| Live player, nothing open | Left / Right | Previous channel / show the info banner |
| Film or episode player | OK, Play/Pause | Play or pause, and show the controls |
| Film or episode player | Left / Right | −10 / +10 s, faster while held |
| Film player | CH+ and CH− (PageUp and PageDown) | Next / previous film (US-70, round 14) |
| Any player | Back | Hide the controls, then leave the player |
| v0.1 and v0.2 | Colour keys, number keys | Not used (they come Later with `NAV-04` and `LIVE-03`) |

### 5.5 Reliability

| Situation | Required behaviour |
|---|---|
| **Expired account** | Detected at start-up, at each status refresh (at least every 30 min) and when playback is refused. A `DIAG-03` message offers Replace and Switch. The app never retries a login in a loop. |
| **1-connection limit** | One device never opens two streams. The previous stream is stopped before the next starts. A burst of zaps tunes only the last channel (`LIVE-07`). A refused start gets one automatic retry after 3 s, which covers a slot the provider hasn't freed yet (U5), then shows the "account busy" message. The retry delay can be set per provider after G0a (G0-5). |
| **Slow provider** | Cached data shows immediately. A spinner appears only after 500 ms. Timeouts: **10 s** for the account check and categories, **30 s** for a category list, **15 s** for a stream to start. Every wait can be cancelled. The screen never freezes. |
| **Provider down** | A message is shown; browsing from the cache keeps working. No bursts of retries. |
| **Device offline** | Cached browsing works; Play shows the offline message. |
| **Companion API down** (v0.2; static files still served) | Search falls back to cached categories and the handoff isn't offered. Nothing else changes. |
| **API calls while a stream plays** | If G0a shows that an API call can break a running stream (G0-14), the playing device skips its background account checks while it plays. |
| **M920q off** | The app can't load: there's no offline copy over HTTP. Mitigations: the container starts automatically, and the CHiQ launcher shows "Can't reach the Salon server" with **Try again**. A native APK (Later) removes this on the CHiQ. Accepted by the owner (Q13). |
| **Stalls** | `LIVE-08` and `PLY-14`. Redirected URLs are never stored. |
| **Odd provider data** | The adapter tolerates it (US-55 AC6). One bad item never breaks a list. |
| **Storage evicted or full** | At start-up, if data has gone missing, the app shows the first-launch screen and, from v0.2, suggests importing a backup (`LIB-08`). G0a checks that storage survives a TV power-off (G0-15). When storage is full, the catalogue cache is removed first, never the library. |
| **Reload or crash** | Reloading reopens the current screen and keeps the library. Playback doesn't restart by itself. |
| **Long sessions** | 4 h of continuous live playback and 30 min of browsing on each TV with no crash and no memory growth beyond the budget (M13). |
| **Deploying a new version** | The site is unreachable for ≤ 5 s. Open apps offer a reload (US-62). |

### 5.6 Security and privacy

**Where credentials go**

| Destination | When | Stored? |
|---|---|---|
| The provider host the user entered | Every API call and stream. The credentials are in the query string or the URL path, because that's how Xtream works. Over plain HTTP they cross the internet unencrypted; that's the provider's choice and we can't fix it. | n/a |
| The owner's M920q (**with the companion**; before it, the server never receives a credential) | Handoff (`SRV-19`, the accounts the person ticked) and building the search index (`SRV-07` lite) | **Memory only** (OD-02 D-10): ≤ 10 min for a handoff, the length of the build for the index. **Never on disk and never in logs.** Stored encrypted only Later: the owner approved `SRV-11` (Q5, OD-32 point 3), with OD-37's conditions first, and not before row 6 of [ADR-0025](adr/0025-salon-anywhere.md). |
| Staging origins (`:8080`) | Testing a build before promotion | Only the dedicated QA account, never the household's (OD-02 D-8) |
| An external player (VLC) | Only when the user explicitly asks, after the `SEC-04` warning | That app's own history |
| **Anywhere else** | **Never**: no analytics, no crash reporting, no CDNs, no third-party APIs (amended 2026-12-25, OD-29: the home server asks TMDB, with a key of its own and never with an account's credentials, US-73) | — |

**Rules**
- **S1. Nothing built in.** No credentials, provider hosts or personal data in the code, the build, the repository, the documents or the server configuration. Enforced by `SEC-08`.
- **S2. Storage on the device.** The browser's storage for the app's address. **Encrypting it in the page would be theatre**: without `crypto.subtle` (not available over HTTP), the key would sit right next to the data. Protection comes from the device's screen lock and from the browser keeping each address's data separate. This is an accepted risk for a household. Later: the Android Keystore in a native APK, and the PIN (`PAR-03`) for shared devices.
- **S3. Network.** TVs reach the server over plain HTTP on the home LAN. The tailnet encrypts its traffic (WireGuard). The provider is reached the way the provider offers it.
- **S4. Exposure.** The server is reachable only on the LAN and the tailnet: no port forwarding, a firewall inside the container and, from v0.2, the companion API limited to private address ranges, with the rate limits in US-05.
- **S5. Logs.** The server's access logs leave out query strings and request bodies for `/api/*`. No log anywhere contains credentials or a full stream URL. Logs are kept for 7 days. The G0a probe's report log carries only device facts, never credentials or the provider host (the page removes them before sending).
- **S6. Hiding credentials.** As in US-58 AC2, and in US-10.
- **S7. Response headers.** As in US-58 AC4 and AC5.
- **S8. Dependencies.** Exact versions with a lockfile, a known-vulnerability check in CI and a licence list. GPL code must not enter the web build without the PO's approval.
- **S9. Third-party images.** Posters and logos load from whatever hosts the provider's data points to, often TMDB. Those hosts learn the device's IP address and which posters it shows. **Accepted.** `PERF-08` (Later) removes this by serving images through the home server.
- **S10. Household data** (watch progress, favourites, language choices) stays on the devices in v0.1 and v0.2. With sync (Later) it also goes to the owner's own server, and nowhere else.

### 5.7 Accessibility
- The target is **WCAG 2.2 AA** wherever it applies to a TV or media app.
- **Contrast:** ≥ 4.5:1 for normal text; ≥ 3:1 for large text, controls and the focus ring.
- **TV at 1080p:**
  - body text ≥ **24 px**, secondary text ≥ **20 px**, titles ≥ **32 px**
  - plot text ≤ 60 characters per line
  - focus ring: an outline of at least **4 px**, optionally with a scale-up of at most 1.1, with ≥ 3:1 contrast against both the item and the background
  - the safe area from §5.3
- **Phone:**
  - input fields ≥ **16 px**, so iOS doesn't zoom in
  - body text ≥ 15 px
  - touch targets ≥ **44×44 pt**, at least 8 pt apart
- **Never colour alone** (`A11Y-05`). Statuses and badges always have text or an icon as well.
- **Motion:** respect the system's "reduce motion" setting; nothing flashes more than 3 times a second.
- **Screen readers:** every control has a role and a name. v0.1 includes a VoiceOver test on the iPhone. TalkBack and LG Audio Guidance come Later (UNVERIFIED that LG's API is usable). Language names written in their own script carry a `lang` attribute (for example `lang="ar"` on العربية), so screen readers pronounce them.
- **Timing:** controls that hide themselves come back on any key. "Still watching?" waits **at least 60 s**.
- **Captions:** built-in subtitles where the engine exposes them (`PLY-05`), turned on by themselves when the audio is in another language (`PLY-06`).

### 5.8 Languages (i18n)
- **Interface (amended, OD-02):** **v0.1 has complete English and French interfaces.** The language follows the device, with an override in Settings (US-61 AC2). **Later:** Arabic, with a right-to-left layout (`I18N-03`), sooner if someone at home needs it (Q19).
- **Content (new, OD-01):** the household watches French, Arabic and English, plus other languages with subtitles. In v0.1 the language step (US-63), the track preferences (US-44) and the language chips (US-29) serve this; Arabic-aware search (US-38) ships with search in v0.2. **Content language and interface language are independent:** an English interface can show only Arabic categories, and the other way round.
- **Strings:** all in translation files, with plural rules ("1 hour / 2 hours"; French "1 heure / 2 heures", singular for 0 and 1). No sentences pieced together in code, and no text inside images.
- **Length:** French runs about 15–30 % longer than English. Labels wrap instead of being cut off, buttons grow with their label, and the pseudo-locale test (+35 %, US-61 AC1) runs for every release.
- **Right-to-left from day one:** the CSS uses direction-neutral ("logical") properties. The focus system maps Left and Right through a direction setting, so a mirrored layout needs no rewrite.
- **Provider content:** titles use `dir="auto"` and are isolated from the interface text around them (`I18N-05`, US-61 AC4). They're stored in Unicode normalised form (NFC). The category classifier (v0.1) and search (v0.2) share one normalisation (`SRCH-02`, `SRCH-10`; ADR-0019 §7).
- **Dates and times:** `Intl`, in the interface language and the device's time zone, on a 24-hour clock. EPG times come from UTC timestamps.
- **Fonts:** the system fonts in v0.1. G0a (G0-12) checks whether each TV displays Arabic text correctly. If one doesn't, `I18N-06` bundles an Arabic font for it in v0.1.

### 5.9 Maintainability and extensibility
These describe **what** the architecture must make possible. The architect decides how.
- **E1. Platform adapters.** Player, key input, storage, handoff to external players and app lifecycle each sit behind an interface. The CHiQ launcher (v0.1), a native APK and the packaged LG app (Later, or v0.1 if D-9 brings it forward) then add adapters without changing any feature.
- **E2. Pluggable sources.** A source interface declares what each source can do (research §2.13). `XtreamSource` comes in v0.1; M3U and Stalker (Later) must be addable without changing the UI's features. The UI hides anything the active source can't do.
- **E3. Capabilities as data.** What each platform and version can play is kept in a table, not in `if` statements scattered through the code.
- **E4. Stable IDs.** The app uses its own stable IDs (`LIB-05`) and never stores a stream URL.
- **E5. Versioned API.** The companion API (v0.2) has versioned paths (`/api/v1/…`). The app keeps working when the API is missing, as it does in v0.1.
- **E6. Versioned storage.** The library's storage format is versioned, with migrations. Sync (Later) depends on this.
- **E7. Tests:**
  - sample-data tests for every quirk of the Xtream adapter
  - unit tests for the focus system
  - automated end-to-end checks on desktop, driven by D-pad key events, for the P1 journeys and TV-only behaviour (Back, focus, zapping; CTO M-4)
  - a manual checklist on the four device types for every release
- **E8. Command-line builds only.** The build runs from the command line and gives the same result every time. No IDE is needed: the laptop is slow, so the owner ruled out Android Studio. The CHiQ launcher APK is built in GitHub Actions (OD-02 D-3) and signed on the laptop; v0.1 needs no build container.
- **E9. Decisions recorded.** Every major decision gets an ADR in `docs/adr/`.

### 5.10 Running the server
- **Container:** CT 110 `salon`, with **2 cores and 1.5 GB of RAM** (OD-02 D-4). It's a separate container and changes nothing else on the host. v0.1 runs only Caddy; v0.2 adds the two companion instances, inside the budget in ADR-0011.
- **Channels:** a production site (port 80) and a staging site (port 8080), each with its own release tree. A build is deployed to staging, checked there with the QA account, then promoted to production unchanged (US-62).
- **Restarts:** the container starts when the host boots, and its services restart if they fail. From v0.2 a health endpoint (`/api/v1/health`) can be opened in a browser.
- **Fixed address:** a static LAN address outside the FRITZ!Box DHCP pool (`<salon-address>`, OD-05) and the tailnet name `salon.<tailnet>.ts.net` (`DIST-06`).
- **Backups:** nightly container backups to the host's `local` storage (OD-02 D-5). They protect against mistakes, not against disk failure; an external target is a later item (OD-05). v0.1 keeps no server data worth backing up besides its configuration; sync (Later) adds a database (`SRV-15`).
- **Access:** agents reach the hypervisor only in owner-approved windows, through logged scripts (OD-02 D-6). App deploys by the unprivileged deploy user have standing approval; root and hypervisor changes still ask the owner (D-16).

---

## 6. Device support matrix

### 6.1 How each device runs Salon

| Device | v0.1 | v0.2 | Later |
|---|---|---|---|
| **LG webOS TV** | The web app in the **LG web browser**, at the LAN address, pinned to the TV's Home if the browser allows it. **If the LG browser fails a G0a go criterion:** the packaged `.ipk` shell (`DIST-02`) comes forward, with Developer Mode kept alive (`SRV-14`) (OD-02 D-9). | Same | Packaged `.ipk` through Developer Mode (`DIST-02`, `SRV-14`), if it hasn't come forward already |
| **Android TV** | (amended 2026-12-25, OD-22, ADR-0021) The web app in a TV browser | **Salon's Android app** (`DIST-01`, `PLY-02`, US-18 AC5): the same screens in it, Android's own player under them, and the main features work when the server is off | Same |
| **iPhone** | **Safari Home Screen app** at the tailnet address, at home and away, after both TVs | Same, plus login on the TV from the phone (it sends) | Plus the relay for MKV (`SRV-02`) and sync |
| **Laptop / desktop** | Any recent browser (LAN or tailnet) | Same | Same |

### 6.2 What works where in v0.1
Legend: ✓ works · **✓?** expected but UNVERIFIED (checked at G0a) · ⚠ partly · ✗ not available, with the fallback in brackets · — doesn't apply

| Capability | LG browser | CHiQ (`DIST-07` launcher) | iPhone (Home Screen) | Desktop Chrome/Edge | Desktop Firefox |
|---|---|---|---|---|---|
| Open from the device's home screen | ✓? pinned bookmark | ✓ launcher banner | ✓ icon | ✓ bookmark | ✓ bookmark |
| D-pad navigation | ✓? (Back as key 461 or a history step, G0-1) | ✓? the launcher passes the arrows and Back to the page (G0-2) | — | ✓ arrow keys | ✓ arrow keys |
| Pointer | ✓ Magic Remote | — | — | ✓ mouse | ✓ mouse |
| Touch | — | — | ✓ | ⚠ touch laptops | ⚠ |
| CH± zapping keys | ✗ (Up/Down) | ✓? | — | ✓ PageUp/PageDown | ✓ |
| Number keys | ✗ (Later: on-screen pad) | ? (Later) | — | (Later) | (Later) |
| Colour keys | ? (Later) | ? (Later) | — | — | — |
| Media keys | ? | ✓? (the launcher forwards them) | system controls | ✓ | ✓ |
| Typing text | ✓? system keyboard (a password-field bug is reported, UNVERIFIED) | system keyboard | ✓ | ✓ | ✓ |
| Phone handoff (`ONB-05`, **round 14**, with the companion) | receives | receives | sends | sends | sends |
| **Live TV (HLS)** | ✓? built-in | ✓? built-in or hls.js | ✓ built-in | ✓? hls.js, **needs CORS on the stream chain (G0-4)**; else ✗ (copy link) | ✓? hls.js, same condition |
| **Films MP4 H.264/AAC (73 %)** | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Films MKV (≈27 %)** | ✓? | ⚠ ✓? for H.264/AAC; AC-3 audio ✗ (VLC via Android) | ✗ (**Open in VLC**) | ⚠ ✓?, not officially supported (copy link) | ✓ Firefox 145+ |
| Films AVI | ✓? | ✗ (VLC via Android) | ✗ (VLC) | ✗ (copy link) | ✗ (copy link) |
| HEVC video | ✓? | ✓? if the hardware decodes it | ⚠ only `hvc1`-tagged MP4 | ✓? if the OS or hardware decodes it | ? |
| AC-3 / E-AC-3 audio | ✓? | ✗? plays without sound (VLC via Android) | ✓? | ✗ plays without sound (copy link) | ✗ (copy link) |
| DTS audio | ✗ on webOS ≤ 22, ✓? on 23+ | ✗ | ✗ | ✗ | ✗ |
| Switching audio tracks | ? | HLS through hls.js ✓; regular files ✗ | HLS ✓; MP4 ? | HLS through hls.js ✓; regular files ✗ | Same as Chrome |
| Built-in subtitles | ? (G0-18) | HLS WebVTT ✓; MKV ✗ (G0-18) | HLS ✓ | HLS ✓; MKV ✗ | HLS ✓; MKV ✓? |
| Automatic audio and subtitle choice (`PLY-06`) | Where the engine exposes tracks (G0-18, GA-10) | Same | Same | Same | Same |
| Arabic and mixed-script titles | ✓? (G0-12; else a bundled font) | ✓? (G0-12) | ✓ | ✓ | ✓ |
| External player | ✗ (none on webOS) | ✓? VLC through the launcher | ✓? VLC link | copy link ✓ | copy link ✓ |
| Full-screen video | ✓? (G0-1) | ✓ | ✓ system player | ✓ | ✓ |
| Search across the whole catalogue | **v0.2** (server index) | v0.2 | v0.2 | v0.2 | v0.2 |
| Favourites, resume, language choices (per device) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Resume on another device | ✗ (sync, Later) | ✗ | ✗ | ✗ | ✗ |
| Works when the M920q is off | ✗ | ✗ ("Can't reach the Salon server"; a native APK Later) | ✗ | ✗ | ✗ |
| Works away from home | — | — | ✓ through Tailscale | ✓ if the laptop is on the tailnet | ✓ |

(amended, CTO C-13) The LG cells for HEVC and AC-3 were "✓" from LG's TV documentation; they're **UNVERIFIED for the browser** until G0-1.

### 6.3 How each format plays, release by release

| Content and device | v0.1 | v0.2 | Later |
|---|---|---|---|
| MKV on the iPhone | Open in VLC | Same | **The relay turns it into HLS** (`SRV-02`, `SRV-04`) when the server is on; VLC as the fallback. Then transcoding for HEVC and audio (`SRV-03`). |
| MKV, AVI or AC-3 on the CHiQ | The launcher's WebView if it can; otherwise VLC through Android | Same | **Media3 in a native APK** (AVI still goes to VLC) |
| AVI on the iPhone | VLC | VLC | Relay transcoding (remuxing isn't enough) |
| AC-3 audio on desktop | Copy the link into a desktop player | Same | The relay transcodes the audio |
| DTS on LG webOS ≤ 22 | ✗ with a clear message | Same | The relay transcodes the audio |
| Live TV on desktop if the streams lack CORS | Copy the link | Same | The relay passes the stream through (to decide) |
| Subtitled MKV (`[مترجم]`) where the engine can't show the track | "Subtitles may not show on this device" and the external player (US-44 AC9) | Same | Media3 in a native APK; the relay |

---

## 7. Legal and compliance stance

*This isn't legal advice. It follows research §4: how established players position themselves, and what courts and rights holders go after.*

**Stance.** Salon is a **neutral, content-free media player for one household**, like VLC. It contains no content, links to no source and is preset with nothing. Each user is responsible for having the rights to the sources they add. The line courts draw (CJEU C-527/15 *Filmspeler*) is **selling a player preset with links to infringing sources**. We stay well away from it.

| # | Rule | How the product enforces it |
|---|---|---|
| L1 | **Ship nothing:** no playlists, no default or example server that actually works, no demo account, no channel or sports logos, no provider names | `ONB-01`; placeholders use only the reserved `.example` domain; `SEC-08` fails the build otherwise |
| L2 | **Preset nothing:** no list of providers, no "recommended providers", no affiliate or "buy a subscription" links, no QR codes pointing to sellers | `SEC-08`, design review |
| L3 | **Neutral branding:** no TV channel, studio or sports-league marks in the name, icon, screenshots or documents. The language rules and their test fixtures describe languages and markers only, never a real provider's category names (ADR-0019). | Design review; screenshots use placeholder images |
| L4 | **No circumvention:** no DRM removal, no getting around geographic blocks, no credential sharing. Provider tokens are followed normally and never removed or rewritten. | Architecture review |
| L5 | **Household only:** the server is reachable only on the LAN and the tailnet, never publicly. (A public address behind a login is only proposed, and the owner hasn't decided: part 2 of [ADR-0025](adr/0025-salon-anywhere.md), OD-37. This rule holds.) One account is never fanned out to several viewers. The relay (Later) opens **at most one upstream stream per account** (`SRV-05`) and stores nothing. | `SEC-03`; `SRV-05` Later |
| L6 | **Disclaimer** on the first-launch screen (short) and in About (full): *"Salon is a media player. It contains no channels, videos or playlists. You are responsible for having the rights to the sources you add."* | `ONB-01`, `SET-05` |
| L7 | **No store publication.** We install by sideloading and self-hosting only. If that ever changes, review again: Google Play and App Store rules, the GPLv3 FFmpeg extension (a native APK), TMDB attribution, which US-73 brings into About, and the app's name. | Release checklist |
| L8 | **Metadata:** we show only what the provider returns. We don't scrape panels or websites. (amended 2026-12-25, OD-29) Where the provider gives no genre, year or rating, TMDB may (US-73), through the owner's own key and under TMDB's terms, read on 2026-12-24: non-commercial, nothing kept over 6 months, its logo and notice, no use with an AI application. | US-73, `SEC-07` (Later) |
| L9 | **Recording stays parked** (`LIVE-22`): it carries legal and provider-terms questions and contradicts "the relay stores nothing". **Downloads (`MOV-13`) are in the plan since OD-21,** on the phone only, for the household's own use, of what its account gives access to; nothing is kept on the server. The provider's terms still count: the ADR that chooses the way weighs them. | This PRD (Won't), OD-21 |

L1–L9 are recorded as [ADR-0001 "Content-free, household-only player"](adr/0001-content-free-household-only-player.md). Any feature that touches L1–L9 needs a PO review.

---

## 8. Open questions for the owner

"Blocks" says which step waits for the answer. "If no answer" is what the PO assumes. Answered questions stay listed, with the decision that answered them.

| # | Question | Status (2026-12-07) | Blocks | If no answer |
|---|---|---|---|---|
| Q1 | Which LG TV model and year, and which webOS version? | **Answered by the G0a probe** (user agent and engine version, OD-02 D-7). The model name is welcome but not needed. | — | Assume webOS 6 (Chromium 79) until G0a |
| Q2 | Which CHiQ model and Android TV version? | **Answered by the G0a probe** (D-7); the WebView version comes from its user agent | — | — |
| Q3 | May we use the tiny WebView launcher (`DIST-07`) on the CHiQ? | **Answered: yes, as the default route** (OD-02 D-2) | — | — |
| Q4 | Which iOS version is on the iPhone? Is VLC installed, or OK to install? (Infuse is an alternative that reports the playback position back.) | iOS version: from the G0a probe. **VLC: open.** | v0.1 on the iPhone | VLC (free) |
| Q5 | Credentials on the home server: memory only for the handoff and the index build? Stored encrypted for sync? | **Answered: memory only today** (OD-02 D-10). **Stored encrypted later: yes** (amended 2026-12-26, OD-32 point 3), part 1 of [ADR-0025](adr/0025-salon-anywhere.md) (OD-37), once both keys on the laptop have a passphrase and the copy and the printed sheet are there. | — | — |
| Q6 | Which content languages does the household watch? | **Answered** (OD-01): French, Arabic, English, plus other languages with subtitles | — | — |
| Q7 | **Do children use the TVs unsupervised?** | **Open.** The default applies (OD-02 D-13): no PIN in v0.1, adult categories hidden. | Whether the PIN (`PAR-03`, about 1 day) moves into v0.1 or v0.2 | PIN Later |
| Q8 | French menus in the first release? | **Answered: yes, in v0.1** (OD-02) | — | — |
| Q9 | **Do two people often watch at the same time?** Do you keep a second active account for that? | Open | The priority of `ACC-05`, `SYNC-05`, `SYNC-06` | Keep them Later |
| Q10 | **Do your successive trial accounts usually come from the same provider address (host and port)?** | Open (also asked in OD-02 D-8). G0-9 tests whether stream ids stay the same. | How much `LIB-05` helps; `ACC-08` | Assume yes |
| Q11 | Is the name OK? | **Answered: Salon** (OD-04) | — | — |
| Q12 | A fixed LAN address and a tailnet name for the container? | **Answered** (OD-05, OD-02 D-5): a static address outside the DHCP pool and `salon.<tailnet>.ts.net`. The owner glances at the FRITZ!Box pool range when convenient. | — | — |
| Q13 | Is it OK that the app doesn't open while the M920q is off? | **Answered: yes** (`00-context.md` §6) | — | — |
| Q14 | **Which desktop browser do you use most?** | Open | The test matrix | Chrome and Firefox |
| Q15 | **How fast is your home upload?** | Open | Whether the relay can serve the iPhone away from home (Later) | Measured before the relay |
| Q16 | **Is there a soundbar or AV receiver on either TV?** | Open | Audio passthrough (`PLY-17`, Later) | No |
| Q17 | **Do you want phone alerts before an account expires, and through what** (self-hosted ntfy, a Telegram bot, email)? | Open | `NOTIF-02` (Later) | No |
| Q18 | **Do you want recording or downloads at all**, given the legal and provider-terms questions? | Downloads: **yes, on the phone only** (OD-21). Recording: open | `LIVE-22`, `MOV-13` | Recording stays parked |
| Q19 | **(new) Is anyone at home at ease only in Arabic?** | Open | The place of the Arabic interface (`I18N-03`) in Later's order. It's bigger work than French, because the whole layout flips right-to-left. | Arabic interface stays Later |

---

## 9. Assumptions, risks and Gate 0

### 9.1 Gate 0: the device and provider test
(amended, CTO M-1, M-6, M-7, M-8, m-12; OD-01; OD-02 D-2, D-7, D-9) Gate 0 is split, so that the riskiest assumptions are tested first and cheaply, before any toolchain exists.

| | **G0a** | **G0b** |
|---|---|---|
| When | **Step A**, right after the server bootstrap, before any household data exists on the production origin | **Inside v0.1**, with the real build: an exit criterion of v0.1's first milestone |
| What runs | A **hand-written probe page** (`tools/gate0-probe/`: one HTML page, one stylesheet and one script, no build step, a vendored hls.js) served by the production Caddy site at `/probe/`; plus the provider probes (`GZ-03`) from the laptop with the QA account | The **walking skeleton**: the production-mode build of the app, served from the **staging** origin with the QA account (D-8) |
| Devices | LG browser; CHiQ system WebView and browser; iPhone Safari as a Home Screen app; laptop Chrome, Edge and Firefox | LG route and CHiQ launcher |
| Results | The page sends its results to the server in small beacons and shows them on screen. A script on the laptop turns the beacons into one JSON report per device and run. The summary goes into `docs/09-gate0-results.md`. | The same file |
| Ends with | A 20-minute **go/no-go** (owner, PO, tech lead) on the LG browser route and the CHiQ route, with the criteria below | v0.1's first milestone exit |

**Rules for the probe.**
- **Device facts come from the probe** (OD-02 D-7): each device's user agent, browser engine and version (for the LG, the webOS release it implies; for the CHiQ, the system WebView version), screen and viewport size, pixel ratio, and what `canPlayType` and `MediaSource.isTypeSupported` report for HLS, H.264, HEVC, AC-3, E-AC-3, MKV and AVI. Nobody looks these up by hand. The owner only answers the yes/no questions the page asks ("Do you see the picture?", "Do you hear sound?", "Are subtitles on screen?", "Is this Arabic text joined and in the right order?").
- **No credentials or provider host leave the device.** The QA account's details are entered on the device for the playback checks and kept in page memory only; the page removes them from everything it reports. This is the one planned use of the QA account on the production origin, in Step A before the household uses it (OD-02 D-8 otherwise limits it to staging).
- The page obeys the production Content-Security-Policy (no inline scripts or styles, no `eval`), so passing it also proves the policy on each device (GA-6). It uses its own storage names and deletes them at the end, except the G0-15 marker until that check is done.
- The architecture checks GA-1 to GA-13 ([`03-architecture.md`](03-architecture.md) §1.4) run in the same sessions.

**G0a checks.** Each result changes v0.1's scope or settings. The `U` numbers refer to discovery §8.

| ID | Check | Pass means | If it fails |
|---|---|---|---|
| G0-1 (U8) | **LG browser:** `<video src>` through the provider's 302 redirect for live `.m3u8`, MP4, MKV (H.264 and HEVC), AVI and AC-3; how Back arrives (key 461, a history step, or both; GA-3); which colour and media keys arrive; the Fullscreen API; the viewport on a 4K panel; memory while parsing a 2,000- and a 5,000-item category (GA-9) | The LG go criteria below hold | See the LG go criteria |
| G0-2 (amended, D-2) | **CHiQ launcher route:** the probe opened in the CHiQ's **system WebView** (the engine the launcher uses) and in its browser. The **WebView version comes from the probe's user agent**; whether Android updates it on this model is UNVERIFIED. Do the arrows reach the page, or does a cursor appear? Does Back arrive? Do HLS, MP4 and MKV play? Can a stream be handed to VLC through an Android intent? Which keys arrive? | The CHiQ go criteria below hold | See the CHiQ go criteria |
| G0-3 (U9) | **iPhone over plain HTTP at the tailnet address:** Add to Home Screen opens it as an app; the data is still there after 8 days without use (the clock starts at G0a and may close later); the VLC link works from the Home Screen app; live HLS plays; MP4 plays through the 302; how much of our overlay shows in full screen | All of these work | If data is lost: warn more strongly and bring export (`LIB-08`) and sync forward. If VLC fails: try Infuse. |
| G0-4 | **Provider CORS on the stream chain** (from the laptop): send an `Origin` header to `/live/…m3u8`, the 302 target and a segment. Also check whether the 302 target is http or https. | CORS headers are present | hls.js can't be used where it needs CORS: built-in HLS where possible, otherwise copy the link. A relay pass-through is considered Later. |
| G0-5 (U5) | **A second stream while one is playing;** how long the slot stays busy after stopping; how long a token lasts (GA-7) | Known values | Set the "account busy" retry delay and the timing in US-46 AC2 |
| G0-6 (U2) | Does `get_short_epg` work, and is it base64? | It works | Hide `EPG-01` |
| G0-7 (U6) | ~~Do category names carry language prefixes?~~ **Answered by OD-01:** they follow no single scheme, so US-63 uses keyword rules. G0a runs the classifier on the QA account's category list and records only how many categories each rule kept, never the names. | — | Tune the rules (data) |
| G0-8 (U7) | Does `get_vod_info` fill in the video and audio codec details? | Yes | Badges based on the container only |
| G0-9 (U4) | Are stream ids identical across two accounts on the same panel? | Yes | Replacing an account loses favourites: warn the user, and bring `LIB-06` forward. The v0.2 index stays keyed by username (US-37 AC4). |
| G0-10 (U13) | Zap time and time to first frame with the bare probe page | ≤ 3 s at P50 | Change the budget, or accept that the provider sets the limit |
| G0-11 | Do the TVs resolve a local name such as one from the FRITZ!Box? | Yes | Use the IP address (`DIST-06`; already the plan) |
| G0-12 (amended, OD-01) | **Arabic text on the TVs:** does each TV's engine (LG browser, CHiQ WebView) display Arabic correctly: letters joined, right-to-left order, and mixed Arabic and Latin names in the right order? The probe shows a specimen of mixed-script placeholder names; the owner answers yes or no. | Yes on both TVs | Plan `I18N-06` for that device in v0.1 |
| G0-13 (U1) | Does `user_info` include `active_cons`? | Yes | Leave "active connections" out of `DIAG-01` |
| G0-14 (new, CTO m-12 a) | **API calls from another address while a stream plays:** while the LG plays a live channel, the laptop calls `user_info` and loads a category list with the same account. Does the stream keep playing? Does the call count as a connection? (GA-11) | The stream is untouched, and the calls don't count as a connection | The playing device skips its background account checks during playback; v0.2 index builds start only on request, with a warning; Help explains that browsing on another device can interrupt a stream |
| G0-15 (new, CTO m-12 b) | **Storage survives a TV power-off:** the probe writes a marker into IndexedDB; the owner switches the TV fully off (at the wall, not standby), switches it on and reopens the probe. On the LG and the CHiQ. (GA-5) | The marker is still there on both TVs | LG: go criterion 4 fails. CHiQ: go criterion 4 fails; bring export (`LIB-08`) forward to v0.1 while a fix is found. |
| G0-16 (new, CTO m-12 c) | **Sound without a fresh key press:** after a zap (a new source loaded by code) and after an "autoplay next" (a source loaded when the previous one ends), does playback start with sound, without a new key press? On each device. (GA-12) | Playback starts with sound | That device's profile starts muted and shows "Press OK for sound" (data) |
| G0-17 (new, CTO M-8, m-12 d) | **HTTPS-by-default warnings:** open both production origins (`http://<server-lan-address>/probe/` and `http://salon.<tailnet>.ts.net/probe/`) in current desktop Chrome and Edge with default settings, then in the CHiQ WebView and browser. Record any warning page, and whether it comes back on the next visit. (GA-13) | No warning, or one that doesn't come back | It's the trigger of the deferred HTTPS mode (ADR-0018): the owner decides between living with the warning and HTTPS mode (about 5–8 agent-days, UNVERIFIED) |
| G0-18 (new, OD-01) | **Subtitles in real content:** on each device, play one `[مترجم]` film, one "English Sub" series episode and one `.mkv` film. For each: are the subtitles **burned into the picture**, a **selectable track** (and which tracks the engine reports; GA-10), or **missing**? | Burned in, or selectable, on each device | A track the engine can't expose: US-44 AC9 on that device. Subtitles missing from the content itself: downloaded subtitles (`PLY-07`) are considered. |

**LG go criteria (CTO M-7).** The LG browser is the v0.1 route only if **all five** hold:
1. Live HLS and MP4 play through the provider's 302 redirect.
2. Back reaches the page (as a history step or key 461) without leaving it.
3. A 2,000-item category scrolls, and a 5,000-item category parses, without a page reload.
4. IndexedDB survives a TV power-off (G0-15).
5. Salon opens in **≤ 3 presses** from the TV's Home (a bookmark or a pinned tile).

**If any of 1–4 fails (OD-02 D-9):** the packaged LG app comes forward into v0.1. It's a thin `.ipk` shell (`DIST-02`) that opens the hosted production origin, plus the Developer Mode keep-alive (`SRV-14`) and its watchdog. Rough cost: about 3 + 2 agent-days and 30 minutes of owner setup (an LG developer account and Developer Mode on the TV). The owner has accepted the risk that a lapsed Developer Mode session (every 1000 hours) deletes the app and its data. UNVERIFIED: that a packaged webOS app can load a remote `http://` origin and keep its IndexedDB between launches; it's tested in G0a if the owner creates the developer account early. **If only 5 fails:** no packaged app. The setup notes find the shortest path (for example the browser's start page), and M12 is checked with that path.

**CHiQ go criteria (OD-02 D-2, CTO M-6).** The `DIST-07` launcher is the default route. It's confirmed if:
1. The system WebView's engine (from the probe's user agent) is at least as capable as Chromium 79, and HLS and MP4 play in it.
2. The arrows reach the page with no cursor, and Back reaches the page (the launcher can bridge Back natively if the WebView doesn't deliver it).
3. A stream can be handed to VLC through an Android intent.
4. IndexedDB survives a TV power-off (G0-15).
5. The laptop can sign the APK (a JDK with `apksigner` and `zipalign`, OD-05; UNVERIFIED until installed).

**If 1 fails** and Android can't update the WebView on this model: use a TV browser that passes every check, if G0a finds one; otherwise the owner decides whether the native APK with its own player (`DIST-01`) moves up from Later (cost UNVERIFIED). **If 2 or 3 fails:** the launcher maps the keys or the intent natively; that's part of its job. **If 5 fails:** install a JDK in user space on the laptop, or sign in CI.

**G0b, inside v0.1, with the real build** (CTO M-1). The first v0.1 milestone exits only when:
- the production-mode build boots on the LG route and in the CHiQ launcher from the **staging** origin, with the QA account (OD-02 D-8: the QA account is never used on production) (amended 2026-12-07)
- it opens a 2,000-item category and scrolls it without a page reload and within the element budget (US-19 AC4)
- it plays one MP4 film through the real playback route (the provider's 302 and the `PlaybackController`)
- GA-1, GA-2 and GA-6 pass again with the real build, and the classifier's speed is measured on both TVs (US-63 AC12)

If G0b fails, the tech lead and the PO decide the fix before more features are built.

### 9.2 Main risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| RK1 | The CHiQ launcher's system WebView is too old or doesn't update, or the CHiQ swallows keys | Medium | High | G0a records the WebView version (G0-2); the launcher bridges keys natively; a TV browser that passes every check as the fallback; the native APK Later |
| RK2 | The LG browser closes the page when memory is short | Medium | High | Strict budgets, low-effect TV mode, the byte guard per device (US-26 AC5), no 24 MB downloads; the LG go criteria and the packaged app (D-9) |
| RK3 | iOS deletes the web app's data (accounts, library) | Low–Medium | Medium | The Home Screen app, the G0a 8-day check, export from v0.2, sync Later |
| RK4 | The stream chain has no CORS, so hls.js fails where it's needed | Medium | Medium | Built-in HLS where possible, copying the link, a relay pass-through Later |
| RK5 | Changing provider host orphans the library | Medium | Medium | `LIB-05` warnings; `ACC-08` and `LIB-06` Later |
| RK6 | Clashes over the single connection in the household | High | Medium | Clear messages, a second account (`ACC-02`); G0-14 checks whether browsing on another device breaks a stream; presence and take-over Later |
| RK7 | The provider makes zapping slow (over 5 s) | Medium | Medium | `DIAG-10` separates the app's time from the provider's; the app's own share stays ≤ 300 ms |
| RK8 | v0.1 keeps growing | Medium | High | v0.1 is the commitment; the cut order in §3.5; every new idea starts in v0.2 or Later; owner decisions go through the decisions log |
| RK9 | Rights holders target player apps (store removals) | Low for us | Low | Self-hosted, sideloaded, content-free (§7) |
| RK10 | If the server is down, the app is down | Low | High | Automatic start, simple operations, the launcher's "Can't reach the Salon server" screen; a native APK Later |
| RK11 (new, OD-01) | The keyword rules guess wrong (kids and anime categories, subtitled series that don't say so) | High | Low | "Not sure" categories are shown; one-press ticks; rules as data with fixtures (US-63 AC4); M14 |
| RK12 (new, OD-01) | Subtitles are separate tracks that some engines can't show (for example MKV on a TV) | Medium | Medium | G0-18; US-44 AC9 warns and offers the external player; a native player Later |
| RK13 (new, CTO M-8) | A browser blocks, or keeps warning about, our plain-HTTP origins | Low–Medium | High | G0-17; HTTPS mode is costed and deferred (ADR-0018) |

### 9.3 Exit criteria (Definition of Done per step)

**Step A is done when:**
1. The production and staging sites answer on their four origins (LAN and tailnet, ports 80 and 8080).
2. G0a has run on all four device types, and every G0a check (and GA-1 to GA-13) has a recorded result and decision in `docs/09-gate0-results.md`. Only the 8-day iPhone storage check may stay open.
3. The go/no-go has settled the LG route and the CHiQ route.

**v0.1 goes to production for the TVs when:**
1. Every v0.1 **Must** story passes its acceptance criteria on the LG route and the CHiQ launcher, first on staging with the QA account.
2. G0b has passed.
3. The budgets in §5.1 are met on the reference TV, or the owner has approved a written exception.
4. `SEC-08` passes, and a network log of a full session shows only allowed hosts (M10).
5. Setup notes exist for both TVs (`DIST-06`, `DIST-07`), and deploy, promote and roll back have been tested (`SRV-20`).
6. The owner's acceptance session on the TVs passes M12 and M14, and records M7's v0.1 baseline.

**v0.1 is complete when,** in addition, the iPhone Home Screen app and desktop Chrome and Firefox pass the v0.1 Musts. Where G0a showed a capability doesn't exist on a device, the feature is hidden there with a clear message. M11 is checked two weeks later.

**v0.2 is done when** every v0.2 Must story passes on all four device types; the companion stays within the ADR-0011 budget on CT 110; M6 and M7 pass; and QA finds no credential on the server's disk or in its logs after a handoff and an index build (US-05 AC6).

---

## Appendix A — Traceability (feature ID → story → release)

| Feature IDs | Story | Release |
|---|---|---|
| ONB-01 | US-01 | v0.1 |
| ONB-02 | US-02 | v0.1 |
| ONB-03 | US-03 | v0.1 |
| ONB-06 | US-04 | v0.1 |
| ONB-05, SRV-19 | US-05 | v0.2, round 14 (OD-16) |
| ACC-01 | US-06 | v0.1 |
| ACC-02 | US-07 | v0.1 |
| ACC-03, LIB-05 | US-08 | v0.1 |
| ACC-04, NOTIF-01 | US-09 | v0.1 |
| ACC-15 | US-10 | v0.1 |
| NAV-01 | US-11 | v0.1 |
| NAV-02 | US-12 (including AC5, "Back jumps to the top") | v0.1 |
| NAV-03 | US-13 | v0.1 |
| NAV-05 | US-14 AC1 (and US-42) | v0.1 |
| NAV-06 | US-14 AC2 | v0.2 |
| NAV-13, PERF-11 | US-15 | v0.1 |
| HOME-01 | US-16 | v0.1 |
| DIST-03 | US-17 | v0.1 |
| DIST-06, DIST-07 | US-18 | v0.1 |
| LIVE-01, LIVE-13 | US-19 | v0.1 |
| LIVE-02, LIVE-07 | US-20 | v0.1 |
| LIVE-04 | US-21 | v0.1 |
| LIVE-05 | US-22 | v0.1 |
| LIVE-06, EPG-01 | US-23 | v0.1 |
| LIVE-08 | US-24 | v0.1 |
| LIVE-09 | US-25 | v0.1 |
| MOV-01, MOV-03 | US-26 | v0.1 |
| MOV-02 | US-27 | v0.1 |
| MOV-04 | US-28 | v0.1 |
| MOV-05 | US-29 (AC5 in v0.2) | v0.1 |
| MOV-06 | US-30 | v0.1 |
| MOV-10 | US-31 | v0.1 |
| MOV-14 (OD-17) | US-70 | v0.1, round 14 |
| MOV-08 (OD-24) | US-71 | v0.2 |
| MOV-03 (filters), PERS-10, HOME-04, HOME-05 (OD-09) | US-64 (proposed) | v0.2 |
| PERS-13 (OD-29) | US-72 | v0.2 |
| MOV-15 (OD-29) | US-73 | v0.2 |
| MOV-16 (OD-33, OD-34) | US-74 | v0.2 |
| MOV-11 (OD-33) | US-75 | v0.2 |
| SER-01 | US-32 | v0.1 |
| SER-02 | US-33 | v0.1 |
| SER-03 | US-34 | v0.1 |
| SER-04, SER-05 | US-35 | v0.1 |
| SER-10 | US-36 | v0.1 |
| SRCH-01, SRCH-03, SRV-07 | US-37 | v0.2 |
| SRCH-02, SRCH-10 | US-38 | v0.2 |
| LIB-01 | US-39 (and US-25) | v0.1 |
| LIB-02, LIB-03 | US-40 | v0.1 |
| LIB-08 | US-41 | v0.2 |
| PLY-01 | US-42 | v0.1 |
| PLY-03 | US-43 | v0.1 |
| PLY-04, PLY-05, PLY-06 | US-44 | v0.1 |
| PLY-13, SEC-04 | US-45 | v0.1 |
| PLY-14 | US-46 | v0.1 |
| PLY-27 | US-47 | v0.1 |
| HOME-02, PERS-01 | US-63 (and US-48, folded into it) | v0.1 |
| PAR-02 | US-49 | v0.1 |
| DIAG-01 | US-50 | v0.1 |
| DIAG-03 | US-51 | v0.1 |
| DIAG-10 | US-52 AC1–AC4 | v0.1 |
| DIAG-05 | US-52 AC5 | v0.2 |
| SET-04 | US-53 | v0.1 |
| SET-05 | US-54 | v0.1 |
| PERF-01, PERF-02, PERF-05, PERF-09 | US-55 | v0.1 |
| PERF-03, PERF-04 | US-56 (PERF-04 also in US-30) | v0.1 |
| PERF-12 | US-57 | v0.1 |
| SEC-01, SEC-02, SEC-03, SEC-05 | US-58 (SEC-02 also in US-10) | v0.1 |
| SEC-08 | US-59 | v0.1 |
| A11Y-01, A11Y-03, A11Y-05 | US-60 | v0.1 |
| I18N-01, I18N-02, I18N-04, I18N-05 | US-61 | v0.1 |
| I18N-06 (conditional) | US-61 AC6 | v0.1 cond. |
| SRV-01, SRV-20 | US-62 (AC5 in v0.2) | v0.1 |
| DIST-02, SRV-14 (conditional, D-9) | §9.1 LG go criteria | v0.1 cond. |
| ACC-05 (OD-14) | US-65, US-66 | v0.1 |
| ACC-14 lite (OD-14, OD-15) | US-66 AC2, US-67, US-68, US-69 | v0.1 lite |
| NAV-08 lite (OD-14 item 2) | US-42c | v0.1 lite |

All 85 committed v0.1 IDs, the 10 v0.2 IDs and the conditional items are covered. (amended 2026-12-20) `ACC-05`, `ACC-14` lite and `NAV-08` lite joined v0.1 with OD-14 and OD-15; their rows are above. (amended 2026-12-21) So did `MOV-14` with OD-17; `ONB-05` and `SRV-19` come forward with OD-16. (amended 2026-12-22) `PERS-05` joined v0.1 with OD-22 (J14), in `UI-19`.

## Appendix B — Changes from the discovery documents and from PRD v1

| Item | Discovery said | PRD v1 said | This PRD says | Why |
|---|---|---|---|---|
| Release slicing | Planned V1, then later | R1 / R2 / R3 | **Step A / v0.1 / v0.2 / Later** | OD-03: the household watches on both TVs weeks earlier (CTO M-3) |
| Product name | StreamDeck TV (placeholder) | The earlier working name | **Salon** | OD-04 |
| `DIST-01` Android TV APK, `PLY-02` Media3 | V1 enablers (brainstorm §6.2) | R2 | **Later** | The owner's web-first decision (`00-context.md` §6) |
| `DIST-07` CHiQ WebView launcher | — | R1, conditional fallback | **v0.1, Must, the default CHiQ route** | OD-02 D-2, CTO M-6 |
| Server in the first release | — | Static files + companion | **Caddy only in v0.1; the companion in v0.2** | OD-03 |
| `ONB-05` login on the TV with the phone | Needs `srv:sync`, effort L | R1, narrowed to a one-time code (`SRV-19`) | **Round 14, before the rest of v0.2,** with one or several accounts per code | Typing accounts on a TV is the biggest remaining pain (OD-03, OD-16) |
| `SRCH-*`, `SRV-07` search | One option among two | R1 lite | **v0.2 lite** | OD-03 |
| `SRCH-10` Arabic-aware matching | Not in V1 | R2 | **v0.2, Must, with search** | OD-01 |
| `HOME-02` language filter, `PERS-01` hide categories | PO opinion: debate for V1 | R2; R1 had bulk hiding by prefix | **v0.1, Must, merged into US-63 "What does your family watch?"** | OD-01: this provider's names follow no single prefix scheme |
| `PLY-05` built-in subtitles | V1 | R1 Should, on the cut list | **v0.1, Must, not cuttable** | OD-01 |
| `PLY-06` preferred languages | V1 | R2 | **v0.1, Must** (FR → AR → EN audio; AR → FR → EN subtitles) | OD-01 |
| `MOV-05` clean titles | V1 | R1 Should | **v0.1 Should, plus language chips** that survive a cut | OD-01 |
| `I18N-02` French interface | Not in V1 (a quick win) | R2, first item | **v0.1, Must** | OD-02 |
| `I18N-05` mixed-direction titles | Not in V1 | R1 Should | **v0.1, Must** | OD-01 |
| `I18N-06` bundled Arabic font | Not in V1 | R3, if Gate 0 shows a gap | **v0.1, conditional on G0a** | OD-01 |
| `LIB-08`, `NAV-06`, `DIAG-05` | Not in V1 | R1 Should | **v0.2** | OD-03 |
| `PAR-03` PIN | Not in V1 (a quick win) | R2, or R1 if Q7 is yes | **Later** (default applies) | OD-02 D-13 |
| Gate 0 | — | One throwaway spike before R1 | **G0a in Step A** (hand-written probe, go/no-go) and **G0b in v0.1** (walking skeleton) | CTO M-1 |
| US-12 AC4 history entries | — | One entry per screen | An app-managed stack plus one trap entry, same intent | CTO C-7 / A2 |
| "Back jumps to the top of a grid" | — | US-14 AC3 (Should) | **US-12 AC5 (Must)** | CTO C-15 |
| US-18 AC1 address | — | `:<port>` in the URL | No port for production; `:8080` for staging only | CTO C-10 |
| US-62 AC1 compression | — | gzip or brotli | **gzip only** | CTO C-2 |
| `ACC-05` switch on failure | V1 | R2 automatic; R1 action | ~~Later automatic; v0.1 offers it as an action in `DIAG-03`~~ **v0.1**: other sources, "Ask me" by default, automatic by a setting (US-65, US-66) | OD-14 (2026-12-19) |
| `ACC-14` one catalogue across providers | Moonshot | Later | **v0.1 lite**: All accounts by default, grouped Live TV, Home from every account (US-67 to US-69); the search in every account in v0.2; one card per title ~~with the companion~~ in v0.2, on the device (US-71) | OD-14, OD-15, OD-23, OD-24 |
| `MOV-08` version picker | — | Later | **v0.2**, as the copies behind a film's one card (US-71) | OD-24 |
| `MOV-14` previous and next film from the player | — | — | **v0.1, Should** (US-70) | OD-17 |
| `LIVE-03` number entry | V1 (J3) | R2 | **Later**, with an on-screen pad | LG doesn't deliver the number keys |
| `PLY-13`, `ACC-04`/`NOTIF-01` | PO opinion: add to V1 | R1 | **v0.1** | High value for little effort |
| `EPG-01` now/next | V1 | R1 Should, if Gate 0 confirms | **v0.1 Should**, if G0a confirms | Not yet seen working on this provider |
| `PAR-02` adult lock | Not in V1 | R1 lite | **v0.1 lite** (hidden by default, no PIN) | Cheap protection on family TVs |
| New IDs and stories | — | `NAV-13`, `DIAG-10`, `SRV-19`, `SRV-20`, `SEC-08`, `DIST-06`, `DIST-07` | Plus **US-63** | Gaps found while writing the requirements; OD-01 |
