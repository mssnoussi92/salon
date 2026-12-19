# 08 — CTO review of the planning set

| | |
|---|---|
| **Stage** | Independent review before implementation starts (planning only, no code) |
| **Role** | CTO / Principal Engineer |
| **Date** | 2026-12-07 |
| **Status** | v1, for the owner, the orchestrator, the PO and the tech lead |
| **Scope** | Every document in `docs/`: [`00-context.md`](00-context.md), [`01-discovery/`](01-discovery/), [`02-prd.md`](02-prd.md), [`03-architecture.md`](03-architecture.md), [`04-tech-stack.md`](04-tech-stack.md), [`05-ux-design.md`](05-ux-design.md), [`06-infrastructure.md`](06-infrastructure.md), [`07-delivery-plan.md`](07-delivery-plan.md), [`adr/`](adr/README.md) 0001–0017 |
| **Rule** | This review changes no other document. Each fix below names the document and section to change, and who owns the change. |

**Conventions.** Placeholders only: `http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet-name>`. "UNVERIFIED:" marks a claim that neither the planning documents nor this review has tested. Issue IDs: **B-** blocker, **M-** major, **m-** minor.

---

## 0. Verdict

**Conditional go. The direction is right. Feature implementation should not start until the two blockers are fixed and the owner has answered the decisions in §6.** The server bootstrap (infra §8, steps 1–12) can start as soon as the owner approves A1–A4. It doesn't depend on anything this review changes, apart from the staging ports (B-1).

What the planning set gets right is hard to get right, and it should stay:
- the owner's web-first R1 decision, carried through consistently
- a framework-free core behind ports
- the `SourceProvider` seam
- the `PlaybackController` with its single-connection lease
- the capability table and key maps kept as data
- Gate 0 as an explicit step
- the "never the full list on a device" rule
- a careful, reversible infrastructure runbook with STOP conditions
- credentials kept out of logs, fixtures and the repository

The extensibility the owner asked for is real. R2 (APK, sync, relay) and R3 (`.ipk`, M3U, EPG) slot in without rewrites.

The problems are **consistency, sequencing and size**, not architecture:
1. **Contradictions.** The documents contradict each other in more than 15 places, and there is no rule for which document wins. AI agents implement whichever version they were handed (B-2).
2. **Staging is assumed but not designed.** The delivery plan makes a staging origin a precondition for M0, Gate 0 and every Definition of Done, but no document designs it (B-1).
3. **The biggest risk is retired too late.** Whether the LG and CHiQ browsers work as app runtimes is only tested after about 21 agent-days of toolchain and infrastructure work (M-1).
4. **R1 is sized like a product for thousands of users.** It has 149 backlog items and about 225 agent-days including reserve, and the household gets nothing until M6. The toolchain and test ceremony are heavier than one household needs (M-3, M-4).

| Document | Quality | Main concern |
|---|---|---|
| 00 context | Good | Placeholder name "StreamDeck TV" clashes with a well-known hardware brand (m-15) |
| 01 discovery | Good | Was written APK-first, before the owner's web-first decision. Superseded where they differ. |
| 02 PRD | Very thorough | Too large for R1. A few acceptance criteria contradict accepted ADRs (US-12 AC4, US-18 AC1, US-62 AC1). |
| 03 architecture | Strong | Two internal slips (two vs three IndexedDB databases; CSP `blob:`). The memory budget is inherited from ADR-0011. |
| 04 tech stack | Strong, but aggressive | Very young versions, the dual TypeScript install and 19 gates (M-4, M-5) |
| 05 UX | Very thorough | "Spatial" focus inside zones contradicts ADR-0006 (m-5) |
| 06 infrastructure | Excellent | No staging design (B-1). The memory values differ from ADR-0016 (M-2). |
| 07 delivery plan | Good structure | Gate 0 comes too late (M-1). Staging is assumed (B-1). Its inconsistency list is incomplete (B-2). Agents need item briefs (M-9). |
| ADRs | Good | Marked "Accepted" while the PO decisions A1–A5 are still open. Some aren't amended for later refinements (B-2). |

### 0.1 Recommended start sequence

```mermaid
flowchart LR
  OD["Day 0–1<br/>Owner decisions (§6)"] --> CONS["B-2 consolidation<br/>precedence rule, ADR amendments,<br/>full contradiction list"]
  OD --> BOOT["Infra §8 steps 1–12<br/>CT 110, Caddy, Node, Tailscale<br/>+ staging design (B-1)"]
  BOOT --> G0A["G0a, week 1–2<br/>hand-written static probe page<br/>+ provider probes (M-1)"]
  CONS --> TOOL["M0-lite toolchain<br/>(M-4, M-5)"]
  TOOL --> K["CORE-01 contracts frozen"]
  G0A --> GO{"Go/no-go<br/>LG browser, CHiQ route<br/>(M-6, M-7)"}
  K --> M1["M1 + walking skeleton:<br/>the real build boots and plays<br/>one MP4 on both TVs (G0b)"]
  GO --> M1
  M1 --> M2["M2 browse and watch"] --> M3["M3 CHiQ"] --> M4["M4 LG"]
  M4 --> R09["0.9 to production:<br/>TVs first (M-3)"] --> M5["M5 iPhone"] --> R10["1.0"]
```

---

## 1. Blockers

