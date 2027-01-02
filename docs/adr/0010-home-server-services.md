# ADR-0010: Home server services

- **Status:** Accepted (2026-12-07)
- **Related:** context §4–§6; PRD D2, `SRV-*`, `SEC-03`, US-58, US-62, §5.6, §5.10; architecture §2.4–§2.5, §6.4, §6.7, §7; ADR-0003, ADR-0011 (memory budget), ADR-0012, ADR-0016, ADR-0018; infrastructure §3 (and §3.9, staging channel); decisions log OD-02 D-4, OD-03, OD-05

## Context
- The M920q runs Proxmox VE 9.3.1 with 8 threads and about 31 GB of RAM; it had no guests before this project (OD-05).
- The lean plan (OD-03) slices the server work:
  - **Step A and v0.1:** static hosting only (the G0a probe page, then the web app), with a production and a staging channel.
  - **v0.2:** the companion API (search index with a paged category endpoint, phone-to-TV handoff), with a production and a staging instance.
  - **Later:** sync, the MKV relay, a catalogue cache, an EPG service, an image proxy, the webOS Developer Mode keep-alive and APK distribution.
- Everything must be reachable only on the LAN and the tailnet, light, robust (it starts on boot and restarts itself) and simple to run for one person.
- The delivery plan needs a staging origin for every Definition of Done, and staging must never touch production data or the household's credentials (CTO B-1).

