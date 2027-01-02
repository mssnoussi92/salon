# 03 — Software architecture

| | |
|---|---|
| **Stage** | Architecture (planning only, no code) |
| **Role** | Software Architect |
| **Date** | 2026-12-07 |
| **Status** | v2, accepted 2026-12-07 (OD-02 D-11). Amended in place after the owner's decisions ([`decisions-log.md`](decisions-log.md) OD-01 to OD-05) and the CTO review ([`08-cto-review.md`](08-cto-review.md)). §3.4, §3.7 and §6.1 aligned with the `CORE-01` contracts on 2026-12-08 (see §3.4); §3.4.5 with `CORE-01b` (ADR-0020 §6: `PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId`) on 2026-12-20. §3.1, §3.2, §3.4.1 and §4.4 place the Arabic-aware normaliser in `core/domain/text` (ADR-0019, AM-21, 2026-12-08). §3.4.7 and §3.7 add the `android-browser` family and OD-13's category limits (PLT-03b, 2026-12-19). §2.3, §3.3, §3.4.4, §3.4.5, §3.5, §3.6, §4.5, §4.9, §4.11, §5.1, §5.2, §6.3, §6.4 and §7.2 add several accounts together: lookup sessions, other sources, grouped Live TV and the "All accounts" view ([ADR-0020](adr/0020-several-accounts-together.md), OD-14, OD-15; DOC-0020, 2026-12-20). §2.4, §3.4.8, §3.6, §4.5, §4.7, §6.1, §6.2, §6.4, §7.2 and §7.5 take in the handoff with several accounts (OD-16) and the previous and next film (OD-17; DOC-0012b, 2026-12-21). §2.3, §3.4.1, §3.4.4, §3.5, §3.6, §4.11 and §6.4 name what rounds 14 and 15 built: `AccountsLibrary`, `GroupedTitles`, `cleanTitle`'s language tags, `#/send` and `/api/*` without a companion (DOC-R15, 2026-12-22). §3.4.2 and §3.4.8 aligned with `CORE-01c` (ADR-0012 §3: `HandoffEnvelope` version 2, `HandoffAccount`; `PUT` in `HttpRequest.method`) on 2026-12-22. §3.4.1, §3.4.2, §4.3, §5.2, §5.3 and §5.7 say how films and series get their clean title (US-29b, OD-19, 2026-12-22). §3.2, §3.4.5 to §3.4.7, §5.6, §6.4 and §8.2 take in the Android app ([ADR-0021](adr/0021-android-app.md), `AND-01`, 2026-12-25); **where another section still names the `DIST-07` launcher or a Capacitor APK, read that app**. §2.3, §3.4.3 and §5.4 describe the export file and its import (US-41, 2026-12-23). When documents disagree, the precedence rule in [`adr/README.md`](adr/README.md) applies. |
| **Inputs** | [`00-context.md`](00-context.md) and [`decisions-log.md`](decisions-log.md) (owner decisions), [`02-prd.md`](02-prd.md), [`01-discovery/feature-brainstorm.md`](01-discovery/feature-brainstorm.md), [`01-discovery/market-and-api-research.md`](01-discovery/market-and-api-research.md) |
| **Decisions** | [`adr/`](adr/README.md): ADR-0001 to ADR-0020 |
| **Feeds** | Tech lead ([`04-tech-stack.md`](04-tech-stack.md)), UX/UI designer, QA, infrastructure ([`06-infrastructure.md`](06-infrastructure.md)), implementation plan |

**How to read this document**
- **Release names** follow the lean plan (OD-03): **Step A** (server setup and the G0a device test), **v0.1** "Watch" (static web app; the server runs Caddy only), **v0.2** (the companion service: whole-catalogue search, phone-to-TV handoff, export/import), **Later** (what the PRD called R2 and R3). **Gate 0** is split into **G0a** (Step A: a hand-written probe page, no toolchain) and **G0b** (M1: the real build on the TVs). Feature IDs (`PLY-14`) and story IDs (`US-20`) mean what they mean in the PRD.
- The TypeScript blocks are **contracts**, not code to copy. Names may change during implementation. The seams themselves (what sits behind an interface, and which way dependencies point) change only through an ADR.
- **Numbers that an ADR owns aren't repeated here.** The companion memory budget, for example, lives only in the ADR-0011 table.
- **UNVERIFIED:** marks an assumption nobody has tested yet. Those the architecture depends on are listed in §1.4 as additions to Gate 0.
- Placeholders only: `http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet>`.

---

## 0. Summary

**The architecture in one paragraph.** Salon is one TypeScript codebase. A **framework-free core** holds the domain model (including the content-language classifier), the source adapters (Xtream now, M3U and Stalker later), the repositories and the application services. The same core runs in up to three places: the browser's main thread, a **data worker** that does all provider I/O and JSON parsing, and, from v0.2, the Node **companion server** on the M920q. A thin **UI layer** sits on top of the core. Everything that differs between devices (video playback, remote keys, storage, secrets, app lifecycle, external players) sits behind **ports** and is implemented by **platform adapters**. Each delivery target has a small **composition root** that wires the adapters together: the web build (v0.1, also loaded by the CHiQ WebView launcher), and Later the Android TV APK and the LG `.ipk`. Devices talk to the provider **directly**. The home server hosts the app and, from v0.2, adds **optional companion services** (handoff and the search index in v0.2; sync, relay and catalogue cache Later). When a companion service is down or not installed, the app loses only that one feature.

```mermaid
flowchart LR
  subgraph Device["Any device"]
    UI["UI + feature modules"] --> Core["Shared core<br/>domain, services, sources"]
    Core --> Ports["Ports"]
    Adapters["Platform adapters<br/>web / Android / webOS"] -. "implement" .-> Ports
  end
  Core -->|"API + streams, direct"| Provider["IPTV provider"]
  Core -.->|"optional, from v0.2: index, handoff;<br/>Later: sync, relay"| Server["M920q companion<br/>(same shared core)"]
  Server -.-> Provider
```

### 0.1 Key decisions

| # | Decision | ADR |
|---|---|---|
| 1 | Content-free, household-only player. Nothing ships with the app and nothing is reachable from the internet. | [0001](adr/0001-content-free-household-only-player.md) |
| 2 | Monorepo with one **shared, framework-free core** used by the web app, the native shells and the Node server | [0002](adr/0002-monorepo-and-shared-core.md) |
| 3 | **Client-side-first.** All product logic runs on the device. The server hosts the app (from Step A) and, from v0.2, offers **optional** companion services that degrade one at a time. In v0.1 `/api/*` answers 404, which the client reads as "no companion". | [0003](adr/0003-client-side-first-with-optional-server.md) |
| 4 | **Pluggable sources** behind `SourceProvider`. Each source declares its capabilities, and the HTTP transport (fetch, native, server proxy) can be swapped. A per-profile **byte guard** stops a device from parsing a category too large for it. No circuit breakers. | [0004](adr/0004-source-provider-plugin-interface.md) |
| 5 | One `PlaybackController` state machine drives every playback, including **track preferences**. Engines (`<video>`, hls.js, later Media3 and the relay) are picked from a **capability table that is data**. LG rules stay UNVERIFIED until G0-1. | [0005](adr/0005-player-abstraction-and-capability-table.md) |
| 6 | Remote keys are turned into **semantic actions** by per-platform key maps (data). Focus lives in a **logical focus tree**: rows, lists and grids move **by index**, and geometry is used only inside small free-form zones, from rectangles measured once per layout. Every Back source goes through **one app-managed navigation stack plus one history trap entry**. | [0006](adr/0006-input-focus-and-back-navigation.md) |
| 7 | Data is split across **three IndexedDB databases**. `salon-library` is durable, versioned and never evicted. `salon-cache` is disposable, uses stale-while-revalidate and has a size budget. `salon-diag` holds ring buffers. | [0007](adr/0007-local-data-and-caching-strategy.md) |
| 8 | A **data worker** owns all provider requests, parsing, normalisation, caching, content-language tagging and the fallback search. **One data runtime per device profile**, fixed after G0a. | [0008](adr/0008-data-worker-for-provider-io.md) |
| 9 | Delivery: in v0.1, **one web build over plain HTTP** on four origins (production and staging, each on the LAN and the tailnet). Then **one Android app** for the TV, the phone and the tablet, with the same screens inside and Media3 under them ([0021](adr/0021-android-app.md)). Later: the LG `.ipk`. Only the composition root differs between them. | [0009](adr/0009-delivery-per-device.md) |
| 10 | Home server: CT 110 `salon`. Caddy serves the static files from Step A (production on port 80, staging on 8080; listens on all addresses; gzip only). From v0.2 a separate Node companion API runs as a templated systemd unit with a production and a staging instance. Each service is a module, advertised through `/api/v1/capabilities`. | [0010](adr/0010-home-server-services.md) |
| 11 | Whole-catalogue search (v0.2): the **server builds an index on demand** with the same Xtream adapter and the same matcher the device uses for its fallback, in a `worker_threads` worker, inside **one memory budget table**. The same index serves huge categories page by page. | [0011](adr/0011-whole-catalogue-search-index.md) |
| 12 | Phone-to-TV handoff (round 14, OD-16; one or several accounts per code): kept in memory only, read once, protected by a poll token; **the TV polls every 2 s**. No end-to-end crypto, but the envelope is versioned so it can be added later. | [0012](adr/0012-phone-to-tv-account-handoff.md) |
| 13 | Baseline: **no secure context** anywhere, and **Chromium 79** is the oldest engine supported | [0013](adr/0013-no-secure-context-baseline.md) |
| 14 | **Preact 10** is the UI runtime; Preact 11 only if G0b proves it's needed | [0014](adr/0014-ui-runtime-preact.md) |
| 15 | Toolchain and build floor: TypeScript 6, Vite 8, four layers enforcing Chromium 79, lean gates, every dependency at least 14 days old | [0015](adr/0015-toolchain-and-build-floor.md) |
| 16 | Companion stack (v0.2): Node 26 from NodeSource's apt repository, Fastify 5, Valibot, systemd | [0016](adr/0016-companion-server-stack.md) |
| 17 | Build vs buy: the focus engine, virtualiser, router, worker RPC, stores and the content-language classifier are in house; idb, Valibot, hls.js and lean-qr are libraries | [0017](adr/0017-build-vs-buy-runtime-pieces.md) |
| 18 | **HTTPS mode, deferred**: designed (tailnet certificate, same-origin companion proxy, export/import to move data) but built only if a target browser blocks our origin or warns on every visit | [0018](adr/0018-https-mode-deferred.md) |
| 19 | **Content languages**: a category classifier with rules as data, one visibility function, track preferences, Arabic-aware search | [0019](adr/0019-content-languages.md) |

### 0.2 Points in the PRD that need a PO decision
While designing, I found five places where the PRD needs a small adjustment. Each one has a recommended answer. **The owner accepted all five on 2026-12-07 (OD-02 D-11).** A4 was later amended by CTO m-10.

| # | Issue | Recommendation |
|---|---|---|
| A1 | US-20 AC3 waits **400 ms** after the last zap press before tuning. §5.1 and US-20 AC5 allow the app only **≤ 300 ms** before the stream request goes out. A single press can never meet both. | Treat the wait as a separate, configurable **zap settle delay** (default 400 ms) and leave it out of the "app share". `DIAG-10` records it separately. At Gate 0 (G0-10), try 250–300 ms. Note that it adds directly to M3. |
| A2 | US-12 AC4 asks for "one browser history entry per screen". This breaks Back handlers that need to *cancel* a Back, such as "jump to the top of the grid" or "hide the controls". By the time `popstate` fires, the entry has already been removed. | Keep the intent of the AC: the browser's back button works like the Back key, reloading reopens the screen, and no URL contains credentials. Implement it with an **app-managed stack plus one history "trap" entry** (§3.6). |
| A3 | US-05 AC8 asks for end-to-end encryption of the handoff, with the cost confirmed by the architect. | **Not now** (the handoff ships without it). The value is low: the same server receives the same credentials in plain form to build the search index, and it also serves the app's code. The cost is about 1 day plus an 8 KB lazy-loaded chunk (pure-JS X25519 sealed box). The envelope is versioned so encryption can be added later (ADR-0012; v2 since OD-16). |
| A4 | US-37 AC4 identifies the index by "a one-way hash of the host and username". | The hash is computed **on the server**, as an HMAC with a server-side secret, because `crypto.subtle` doesn't exist on the devices. The device stores only the resulting `indexId`. **Amended (CTO m-10):** if G0-9 passes, the HMAC covers the host plus a **catalogue fingerprint** instead of the username, so a replacement account on the same panel reuses the index (§5.1, ADR-0011). |
| A5 | US-08 AC3: when a replacement account is on a different host, the library stops matching. | Add one level of indirection: `Account.libraryKey` (§5.1). v0.1 behaves exactly as the PRD says. Later, "same provider, new address" can keep the library at almost no cost. |

### 0.3 Release slicing and the seams that stay
The lean plan (OD-03) builds less at once; it doesn't change the architecture. Every seam below exists from v0.1, even where only one implementation sits behind it.

| Release | What runs | Server |
|---|---|---|
| **Step A** | CT 110 with Caddy (production and staging sites); the hand-written G0a probe at `/probe/` on the production site; provider probes from the laptop with the QA account | Caddy only |
| **v0.1 "Watch"** | The web app: onboarding with the content-language step, Home, live, films, series, library, the player with track preferences, English and French UI. The CHiQ through the `DIST-07` launcher. Both TVs first, then the iPhone. | Caddy only; `/api/*` → 404 |
| **v0.2** | The companion: handoff first, then whole-catalogue search (Arabic-aware) and the paged category endpoint; export/import | + `salon-companion@prod` and `@staging` |
| **Later** | Sync, the relay, the native APK, the packaged LG app (unless D-9 brings it forward), EPG grid, profiles, Arabic UI, M3U | + sync database, CT 111 `salon-media` |

| Seam | Why it stays in v0.1 |
|---|---|
| `SourceProvider` + `HttpTransport` (§3.4.2) | Xtream is the only source, but its quirks stay inside one adapter, and the byte guard plugs in here |
| `PlaybackController` with its connection lease (§3.4.5) | The single-connection rule is a v0.1 requirement |
| Capability table and key maps as data (§3.7, §3.4.6) | G0a results change data, not code |
| The data worker (§3.3) | 1–2 MB categories on a Chromium 79 TV |
| `CompanionClient` behind `ServerCapabilities` (§3.4.8) | v0.1 sees `null` and hides companion features; v0.2 needs no client rewiring |

---

## 1. Architectural drivers and constraints

### 1.1 Quality drivers (from the PRD's non-functional requirements)

| ID | Driver | Source | Architectural response | Where |
|---|---|---|---|---|
| D1 | Cold start to a usable Home in **≤ 2.5 s P50** on the reference TV, with a warm cache | M1, §5.1 | First JS download ≤ 150 KB; code split per screen; Home renders from the **library** with no network call; live categories come from the cache; the account check runs in the background | §3.3, §4.1, ADR-0007 |
| D2 | Focus moves in **≤ 100 ms**; ≤ 1,500 page elements; no task longer than 200 ms | M5, §5.1, US-56 | Index-based focus for rows, lists and grids (geometry only in small free-form zones, measured once per layout), virtualised and recycled tiles, an O(1) library badge lookup, all parsing in the worker | ADR-0006, ADR-0008 |
| D3 | Huge catalogue (24 MB of films, 6.5 MB of series). **No device ever downloads an unfiltered list.** | US-26 AC1, US-37 AC8, §2.9 research | Lists are loaded one category at a time. Whole-catalogue search runs on the server (v0.2). A runtime guard stops a device from calling the full-list endpoints, and a **byte guard** stops it from parsing a category too large for its profile (v0.2 reads such a category page by page from the index). | ADR-0004, ADR-0011 |
| D4 | Time to first frame and zap: app share **≤ 300 ms** | M2–M4, §5.1 | Stream URLs are built locally (no extra API call); engines are preloaded once Home is idle; the settle delay is measured separately (A1) | ADR-0005 |
| D5 | **One connection.** Never two streams at once. | §3 context, US-20 AC4, US-47 | A single `PlaybackController` holds a connection lease. `release()` resolves only once the source is detached. Bursts of zaps are coalesced. Nothing is prefetched or previewed. | ADR-0005 |
| D6 | Never a dead end. **100 % specific messages.** | G4, M9, US-51 | A closed error taxonomy (code → message → actions) and a failure classifier for stream starts | §6 |
| D7 | Odd provider data never breaks a list | US-55 AC6 | The adapter owns every quirk; sample-data tests cover each one; a bad item is skipped and counted | ADR-0004 |
| D8 | Long sessions; bounded memory | M13, US-56 AC3 | One reused video element; a bounded image pool; compact view models; the cache is evicted least-recently-used first | §6, ADR-0007 |
| D9 | Credentials go only to the provider and to the owner's server. Zero in logs. | G5, M10, §5.6 | A `SecretStore` port; a redactor at the logging boundary; the server keeps credentials in memory only (OD-02 D-10); staging only ever sees the QA account; no third parties | §7 |
| D10 | Private server only | SEC-03 | Source-address allowlist, a `Host` allowlist of four origins, no port forwarding, IPv6 not exposed | §7 |
| D11 | Platform adapters; native shells without rewriting features | E1, G6 | Ports plus one composition root per target | ADR-0002, ADR-0009 |
| D12 | Pluggable sources; hide what a source can't do | E2 | `SourceProvider` with declared capabilities; feature modules check `requires` | ADR-0004, §3.4.9 |
| D13 | Capabilities as data | E3 | A capability table (with device limits and the data runtime) plus key-map profiles, both pure data | ADR-0005, ADR-0006 |
| D14 | Stable IDs; never store a stream URL | E4, LIB-05 | `ItemKey` built from `libraryKey`; `PlaybackSource.url` is never persisted | §5.1 |
| D15 | Versioned API and storage | E5, E6 | `/api/v1`, `schemaVersion` with migrations, `updatedAt` and tombstones from v0.1 so that later sync needs no migration | §5.7 |
| D16 | Testable without devices | E7 | The core runs in Node; conformance suites for sources and engines; end-to-end tests on desktop driven by D-pad key events | §8 |
| D17 | Command-line builds; one-command deploy and rollback | E8, SRV-20 | Versioned asset paths; one symlink per channel (production, staging); promote a proven `buildId` without rebuilding | ADR-0009, ADR-0010 |
| D18 | i18n and RTL ready | §5.8 | The core returns **codes, never text**. The focus engine maps Left and Right to logical prev/next using the writing direction. Provider text is rendered with `dir="auto"`. | §3.1, ADR-0006 |
| D19 | Content languages: the household watches French, Arabic, English and subtitled content, in a catalogue of about 350 categories that mixes many languages and both scripts | OD-01, PERS-01, MOV-05, PLY-05/06, SRCH-10 | A category classifier with rules as data, one visibility function, language chips, track preferences applied after load, Arabic-aware normalisation shared by device and server | §3.4.4, §4.10, ADR-0019 |

### 1.2 Hard constraints