### B-1 The staging origin is required everywhere but designed nowhere
- **Where:**
  - 07 §0.1 DL-6, §3.2 exit criteria 3–4, §6.2 DoD ("Deployed to the staging origin"), §7.3, `INF-1`, `INF-2`, `GZ-02`, O-7
  - 04 §1.5 B10 (one line)
  - 06: no mention in §3.1 (ports), §3.4 (Caddyfile), §3.5 (one companion unit), §4.2 ("exactly two origins"), §4.4 (tailnet policy), §4.8–§4.9 (firewalls), §5.2 (`familytv-activate` has one `current` per tree), §6.5 (memory)
  - the 07 §11.2 entry I-5 treats this as "add port 8080", which it isn't
- **Problem:**
  - There's one companion process. A "staging" companion deploy therefore replaces the production API.
  - `FTV_QA_SINK=1` on that shared process (07 §7.3) exposes the QA sink to the production origin during test windows. That contradicts "never in production" (`GZ-02`).
  - The deploy scripts have no notion of a channel.
  - The `Host` and `Origin` allowlists, `appOrigins`, the guest firewall, nftables and the tailnet policy all list only port 80. A2 and A3 would be approved on an incomplete port list.
  - A second companion doesn't fit the 512 MB `MemoryMax` budget either (M-2).
  - M0 can't meet its own exit criterion 4 ("a deliberately broken companion build on staging is reverted automatically").
- **Fix:** add §3.9 "Staging channel" to 06, owned by OPS and reviewed by the TL, **before** `INF-1` and before the owner approves A2 and A3. Recommended design (same CT, no new IP or tailnet node):
  1. **Caddy:** a second site block `http://<lan-address>:8080, http://familytv.<tailnet-name>.ts.net:8080` with the same headers. Root `/srv/familytv/web/staging`. `/api/*` goes to `127.0.0.1:8788`.
  2. **Companion:** a templated unit `familytv-companion@.service` with two instances.
     - `prod`: port 8787, `StateDirectory=familytv/prod`
     - `staging`: port 8788, `StateDirectory=familytv/staging`
     - Each instance has its own env file. `FTV_QA_SINK=1` exists **only** in `staging.env`.
     - `SEC-08` checks that the production web build has no sink client code.
  3. **Release trees:** `web/{current,staging}` and `companion/{current,staging}` symlinks.
     - `familytv-activate --channel staging|prod <buildId>`
     - **Promote** means pointing `prod` at a `buildId` already proven on staging. Nothing is rebuilt.
  4. **Allowlists:** four origins in `FTV_ALLOWED_HOSTS`, `appOrigins` and the Caddy site addresses. Port `tcp/8080` goes in `110.fw`, nftables (`eth0` LAN and `tailscale0`) and the tailnet grant. The policy `tests` deny 8788.
  5. **Memory:** raise CT 110 to 1536 MB. Production gets `MemoryMax=640M`. Staging gets `MemoryMax=384M`, and its index builds are limited to the test account (M-2).
  6. **Isolation rule:** staging never receives household credentials. Only the test account is used on staging origins (07 §7.9).
  - *Alternative, briefly:* a separate CT for staging. It isolates better but adds an IP, a tailnet node and a second runbook run. That isn't worth it for one household.

### B-2 Contradictions, no precedence rule, and ADRs marked "Accepted" while their PO decisions are open
- **Where:**
  - 07 §11.2 (I-1 to I-8) and `FND-11`, which is fourth in M0, after `FND-01` to `FND-03`
  - `adr/README.md` and the status line of each ADR ("Accepted (planning baseline)")
  - 03 §0.2 A1–A5, still "need a PO decision"
- **Problem:**
  - About 1 MB of planning text reaches agents piecemeal. When two documents disagree, an agent implements the one it was given.
  - `FND-11` lists 8 inconsistencies. The table below lists 17, and several of them touch code in M0 and M1 (CSP, compression, the focus rules, memory limits).
  - ADR-0006 already depends on PO decision A2, and ADR-0011 on A4. Calling them "Accepted" hides that.
- **Fix** (owner: TL and PO; due before `CORE-01` and `INF-1`; about 1 agent-day):
  1. **Add a precedence rule** at the top of `adr/README.md`:
     - owner decisions (00 §6 plus a new `docs/decisions-log.md`) win over everything
     - for **what** the product does: the PRD, as amended by A1–A5
     - for **how**: the newest accepted ADR, then by topic: 03 (contracts and modules), 04 (tools), 06 (server and operations), 05 (look and interaction)
     - 07 only sequences work. It never overrides a technical decision.
  2. **Run `FND-11` first in M0**, ahead of `FND-03`, with the full list below. Amend the ADRs in place, and record each amendment in `decisions-log.md`.
  3. **Change ADR statuses** to "Proposed" until the PO accepts A1–A5 and the owner answers O-1. Then mark them "Accepted".