## Decision
1. **CT 110 `salon`** (unprivileged, **2 cores, 1536 MB of RAM**, disk per infrastructure §1.2, starts on boot; OD-02 D-4) runs:
   - **Caddy** (official apt repository), from Step A, with two sites:
     - **production**, port 80: `http://<lan-address>` and `http://salon.<tailnet>.ts.net`. It serves `/srv/salon/web/releases/<buildId>/` at `/r/<buildId>/`, plus `index.html` and `version.json` from the `web/current` symlink. In Step A it also serves the hand-written G0a probe at `/probe/` (from `/srv/salon/probe/`) with its own CSP (architecture §7.3), and answers the probe's result beacon `GET /probe/r?…` with **204 and no body**, writing a JSON access log for `/probe/r*` to `/var/log/caddy/probe-report.log`.
     - **staging**, port 8080: the same two names on `:8080`. Same releases folder; `index.html` and `version.json` from the `web/staging` symlink.
     - **Caddy listens on all addresses** (CTO C-4, infrastructure R-1). Binding to the tailnet address fails when `tailscaled` starts after Caddy. Exposure is controlled instead by the Proxmox guest firewall (`110.fw`), nftables in the CT (tcp/80 and tcp/8080 only, from the LAN range on `eth0` and from `tailscale0`), the tailnet policy, and the site addresses, which act as the `Host` allowlist.
     - Precompressed **gzip only** (CTO C-2; browsers don't advertise Brotli over plain HTTP, ADR-0015). Security headers per architecture §7.3.
     - **v0.1:** `/api/*` answers 404 on both sites; the client treats that as "no companion" (ADR-0003).
     - **v0.2:** `/api/*` goes to `127.0.0.1:8787` from the production site and to `127.0.0.1:8788` from the staging site.
   - **tailscaled** in kernel TUN mode inside the CT, so the server sees the client's real address. If that doesn't work in an unprivileged LXC on PVE 9 (UNVERIFIED), the fallback is Tailscale on the host with a subnet route. No Tailscale on the host otherwise (OD-05).
   - **From v0.2: the companion API** (Node LTS from NodeSource, shared core; ADR-0016) as a **templated systemd unit `salon-companion@.service`** with two instances:

     | Instance | Port | State | Env file | Memory |
     |---|---|---|---|---|
     | `prod` | `127.0.0.1:8787` | `StateDirectory=salon/prod` | its own (infrastructure §3.9) | per the ADR-0011 budget table |
     | `staging` | `127.0.0.1:8788` | `StateDirectory=salon/staging` | its own; **the only one with `SALON_QA_SINK=1`** | per the ADR-0011 budget table |

     Both run as an unprivileged user with `Restart=on-failure`, `MemoryMax`, `LimitCORE=0`. Neither listens on anything but loopback.
2. **The companion is a set of modules** under `/api/v1/<module>`, each one advertised in `GET /api/v1/capabilities` (`features.*`, `apiVersion`, `buildId`, `serverTime`, `appOrigins`):

   | Module | Release | Stores |
   |---|---|---|
   | `health`, `capabilities` | v0.2 | Nothing |
   | `handoff` (ADR-0012) | v0.2 (first item) | Memory only, 10 min TTL |
   | `index` (ADR-0011): search plus the paged category endpoint | v0.2 lite | Index rows files without credentials; credentials in memory only while a build runs |
   | `tmdb` (`CMP-06`, ADR-0024 §9; no route: it works beside `index`) | v0.2 | TMDB's answers about titles, numbers only, 180 days at most; its key is read from a file. *(AM-84, ADR-0024 §9.2: routes of its own, for the actors of a title and for an actor; names, roles and photos in memory alone, 7 days at most)* |
   | `qa` (QA sink for test runs) | v0.2, **staging instance only** | Test reports in its state directory |
   | `sync` (SQLite, Server-Sent Events for presence) | Later | Library records, devices, presence. **No credentials** unless the vault is approved. *(AM-88, ADR-0025 part 1: the library and the devices first, `SYNC-01`, sealed; presence later; the accounts with its row 6)* |
   | `relay` control | Later | Session table in memory |
   | `catalogue` (nightly pre-cache) | Later | Per-category compact JSON files; **needs the vault (Q5)** |
   | `epg`, `images` | Later | Caches |

   In v0.1 there is no QA sink. If QA needs device reports from staging before v0.2, the recommended stopgap is a Caddy-only beacon on the **staging site only**, using the same mechanism as the probe beacon (204 plus a JSON access log); OPS and QA confirm it in infrastructure §3.9. Production never has a QA sink or beacon.
3. **Guards common to every module:**
   - Source address must be in the LAN range or the tailnet (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`). Checked in Caddy and again in the app.
   - The `Host` header must be one of the **four origins** (`SALON_ALLOWED_HOSTS`; protects against DNS rebinding). Each instance accepts only its own channel's two hosts.
   - State-changing requests must be JSON, with an `Origin` that is absent or on the same allowlist (CSRF).
   - Body size limits; per-address rate limits.
   - An **outbound guard** for anything fetched on a user's behalf: public addresses only, redirects checked, size and time limits (SSRF). The film database (AM-56) isn't fetched on a user's behalf: its one address is fixed in the code.
   - **The staging instance never receives household credentials.** Only the dedicated QA account is used on staging origins (OD-02 D-8).
4. **Logging:**
   - JSON lines on stdout go to journald, kept for 7 days.
   - Routes are logged as templates.
   - **No request bodies, no query strings, no credentials, no full stream URLs.** The one deliberate exception is the probe beacon log in Step A, whose query carries the probe's redacted report (no credentials, no provider host).
   - `/api/v1/health` reports version, uptime, memory, number of indexes, builds running and handoff slots.
5. **The relay (Later) runs in a separate LXC, CT 111 `salon-media`,** with `/dev/dri/renderD128` passed through and ffmpeg using **VAAPI** on the UHD 630 (not Quick Sync, which isn't supported on Gen 9.5 graphics by the current runtimes; CTO C-14, infrastructure R-7). Most work is a remux that needs no GPU. It writes HLS segments to tmpfs, stores nothing, and keeps at most **one upstream stream per account** (`SRV-05`). It's controlled by the companion and reached through Caddy (same origin as the app).
6. **Credentials at rest on the server need the owner's approval (Q5) and a separate ADR** (vault: libsodium XChaCha20-Poly1305 with a key file). *(AM-88: both are there, OD-37 and part 1 of [ADR-0025](0025-salon-anywhere.md), whose §4 replaces this vault by Node's own AES-256-GCM, with a key file.)* Until its row 6 is delivered, every feature that needs stored credentials (nightly pre-cache, account sync) stays off.
7. **Operations:**
   - one command to deploy or roll back a channel: `salon-activate --channel staging|prod <buildId>` (symlink switch plus a health check; infrastructure §5.2)
   - **promote** = point production at a `buildId` already proven on staging; production refuses test-mode builds (ADR-0009 §4)
   - the deploy user has standing approval for app deploys; root or hypervisor changes still ask the owner (OD-02 D-16)
   - nightly backups to `local` (D-5 A4); an off-box target is a later item (OD-05)

## Consequences
- **Positive:**
  - Small and isolated; nothing else on the host changes.
  - v0.1 needs only Caddy: nothing to crash, nothing to patch beyond the OS.
  - Staging and production are fully separated (origins, storage, companion processes, credentials) inside one CT.
  - A companion crash doesn't stop the app loading.
  - Each service can be switched off on its own.
  - The client discovers features at run time.
- **Negative:**
  - From v0.2, three processes plus Tailscale to run (Caddy, two companion instances).
  - The TUN passthrough needs Proxmox configuration (infrastructure §1.6).
  - The guards add a little code and configuration.
  - Listening on all addresses puts the whole exposure burden on the firewall layers; a mistake there is the main risk, so the bootstrap runbook verifies them.
- **Follow-up:** infrastructure §3 writes the Caddyfile, the units, nftables and the deploy scripts; §3.9 the staging channel. The Node HTTP framework is Fastify (ADR-0016).

## Alternatives considered
- **Binding Caddy to the LAN address and `tailscale0`:** rejected (CTO C-4). It fails at boot when `tailscaled` comes up after Caddy; firewalls and the `Host` allowlist give the same protection with more layers.
- **One Node process that also serves the static files:** rejected. A crash or memory leak in the API would take the app down, and v0.1 would need Node for nothing.
- **A separate container for staging:** rejected (CTO B-1). An extra IP, tailnet node and runbook for one household.
- **nginx instead of Caddy:** an equally valid choice. Caddy is preferred for its short configuration and built-in support for precompressed files.
- **A full VM, or Docker inside an LXC:** rejected as heavier than needed.
- **Running on the Proxmox host directly:** rejected. It mixes the hypervisor with application services and widens the blast radius.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted. Caddy listens on all addresses; exposure by the guest firewall, nftables, the tailnet policy and the `Host` allowlist (C-4). gzip only (C-2). Production (`:80`) and staging (`:8080`) sites from Step A; `/probe/` and its beacon on the production site. v0.1 = Caddy only (`/api/*` → 404); companion from v0.2 as `salon-companion@prod` (8787) and `@staging` (8788), QA sink in staging only. Four-origin `Host` allowlist; staging never sees household credentials. Memory numbers moved to the ADR-0011 table. Relay uses VAAPI (C-14) in CT 111 `salon-media`. CT 110 is 2 cores / 1536 MB. Names per OD-04. | OD-02 D-4, D-5, D-8, D-16; OD-03; OD-04; OD-05; CTO B-1, C-1, C-2, C-4, C-11, C-12, C-14, M-2 |
| 2026-12-25 | **The companion asks a third party, TMDB; no decision is reversed.** Until now it only asked the providers' servers that a device named. With the owner's key, and TMDB's notice and logo in About, it now asks `api.themoviedb.org`, over HTTPS, one request at a time and 4 a second at most, about films and series that lack a genre, a year or a rating. **What leaves the house is titles only:** a title, its year or its TMDB number, and the key; no account, no provider, nobody's habits, and nothing about a title for adults. The answers are numbers, kept 180 days at most in the instance's state folder and in no backup. The work is a worker's, like a build's, and never beside one. Drafted by BE-1; accepted when the pull request is approved | `CMP-06` PR 4; OD-29 item 3, OD-31; ADR-0024 §9; AM-49, AM-56 |
| 2027-01-02 | §1's table, the row of `tmdb`: with the actors it has routes, and words and photos in memory: ADR-0024 §9.2. | AM-84; `UI-23` |
| 2027-01-02 | §2's row of `sync`, §6: the library and, later, the accounts are kept on the home server, sealed (ADR-0025 part 1, accepted). The guards and the four origins (§3) and the relay (§5) don't change: part 2 of that ADR, which would change them, is only proposed. | OD-37; ADR-0025; AM-88 |