| Constraint | Measured fact | Consequence |
|---|---|---|
| **Provider is HTTP only** | `https_port` returns Cloudflare 521 | An HTTPS page can't load the streams (mixed content). Every client page is served over `http:`, so there is **no secure context** (ADR-0013). The exit path, if a browser ever blocks our origin, is the deferred HTTPS mode (ADR-0018). |
| **Mixed content in native shells** | Capacitor's default origin is `https://localhost` (research §3.2) | The Android app serves its page at an `http` address of its own and allows cleartext to every other host, because the provider's API, stream hosts and posters are plain HTTP (ADR-0021 §2; it worked on the household's Android TV, `AND-00`). |
| **`max_connections = 1`** | Measured | See D5. "Account busy" is a first-class error. No preview, prefetch or multiview. |
| **302 to a per-request token** | Measured; range requests return 206 | Always request the **original** URL. Never cache, store or prefetch the redirect target. Every retry re-resolves. |
| **CORS `*` on `player_api.php` only** | Measured; the stream chain is untested (G0-4) | Engines built on `fetch` or XHR (hls.js, mpegts.js) are conditional. `<video src>` never needs CORS. |
| **24 MB / 6.5 MB lists** | Measured | D3 |
| **Weak TV CPUs** | Assumed Chromium 79, about 1.5 GB of RAM, a heap budget of 120 MB (UNVERIFIED) | Strict budgets; parsing off the main thread; small UI runtime; a byte limit per category on each profile |
| **No Mac** | Context §2 | The iPhone gets the web app only. MKV goes to VLC in v0.1 and through the relay Later. |
| **Slow laptop, no IDE** | Context §6 | Command-line builds only. The Android app is built in GitHub Actions (OD-02 D-3). |
| **Storage belongs to the origin** | Browser rule | Each device uses one fixed address (D10 in the PRD); staging is a separate origin with separate storage. Native shells have new origins, so data moves through export/import (v0.2) or sync (Later). |
| **The server is required to load the app** | Owner decision, context §6 | If the M920q is off, the app doesn't open in a browser (Q13). The Android app opens and plays without it (ADR-0021). |
| **LG apps don't receive CH± or the number keys** | Research TL;DR 1 | Zap with Up/Down. Key maps are data per platform. |
| **Content-free** | PRD §7 | The build check `SEC-08`, placeholders, nothing preset (ADR-0001) |
| **Mixed-language category names** | About 350 categories mixing Latin and Arabic script, prefixes (`FR` followed by a bar) and markers (`[مترجم]`) (OD-01) | Rules as data; each part of a bilingual name is matched on its own; Arabic script alone is never a language signal; provider text is rendered with `dir="auto"` (ADR-0019) |
| **No track metadata** | Provider streams rarely label audio and subtitle tracks (OD-01; UNVERIFIED per device, GA-10) | Category language tags are the hint for choosing tracks (ADR-0019 §6) |
| **Team and scale** | One household, a team of AI agents, one home server | Prefer few packages, no DI framework, no message broker, no database cluster, no circuit breakers. Every new port needs an ADR. |

### 1.3 Platform floor: no secure context and Chromium 79
Full rationale in ADR-0013. The table below is what every package must respect. The version numbers come from public compatibility data and are **UNVERIFIED** in detail. The tech lead pins the build targets (`chrome 79`, `ios_saf 16`) and lets the tooling enforce them.

| Not available (or not safe) | Why | Use instead |
|---|---|---|
| Service worker, Cache Storage (`caches`), Web Push, Wake Lock | Need a secure context | Assets under a path of their own for each build, plus the HTTP cache; an update check through `/version.json`; playing video keeps the screen awake |
| `crypto.subtle`, `crypto.randomUUID()` | Need a secure context | `crypto.getRandomValues()` for IDs and codes. Hashing that needs a key is done on the server. |
| Clipboard API, `navigator.storage.persist()` / `estimate()` | Need a secure context | A selectable text field (US-45 AC3). Handle `QuotaExceededError`; keep an eviction canary (§6.5). |
| `?.`, `??`, logical assignment, top-level `await` | Chromium 80 / 85 / 89 | Transpile to **ES2019** |
| `structuredClone`, `Array.prototype.at`, `Object.hasOwn`, `String.prototype.replaceAll`, `Intl.DisplayNames`, `requestVideoFrameCallback` | Chromium 98 / 92 / 93 / 85 / 81 / 83 | Avoid them, or detect and fall back. No blanket polyfill bundle. |
| CSS flexbox `gap`, `aspect-ratio`, `:focus-visible`, the logical **shorthands** (`margin-inline`, `padding-block`, `inset-*`) | Chromium 84 / 88 / 86 / 87 | Grid `gap`; the padding-ratio trick; a class-based focus ring; the logical **longhands** (`margin-inline-start`, supported since Chromium 69) or a build-time transform |
| `requestIdleCallback` | Missing in Safari | A small scheduler that falls back to `setTimeout` |

### 1.4 Architecture assumptions to add to Gate 0
These extend PRD §9.1. Each one has a fallback that's already designed. **G0a** (Step A) runs every check that needs no build, with the hand-written probe page; **G0b** (M1) repeats GA-1, GA-2 and GA-6 with the production-mode build (tech stack §6.6).

| ID | Check | If it fails |
|---|---|---|
| GA-1 | A dedicated **Worker** with **IndexedDB inside the worker** works in the LG browser and in the CHiQ launcher's WebView | That profile uses `dataRuntime: 'main'`: the same Data API code runs on the main thread in smaller chunks (ADR-0008 §5) |
| GA-2 | Dynamic `import()` and ES modules work in the LG browser | Build one legacy bundle (SystemJS-style) for that profile |
| GA-3 | **History trap:** key 461 (LG) and Back (CHiQ) produce a `popstate`; a `pushState` made after user input is respected | Set the key-map field `backDelivery` to `keydown` for that profile (ADR-0006) |
| GA-4 | `visibilitychange` / `pagehide` fire when the TV switches input or goes to its Home screen | A watchdog: no input and no `timeupdate` for 30 s triggers a release; the 4-hour idle check stays |
| GA-5 | IndexedDB quota in the LG browser is at least 60 MB, and IndexedDB survives a TV power-off on the LG and the CHiQ (CTO m-12 b) | Lower the cache budget per profile (data). If data doesn't survive a power-off on the LG: the packaged-app route (OD-02 D-9). |
| GA-6 | The CSP header (including `worker-src 'self'`) is respected and breaks nothing | Adjust the header (server config only) |
| GA-7 | What a refused **second stream** looks like to `<video>` (error code) and to hls.js (HTTP status) (U5) | Tune the failure classifier's rules (data, §6.3) |
| GA-8 | ~~A 25 s long-poll `fetch` survives Caddy and the TV browsers~~ **Dropped** (CTO M-4): the handoff polls every 2 s (ADR-0012) | — |
| GA-9 | Heap use while the worker parses a 2,000- and a 5,000-item category stays within budget | Parse in pages; store a more compact view item; set that profile's `limits.maxCategoryBytes` from the measurement (ADR-0004 §7) |
| GA-10 | Which audio and subtitle tracks each engine exposes on each device (`audioTracks`, `textTracks`, hls.js track lists), checked with a `[مترجم]` film, an "English Sub" episode and an `.mkv` film (OD-01) | Track preferences fall back to the category hint; on that engine the user switches tracks by hand where possible (ADR-0019 §6) |
| GA-11 | An API call (`user_info`, a category list) from another address **while a stream plays** neither breaks the stream nor counts as a connection (CTO m-12 a) | Browsing on a second device could then interrupt a stream, which the app can't fully prevent. The playing device skips background account checks during playback; v0.2 index builds start only on request, with a warning; Help explains it. |
| GA-12 | Playback with sound starts after a zap or autoplay-next without a fresh user gesture (CTO m-12 c) | That profile starts muted and shows "Press OK for sound" (data) |
| GA-13 | No browser on a target device shows an HTTPS interstitial or blocks our plain-HTTP origins (CTO M-8, m-12 d) | The trigger of the deferred HTTPS mode (ADR-0018) |

---

## 2. C4 views

### 2.1 Level 1: system context

```mermaid
flowchart TB
  classDef person fill:#08427b,color:#ffffff,stroke:#052e56
  classDef system fill:#1168bd,color:#ffffff,stroke:#0b4884
  classDef ext fill:#8a8a8a,color:#ffffff,stroke:#5e5e5e

  hh["Household member<br/>[Person]<br/>Watches on the TVs with a remote"]:::person
  owner["Owner<br/>[Person]<br/>TVs, iPhone at home and away, laptop.<br/>Administers the home server."]:::person

  salon["Salon<br/>[Software system]<br/>Content-free IPTV player on the household's devices,<br/>plus a small self-hosted server on the M920q"]:::system

  prov["IPTV provider<br/>[External]<br/>The user's own Xtream Codes account.<br/>Plain HTTP API and streams, 302 to tokenised URLs"]:::ext
  img["Image hosts<br/>[External]<br/>Posters and logos named in the provider's data, often TMDB"]:::ext
  ts["Tailscale<br/>[External]<br/>Tailnet coordination, WireGuard"]:::ext
  xp["External players<br/>[External]<br/>VLC on the iPhone, Android apps"]:::ext

  hh -->|"browse, zap, watch"| salon
  owner -->|"add accounts, watch, deploy updates"| salon
  salon -->|"API calls and streams over HTTP.<br/>Credentials in the URL, as Xtream requires"| prov
  salon -->|"poster and logo requests"| img
  salon -.->|"iPhone and server join the tailnet"| ts
  salon -->|"hands over a stream URL, only on request"| xp
```

Salon never talks to anything else: no analytics, no CDN, no crash reporting (`SEC-01`, `SEC-05`).

### 2.2 Level 2: containers
Solid lines are v0.1 and v0.2. Dashed lines are Later.

```mermaid
flowchart TB
  subgraph Devices["Household devices"]
    web["Web client [v0.1]<br/>UI on the main thread + data worker.<br/>Runs in the LG browser, the CHiQ launcher,<br/>the iPhone Home Screen app, desktop browsers"]
    launcher["CHiQ WebView launcher [v0.1, DIST-07]<br/>Kotlin. Opens the server URL full screen.<br/>Key bridge and open-with bridge. No app code."]
    apk["Android TV APK [Later]<br/>Capacitor shell + bundled web client<br/>+ Media3 plugin + Keystore"]
    ipk["LG packaged app [Later, or v0.1 per D-9]<br/>webOS shell + web client"]
  end
  subgraph CT1["CT 110 salon on the M920q"]
    caddy["Static web server: Caddy [Step A]<br/>production :80, staging :8080.<br/>Releases, headers, gzip. Forwards /api from v0.2"]
    comp["Companion API [v0.2]<br/>Node + shared core; prod and staging instances.<br/>v0.2: health, capabilities, handoff, search index.<br/>Later: sync, catalogue cache, EPG, image proxy"]
    idx[("Index rows files<br/>no credentials")]
    sdb[("Sync DB, SQLite [Later]")]
  end
  subgraph CT2["CT 111 salon-media [Later]"]
    relay["Relay<br/>ffmpeg + VAAPI.<br/>Remux or transcode to HLS. Stores nothing."]
  end
  prov["IPTV provider"]
  img["Image hosts"]

  web -->|"HTTP: app files (and /api/v1 from v0.2)"| caddy
  launcher -->|"loads the web client"| caddy
  apk -.->|"/api/v1 only"| caddy
  ipk -.->|"/api/v1 only"| caddy
  caddy --> comp
  comp --> idx
  comp -.-> sdb
  web -->|"API and streams, direct"| prov
  apk -.->|"direct"| prov
  ipk -.->|"direct"| prov
  comp -->|"full lists for the index, on demand"| prov
  web -.->|"relay sessions"| relay
  relay -.->|"at most one upstream stream per account"| prov
  web -->|"images"| img
```

| Container | Technology (tech stack [`04`](04-tech-stack.md)) | Responsibility | Release |
|---|---|---|---|
| Web client | TypeScript, Preact 10, a dedicated Worker | Everything the user sees and does; talks to the provider directly | v0.1 |
| Android app (TV, phone, tablet) | Kotlin, Android WebView, Media3, Gradle wrapper; no Capacitor; built unsigned in GitHub Actions, signed on the laptop | The web build inside it; Android's own player under the page; Keystore; the provider's API without CORS; works when the server is off | `DIST-01`, `DIST-04`, `PLY-02` ([ADR-0021](adr/0021-android-app.md)) |
| LG packaged app | webOS app (`appinfo.json`, `ares-*` CLI) | If the LG browser fails the G0a go criteria: a thin app that opens the hosted origin (D-9). Later: the bundled client with native Back and exit. | Later, or v0.1 per D-9 |
| Static web server | Caddy 2.11 (official apt repository) | Serves both channels' files, cache headers, CSP, precompressed gzip; the G0a probe and its beacon; forwards `/api` from v0.2 | Step A |
| Companion API | Node 26 LTS (NodeSource), Fastify 5, the shared core | Optional services, each one a module; a production and a staging instance | v0.2 (handoff, index, staging-only QA sink); grows Later |
| Relay | ffmpeg with VAAPI (jellyfin-ffmpeg), a small session manager | MKV → HLS remux, transcoding, single-connection guard | Later |

### 2.3 Level 3: components of the client

```mermaid
flowchart LR
  subgraph Main["Main thread"]
    direction TB
    shell["App shell<br/>router, navigation stack"]
    feat["Feature modules<br/>screen models + views"]
    focus["Focus engine<br/>input normaliser, history trap, key maps (data)"]
    svc["App services<br/>Session, Accounts, Library, ContentLanguage,<br/>Search, Handoff, Update, Diagnostics"]
    pc["PlaybackController<br/>state machine, lease, settle delay,<br/>track preferences"]
    rs["RouteSelector<br/>capability table (data)"]
    eng["Player engines<br/>html5, hls.js (lazy)"]
    lib[("salon-library DB<br/>+ SecretStore")]
    diag[("salon-diag DB")]
    cc["CompanionClient<br/>(null in v0.1)"]
    imgp["Image pipeline<br/>6 at a time, TMDB sizes"]
  end
  subgraph Worker["Data worker"]
    direction TB
    dapi["Data API<br/>typed RPC"]
    repo["CatalogueRepository<br/>stale-while-revalidate, LRU budget"]
    lang["Content-language classifier<br/>rules as data"]
    reg["Source registry<br/>XtreamSource"]
    sched["Request scheduler<br/>4 at a time, backoff, byte guard"]
    lsearch["Local search [v0.2]<br/>core/search"]
    cache[("salon-cache DB")]
  end
  feat --> svc
  feat --> focus
  shell --> focus
  feat --> imgp
  svc --> pc
  pc --> rs
  pc --> eng
  svc --> lib
  svc --> diag
  svc --> cc
  svc -->|"postMessage RPC"| dapi
  dapi --> repo
  repo --> reg
  repo --> lang
  repo --> cache
  repo --> lsearch
  reg --> sched
```

| Component | Thread | Responsibility | Key features |
|---|---|---|---|
| App shell | main | Routes (`replaceState` only), navigation stack, overlays, lazy loading of screens | NAV-02, US-12 |
| Focus engine + input | main | Raw keys and the history trap → `InputAction` (the input source pushes and re-arms the trap); logical focus tree (index-based rows, lists and grids; free-form zones measured once per layout); pointer/keys mode; focus snapshots per screen | NAV-01/03/05/06, US-11/13/14 |
| Feature modules | main | One per area (onboarding, languages, accounts, home, live, movies, series, search, player, settings, diagnostics, handoff). Each registers routes, menu entries and Home rows. | All epics |
| SessionService | main | Active account, status refresh (at most once per 30 s, at least every 30 min), clock offset, expiry countdown | ACC-02/04, NOTIF-01 |
| AccountService | main | Validate, save, rename, delete, replace in place, smart paste (delegated to the source factory) | ONB-02/03/06, ACC-01/03 |
| LibraryService | main | Favourites, progress, watched state; an in-memory index for O(1) badges | LIB-*, PAR-02 |
| BackupService | main, a lazy chunk | The export file and its import (US-41, §5.4) | LIB-08 |
| ContentLanguageService | main | The language selection, per-category overrides, the first-run step and the review list; **one visibility function** used by every list, Home and the search exclusions | OD-01, PERS-01, MOV-05 |
| PlaybackController | main | The playback state machine (PRD US-47), connection lease, zap coalescing, recovery, resume saving, idle timeouts, track preferences after load | PLY-*, LIVE-02/05/07/08 |
| RouteSelector | main | Picks the ordered playback routes (engine, relay, external) from the capability table, runtime probes and learned failures | PLY-03, MOV-04 |
| SearchService | main | One search over one account or all of them: each account's index when it has one, its opened categories otherwise; the pause, one list in one order (v0.2) | SRCH-01/02/03/10 |
| AccountIndexes | main | Which account has an index on the companion; asks for one, follows it, stops it when something plays (v0.2) | SRCH-03, US-37 AC3 |
| HandoffService | main | Receive (TV) and send (phone) 1 to 40 accounts through the companion: the code and its polling, the received accounts with their checks, matches and ticks, and the one-go keep (`CORE-17`, round 14; §4.7) | ONB-05, SRV-19 |
| UpdateService | main | Polls `/version.json` on returning to Home; shows "Update available"; recovers from a failed chunk load | SRV-20 |
| DiagnosticsService | main | Logger, redactor, performance log, the key test's keys, data versions; the screen adds the capability report (`core/capabilities/format-checks.ts`, US-52b) | DIAG-05/10 |
| Image pipeline | main | TMDB size rewriting; queue of at most 6; cancels work for tiles that left the screen; placeholders | PERF-04, MOV-06 |
| CatalogueRepository | worker | Categories (with language tags) and per-category lists with stale-while-revalidate, oversize markers, details, now/next, cache budget | PERF-01/02/05, US-55 |
| Content-language classifier | worker | Tags each category when the category lists load; tags are cached with them and recomputed when the rules' `dataVersion` changes | OD-01, ADR-0019 |
| Source registry + `XtreamSource` | worker | The only code that knows Xtream; all quirks normalised | ACC-10 later, US-55 AC6 |
| Request scheduler | worker | At most 4 concurrent requests per provider, 24 in all while servers don't answer (§6.2), priority lanes, timeouts, backoff (no circuit breakers); the device byte guard per profile | PERF-09, CTO m-11 |
| Local search | worker | Fallback search over cached categories, with the same matcher the server uses (v0.2) | US-37 AC5 |

**Several accounts together** ([ADR-0020](adr/0020-several-accounts-together.md), rounds 13 to 15). New components, none in the frozen contracts:

| Component | Package (lane) | Job |
|---|---|---|
| `SourceSessionPool` | `core/app/sources` (L3) | Opens and closes the worker's sessions by holds (`active`, `play`, `lookup`, `read`, `maintenance`); at most 4 lookup sessions, those being read apart; idle ones close after 10 min (ADR-0020 §1) |
| `PlayHolds` | `core/app/sources` (L3) | Holds the account of each resolve while it plays, then lets it go (§1.4) |
| `SourceFinder` | `core/app/sources` (L3) | The bounded lookup of an item in the other accounts: for a film, a series or an episode their indexes on the home server, by title (`CORE-21`), then each account's category list and at most 2 categories by key, on 3 servers at once, one account at a time on each, every request once and with 6 s to begin to be answered; one look for an item, whoever asks for it (`CORE-21b`); never `listAllItems`, nor a build, nor what that account's library hides (§2.4) |
| Matching | `core/domain/matching` (L3) | Category keys, item facts and levels (`exact`, `likely`, `differs`), with `MATCH_RULES` as data (§2) |
| Other-sources policy | `core/app/playback` (L7) | Starts a lookup on a trigger failure, by the setting `playback.otherSources`; automatic tries through the lease; out marks and `refuse(ctx)` (§3) |
| `GroupedLive` | `core/app/sources` (L3) | Grouped Live TV's rail, rows, favourites, hide and now/next across accounts (§4) |
| `GroupedTitles` | `core/app/sources` (L3, `CORE-19f`) | Movies' and Series' rail across accounts, one instance per kind; the one source an entry's grid shows, and what the **From:** switch offers; one category of one account at a time; every library's favourites (§11). The rail, its order, the visibility per library and "Hide this category" are grouped Live TV's, from the same internal module (`grouped-lists.ts`). The root makes one per kind, with grouped Live TV's turns, and the screens get them through `AppServices.across` (`US-69b`): Movies and Series (`US-69c`) |
| `TitleCards`, `CardLibrary`, `CardCopies`, `CardEpisodes` | `core/app/sources/cards` (L3, `CORE-20`) | One card per film and per series under All accounts (OD-24): one entry's lists (Movies and Series together: one entry held) read through `GroupedTitles.items` in the accounts' turns, one after another, and joined on the main thread within `CARD_LIMITS`; the libraries read by title, and a star or a minute written to each one that has the title (`CardLibrary`, over `AccountsLibrary`; the cards met in this session in `CardMemory`); a card's copies for **Sources**, on the page and in the player (`CardCopies`); a series in two accounts, its lists read for an episode's minute, for the copy that follows one that fails and for the next episode that only another account has (`CardEpisodes`). The rule of what is one card is `cardMatchOf` in `core/domain/matching`, over the clean title, for the grids, the search and Home (ADR-0020 §13) |
| `SmartTitles` | `core/app/smart` (L3, `US-64`; built, and nothing makes it before the rails have it) | Smart categories: a saved filter over whole catalogues, asked of one index at a time and merged, a page at a time, into one list of cards, 500 at most (rule 5). One whose list has stayed on screen asks for the indexes that are missing, through `AccountIndexes` (OD-27). The filter, the ratings, the genres and the presets are `core/domain/smart`'s; the companion's half stands beside its index |
| `People` | `core/app/people` (L3, `US-75`; `UI-23`) | The actors. `castOf`: who plays in a title, asked once its page has stood for half a second, of the first copy whose account can tell. `actor`: the films and the series that the accounts have with somebody, one card a title, the newest first, each index asked a page at a time and 4 questions at once; a late account's cards go after those that are there. What nobody can tell has a state of its own and is never "none". In memory alone: the 30 titles and actors seen last, and no more copies on their cards than `maxCopiesOf` |
| `AccountsLibrary` | `core/app/library` (L3, `CORE-11c`) | Home's rows under All accounts, from every taking-part library, each record with the account its card opens or plays from; the badges across libraries; `of(libraryKey)`: one library whole, for another account's grid or page (§10). It keeps one `LibraryService` per other library and writes through the app's own. The root makes it beside grouped Live TV's lists, in the same lazy chunk (`AppServices.across`, `US-69b`): Home's rows under All accounts (`ui/features/home/sources.ts`), and a film's or series' page of another account's server has its library |
| `AccountCatalogues` | `core/app/sources` (L3, `CORE-19e`) | `of(accountId)`: `CatalogueService` for the account in use, another account's reader under a `lookup` hold (§12) |
| `AccountsView` | `core/app/sources` (L3, `CORE-19e`) | The chooser's view, `'all'` or `'one'` (device `Setting` `accounts.view`), and the taking-part accounts (§9) |
| Screens | `ui/shell/header`, `ui/features/{accounts,home,live,browse,detail,player,settings,languages}` (L5, L6) | The chooser, Home across libraries, the grouped rails, the source switch, the player's offers and sheet (05 §4.4–§4.17) |

### 2.4 Level 3: components of the companion API (v0.2)

```mermaid
flowchart LR
  in["HTTP from Caddy<br/>loopback only"] --> guard["Guards<br/>source-address allowlist, Host check (own channel's origins),<br/>Origin + JSON check, body limits, rate limits"]
  guard --> health["Health and capabilities"]
  guard --> hand["Handoff module<br/>in-memory slots (at most 16), 10 min TTL,<br/>read once, 1 to 40 accounts each,<br/>polls answered at once"]
  guard --> index["Index module<br/>one build at a time in a worker_threads worker,<br/>the resident indexes in one budget (ADR-0011 table),<br/>search + paged category items"]
  guard --> qa["QA sink<br/>staging instance only"]
  index --> xt["core/sources/xtream<br/>role = server"]
  index --> sc["core/search<br/>Arabic-aware"]
  index --> cl["core/domain/language"]
  index --> files[("Index rows files")]
  xt --> out["Outbound guard<br/>public addresses only, size and time limits"]
  out --> prov["Provider"]
  guard -.-> sync["Sync module [Later]<br/>SQLite, SSE presence"]
  guard -.-> cat["Catalogue cache [Later]<br/>nightly, needs the vault (Q5)"]
  guard -.-> relayc["Relay control [Later]<br/>talks to salon-media"]
  logger["Redacting logger<br/>stdout to journald"]
```

- **Two instances of one build** (ADR-0010 §1): `salon-companion@prod` on `127.0.0.1:8787` and `salon-companion@staging` on `127.0.0.1:8788`, each with its own state directory (`/var/lib/salon/<instance>/`) and env file. Only staging sets `SALON_QA_SINK=1`, and staging only ever sees the QA account.
- **Memory:** `MemoryMax`, heap sizes, the build peak and the resident-index limit are in the **ADR-0011 budget table** and nowhere else. A CI benchmark on the generated catalogue fails above it (tech stack §6.8).

### 2.5 Deployment view

```mermaid
flowchart TB
  subgraph Home["Home LAN, FRITZ!Box"]
    lg["LG TV<br/>web browser"]
    chiq["CHiQ TV<br/>DIST-07 launcher"]
    lap["Laptop<br/>browser; deploys as the deploy user"]
    subgraph pve["pve1: Proxmox VE 9 on the M920q"]
      subgraph ct["CT 110 salon: 2 cores, 1536 MB RAM, unprivileged"]
        cad["Caddy: production :80, staging :8080<br/>listens on all addresses; exposure set by 110.fw + nftables"]
        node["Companion [v0.2]<br/>salon-companion@prod 127.0.0.1:8787<br/>salon-companion@staging 127.0.0.1:8788"]
        tsd["tailscaled, kernel TUN mode"]
        fs[("/srv/salon/web/ releases, current, staging<br/>/srv/salon/probe/ (Step A)<br/>/var/lib/salon/ prod, staging (v0.2)")]
      end
      ct2["CT 111 salon-media [Later]<br/>/dev/dri passthrough, ffmpeg VAAPI, tmpfs"]
    end
  end
  iph["iPhone<br/>Tailscale app + Home Screen web app"]
  iph -->|"http://salon.#lt;tailnet#gt;.ts.net/ over WireGuard"| tsd
  tsd --> cad
  lg -->|"http://#lt;lan-address#gt;/"| cad
  chiq --> cad
  lap -->|"production and staging origins"| cad
  cad -.-> node
```

| Item | Decision |
|---|---|
| Container | **CT 110 `salon`**: a dedicated unprivileged LXC (2 cores, 1536 MB of RAM, OD-02 D-4; disk per infrastructure §1.2) that starts on boot. The companion's share of that memory is the ADR-0011 budget table. Nothing else on the host changes. |
| Address | A reserved LAN address (`<salon-address>`, OD-05) with port 80 for production, so the TVs open a URL with no port, and port 8080 for staging. A stable MagicDNS name on the tailnet, `salon.<tailnet>.ts.net`. **Four origins** in total (ADR-0009 §3). **The iPhone always uses the tailnet name** (US-18 AC4). |
| Listening | **Caddy listens on all addresses** (CTO C-4). Binding to the tailnet address fails when `tailscaled` starts after Caddy. Exposure is controlled by the Proxmox guest firewall (`110.fw`), nftables in the CT (tcp/80 and tcp/8080, from the LAN range and `tailscale0` only), the tailnet policy, and the site addresses, which act as the `Host` allowlist. |
| Tailscale | `tailscaled` runs **inside the CT** in kernel TUN mode (the `/dev/net/tun` device is passed through), so the server sees the client's real address and the address allowlist works. UNVERIFIED on PVE 9; the fallback is Tailscale on the host with a subnet route, which gives less isolation. |
| Processes | Step A and v0.1: Caddy only; `/api/*` answers 404. From v0.2, Caddy and the two companion instances are **separate processes**. If a companion crashes, the app still loads (PRD §5.5). |
| Releases | `/srv/salon/web/releases/<buildId>/`, with `buildId` = `YYYYMMDD-HHMM-<git short sha>` (UTC). Two symlinks, `web/current` (production) and `web/staging`, choose only which `index.html` and `/version.json` each channel serves. Assets are served from `/r/<buildId>/…`, so **old chunks stay available** to apps that are already open. The last 5 releases are kept. `salon-activate --channel staging <buildId>` (or `--channel prod`) switches a channel after a health check. **Promote** points production at a `buildId` already proven on staging, with nothing rebuilt; production refuses test-mode builds (ADR-0009 §4). Rollback is a symlink switch (≤ 1 min, US-62 AC3). |
| Probe (Step A) | The hand-written G0a probe is served at `/probe/` from `/srv/salon/probe/` on the production site, with its own CSP (§7.3). Its beacon `GET /probe/r?…` answers 204 and writes a JSON access log (ADR-0010 §1). |
| Later media | A separate CT 111 `salon-media` with `/dev/dri/renderD128` passed through and ffmpeg using VAAPI. CPU-heavy transcoding can't starve the app server, and the iGPU passthrough stays out of the main container. |

---

## 3. Layering and module boundaries

### 3.1 Layers and the dependency rule

```mermaid
flowchart TB
  ui["ui: views and components<br/>(UI framework chosen by the tech lead)"]
  focus["focus: input normaliser, key maps, focus engine"]
  feat["features: screen models, routes, menu and Home-row contributions"]
  app["app: services, stores, PlaybackController, RouteSelector"]
  data["data: repositories, cache policy, request scheduler"]
  src["sources: registry, Xtream adapter (M3U and Stalker later)"]
  dom["domain: entities, ids, pure rules<br/>(clean titles, progress, next episode, text normaliser,<br/>content-language classifier)"]
  ports["ports: interfaces for platform services"]
  adapters["platform adapters: web, capacitor (Later), webos (Later), node (server, v0.2)"]
  roots["composition roots: apps/web, platform-android, apps/webos, server/companion"]
  ui --> feat
  ui --> focus
  feat --> app
  feat --> focus
  app --> data
  app --> dom
  data --> src
  data --> dom
  src --> dom
  app --> ports
  data --> ports
  src --> ports
  focus --> ports
  adapters -.->|"implement"| ports
  roots --> adapters
  roots --> ui
```

**Rules.** Each one is enforced by lint import boundaries and by each package's TypeScript `lib` setting.
1. `domain` imports nothing. So the Arabic-aware text normaliser, which the content-language classifier calls, lives in `core/domain/text`, and `core/search` imports it from there (ADR-0019 §7).
2. The **core** (`domain`, `ports`, `sources`, `data`, `app`) has no DOM, no UI framework and no platform globals. It runs unchanged in the main thread, the worker and Node, and its `tsconfig` doesn't include the `DOM` lib.
3. `ui` and `features` talk to services and stores only. They never import sources, transports or storage.
4. Platform adapters implement ports. **Only composition roots import adapters.**
5. The core never produces text for the user. It returns **codes plus parameters**, and the UI translates them (I18N-01).
6. Credentials exist in exactly three places: the `SecretStore`, the active `SourceSession` in the worker's memory, and the request being sent. Every log line goes through the redactor.

### 3.2 Monorepo layout
Six packages in v0.1, under the `@salon/` scope. Shell packages are added Later. Full rationale in ADR-0002; the complete tree, with tooling files, is in tech stack §7.1.

```
salon/                      the GitHub repository (the local checkout folder may have another name)
├─ packages/
│  ├─ core/                 framework-free TypeScript, runs in browser, worker and Node
│  │  ├─ domain/            entities, ids, clean titles, progress rules, next-episode rules
│  │  │  ├─ language/       content-language classifier + keyword rules as data (ADR-0019)
│  │  │  └─ text/           Arabic-aware text normaliser, for the classifier and search (ADR-0019 §7)
│  │  ├─ search/            matcher and ranking on the domain normaliser (shared with the server)
│  │  ├─ ports/             interfaces: Http, Storage, SecretStore, PlayerEngine, Lifecycle, ...
│  │  ├─ sources/           registry + xtream/ (m3u/, stalker/ later)
│  │  ├─ data/              CatalogueRepository, LibraryRepository, scheduler, cache policy
│  │  ├─ app/               services, stores, PlaybackController, RouteSelector, errors
│  │  ├─ capabilities/      capability table (with device limits and data runtime),
│  │  │                     UA → platform table, key-map profiles (DATA)
│  │  └─ worker/            worker entry; the in-process transport for tests (and for a 'main' profile)
│  ├─ focus/                input normaliser + focus engine (DOM-light, unit-tested)
│  ├─ ui/                   feature modules, components, i18n catalogues (en, fr), styles
│  ├─ platform-web/         browser adapters: html5 and hls.js engines, IndexedDB, lifecycle,
│  │                        device detection, external players (VLC link, launcher bridge, copy)
│  ├─ platform-android/     [AND-03] the page's half of the Android app: bridge, media3 engine, HTTP, secrets
│  ├─ platform-webos/       [Later] webOS keys and Back, platformBack, device info
│  └─ test-fixtures/        anonymised provider samples with placeholders; never bundled
├─ apps/
│  ├─ web/                  v0.1 composition root + build config (the build served from CT 110)
│  ├─ android/              [AND-02] the Android app: Kotlin shell and Media3 player (ADR-0021)
│  └─ webos/                [Later, or v0.1 per D-9] appinfo.json + packaging
├─ server/
│  ├─ companion/            [v0.2] Node companion API (imports core/sources/xtream, core/search,
│  │                        core/domain/language)
│  └─ relay/                [Later] ffmpeg session manager
├─ infra/                   Caddy config, systemd units, nftables rules, deploy and rollback scripts
├─ tools/                   SEC-08 content-free check, size budgets, lint rules,
│                           gate0-probe/ (hand-written G0a probe, no build step)
└─ docs/
```

### 3.3 Runtime topology and threading (ADR-0008)

| Main thread | Data worker |
|---|---|
| UI, focus and input, router, image pipeline | Every **provider API** request (one global scheduler: at most 4 being answered at a time, §6.2) |
| `PlaybackController` and engines (they need the `<video>` element) | JSON parsing and normalisation (US-55 AC3: anything over 500 KB) |
| `salon-library` DB, `SecretStore`, `salon-diag` DB | `salon-cache` DB: categories with their language tags, lists, details, EPG |
| `CompanionClient` (small JSON calls, v0.2) | Content-language classification; local fallback search (v0.2) |
| Holds only **compact view items** for the open screen | Holds the active `SourceSession` and, since ADR-0020, up to 4 lookup sessions of other saved accounts (credentials in memory, wiped by `closeSession`; the main thread's `SourceSessionPool` opens and closes them by holds) |

- **Why a worker:** a 5,000-item category is 1–2 MB of JSON. Parsing it on the main thread of a Chromium 79 TV breaks the 200 ms task budget. One scheduler in one place also makes the "4 requests at a time" rule trivially global.
- **One data runtime per device profile** (ADR-0008 §5): each capability profile declares `dataRuntime: 'worker' | 'main'`, fixed after G0a. If GA-1 passes on both TVs, every profile uses the worker, and the in-process implementation of the Data API is **only a test transport** (unit tests in Node). A profile whose GA-1 fails uses `'main'`; only then does a parity test come back, for that profile. There is no automatic fallback at start-up.
- **What crosses the boundary:** commands and compact view items (`ItemSummary[]`), never raw provider JSON.
- **Stream URLs:** `resolvePlayback` runs in the worker because the source lives there. It builds the URL from the credentials **without any network call**. The RPC hop costs a few milliseconds, well inside the 300 ms budget.

### 3.4 Interfaces: the extensibility seams

**Written as code since `CORE-01` (2026-12-08).** The contracts in §3.4.1 to §3.4.8, §3.7 and §6.1 live in `packages/core/src/domain`, `ports`, `data/api.ts`, `app/catalogue.ts` and `schemas`, with the store helpers in `ports/store.ts` (re-exported from `@salon/core/app`). The blocks below match those files, with two shortcuts: the code marks every field `readonly` and every array `readonly T[]`, and it keeps the closed lists as `as const` arrays with the type derived from them. A change to either side is a contract PR that changes both; a port change also needs an ADR (AGENTS.md rule 15). **Frozen on 2026-12-08 with the values of decisions-log OD-08** (no G0a device sessions). Values marked "OD-08 default; revisit after the owner's device test" in the code are those starting values; changing one later is profile data (`PLT-03`) where it can be, otherwise a contract PR.

#### 3.4.1 Domain types and identity (`core/domain`)
```ts
type SourceType = 'xtream' | 'm3u' | 'stalker';
type CatalogueKind = 'live' | 'movie' | 'series';
type ItemKind = CatalogueKind | 'episode';
/** Content-language tags of a category (ADR-0019). No tag at all means "not sure". */
type LangTag = 'fr' | 'ar' | 'en' | 'sub' | 'dub-ar' | 'other';

// Brands on a `unique symbol`; built only by the factories in core/domain/ids (sourceKeyOf,
// libraryKeyOf, itemKeyOf, accountIdFromBytes, ...). Read-back values go through parsers that return null.
/** Credential-free, normalised source namespace, e.g. "xtream:http://provider.example:8080". */
type SourceKey = Brand<'SourceKey'>;
/** Library namespace of an account. Equal to its SourceKey at creation (see §5.1). */
type LibraryKey = Brand<'LibraryKey'>;
/** `${libraryKey}|${kind}|${providerId}`. Stable across account replacements on the same host (LIB-05). */
type ItemKey = Brand<'ItemKey'>;
/** 128-bit random hex. The platform draws the bytes with crypto.getRandomValues; the core has no crypto. Survives "replace in place". */
type AccountId = Brand<'AccountId'>;
/** Server-side HMAC of the search index identity, 32 hex characters (v0.2, ADR-0011). */
type IndexId = Brand<'IndexId'>;
/** 128-bit random hex, created on first run (perf log, Later sync). */
type DeviceId = Brand<'DeviceId'>;

type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
interface FieldError { field: string; code: 'required' | 'invalid' | 'too-long' }   // the UI words it (US-02 AC4)

interface Category { kind: CatalogueKind; id: string; name: string; parentId?: string; order: number; adult: boolean;
  langTags: LangTag[];                  // set in the worker by classifyCategory; [] = not sure
  about?: CategoryAbout }               // set with langTags (US-72, ADR-0024 §3); absent: nobody has read it
/** What the name says for Salon's own categories, by our IDs. The shape is domain/salon's own: a row that the
 *  reader gains later is optional, and is no change of this contract. */
interface CategoryAbout { groups: SalonGroup[]; themes: ThemeId[]; years: number[]; countries: CountryId[] }

/** Compact item: everything a grid tile, a channel row or a search result needs. */
interface ItemSummary {
  kind: ItemKind; id: string;
  name: string;            // provider's raw name (NFC)
  title: string;           // clean title (MOV-05); falls back to name
  year?: number; image?: string; rating?: number; addedAt?: number;   // addedAt: epoch ms
  categoryIds: string[]; container?: string; adult?: boolean;
  num?: number; epgChannelId?: string; archiveDays?: number;          // live only
  genre?: string;          // the list's own text, from a server's source only (US-64): no device gets or keeps one
  tmdbId?: number;         // the list's TMDB number, nobody has checked it; a server's source only, as genre (CMP-06)
}
interface Codecs { video?: string; audio?: string; audioChannels?: number }
interface MovieDetail { id: string;
  summary?: ItemSummary;   // the item itself, from the same response: a reloaded detail page shows and plays it (US-27 AC1)
  plot?: string; genre?: string; durationSec?: number; cast?: string;
  director?: string; backdrop?: string; releaseDate?: string; codecs?: Codecs; tags: string[] }
interface Episode { id: string; seriesId: string; season: number; number: number; title?: string;
  container: string; durationSec?: number; plot?: string; image?: string; codecs?: Codecs }
interface SeriesDetail { id: string; summary?: ItemSummary; plot?: string; backdrop?: string;
  seasons: { number: number; name?: string }[]; episodes: Episode[]; fetchedAt: number }
interface Programme { channelId: string; title: string; description?: string; start: number; end: number } // UTC ms

interface AccountStatus {
  state: 'active' | 'expired' | 'banned' | 'disabled' | 'unknown'; rawState?: string;
  expiresAt?: number | null;          // null = no expiry
  isTrial?: boolean; maxConnections?: number;
  activeConnections?: number;         // DIAG-01 shows it, for information only: the app never decides anything from it (OD-08, G0-13)
  allowedFormats?: string[]; createdAt?: number; serverTimezone?: string;
  clockOffsetMs?: number;             // server time minus device time (US-09 AC3)
  message?: string; checkedAt: number;
}
```

Pure rules in `domain` (no I/O, all unit-tested, shared with the server): `cleanTitle(raw, providerYear?)` (in `core/domain/text`, `US-29b`) returning `{ title, year?, tags[], langTags[] }`: `providerYear` is the year of the provider's own field, the one that leaves a title without brackets (OD-19), or, when that field is empty, a year alone after the last dash or pipe (OD-34), `tags` are the quality, version and dubbing tags it took off, as written, and `langTags` the languages named by what it took off, for the item's chips (ADR-0019 §5); it reads raw names only, never a title it gave; `categoryPrefix(name)`; `isAdultCategory(name, keywords)`; `classifyCategory(name, kind, rules)` returning `{ tags, matched }`, `languageChips(tags)` and `isCategoryVisible(category, selection, override, showAdult)` (ADR-0019 §1, §2, §5); `progressState(posSec, durSec)` returning `none | inProgress | watched`; `nextEpisode(detail, progressByKey)`; `continueSeriesAction(...)` (US-34); `formatCountdown(...)` (with the offset); `normaliseText(s)` in `core/domain/text`, the Arabic-aware normaliser that the classifier and `core/search` share (ADR-0019 §7).

`normaliseServerUrl(input)` (ONB-02, §7.5) is not in `domain`: it strips Xtream paths, so it lives in `core/sources/xtream` (`CORE-04a`, #31; BE-2, the `domain` owner, agreed), and `AccountService` imports it from `@salon/core/sources/xtream`.

#### 3.4.2 Source layer (`core/sources`): ADR-0004
```ts
interface SourceCapabilities {
  kinds: readonly CatalogueKind[];
  movieDetail: boolean;                 // get_vod_info
  seriesDetail: boolean;                // get_series_info
  nowNext: 'yes' | 'no' | 'probe';      // Xtream: 'yes', EPG-01 in (OD-08, G0-6); an empty answer shows nothing. No v0.1 source says 'probe'
  fullEpg: 'none' | 'xmltv';
  catchup: boolean;
  accountStatus: boolean;               // user_info
  liveFormats: readonly ('m3u8' | 'ts')[];
  transport: 'browser' | 'native-or-proxy';   // Stalker needs headers a browser can't set
  serverIndexable: boolean;             // the companion can build a search index for it
  maxConnections?: number;
}

interface SourceSecrets { username?: string; password?: string; mac?: string; token?: string }

interface SourceDeps {
  http: HttpTransport;                  // already wrapped by the RequestScheduler
  clock: Clock; log: Logger;
  role: 'device' | 'server';            // listAllItems() throws when role === 'device'
  maxCategoryBytes?: number;            // devices: the profile's limits.maxCategoryBytes (ADR-0004 §7)
}

interface PasteResult<Config> { config?: Partial<Config>; secrets?: SourceSecrets }   // shown for confirmation

interface SourceFactory<Config> {
  readonly type: SourceType;
  parseConfig(input: unknown): Result<Config, FieldError[]>;           // form, import, handoff
  parsePaste?(text: string): PasteResult<Config> | null;               // ONB-03
  sourceKey(config: Config): SourceKey;                                 // never contains credentials (sourceKeyOf)
  create(session: { config: Config; secrets: SourceSecrets }, deps: SourceDeps): SourceProvider;
}

/** Every network call takes it; the adapter copies both into each HttpRequest, so a screen's lane and abort
 *  reach the scheduler. No priority: the call's §6.2 lane. */
interface SourceCallOpts { signal?: AbortSignal; priority?: RequestPriority }

interface SourceProvider {
  readonly type: SourceType;
  readonly sourceKey: SourceKey;
  capabilities(): SourceCapabilities;
  checkAccount(o?: SourceCallOpts): Promise<AccountStatus>;             // never retried. Every method rejects
                                                                        // with an AppFailure (§6.1), never a raw error
  listCategories(kind: CatalogueKind, o?: SourceCallOpts): Promise<Category[]>;
  /** One category. Pages, so paged sources (Stalker) and streamed parsing fit the same shape.
   *  On a device, raises CATEGORY_TOO_LARGE past deps.maxCategoryBytes, before parsing. */
  listItems(kind: CatalogueKind, categoryId: string, o?: SourceCallOpts): AsyncIterable<ItemSummary[]>;
  /** SERVER ONLY (index builds). Throws on devices: no device downloads the unfiltered lists. */
  listAllItems?(kind: CatalogueKind, o?: SourceCallOpts): AsyncIterable<ItemSummary[]>;
  getMovieDetail?(id: string, o?: SourceCallOpts): Promise<MovieDetail>;      // fills summary from the same response
  getSeriesDetail?(id: string, o?: SourceCallOpts): Promise<SeriesDetail>;    // likewise
  getNowNext?(channel: ItemSummary, o?: SourceCallOpts): Promise<Programme[]>;
  /** Builds the ORIGINAL url. Called again on every play, retry and long pause. Never cached. */
  resolvePlayback(target: PlayTarget, prefs: PlaybackPrefs): Promise<PlaybackSource>;
  /** Strings the redactor must mask (username, password, MAC, token). */
  secretsForRedaction(): string[];
}

interface PlayTarget { kind: 'live' | 'movie' | 'episode'; id: string; container?: string }
interface PlaybackPrefs { liveFormat: 'm3u8' | 'ts' }
interface PlaybackSource {
  url: string;                          // ORIGINAL provider URL. The engine follows the 302.
  mode: 'live' | 'vod';
  container: string;                    // 'm3u8' | 'ts' | 'mp4' | 'mkv' | 'avi' | ...
  codecs?: Codecs;                      // from the detail, when the provider fills it (U7)
  headers?: Readonly<Record<string, string>>;   // honoured only by native and relay routes
}

// Transport: browser fetch (v0.1), native HTTP (later APK), companion proxy (Stalker or HTTPS mode, Later; ADR-0018)
type RequestPriority = 'user' | 'visible' | 'background';
interface HttpRequest { url: string; headers?: Record<string, string>; body?: string;
  method?: 'GET' | 'POST' | 'PUT';      // PUT: what a phone sends to a TV's code (ADR-0012 §1)
  timeoutMs: number;                    // the whole exchange, body included
  signal?: AbortSignal; maxBytes?: number;   // maxBytes: counted while reading (the streamed counter), abort past it
  priority?: RequestPriority; retry?: 'default' | 'never';
  endpoint: string;                     // e.g. 'get_vod_streams': for logs only; never a URL
  op: OperationId }                     // what the app is doing: the scheduler's policy row (§6.2, one op per row)
                                        // and the op of the AppError a failure becomes
interface HttpResponse { status: number; finalUrl: string; contentType?: string;
  retryAfterMs?: number;                // Retry-After, when readable: browser fetch sees it only if the provider
                                        // lists it in Access-Control-Expose-Headers (not CORS-safelisted)
  text(): Promise<string> }             // may reject: CATEGORY_TOO_LARGE, or the timeout while reading the body
/** Any HTTP status resolves. Failures reject with an AppFailure for req.op: PROVIDER_UNREACHABLE (timeout, DNS,
 *  refused), DEVICE_OFFLINE, CATEGORY_TOO_LARGE with approxBytes (past maxBytes). An aborted request rejects too;
 *  the caller that aborted checks signal.aborted and ignores it. */
interface HttpTransport { readonly kind: 'fetch' | 'native' | 'companion-proxy';
  readonly canSetRestrictedHeaders: boolean; send(req: HttpRequest): Promise<HttpResponse> }
/** One per data runtime (CORE-06). It IS a transport, so sources can't tell it from the raw one (§6.2). A slot is
 *  held until the body is read or failed; after the last retry it resolves with the last 429 or 5xx response. */
interface RequestScheduler extends HttpTransport {
  stats(): { inFlight: number; queued: Record<RequestPriority, number> };   // Diagnostics, the "at most 4" tests
}
```

**Adapter rules for `XtreamSource`** (US-55 AC6, research §2.7):
- Every ID is stored as a **string**. Numbers are parsed from `number | string | null | ""`. An empty string becomes `undefined`.
- `[]` is accepted wherever an object is expected. `episodes` is accepted as an object or an array. Seasons are built from the keys of `episodes`.
- EPG text is decoded from base64 to bytes and then to UTF-8 with `TextDecoder`. The raw text is kept if decoding fails or produces mostly control characters. Only the `*_timestamp` fields are used for times.
- Duplicate fields are merged in a fixed order (`releaseDate`/`release_date`, `plot`/`description`, `cast`/`actors`, …).
- An HTML page or a body that isn't JSON raises the typed error `NOT_XTREAM`. A broken item is skipped and counted (`DATA_PARTIAL` in the log). It never breaks a list.
- `direct_source` and any field outside the domain model are **dropped**. An image URL that contains the account's username or password is dropped too.
- Image URLs are accepted only with the `http:` or `https:` scheme.
- `ItemSummary.name` is the provider's raw name, always. For films and series, `title` is `cleanTitle` of the provider's own `title` field, else of the name, and `year` is the provider's, else the one the cleaning took off (on the film page, after `info`'s release date); `MovieDetail.tags` come from the raw name (`US-29b`). A channel's `title` is its name without the marks around it (`channelTitleOf`, `CHORE-NAMES-20`); everything else stays: `HD` and `FHD` tell two copies apart. `isHeading(name)` says that a channel is a heading its provider sells as one (`##### SPORT #####`): CH+ and CH− pass over it.
- **Huge categories** (ADR-0004 §7): on a device, `listItems` sends its request with `maxBytes = deps.maxCategoryBytes`. When the transport aborts past the limit, it rejects with `CATEGORY_TOO_LARGE` and the approximate size (`approxBytes`), `listItems` passes it on, and the repository stores an oversize marker, so the next visit shows the message without downloading again. From v0.2 (`CMP-05`) the repository then reads the category from the account's index on the companion (`listRefused`, `core/data/index-pages.ts`; ADR-0011 §7): right after the refusal, and on each visit while the marker lasts, without asking the provider. It asks for all pages at once, up to `maxCategoryBytes` / 340 titles, so sorting, the language filter and the focus work as in any category and no screen changes. Without an index, or above that bound, the message stays. The main thread tells the worker where the index is (`Account.indexRef`) with a message of its own before each `items` call.

#### 3.4.3 Data layer (`core/data`): ADR-0007
The Data API types (`core/data/api.ts`) are a TL contract inside L2's folder. Every rejection across it is an `AppFailure`, serialised by `core/rpc` (`CORE-02`). An aborted call rejects at once on the calling side with `AppFailure(UNKNOWN, op)` and tells the worker to abort; there is no `ABORTED` code. Callers check `signal.aborted` before treating a rejection as an error, and CORE-02 never logs or counts it. The worker forwards its log entries on CORE-02's own event channel, redacted with the secrets it holds; the main thread redacts again. **`ui` and features never import `core/data`** (rule 3; depcruise `ui-uses-services-only`): screen models use `CatalogueService` (§3.4.4), and `@salon/core/app` re-exports the view types `Cached`, `LoadOpts`, `CacheRef` and `Revalidated`.

**The RPC's method table** (`CORE-02`, TL, #32). Both ends share one table. A row's op names only the `UNKNOWN` failure of an aborted, lost or unknown call: `openSession` → `start`; `closeSession` → `switch-account`; `checkDraft` and `checkAccount` → `check-account`; `resolvePlayback` → `play`; `categories` → `load-categories`; `items` → `load-category`; `movieDetail` and `seriesDetail` → `load-detail`; `nowNext` → `load-epg`; `clear` → `clear-cache`. Arguments and results are typed by the table, not schema-checked: both ends come from one build and the port is our own worker. Only the envelopes are checked.
```ts
interface Cached<T> { data: T; fetchedAt: number; stale: boolean; origin: 'cache' | 'network' }
interface LoadOpts { priority?: RequestPriority; signal?: AbortSignal; forceRefresh?: boolean;
  answerWithinMs?: number }              // asked once, from the sending to the headers; nothing refreshed behind (CORE-21b)

/** What a revalidation event is about, so a screen model can tell whether it concerns the list it shows. */
type CacheRef =
  | { store: 'categories'; kind: CatalogueKind }
  | { store: 'items'; kind: CatalogueKind; categoryId: string }
  | { store: 'movie-detail'; id: string }
  | { store: 'series-detail'; id: string };
interface Revalidated { ref: CacheRef; changed: boolean }   // only changed: true swaps the list (§3.5)

/** Lives in the data runtime (the worker, or the main thread on a 'main' profile). One instance per open account session. */
interface CatalogueRepository {
  categories(kind: CatalogueKind, o?: LoadOpts): Promise<Cached<Category[]>>;        // TTL 6 h
  items(kind: CatalogueKind, categoryId: string, o?: LoadOpts): Promise<Cached<ItemSummary[]>>; // TTL 12 h;
                                                      // CATEGORY_TOO_LARGE past the byte limit, then an oversize marker
  movieDetail(id: string, o?: LoadOpts): Promise<Cached<MovieDetail>>;               // TTL 24 h
  seriesDetail(id: string, o?: LoadOpts & { maxAgeMs?: number }): Promise<Cached<SeriesDetail>>;
  nowNext(channels: ItemSummary[], o?: { signal?: AbortSignal }): Promise<ReadonlyMap<string, Programme[]>>;
                                                      // by ItemSummary.id; 5 min, max 2 at a time, visible lane;
                                                      // a row that scrolled away aborts its request
  searchCached?(q: SearchRequest, o?: { signal?: AbortSignal }): Promise<SearchResults>; // fallback, v0.2 (US-37 AC5)
  onRevalidated(cb: (e: Revalidated) => void): Unsubscribe;
  clear(scope: 'account' | 'all'): Promise<void>;
}

interface OpenSessionRequest { accountId: AccountId; libraryKey: LibraryKey; sourceType: SourceType;
  config: unknown; secrets: SourceSecrets }               // secrets: data-runtime memory only (ADR-0008 §4)

/** Main-thread facade over the data runtime (§3.3; the in-process transport in unit tests). */
interface DataClient {
  openSession(s: OpenSessionRequest): Promise<SourceCapabilities>;   // for FeatureModule.requires.source
  closeSession(accountId: AccountId): Promise<void>;        // wipes credentials from worker memory
  checkDraft(sourceType: SourceType, config: unknown, secrets: SourceSecrets,
             signal?: AbortSignal): Promise<AccountStatus>;   // 10 s, never retried, nothing stored
  checkAccount(accountId: AccountId, signal?: AbortSignal): Promise<AccountStatus>;   // not throttled here: SessionService
                                                          // applies the 30 s rule and the 'play-refused' bypass (§2.3, §6.3)
  catalogue(accountId: AccountId): CatalogueRepository;    // RPC proxy
  resolvePlayback(accountId: AccountId, t: PlayTarget, p: PlaybackPrefs): Promise<PlaybackSource>;
}

/** Main thread, salon-library DB. Everything is keyed by LibraryKey, never by username. */
interface LibraryRepository {
  favourites(lk: LibraryKey, kind?: ItemKind): Promise<Favourite[]>;
  setFavourite(snapshot: LibrarySnapshot, on: boolean): Promise<void>;
  progress(lk: LibraryKey, o?: { inProgressOnly?: boolean; limit?: number }): Promise<Progress[]>;
  saveProgress(p: ProgressInput): Promise<void>;          // writes at once; LibraryService paces the calls (§4.6)
  removeProgress(itemKey: ItemKey): Promise<void>;        // a tombstone (US-40 AC4)
  clearProgress(lk: LibraryKey): Promise<void>;           // US-53 "Clear watch progress"
  itemPrefs(itemKey: ItemKey): Promise<ItemPrefs | undefined>;   // per-item track choices (US-44 AC1, AC2)
  setItemPrefs(p: ItemPrefs): Promise<void>;
  categoryPrefs(lk: LibraryKey, kind: CatalogueKind): Promise<CategoryPref[]>;
  setCategoryPref(p: CategoryPref): Promise<void>;
  sourcePrefs(lk: LibraryKey): Promise<SourcePrefs | undefined>;   // undefined: a new libraryKey has none yet
  setSourcePrefs(p: SourcePrefs): Promise<void>;          // includes contentLanguages (ADR-0019 §3)
  // Export and import (US-41, §5.4) needed no method here: they read and write through L3's own
  // LibraryStore.runImport, one transaction over every store (core/app/library).
  // No sync methods (ADR-0007 §5): every record carries updatedAt and a deletedAt tombstone,
  // so Later sync needs no data migration. changesSince/applyRemote are written with sync itself.
}
```

#### 3.4.4 App services and state (`core/app`)
```ts
// In core/ports (store.ts), with the helpers writable() and derived() (re-exported from @salon/core/app),
// because ports and packages/focus use them and focus may import ports only.
// subscribe() doesn't call the listener at once; a listener runs only when the value changed.
// A derived store's get() recomputes when a source value changed, so it is never stale, even in a
// source listener that runs first.
type Unsubscribe = () => void;                // calling it twice does nothing; it takes effect at once (a listener
                                              // removed during a notification isn't called later in it)
interface ReadableStore<T> { get(): T; subscribe(listener: (v: T) => void): Unsubscribe }

/** core/app/catalogue.ts (a TL contract in L3's folder; built by CORE-10, before WSK-01). Screen models' only way
 *  to the catalogue: the active account's repository, following SessionService.active (in WSK-01, the root's own
 *  store), so its listeners move with an account switch (US-07 AC2). With no active account a call rejects with
 *  AppFailure(UNKNOWN, op). clear() stays with the services that own it; the v0.2 fallback search with SearchService. */
type CatalogueService = Pick<CatalogueRepository,
  'categories' | 'items' | 'movieDetail' | 'seriesDetail' | 'nowNext' | 'onRevalidated'>;

interface SessionService {
  readonly accounts: ReadableStore<AccountView[]>;          // no secrets in view models
  readonly active: ReadableStore<ActiveSession | null>;     // id, libraryKey, status, countdown
  activate(id: AccountId): Promise<void>;                   // stops playback first (US-07 AC2)
  refreshStatus(id: AccountId, why: 'start' | 'timer' | 'play-refused' | 'user'): Promise<AccountStatus>;
}
interface AccountService {
  validate(draft: AccountDraft): Promise<AccountStatus>;    // ONB-06
  save(draft: AccountDraft, status: AccountStatus, nickname: string): Promise<AccountId>;
  replace(id: AccountId, draft: AccountDraft, o: { keepLibrary: boolean }): Promise<void>; // ACC-03
  rename(id: AccountId, nickname: string): Promise<void>;
  remove(id: AccountId): Promise<void>;                     // keeps the library (US-06 AC3)
  parsePaste(text: string): PasteResult;                    // asks each registered SourceFactory
}
/** Content languages (ADR-0019). Library scope: keyed by the active libraryKey. */
interface ContentLanguageSelection { fr: boolean; ar: boolean; en: boolean; sub: boolean }  // sourcePrefs.contentLanguages
interface ContentLanguageService {
  readonly selection: ReadableStore<ContentLanguageSelection | null>;  // null = first-run step not done on this host
  setSelection(s: ContentLanguageSelection): Promise<void>;
  setOverride(kind: CatalogueKind, cat: Category, v: 'show' | 'hide' | null): Promise<void>;  // null = automatic
  /** The one visibility rule: adult > user override > untagged shown ("not sure") > selection. */
  isVisible(kind: CatalogueKind, cat: Category): boolean;
  review(kind: CatalogueKind): Promise<{ shown: Category[]; hidden: Category[]; notSure: Category[] }>;
  resetToAutomatic(): Promise<void>;                        // drops this host's overrides
}
/** v0.2, core/app/search (L3's own, not a contract; DESIGN.md there). One account, or all of them. */
interface SearchService { open(again?: SearchView): SearchVisit; dispose(): void }   // Search opens (or Back returns to it)
interface SearchVisit {
  readonly view: ReadableStore<SearchView>;                 // the cards, the text they answer, still busy or not
  readonly line: ReadableStore<ScopeLine | null>;           // the status line, one for all the accounts (05 §4.10)
  type(text: string): void;                                 // each change; asked 300 ms after the last one
  submit(): void;                                           // the keyboard's Search key: asks now
  hold(kind: CatalogueKind, count: number): void;           // the first cards keep their places from now on
  close(): void;
}
type SearchCard = TitleCard;   // { key, sources }: a card of Movies and Series (CORE-20), or a row of grouped Live TV; ≤ 50 of a kind
interface DomainEvents {   // typed emitter for cross-cutting listeners (diagnostics, Later sync)
  on<E extends keyof EventMap>(e: E, cb: (p: EventMap[E]) => void): Unsubscribe;
}
type EventMap = { accountSwitched: { from?: AccountId; to: AccountId };
  playbackStarted: PlayInfo; playbackEnded: PlayInfo & { reason: ReleaseReason };
  libraryChanged: { store: string; key: string }; error: AppError };
```

**Several accounts together** ([ADR-0020](adr/0020-several-accounts-together.md) §1, §4, §9–§12; L3's own services in `core/app/sources` and `core/app/library`, not contracts; the code is the reference, this is the shape):

```ts
interface SourceSessionPool {                // §1: the worker's sessions, opened and closed by holds
  hold(id: AccountId, purpose: 'active' | 'play' | 'lookup' | 'maintenance', op: OperationId): Promise<SessionHold>;
  readonly open: ReadableStore<readonly AccountId[]>;
  drop(id: AccountId): Promise<void>;        // removed or replaced
}
interface AccountCatalogues {                // §12.1 (CORE-19e)
  of(id: AccountId): CatalogueService;       // the account in use: CatalogueService itself;
}                                            // another: DataClient.catalogue(id), each call under a lookup hold
interface AccountsView {                     // §9 (CORE-19e)
  readonly view: ReadableStore<'all' | 'one'>;            // Setting accounts.view, 'all' by default
  readonly takingPart: ReadableStore<readonly AccountId[]>; // §1.5: saved, not out, the account in use first
  setView(v: 'all' | 'one'): Promise<void>;
}
interface GroupedTitles {                    // §11 (CORE-19f): one for 'movie', one for 'series'
  rail(o?: GroupedLoadOpts<GroupedRail>): Promise<GroupedRail>;     // category lists only
  shown(group: CategoryGroup): CategoryGroupMember;       // the one chosen, else the account in use's, else the first
  choose(group: CategoryGroup, accountId: AccountId, categoryId: string): CategoryGroupMember;  // kept in memory
  sources(group: CategoryGroup): readonly CategorySource[];         // the From: switch shows from two on
  categories(accountId: AccountId): readonly Category[];  // as the rail last read them, hidden ones too: a film's language chips
  items(member: CategoryGroupMember, o?: LoadOpts): Promise<readonly ItemSummary[]>;  // one category, one account
  favourites(): Promise<readonly AccountItem[]>;          // every library's, by date added, not merged
}                                            // and hide, onChanged, dispose, as GroupedLive has them
/** A library record and the account its card opens or plays from (§10.4). */
type OnAccount<T extends LibrarySnapshot> = T & { accountId: AccountId };
interface AccountsLibrary {                  // §10 (CORE-11c): LibraryService's names and shapes, across libraries
  readonly continueWatching: ReadableStore<readonly OnAccount<Progress>[]>;  // newest first, 20 in all
  readonly lastEpisodes: ReadableStore<readonly OnAccount<Progress>[]>;      // Up next's: per series, watched or not
  readonly favourites: Record<'movie' | 'series', ReadableStore<readonly OnAccount<Favourite>[]>>;
  readonly progress: ReadableStore<readonly OnAccount<Progress>[]>;          // every record, watched too (CORE-20)
  readonly saved: AccountsRecords & { ready(): Promise<void> };              // progress and favourites of every saved account (CORE-20)
  readonly whole: ReadableStore<readonly WholeLibrary[]>;                    // each library with what its choices hide, for no row (CORE-20)
  readonly lastChannel: ReadableStore<OnAccount<LastChannel> | null>;        // CORE-11e: null when not shown here
  readonly badges: ReadableStore<BadgeIndex>;             // each item's from its own library
  of(libraryKey: LibraryKey): OneLibrary;    // one library whole, whatever the view
}                                            // and state, ready, progressOf, dispose
interface LibraryStore extends LibraryRepository {        // what createLibraryRepository returns (L3's own)
  /** Each favourite or position once it is stored, whoever wrote it; a removed one with its deletedAt. */
  onStored(listener: (stored: StoredRecords) => void): Unsubscribe;
}                                            // and pruneTombstones, run once at the start
```
- **`SessionService` runs on the pool:** `activate` moves the `active` hold (§4.9); `refreshStatus(id, 'play-refused')` checks any account, through `checkDraft` for one that isn't active (§6.3).
- **`CatalogueService` (frozen) still follows only the account in use;** screens that show another account read `AccountCatalogues.of(id)`. `SourceFinder`, `GroupedLive` and `PlayHolds` are listed in §2.3.
- **`LibraryService` holds one library,** that of the account in use. **`AccountsLibrary` reads the others** (`CORE-11c`, ADR-0020 §10): each distinct `libraryKey` once and whole, from the first use of a row on, with one badge index per library; it writes through the app's `LibraryService`, to the record's own library. What the player or grouped Live TV stores in a library it keeps (the position of another account's film, a channel's star) reaches it through `LibraryStore.onStored`; the frozen `LibraryRepository` doesn't change. With one saved account, or one chosen, its rows are the `LibraryService`'s and nothing more is read. `saved` also reads the libraries of the accounts that have ended, for a card that is opened, starred or removed (`CORE-20`); no row shows them. `whole` gives, under All accounts, every record of those libraries, the hidden ones too: what says that a title is adult (ADR-0020 §10.3), and what is taken off or cleared by title. A library's "Clear watch progress" goes to the repository by itself: it names no record.
- **`GroupedTitles` and `GroupedLive` share one module,** `grouped-lists.ts` (internal): the rail, one member's items, hiding, the favourites of each library and `onChanged`. Live TV reads every member of an entry, because its rows merge them; films and series read the one shown, until the screens use `TitleCards`, which reads them all through the same `items` (`CORE-20`, `US-71`; `core/app/sources/cards`).

#### 3.4.5 Playback (`core/app/playback` and `platform-*`): ADR-0005
> **Several accounts ([ADR-0020](adr/0020-several-accounts-together.md) §3, §6):** the contract PR `CORE-01b` (#23) added `PlayOrigin`, `PlayContext.origin` (the item first chosen, when a copy from another account plays) and `ZapEntry.accountId` (a zap list that crosses accounts); the block below carries them. The other-sources policy (`core/app/playback/other-sources.ts`), its `refuse(ctx)` hook in `PlaybackControllerDeps` and the now/next lookup by account are L7's, not contracts.

```ts
type ReleaseReason = 'zap' | 'back' | 'hidden' | 'idle-timeout' | 'account-switch' | 'ended' | 'error'
  | 'external'                          // the stream went to another app (PLY-13)
  | 'handoff';                          // the phone-to-TV handoff (v0.2)
type PlaybackState =
  | { s: 'idle' }
  | { s: 'starting'; ctx: PlayContext; route: PlaybackRoute; since: number }
  | { s: 'playing'; ctx: PlayContext; route: PlaybackRoute;
      paused: boolean;                  // mirrors the engine's pause/playing events: a platform pause counts
      muted: boolean }                  // "Press OK for sound" until unmute() (US-20b)
  | { s: 'recovering'; ctx: PlayContext; attempt: 1 | 2 | 3 }
  | { s: 'releasing'; reason: ReleaseReason }
  | { s: 'failed'; ctx: PlayContext; error: AppError;
      external: ExternalKind[] };       // the external kinds left in the route list (US-43 AC3); [] = none

/** One channel of a zap list: what the banner (≤ 100 ms) and the next PlayContext need, with no lookup. */
interface ZapEntry { itemKey: ItemKey; item: ItemSummary;
  langHint?: LangTag[];                 // per entry: Favourites mix categories
  accountId?: AccountId }               // grouped Live TV (ADR-0020 §4); absent = the list's: ctx.origin?.accountId ?? ctx.accountId
interface PlayContext {
  accountId: AccountId; item: ItemSummary; itemKey: ItemKey;
  zapList?: { listId: string; entries: ZapEntry[]; index: number };   // category or Favourites: the screen's own array
  seriesId?: string; startAtSec?: number;
  langHint?: LangTag[];                 // the item's category tags: the hint when tracks carry no language
  origin?: PlayOrigin;                  // set when another saved account's copy plays (ADR-0020 §3, §6). The fields above are
                                        // the copy's (resolve, lease, classifier, PlayInfo, banner, track hints); zapList stays
                                        // the origin's. The library writes under origin.itemKey with the origin's snapshot, and
                                        // the next episode follows origin.seriesId. No busy retry: the next source is the retry.
                                        // A zap builds its context with no origin, from the entry's account; previous channel
                                        // keeps a copy's context whole, origin included (ADR-0020 §3.9)
}
/** The item the person chose, when another saved account's copy of it plays instead (ADR-0020 §3). */
interface PlayOrigin { accountId: AccountId; itemKey: ItemKey; item: ItemSummary;
  seriesId?: string;                    // an episode's series in the origin's account (progress, next episode); never the copy's
  langHint?: LangTag[] }                // the origin's category tags: the progress record's snapshot

/** The track menus' read side (US-44 AC1–AC3, AC7; UX §4.18). Both lists are empty while nothing plays. */
interface PlaybackTrack extends Track { trackLang?: TrackLang }   // normalised by the ADR-0019 §6 table
type TrackChooser = 'auto' | 'user' | 'engine';   // preferences or the category hint / picked by hand or remembered / engine default
interface PlaybackTracks { audio: PlaybackTrack[]; text: PlaybackTrack[];   // empty: the menu is hidden (AC3)
  audioId: string | null; textId: string | null;   // textId null = subtitles off
  audioBy: TrackChooser; textBy: TrackChooser }
interface StillWatching { deadline: number }       // Clock.monotonic() at which playback stops: 60 s after it opened

/** copy-link (desktop, US-45 AC3) comes back as a PlaybackSource, so salon/no-raw-stream-url-log still guards it;
 *  the UI shows it in a selectable field while open, never stores or logs it. 'unknown': the VLC hint after 2 s. */
type ExternalOutcome = { result: 'opened' | 'unknown' | 'failed' } | { result: 'show-link'; source: PlaybackSource };

interface PlaybackController {
  readonly state: ReadableStore<PlaybackState>;
  readonly position: ReadableStore<{ current: number; duration?: number }>;   // updated at most 4 times a second
  readonly banner: ReadableStore<ChannelBanner | null>;                        // updates within 100 ms of a zap
  readonly tracks: ReadableStore<PlaybackTracks>;
  readonly stillWatching: ReadableStore<StillWatching | null>;   // the controller owns the idle timeouts (ADR-0005 §1):
                                        // 4 h of live with no input opens it; at deadline it stops ('idle-timeout')
  /** In-app routes only (direct, relay): another app is offered, never opened by itself. Settles when the state leaves
   *  'starting', or when a newer play, zap or stop replaces it; never rejects (a failure is the 'failed' state). */
  play(ctx: PlayContext): Promise<void>;
  zap(step: 1 | -1): void;              // banner now; tune after the settle delay (A1)
  previousChannel(): void;              // LIVE-05; keeps the previous context whole
  togglePause(): void; unmute(): void; seekBy(deltaSec: number): void; seekTo(sec: number): void;
  selectAudio(id: string): void; selectText(id: string | null): void;
  confirmStillWatching(): void;         // the 4-hour count starts again
  externalOptions(ctx: PlayContext): ExternalKind[];   // from ExternalPlayerPort.options; no URL needed (detail page)
  /** PLY-13: releases first ('external'), resolves the URL for ctx (a detail page's item; absent = the item playing),
   *  then hands it to the other app, or to the UI for copy-link. */
  openExternally(option: ExternalOption, ctx?: PlayContext): Promise<ExternalOutcome>;
  stop(reason: ReleaseReason): Promise<void>;              // resolves only after the source is detached
}
type ExternalOption = ExternalKind;
interface ChannelBanner { itemKey: ItemKey; num?: number; title: string; image?: string; nowNext?: Programme[] }
interface PlayInfo { accountId: AccountId; itemKey: ItemKey; kind: ItemKind }   // DomainEvents, perf log: never a URL

/** The connection lease (ADR-0005 §1; AGENTS.md rule 4): one per app, owned by the PlaybackController. */
interface LeaseHolder { itemKey: ItemKey; via: PlaybackRoute['via']; engine?: EngineId }
interface LeaseGrant {
  readonly holder: LeaseHolder;
  release(reason: ReleaseReason): Promise<void>;           // runs the holder's detach once, then frees the lease
}
interface StreamLease {
  readonly holder: ReadableStore<LeaseHolder | null>;
  /** Releases the current holder first (its detach, normally the engine's release()) and resolves only after
   *  that has resolved, so two stream requests never overlap (US-20 AC4). An external holder (VLC) releases at
   *  once. Rejects if signal aborts first (a newer zap); the lease is then not granted. */
  acquire(holder: LeaseHolder, detach: () => Promise<void>, signal: AbortSignal): Promise<LeaseGrant>;
}

type EngineId = 'html5' | 'hlsjs' | 'mpegts' | 'media3';
type RouteConfidence = 'verified' | 'expected' | 'unknown';
/** A union, so a direct route always names its engine and an external one its kind. */
type PlaybackRoute =
  | { via: 'direct'; engine: EngineId; confidence: RouteConfidence; badge?: BadgeCode }
  | { via: 'relay'; engine?: EngineId; confidence: RouteConfidence; badge?: BadgeCode }   // Later
  | { via: 'external'; external: ExternalKind; confidence: RouteConfidence; badge?: BadgeCode };

interface RouteSelector {
  /** Ordered: try the first; on a format or CORS error, try the next one once (US-43 AC3). */
  routes(src: PlaybackSource, profile: CapabilityProfile, server: ServerCapabilities | null): PlaybackRoute[];
  badge(item: ItemSummary, detail?: MovieDetail): BadgeCode | null;          // MOV-04, never blocking
  rememberFailure(src: PlaybackSource, engine: EngineId): Promise<void>;     // US-28 AC3: a CapabilityMemo, never the URL
}

interface PlayerEngineFactory {
  readonly id: EngineId;
  /** underlay: the Android app's player, under a transparent page (ADR-0021 §4); native-fullscreen: in its own Activity. */
  readonly presentation: 'embedded' | 'underlay' | 'native-fullscreen';
  isAvailable(device: DeviceInfo): boolean;
  create(host: VideoHost): Promise<PlayerEngine>;           // lazy: dynamic import of hls.js and friends
}
/** Opaque to the core (no DOM): on the web, the one reused <video> element; for an underlay, a rectangle of the page. */
interface VideoHost { readonly [videoHost]: true }
interface EngineTracks { audio: Track[]; text: Track[] }
interface EngineEvents {
  pause: undefined;                     // paused by the controller or the platform (media keys, Control Center, a headset)
  playing: undefined;                   // frames are moving: after a load, a stall or a pause (ends a stall timer)
  stall: undefined; error: EngineError; ended: undefined;
  tracks: EngineTracks;                 // also fired when live HLS adds tracks late (ADR-0019 §6)
  timeupdate: number }                  // seconds
interface PlayerEngine {
  /** Starts playback and resolves on the first rendered frame. Rejects with an EngineFailure (an Error carrying the
   *  EngineError); 'blocked' when the platform wants a user gesture, and the controller retries muted. */
  load(src: PlaybackSource, o: { startAtSec?: number; muted?: boolean;
    paused?: boolean;                   // open without playing (AM-85); an engine that can't plays, and the controller pauses it
    signal: AbortSignal }): Promise<void>;
  play(): Promise<void>;                // resumes after pause()
  pause(): void; paused(): boolean; setMuted(muted: boolean): void; seek(sec: number): void;
  position(): number; duration(): number | undefined;
  tracks(): EngineTracks;
  selectAudio(id: string): void; selectText(id: string | null): void;
  /** Stop, abort every load, detach the source. Resolves when no further stream request can happen. */
  release(): Promise<void>;
  on<E extends keyof EngineEvents>(e: E, cb: (p: EngineEvents[E]) => void): Unsubscribe;
}
interface EngineError { kind: 'format' | 'decode' | 'network' | 'http' | 'cors' | 'aborted' | 'timeout'
    | 'blocked';                        // play() refused without a user gesture (NotAllowedError)
  httpStatus?: number; mediaErrorCode?: number }
class EngineFailure extends Error { readonly error: EngineError }
interface Track { id: string; kind: 'audio' | 'text'; lang?: string; label?: string; isDefault?: boolean }

/** Device setting playback.trackPrefs (ADR-0019 §6). Applied after load, on every 'tracks' event, per engine.
 *  In core/domain (language-prefs.ts) with DEFAULT_TRACK_PREFERENCES, because storage and the UI share it. */
type TrackLang = 'fr' | 'ar' | 'en';
interface TrackPreferences {
  audio: TrackLang[];                   // default ['fr', 'ar', 'en']
  subtitles: TrackLang[];               // default ['ar', 'fr', 'en']; used when the audio is another language
  autoSubtitles: boolean;               // default true
}
```

#### 3.4.6 Input and focus (`packages/focus`): ADR-0006
`InputAction`, `KeyMapProfile`, `InputEvent` and `InputSource` are in `core/ports` (input.ts), because `Platform` names them and focus may import ports only. `FocusNodeSpec` and `FocusEngine` are FE-1's, in `packages/focus` (`US-11a` design PR).
```ts
type InputAction = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'menu'
  | 'playPause' | 'play' | 'pause' | 'stop' | 'fastForward' | 'rewind'
  | 'channelUp' | 'channelDown' | 'red' | 'green' | 'yellow' | 'blue'
  | 'digit0' | 'digit1' | 'digit2' | 'digit3' | 'digit4' | 'digit5' | 'digit6' | 'digit7' | 'digit8' | 'digit9';

type BackDelivery = 'popstate' | 'keydown' | 'native-event';   // a history step, a key mapped to 'back', an app's bridge
/** Where a profile takes Back from: one or more ways, each once. A way not listed never gives 'back'. One press is
 *  one 'back': the input source emits on the first delivery and absorbs the same press on another way (05 §6.1),
 *  pairing them by press, not by a fixed window: after a key-delivered 'back' it absorbs the first popstate until
 *  the next key press or a generous timeout, so a slow TV can't make one press two. */
type BackDeliveries = readonly [BackDelivery, ...BackDelivery[]];
/** DATA, one per platform profile (PLT-03). */
interface KeyMapProfile {
  id: string;                                   // 'lg-webos-browser', 'android-launcher', 'desktop-chromium', ...
  match: { family: DeviceInfo['family']; minEngine?: number; maxEngine?: number };   // as CapabilityProfile.match
  keys: Record<string, InputAction>;            // by KeyboardEvent.key; if that misses, "kc:<keyCode>" (e.g. "kc:461");
                                                // '' and 'Unidentified' are never keys of the map
  backDelivery: BackDeliveries;                 // OD-08 default ['popstate', 'keydown']: the trap plus kc:461 / Escape
}
interface KeyMapTable { dataVersion: number; profiles: KeyMapProfile[] }   // dataVersion shown in Diagnostics
interface InputEvent { action: InputAction; phase: 'down' | 'repeat' | 'up'; heldMs: number; at: number;
  source: 'keys' | 'pointer' | 'touch'; raw?: { key: string; code: string; keyCode: number } }
/** Owns the history trap (ADR-0006 §4): it pushes and re-arms it; the router only calls replaceState and never
 *  listens to popstate or hashchange; "Leave Salon?" leaves through Platform.exit(). A consumed event has its
 *  platform default prevented. A 'back' from popstate or the launcher arrives as one 'down' with no 'up'. */
interface InputSource {
  subscribe(cb: (e: InputEvent) => boolean | void): Unsubscribe;   // return true = consumed
  readonly mode: ReadableStore<'keys' | 'pointer' | 'touch'>;      // Magic Remote switches modes
}

type LogicalDir = 'up' | 'down' | 'prev' | 'next';    // left/right map to prev/next by writing direction
interface FocusNodeSpec {
  id: string; parent?: string;
  type: 'item' | 'row' | 'column' | 'grid' | 'zone' | 'trap';   // trap = modal dialog (US-11 AC3)
  count?: number; columns?: number;               // index-based rows, lists and grids (virtualised)
  layout?: 'index' | 'free';                      // 'free' only for small zones (≤ ~30 elements): rects measured once per layout
  rememberLast?: boolean;                         // a zone restores its last focused child
  next?: Partial<Record<LogicalDir, string>>;     // explicit links between zones
  onBack?: () => boolean;                         // e.g. a grid jumps to the top first (US-14 AC3)
}
interface FocusEngine {
  register(spec: FocusNodeSpec, element?: (index?: number) => HTMLElement | null): Unregister;
  focus(id: string, o?: { index?: number; source?: 'keys' | 'pointer' | 'restore' }): void;
  handle(e: InputEvent): boolean;
  relayout(zoneId: string): void;                 // re-measure a free zone: mount, resize, UI mode, locale, direction
  readonly focused: ReadableStore<{ id: string; index?: number }>;
  snapshot(): FocusSnapshot; restore(s: FocusSnapshot): void;   // stored per navigation entry
}
```

#### 3.4.7 Platform services (`core/ports`)
```ts
interface Platform {                          // assembled by each composition root
  id: 'web' | 'android-launcher' | 'android-apk' | 'webos-app';
  device: DeviceInfo;
  keyMap: KeyMapProfile;                      // chosen from data by DeviceInfo.family
  input: InputSource;
  lifecycle: Lifecycle;
  storage: StorageFactory;
  secrets: SecretStore;
  engines: PlayerEngineFactory[];
  external: ExternalPlayerPort;
  http: HttpTransport;                        // the transport sources use
  companionBaseUrl(): string | null;          // web: same-origin '/api/v1' (404 in v0.1); Android app: from settings, or null
  exit?(): void;                              // after "Leave Salon?": web steps back past the trap; the launcher
}                                             // SalonHost.exit(); webOS app platformBack

interface DeviceInfo {
  family: 'lg-webos-browser' | 'lg-webos-app' | 'android-tv-browser' | 'android-launcher'
        | 'android-browser'                                 // an Android phone or tablet (OD-13)
        | 'android-app-tv' | 'android-app-touch'            // the Android app: it says which (hello.ok), no user agent does
        | 'ios-safari' | 'ios-standalone' | 'desktop-chromium' | 'desktop-firefox' | 'desktop-safari';
  engine: { name: 'chromium' | 'webkit' | 'gecko'; major: number };
  uiModeHint: 'tv' | 'touch' | 'desktop';     // NAV-13; overridden by ?ui= and Settings
  screen: { w: number; h: number; dpr: number };
  secureContext: boolean; userAgent: string;
  canPlayType(mime: string): '' | 'maybe' | 'probably';
}
interface Lifecycle { on(e: 'hidden' | 'visible' | 'frozen' | 'resumed', cb: () => void): Unsubscribe;
  readonly online: ReadableStore<boolean> }   // navigator.onLine and its events: connectivity, DEVICE_OFFLINE, §6.3

type DbName = 'salon-library' | 'salon-cache' | 'salon-diag';
interface StorageFactory {
  open(name: DbName, version: number, upgrade: UpgradeFn): Promise<Db>;
}
// The core has no DOM lib, so keys and ranges are plain data; the idb adapter (CORE-07a) turns them
// into IDBValidKey and IDBKeyRange.
type DbKey = string | number | DbKey[];        // compound keys are arrays; a missing part is stored as ''
type DbRange = { only: DbKey } | { lower?: DbKey; upper?: DbKey; lowerOpen?: boolean; upperOpen?: boolean };
interface DbQuery { index?: string; range?: DbRange; limit?: number; reverse?: boolean }
/** Calls inside one transaction. Code inside Db.tx awaits only DbTx calls: no network, timer or message. */
interface DbTx {
  get<T>(store: string, key: DbKey): Promise<T | undefined>;
  put<T>(store: string, value: T): Promise<void>;
  delete(store: string, key: DbKey): Promise<void>;
  query<T>(store: string, q?: DbQuery): Promise<T[]>;
  clear(store: string): Promise<void>;          // "Clear cache", SecretStore.clear()
}
/** A small promise wrapper over one open IndexedDB database. Its own calls run one transaction each.
 *  A write past the quota rejects with STORAGE_FULL (§6.5). */
interface Db extends DbTx {
  tx<R>(stores: string[], mode: 'readonly' | 'readwrite', fn: (t: DbTx) => Promise<R>): Promise<R>;   // all or nothing
  close(): void;
}
/** Schema changes, only inside the version-change transaction. */
interface DbSchema { readonly storeNames: string[];
  createStore(name: string, spec: { keyPath: string | string[]; autoIncrement?: boolean }): void;
  deleteStore(name: string): void;
  createIndex(store: string, name: string, spec: { keyPath: string | string[]; unique?: boolean; multiEntry?: boolean }): void;
  deleteIndex(store: string, name: string): void }
/** onupgradeneeded: schema changes plus the ordered migrations (§5.7). */
type UpgradeFn = (tx: DbTx & DbSchema, oldVersion: number, newVersion: number) => Promise<void>;
interface SecretStore {
  readonly protection: 'origin-storage' | 'os-keystore';
  get(id: AccountId): Promise<SourceSecrets | undefined>;
  set(id: AccountId, s: SourceSecrets): Promise<void>;
  delete(id: AccountId): Promise<void>;
  clear(): Promise<void>;
}
type ExternalKind = 'vlc-ios' | 'android-intent' | 'launcher-bridge' | 'copy-link';
interface ExternalMedia { mode: 'live' | 'vod'; container: string }   // never a URL: no credential to draw a button
interface ExternalPlayerPort {
  options(media: ExternalMedia): ExternalKind[];                // empty on LG
  open(kind: ExternalKind, src: PlaybackSource, meta: { title: string }): Promise<'opened' | 'unknown' | 'failed'>;
}                                     // never called for copy-link; the launcher's 'no-app' becomes 'failed'
interface Clock {
  now(): number;                              // wall clock, epoch ms; it can jump
  monotonic(): number;                        // never goes back: durations and timeouts
  after(ms: number, fn: () => void): Unsubscribe;   // the one timer port: a fake clock in tests, no sleeping;
}                                             // repeating work re-arms it (no interval timer)
/** Scalars only, so the redactor sees every string and a whole object (a PlaybackSource, an error) can't be logged. */
type LogFields = Record<string, string | number | boolean | null | undefined>;
interface Logger { debug(m: string, f?: LogFields): void; info(m: string, f?: LogFields): void;
  warn(m: string, f?: LogFields): void; error(m: string, f?: LogFields): void }   // always redacted
interface Redactor { setSecrets(values: string[]): void; redact(text: string): string }   // the rules of §6.6
```
**Web globals in the core.** The core has no DOM lib (04 §1.3), so `packages/core/src/env.d.ts` declares the Chromium 79 subset of the few web globals core code uses. All of them exist on the main thread, in the worker, on iOS 16 and in Node: `AbortSignal` (`aborted` and the `abort` event), `AbortController` (`signal`, `abort()`), `URL`, `URLSearchParams` and `TextDecoder`. Timers go through `Clock`. Newer members are left out so core code can't use them: `AbortSignal.timeout()` and `any()`, `reason`, `throwIfAborted()`, `URL.canParse()`, `URLSearchParams.size`. Adding a global is a contract PR.

#### 3.4.8 Companion client (`core/app/companion`): ADR-0010, v0.2
In v0.1 `GET /api/v1/capabilities` answers 404, so `capabilities` stays `null` and every feature that `requires` the server is hidden. The app asks once per start. While the answer is null, `AccountIndexes` asks again when Search opens, and every 30 s until it closes (`CORE-16`); nothing asks in the background.
```ts
interface ServerCapabilities {
  apiVersion: 1; buildId: string; serverTime: number;
  features: { handoff: boolean; searchIndex: boolean; relay: boolean; sync: boolean; catalogueCache: boolean;
              titles: boolean;                         // index.titles; an older companion doesn't say it: false
              salonTitles: boolean;                    // … and what Salon's own categories ask of it (US-72); the same
              titleOrigins: boolean;                   // index.shelves, and what that rail asks of `titles` (US-74); the same
              people: boolean;                         // `people`, and what an actor's page asks of `titles` (US-75); false without the film database's key
              qaSink: boolean };                       // qaSink: staging instance only
  appOrigins: { lan?: string; tailnet?: string };    // this channel's origins, for the handoff QR code
}
interface HandoffSession { code: string; pollToken: string; expiresAt: number }   // 6 digits, 128 bits, 10 min
/** ADR-0012 §3 (amended, OD-16): 1 to 40 accounts, in the phone's order; server memory only, read once, never logged. */
interface HandoffAccount { sourceType: SourceType; nickname?: string; config: unknown; secrets: SourceSecrets }
interface HandoffEnvelope { v: 2; enc: 'none'; accounts: HandoffAccount[] }
interface IndexStatus { indexId: IndexId; state: 'building' | 'ready' | 'failed';
  builtAt?: number;                                  // present: the index can be searched, whatever the state
  counts?: Record<CatalogueKind, number>;
  step?: 'categories' | 'live' | 'movie' | 'series' | 'saving';   // only while building
  error?: ErrorCode }                                // why it failed; failed without it: a device stopped the build
interface CompanionClient {
  readonly capabilities: ReadableStore<ServerCapabilities | null>;   // null = no companion (404) or unreachable
  handoff: {
    open(): Promise<HandoffSession>;
    /** One GET, answered at once: 204 → null. The TV repeats it every 2 s (ADR-0012). */
    poll(code: string, pollToken: string, signal: AbortSignal): Promise<HandoffEnvelope | null>;
    send(code: string, env: HandoffEnvelope): Promise<void>;
  };
  index: {
    /** onceADay: a section that opened asks, not a person (US-72): 409 when the provider's server had its day. */
    ensure(src: { type: SourceType; config: unknown; secrets: SourceSecrets; onceADay?: true }): Promise<IndexStatus>;
    status(indexId: IndexId): Promise<IndexStatus>;
    /** Stops the build, for a film that starts; resolves when nothing runs too (CORE-01e). */
    cancel(indexId: IndexId): Promise<void>;
    search(indexId: IndexId, req: SearchRequest, signal?: AbortSignal): Promise<SearchResults>;
    /** The titles that meet a smart category's filter, newest first, ≤ 100 a page (US-64). */
    titles(indexId: IndexId, req: TitlesRequest, signal?: AbortSignal): Promise<TitlesPage>;
    /** All that the rail of films, or of series, needs to know of one index, in one answer (US-74). */
    shelves(indexId: IndexId, req: ShelvesRequest, signal?: AbortSignal): Promise<Shelves>;
    /** Huge categories, ≤ 500 items per page (ADR-0011 §7). */
    items(indexId: IndexId, kind: CatalogueKind, categoryId: string, page: { offset: number; limit: number },
          signal?: AbortSignal): Promise<CategoryItemsPage>;
  };
  /** The actors (US-75; ADR-0024 §9.2). 503: the film database is silent or wants a pause, never an empty answer. */
  people: {
    cast(indexId: IndexId, req: CastRequest, signal?: AbortSignal): Promise<Cast>;
    person(person: PersonId, signal?: AbortSignal): Promise<Person>;
    photo(person: PersonId, size: 'row' | 'window', signal?: AbortSignal): Promise<PersonPhoto>;
  };
}
interface SearchRequest { q: string; kinds: CatalogueKind[];
  excludeCategoryIds: Partial<Record<CatalogueKind, string[]>>;   // per kind: category IDs are unique only within a kind
  includeAdultItems: boolean; limitPerKind: number }
interface SearchHit extends ItemSummary { langTags: LangTag[];    // ADR-0019 §5
  rank: number }                                     // the matcher's (US-38 AC4), the smaller the better: orders several accounts' answers
interface SearchResults { scope: 'full' | 'cached-only'; groups: Partial<Record<CatalogueKind, SearchHit[]>> }
interface TitlesRequest { kind: SmartKind;
  where: SmartWhere | null;                          // core/domain/smart: the filter, its years fixed; null: no title by a filter
  alsoIn?: string[]; alsoMarkedAdult?: true;         // US-72, with null: titles of these categories (≤ 1,000), or marked adult
  unsaid?: true; countGenres?: boolean;              // US-72: of `where`, only titles without a language; how many each genre has
  order?: 'top' | 'year';                            // US-74: the best first, and only those with a score; US-75: by year, those without one last; absent: newest first
  excludeCategoryIds: string[]; includeAdultItems: boolean; offset: number; limit: number }
interface TitlesPage { items: (ItemSummary & { langTags: LangTag[] })[]; total: number; builtAt: number;
  filledAt?: number;                                 // with builtAt: which writing of the index; the film database went over it (CMP-08)
  genres?: Partial<Record<GenreId, number>>;         // for countGenres
  scores?: number[];                                 // for an order, one a title (for 'year' the year, or 0): puts several accounts' pages in one order, never kept
  isSorted?: false }                                 // US-75, for `where.person`, beside an empty page: nobody can tell yet, which is no "none"
/** US-74. `where` of a TitlesRequest has for it: origins?: TitleOrigin[], regions?: ArabRegion[], undated?: true. */
type TitleOrigin = 'ar' | 'fr' | 'en' | 'turkish' | 'asian' | 'indian' | 'spanish' | 'other' | 'unsaid';   // domain/salon
type ArabRegion = 'egypt' | 'tunisia' | 'gulf' | 'levant';
interface ShelvesRequest { kind: SmartKind;
  where: Pick<SmartWhere, 'ratingMin' | 'languages' | 'genres'>;  // the filters that are on, for the whole rail
  excludeCategoryIds: string[]; includeAdultItems: boolean; countMarkedAdult?: true }
/** Each number is the `total` of the TitlesRequest that opens that entry. What would be 0 isn't there. */
interface Shelf { origin: TitleOrigin; region?: ArabRegion;       // without one: all the Arabic ones
  years: Record<string, number>; undated?: number; scored?: number }
interface Shelves { isSorted: boolean;               // false: by the names of its lists, until the film database has been through
  builtAt: number; filledAt?: number;                // as TitlesPage: another one than the device kept, and its rail is an old one
  shelves: Shelf[];
  languages: Partial<Record<SmartLanguage, number>>; // "Subtitled", "Dubbed into Arabic", "available in": each in the place of `where.languages`
  markedAdult?: number }                             // for countMarkedAdult
/** US-75. `where` of a TitlesRequest has for it: person?: PersonId, which is an ID of the home server's (domain/ids). */
interface CastRequest { kind: SmartKind; itemId: string }
interface CastMember { person: PersonId; name: string; role?: string; hasPhoto: boolean }   // as the film database writes them
interface Cast { people: CastMember[]; isSorted?: false }   // ≤ 20, in the order of the credits
interface Person { name: string; hasPhoto: boolean }
interface PersonPhoto { type: 'image/jpeg'; data: string }   // base64: a client reads text alone (HttpResponse)
interface CategoryItemsPage { items: ItemSummary[]; total: number }
```
> **The contract is made** (`CORE-01c`, 2026-12-22): `core/ports/companion.ts` and `core/schemas/companion.ts` hold the block above, version 2 only, and the phone, the TV and the companion use that one schema ([ADR-0012](adr/0012-phone-to-tv-account-handoff.md) §3).

**The web makes the client in parts.** `createCompanionClient` (`CORE-12`) asks for the capabilities at start and is in the first download. `handoff` is `createHandoffCalls` (`core/app/handoff`, `CORE-17`), in the lazy chunk of S04 and S05, because it brings Valibot. `index` is `createIndexCalls` (`core/app/companion`, `CORE-01e`), for the lazy chunk of what searches (`CORE-16`): `ensure`, `status`, `cancel`, `search`, `titles` (`US-64`) and `shelves` (`US-74`). `people` is `createPeopleCalls` (the same folder, `UI-23`), in the chunk of the actors' service (`apps/web/src/people-parts.ts`). `items` is the data worker's (`core/data/index-pages.ts`, `CMP-05`; §3.4.2), without Valibot because the worker counts in the first download. While another account's build runs, `ensure` rejects with `COMPANION_UNAVAILABLE`, `httpStatus: 503` and `retryAfterMs`: not "no companion", but "ask again then". With `onceADay` (`US-72`; ADR-0011 §1) it may also reject with `httpStatus: 409`: the provider's server had its build of the day, and `retryAfterMs` is what is left of it.

**`features.handoff` is the one flag for the whole feature.** The companion sets it to `true` once its handoff module runs (`CMP-02`); `CMP-01`'s skeleton answers `false`. The client shows an entry point, a button or a menu row of the handoff only while it's `true` (05 §4.3); `null` capabilities (a 404, no answer) count as `false`. `appOrigins.tailnet` gives the QR code's address; without it the TV shows the code alone.

**`features.titles` is the smart categories' flag** (`US-64`), beside `searchIndex`: an app may be newer than its companion (a tab left open, a rollback), and the missing route's 404 would read as "no index". The schema reads an absent one as `false`. The companion answers `true` since it has the route (`US-64` PR 2).

**`features.salonTitles` is the same for what Salon's own categories ask of that route** (`US-72`; ADR-0024 §6): `where: null`, `alsoIn`, `alsoMarkedAdult`, `unsaid`, `countGenres`. While it is `false`, or absent, a device sends none of them and reads the lists by name. Ours answers `true` since `US-72`'s PR 5. A companion from before refuses such a request (400, with the names of the parts): an answer without them would be another category's. A device from before sends what it always did, and gets the same page.

**`features.titleOrigins` is the one flag for films and series by where they were made** (`US-74`; ADR-0024 §6.1): the route `shelves`, and in a request for titles `origins`, `regions` and `undated` of its `where`, and `order`. **Later parts need no new version of the contract:** each is optional, in an answer a device of before drops it, and in a request it is sent only behind a flag of its own.

**`features.people` is the one flag for the actors** (`US-75`; ADR-0024 §9.2): the calls of `people`, and in a request for titles `person` of its `where` and the order `year`. Ours says `true` while it has the film database's key and About names it, nothing more: a device reads it once a start, so it doesn't change during the day. While the film database refuses that key each question gets a quick 503, as when it is silent, and a page shows itself without its actors. **What an error is about:** 503 is the film database, also in a request for titles with a `person`, so whoever asks several accounts stops at the first one (it is asked before the index, so an account without an index has the 503 too); 404 is no such index, or nobody of that ID, or no photo; in a request for titles, where a 404 says "no such index", an ID that the home server never gave is a 400, and somebody whom the film database has no more gets an empty page; 429 is the home server's own limit, which says nothing of them nor of the film database: again after `retryAfterMs` (photos have one of their own, 600 a minute). These calls and such a request have 12 s, where the home server gives the film database 10.

The bodies that cross a trust boundary also have Valibot schemas in `core/schemas`, shared by the client and the server and tested against these types: `ServerCapabilitiesSchema` (read by `CORE-12` in v0.1), `HandoffEnvelopeSchema`, `SourceSecretsSchema` and `IndexStatusSchema` (v0.2) so far. The last one drops a `step` that a newer server added, reads an `error` it doesn't know as `UNKNOWN` (without one, `failed` means that a device stopped the build), and reads the rest. `parseWith(schema, input)` returns a `Result` whose error lists only the failing paths, never the input, which may hold credentials.

#### 3.4.9 Feature modules (`packages/ui/features/*`)
```ts
interface FeatureModule {
  id: string;
  /** Hidden unless every requirement is met (PRD E2: "the UI hides what the source can't do"). */
  requires?: { source?: (keyof SourceCapabilities)[];
               server?: (keyof ServerCapabilities['features'])[];
               platform?: ('externalPlayer' | 'pointer' | 'touch')[] };
  routes?: { pattern: string; load: (ctx: AppContext) => Promise<ScreenModule> }[];   // each one is a lazy chunk (≤ 60 KB)
  menu?: MenuEntry[];
  homeRows?: HomeRowProvider[];
  settings?: SettingsSection[];
  init?(ctx: AppContext): void | Unsubscribe;
}
interface ScreenModule { createModel(ctx: AppContext, params: RouteParams): ScreenModel; View: unknown }
interface ScreenModel { dispose(): void; snapshot?(): unknown; restore?(s: unknown): void }
```

#### 3.4.10 Composition root
```ts
// apps/web/src/main.ts (sketch). The APK and the webOS app differ only in createXxxPlatform().
const platform = await createWebPlatform();        // detects LG / CHiQ / iOS / desktop from data tables
const app = createApp({
  platform,
  sources: [xtreamSourceFactory],                   // Later: + m3uSourceFactory
  features: [welcome, accounts, languages, home, live, movies, series, search, player, handoff, settings, diagnostics],
                                                    // handoff (round 14) requires the companion; search (v0.2) works
                                                    // without one, over the categories opened (US-37 AC5)
  capabilityTable, keyMaps, languageRules,          // data
});
await app.start();
```
The root also injects what isn't a `Platform` port: the `Clock`, and an `AccountId`/`DeviceId` maker built on `crypto.getRandomValues` (the core has no `crypto`). The data runtime gets the profile's `limits` (`maxCategoryBytes`, `cacheBudgetBytes`) from CORE-07c's boot message, or as constructor arguments on a `'main'` profile. The one `VideoHost` is made through platform-web; the root hands it to the `PlaybackController`, and its element to the player screen through `AppContext`, because `ui` can't import platform-web. The root creates the `PlaybackController` **before the focus engine**: `InputSource` stops at the first consumer, and the controller's idle count must see every key (`PLY-01a`, TL, #36).

**Root attributes** (TL, `UI-02a`, #35): the stylesheets read the app-wide state from attributes on `<html>`: `data-ui="tv|touch|desktop"` (`US-15`), `lang` and `dir` (`UI-03`), `data-input="keys|pointer|touch"` (`US-11b`) and `data-key-repeat`, present while an arrow is held and for 100 ms after (`US-11b`; UX §2.9).

### 3.5 State management
- **Services own the application state** and expose it as `ReadableStore<T>`: a "get + subscribe" contract that any UI framework can bind to with a one-line adapter. There's no global Redux-style store and no event bus beyond the typed `DomainEvents`.
- **Data flows one way.** The view calls a method on a screen model or a service. The service updates a store. The view re-renders.

| Store | Owner | Lifetime | Content |
|---|---|---|---|
| `session.accounts`, `session.active` | SessionService | app | Account views without secrets, the active account, its status and countdown |
| `library.index` | LibraryService | per active `libraryKey`; one more per other library that `AccountsLibrary` keeps (`CORE-11c`) | `Map<ItemKey, { fav, pct, watched }>` loaded on activation (another library's when first needed), for O(1) badges on grids |
| `accountsLibrary.continueWatching`, `.lastEpisodes`, `.favourites`, `.badges` | AccountsLibrary (ADR-0020 §10) | app; the other libraries are read at the first use | Home's rows and badges over every taking-part library, each record with its account; it follows what others store through `LibraryStore.onStored` |
| `accounts.view`, `accounts.takingPart` | AccountsView (ADR-0020 §9) | app; the view is the device `Setting` `accounts.view` | `'all'` (the default) or `'one'` (the account in use); the accounts that take part, the account in use first |
| `pool.open` | SourceSessionPool | app | The accounts whose session is open in the worker (Diagnostics) |
| `groupedLive.enabled`, `.setting` | GroupedLive | app | Grouped Live TV on (view `all`, the setting on, two or more taking part); the setting `live.allAccounts` |
| The source chosen in a film or series entry (no store: `GroupedTitles.shown` answers) | GroupedTitles (ADR-0020 §11.2) | in memory, until the view leaves All accounts | The account and category whose grid the entry shows instead of the account in use's; `onChanged` says what moved behind the screen |
| `otherSources.state` | Other-sources policy (L7) | per failure | Idle, looking, offers, trying, or none played, with the first failure (ADR-0020 §3) |
| `contentLanguage.selection`, `.overrides` | ContentLanguageService | per active `libraryKey` | The four switches (null until the first-run step is done on this host) and the per-category overrides: the inputs of the visibility function |
| `playback.state`, `.position`, `.banner` | PlaybackController | app | The state machine; position at most 4 times a second |
| `ui.mode`, `ui.dir`, `ui.locale`, `input.mode` | Ui / Input | app | TV / touch / desktop; ltr / rtl; keys / pointer / touch |
| `connectivity` | CompanionClient + online events | app | Online flag, `ServerCapabilities` or null (always null in v0.1) |
| `SearchVisit.view`, `.line` | SearchService | while Search is open | The cards with the text they answer; the status line for all the accounts searched (v0.2) |
| `AccountIndexes.plan` | AccountIndexes | app; empty while neither Search nor a smart category that has stayed on screen is open (OD-27) | Whose index is asked for, and how far its build is. The index itself: `Account.indexRef` (v0.2) |
| `update.available` | UpdateService | app | Shown on Home only, never during playback |
| Screen models | Each feature | one navigation entry | Ephemeral lists, sort order, loading and error. Snapshot kept on the navigation stack so Back restores the screen. |

- **Rendering rule for long lists:** a screen model holds the compact `ItemSummary[]` for **one** open category. It renders through a virtualiser (≤ 1,500 elements per page, US-19 AC4; `UI-04`, #37, #40). **On TV** it recycles a fixed pool of tile elements, kept in the DOM in slot order (key = slot), so a scroll moves no node and the DOM focus stays. **On touch and desktop** (native scrolling) tiles are keyed by index, in index order, so VoiceOver and Tab read in order: a line mounts or unmounts and nothing moves.
- **Virtualiser rules** (TL, `UI-04`; `packages/ui/src/virtual/DESIGN.md`): Back to the start (UX §5.2 row 7) runs after the feature's own `onBack`, and only when the view is scrolled (offset > 0); at the top the press goes on to the shell. On touch and desktop, Back to a screen restores the remembered item at its anchor, not the pixel offset. `onVisible(range)` fires when the visible indexes change, checked after each render and each offset write, at most once per change; a move that doesn't scroll never calls it, and a held arrow calls it about once per scrolled line, so its users (now/next, US-19) coalesce their requests.
- **Revalidation without jumps:** when the worker reports `changed: true`, the model swaps the list and restores focus **by `ItemKey`**, not by index, so the focus doesn't jump (US-55 AC2).

### 3.6 Navigation, routing and Back (ADR-0006)
- **Hash routes** (`#/movies/c/123`) work unchanged over `http://` (v0.1), `http://localhost` (a later Capacitor APK) and `file://` (a later `.ipk`). They need no server rewrite rules, and they hold **only IDs, never credentials**.

| Route | Screen |
|---|---|
| `#/welcome`, `#/about` | First launch, legal |
| `#/languages` | First-run step "What does your family watch?", after the first login on a provider host with no language choice yet (ADR-0019 §4) |
| `#/accounts`, `#/accounts/new`, `#/accounts/:id`, `#/accounts/:id/replace` | Accounts |
| `#/receive`, `#/send?code=` | Handoff on the TV and on the phone (round 14, `features.handoff`). Without it nothing leads to them; the address `#/send` still opens Send to TV, which says that sending needs the home server, with OK to Accounts, or Welcome with no saved account (05 §4.3). The six digits are the only thing in the URL: they expire, and they can only send |
| `#/home` | Home |
| `#/live`, `#/live/c/:catId` | Live categories and channels |
| `#/movies`, `#/movies/c/:catId`, `#/movie/:id` | Films (each `:id` route may carry `?acc=`, below) |
| `#/series`, `#/series/c/:catId`, `#/show/:id` | Series (the same) |
| `#/search` | Search (v0.2; `US-37`): where accounts are saved. The text is never in it |
| `#/play/:kind/:id` | Player. **After a reload this opens the detail page instead**, because playback never restarts by itself (PRD §5.5). May carry `?acc=` |
| `#/settings/...` (including `#/settings/languages`), `#/diagnostics` | Settings (with Content languages and "Reset to automatic") and Diagnostics; `#/settings/:section` is one section on its own page (the phone; `UI-19`) |

- **Another account in a route** ([ADR-0020](adr/0020-several-accounts-together.md) §12.2): `?acc=‹AccountId›` on `#/movie/:id`, `#/show/:id`, `#/play/:kind/:id` and the category routes `#/live/c/:catId`, `#/movies/c/:catId`, `#/series/c/:catId` names the account the screen reads when it isn't the account in use. An `AccountId` is a random ID, not a credential; a route never names a nickname or a host. Absent: the account in use. An account no longer saved opens Home. A grouped rail entry is named by one member (`catId` and `acc`); the screen selects the entry holding it, else its first. Under the view `one`, a detail, series or player route of another saved account still reads it, and a category route drops `acc` (ADR-0020 §12.2). The chooser's view is a setting, never in a route.
- **One Back pipeline.** Key 461, Android Back, Escape, Backspace outside text fields, the browser's back button and the `popstate` caused by the TV browser all end up as **one** `back` action:

```mermaid
flowchart TD
  K["Back source: key 461, Android Back, Esc,<br/>browser back button, popstate"] --> N["InputSource normalises to action 'back'<br/>(KeyMapProfile.backDelivery says where it comes from)"]
  N --> F{"Focused node has onBack<br/>and consumes it?"}
  F -->|"yes"| X["Done. Example: grid jumps to the top, controls hide"]
  F -->|"no"| O{"Overlay open?"}
  O -->|"yes"| C["Close the overlay, restore focus"]
  O -->|"no"| S{"Navigation stack depth > 1?"}
  S -->|"yes"| P["Pop the screen, restore its model and focus snapshot"]
  S -->|"no, on Home, in a browser"| Q["Dialog 'Leave Salon?' with Stay focused"]
  S -->|"no, on Home, in the Android app (J5)"| E
  Q -->|"Leave"| E["platform.exit() or go back past the trap entry"]
```

- **History trap:** the app keeps its **own** navigation stack. It mirrors the current screen into the URL with `replaceState`, so a reload reopens it (not yet: today the root reads the address for `#/send` alone, and every other load opens Home). A screen that shows something its route doesn't name says so with `Navigation.locate(path)`: Movies and Series under All accounts write the category and the account shown (`#/movies/c/:catId?acc=`, `US-69c`); only the address changes, not the stack nor the screen. After the first user input, it also pushes **one** extra history entry. Every `popstate` re-pushes that entry and emits `back`. This is how a Back can be **consumed** (A2). Pushing only after user input avoids Chrome's history-manipulation intervention (GA-3).

### 3.7 Capability table (data, not `if`s): ADR-0005
The table is a versioned data file in `core/capabilities/`. Gate 0 results change **this file only**.

The shapes below are in `core/ports` (capabilities.ts, a contract); the table itself is PLT's data (`PLT-03`).

```ts
interface CapabilityTable { dataVersion: number; profiles: CapabilityProfile[] }   // dataVersion bumped with evidence
interface CapabilityProfile {
  id: string;
  match: { family: DeviceInfo['family']; minEngine?: number; maxEngine?: number };
  limits: {
    maxCategoryBytes: number;                    // byte guard (ADR-0004 §7); OD-13 (data v2): TV 12 MB, iPhone 12 MB,
                                                 // Android phone or tablet and desktop 32 MB (OD-08 started the TVs at 4 MB; GA-9)
    cacheBudgetBytes?: number;                   // catalogue cache per sourceKey; absent = 50 MB (US-55 AC5; GA-5)
  };
  dataRuntime: 'worker' | 'main';                // ADR-0008 §5; OD-08 default 'worker' on every profile (GA-1)
  startsMuted?: boolean;                         // "Press OK for sound" after a zap or autoplay (GA-12, G0-16; US-20b)
  rules: CapabilityRule[];                       // first matching rule wins
}
interface CapabilityRule {
  when: { mode?: 'live' | 'vod'; container?: string[]; video?: string[]; audio?: string[];   // video/audio match only
          minEngine?: number; maxEngine?: number };                                          // filled codecs (OD-08, G0-8)
  routes: PlaybackRoute[];                       // ordered (§3.4.5 union); [] = no route here, show the badge + message
  badge?: BadgeCode;
}
type BadgeCode = 'plays-in-external' | 'no-sound-likely' | 'format-unsupported' | 'may-not-play';   // OD-08: container baseline, codec where filled
/** A learned failure (salon-library/capabilityMemo, US-28 AC3), keyed by [profileId, container, video, audio, engine];
 *  a missing codec is '' (IndexedDB keys can't hold undefined). Holds no URL. A memo from an older dataVersion is
 *  ignored, so a data fix to the table isn't hidden by an old failure. */
interface CapabilityMemo { profileId: string; dataVersion: number; container: string; video: string; audio: string;
  engine: EngineId; failedAt: number }
```

Excerpt (illustrative, UNVERIFIED values; every LG rule stays `expected` or `unknown`, never `verified`, until G0-1 has run):

```ts
export const profiles: CapabilityProfile[] = [
  { id: 'lg-webos-browser', match: { family: 'lg-webos-browser', minEngine: 79 },
    limits: { maxCategoryBytes: 12 * MB }, dataRuntime: 'worker', rules: [                  // OD-13 (OD-08: 4 MB)
    { when: { mode: 'live' }, routes: [{ via: 'direct', engine: 'html5', confidence: 'expected' }] },
    { when: { audio: ['dts'], maxEngine: 87 }, routes: [], badge: 'format-unsupported' },   // webOS ≤ 22; codec rules
    { when: { container: ['mp4', 'mkv', 'ts', 'avi'] }, routes: [{ via: 'direct', engine: 'html5', confidence: 'expected' }] },
  ]},                                                                       // before container rules: the first match wins
  { id: 'ios-standalone', match: { family: 'ios-standalone' },
    limits: { maxCategoryBytes: 12 * MB }, dataRuntime: 'worker', rules: [
    { when: { mode: 'live' }, routes: [{ via: 'direct', engine: 'html5', confidence: 'verified' }] },
    { when: { container: ['mkv', 'avi'] }, badge: 'plays-in-external', routes: [
        { via: 'relay', confidence: 'expected' },                         // Later, only if the server offers it
        { via: 'external', external: 'vlc-ios', confidence: 'expected' },
        { via: 'direct', engine: 'html5', confidence: 'unknown' } ] },    // "Try here anyway"
    { when: { container: ['mp4'] }, routes: [{ via: 'direct', engine: 'html5', confidence: 'verified' }] },
  ]},
  { id: 'desktop-chromium', match: { family: 'desktop-chromium' },
    limits: { maxCategoryBytes: 32 * MB }, dataRuntime: 'worker', rules: [
    { when: { mode: 'live' }, routes: [
        { via: 'direct', engine: 'hlsjs', confidence: 'unknown' },        // needs CORS on the stream chain (G0-4)
        { via: 'external', external: 'copy-link', confidence: 'verified' } ] },
    { when: { audio: ['ac3', 'eac3'] }, badge: 'no-sound-likely', routes: [
        { via: 'direct', engine: 'html5', confidence: 'expected' },
        { via: 'external', external: 'copy-link', confidence: 'verified' } ] },
  ]},
  // android-launcher (the CHiQ, v0.1) and the other families have the same shape; PLT-03 fills them in with OD-08's defaults.
  // PLT-03b (OD-13, data v2): android-browser, an Android phone or tablet, has android-tv-browser's rules and 32 MB.
  // The Android app's two families have a table of their own (android-app.ts, AND-01): media3 first, another app second.
];
```

At run time the selector refines the table with `canPlayType` probes and with **learned failures** (`capabilityMemo`, US-28 AC3), and drops any route whose prerequisite is missing (no relay without `features.relay`, no hls.js without MSE). The root hands the selector the `salon-library` `Db`, and it loads the memos at start, because `routes()` is synchronous.

---

## 4. Data flows

### 4.1 Start-up (warm cache)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant S as Caddy
  participant UI as Main thread
  participant L as salon-library
  participant W as Data worker
  participant C as Companion API
  participant P as Provider
  B->>S: GET / (index.html, no-cache)
  S-->>B: index.html pointing at /r/BUILD/ assets
  B->>S: shell JS and CSS (under the build's path, cached for a year)
  UI->>UI: read the salon.boot marker from localStorage, pick the UI mode
  UI->>L: accounts, active account, favourites, progress
  UI->>UI: render Home from library snapshots, no network
  UI->>W: start the worker, openSession(active account)
  W->>W: live categories from salon-cache
  W-->>UI: categories with language tags (cached, maybe stale)
  par background, never blocks Home
    W->>P: get_live_categories (only if stale, 6 h)
    UI->>C: GET /api/v1/capabilities (2 s timeout; 404 in v0.1 = no companion)
    UI->>W: checkAccount (at most once per 30 s)
    W->>P: player_api.php (user_info)
  end
  W-->>UI: revalidated (only if something changed)
  Note over UI: Once idle, preload this device's player engine chunk
```

### 4.2 Login and validation (ONB-02, ONB-03, ONB-06)

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant F as Login form
  participant A as AccountService
  participant W as Data worker
  participant P as Provider
  participant L as salon-library + SecretStore
  U->>F: types or pastes details
  F->>A: parsePaste(text) / normaliseServerUrl(input)
  A-->>F: server, username, password filled (nothing guessed)
  U->>F: Submit
  F->>A: validate(draft)
  A->>W: checkDraft(xtream, config, secrets)
  W->>P: GET player_api.php?username=USER&password=PASS (10 s, never retried)
  alt JSON with auth = 1
    P-->>W: user_info + server_info
    W-->>A: AccountStatus (state, expiry, trial, max connections, formats, clock offset)
    A-->>F: check card
    U->>F: Save with nickname
    F->>A: save(draft, status, nickname)
    A->>L: put account (id, sourceKey, libraryKey, status)
    A->>L: SecretStore.set(id, secrets)
    A->>A: SessionService.activate(id)
    A->>A: no language choice for this provider host yet? open #/languages (ADR-0019 §4)
  else auth = 0, 401 or 403
    W-->>A: AppError AUTH_REFUSED (no retry)
  else timeout, network error, 5xx, 52x
    W-->>A: PROVIDER_UNREACHABLE or PROVIDER_DOWN (offer Retry and Save anyway)
  else HTML or not JSON
    W-->>A: NOT_XTREAM
  end
```

**Replace in place (ACC-03)** runs the same check. Only after it **passes** does `AccountService.replace` overwrite the secrets and the status, keeping `id`, `nickname`, `order` and `libraryKey`. The `SecretStore` is its own port and can't join a `Db.tx` (a Keystore never could), so the order is: the new secrets first, then the account record; if the record write fails, the old secrets are put back. If the new host differs, the UI shows the US-08 AC3 warning. In v0.1, choosing "Replace anyway" sets `libraryKey` to the new `sourceKey` (A5). The worker session is closed and reopened, and the catalogue cache (keyed by `accountId`) is kept as stale data, so the TV shows something at once while it revalidates.

### 4.3 Catalogue per category: caching and background refresh (PERF-01, PERF-02, US-55)

```mermaid
sequenceDiagram
  autonumber
  participant V as Screen model
  participant W as Data worker
  participant DB as salon-cache
  participant Q as Request scheduler
  participant P as Provider
  V->>W: items(movie, cat 123, priority user)
  W->>DB: get [accountId, movie, 123]
  alt cached
    DB-->>W: items, fetchedAt, hash
    W-->>V: Cached (stale = age > 12 h)
    V->>V: render now, focus restored by ItemKey
  else not cached
    W-->>V: pending (spinner only after 500 ms)
  end
  opt missing or stale, not marked oversize, no identical request already in flight
    W->>Q: GET get_vod_streams and category_id=123 (30 s, 3 retries with backoff, maxBytes from the profile)
    Q->>P: request (at most 4 at a time per provider)
    P-->>Q: JSON, maybe several MB, counted while it arrives
    alt more than limits.maxCategoryBytes
      Q-->>W: aborted before parsing
      W->>DB: put oversize marker
      W-->>V: CATEGORY_TOO_LARGE, unless the account has an index with it: its pages are the list (v0.2)
    else within the limit
      Q-->>W: body
      W->>W: parse + normalise + clean titles (off the main thread)
      W->>W: hash of ids, names and images
      alt hash differs
        W->>DB: put items, fetchedAt, bytes, lastUsedAt
        W->>W: enforce the 50 MB budget per sourceKey (LRU by category)
        W-->>V: revalidated changed = true
        V->>V: swap the list, keep focus on the same ItemKey
      else same
        W->>DB: touch fetchedAt
      end
    end
  end
```

- **What gets refreshed, and when.** Live categories at start-up. The open screen's data when it opens (stale-while-revalidate). The account status every 30 min. Series details older than 6 h, right before the next episode (US-36 AC2). From v0.2, the search index when it's older than 24 h, while Search or a smart category is open (OD-23, OD-27); with `US-72`, Movies or Series too, once a day a provider at most (OD-30). There is **no** bulk background crawl on any device.
- **Deduplication:** two requests for the same key share one in-flight promise.
- **Cancellation:** leaving a screen aborts its `user` and `visible` requests. Background revalidation finishes, so the cache stays useful.
- **Partial failure:** if the refresh fails, the stale list stays and the screen shows "Showing the list saved ‹time›". A list with skipped items still renders.
- **Language tags** are computed when the category lists load (about 350 names, a few milliseconds; UNVERIFIED on the TV) and cached with them. When the rules' `dataVersion` changes, the next load re-classifies.
- **Clean titles** (`US-29b`) are made in the adapter and cached with the lists of every kind and the details of films and series, with the title rules' `dataVersion`. What was cached before, or by other rules, is cleaned again from the raw names when it is read: no request, and no new download. **A library record saved before** holds the raw title and no `name`: Home and Favourites clean it as they draw it (`ui/features/browse/raw-name.ts`), never in the library, and it gets both when the item is saved again.

### 4.4 Search: server index and on-device fallback (v0.2: SRCH-01, SRCH-02, SRCH-03 lite, SRCH-10, SRV-07 lite)

```mermaid
sequenceDiagram
  autonumber
  participant V as Search screen
  participant S as SearchService and AccountIndexes
  participant C as Companion API
  participant W as Data worker
  participant P as Provider
  V->>S: open
  S->>S: the accounts searched and their category lists (cached 6 h): what each one leaves out
  loop one account at a time, the account in use first, never while something plays here
    Note over S,C: only for an account with no index, or one older than 24 h
    S->>C: POST /api/v1/index/builds (type, config, secrets)
    C->>C: indexId = HMAC(server secret, sourceKey + username), until G0-9 is measured
    C-->>S: 202 indexId, state building (200 ready if built less than 6 h ago by today's rules, 503 while another account's build runs)
    C->>P: the category lists, then get_live_streams, get_vod_streams, get_series, one after another
    C->>C: in a worker_threads worker: normalise with core/sources/xtream, clean titles, tag languages, build rows, and the ratings, years, languages and genres as numbers (US-64)
    C->>C: write the index file (no credentials, no host), end the worker and the credentials with it
    S->>C: GET /api/v1/index/INDEX_ID, every 3 s until it ends
  end
  V->>S: type amel (asked 300 ms after typing stops, the search before it aborted)
  par for each account that has an index
    S->>C: POST /api/v1/index/INDEX_ID/search (q, kinds, excluded categories, adult flag, 50 per kind)
    C->>C: linear scan of normalised rows with core/search, rank, slice
    C-->>S: at most 50 per kind with their rank, under 50 KB, under 200 ms
  and for each account that has none, or when the companion doesn't answer
    S->>W: searchCached(same request)
    W->>W: same core/search over the categories cached on this device
    W-->>S: results, scope cached-only
  end
  S->>S: one list per kind: the same title in several accounts once, in the ranks' order, at most 50
  S-->>V: the cards together, or after 400 ms those that are in, and one status line
```

- **The device's side** (`CORE-16`): [`core/app/search/DESIGN.md`](../packages/core/src/app/search/DESIGN.md) has the states, the builds, the order that keeps still under the focus, and the reasons. The companion never learns that two accounts belong to one household: each request names one index.
- **A build is asked for only while Search or, with `US-64`, a smart category, or, with `US-72`, Movies or Series is open,** until the owner has tried one beside a film (OD-23, OD-27, OD-30). When something starts to play on the device, its build is cancelled, also one whose answer was still on its way.
- **When the companion stops answering,** each account is searched in its opened categories, and the status line says so until the companion answers again (US-37 AC5).
- **One matcher everywhere.** `core/search` holds the matching (each query word matches the start of a title word; one typo allowed in words of 5 letters or more) and the ranking tiers from US-38 AC4. It normalises with `normaliseText` from `core/domain/text` (case, accents, punctuation, and the Arabic rules of ADR-0019 §7: hamza and alef forms, ة/ه, ى/ي, diacritics, tatweel), the function the classifier uses too. An item is found by every word of its raw name (US-29 AC5), and a film or a series by its year too; the rank comes from the title, the name without the tags `cleanTitle` removes, so a tag alone reaches only the last rank. A tag typed with the title of a film or a series is not required and doesn't change the rank: inside a rank, the copies that have it come first. For a channel it is required. The server and the worker run **identical code**, so results agree.
- **Right-sized algorithm.** A linear scan over rows prepared once (`US-38`): `searchRowOf` makes a row's words at build time, `createSearchEngine` packs the rows as numbers, newest first. On 85,807 synthetic rows, P95 is 11 to 14 ms, and 34 to 133 ms with two tags on every row and 95,000 distinct words, more than a real catalogue should have, on machines busy with other work; the packed rows take 3 to 7 MB. If P95 goes above 200 ms on the server, a prefix map of tokens takes its place behind the same `SearchEngine` type.
- **Exclusions are computed on the device** by the visibility function (content languages, overrides, adult categories; ADR-0019 §2) and sent as `excludeCategoryIds`. The server never stores household preferences.
- **One request searches one index** (`CMP-03b`): with several accounts the device sends a request for each, all at once. A query is 100 characters at most, and its words after the 16th are left out. An index is searched whenever its `builtAt` is there, whatever its state; 404 means there is none, and the device asks for a build. An answer that would pass 50 KB loses the last titles of each kind.
- **A smart category's titles** (`US-64`; ADR-0011, AM-43) come from the same index: `POST /api/v1/index/<indexId>/titles` takes a filter and the excluded categories, and answers at most 100 titles and 50 KB, the newest added first, with the total and `builtAt`. What a household hides is left out by the search's own code (`shownPlaces`, `core/search`). The server keeps nothing between two pages. 404 means no index, or one of format 1 (§5.5): the device then takes the account for one without an index here, and goes on searching it. [`core/app/smart/DESIGN.md`](../packages/core/src/app/smart/DESIGN.md) §5 has the reasons.
- **Memory:** one build at a time, in a `worker_threads` worker, within the ADR-0011 budget table.
- **Huge categories:** a category that a device's byte guard refused is read from `GET /api/v1/index/<indexId>/categories/<kind>/<categoryId>/items?offset=&limit=` (at most 500 items per page, in the provider's order, each with this category first in `categoryIds`; ADR-0011 §7; the device's side is in §3.4.2). The index records each category's item count, so the client can show the size before opening.
- **v0.1 has no Search screen** (OD-03). The fallback search over cached categories arrives with search in v0.2.

### 4.5 Playback: URL resolution, recovery and zapping (PLY-03, PLY-14, PLY-27, LIVE-07, LIVE-08)

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant PC as PlaybackController
  participant W as Data worker
  participant RS as RouteSelector
  participant E as Engine (html5)
  participant P as Provider
  participant LB as Provider load balancer
  participant L as salon-library
  U->>PC: Play (OK)
  PC->>PC: perf mark input
  opt another stream holds the lease
    PC->>E: release() and wait (source detached)
  end
  PC->>W: resolvePlayback(movie 12345, mkv)
  W-->>PC: PlaybackSource with the ORIGINAL url (built locally, no network)
  PC->>RS: routes(source, device profile, server capabilities)
  RS-->>PC: direct html5, then external VLC
  PC->>PC: perf mark request
  PC->>E: load(source, startAt = resume point)
  E->>P: GET /movie/USER/PASS/12345.mkv
  P-->>E: 302 to a tokenised URL
  E->>LB: GET with Range
  LB-->>E: 206 media
  E-->>PC: first frame, perf mark first-frame
  PC->>E: tracks(): pick audio and subtitles from trackPrefs, else the category hint (ADR-0019 §6)
  loop every 10 s, and on pause, Back, error, hidden
    PC->>L: saveProgress (films and episodes only)
  end
  alt stall over 10 s (8 s live) or a network or media error
    PC->>E: release()
    PC->>W: resolvePlayback again (fresh original URL means a fresh token)
    PC->>E: load(source, last position) after 1 s, 2 s, then 4 s
  end
```

**Zapping (US-20).** The banner store updates **immediately** (within 100 ms). Each press restarts a **settle timer** (default 400 ms, A1). When it fires, the controller awaits `release()` on the current engine and only then resolves and loads the next channel. The single engine instance and the lease guarantee there are never two stream requests at once (US-20 AC4). A zap or Stop during `recovering` cancels the retries through the `AbortSignal`.

**Previous and next film (US-70, OD-17, round 14).** A film moves through its list as a channel does, with two differences: each film starts at its own resume point, and the ends don't wrap. **No contract changes:** `PlayContext.zapList` already carries a list of `ZapEntry` by reference, for films too. The player keeps the index and the 400 ms settle, builds the neighbour's `PlayContext` (its entry, the new index, `startAtSec` from `LibraryService.resumeAt(itemKey)`) and calls `play(ctx)`, as the next episode does; `zap()` stays live-only, because it carries no start position. `play()` saves the position of the film left behind, awaits its release and only then resolves the next URL. The list comes from the screen the film was opened from (Movies' sorted and filtered array); a film opened from elsewhere gets its own category from `CatalogueService` in the provider's order, one category read once the film plays, behind the byte guard (`CATEGORY_TOO_LARGE` → no list). **That list is raw, so it goes through the Movies grid's own filter first** (`visibleItemsOf`, over `isItemVisible`, with the choices of the film's server): items marked `is_adult` are left out while "Show adult categories" is off, and the items of an adult category are marked adult, so a resume point saved from the list hides with them later (US-49 AC1). The filter takes the category itself, from the section's category list (small and cached). If the filter leaves out the film that is playing, there is no list. No URL and no detail is asked for in advance.

**Releasing the connection (PLY-27).** The `Lifecycle` events `hidden` and `frozen` lead to: save the position, then `stop('hidden')` within 2 s. There's a 4-hour no-input timer for live playback and a 60 s "Still watching?" timer. Returning after more than 5 min of pause reloads from the original URL at the same position (US-46 AC2).

**Never stored:** `PlaybackSource.url` exists only in the controller's memory for the current attempt. It is never written to storage, logs, the perf log or the URL hash. The perf log stores `kind + id` only.

**Tracks (`PLY-05`, `PLY-06`).** When the engine reports its tracks, the controller applies `TrackPreferences`. A per-item choice made earlier wins (US-44 AC1). Otherwise it picks the first audio track in the audio order (FR → AR → EN), and turns subtitles on, in the order AR → FR → EN, only when the audio is in another language. When tracks carry no language, `PlayContext.langHint` (the category tags) decides. It re-applies when the track list changes (live HLS can add tracks late) unless the user picked a track, and it never reloads the stream on `html5`. What each engine exposes on each device is GA-10.

**After recovery: other sources** ([ADR-0020](adr/0020-several-accounts-together.md) §3; two or more saved accounts). When the same-source recovery above has failed with a trigger code (`FALLBACK_TRIGGERS`: not `DEVICE_OFFLINE`, `UNKNOWN` or a storage code), the other-sources policy looks for the item in the other taking-part accounts through `SourceFinder` (bounded, `visible` lane, aborted by a zap, Back or a newer play), by the setting `playback.otherSources`: `ask` (the default) offers up to 3 copies, each as soon as it is found; `auto` starts `exact` copies one after another (at most 2 per account, 3 in all), the first one 2 s after a copy was found (`CORE-21b`), each a normal `PlaybackController.play` through the same lease with `origin` set; `off` does nothing. A copy's resume points and favourite go to the origin (`origin.itemKey`); from `US-71` on, a copy of the same card that a person chooses plays without `origin` and has its own, and so does the same account's next copy on the card, which comes before the other accounts, without a lookup, when a copy fails (OD-26; ADR-0020 §3.9); the controller asks the policy's `movesOn(ctx)` then, so a start that hung isn't tried a second time. Account-wide failures mark the account out for 10 min, and the controller asks the policy's `refuse(ctx)` before each start, so a start from an out account fails at once without a request. A grouped Live TV row's other sources are its candidates with no lookup.

### 4.6 Resume and favourites (LIB-01/02/03; sync Later)

```mermaid
sequenceDiagram
  autonumber
  participant PC as PlaybackController
  participant LS as LibraryService
  participant L as salon-library
  participant H as Home screen
  PC->>LS: progress(itemKey, pos, dur, snapshot)
  LS->>LS: coalesce (at most 1 write per item per 5 s, flush on pause, Back, hidden)
  LS->>L: put progress (updatedAt, watched when 95 % or more, snapshot: title, image, series, season, episode)
  LS->>LS: update library.index (badges) and emit libraryChanged
  H->>LS: continueWatching(libraryKey)
  LS->>L: index by_lib_updated, newest first, limit 20, in progress only
  L-->>H: rows rendered from snapshots (no category loads, US-16 AC4)
```

From v0.1, every library record carries `updatedAt` and, when it's deleted, a `deletedAt` **tombstone**. Records are cleaned up after 90 days. This lets Later sync work without a data migration (PRD E6). **No sync code** (`changesSince`, `applyRemote`, a `SyncService`) is written before sync itself (ADR-0007 §5). When it comes, it pushes the records changed since a cursor and resolves conflicts by last write wins on `updatedAt`, then `deviceId`.

### 4.7 Phone-to-TV account handoff (round 14, OD-16; ONB-05, SRV-19): ADR-0012

```mermaid
sequenceDiagram
  autonumber
  participant TV as TV (Salon)
  participant C as Companion API
  participant PH as Phone (Salon)
  participant P as Providers
  TV->>C: POST /api/v1/handoff/sessions
  C-->>TV: code 482913, pollToken (128 bit), expiresAt in 10 min
  TV->>TV: show the code, a QR code for the send page on this channel's tailnet origin, the countdown
  loop every 2 s, until it arrives or expires
    TV->>C: GET /api/v1/handoff/sessions/482913 with X-Poll-Token
    C-->>TV: 204, nothing yet (answered at once)
  end
  PH->>PH: tick the saved accounts to send (or All), enter the code
  opt a new account, typed on the phone
    PH->>P: account check (ONB-06) on the phone first
    P-->>PH: Active
  end
  PH->>C: PUT /api/v1/handoff/sessions/482913 (envelope v2, 1 to 40 accounts, enc none)
  C->>C: check the schema and the size, keep it in memory only, never logged
  TV->>C: next poll
  C-->>TV: 200 envelope (read once, then deleted)
  TV->>TV: one row per account: new, or already here (same SourceKey and user name)
  par up to 4 at once, one at a time per server
    TV->>P: account check of each one (10 s, never retried)
    P-->>TV: Active, Expired, refused, or no answer
  end
  TV->>TV: the person keeps all or some: new ones are saved, matches replaced in place
```

- **Delivery** takes at most about 2 s plus network time, inside the 3 s target. There's **no long-poll** (CTO M-4), so Caddy needs no special flushing. Wrong codes are limited to **5 per minute per source address**, after which that address waits 1 minute (US-05 AC5).
- **Limits:** 1 to 40 accounts, a 64 KB body, 16 open codes per instance (§7.5; why: ADR-0012 §6).
- **Reading needs the `pollToken`,** which only the TV has, so guessing a code can at most *send* accounts. The TV checks every account and saves nothing until the person presses Keep; until then the accounts are in the page's memory.
- **Same server and user name = the same account.** `HandoffService` compares the parsed config's `SourceKey` and the trimmed user name on the main thread, as the login form does, and shows neither. A match goes through `AccountService.replace` (the same server, so the library stays): id, nickname, order and language choices stay too, and a failed or unanswered check changes nothing. Anything else is a new account.
- **Replace isn't a default any more:** a new account whose check answered Active, on the server of a saved one that is out (or has under 6 h left), can take its place through the same `replace`, only when the person ticks it. `HandoffService` makes the offers (ADR-0012 §10): never for a saved account that a received one matches (two `replace` calls on one id would lose a login), and each saved account on one row only, the first new account of its server, in the phone's order, that answered Active. One that didn't answer gets no offer: `replace` would check it again and reject (US-08 AC4).
- **One go, one account in use.** `AccountService.save` makes each account the active one, so `CORE-17` adds a batch that saves and replaces without activating, then activates at most one: the first kept Active account when there was no account in use, or when that one is **still out after the batch**. It's judged on the records as saved, so an account in use that the batch has just updated or replaced stays in use (US-08 AC1). If one write fails (`STORAGE_FULL`), the others are kept and its row says so.
- **The phone:** Accounts → Send to TV reads the ticked accounts' secrets from the `SecretStore` for this one call and drops them after it. On the iPhone, scanning the QR code opens **Safari**, whose storage is separate from the Home Screen app, so the send page there is for typing a new account.
- **Without the companion** (`features.handoff` not `true`) none of this shows (§3.4.8, §6.4). On staging, only the QA account is ever sent.

### 4.8 Relay path for MKV on the iPhone (Later: SRV-02, SRV-04, SRV-05)

```mermaid
sequenceDiagram
  autonumber
  participant I as iPhone (PlaybackController)
  participant C as Companion API
  participant R as Relay (salon-media)
  participant P as Provider
  I->>I: RouteSelector says relay first for MKV (features.relay = true)
  I->>C: POST /api/v1/relay/sessions (source, credentials, movie 12345, mkv, startAt, audio needs)
  C->>R: start session (credentials in memory only, for the session)
  R->>R: single-connection guard: stop any other session of this account (SRV-05)
  R->>P: ffmpeg reads the ORIGINAL url (follows the 302)
  R->>R: remux to HLS segments in tmpfs, copy video, transcode audio only if needed
  C-->>I: hlsUrl /relay/SESSION/index.m3u8 (same origin as the app)
  I->>R: native HLS playback through Caddy
  I->>C: POST seek (t)
  C->>R: restart ffmpeg at t (range request upstream), new playlist
  I->>C: DELETE session (Back, hidden, zap)
  C->>R: kill ffmpeg, wipe tmpfs, release the upstream connection
```

The relay **stores nothing** and opens **at most one upstream stream per account**. It's offered only when `/api/v1/capabilities` says `relay: true`. When the iPhone is away from home, the stream uses the home upload (Q15). If the relay is down, the next route (VLC) takes over.

### 4.9 Switching accounts (ACC-02)

```mermaid
flowchart LR
  A["Pick account"] --> B["PlaybackController.stop('account-switch')<br/>awaits release (US-07 AC2)"]
  B --> C["DataClient.closeSession(old)<br/>credentials wiped from the worker"]
  C --> D["openSession(new) with secrets from the SecretStore"]
  D --> E["library.index loaded for the new libraryKey"]
  E --> F["Home renders from library + cached live categories<br/>(target 2 s, US-07 AC1)"]
  F --> G["Status check in the background. Expired or unreachable:<br/>status banner with Replace (US-07 AC3)"]
```

- **Through the pool** ([ADR-0020](adr/0020-several-accounts-together.md) §1): "close the old session, open the new" is the `active` hold moving from one account to the other. The old account's session stays open while another hold has it (a lookup, a copy playing elsewhere in the flow), and closes when its last hold ends or after the idle delay; the new one may already be open as a lookup session, in which case nothing is opened again.
- **The chooser** (§9): choosing one account is this switch, then the view `one`; choosing the account in use only sets the view. **Choosing All accounts switches nothing**: no stop, no session closed; the screens re-read their sources (Home's libraries, the grouped rails). Changing the view clears focus memory as a switch does (05 §5.5).

### 4.10 Content languages: first run, lists and chips (OD-01, PERS-01, MOV-05): ADR-0019

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant A as AccountService
  participant CL as ContentLanguageService
  participant W as Data worker
  participant L as salon-library
  participant V as Lists and Home
  A->>CL: first account saved on a provider host
  CL->>L: sourcePrefs(libraryKey).contentLanguages
  alt none yet (new host)
    CL->>W: categories(live, movie, series)
    W->>W: classifyCategory for each name (rules as data); tags cached with the categories
    W-->>CL: categories with langTags
    CL-->>U: #/languages: four switches (all on) + a review list per section: Your languages, Not sure, Other languages
    U->>CL: switches and ticks
    CL->>L: put sourcePrefs.contentLanguages + categoryPrefs overrides (with nameSnapshot)
  else already chosen (same host, or a replaced account)
    CL->>CL: skip the step
  end
  V->>CL: isVisible(kind, category) for every row and list
  CL-->>V: adult rule, then override, then untagged shown, then selection
  V->>V: language chips on cards: languageChips(tags), in the order FR, AR, EN, SUB, DUB_AR
```

- **One visibility function** serves every list, the Home rows and, from v0.2, the search exclusions. An untagged category is **shown** and listed under "Not sure": hiding a kids' or anime category by mistake is worse than one extra row.
- **Overrides survive renumbering:** an override whose category ID is gone is matched again by its normalised `nameSnapshot`.
- **The review list** groups each section's categories by the classifier's result, not the tick state: **Your languages**, **Not sure**, **Other languages** (PRD US-63 AC5, UX §4.17). Ticking never moves a row.
- **Settings → Content languages** (`#/settings/languages`) is the same screen, with "Reset to automatic" (US-63 AC10). (amended 2026-12-07, AM-19: was "Settings → Languages" with "Shown / Hidden / Not sure")
- **The rules are data**, with fixture tests on placeholder names only (ADR-0001). The PO tunes them; a change bumps `dataVersion`, and the next category load re-classifies.
- **Classification speed** on the TV (about 350 names) is UNVERIFIED; G0b measures it.

---

### 4.11 Several accounts together (OD-14, OD-15): [ADR-0020](adr/0020-several-accounts-together.md)
Who reads what when two or more accounts are saved:

| Flow | Reads | Bounds |
|---|---|---|
| Grouped Live TV's rail | Each taking-part account's live category list (cached 6 h), grouped by category key on the main thread | One list per account; warmed by Home in the `background` lane |
| Opening a grouped entry | One category per account, side by side through the one scheduler (`visible` lane), under `lookup` holds | The byte guard per category; a failed or too-big member is left out with a foot line |
| Home under All accounts | Every taking-part library, whole (IndexedDB, one read per `libraryKey`, through `AccountsLibrary`); up-next series details through `AccountCatalogues` (24 h); once the rows are drawn, each account's live category list | No catalogue request for the rows (US-16 AC4). The details and the lists in the `background` lane, three accounts at a time at most |
| Movies and Series under All accounts | Each account's film or series category list; **one** category of **one** account in the grid | Non-negotiable 5 unchanged: the source switch loads one category at a time |
| The same with `US-71` (OD-24, ADR-0020 §13) | The entry's category of every account that has it, one list after another, the account in use's first | One entry held, of Movies or of Series; 10,000 copies on a TV and an iPhone, 20,000 elsewhere; the byte guard per list; an account that doesn't fit keeps the line above |
| A detail page, series page or player of another account | `AccountCatalogues.of(id)` under a `lookup` hold; the route's `?acc=` | One session per account; at most 4 lookup sessions |
| A failure with other sources | `SourceFinder`: one question to each account's index (not for a channel), then a category list and at most 2 categories per account that none has answered for; each request once, 3 servers at a time; an account that didn't answer rests 5 min | Never `listAllItems`, never a build; results in memory only (200, 12 h) |

```mermaid
flowchart LR
  F["failed (trigger code)<br/>after same-source recovery"] --> M{"playback.otherSources"}
  M -->|"off"| P0["Panel as US-51c"]
  M -->|"ask"| L["SourceFinder: other taking-part accounts<br/>(indexes first, then 3 servers at a time, visible lane)"] --> O["Panel offers ≤ 3 + Other sources…"]
  M -->|"auto"| T["Try exact copies, another server first<br/>(≤ 2 per account, ≤ 3 in all)"]
  O -->|"chosen"| S["PlaybackController.play(copy, origin)<br/>same lease, PlayHolds"]
  T --> S
  S -->|"plays"| N["Notice + source line;<br/>library writes go to origin"]
  S -->|"fails (auto)"| T
  S -->|"fails (ask): the other offers back"| O
```

UNVERIFIED: the TVs' cost of grouping a few hundred names and folding a 5,000-item category (tens of milliseconds expected on the Fold 4); the TVs come last (OD-14).

## 5. Data model

### 5.1 Identity and namespacing

| Key | Built from | Example | Used for |
|---|---|---|---|
| `AccountId` | 16 random bytes in hex (`getRandomValues`) | `9f2c…e1` | The account record, its secrets, the catalogue cache |
| `SourceKey` | `type:` + scheme + lowercase host + explicit port. No path, no credentials. | `xtream:http://provider.example:8080` | Same-host detection, cache budget |
| `LibraryKey` | The account's `SourceKey` **at creation**. Kept by "replace in place". | same | Every library record (LIB-05) |
| `ItemKey` | `libraryKey\|kind\|providerId` | `xtream:http://provider.example:8080\|movie\|12345` | Favourites, progress, item preferences |
| `indexId` | Server-side HMAC of `sourceKey` + the **catalogue fingerprint** (a hash of the sorted `(kind, categoryId, name)` triples) if G0-9 passes, otherwise `sourceKey` + username; 32 hex characters (A4, CTO m-10) | `a41b…` | Search index, v0.2 (US-37 AC4) |
| `deviceId` | 16 random bytes, created on first run | — | Later sync, perf log |

**Three scopes:**

| Scope | Key | Contents |
|---|---|---|
| **Account** | `AccountId` | Secrets, account status, catalogue cache, `indexId` |
| **Library** (≈ the provider host) | `LibraryKey` | Favourites, progress and watched state, the content-language selection and category overrides, sort choices, per-item track choices. **Never a username or password** (US-08 AC5). |
| **Device** | — | Settings (including track preferences and the UI language), the channel watched last (one, with its `LibraryKey`; `CORE-11e`), UI mode, learned format failures, logs, perf log, `deviceId` |

**Several accounts together** ([ADR-0020](adr/0020-several-accounts-together.md) §10): under All accounts a screen reads several libraries at once, each by its own `LibraryKey`; nothing is merged in storage. A record's card opens from the account in use when its `libraryKey` matches, else from the first taking-part account with that key. Two subscriptions on one host share one library, so their `ItemKey`s can be equal: comparisons across accounts use `(accountId, itemKey)`.

The catalogue cache is keyed by **account**, not by host. Two accounts on the same host may have different packages of channels, so sharing a cache could show categories the other account can't open. Because "replace in place" keeps the `AccountId`, a replaced trial account opens instantly from its stale cache.

### 5.2 Entities

| Entity | Key fields | Notes |
|---|---|---|
| `Account` | `id`, `sourceType`, `nickname`, `config` (`{ baseUrl }`), `sourceKey`, `libraryKey`, `order`, `isActive`, `status: AccountStatus`, `indexRef?: { indexId, builtAt }`, `createdAt`, `updatedAt` | No secrets in the record. On the web, the secrets live in a separate store; in a later APK, in the Keystore. |
| `SourceSecrets` | `username`, `password` (Xtream) | Only in the `SecretStore` and in the worker's session memory |
| `Favourite` | `itemKey`, `libraryKey`, `kind`, `addedAt`, `updatedAt`, `deletedAt?`, `snapshot { title, name?, image?, backdrop?, year?, num?, seriesId?, durationSec?, container?, categoryIds?, langTags?, adult? }` | Order = `addedAt` (US-25 AC2). `name`: a film's or a series' raw name, when its clean title is another text; matching across accounts reads it (`US-29b`). `backdrop`: the address of its wide picture, which only a page knows (`CORE-11e`, `UI-16`); a later write without one keeps it |
| `Progress` | `itemKey`, `libraryKey`, `kind` (movie, episode), `positionSec`, `durationSec?`, `watched`, `updatedAt`, `deletedAt?`, `seriesId?`, `season?`, `episode?`, `snapshot` | Live never creates progress (US-40 AC5). An episode's record says its `season` and `episode` once its series' details are read, and its series' year in `snapshot.year` (`CORE-20`); one written before says neither, and a later write that doesn't know the place keeps it |
| `CategoryPref` | `libraryKey`, `kind`, `categoryId`, `visibility` (`show` or `hide`), `nameSnapshot` (normalised name, to re-match after renumbering), `reason: 'user'`, `updatedAt`, `deletedAt?` | PERS-01, ADR-0019 §3. Only user overrides are stored; automatic visibility is computed from the tags and the selection. |
| `SourcePrefs` | `libraryKey`, `contentLanguages?: { fr, ar, en, sub }` (absent = first-run step not done on this host), `sort` per kind, `showAdult`, `updatedAt` | OD-01, US-26 AC3. `contentLanguages` replaces the prefix filter (`allowedPrefixes`, US-48 AC2). |
| `ItemPrefs` | `itemKey`, `audioTrack?`, `textTrack?`, `updatedAt` | US-44 AC1 |
| `Setting` | `key`, `value`, `updatedAt` | Device settings: autoplay next, UI mode override, UI language, track preferences (`playback.trackPrefs`, ADR-0019 §6), adult keyword list, warning dismissals; with ADR-0020: `playback.otherSources` (`'auto' \| 'ask' \| 'off'`, default `'ask'`), `live.allAccounts` (boolean, default `true`), `accounts.view` (`'all' \| 'one'`, default `'all'`); with `CORE-11e`: `live.lastChannel` (a `LastChannel` or null); with `UI-19c`: `start.screen` (`'home' \| 'last-channel'`, default `'home'`; stays on the device, not in the export); with `US-64`: `smart.categories` (`SmartCategories`: the household's own smart categories, the presets it hid, Home's rows; with `US-72`, all optional or beside them: the list the sections open with, the order of its languages, the entries of Salon's list that are hidden) |
| `LastChannel` | `itemKey`, `libraryKey`, `kind: 'live'`, `snapshot`, `watchedAt`, `listId?` | The value of `live.lastChannel`: the channel watched last on this device (OD-22, J1), one record, never a history and never a `Progress`. `listId`: the ID of the list it was watched from (`PlayContext.zapList`), what Up and Down walk when it is resumed; absent in a record from before 2027-01-02. Written once a channel has played 60 s without a pause, and when that channel goes on in another list; gone with the last account of its server, with Clear watch progress and with Reset app; read through `LibraryService.lastChannel` and `AccountsLibrary.lastChannel`, which hide it as the rows hide theirs |
| `CapabilityMemo` | `profileId`, `container`, `video`, `audio`, `engine`, `failedAt` | Learned failures (US-28 AC3). Missing codecs are stored as `''`, because IndexedDB keys can't contain `undefined`. |
| Catalogue cache entries | §5.3 | Disposable; categories carry their language tags |
| `LogEntry`, `PerfEvent`, `KeyEvent` | §5.3 | Diagnostics, redacted |

### 5.3 IndexedDB schemas

**`salon-library`** (durable, versioned, migrated, never evicted)

| Store | keyPath | Indexes | Notes |
|---|---|---|---|
| `meta` | `key` | — | `schemaVersion`, `installId`, `deviceId`, `createdAt` |
| `accounts` | `id` | `by_order` | |
| `secrets` | `accountId` | — | Web and webOS only. Absent in the APK (Keystore). |
| `favourites` | `itemKey` | `by_lib_kind_added` [`libraryKey`,`kind`,`addedAt`], `by_updated` [`updatedAt`] | |
| `progress` | `itemKey` | `by_lib_updated` [`libraryKey`,`updatedAt`], `by_series` [`libraryKey`,`seriesId`], `by_updated` | Continue watching and Up next |
| `categoryPrefs` | [`libraryKey`,`kind`,`categoryId`] | `by_lib` [`libraryKey`] | Content-language overrides |
| `sourcePrefs` | `libraryKey` | — | |
| `itemPrefs` | `itemKey` | — | |
| `settings` | `key` | — | |
| `capabilityMemo` | [`profileId`,`container`,`video`,`audio`] | — | |

**`salon-cache`** (owned by the worker; on a version change it is **dropped and rebuilt**, never migrated)

| Store | keyPath | Indexes | Content |
|---|---|---|---|
| `categories` | [`accountId`,`kind`] | — | `{ categories: Category[] (with langTags and about), rulesVersion (one number for the languages' and the themes' rules), fetchedAt, hash, bytes }` |
| `items` | [`accountId`,`kind`,`categoryId`] | `by_account`, `by_source_lastUsed` [`sourceKey`,`lastUsedAt`] | `{ items: ItemSummary[], rulesVersion (the title rules'), fetchedAt, hash, bytes, lastUsedAt }`, one record per category, so one read opens a screen |
| `details` | [`accountId`,`kind`,`id`] | `by_fetched` | Film or series detail, with the title rules' `rulesVersion` |
| `epg` | [`accountId`,`channelId`] | — | Now/next, 5 min |
| `oversize` | [`accountId`,`kind`,`categoryId`] | — | `{ approxBytes, seenAt }`: the category raised `CATEGORY_TOO_LARGE` on this device; expires with the category-list TTL |
| `budget` | `sourceKey` | — | `{ totalBytes }`, the 50 MB LRU budget (US-55 AC5) |

**`salon-diag`** (owned by the main thread; ring buffers)

| Store | Content |
|---|---|
| `logs` | Last 200 redacted entries |
| `perf` | Last 50 perf events (`DIAG-10`): type, item kind + id, `appMs`, `networkMs`, `settleMs`, outcome code |
| `keys` | Last 50 key events of Diagnostics' key test: `key`, `code`, `keyCode`, the mapped action (DIAG-05). No other key is recorded (US-52 AC5, 2026-12-24); the store's version 2 dropped the ones that version 1 kept |
| `counters` | Plays started, plays failed by code (M8) |

**`localStorage`** holds only `salon.boot = { v: 1, installId, uiMode? }`. It's read synchronously before the first paint, and it's used to detect evicted storage (§6.5).

Rough size: a compact `ItemSummary` is about 150–250 bytes, so caching every film category of the measured account takes about 15 MB, well inside the 50 MB budget.

### 5.4 Export file (LIB-08, v0.2)
```json
{
  "format": "salon-export",
  "schemaVersion": 1,
  "exportedAt": "2026-12-07T20:00:00.000Z",
  "app": { "buildId": "20261215-1930-3f2a9c1" },
  "settings": { "playback.autoplayNext": { "value": false, "updatedAt": 1765130000000 } },
  "accounts": [{ "sourceType": "xtream", "nickname": "Trial Monday",
                 "config": { "baseUrl": "http://provider.example:8080" },
                 "secrets": { "username": "USER", "password": "PASS" },
                 "libraryKey": "xtream:http://provider.example:8080" }],
  "sourcePrefs": [{ "libraryKey": "xtream:http://provider.example:8080", "updatedAt": 1765130000000,
                    "contentLanguages": { "fr": true, "ar": true, "en": false, "sub": true },
                    "sort": { "movie": "a-z" } }],
  "categoryPrefs": [{ "libraryKey": "xtream:http://provider.example:8080", "kind": "live",
                      "categoryId": "10", "visibility": "hide", "nameSnapshot": "example",
                      "updatedAt": 1765130000000 }],
  "itemPrefs": [{ "itemKey": "xtream:http://provider.example:8080|movie|12345",
                  "textTrack": null, "updatedAt": 1765130000000 }],
  "favourites": [{ "itemKey": "xtream:http://provider.example:8080|movie|12345", "kind": "movie",
                   "addedAt": 1765130000000, "updatedAt": 1765130000000,
                   "snapshot": { "title": "Example Title", "name": "EN - Example Title (2020) 4K",
                                 "year": 2020 } }],
  "progress": [{ "itemKey": "xtream:http://provider.example:8080|movie|12345", "kind": "movie",
                 "positionSec": 2530, "durationSec": 6000, "watched": false,
                 "updatedAt": 1765130000000, "snapshot": { "title": "Example Title" } }]
}
```
The records are §5.2's, which later sync uses too, with three differences: a favourite and a position leave out `libraryKey` (their key begins with it), a tick its `reason`, and `sourcePrefs` its `showAdult`. Dates are epoch milliseconds; `exportedAt` is ISO 8601. The schema is `core/schemas/backup.ts`, and `docs/briefs/US-41.md` §3 has the reasons.

- **In the file:** what the household has, never what it removed (no tombstone), and six settings: `playback.trackPrefs`, `playback.autoplayNext`, `playback.otherSources`, `live.allAccounts`, `display.uiLanguage`, `smart.categories`. **Not in it,** because they belong to one device: the UI mode, "Show adult categories", the accounts' view, the channel watched last, learned format failures, the hints' counters, IDs, logs and the cache.
- **`accounts`** (with credentials) is there **only** when "Include accounts (contains passwords)" is ticked. Without it nothing in the file names or opens an account; every key still names the provider's server, so the screen says to keep the file private. With or without it, a picture whose address holds a credential of a saved account is left out.
- **Size:** 5 MB at most, both ways. An export that would pass it leaves out pictures first, then the oldest positions, and says how many.
- **Import** checks the whole file before it writes: over 5 MB, not this format, a newer `schemaVersion`, or one record without what it needs, and it is refused with nothing changed. What an older version doesn't know (a field, a setting) is ignored; the number goes up only when an older reader would misread or lose something.
- **Merge:** the file fills what is missing, the newest `updatedAt` wins, nothing is removed. A favourite or a position removed here comes back; four languages on, which is what the first step saves untouched, gives way to a narrower choice; an account already here is left as it is. A date after the file's `exportedAt`, or after now, only fills a gap, so a clock that is ahead never wins; the same file twice changes nothing.
- **One transaction** over every store (`LibraryStore.runImport`): it fully succeeds or changes nothing (US-41 AC2). The new accounts' secrets are written before it, and taken out again if it fails (§4.2). Open screens follow through `LibraryStore.onStored`, without a reload.
- Records of a server that no saved account is on are kept, and shown once such an account is added. So a new origin (the Android app, a browser that lost its data) gets the household's library and its language choices back.

### 5.5 Server-side data

**v0.2 index rows file:** `/var/lib/salon/<instance>/index/<indexId>.rows`, where `<instance>` is `prod` or `staging`. It contains no credentials, and `source.invalid` stands in place of the provider's host: a device puts its account's own host back. The file is format 2: a header line of JSON (`builtAt`, the versions of the rules for titles, language tags and genres, the counts, the categories with their language tags and number of titles), then the matcher's prepared rows, then what a smart category asks (`US-64`: a title's rating, year, languages and genres, 5 bytes in all, in the order of those rows), then the items in compressed blocks of 500. Format 1 is the same without those lists: such a file answers the search and the pages until its account's next build, and no smart category (ADR-0011, AM-42). `server/companion/src/modules/search-index/DESIGN.md` §5 describes it, and `rows.ts` beside it has its types.

Files are deleted after 30 days without use. **Memory follows the ADR-0011 budget table:** the indexes in use stay resident together, within one budget, and the one unused for longest goes first; any other is reloaded from its rows file, within the table's reload limit, when it's used. An index is rebuilt at most once every 6 h per account, unless it was made by other rules than today's (ADR-0011, AM-40). The same file serves search, the smart categories and the paged category endpoint.

**Later: sync database (SQLite, sketch):**
```sql
CREATE TABLE devices (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen_at INTEGER, revoked_at INTEGER);

CREATE TABLE library_records (
  store       TEXT NOT NULL,              -- favourites | progress | categoryPrefs | sourcePrefs | itemPrefs | settings
  record_key  TEXT NOT NULL,              -- itemKey or composite key
  library_key TEXT,
  body        TEXT NOT NULL,              -- JSON, never credentials
  updated_at  INTEGER NOT NULL,           -- client timestamp (ms); LWW with updated_by as tie-break
  updated_by  TEXT NOT NULL REFERENCES devices(id),
  deleted     INTEGER NOT NULL DEFAULT 0, -- tombstone
  seq         INTEGER NOT NULL,           -- server-assigned, increasing: the pull cursor
  PRIMARY KEY (store, record_key));
CREATE INDEX library_records_seq ON library_records(seq);

CREATE TABLE presence (                   -- SYNC-05 "who is watching", SSE fan-out
  device_id TEXT PRIMARY KEY REFERENCES devices(id), account_hash TEXT, item_key TEXT,
  state TEXT, position_sec REAL, updated_at INTEGER NOT NULL);

-- Only if the owner approves SRV-11 / Q5:
CREATE TABLE vault (account_id TEXT PRIMARY KEY, nonce BLOB NOT NULL, ciphertext BLOB NOT NULL, updated_at INTEGER NOT NULL);
```

### 5.6 Credential storage per platform

| Platform | Where the secrets live | Protection | Notes |
|---|---|---|---|
| Web (v0.1): LG browser, desktop browsers | `salon-library/secrets`, for the app's origin | The browser's origin isolation plus the device's lock. **No in-page encryption**: the key would sit next to the data (PRD S2). | Masked everywhere; "Remove all accounts from this device" |
| iPhone Home Screen app | Same, in the Home Screen app's own storage | Plus iOS data protection and the passcode | Separate from Safari. Eviction checked at G0-3. |
| Android app (ADR-0021) | The app's private files, each login under a Keystore key of its own, through the bridge (`secrets.*`, `AND-03b`). IndexedDB holds only the `accountId`. | OS keystore | Never in a backup (ADR-0021 §10). A login whose key is lost is refused, not missing: that account alone is typed again (§6.5) |
| LG packaged app (Later, or v0.1 per D-9) | IndexedDB under the app's `file://` origin | App sandbox. No keystore API known (UNVERIFIED). | The PIN (`PAR-03`) is recommended |
| Data worker | Memory only, for the active session | Wiped by `closeSession` and when the page unloads | |
| Companion (v0.2) | Process memory only: ≤ 10 min for a handoff, the build's duration for an index | Never on disk or in logs; core dumps off (`LimitCORE=0`); no swap of secrets (UNVERIFIED for Node; accepted) | US-05 AC6 is checked by QA. The staging instance only ever sees the QA account. |
| Companion vault (Later; Q5 = yes, OD-37) | SQLite `vault`, XChaCha20-Poly1305 (libsodium) with a key file (mode 0600) kept outside the backup set | Disk encryption is up to the owner | Part 1 of [ADR-0025](adr/0025-salon-anywhere.md), accepted, replaces this design: its §4 (Node's own AES-256-GCM, a key file); its row 6 builds it |

### 5.7 Versioning and migrations
- `salon-library` has an integer `schemaVersion`. `onupgradeneeded` runs ordered migration functions `migrations[n](tx)`. Each one is tested against a fixture database of the previous version. **No migration deletes library data.**
- **A rollback and the way forward** (ADR-0021 §7.4, `AND-03`). An older build opens the newer `salon-library` it finds, runs no migration and writes its own records there; the newer build that comes back runs none either. So a migration only adds, stores and indexes that aren't unique, and leaves every record as it was. **What can't be lost goes in a new store, never in a new field of an existing record:** an older build writes a record with the fields it knows, so a field that a newer build added may be gone after a rollback, for good. A new field is only for what can be worked out again, and its readers do without it. `salon-diag` opens the same way; an older build deletes and rebuilds a newer `salon-cache`. **No version goes up before the build that a rollback returns to has this rule:** the builds before it (until the end of 2026) refuse a newer database, and then show no account, though nothing is lost.
- `salon-cache` and `salon-diag` are never migrated. On a version change upwards they're dropped and rebuilt.
- The export file has its own `schemaVersion`, with one importer per version.
- The companion API is versioned by path (`/api/v1`). The client reads `apiVersion` from `/capabilities` and disables any feature it doesn't understand.
- The capability table and the key maps carry a `dataVersion`, shown in Diagnostics.
- The content-language rules carry their own `dataVersion`, and so do the themes of Salon's own categories (US-72). A change of either re-reads the stored names on the next category load, with no request; nothing is migrated, and user overrides are kept. The stored list has one `rulesVersion` for the two: the languages' in the thousands, the themes' in the rest (2002). The title rules (`TITLE_RULES`) do the same for cached films, series and channels (§4.3).

---

## 6. Error handling, resilience and observability

### 6.1 Error taxonomy (closed list; DIAG-03, US-51)
```ts
interface AppError {                           // plain data: crosses the worker boundary and storage as is
  code: ErrorCode; op: OperationId;            // what the app was doing, e.g. 'play', 'load-category' (a closed list)
  httpStatus?: number; retryAfterMs?: number;
  approxBytes?: number;                        // CATEGORY_TOO_LARGE: where the byte guard stopped
  skipped?: number;                            // DATA_PARTIAL: items the adapter skipped
  details?: string;                            // already redacted; shown only under "Details"
}
/** What code throws and promises reject with. Its message holds only the code and the op. */
class AppFailure extends Error { readonly error: AppError }
/** Any caught value as a fresh AppError: the known fields of an AppFailure's error or of a well-formed
 *  AppError, never a message or another field; anything else becomes UNKNOWN for op. */
function toAppError(caught: unknown, op: OperationId): AppError;
```

| Code | Detected by | Automatic retry | Actions offered |
|---|---|---|---|
| `AUTH_REFUSED` | `auth = 0`, 401 or 403, on the account check or on a list call (TL, `CORE-04b`, #39) | **Never** | Replace, Switch account |
| `ACCOUNT_EXPIRED` | `status = Expired`, or `exp_date` before the server's time | No | Replace, Receive from phone, Switch account |
| `ACCOUNT_DISABLED` | `status` is Banned or Disabled | No | Replace, Switch account |
| `ACCOUNT_BUSY` | Stream start refused while the status is Active, by an HTTP status the engine sees (the classifier, §6.3; `BUG-PLY-13`). Never from `active_cons`, which the app shows but doesn't trust (OD-08) | **One** after 3 s (per provider, set after Gate 0) | Retry, Switch account |
| `PROVIDER_UNREACHABLE` | Timeout, DNS failure, refused connection, while online | Background: 1, 2, 4 s. User action: none, Retry button. | Retry |
| `PROVIDER_DOWN` | HTTP 5xx, Cloudflare 52x, or 429, after the scheduler's retries (429: TL, `CORE-04b`, #39); keeps `httpStatus` and `retryAfterMs` | Same (backoff only; no circuit breaker, ADR-0004 §4) | Retry |
| `DEVICE_OFFLINE` | `navigator.onLine === false` and the request failed | Waits for the `online` event | Retry |
| `NOT_XTREAM` | The account check returned HTML or something that isn't JSON | No | Edit |
| `FORMAT_UNSUPPORTED` | Engine `format`/`decode` error while the account is OK. `details` is `no picture` when the sound plays alone (`CHORE-CARDS-18`): the table has words of its own for it | Next route **once** | Open in VLC / another app, Back |
| `TITLE_REMOVED` | 404 on the stream (when it can be seen) | No | Back |
| `STREAM_FAILED` | Start failure the classifier can't pin down | Per LIVE-08 / PLY-14 | Retry, Next channel, Back |
| `COMPANION_UNAVAILABLE` | Companion unreachable (v0.2). In v0.1 a 404 on `/api/*` means "no companion", not this error. | Search: its opened categories, and the companion again after 30 s (§4.4) | Non-blocking notice |
| `HANDOFF_CODE_EXPIRED`, `HANDOFF_RATE_LIMITED` | 404/410 (unknown, expired or used code), 429 (5 wrong codes in a minute) | No | TV: New code. Phone: the code field, cleared (05 §4.3.2) |
| `STORAGE_FULL` | `QuotaExceededError` | Evict the cache and retry once | Clear cache |
| `STORAGE_LOST` | Install marker mismatch at start-up | — | First-launch screen + Import |
| `CATEGORY_TOO_LARGE` | The byte guard aborted a category above the profile's `limits.maxCategoryBytes` (ADR-0004 §7) | No (an oversize marker prevents a new download on the next visit) | v0.1: Back, with a hint to use a smaller category. v0.2: the category opens through the paged companion endpoint, so this shows only when the account has no index, the companion is down, or the category is longer than the device takes. `US-37` adds "Try Search", with the screen. |
| `DATA_PARTIAL` | The adapter skipped items | — | None (logged) |
| `UNKNOWN` | Anything else | No | Message names the operation ("Couldn't open this category"), plus Retry and Back. Never a bare "Error" (M9). |

The UI maps `code + op` to a translated message and actions in **one** table (`ui/errors.ts`). QA can trigger every row (M9).

### 6.2 Request policies (the scheduler, in the worker)

| Call | Timeout | Retries | Lane |
|---|---|---|---|
| Account check (login, replace, handoff) | 10 s | **Never** | user |
| Status refresh | 10 s | None; the next one is scheduled (≥ 30 s apart per account, by `SessionService`; the scheduler throttles nothing) | background |
| Category lists | 10 s | 3 (1, 2, 4 s) on network errors, 429 and 5xx | user, visible or background |
| Category contents | 30 s; aborted past the profile's byte limit | 3 (none after a byte-limit abort) | user or background |
| `get_vod_info` / `get_series_info` | 10 s | 2 | user |
| `get_short_epg` | 5 s | 0. After 3 failures in a row, off for 1 hour per provider (US-23 AC3). | visible, at most 2 at a time |
| Stream start | 15 s to first frame | LIVE-08 / PLY-14 | — |
| Companion `/capabilities` (v0.2) | 2 s | Once per start. While there is no answer, or a failure: again when Search opens, then 30 s after each answer until it closes (`CORE-16`). Never while Search is closed. | background |
| Companion search (v0.2) | 3 s, one request per account | 0, then the local fallback; without an answer the companion isn't asked again for 30 s | user |
| Index build: ask, status, cancel (v0.2) | 10 s | **Never** by the call. A 503 with `Retry-After` on asking: another account's build runs, ask again then (`CORE-16`) | user |
| Handoff poll (round 14) | 5 s | Every 2 s until it arrives or the code expires; a poll that fails is asked again at the next one, and after 3 in a row the screen says the helper isn't responding | user |
| Handoff open and send (round 14) | 10 s | **Never** (a second `PUT` would find the code used). A `PUT` that the companion refuses (503, in `httpStatus`) stored nothing. One with no answer (timeout, lost connection, or Caddy's own 502 or 504) may have arrived, so the phone says to look at the other device first (05 §4.3.2) | user |

- **Concurrency:** at most 4 API requests being answered at a time in the data runtime, and never more than 4 open to one server (§3.3, US-55 AC4). A request that has had nothing back after 1 s gives its slot to the next one and stays open, 24 at most; its body is read once it has a slot again (ADR-0020 §1.6). Lanes are served in priority order: user, then visible, then background. The scheduler takes a request's row (timeout, retries) from its `op`, one op per row, never from the provider's action name; the lane comes from the caller (`LoadOpts.priority` → `SourceCallOpts` → `HttpRequest.priority`), else the row's. Images (at most 6) are handled by the image pipeline on the main thread. Streams: 1, through the lease.
- **No circuit breakers** (CTO M-4, ADR-0004 §4): one provider, and the backoff already prevents bursts of retries while it's down (PRD §5.5). Add one only if a measured outage shows retry bursts.
- **Byte guard:** device requests for category contents carry `maxBytes` from the profile (§3.4.2).
- `Retry-After` is honoured, up to 8 s, when the transport can read it (`HttpResponse.retryAfterMs`). Browser fetch sees it only if the provider lists it in `Access-Control-Expose-Headers`, so on the web the 1, 2, 4 s backoff is the normal case. (PRD US-55 AC4 lists 1, 2, 4 and 8 s with "3 retries at most". We use 1/2/4 s for the three retries, and 8 s as the longest delay we accept from `Retry-After`.)

### 6.3 Classifying stream-start failures (connection limit, expiry, format)

```mermaid
flowchart TD
  F["Engine error before the first frame,<br/>or 15 s start timeout"] --> R["Release the engine first<br/>(never diagnose while a stream is open)"]
  R --> O{"Online?"}
  O -->|"no"| OFF["DEVICE_OFFLINE"]
  O -->|"yes"| H{"HTTP status visible?<br/>(hls.js only; any probe is a Gate 0 decision)"}
  H -->|"404"| GONE["TITLE_REMOVED"]
  H -->|"5xx or 52x"| DOWN["PROVIDER_DOWN"]
  H -->|"other or not visible"| A["Account check now<br/>(bypasses the 30 s throttle once)"]
  A -->|"auth 0"| AUTH["AUTH_REFUSED"]
  A -->|"Expired"| EXP["ACCOUNT_EXPIRED"]
  A -->|"Banned or Disabled"| DIS["ACCOUNT_DISABLED"]
  A -->|"unreachable"| UNR["PROVIDER_UNREACHABLE"]
  A -->|"Active"| M{"Engine error kind<br/>format or decode?"}
  M -->|"yes"| FMT["FORMAT_UNSUPPORTED<br/>next route once, remember the failure"]
  M -->|"no"| S{"A 4xx status seen?<br/>(hls.js only)"}
  S -->|"yes"| BUSY["ACCOUNT_BUSY<br/>one automatic retry after 3 s"]
  S -->|"no"| FAIL["STREAM_FAILED<br/>no status at all: the same one retry first, quietly"]
```

The thresholds and the order of the last two branches are **data** (one profile per provider), tuned after G0-5 and GA-7. The app never sends an extra "probe" request to a stream URL. Such a request could itself take the single connection. Whether a short probe is safe is a Gate 0 decision.

**Several accounts** ([ADR-0020](adr/0020-several-accounts-together.md) §3.3, §3.8): the classifier works on `ctx.accountId`, the account of the stream that failed (a copy's own), so a copy's `ACCOUNT_BUSY` concerns that account only. Its account check is `SessionService.refreshStatus(ctx.accountId, 'play-refused')`, which uses `checkDraft` for an account that isn't active. `PROVIDER_DOWN` marks no account out. html5 sees no status, so a copy that fails there is `STREAM_FAILED` and leaves its account in the automatic tries (`BUG-PLY-13`).

### 6.4 Degradation matrix

| Failure | Still works | Not available | What the user sees |
|---|---|---|---|
| Provider API down | Home (library), cached categories, search (index or cache) | Playback, fresh lists, account checks | `PROVIDER_DOWN` on Play; "Showing the list saved ‹time›" |
| Device offline | Same as above, without the companion | Playback | `DEVICE_OFFLINE` |
| Companion not installed (both channels until `INF-7`, 2026-12-21; any server without it) | Everything in v0.1 | Search and the handoff | Nothing: Caddy has no `/api` route, `/api/*` answers **404** and the client hides companion features, with no disabled button. Only the address `#/send` says that sending needs the home server (05 §4.3) |
| Companion installed, but its channel has no release yet (production since `INF-7`, until its first promote) | The same | The same | The same: Caddy has the route and nothing runs behind it, so `/api/*` answers **502**. The client takes every answer but a valid 2xx as "no companion"; only the log line differs |
| Companion API down (v0.2; static files still served) | Everything else | Whole-catalogue search, handoff, paged huge categories | "Search is limited right now". The handoff's buttons aren't shown when it was down at the start; if it stops while S04 or S05 is open, that screen says so and offers Type the details instead (05 §4.3) |
| M920q off | v0.1 and v0.2: nothing (the app can't load; accepted, Q13). The Android app: everything except whole-catalogue search, handoff, sync and the relay. | — | Browser error page; the Android app says it where a feature needs the server |
| Worker can't start | A profile known to fail GA-1 already uses `dataRuntime: 'main'` (ADR-0008 §5); there's no automatic fallback at start-up | Lists on that device | An error screen with the code; logged; shown in Diagnostics |
| IndexedDB full or unavailable | Memory-only cache; library writes evict the cache and retry | Persistence | `STORAGE_FULL` notice |
| hls.js blocked (no CORS on the stream chain) | Native engines, external player | Live in desktop browsers | Format/route message with "Copy link" |
| Image host down | Placeholders with initials | Posters | Nothing (no error) |
| EPG endpoint failing | Everything | Now/next | The programme part is simply left out (US-23 AC3) |
| Category too large for the device | Every other category | That category, in v0.1 | `CATEGORY_TOO_LARGE`; from v0.2 it opens through the companion when the account has an index |
| Classifier unsure about a category | Everything | — | The category stays visible and is listed under "Not sure" in the review list |
| Another saved account doesn't answer (ADR-0020) | The other accounts, grouped or not | That account's channels in grouped entries, its copies | A foot line in grouped Live TV ("“‹nickname›” didn't answer."); "Didn't answer" in the Other sources sheet |
| Another account expired or disabled (ADR-0020 §1.5) | Every taking-part account | That account under All accounts | The chooser marks it "Left out of All accounts"; Home's banner when it is the account in use |
| Lookup session limit reached (4) | The account in use and the sessions already open | A fifth account's lookups until one closes | Its rows or copies wait, then "Didn't answer" |

### 6.5 Storage eviction and quota
- At start-up the app compares `salon.boot.installId` (localStorage) with `meta.installId` (IndexedDB). If either is missing while the other exists, or the library is empty although `salon.boot` says accounts existed, the app shows the first-launch screen, plus "Import a backup" from v0.2, when export/import exists (PRD §5.5).
- `QuotaExceededError` on a cache write: evict 25 % of the least recently used categories, retry once, then carry on with that data in memory only. On a library write: evict the cache first, then retry. **The library is never evicted** (US-55 AC5).
- **The Android app** keeps a copy of `salon-library` in its own files (`AND-03b`): the export file without a login, every setting, and the accounts' records. Only a library that has never met that copy takes it in (a new one, or one begun again after a loss), before anything reads it; `meta.appCopy` is the mark that it has. A copy that can't be read is never written over.
- **One account's login is gone, or can't be read:** the start opens the next account that has its own, and the lost one says so in Accounts, where Replace repairs it. Only when no account has its login does the start open none.

### 6.6 Client observability
- **Logger:** levels; an in-memory ring of 500 entries; the last 200 persisted in `salon-diag`. The worker forwards its entries to the main thread. Every entry goes through the **redactor**:
  - exact strings from `secretsForRedaction()` of every saved account
  - path patterns `/(live|movie|series|timeshift)/<u>/<p>/` become `/$1/U•••/•••/`
  - the query parameters `username`, `password`, `token` and `lvtoken`
- **Performance log (DIAG-10):** spans with marks `input → request → first-frame`. **App share** = request − input − settle delay. **Network share** = first frame − request. Also: Home ready, category open, search. The last 50 events, with P50/P90 computed on demand.
- **Diagnostics screen (US-52):**
  - version and `buildId`, the platform profile and data versions (capability table, key maps, content-language rules)
  - UI mode, user agent, screen and pixel ratio
  - the device report (US-52b): one line per format, by `canPlayType`, `MediaSource.isTypeSupported` and, where it exists, `mediaCapabilities.decodingInfo`; what the capability table believes when it is the opposite. It is asked when the screen opens (a lazy part), plays nothing, sends no request and makes no `<video>`; an API that is missing, throws or stays silent for 1 s says "Not known"
  - the last engine used, companion status, cache sizes
  - the keys of the **key test**, and the last errors (code + redacted details). The root gives the input source's key log to the test alone, and only while it is open; once a Back has closed it, Back alone is still recorded for 2 s (that Back, and the second one of a TV that sends it twice)
  - **Show report as text**. Nothing is uploaded.
- **Counters** for M8: plays started, and failures per code, split into provider-side and app-side.

### 6.7 Server observability
- **Step A and v0.1:** Caddy's access log and journald only. The G0a probe beacon writes its own JSON log, `/var/log/caddy/probe-report.log` (ADR-0010 §1). The rest of this section applies from v0.2.
- **Format:** JSON lines on stdout go to journald, kept for 7 days (`MaxRetentionSec=7day`). Fields: time, level, module, **route template** (`/api/v1/handoff/sessions/:code`, never the raw path), status, duration. **No bodies and no query strings.**
- **Caddy access log:** kept for static files only; `/api/*` is logged without query strings.
- **`GET /api/v1/health`:** version, uptime, resident memory, number of indexes, those in memory and their MB, builds running, number of handoff slots; with the film database on, whether its key is there, or refused by TMDB (`tmdbKey`, `CMP-06`), which Diagnostics shows and About's notice follows. No secrets. It can be opened in a browser (PRD §5.10).
- Later adds an optional, redacted "send diagnostics report to the server" (`DIAG-07`).

---

## 7. Security and privacy

### 7.1 Trust boundaries

```mermaid
flowchart LR
  subgraph zoneDev["Device (trusted while unlocked)"]
    app["Salon client"]
    store[("Origin storage / Keystore")]
  end
  subgraph zoneLan["Home LAN (semi-trusted, guests may join)"]
    caddy2["Caddy :80 (production), :8080 (staging)"]
  end
  subgraph zoneLxc["CT 110 salon (trusted)"]
    comp2["Companion (loopback, v0.2)"]
  end
  subgraph zoneNet["Internet (untrusted)"]
    prov2["Provider (HTTP)"]
    imgh["Image hosts"]
    web["Any website the user visits"]
  end
  app -->|"plain HTTP on the LAN, WireGuard on the tailnet"| caddy2
  caddy2 --> comp2
  app -->|"plain HTTP, credentials in the URL (the provider's choice)"| prov2
  comp2 -->|"public addresses only"| prov2
  app --> imgh
  web -. "DNS rebinding or CSRF attempts" .-> caddy2
```

### 7.2 Threats and mitigations

| Asset or surface | Threat | Mitigation |
|---|---|---|
| Credentials on a device | Someone with the unlocked device or developer tools reads storage | **Accepted** (PRD S2). Masked UI, "Remove all"; Later, the APK's Keystore and the PIN. |
| Credentials of several accounts in the worker (ADR-0020) | More secrets in memory at once | Only while a hold lasts (idle close 10 min; at most 4 lookup sessions, and those being read, 24 at most); read from the `SecretStore` at open and never kept by the pool; wiped by `closeSession` and on remove or replace (`drop`); routes carry the random `AccountId` only (`?acc=`) |
| Credentials between device and provider | Sniffing on the internet (plain HTTP) | The provider's choice; out of our scope. Told honestly in Help. |
| Credentials between device and server | Sniffing or ARP spoofing on the LAN | Accepted on the home LAN. The tailnet is encrypted. **Recommendation: keep guests on the FRITZ!Box guest network**, which is isolated from the LAN. |
| Credentials on the server | Leaked through logs, disk or crash dumps | Memory only; no body logging; `LimitCORE=0`; index files carry no credentials; QA inspects logs and disk (US-05 AC6) |
| Home server | Exposure to the internet | No port forwarding; **no IPv6 exposure** on the FRITZ!Box for the container; the Proxmox guest firewall (`110.fw`) and nftables in the CT allow tcp/80 and tcp/8080 only, from the LAN range on `eth0` and from `tailscale0`. Caddy listens on all addresses, so these rules, not the bind address, control exposure (CTO C-4). Companion on loopback (v0.2). |
| Companion API | **DNS rebinding** from a malicious site in a LAN browser | Requests whose `Host` isn't one of the **four origins** (production and staging, LAN and tailnet; `SALON_ALLOWED_HOSTS`) are refused. Caddy's site addresses enforce the same list at the edge, and each companion instance accepts only its own channel's two hosts. |
| Companion API | CSRF from another origin | No cookies and no ambient authentication. State changes require `Content-Type: application/json` (so a preflight happens, and the server sends no CORS headers) and an `Origin` that is either absent or on the allowlist. |
| Companion API | Use from outside the household | Source address must be in the LAN range (from config) or `100.64.0.0/10` / `fd7a:115c:a1e0::/48` (tailnet). Checked in Caddy **and** in the app (US-58 AC3). |
| Companion index build | **SSRF**: a LAN user makes the server fetch internal URLs, such as the Proxmox UI | Outbound guard: `http`/`https` only; the host is resolved once and for IPv4 only, the address checked is the one connected to, and **public addresses only** are allowed (no RFC 1918, loopback, link-local, CGNAT or tailnet); `GET /player_api.php` only; redirects are checked the same way; response size limit (100 MB) and time limit |
| The film database, TMDB (`CMP-06`, ADR-0010 AM-56) | What the household has or watches told to a third party; the key read; an answer that harms | The home server alone asks, never a device, and only when it has the owner's key and About has TMDB's notice and logo. The address is fixed in the code, `https://api.themoviedb.org/3/`, its certificate checked, no redirect followed: nobody on the LAN names it, so the guard of the builds isn't its. What leaves is a title, its year or its TMDB number, the language to answer in, `User-Agent: Salon` and the key, in a header; never a category, an account, a provider or a title for adults. No title and no key in a log. An answer has 10 s and 1 MB, and only numbers of it are kept, 180 days at most. *(AM-84, ADR-0024 §9.2, for the actors: also the number of a film, a series or an actor when its page is opened; 2 MB; names, roles and photos in memory alone, 7 days at most; a second fixed address, `https://image.tmdb.org/t/p/`, without the key and only for a path that TMDB has just given; the device gets an ID of ours, not TMDB's number)* |
| Handoff | Guessing codes; accounts slipped onto a TV; more credentials in one message (up to 40 accounts, OD-16) | 6 digits, 10 min, 5 tries per minute per address, read once. **Reading needs the poll token,** so a guessed code can only send. The TV checks every account, shows each one with its server (partly hidden) and saves nothing before **Keep**; an update whose check fails changes nothing, and nothing is replaced without a tick. The body and the slots are bounded (32 KB, 16 codes), in memory only, never logged. Comparing user names happens on the device and is never shown or logged. |
| UI | **XSS** through provider text (names, plots, EPG) | Text-only rendering; a lint rule bans `innerHTML` and its equivalents; CSP `script-src 'self'` |
| UI | Hostile image or link URLs (`javascript:`) | Only the `http:` and `https:` schemes are accepted from provider data |
| Import file | Hostile or malformed JSON | 5 MB limit, schema validation, never evaluated, all-or-nothing |
| External player | A credential-bearing URL goes to another app | `SEC-04` warning the first time on each device |
| Supply chain | A compromised package | Lockfile with exact versions, every dependency at least 14 days old (ADR-0015), a vulnerability check in CI, few dependencies, a licence list, no GPL code in the web build without PO approval (PRD S8) |
| Content-free rule | Provider data or hosts end up in the build | The `SEC-08` build check (US-59) |
| Staging channel | Household credentials reach test builds or the QA sink | **Staging only ever uses the QA account** (OD-02 D-8). The QA sink exists only on the staging instance (v0.2). Production refuses test-mode builds, and `SEC-08` runs on every production-mode build (ADR-0009 §4). |
| G0a probe (Step A) | Report data ends up in logs | The beacon carries only the probe's redacted results (no credentials, no provider host) into a separate log file. The probe and its beacon exist for G0a; infrastructure decides when they're removed. |

### 7.3 Response headers (set by Caddy)
The same headers on both channels (production and staging):
```
Content-Security-Policy: default-src 'self'; script-src 'self'; worker-src 'self';
  style-src 'self'; img-src 'self' http: https: data: blob:; media-src 'self' http: https: blob:;
  connect-src 'self' http: https:; font-src 'self'; object-src 'none'; base-uri 'none';
  form-action 'self'; frame-ancestors 'none'
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Cache-Control: no-cache                                  (/, /version.json)
Cache-Control: public, max-age=31536000, immutable      (/r/<buildId>/*)
```
- `worker-src 'self'` (CTO C-3): the data worker and hls.js's transmuxer worker are both files served from our origin (hls.js `workerPath`). No `blob:` workers. An engine that needs one (mpegts.js) would need its own ADR.
- `media-src` keeps `blob:`, because MSE playback (hls.js) attaches `blob:` media URLs to the `<video>` element.
- `style-src 'self'`: Preact sets styles through the CSSOM, not through `style="…"` attributes, so no `'unsafe-inline'` is needed (tech stack §3.2). UNVERIFIED on webOS 6 (GA-6); the fallback is `'unsafe-inline'` **for styles only**. Tests fail on any `securitypolicyviolation` event.
- `connect-src`, `img-src` and `media-src` allow any `http:`/`https:` host, because provider hosts are whatever the user types (US-58 AC4). `Referrer-Policy: no-referrer` stops the app's address leaking to the provider and the image hosts.

**The G0a probe** (Step A, `/probe/` on the production site) is hand-written and gets its own, stricter policy, exactly:
```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' http: data:; media-src 'self' http: blob:; connect-src 'self' http:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```
It runs hls.js with `enableWorker: false`, so it starts no worker of its own. Its results go to the beacon `GET /probe/r?dev=&run=&seq=&of=&d=`, which Caddy answers with **204** and records in a JSON access log, `/var/log/caddy/probe-report.log` (ADR-0010 §1).

### 7.4 CORS
- **v0.2:** each companion instance is **same-origin** with its channel's app, so it sends **no** CORS headers at all.
- **A later APK** (`http://localhost`) and **a later `.ipk`** (`file://`, `Origin: null`): companion calls go through **native HTTP** in the APK, so no CORS is involved. For webOS (UNVERIFIED whether packaged apps are subject to CORS), the companion allows a configured origin list plus a per-device token header issued at pairing time. A bare `null` origin is never trusted on its own.

### 7.5 Input validation
- **Client:**
  - `normaliseServerUrl` accepts `http` and `https` only, and strips paths, query strings and embedded credentials into the form fields
  - the Xtream adapter validates every field it reads (§3.4.2)
  - route parameters are parsed as IDs
  - imports are validated against a schema
- **Server:**
  - every body is validated against a schema, with size limits: handoff ≤ 64 KB (1 to 40 accounts, ADR-0012 §6; 8 KB before OD-16) and at most 16 open codes per instance, index build ≤ 2 KB, a search and a smart category's page ≤ 64 KB (they carry the excluded category IDs)
  - codes must be exactly 6 digits
  - `indexId` must be 32 hex characters
  - the outbound guard from §7.2 applies

---

## 8. Extensibility guide

Each recipe lists the files touched and the tests that must pass. If a recipe needs a **change to a port interface**, write an ADR first.

### 8.1 Add a source type (example: M3U playlist, `ACC-10`, Later)
1. Create `core/sources/m3u/` with `m3uSourceFactory: SourceFactory<M3uConfig>`.
2. **Config and secrets:** `{ playlistUrl, epgUrl? }`. Move any `username`/`password` query parameters out of the URL into `SourceSecrets`, so the stored config is credential-free. Put them back in at fetch time.
3. **`sourceKey`:** `m3u:` + the normalised playlist URL **without** credentials.
4. **Capabilities:** `movieDetail: false`, `seriesDetail: false`, `nowNext: 'no'` (unless an EPG URL is set), `serverIndexable` only once the companion's index builder supports M3U. Feature modules hide what isn't available automatically (§3.4.9).
5. **Parsing:** M3U is one big file. Parse it in the worker with a streaming line parser. Split it into virtual categories (`group-title`) and cache it per category, so `listCategories` and `listItems` behave like Xtream's and **no screen changes**.
6. **Stable IDs:** `tvg-id` when present, otherwise a 64-bit FNV-1a hash of group + name + the URL without credentials. Document that renamed entries lose their favourites.
7. **UI:** register a source form module for the login screen. Teach `parsePaste` to offer "Use as Xtream" or "Use as M3U" for `get.php?…type=m3u_plus` links.
8. **Tests:** the shared **SourceProvider conformance suite** (pages, error codes, no credentials in output, redaction list, never calling `listAllItems` on a device) plus fixture tests.
9. **Register** the factory in the composition roots.
- *Stalker* follows the same recipe, with `transport: 'native-or-proxy'`. The composition root gives it a `NativeHttpTransport` (APK) or a `CompanionProxyTransport`. The latter is a new companion module, so it needs an ADR, since it means credentials pass through the server.

### 8.2 Add a platform (example: the Android app, ADR-0021)
1. `apps/android/` (`AND-02`): one Gradle project, Kotlin, no Capacitor, the web build inside. Built in GitHub Actions (OD-02 D-3).
2. **The contract between the page and the app:** `core/ports/native.ts` (messages, versions, sizes, the second lock on the stream) and `core/schemas/native.ts` (`AND-01`). Both languages test the samples of `packages/test-fixtures/salon-native/messages.json`; the fake app beside it stands in for the real one in unit tests and in Playwright.
3. `packages/platform-android/` (`AND-03`, `AND-04`) implements the ports over that bridge:
   - the `media3` engine (`presentation: 'underlay'`), with a `VideoHost` that is a rectangle (`player.layout`)
   - `HttpTransport` (`native`): `GET` through `/native/`, `POST` and `PUT` by message
   - `SecretStore` (the Keystore, `AND-03b`), `ExternalPlayerPort` (`app.openExternal`), `Lifecycle`
   - the input source without a history trap: Back is a message (ADR-0006 §4)
   - `companionBaseUrl()` from Settings → Accounts → Home server (`SET-03`; 05 §4.12.5), read at the start. The address is **never baked into the build**, so `SEC-08` still passes.
4. **Data:** `core/capabilities/android-app.ts`, the formats and the keys of `android-app-tv` and `android-app-touch`. It is apart from the web's tables, so the web doesn't download it.
5. A composition root, `apps/web/src/android/`: it waits for `hello.ok`, takes the family from it, then starts the same `app.ts`, whose platform pieces this build replaces (04 §1.5 B12). Before `hello.ok` it asks nothing of the app but that, and makes no worker. What can't start says so in words.
6. **Origin change:** the app's storage is new. The first run offers the phone-to-TV code or a file (`LIB-08`).
7. **Checks:** the port contract tests (§8.3 for engines) and the manual device checklist.

### 8.3 Add a player backend (example: mpegts.js for live `.ts` on desktop)
1. Implement `PlayerEngineFactory` in `platform-web`, loaded **lazily** with `import()`.
2. Pass the **engine contract tests**, run against a local mock stream server that counts connections:
   - `release()` guarantees no further request
   - `load()` resolves on the first frame
   - errors map to `EngineError.kind`
   - aborting through the signal works
   - two `load()` calls in a row never overlap
3. Add the route to the capability table entries where it should be preferred. This is a data change.
4. Budget: the chunk must not be part of the first download (US-43 AC2).

### 8.4 Add a feature module (example: EPG grid, `EPG-02`, Later)
1. `packages/ui/features/epg-grid/` with `module.ts` (`FeatureModule`), `model.ts` (screen model, framework-free and unit-tested) and its views.
2. `requires: { source: ['fullEpg'], server: ['epg'] }` makes the menu entry appear only when the requirements are met.
3. Data: a new `EpgRepository` in the worker or a companion endpoint. Adding a port means an ADR.
4. Focus: register a 2-D index-based grid zone (channels × time slots), so no geometry is measured.
5. Strings go in the i18n catalogue; CSS uses logical properties; the screen gets its own lazy chunk (≤ 60 KB).

### 8.5 Add a companion service
1. Create `server/companion/modules/<name>/` with routes under `/api/v1/<name>`. The guards apply automatically.
2. Advertise it in `/api/v1/capabilities.features`.
3. On the client, add the methods to `CompanionClient`, gate the feature on that capability, and **define its fallback** in the degradation matrix (§6.4).
4. Declare its memory share against the ADR-0011 budget table (the CI memory benchmark covers it) and its disk budget. **Storing credentials needs an ADR and the owner's approval (Q5).**

---

## 9. Risks and mitigations

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| AR1 | The LG browser closes the page under memory pressure | Medium | High | Budgets; parsing in the worker; compact view items; ≤ 1,500 elements; a bounded image pool; the byte guard for huge categories; the G0a go criteria (a 2,000-item category scrolls, a 5,000-item category parses). If they fail, the thin packaged app comes forward (OD-02 D-9). | Architect / QA |
| AR2 | Worker or IndexedDB-in-worker fails on a TV browser (GA-1) | Low | Medium | That profile uses `dataRuntime: 'main'`, the same Data API code (ADR-0008 §5) | Tech lead |
| AR3 | Back is delivered differently, or the history trap is ignored (GA-3) | Medium | High | `backDelivery` in the key-map data; the trap is pushed after user input; the `DIST-07` launcher bridges Back on the CHiQ; the packaged app on the LG (D-9) | Architect |
| AR4 | No CORS on the stream chain, so hls.js is unusable on desktop and in the CHiQ launcher (G0-4) | Medium | Medium | Native HLS where possible; copy link; a relay pass-through Later. A data-only change. | Architect |
| AR5 | The provider's slot is freed slowly; zaps hit "busy" (U5) | Medium | Medium | Await `release()`; the settle delay; one retry after 3 s; tunable per provider | Architect / QA |
| AR6 | Building the server index exceeds memory (24 MB JSON parse) | Medium | Medium | One budget table (ADR-0011); builds in a `worker_threads` worker with `resourceLimits`, so an out-of-memory build fails alone; a list that needs more memory than the worker has is refused before it is parsed (ADR-0011, AM-37); lists fetched one after another and released in between; a CI benchmark on the generated 71k + 8.5k catalogue fails above budget, and it exists before the search UI is built; a streaming JSON parser if the measurement says so (`QA-15`: the generated catalogue fits without one, if the worker's heap limits are set) | Tech lead |
| AR7 | The provider reacts badly to bulk list fetches from the server IP, or to API calls during playback (GA-11) | Low | Medium | At most one build per 6 h; one index shared by replacement accounts through the catalogue fingerprint (if G0-9 passes); an honest fallback to cached search; no other server-to-provider traffic in v0.2 | Architect |
| AR8 | iOS evicts the Home Screen app's storage (G0-3) | Low–Medium | Medium | The eviction canary; export/import (v0.2); sync Later | PO |
| AR9 | The UI runtime plus libraries break the 150 KB first-download budget | Medium | Medium | A size check on every PR; Preact 10 (about 6 KB); every screen and engine lazy; estimated at about 82 KB (tech stack §2.2) | Tech lead |
| AR10 | A changed address loses data (new IP, launcher, APK) | Medium | Medium | Fixed addresses (four origins, ADR-0009 §3); export/import (v0.2); sync Later; Diagnostics shows the current origin | Owner / Architect |
| AR11 | The capability table is wrong for some device | High at first | Low | Data-only fixes, learned failures, "Try here anyway", Gate 0 | QA |
| AR12 | Too much engineering for one household | Medium | Medium | Six packages, no DI framework, no message broker, an ADR for every new port, a linear-scan search. The lean plan (OD-03): no companion in v0.1, polling instead of long-poll, no circuit breakers, no sync code before sync, lean gates. | Architect |
| AR13 | Newer JS or CSS sneaks in and breaks Chromium 79 | Medium | High | Four enforcement layers (TS `lib`, compatibility lint, the build target, es-check on the output) and the Chromium 79 self-test (tech stack §1.6, §6.6) | Tech lead |
| AR14 | LAN attacks on the companion (rebinding, CSRF, SSRF) | Low | Medium | A `Host` allowlist of four origins, JSON + `Origin` checks, the outbound guard, guest Wi-Fi isolation (open question, §10.2) | Architect |
| AR15 | Tailscale in an unprivileged LXC needs TUN passthrough (UNVERIFIED on PVE 9) | Medium | Low | Documented passthrough; fallback to Tailscale on the host with a subnet route | Implementation plan |
| AR16 | hls.js no longer supports Chromium 79 | Low | Medium | Pin a version tested at Gate 0; native HLS on LG anyway | Tech lead |
| AR17 | Media3 in its own Activity duplicates player UI (controls, channel list) | — | — | **Closed** (2026-12-25): the picture is under a transparent page (`underlay`, ADR-0021 §4). The Activity stays as the way out for a device where that costs frames. | Architect |
| AR18 | The content-language classifier tags categories wrongly (OD-01) | Medium | Medium | Untagged categories stay visible ("Not sure"); per-category overrides that survive renumbering; rules as data with fixture tests; the owner checks the real category list on the device (never committed) | Architect / PO |
| AR19 | A target browser blocks our plain-HTTP origins or warns on every visit (CTO M-8) | Low–Medium | High | G0a records interstitials on every target (GA-13); the deferred HTTPS mode (ADR-0018) is designed, at an estimated 5–8 agent-days (UNVERIFIED) | Architect |
| AR20 | Track metadata is missing, or an engine doesn't expose tracks (GA-10) | High | Low | The category tags are the hint; the user can still pick tracks by hand where the engine exposes them | Architect / QA |

---

## 10. Handover

### 10.1 Constraints for the tech-stack stage
The tech lead chooses the libraries. Whatever they choose must satisfy these constraints. **Tech stack v2 meets all of them** (its Appendix B).
1. **UI runtime ≤ about 20 KB compressed** (Preact-, Solid- or Svelte-class). A React-DOM-class runtime (about 45 KB) leaves too little of the 150 KB first download for the shell, Home, the focus engine and the Xtream adapter. It must work with external stores (`get + subscribe`) and support lazy screens.
2. **Output is ES2019** for `chrome 79` and `ios_saf 16`. CSS compatibility is checked at build time (§1.3).
3. **No secure-context APIs** (ADR-0013). Lint for them.
4. A **typed RPC** layer for the worker (Comlink-like, small) and a **small IndexedDB wrapper** (or the 3.4.7 `Db` contract written in house).
5. One test runner that runs `core` in **Node** and `focus` in a DOM emulation. **End-to-end tests on desktop**, driven only by key events. A mock provider that serves placeholder fixtures.
6. **Node LTS** for the companion (v0.2), with a small HTTP framework that offers schema validation. Caddy for static files.
7. Lint rules: import boundaries (§3.1), no `innerHTML`, no literal UI strings, logical CSS properties only, compatibility checks.
8. Build tooling: size budgets, `SEC-08`, versioned asset paths (`/r/<buildId>/`), precompressed **gzip only** (browsers don't advertise Brotli over plain HTTP; CTO C-2), `version.json` with the build mode.
9. Libraries to choose: hls.js (version pinned at Gate 0), a QR code generator (lazy), an i18n library with plural rules (or an in-house one on `Intl.PluralRules`), a store or signals primitive.
10. The content-language classifier and the Arabic-aware normaliser run **identically** on the device and the server (ADR-0019).

### 10.2 Questions for the owner (architecture)
Answered on 2026-12-07 ([`decisions-log.md`](decisions-log.md)):
1. **Q5 (memory only):** yes. Credentials pass through the server's memory only, never stored (OD-02 D-10).
2. **PRD refinements A1–A5:** accepted (D-11).
3. **A dedicated container address on port 80 (Q12) and a tailnet name:** CT 110 at a reserved LAN address, and `salon.<tailnet>.ts.net` (OD-04, OD-05).

Still open, not blocking:
4. May we keep **guests on the FRITZ!Box guest Wi-Fi** (isolated from the LAN)? This closes most LAN-side attacks on the companion.

### 10.3 What this document doesn't decide
- Concrete libraries and versions: the tech stack ([`04-tech-stack.md`](04-tech-stack.md)) and [`toolchain-lock.md`](toolchain-lock.md).
- Server setup in detail (ports, firewall rules, the deploy script, the staging channel): infrastructure ([`06-infrastructure.md`](06-infrastructure.md)).
- Visual design, layout scaling and the exact focus-ring style (UI/UX stage). The architecture only provides `ui.mode`, `ui.dir` and the focus engine.
- Later details that depend on Gate 0 or the owner: the Media3 presentation mode (AR17), the vault (Q5), sync conflict UX, and whether the HTTPS mode is ever triggered (ADR-0018).

---

## Appendix A: ADR index
The authoritative list, with the amendments, is [`adr/README.md`](adr/README.md).

| ADR | Title | Status |
|---|---|---|
| [0001](adr/0001-content-free-household-only-player.md) | Content-free, household-only player | Accepted (2026-12-07) |
| [0002](adr/0002-monorepo-and-shared-core.md) | Monorepo with a shared, framework-free core | Accepted (2026-12-07) |
| [0003](adr/0003-client-side-first-with-optional-server.md) | Client-side-first; the server hosts the app and offers optional services | Accepted (2026-12-07) |
| [0004](adr/0004-source-provider-plugin-interface.md) | Pluggable sources behind `SourceProvider` | Accepted (2026-12-07) |
| [0005](adr/0005-player-abstraction-and-capability-table.md) | Player abstraction, platform engines and the capability table | Accepted (2026-12-07); table values revisited after Gate 0 |
| [0006](adr/0006-input-focus-and-back-navigation.md) | Input, focus and Back navigation | Accepted (2026-12-07); key maps revisited after Gate 0 |
| [0007](adr/0007-local-data-and-caching-strategy.md) | Local data and caching | Accepted (2026-12-07) |
| [0008](adr/0008-data-worker-for-provider-io.md) | A data worker for provider I/O | Accepted (2026-12-07); data runtime per profile fixed after G0a |
| [0009](adr/0009-delivery-per-device.md) | Delivery per device | Accepted (2026-12-07) |
| [0010](adr/0010-home-server-services.md) | Home server services | Accepted (2026-12-07) |
| [0011](adr/0011-whole-catalogue-search-index.md) | Whole-catalogue search index (and the companion memory budget) | Accepted (2026-12-07) |
| [0012](adr/0012-phone-to-tv-account-handoff.md) | Phone-to-TV account handoff | Accepted (2026-12-07); amended for several accounts (OD-16, 2026-12-21) |
| [0013](adr/0013-no-secure-context-baseline.md) | No secure context; Chromium 79 is the oldest engine supported | Accepted (2026-12-07) |
| [0014](adr/0014-ui-runtime-preact.md) | Preact is the UI runtime (Preact 10; 11 only if G0b needs it) | Accepted (2026-12-07) |
| [0015](adr/0015-toolchain-and-build-floor.md) | Toolchain and build floor | Accepted (2026-12-07) |
| [0016](adr/0016-companion-server-stack.md) | Companion server stack | Accepted (2026-12-07) |
| [0017](adr/0017-build-vs-buy-runtime-pieces.md) | Build vs buy for small runtime pieces | Accepted (2026-12-07) |
| [0018](adr/0018-https-mode-deferred.md) | HTTPS mode (deferred) | Accepted as deferred (2026-12-07) |
| [0019](adr/0019-content-languages.md) | Content languages: category classifier, track preferences, Arabic-aware search | Accepted (2026-12-07) |
| [0020](adr/0020-several-accounts-together.md) | Several accounts together: other sources, grouped Live TV and "All accounts" | Accepted (2026-12-20) |

## Appendix B: PRD maintainability requirements → architecture

| PRD §5.9 | Where it's met |
|---|---|
| E1 Platform adapters | §3.4.7 ports, §3.4.10 composition roots, ADR-0009 |
| E2 Pluggable sources | §3.4.2, §8.1, ADR-0004 |
| E3 Capabilities as data | §3.7, key maps in §3.4.6, ADR-0005, ADR-0006 |
| E4 Stable IDs, never a stream URL | §5.1, §4.5 "Never stored" |
| E5 Versioned API | `/api/v1`, `apiVersion` in `/capabilities`, ADR-0010 |
| E6 Versioned storage | §5.7 |
| E7 Tests | Conformance suites (§8.1, §8.3), core in Node, desktop key-driven end-to-end tests (§10.1) |
| E8 Command-line builds only | §10.1, ADR-0009 |
| E9 Decisions recorded | `docs/adr/` |