| # | Topic | Says A | Says B | Resolution |
|---|---|---|---|---|
| C-1 | Companion memory | PRD §5.1 and ADR-0011 §6: 300 MB to build + 3 indexes of 150 MB in a 1 GB CT; 07 `CMP-03b`: "at most 3 indexes in memory" | ADR-0016 and 04 §5.3: `MemoryMax=600M`, heap 512 MB; 06 §1.3, §3.5 and §6.5: `MemoryMax=512M`, heap 384 MB | One budget table (M-2) |
| C-2 | Compression | PRD US-62 AC1 "gzip or brotli"; ADR-0010 §1; 03 §10.1(8) "precompressed br and gzip"; 06 §3.3, the §3.4 Caddyfile (`precompressed br gzip`) and the §5.2 diagram | ADR-0015 and 04 T7, B5: gzip only over HTTP | gzip only. Amend all of A. |
| C-3 | CSP `worker-src` | 03 §7.3 and the 06 §3.4 Caddyfile: `worker-src 'self' blob:` | 04 B8: the hls.js worker is self-hosted, so no `blob:` worker | `worker-src 'self'`. **Keep `media-src … blob:`**, because MSE playback uses `blob:` media URLs. |
| C-4 | Caddy binding | ADR-0010 §1 and 03 §2.5: bound to the LAN address and `tailscale0` | 06 R-1: listens on every address, with exposure handled by the firewalls | Accept R-1. Amend ADR-0010. |
| C-5 | `buildId` format | 04 §7.5: `<version>-<sha>` | 06 §5.2: `YYYYMMDD-HHMM-<sha>` | The infra format (I-1) |
| C-6 | Node on the server | 04 §5.2: tarball under `/opt` | 06 §3.5: NodeSource apt, one major | NodeSource (I-2) |
| C-7 | History entries | PRD US-12 AC4: "one history entry per screen" | ADR-0006 and 03 §3.6: an app stack plus one trap entry | Accept A2. Rewrite US-12 AC4 to keep its intent. |
| C-8 | Focus movement inside a zone | 05 §5.3 rule 2: "spatial (nearest element)" | ADR-0006 and 03 §3.4.6: index-based, no DOM geometry on hot paths | Index-based for rows, grids and lists. Geometry only inside small free-form zones (forms, dialogs), from rectangles measured once per layout. Amend 05. |
| C-9 | Number of IndexedDB databases | 03 §0.1 row 7: "two" | 03 §5.3 and ADR-0007: `ftv-library`, `ftv-cache`, `ftv-diag` | Three. Fix the summary row. |
| C-10 | Address format | PRD US-18 AC1: `http://<server-lan-address>:<port>/` | 06 §1.4, §4.2: port 80, no port in the URL (production) | No port for production; `:8080` for staging only |
| C-11 | Origins | 06 §4.2: "exactly two origins" | 07 DL-6 and §7.3: staging origins too | Four origins (B-1) |
| C-12 | QA sink | `GZ-02`: "never in production" | 07 §7.3: "the same companion with `FTV_QA_SINK=1`" | Separate staging instance (B-1) |
| C-13 | LG formats | ADR-0005 context: "LG plays MKV, AC-3 and HEVC" (stated as fact) | Discovery research and PRD G0-1: UNVERIFIED for the **browser** | Mark it UNVERIFIED in ADR-0005 |
| C-14 | Relay hardware path (R2) | 03 §2.2 container diagram: "ffmpeg + Quick Sync" | 06 R-7: VAAPI, not QSV, on UHD 630 | VAAPI. Fix the diagram. |
| C-15 | Back table | 05 §5.2 row 7: Back jumps to the top of a grid (US-14 AC3) | 07 §4.10: US-14 is cut candidate 6 | Make row 7 part of `US-12` (a Must), or state what Back does if US-14 is cut |
| C-16 | Access to the hypervisor | 00 §2 and 06 §8: SSH from the laptop already works | 07 O-4: "paste one generated public-key line, or run the commands yourself" | Owner decision §6 D-6 |
| C-17 | File name | 07 `GZ-06`: `docs/08-gate0-results.md` | This file is `docs/08-cto-review.md` | Use `docs/09-gate0-results.md` |

---

## 2. Major issues

### M-1 Gate 0 waits behind the whole toolchain; the riskiest assumption is tested last
- **Where:** 07 §3.1, §4.3 (`GZ-01` depends on `FND-07`, `INF-3` and `QA-04`), §5.3 item 3, §10.2; PRD §9.1, D11.
- **Problem:**
  - R1 rests on two untested assumptions:
    - the **LG browser** is a viable app runtime: it plays through the 302, delivers Back, survives memory pressure and keeps storage
    - some **CHiQ** route works
  - Gate 0 starts only after M0: about 21 agent-days of workspace, lint rules, CI, deploy tooling and the companion skeleton.
  - The probe page must use the "real Vite configuration", which ties the risk test to the toolchain under test.
  - If the LG browser fails, R1's delivery model changes (M-7). By then M1, about 42 agent-days, is half built against it.
  - The first contact between the **product build** and a TV is optional in M2 and required only in M3.
- **Fix:** split Gate 0.
  - **G0a (week 1–2, no toolchain):**
    - **The probe:** a hand-written probe page, `tools/gate0-probe/` (one HTML and one ES2017 JS file, under about 400 lines, no build). It's served from CT 110 at `/probe/` right after bootstrap step 9 (Caddy), before any household data exists on that origin. It **clears its own storage** at the end.
    - **What it covers:**
      - G0-1 to G0-3, G0-10 to G0-12
      - GA-1, GA-3, GA-4, GA-5, GA-7
      - GI-2
      - the new checks in m-12
      - the key log
    - **Alongside it:** `GZ-03` provider probes from the laptop.
    - **Owner facts on day 1:** Q1, Q2 and Q4. Q1 alone decides the engine floor.
  - **G0b (in M1):** GT-2 and GT-5 use the real build. **Add an M1 exit criterion:** the production build boots on both TVs, survives a 2,000-item category, and plays one MP4 through the real route (a "walking skeleton").
  - **A go/no-go meeting** (PO, TL, owner, 20 minutes) right after G0a, with the criteria in M-6 and M-7.
  - This removes `FND-07` and `QA-04` from the Gate 0 critical path.

### M-2 The companion's memory budget is contradictory and too tight; the build is measured too late
- **Where:** C-1 above; ADR-0011 §6; ADR-0016; 04 §5.3; 06 §1.3, §3.5, §6.5, GI-7; 07 `CMP-03b`, `CMP-04` (M3), DR-19.
- **Problem:**
  - 300 MB (build) + 3 × 150 MB (resident) is 750 MB. Neither 512M nor 600M holds that.
  - 06 §1.3 estimates the worst case at about 650 MB, which already exceeds its own 512M limit.
  - The real measurement (`CMP-04`) comes in M3, after the search feature is built.
  - With one vCPU, a synchronous `JSON.parse` of 24 MB plus row building blocks the event loop. The handoff long-poll and search stall for about a second or more per build (UNVERIFIED estimate).
  - A staging instance (B-1) also needs memory.
- **Fix:** one budget table, owned by the TL, in an amended ADR-0011. Infra and tech stack reference it instead of repeating numbers.

  | Item | Budget |
  |---|---|
  | Companion idle | ≤ 100 MB |
  | Index build peak, including the raw JSON | ≤ 300 MB |
  | Resident index | ≤ 100 MB each. **At most 1 in R1**; others reload from the compact rows file on disk (target < 1 s). Raise to 2 only if reloads are measured above 1 s. |
  | Production companion | `MemoryMax=640M`, `--max-old-space-size=512` |
  | Staging companion | `MemoryMax=384M`, `--max-old-space-size=256`, test account only |
  | CT 110 | **1536 MB, 2 cores** (`cpuunits` 200 stays). The host has about 31 GB and 8 threads (06 §6.5). |

  - Run index builds in a `worker_threads` worker, so the API stays responsive.
  - Move the measurement left: in M1 or M2, a CI job runs the real build code on the `QA-04` generated catalogue (71k films + 8.5k series, about 31 MB) and **fails above the budget**. `CMP-04` on CT 110 then only confirms the result.

### M-3 R1 is too large; the household gets nothing until M6
- **Where:**
  - PRD §3 (R1 size: "91 IDs, 68 Must") and §5.1
  - 07 §3.1, §10.1: 149 items, about 177 agent-days + about 47 reserve. "9–12 weeks" is itself marked UNVERIFIED.
- **Problem:**
  - For one household, the first useful release comes after every device, every Should that survives the cut line, the iPhone, the 4-hour endurance runs and the 60 fps video protocol.
  - The value loop that matters, "replace the expiring account on the TV and watch", is complete at M3/M4. It then waits for M5 and M6.
  - Scope risk grows with time (DR-16).
- **Fix:** two release points, no new scope.
  - **0.9 "TVs first"** goes to production after M4, with a TV-only subset of M6:
    - `REL-01` for the TVs
    - `REL-03`
    - `REL-05`
    - deploy and rollback rehearsed
  - **1.0** after M5 (iPhone) and the rest of M6.
  - **Move to after 0.9:**
    - `US-41` export/import, unless G0 shows TV storage eviction
    - `US-52b`
    - `US-29`
    - `US-44`
    - `US-35`
    - the 60 fps video protocol, unless the `DIAG-10` numbers are borderline
  - The PO re-ranks at the G0a go/no-go.
  - Expected effect: the household watches on both TVs several weeks earlier (UNVERIFIED estimate: 3–4 weeks).

### M-4 Over-engineering for one household
- **Where:** 04 §1.3, §1.7, §6, §7.4, §7.6 (G1–G19); 07 `FND-04` to `FND-09`, §6.2 DoD, §7.2, §7.7; ADR-0008 and ADR-0017 (worker twin); ADR-0007 §5 (sync seams); ADR-0012 (long-poll); 07 `CORE-06` (circuit breakers).
- **Problem:** each piece is defensible alone. Together they make a toolchain and test regime sized for a product team, run on a slow laptop by agents whose throughput is unknown. Examples:
  - dual TypeScript
  - lefthook, commitlint and git-cliff
  - knip, licence and audit checks on every PR
  - seven custom lint rules
  - "one E2E check per user-visible acceptance criterion" in three or four Playwright projects
  - nightly performance runs with a "10 % worse than the 7-night median opens a P2" policy
  - a worker **and** an in-process twin, with parity tests on every PR
  - sync seams before sync exists
  - circuit breakers for one provider
  - a long-poll channel that needs two Gate 0 checks (GA-8, GI-6) to meet a 3-second target that 2-second polling already meets
- **Fix** (TL decides; the saving is roughly 15–25 agent-days, rough estimate, UNVERIFIED):
  1. **TypeScript 6 only** in R1 (M-5). Add TS 7 when typescript-eslint supports it.
  2. **Per-PR gates:**
     - format, lint (with the safety rules), types, dependency-cruiser, unit and component tests
     - build, size budgets, es-check, `SEC-08`
     - E2E for the **P1 journeys only**
  3. **Nightly:** knip, `pnpm audit`, licences, axe, the Chromium 79 self-test (keep: it guards the hardest constraint) and perf ×6.
  4. **Drop** commitlint and lefthook. A pre-push `pnpm verify:fast` plus a PR-title check is enough. git-cliff runs at release only.
  5. **Lint rules:** keep `no-secure-context-api`, `no-list-all-items-on-device`, `no-raw-stream-url-log` and `no-jsx-literal-text`. Replace `no-flex-gap` and `no-style-string` with Stylelint and compat checks.
  6. **E2E scope:** one E2E per P1 journey and per TV-only behaviour (Back, focus, zap). Other acceptance criteria are proven at component or unit level.
  7. **Worker:** after G0a, pick **one** default per profile and keep the in-process path only as a test transport. If GA-1 passes on both TVs, ship the worker only and drop the parity gate.
  8. **Sync:** keep `updatedAt` and tombstones (cheap, and they avoid a migration). Defer the `changesSince`/`applyRemote` code to R2.
  9. **Handoff:** 2-second polling only. Drop long-poll, `flush_interval -1`, GA-8 and GI-6.
  10. **Scheduler:** defer circuit breakers. Keep the concurrency limit, timeouts and backoff.
  11. **Performance:** perf regression checks at milestone exits, not a nightly P2 trigger.

### M-5 Toolchain versions are very young and not independently verified
- **Where:** 04 §1.1 (version manifest), §1.3 (dual TypeScript), §0.2 T1–T3; ADR-0014, ADR-0015; 07 `FND-02`, `FND-03`, DR-13.
- **Problem:**
  - The manifest claims "verified 2026-12-07". Several pins were released days before planning:
    - pnpm 12.26.0 (2026-12-02)
    - Vite 8.4.1 (2026-12-02)
    - Preact 11.3.0 (2026-12-05)
    - typescript-eslint 8.75.0 (2026-12-07, the planning day itself)
  - Compatibility pairs are asserted, not proven: Preact 11 with `@preact/preset-vite` 2.10.6, and typescript-eslint with the aliased TS 6 API.
  - **UNVERIFIED:** this review didn't re-check any version in 04 §1.1.
  - DR-13 lists fallbacks but keeps the newest choices as the default.
- **Fix:**
  - **Make the conservative choice the default:**
    - TypeScript 6 only
    - the newest pnpm and Vite releases that are **at least 14 days old**, enforced with pnpm's `minimumReleaseAge` (UNVERIFIED that the setting keeps that name in the pinned pnpm major)
    - Preact 10 unless G0b shows Preact 11 is needed for size. The budget has room: 150 KB first JS.
  - `FND-02` writes the versions resolved from the registry into `docs/toolchain-lock.md`, and the TL signs it off.
  - The M0 empty-app run is the proof, as 07 already says.

### M-6 The CHiQ route should be decided, not left conditional
- **Where:** PRD G0-2, Q3, `DIST-07`; ADR-0009; 06 §5.3, §8.4 (CT 112: 4 cores, 6 GB, 32 GB); 07 DL-2, `INF-4`, `US-18d`, DR-09.
- **Problem:**
  - Android TV browsers commonly:
    - turn the D-pad into a mouse cursor
    - swallow Back
    - can't hand a URL to VLC
    - don't keep a launcher shortcut
  - Comparing 2–3 sideloaded browsers costs owner time and probably ends in `DIST-07` anyway (UNVERIFIED, but RK1 is rated Medium/High).
  - The conditional path also brings in a 6 GB build CT and a signing ceremony mid-M3, on the critical path.
  - The launcher contains no app code, so it respects the owner's "R1 is the hosted web app" decision.
- **Fix:**
  - **Plan `DIST-07` as the default CHiQ route.** The browser becomes the fallback if G0a shows a browser that passes every G0-2 check.
  - **Build the unsigned APK in GitHub Actions** (if Q-T1 is yes) and sign it on the laptop. Use **CT 112 only if there's no hosted CI.**
  - **The launcher:**
    - loads the stored Salon origin (production for the household; staging for G0b and QA, OD-02 D-8)
    - allows cleartext traffic to every host through its network security config (`base-config`), because the provider's API, stream hosts and posters are plain HTTP on hosts the user types; it keeps the page on the stored origin in code (`shouldOverrideUrlLoading`, bridge only on that origin). (amended 2026-12-07 by the tech-lead review: "cleartext for that host only" would block playback, because Android applies the rule to every request the WebView makes)
    - bridges Back and media keys, and VLC intents
    - shows a "server unreachable" screen
  - **Two G0a checks:**
    - the CHiQ's system WebView version (UNVERIFIED that it's auto-updated on this model)
    - `apksigner`/`zipalign` on the laptop (UNVERIFIED, 06 §5.1)
  - **Keystore:** create it in M0 with its two offline copies, so M3 isn't blocked.

### M-7 The LG browser has no go/no-go criteria and no costed fallback
- **Where:** PRD G0-1, RK2; ADR-0009; 06 §5.4, GI-9; 07 DR-02, DR-03, O-23.
- **Problem:**
  - "Bring the `.ipk` forward" is the fallback for the highest-impact risk, but it has no trigger, no cost and no schedule.
  - It needs an LG developer account, Developer Mode, a keep-alive whose CLI syntax is UNVERIFIED (GI-9), and acceptance that a lapse **deletes the app and its data**.
  - None of this is in the R1 forecast.
- **Fix:**
  - **Write these go criteria** into PRD §9.1 and decide them at the G0a go/no-go. The LG browser is viable only if **all** of these hold:
    1. Live HLS and MP4 play through the 302.
    2. Back reaches the page (as `popstate` or keydown 461) without leaving it.
    3. A 2,000-item category scrolls and a 5,000-item category parses without a page reload.
    4. IndexedDB survives a TV power-off.
    5. FamilyTV opens in ≤ 3 presses from the TV's Home (bookmark or pin).
  - **If any of 1–4 fails:** add a conditional `WOS-ipk` item. It's a thin packaged shell that opens the hosted origin, plus the `SRV-14` keep-alive and the watchdog. Rough cost: about 3 + 2 agent-days and 30 minutes of owner setup. The owner must accept the lapse risk (§6 D-9).
  - **UNVERIFIED:** that a webOS packaged app can load a remote `http://` origin and keep its IndexedDB between launches. Test it in G0a if the owner creates the developer account early.

### M-8 Plain HTTP has no exit path while browsers move to HTTPS by default
- **Where:** ADR-0013; 06 §4.6, GI-2, §5.5; discovery research item 8; PRD G0-3.
- **Problem:**
  - The infra design handles Safari's HTTPS upgrade attempts well: port 443 sends an instant reset, and `ts.net` isn't HSTS-preloaded.
  - Google announced that Chrome would turn on "Always Use Secure Connections" by default for **public** sites in Chrome 154 (October 2026), with private addresses exempt (Sources). Whether the rollout happened as announced is UNVERIFIED.
  - Whether `familytv.<tailnet-name>.ts.net`, which resolves to `100.64.0.0/10`, counts as "private" for Chrome is **UNVERIFIED**. If it doesn't, the laptop (and any Chromium-based browser used on the tailnet) shows a warning interstitial. Per the announcement, the warning isn't repeated for a site the user visits regularly.
  - There's no designed way out if a target browser later refuses plain HTTP for our origins.
- **Fix:**
  - **Add to G0a:**
    - open both origins in current desktop Chrome and Edge with default settings, and record any interstitial
    - repeat on the CHiQ WebView or browser
  - **Write ADR stub "HTTPS mode (deferred)":**
    - a Tailscale certificate (which makes the tailnet name public through Certificate Transparency)
    - a same-origin proxy for the API and streams through the M920q (`SRV-12`)
    - an origin migration through export/import
    - a rough cost (about 5–8 agent-days, UNVERIFIED)
    - a trigger: any target browser blocks our origin, or warns on every visit
  - **Owner (§6 D-14):** accept plain HTTP as the R1 baseline on that basis.

### M-9 Agents can't execute work items from 1 MB of cross-referenced documents
- **Where:** 07 §1.2, §5, §6.1 DoR; all documents (about 1 MB of Markdown in total).
- **Problem:**
  - Each backlog row cites IDs spread across six documents and several ADRs. An implementation agent can't load the whole set, and partial loading is how the B-2 contradictions turn into divergent code.
  - The DoR requires "a link" but not a self-contained brief.
  - The non-negotiable rules are scattered across PRD, ADR and infra sections:
    - no real credentials
    - the Chromium 79 floor
    - no secure-context APIs
    - never `listAllItems` on a device
    - never two streams
    - the staging-only test account
- **Fix:**
  1. **`AGENTS.md` at the repository root (`FND-10`):** the non-negotiables (one line each, linked), the precedence rule (B-2), the lane map and the command list (`pnpm verify:fast`, `pnpm verify`).
  2. **Add a DoR item: a brief per work item**, `docs/briefs/<ID>.md`, written by the TL or PO when the item becomes Ready. Two pages at most:
     - the goal
     - the acceptance criteria, **copied** rather than linked
     - the exact contracts and types
     - the doc sections that apply
     - files and lane
     - the test plan, budgets and privacy notes
  3. **Size limits:** L items with design judgment (`US-11a` focus engine, `UI-04` virtualiser, `PLY-01a`, `CMP-03a`) start with a **design PR** (interface plus tests, no implementation) reviewed by the TL. Within that rule, the plan is executable. The lanes, the contracts-first step, the review-by-another-agent rule, the mock provider and the QA sink are well designed for agents that can't see a TV.

---

## 3. Minor issues

| ID | Where | Problem | Fix |
|---|---|---|---|
| m-1 | PRD US-62 AC1; ADR-0010 §1; 03 §10.1(8); 06 §3.3, §3.4, §5.2 | Brotli still listed (C-2) | gzip only, everywhere |
| m-2 | 03 §7.3; 06 §3.4 Caddyfile | `worker-src blob:` contradicts B8 (C-3) | `worker-src 'self'`; keep `media-src blob:` for MSE |
| m-3 | PRD US-18 AC1 | `:<port>` in the production address (C-10) | No port on production |
| m-4 | 03 §0.1 row 7 | "Two IndexedDB databases" (C-9) | Three |
| m-5 | 05 §5.3 rule 2 | "Spatial" inside zones contradicts ADR-0006 (C-8) | Index-based, as C-8 says |
| m-6 | 05 §5.2 row 7 | Depends on US-14, a cut candidate (C-15) | Move row 7 into US-12 |
| m-7 | ADR-0005 context | LG browser format support stated as fact (C-13) | Mark it UNVERIFIED until G0-1 |
| m-8 | 03 §2.2 diagram | "Quick Sync" against VAAPI in 06 R-7 (C-14) | VAAPI |
| m-9 | 07 `GZ-06` | `docs/08-gate0-results.md` collides with this file (C-17) | `docs/09-gate0-results.md` |
| m-10 | ADR-0011 decision 1; 03 §0.2 A4 | `indexId` = HMAC(host, username). With trial accounts replaced often (00 §1), every new account triggers a fresh 24 MB download and a full build. | If G0-9 passes (same stream IDs across accounts on one panel), key the index on the host plus a catalogue fingerprint, and reuse it across accounts. Exclusions and the adult flag stay per request. |
| m-11 | PRD US-26 AC4; 03 §3.4.2 `listItems`; 07 `GZ-03` | The largest single category is unknown. Xtream can't page, so a 20k-item "All films" category would be downloaded whole on a TV (UNVERIFIED that one exists). | `GZ-03` records the largest category per kind. Add a device guard: above a size or item threshold (the TL sets it from G0a heap numbers), show the category through a paged companion endpoint built from the index. Otherwise suggest Search. |
| m-12 | PRD §9.1; 03 §1.4 | Missing Gate 0 checks | Add: (a) an API call (`user_info`, a list) from another IP **while a stream plays** doesn't break the stream or count as a connection; (b) IndexedDB survives a TV power-off on the LG and the CHiQ; (c) unmuted playback starts after a zap or autoplay-next without a fresh gesture; (d) the Chrome HTTPS interstitial (M-8) |
| m-13 | 07 DL-10, O-4; 06 §8 | An AI agent with root SSH on the hypervisor is the most sensitive permission in the project | Runbook steps run only in an owner-approved window, from a logged script (`infra-push.sh`), with the transcript committed to the milestone report (since OD-12 the transcripts stay on the laptop, git-ignored, and the report quotes reviewed lines). No new keys on `pve1` (§6 D-6). |
| m-14 | 07 §7.7, §6.2 | Hundreds of E2E specs on a slow laptop invite flakiness (DR-14) | Covered by M-4 items 2 and 6 |
| m-15 | 00 §1 ("Working name: StreamDeck TV") vs PRD Q11 ("FamilyTV") | "Stream Deck" is a well-known product name in the streaming-hardware market (UNVERIFIED trademark scope) | Adopt "FamilyTV" (§6 D-12). Update 00 §1. |
| m-16 | 06 §6.3 | Health-check failures are logged, but nobody is told | Accept for R1. The Diagnostics screen shows companion status. Revisit with Q17. |

---

## 4. The risky areas, one by one

| Area | Adequately specified? | What's good | Gap | Action |
|---|---|---|---|---|
| **Playback per platform** | Mostly | One `<video>` element and a `PlaybackController` lease; the original URL re-requested on every attempt (fresh 302 token); the capability table as data; learned failures; "Try here anyway"; engine contract tests with connection counters; the Gate 0 format matrix | The LG browser formats are stated as fact in ADR-0005; a "plays without sound" result (AC-3 on Chrome) is hard to detect at runtime; no check that API calls leave a running stream alone | m-7, m-12 (a), (c). The owner's yes/no sound answers in G0a feed the capability rows. |
| **Focus navigation** | Yes, with one contradiction | An in-house index-based engine, zones with memory, a history trap for Back, key maps as data, LG pointer mode, cursor-mode browsers covered | UX "spatial" vs ADR "index"; `US-11a` is an L item on the critical path | C-8; design PR first (M-9) |
| **24 MB catalogue** | Yes on devices, weak on the server | `listAllItems` is banned on devices by a lint rule and a runtime guard; per-category fetches in a worker; the full lists only on the companion | The memory budget contradicts itself; the build blocks a one-core event loop; it's measured in M3; daily rebuilds with trial churn; the largest category is unknown | M-2, m-10, m-11 |
| **Mixed content and plain HTTP** | Yes for R1, no exit path | Everything is `http:`, so there's no mixed content; port 443 resets instantly; `ts.net` isn't preloaded; no secure-context APIs, enforced by lint | Chrome's HTTPS-by-default and the CGNAT "private" question; no costed HTTPS mode | M-8 |
| **LG Developer Mode** | Yes for R3, no for an early fallback | 1000-hour facts, the keep-alive timer, the watchdog, a manual fallback, the data-loss warning | No trigger or budget if the LG browser fails; the CLI extend syntax is UNVERIFIED (GI-9) | M-7 |
| **Credential storage** | Yes | Credentials live in the `SecretStore` (an IndexedDB store without in-page encryption, which is honest given no `crypto.subtle`) and in worker memory; the redactor; server memory only, ≤ 10 min for the handoff; no credentials in index files, logs or fixtures; storage and disk inspections in QA | Inherent and accepted: Xtream puts credentials in every stream URL, and the provider's API is plain HTTP on the internet anyway. A LAN handoff over plain HTTP adds little risk beyond that. Export with "include accounts" writes credentials to a file. | Keep it as designed. Keep guests on the isolated guest Wi-Fi (06 §4.5). The export warning stays mandatory (US-41). |

---

## 5. Claims this review couldn't verify

These are load-bearing. Each needs a named check before it's relied on.

| Claim | Where | Check |
|---|---|---|
| Every version and release date in the manifest | 04 §1.1 | `FND-02` registry report (M-5) |
| The LG browser plays MKV, AC-3 and HEVC | ADR-0005 | G0-1 |
| Index build peak ≤ 300 MB with plain `JSON.parse` | ADR-0011 §6; 06 §1.3 | CI benchmark on `QA-04` data (M-2) |
| `ares-launch … -p "extend=true"` resets the Developer Mode timer | 06 §5.4 | GI-9 (R3, or G0a if `.ipk` comes forward) |
| `familytv.<tailnet-name>.ts.net` isn't upgraded or flagged by Safari and Chrome | 06 GI-2; this review M-8 | G0a |
| AI-agent throughput ("9–12 weeks") | 07 §10.1 | Re-forecast after M1 (DL-12) |
| A webOS packaged app can host a remote `http://` origin and keep its storage | This review M-7 | G0a, optional |
| The CHiQ's system WebView is recent and auto-updated | This review M-6 | G0a (user agent from the probe) |

---

## 6. Decisions the owner must make

Recommended answers are given. "Before" says what each answer unblocks.

| # | Decision | Recommendation | Before |
|---|---|---|---|
| D-1 | Approve the **two release points**: 0.9 with both TVs in production after M4, then 1.0 with the iPhone (M-3) | Yes | M0 |
| D-2 | **CHiQ route:** the tiny WebView launcher (`DIST-07`) as the default instead of comparing sideloaded browsers. It means creating an APK signing key with two offline backups now (M-6). | Yes | M0 (keystore), G0a |
| D-3 | **Private GitHub repository with Actions** (Q-T1, O-2). It hosts CI and builds the unsigned launcher APK. Replaced by OD-12: a public repository `salon`, the private one kept as `salon-archive`. | Yes | M0 |
| D-4 | **Staging:** allow port 8080 on the LAN and the tailnet, a second companion instance, and raising CT 110 to **1.5 GB RAM and 2 cores** (B-1, M-2) | Yes | Infra A2/A3, `INF-1` |
| D-5 | **Server approvals A1–A4** (06 §0.3): container addresses free and outside the DHCP pool; the datacenter firewall on with the host firewall explicitly off; merge the tailnet policy and approve the tagged node; nightly backups to `local` | Yes to all | Bootstrap |
| D-6 | **How agents reach the hypervisor:** your existing laptop SSH, used only in windows you approve, with logged scripts; or you run the commands yourself | Approved windows, logged | Bootstrap |
| D-7 | **Device facts on day 1:** LG model and webOS version (Q1), CHiQ model and Android version (Q2), iOS version and VLC (Q4) | Answer now | G0a |
| D-8 | **Test accounts:** a dedicated QA account, separate from the family's (O-15). Do successive trials keep the same host (Q10)? | Dedicated QA account | G0a |
| D-9 | **If the LG browser fails the go criteria (M-7):** accept the packaged LG app in R1, which needs an LG developer account and a Developer Mode session that must be renewed every 1000 hours (if it lapses, the app and its data are deleted) | Yes, conditionally | G0a go/no-go |
| D-10 | **Credentials in server memory only** for the handoff and index builds (Q5, O-9) | Yes | M3 |
| D-11 | Accept the **PRD refinements A1–A5** (03 §0.2) and the LG-before-iPhone order (07 DL-3) | Yes | `CORE-01` |
| D-12 | **Product name:** "FamilyTV" instead of the placeholder "StreamDeck TV" (m-15) | FamilyTV | M1 (branding) |
| D-13 | **Children:** do they use the TVs unsupervised? If yes, the PIN moves into R1 (Q7) | Your answer decides | M2 |
| D-14 | **Plain HTTP as the R1 baseline:** accept a possible one-time browser warning on the laptop, with HTTPS mode as a costed later option (M-8) | Yes | G0a |
| D-15 | **iPhone:** keep Tailscale always on (VPN On Demand) so the app always opens | Yes | G0a |
| D-16 | **Standing approval for app deploys** by the unprivileged deploy user. Every hypervisor or root change still asks you (O-10). | Yes | M0 exit |

---

## 7. What happens next

1. The orchestrator sends §6 to the owner as one batch. D-4 to D-7 come first, because they unblock the bootstrap and G0a.
2. The TL and PO run the B-2 consolidation and write the B-1 staging section into 06. The orchestrator re-runs this review's checks on the diff only (C-1 to C-17 closed).
3. OPS runs infra §8 steps 1–12. PLT writes the hand-written G0a probe. QA runs the `GZ-03` probes.
4. The G0a go/no-go settles the LG and CHiQ routes. Then `CORE-01` is frozen, and M1 starts with the walking-skeleton exit criterion.

---

## 8. Sources (checked 2026-12-07)
- Google, "HTTPS by default" (Chrome 147 for Enhanced Safe Browsing users, Chrome 154 for everyone; private sites excluded from the default warnings): https://blog.google/security/https-by-defau/
- SecurityWeek, "Chrome to turn HTTPS on by default for public sites": https://www.securityweek.com/chrome-to-turn-https-on-by-default-for-public-sites/
- heise, "Chrome to warn about HTTP connections by default from 2026": https://heise.de/-10962985
- Everything else in this review refers to the planning documents themselves, by section.
