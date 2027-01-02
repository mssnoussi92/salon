# 07 — Delivery plan and test strategy

| | |
|---|---|
| **Stage** | Delivery planning (no application code yet) |
| **Role** | Delivery Lead (the orchestrator) with the QA Lead |
| **Date** | 2026-12-07 |
| **Status** | **v2**, rewritten 2026-12-07 for the lean release plan ([`decisions-log.md`](decisions-log.md) OD-03) and the CTO review (B-1, B-2, M-1, M-3, M-4, M-9). It replaces v1 completely; Appendix B says what happened to every v1 item. **Amended 2026-12-08** for [OD-08](decisions-log.md) (no G0a device sessions, no go/no-go, no QA agent) and for the plan changes of the `CORE-01` freeze (PR #13). **Amended 2026-12-21** (`DOC-0012b`) for OD-14 to OD-17: the Fold 4 phase, rounds 12 to 14, has its own table (§4.9), and the phone-to-TV handoff (V2.0 rows 1–2, V2.1) comes forward into round 14. **Amended 2026-12-22** (`DOC-R15`, `DOC-R14`): round 14 as merged and round 15's technical part; then for OD-19: round 15's screens; then for OD-20 and OD-21: §6; then for OD-22: §6.1 (`UI-12`). **Amended 2026-12-23** (`DOC-R15b`): round 15 complete (§4.9); then (`DOC-LOOK-1`): the look's first items and the index builds as merged, the search in every account (§5, V2.2); then for OD-24: one card per film right after the search (§5 rows 14a and 14b), and OD-25 and OD-26: what the household sees of it. |
| **Precedence** | This document **only orders work**. It never overrides 02–06 or an ADR (precedence rule in [`adr/README.md`](adr/README.md)). If it seems to, the other document wins and this one gets fixed. |
| **Inputs** | [`decisions-log.md`](decisions-log.md) OD-01 to OD-26, [`02-prd.md`](02-prd.md) v2, [`03-architecture.md`](03-architecture.md) v2, [`04-tech-stack.md`](04-tech-stack.md) v2 with [`toolchain-lock.md`](toolchain-lock.md), [`05-ux-design.md`](05-ux-design.md) v2, [`06-infrastructure.md`](06-infrastructure.md) v2, [`adr/`](adr/README.md) 0001–0020, [`08-cto-review.md`](08-cto-review.md) |
| **Feeds** | The orchestrator; every implementation agent, through [`AGENTS.md`](../AGENTS.md) and the briefs in [`briefs/`](briefs/README.md); QA; the owner |

**How to read this document**
- **IDs from other documents:** `US-xx` stories and feature IDs such as `ONB-02` (PRD); Gate 0 checks `G0-x` (PRD §9.1), `GA-x` (03 §1.4), `GT-x` (04 §9.2), `GI-x` (06 §9), `UV-x` (05 §10.1); infrastructure tasks `INF-1` to `INF-7` (06 §10.2).
- **IDs introduced here:** backlog items `FND-` (foundations), `CORE-` (shared core), `CMP-` (companion, v0.2), `PLY-01x` (playback enablers), `UI-` (shell and design system), `GZ-` (Gate 0 tasks), `QA-` (test infrastructure and device runs), `PLT-` (Android and iPhone), `WOS-` (LG), `WSK-` (walking skeleton), `REL-` (release); `DL-` delivery decisions, `DR-` delivery risks, `O-` owner inputs. A backlog row named after a story (`US-20`) is the UI and glue for that story.
- **IDs are stable.** v1 IDs are kept where the item survived; a split item gets a letter (`US-18d`, `US-18e`). The v1 playback rows `PLY-03`, `PLY-04` and `PLY-05` are renamed `PLY-01c`, `PLY-01d` and `PLY-01e`, because those IDs are PRD feature IDs (`PLY-05` is built-in subtitles).
- **Sizes:** S ≈ 0.5, M ≈ 1.5, L ≈ 3.5 agent-days (§4.0). An **agent-day** is about one day of focused work by one developer. It isn't a calendar promise (§12).
- **Releases:** Step A, v0.1, v0.2, Later (OD-03). "Later (was R2)" is the old order; §6 replaces it.
- **Placeholders only:** `http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet>`.
- **UNVERIFIED:** a planning assumption nobody has tested yet.

---

## 0. Summary

**The plan in one paragraph.** Salon ships in four steps (OD-03). **Step A** builds CT 110 (Caddy with a production site on port 80 and a staging site on 8080) and runs **G0a**: the owner opens the hand-written probe page at `/probe/` on the LG, the CHiQ, the iPhone and the laptop, and the laptop runs provider probes with the QA account. A 20-minute **go/no-go** then fixes the LG and CHiQ routes. **v0.1 "Watch"** is the static web app; the server runs Caddy only. It has seven milestones: **M0** a lean toolchain; **M1** the core, accounts and the **walking skeleton** (G0b, the real build on both TVs); **M2** browse and watch, with the content-language step, automatic audio and subtitles and French menus; **M3** the CHiQ launcher; **M4** the LG; **M5** production for both TVs; **M6** the iPhone and desktop. **v0.2** adds the companion, as a production and a staging instance: **phone-to-TV login first**, then whole-catalogue search with Arabic-aware matching, export/import, fast scrolling and the device report. Everything else is **Later**.

Up to five AI agents work in parallel lanes after a contracts-first step, each item from a brief of at most two pages. Nothing automated touches the real provider. The QA account is used on the staging origins only (plus once, by the Step A probe). The household's accounts only ever meet production.

**Status on 2026-12-07.** The planning set is consolidated (`FND-11` done; decisions log OD-06). Built, and tested on the laptop only: `infra/` (`INF-1`), the G0a probe (`GZ-01`), `AGENTS.md` and the brief template (`FND-10a`). **Next:** `INF-3`, runbook steps 2–12 (§3).

**Since OD-08 (2026-12-08).** The owner dropped the G0a device sessions (`GZ-05`) and the go/no-go (`GZ-08`), and there is no QA agent: the owner tests the real app on staging, the web app first and the TVs when the owner chooses. Every G0a setting took a starting value (decisions-log OD-08), and `CORE-01` froze with them (PR #13). The QA lane's engineering items moved to BE-1, FE-1 and OPS (§7.1); a role or risk owner still written as QA in this document falls to that lane or to the orchestrator. Where this document still describes the probe sessions, the go/no-go, G0b's device session or the QA lane, OD-08 wins (precedence rule). **Next:** the M1 wave (§13).

### 0.1 Key delivery decisions

| # | Decision | Why |
|---|---|---|
| DL-1 | **Milestones are acceptance points, not phases.** A lane may start work for a later milestone early. A milestone closes only when its exit criteria are met and the owner has seen the demo. | All lanes stay busy without blurring what "done" means. |
| DL-2 | **The Android TV runs Salon as the Android app of [ADR-0021](adr/0021-android-app.md)**, the same app as the phone's (OD-22; amended 2026-12-25). `AND-00` to `AND-05a` replace the `DIST-07` launcher (`US-18d`, `US-18e`). The test app on the TV stays until `AND-02`'s build replaces it. | The page is in the APK and Android's player is under it: a launcher gives neither. |
| DL-3 | **TVs first** (OD-03, D-11): the CHiQ (M3), then the LG (M4), then production for both TVs (M5), then the iPhone (M6). | The household's daily pain is on the TVs. The CHiQ comes first because its route has a native bridge we control. The LG's big risks are retired earlier, by G0a and G0b, so M4 is mostly hardening. |
| DL-4 | **G0a runs in Step A, on a hand-written probe with no toolchain** (CTO M-1). M0 toolchain work may run in parallel; only the `CORE-01` freeze waits for the go/no-go. **OD-08:** only the provider run happened (`GZ-03`); the device sessions and the go/no-go were dropped. | The riskiest assumptions are tested in week 1, not after weeks of tooling. |
| DL-5 | **Contracts first.** `CORE-01` (ports, domain types, error codes, Data API, capability profile, launcher bridge) was frozen on 2026-12-08 (PR #13) with OD-08's starting values, after the TL's review and one agent from each consuming lane. OD-08 replaced the go/no-go it was to wait for. | It carries the values G0a would have decided (`dataRuntime`, `limits.maxCategoryBytes`, `backDelivery`), marked "OD-08 default; revisit after the owner's device test", and five agents can code against fakes from M1's first day. |
| DL-6 | **All pre-release testing uses the staging channel** (`:8080`, LAN and tailnet). In v0.1 staging was **static only** (Caddy; `/api/*` answers 404) until `INF-7` (2026-12-21); it runs the companion since. Staging only ever sees the QA account (D-8). **Promote** points production at a `buildId` staging has shown; nothing is rebuilt (06 §3.9). | Storage belongs to the origin, so test data can't touch the household's library, and production serves exactly the bytes QA tested (CTO B-1). |
| DL-7 | **No automated test talks to the real provider.** CI uses anonymised fixtures and a mock provider that enforces the single-connection rule. | Accounts expire, allow one stream and may block repeated logins. CI must be deterministic and hold no credentials. |
| DL-8 | **Shoulds come last in each milestone and follow the PRD cut order** (§4.8). Musts and the owner's never-cut list are never cut. | Late milestones shrink by dropping Shoulds, never by breaking a Must. |
| DL-9 | **Work-in-progress cap: 5 implementation agents.** One item per agent, one branch and git worktree per item, review by a different agent. | Hosted CI exists (D-3), but the laptop is slow and review by a second agent is the main quality control. |
| DL-10 | **Server changes:** anything as root, on `pve1` or in a container's system files runs only through `infra/bin/infra-push.sh`, in an owner-approved window, with a transcript (OD-02 D-6). App deploys by the unprivileged `deploy` user are pre-approved (D-16). | The owner's "do it cleanly" condition, without asking for every deploy. |
| DL-11 | **Device sessions are run by the owner** from scripted checklists, ≤ 60 min each. Results come back without hand-copying: Step A through the probe beacon `/probe/r`; v0.1 through the staging QA beacon `/qa/r` from test-mode builds (`QA-09`); v0.2 through the staging QA sink (`GZ-02`). Agents use adb on the CHiQ only with the owner's OK (O-17). | Agents can't hold a remote or see a TV; the owner's time is the scarcest resource. |
| DL-12 | **Re-forecast after v0.1 M1** with measured throughput (§12). Until then every estimate here is UNVERIFIED. | Nobody has measured how fast AI agents deliver on this toolchain and laptop. |
| DL-13 | **Lean process** (CTO M-4, OD-03): per-PR gates only for what protects the TVs and privacy; the rest nightly; timing budgets judged at milestone exits; E2E per PR only for P1 journeys and TV-only behaviour; no commitlint, no lefthook; git-cliff only at release. | Sized for one household and a slow laptop. |
| DL-14 | **Agents work from `AGENTS.md` plus one brief per item** (`docs/briefs/<ID>.md`, ≤ 2 pages; CTO M-9). L items with design judgment start with a **design PR** reviewed by the TL. | Agents can't load 1 MB of cross-referenced planning; partial loading is how contradictions become divergent code. |
| DL-15 | **Only the orchestrator merges.** All agents act through the owner's single GitHub login, and GitHub refuses an approval from the PR's own account, so a review is a comment ending in a verdict line (§1.2). | Keeps "reviewed by a different agent" real and auditable. |

### 0.2 Roadmap
> **Order changed by [OD-14](decisions-log.md) (2026-12-19).** The work now finishes one device at a time: the Fold 4 (Android phone and tablet) first, then the companion (v0.2), the iPhone, the CHiQ (M3), and the LG (M4) last, then perhaps the APK. Several accounts together (other sources, grouped Live TV) and the player's touch gestures come forward into the Fold 4 phase. The diagram below shows the original order.
>
> **Changed again by [OD-16](decisions-log.md) (2026-12-20), for the handoff only.** Phone-to-TV login, now with several accounts at once, comes forward into **round 14**, beside the rest of the Fold 4 phase: the companion skeleton (`CMP-01`), the handoff (`CMP-02`, `CORE-17`, `US-05a`, `US-05b`) and the server extension (`INF-7`, in its own owner window). `QA-15`, `GZ-02`, whole-catalogue search and the rest of v0.2 keep their place after the Fold 4. [OD-17](decisions-log.md) adds previous and next film (`US-70`) to the same round. The rounds and their items are in **§4.9**.
>
> **Every remaining feature has a place since [OD-20](decisions-log.md) (2026-12-22):** the new look right after round 15, then the rest of the plan in OD-14's order, then films and series, then five more phases. **Since [OD-33](decisions-log.md) (2026-12-26) five features come first, one at a time;** the Ramadan evenings of OD-21 are the fifth. The whole order is in **§6**.
>
> **The device order changed again with [OD-22](decisions-log.md) (2026-12-22).** The TV is the target: the Fold 4 stays the first test device, **the CHiQ comes next, as the Android app** ([ADR-0021](adr/0021-android-app.md), which replaces §4.4's launcher), before the companion's next items and the iPhone; the LG stays last.

```mermaid
flowchart LR
  subgraph A["Step A"]
    A1["INF-3<br/>runbook steps 2–12"] --> A2["GZ-03 provider run<br/>(device sessions dropped, OD-08)"]
    A2 --> GO{"OD-08<br/>starting values<br/>(replaced GZ-08)"}
  end
  M0["v0.1 M0<br/>lean toolchain<br/>(parallel to Step A)"] --> M1
  GO --> M1["M1<br/>core, accounts,<br/>walking skeleton,<br/>the owner's test"]
  M1 --> M2["M2<br/>browse + watch,<br/>languages, tracks, FR"]
  M2 --> M3["M3<br/>CHiQ launcher"] --> M4["M4<br/>LG"] --> M5["M5<br/>TVs in production<br/>0.1.0"]
  M5 --> M6["M6<br/>iPhone + desktop<br/>v0.1 complete"]
  M6 --> V2["v0.2<br/>companion: handoff →<br/>search (Arabic-aware) →<br/>export/import"]
  V2 --> L["Later"]
  M1 -.->|LG fails a criterion 1–4 at the first TV test, D-9| IPK["WOS-04 packaged LG shell<br/>in M4"]
```

---

## 1. Team and working agreement

### 1.1 Roles

| Role | Code | Who | Responsibilities |
|---|---|---|---|
| Owner | — | The household owner (human) | Decisions; root and hypervisor windows; device sessions; the QA account; **testing the real app on staging** (OD-08); acceptance (§11) |
| Delivery Lead / orchestrator | DL | AI agent | Owns this plan. Makes items Ready (briefs from the TL and PO), assigns lanes, **merges PRs**, deploys to staging and promotes (pre-approved), batches owner questions, writes the weekly note and milestone reports. **The only agent that runs `infra-push.sh`**, and only in an approved window. |
| Product Owner | PO | AI agent | Scope, acceptance criteria, story briefs, the cut decisions, the content-language rules (data), Gate 0 scope effects |
| Architect / Tech Lead | TL | AI agent | Contracts, ADRs, technical briefs, design-PR reviews, approval of contract, security, infrastructure and dependency changes, `toolchain-lock.md` sign-off |
| UX designer | UX | AI agent | Screen questions, French strings (draft), design QA at M3–M6 |
| QA Lead and QA | QA | **No agent since OD-08** | The owner tests the real app. Fixtures and the mock provider moved to BE-1, the E2E harness to FE-1, the Chromium 79 self-test to OPS; `docs/qa/`, `docs/09` and defect triage to DL (§7.1) |
| Frontend | FE | 2–3 AI agents | **FE-1:** shell, focus engine, design system. **FE-2, FE-3:** feature screens. |
| Platform / Android | PLT | AI agent | `PlaybackController`, engines and track preferences, `platform-web`, capability and key-map data, the `DIST-07` launcher, iPhone playback |
| webOS | WOS | AI agent | LG profile, Magic Remote pointer, LG memory; the packaged LG shell only if D-9 triggers |
| Backend | BE | 1–2 AI agents | **BE-1:** sources, data, worker. **BE-2:** domain (including content languages) and services. Both own the companion in v0.2. |
| DevOps | OPS | AI agent | Toolchain, CI, gates, `infra/` scripts, deploy tooling. The orchestrator runs the runbook scripts. |

### 1.2 Git and pull-request workflow (agents)
1. **One item, one branch, one worktree.** Branch from `main` as `<type>/<id>-<slug>` (`feat/us-20-zapping`, `chore/fnd-03-workspace`). Branches live ≤ 2 days and are rebased on `main` daily.
2. **Pull request to `main`** on the GitHub repository `salon` (public since OD-12, which replaced OD-02 D-3). The title follows Conventional Commits (checked by `tools/check-pr-title`, gate G18). The body carries `Refs: <ID>` and the PR template checklist. Screenshots and traces use mock data only.
3. **CI green** on the per-PR gates (§9.2).
4. **Reviewed by a different agent** than the author. The reviewer ends a `gh pr review --comment` with `Verdict: approve` or `Verdict: changes`, signed with its role. The TL's verdict is required on contract, security, infrastructure and dependency PRs.
5. **Merged by the orchestrator only** (squash; the PR title becomes the commit message), when CI is green and an approving verdict from someone other than the author exists. Agents never push to `main`, never force-push another agent's branch and never merge their own PR. GitHub branch protection enforces this if the owner's plan offers it for private repositories (UNVERIFIED: GitHub Free doesn't). Otherwise the pre-push hook refuses a push to `main` (`FND-06`), and the rest is a working agreement.
6. **Deploys:** the orchestrator deploys `main` to the staging channel at least once a day (`scripts/deploy.sh --channel staging`) and promotes a proven `buildId` (`ssh salon salon-activate --channel prod <buildId>`). Both run as the unprivileged `deploy` user and are **pre-approved** (OD-02 D-16).
7. **Root, `pve1` or a container's system files need the owner:** a reviewed script in `infra/runbook/`, run only through `infra/bin/infra-push.sh` in an approved window, with a transcript reviewed and kept on the laptop, git-ignored, and summarized in the next report (OD-02 D-6 as changed by OD-12 item 4, 06 §8.1; transcripts before OD-12 are in the private `salon-archive`). The window opened on 2026-12-07 covers runbook steps 1–12 only.
8. **Contracts** (`core/ports`, branded IDs, the Data API, error codes, `core/schemas`, the `SalonHost` launcher bridge) change only in a contract PR reviewed by the TL and one agent from each consuming lane. A port change also needs an ADR.
9. **Dependencies:** only lane L1 edits the catalog and the lockfile, one dependency PR at a time, with the TL's approval and the 14-day rule (`toolchain-lock.md`).

### 1.3 States of a work item

```mermaid
stateDiagram-v2
  [*] --> Backlog
  Backlog --> Ready: Definition of Ready (§8.1), brief written
  Ready --> InProgress: agent, lane, branch assigned
  InProgress --> InReview: PR open, CI green
  InReview --> InProgress: Verdict changes
  InReview --> Merged: Verdict approve, merged by the orchestrator
  Merged --> OnStaging: next staging deploy of main
  OnStaging --> DevicePending: needs a real-device check
  DevicePending --> Done: passed in the next owner session
  DevicePending --> InProgress: failed on the device
  OnStaging --> Done: Definition of Done (§8.2)
  Done --> Accepted: shown at the milestone demo
```

### 1.4 Cadence, tracking and reporting
- **Continuous flow (Kanban)** with the cap from DL-9. No sprints.
- **Daily:** the orchestrator sweeps blocked items and the PR queue and deploys `main` to staging; it also triages the owner's new defects (OD-08: no QA agent).
- **Per milestone:** a kickoff (briefs for the first wave written, lanes assigned), a mid-point checkpoint (M1.1 walking skeleton; M2.1 Browse, M2.2 Watch), an exit review with the owner demo and a one-page **milestone report**: done and carried over, exit criteria with evidence, measured budgets, defects by severity, risk changes, the next owner asks, the forecast. Reviewed infrastructure transcripts go with it.
- **Weekly:** one short status note to the owner. All owner questions are **batched** into it.
- **Tracking:** GitHub Issues and a Project board on `salon`. One issue per backlog row, labelled `step:*`, `milestone:*`, `lane:*`, `size:*`, `pri:*`; the issue links the brief.

---

## 2. Steps and milestones at a glance

| Step / milestone | Goal | Depends on | Planned agent-days (+ reserve) | Owner time |
|---|---|---|---|---|
| **Step A** | CT 110 up with both channels; G0a on four devices; go/no-go (the device part and the go/no-go dropped, OD-08) | Approvals (given 2026-12-07), the QA account file | 7.5 remaining (+2) | ≈ 3 h, plus 5 min eight days later |
| **v0.1 M0** Lean foundation | An empty app passes every per-PR gate; deploy, promote and rollback work; contracts frozen | Step A runbook (deploys); the `CORE-01` freeze (done, OD-08) | 15.5 (+3) | 10 min |
| **M1** Core, accounts, walking skeleton | Real login and accounts on the desktop; the walking skeleton on staging, tested by the owner (OD-08: the web app first, the TVs when the owner chooses) | M0 | 56.5 (+10) | The owner's test + 15 min demo |
| **M2** Browse and watch | Every viewer task in desktop TV mode, English and French, with the language step and automatic tracks | M1, the owner's test of the walking skeleton | 58 (+12), +1 conditional | 20 min demo |
| **M3** CHiQ launcher | v0.1 on the real CHiQ | M2 | 4.5 (+3) | ≈ 75 min |
| **M4** LG | v0.1 on the LG (browser, or the packaged shell under D-9) | M3 | 6 (+4), +5 if D-9 | ≈ 75 min |
| **M5** TVs in production | `0.1.0` promoted to production for both TVs | M4 | 8 (+5) | ≈ 2 h |
| **M6** iPhone and desktop | v0.1 complete | M5 (touch work starts in M2) | 9 (+4) | ≈ 65 min, then 2 weeks of use |
| **The new look** | §6.1 | Round 15 | — | — |
| **Ramadan evenings** (an option) | §6.1.1 | The new look; the companion | — | — |
| **v0.2** | Companion: search, one card per film (OD-24; its two items, L and M, aren't in the size yet), then export/import (its skeleton and the handoff come forward to round 14, OD-16, §4.9) | The Fold 4 phase (OD-14); the new look (§6.1); the CHiQ (OD-22 item 8); an owner window for the server extension | 25 (+6), +1.5 conditional | ≈ 2 h |
| **Later: six phases** | §6.2 to §6.7, then §6.8 | v0.2 and v0.1 complete | — | — |

---

## 3. Step A: setup and device test

**Goal.** Replace the riskiest guesses about the TVs, the iPhone and the provider with measurements, before any toolchain or app code exists (CTO M-1). **Server:** Caddy only.

> **OD-08 (2026-12-08):** only the server bootstrap and the provider run (`GZ-03`) happened. The device sessions and the go/no-go were dropped, and every G0a setting took a starting value (decisions-log OD-08).

### 3.1 Items

| # | ID | Item and acceptance | Links | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|
| 1 | FND-11 | Consolidate the planning set: precedence rule, ADRs accepted and amended, contradictions C-1 to C-17 closed, this plan v2. | CTO B-2 | S | — | TL + PO + DL | **Done 2026-12-07** (OD-06) |
| 2 | FND-10a | `AGENTS.md` at the repository root and the brief template `docs/briefs/README.md`. | CTO M-9 | S | FND-11 | DL | **Done 2026-12-07** |
| 3 | INF-1 | `infra/` as code: runbook scripts, CT files, firewall files, tailnet policy draft, `render.sh`, `infra-push.sh`, `salon-activate`, `salon-healthcheck`. | 06 §3.7 | M | — | OPS | **Done 2026-12-07** (validated on the laptop) |
| 4 | GZ-01 | The G0a probe page `tools/gate0-probe/`: hand-written, ES5, no build step, hls.js 1.7.4 vendored with `enableWorker: false`, beacon `/probe/r`, `decode-reports.mjs`. | PRD §9.1, probe README | L | — | PLT + WOS | **Built 2026-12-07** (laptop and headless Chrome only; not yet on a device) |
| 5 | INF-3 | **Bootstrap.** Runbook steps 2–12 (06 §8.2) only through `infra/bin/infra-push.sh`, inside the window the owner opened on 2026-12-07 (step 1 is done, OD-05). `review-transcript.sh` after each step; exit code 3 means STOP and report. Step 12 waits for the owner (policy merge before, login link during). **Accept:** every step exits 0; V1–V8, V11 and V12 pass (V9 and V10 during GZ-05); snapshot `bootstrap-done` and `protection: 1` set; reviewed transcripts committed with the Step A report. | 06 §8, SRV-01, SEC-03 | M | INF-1, O-7 | OPS (run by the orchestrator) + owner | Ready |
| 6 | GZ-07 | **Deploy the probe and dry-run it.** `rsync -a --delete --exclude '*.mjs' --exclude '*.md' tools/gate0-probe/ salon:/srv/salon/probe/` (only the six runtime files). Then, in laptop Chrome on both production origins, run Storage, Arabic text, Big lists and Questions without an account, send results, fetch `probe-report*` with `scp` and decode. **Accept:** `/probe/` answers 200 with the probe CSP on both production origins; `dev-serve.mjs` and `decode-reports.mjs` are not served; the dry run decodes to one JSON with no tailnet name in it. | 06 §5.2, probe README | S | INF-3 (steps 7, 9; 12 for the tailnet origin) | OPS + QA | **Dropped** (OD-08): the probe is no longer used |
| 7 | INF-4a | **Laptop signing tools in user space:** a JDK 21 (Temurin tarball, checksum verified) and the Android build-tools (`zipalign`, `apksigner`) through `sdkmanager`, no sudo (04 §4.2; Q-T3). If the owner prefers `sudo apt install openjdk-21-jdk-headless`, the owner runs it (O-20). **Accept:** `keytool`, `zipalign` and `apksigner --version` run from a fresh shell; versions recorded in `toolchain-lock.md`; nothing installed system-wide. Needed to sign the launcher for `US-18d`; no longer a go criterion (OD-08). | CTO M-6, OD-05 | S | — | OPS | **Done** (2027-01-01): a user-space JDK 17 and build-tools 36.0.0, with the owner's OK; `scripts/android-app.sh` signs and installs the test app (06 §5.3) |
| 8 | GZ-03 | **Provider probes from the laptop:** `tools/provider-probe/`, one plain Node 26 `.mjs` script with no dependencies (no toolchain). It reads `~/.config/salon/qa-account.env` (variable names in §9.4) and never prints it, uses the app's scheduler limits, never retries a refused login, and may fetch each kind's full list **once** to count items and bytes per category (the laptop isn't a device). Checks: G0-4 (CORS on the stream chain; is the 302 target http or https?), G0-5 and GA-7 (a second stream while one plays, how long the slot stays busy, token lifetime; **only in a window when no device streams**), G0-6, G0-7 (a throwaway copy of the ADR-0019 rule kinds: counts per rule and section only, never names), G0-8, G0-9 (needs a second account on the same panel), G0-13, the laptop side of G0-14, and the largest category per kind in items and bytes (m-11). **Accept:** an anonymised summary (counts, IDs, sizes, timings, booleans) in `docs/09-gate0-results.md`; raw output kept outside the repository (`~/.cache/salon/provider-probe/`); at most one stream open at any time, except the deliberate G0-5 test. | PRD §9.1, ADR-0004 §7 | M | O-15 | QA + BE | **Stopped** (OD-08). One default run on 2026-12-08, results in `docs/09-gate0-results.md` §2; G0-5/GA-7, G0-14, G0-9 not run |
| 9 | GZ-05 | **Device sessions with the owner,** following the probe README's owner steps: LG ≈ 45 min; CHiQ ≈ 45 min (in a browser built on the system WebView, such as TV Bro, if it has none); iPhone ≈ 20 min as a Home Screen app over the tailnet; laptop ≈ 15 min (Chrome and Edge on both production origins). One device streams at a time. During the LG's "Account check while playing", the iPhone presses Check account (G0-14). Power-off checks on both TVs (G0-15). The iPhone's 8-day clock starts. **Accept:** decoded reports for `lg`, `chiq`, `iphone` and `laptop`; every owner question answered; result codes match the owner's notes; "Finish and clean up" done on every device except the iPhone. | PRD §9.1, GA-1 to GA-13, UV-1 to UV-13 | M | GZ-07, O-13b, O-14, O-15, O-16 | QA + PLT + WOS, with the owner | **Dropped** (OD-08, 2026-12-08); the owner tests the real app instead |
| 10 | GZ-06 | **Results file `docs/09-gate0-results.md`** (CTO C-17): one row per check (G0-1 to G0-18; GA-1 to GA-13 except the dropped GA-8; the probe part of GT-3; GI-1, GI-2; UV-1 to UV-13 and UV-15) with the result, the evidence (report file and field) and the decision. It evaluates the LG and CHiQ go criteria one by one and states the engine floor per device (from the user agents, D-7), the starting `limits.maxCategoryBytes` per profile (GA-9), `dataRuntime` per profile (GA-1), hls.js on or off per profile (G0-4, GT-3) and the reference TV. A second agent reviews the decoded JSON for leaks before any of it is committed (§14). **Accept:** no check without a result or a stated reason; the PO and TL sign it. | PRD §9.1, §9.3 | M | GZ-05, GZ-03 | QA lead + TL + PO | **Partial** (PR #17): provider, tooling and infrastructure results; device rows not run (OD-08) |
| 11 | GZ-08 | **Go/no-go meeting**, 20 minutes (§3.3). **Accept:** the owner's decisions are recorded as a new entry in `decisions-log.md`, and the backlog is re-ranked with the scope effects. | CTO M-6, M-7 | S | GZ-06, INF-4a | DL runs; PO, TL, owner | **Replaced by OD-08** (2026-12-08) |

`GZ-09` (removing the probe) runs before the first production deploy, in an owner-approved window. Since OD-08 it no longer waits for the go/no-go or the 8-day iPhone check, which will not happen. It is counted in M5 (§4.6), its deadline.

### 3.2 Order of events and owner touchpoints
> **OD-08:** steps 1 to 4 (the QA account file and the server bootstrap) are unchanged; steps 5 to 8 no longer happen.

1. **Owner:** create `~/.config/salon/qa-account.env` (mode 600, the names in §9.4). Agents never open it.
2. **Orchestrator:** `INF-3` steps 2–11; no owner action needed. At the same time: `INF-4a` and M0's `FND-02` and `FND-03` (§4.1).
3. **Owner, before step 12:** merge the tailnet policy draft (`infra/tailscale/policy.hujson.example`) in the admin console; check that MagicDNS is on.
4. **Orchestrator:** step 12; the **owner** opens the login link and approves the `salon` machine within 15 minutes. Then `infra/bin/check-from-laptop.sh` (V1–V5, V11, V12; V6–V8 run inside the steps) and `GZ-07`. V9 and V10 are checked on the devices during `GZ-05`.
5. **QA:** `GZ-03` any time after step 1 of this list; the G0-5 second-stream test only when no device streams.
6. **Owner with QA:** `GZ-05`, one device at a time (about two evenings; UNVERIFIED).
7. **QA, TL, PO:** `GZ-06`, then **`GZ-08`** with the owner.
8. **Owner, eight days after the iPhone session:** reopen the probe icon, send results, finish and clean up (5 min).

### 3.3 The go/no-go meeting (`GZ-08`)
> **OD-08 (2026-12-08):** the owner dropped the G0a device sessions and this meeting. The settings below took the starting values in OD-08's table; those it doesn't list wait for evidence from the owner's tests or daily use. The go criteria are checked when the owner first tests the real app on each TV.

**Who:** the owner, the PO and the TL; the orchestrator runs it, QA presents. **Input:** `docs/09-gate0-results.md`. **Time:** 20 minutes.

**LG go criteria** (PRD §9.1, CTO M-7). The LG browser is the v0.1 route only if all five hold:
1. Live HLS and MP4 play through the provider's 302 redirect.
2. Back reaches the page (as a history step or key 461) without leaving it.
3. A 2,000-item category scrolls, and a 5,000-item category parses, without a page reload.
4. IndexedDB survives a TV power-off (G0-15).
5. Salon opens in ≤ 3 presses from the TV's Home (a bookmark or a pinned tile).

**CHiQ go criteria** (PRD §9.1, CTO M-6). The launcher route is confirmed if:
1. The system WebView's engine (from the user agent) is at least as capable as Chromium 79, and HLS and MP4 play in it.
2. The arrows reach the page with no cursor, and Back reaches the page (or the launcher can bridge it natively).
3. A stream can be handed to VLC through an Android intent.
4. IndexedDB survives a TV power-off (G0-15).
5. The laptop can sign the APK (`INF-4a`).

| Result | Decision | Effect on the plan |
|---|---|---|
| LG 1–5 hold | LG browser route | M4 as planned |
| LG: any of 1–4 fails | The packaged LG shell comes forward (OD-02 D-9) | `WOS-04` joins M4 (≈ 3 + 2 agent-days, UNVERIFIED); the owner creates an LG developer account and turns on Developer Mode (30 min) |
| LG: only 5 fails | No packaged app | `US-18b` finds the shortest path; M12 is checked with it |
| CHiQ 1–5 hold | Launcher route confirmed | `US-18d` (M1), `US-18e` (M3) |
| CHiQ 1 fails and the WebView can't be updated | A TV browser that passed every check, if G0a found one; otherwise the owner decides whether the native APK (`DIST-01`) moves up from Later (cost UNVERIFIED) | M1 and M3 re-planned |
| CHiQ 2 or 3 fails | The launcher maps the keys or the intent natively | Inside `US-18d`/`US-18e` |
| CHiQ 5 fails | Another user-space JDK, or signing in CI | `INF-4a` again |

**Decided in the same meeting** (each becomes data or a backlog change):
- the engine floor and build targets per device (D-7) → `.browserslistrc` in `FND-07`
- `dataRuntime` (GA-1), `limits.maxCategoryBytes` (GA-9) and `backDelivery` (GA-3) per profile → `CORE-01`, `PLT-03`
- hls.js on or off per profile (G0-4, GT-3) → `PLT-03`
- `EPG-01` in or out (G0-6) → `US-23b`
- badges by codec, or by container only (G0-8) → `US-28`
- the v0.2 `indexId` keyed on a catalogue fingerprint or on the user name (G0-9) → `CMP-03a`; the `LIB-05` warning
- background account checks during playback (G0-14): **settled by OD-08**, no `'timer'` checks while a stream plays; `'play-refused'` and `'user'` checks still run → `CORE-11a`
- export/import (`US-41`) brought into M3 if storage doesn't survive a power-off on the CHiQ (G0-15)
- a bundled Arabic font for a TV if G0-12 fails → `UI-11`
- "Press OK for sound" for a profile if G0-16 fails → `US-20b`
- HTTPS warnings (G0-17): if a target browser warns on every visit, the owner chooses between living with it and HTTPS mode (ADR-0018)
- subtitles burned in, selectable or missing per device (G0-18, GA-10) → `US-44a`; `PLY-07` stays Later unless subtitles are missing from the content itself
- the in-app on-screen keyboard for search (UV-4) → Later (`SRCH-05`): `UI-10` uses the TV's own, not yet tried on the real TV
- the reference TV, and the PRD §5.1 budgets confirmed or changed in writing by the PO

### 3.4 Exit criteria (PRD §9.3)
1. The production and staging sites answer on their four origins (LAN and tailnet, ports 80 and 8080).
2. G0a has run on all four device types, and every check has a result and a decision in `docs/09-gate0-results.md`. Only the 8-day iPhone storage check may stay open.
3. The go/no-go has settled the LG route and the CHiQ route, recorded in the decisions log.
4. `INF-4a` is done, and the one-page Step A report with the reviewed transcripts is delivered (since OD-12 the transcripts stay on the laptop; the Step A ones are in `salon-archive`).

**OD-08:** criteria 2 and 3 are replaced by OD-08 (provider, tooling and infrastructure results only; the settings took starting values). `INF-4a` no longer gates M1 (done on 2027-01-01).

---

## 4. v0.1 "Watch"

### 4.0 Backlog conventions
- **Order inside a milestone:** dependencies first, then Musts, then Shoulds (the cut candidates).
- **Pri:** **M** Must (PRD); **S** Should, with "cut n" for its place in the PRD §3.5 cut order; **E** enabler, required by a Must or a non-functional requirement; **C** conditional, built only if Gate 0 calls for it.
- **Size:** **S** ≈ 0.5 agent-day, one small PR; **M** ≈ 1.5, one or two PRs; **L** ≈ 3.5. An L is split into PRs of about ≤ 400 changed lines before it's Ready. L items with design judgment start with a design PR (DL-14).
- **Roles:** FE, PLT, WOS, BE, OPS, QA (§1.1). "+X": X contributes or reviews as the domain expert. Every PR is also reviewed by a different agent.
- **M0 may start during Step A.** Nothing in M0 touches a device. `INF-2`'s live test needs `INF-3`. The `CORE-01` freeze waited for `GZ-08`, which OD-08 replaced: `CORE-01` froze on 2026-12-08 (PR #13).
- **v0.1 scope** is PRD §3 (OD-03 plus OD-01): 85 committed IDs, the language step, track preferences, English and French menus, the CHiQ launcher. Appendix A maps every v0.1 story to its items.

### 4.1 M0: lean foundation
**Goal.** A small, reproducible base. An empty app passes every per-PR gate, and a build travels laptop → staging → production and back.

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | FND-01 | Repository hygiene. The baseline commit and the remote `salon` exist (public from OD-12). Remaining: protect `main` (available on public repositories); labels; the Project board. | E8, E9, ADR-0001, D-3 | E | S | — | OPS (orchestrator) |
| 2 | FND-02 | User-space toolchain on the laptop: pnpm 12 standalone, Node 26 through `devEngines` (fallback: mise), Playwright's Chromium. **Checks** the `minimumReleaseAge` name and unit and records it in `toolchain-lock.md`; the TL signs the lock file off. | 04 §1.2, toolchain-lock, CTO M-5 | E | S | — | OPS |
| 3 | FND-03 | Workspace skeleton per 04 §7.1 (empty `@salon/*` packages), `pnpm-workspace.yaml` (catalog, supply-chain policy), `tsconfig.base` and per-package `lib`. **TypeScript 6 only.** | ADR-0002, ADR-0015 | E | M | FND-02 | OPS |
| 4 | FND-04 | ESLint 10 (typed, compat, no-unsanitized), Prettier, Stylelint (logical longhands; unsupported features with flexbox `gap` as an error), dependency-cruiser rules of 03 §3.1 (including `tools/gate0-probe` isolation), knip configuration (runs nightly) | ADR-0015, 04 §1.6–§1.7 | E | M | FND-03 | OPS |
| 5 | FND-05 | The **four** local safety lint rules, each with tests: `salon/no-secure-context-api`, `salon/no-list-all-items-on-device`, `salon/no-raw-stream-url-log`, `salon/no-jsx-literal-text` | 04 §1.7, SEC-02, I18N-01 | E | M | FND-04 | OPS |
| 6 | FND-06 | Vitest projects with coverage floors; `pnpm verify:fast` and `pnpm verify`; `tools/git-hooks/pre-push` (runs `verify:fast`, refuses a push to `main`) with `pnpm setup:hooks`; `tools/check-pr-title`. No lefthook, no commitlint. | 04 §6.2, §7.4 | E | S | FND-03 | OPS |
| 7 | FND-07 | Web build: Vite 8 targets from `.browserslistrc`, classic data worker, `/r/<buildId>/`, `buildId` = `YYYYMMDD-HHMM-<sha>` (UTC), `version.json` with `mode`. A **"Staging" badge** appears at run time whenever the page's origin is on port 8080, so a promoted build is byte-identical. | SRV-20, ADR-0009, 04 §1.5 | E | M | FND-03 | OPS |
| 8 | FND-08 | Build gates: `sec08-scan`, `check-budgets` (gzip), es-check, `precompress` (gzip only, never `.br`) | SEC-08, PERF-12, 04 §7.6 | M | M | FND-07 | OPS |
| 9 | FND-09 | CI on GitHub Actions: `ci.yml` (per-PR gates, §9.2), `nightly.yml`, `release.yml`. The Android app's jobs arrive with `AND-02` (*was:* `launcher.yml` with `US-18d`, dropped by DL-2). | 04 §7.6, D-3 | E | M | FND-04 to FND-08 | OPS |
| 10 | FND-10b | Working agreement, rest: PR template (budgets, SEC-08, "ADR needed?", "port changed?", mock-data screenshots), the lane map as a document, bug template with severities, device checklist templates in `docs/qa/` | CTO M-9, §8 | E | S | FND-01 | QA + DL |
| 11 | INF-2 | Deploy tooling, rest: `scripts/deploy.sh --channel staging\|prod` (build, checks, rsync to `.incoming/`, `salon-activate`, a smoke test from outside), and automated tests of `salon-activate` against a local tree (`SALON_ROOT`): atomic switch, promote rules, rollback, pruning. Web only in v0.1. | SRV-20, US-62, 06 §5.2 | M | M | FND-07, INF-3 | OPS |
| 12 | INF-4b | Keystore ceremony on the laptop (06 §5.3): PKCS12 keystore and password file under `~/.config/salon/keys/`, **two offline copies handed to the owner**, an `apk-install` helper | DIST-07, D-2 | E | S | INF-4a, O-20 | OPS + owner |
| 13 | GZ-04 | Tooling checks GT-1 (the Chromium 79 snapshot runs headless and takes CDP keys) and GT-4 (Playwright delivers key 461). **Done 2026-12-08** (PR #12; `docs/qa/tooling-checks.md`, `docs/09` §1.3). | 04 §9.2 | E | S | FND-02 | QA |
| 14 | QA-04 | Synthetic catalogue generator, placeholder names mixing Latin and Arabic script: 71,234 films (73 % mp4, 27 % mkv), 8,573 series, a 2,000-channel and a 5,000-film category, and a "huge" category above every profile's byte limit | PERF-03, ADR-0011, 04 §6.4 | E | S | FND-03 | QA |
| 15 | CORE-01 | **Contracts first:** domain types and branded IDs, `LangTag` and `Category.langTags`, `core/ports`, the closed `AppError` list (with `CATEGORY_TOO_LARGE`), `ReadableStore`/`derived`, the Data API (`DataClient`), `CapabilityProfile` (`limits.maxCategoryBytes`, `dataRuntime`, `backDelivery`), `TrackPreferences`, the `SalonHost` launcher bridge, companion API types (types only), Valibot stubs. **Done in PR #13 (2026-12-08):** frozen with OD-08's values, after the TL's review and one agent from each consuming lane. | 03 §3.4, §6.1; ADR-0002, 0004, 0005, 0007, 0008, 0019 | E | M | FND-03 (`GZ-08` replaced by OD-08) | BE + TL |

**Exit criteria**
1. An empty app passes every per-PR gate locally (`pnpm verify`) and in CI. The nightly workflow has run green once.
2. `scripts/deploy.sh --channel staging` puts a new `buildId` live on staging in under 2 minutes. Promote and rollback each take ≤ 1 minute. Production refuses a test-mode build. A page on `:8080` shows the Staging badge; the same build on production doesn't.
3. `CORE-01` is merged and frozen, approved by the TL and one agent from each consuming lane.
4. GT-1 and GT-4 results are in `docs/09-gate0-results.md`. `toolchain-lock.md` is signed off, with `minimumReleaseAge` checked.
5. The keystore exists, and the owner confirms the two offline copies (needed before the first install of the signed Android app; *was:* the launcher's, in M1).

**Demo (10 min, laptop).** Both channels' `version.json`; one deploy to staging, one promote, one rollback.

### 4.2 M1: core, accounts and the walking skeleton (G0b)
**Goal.** The non-visual heart of the app works for real in a desktop browser, and a production-mode build of the walking skeleton is on staging for the owner's test. OD-08 replaced G0b's device session (PRD §9.1) with that test: the web app first, the TVs when the owner chooses.
**Checkpoints:** **M1.1 Walking skeleton** (with the owner's test) gates the M2 feature work that depends on it. **M1.2 Core and accounts** runs in parallel lanes.

**M1.1 Walking skeleton**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | PLT-03 | Capability table, user-agent table and key-map profiles **v1 as data**, with OD-08's starting values (decisions-log OD-08, 03 §3.7; `docs/09-gate0-results.md` for the provider results), with tests; `dataVersion` 1 | ADR-0005, ADR-0006 | E | S | CORE-01 | PLT (+ WOS data) |
| 2 | QA-01b | Hand-written quirk fixtures, content-language fixtures with placeholder names, `FixtureTransport`; SEC-08 scans them. **No recording** (OD-08: no agent or tool uses the QA accounts; the recorder and the anonymiser are not written) | US-55 AC6, 04 §6.3 | E | M | FND-08, CORE-01 | BE-1 (L2) |
| 3 | QA-02 | Mock provider: every action and scenario (including `huge`), 302 with a fresh token, 206 ranges, the single-connection rule with counters, a CORS switch, synthetic media with two audio renditions and an Arabic WebVTT track | 04 §6.4, ADR-0005 | E | L | QA-01b, QA-04 | BE-1 (L2; OD-08) |
| 4 | CORE-02 | Worker RPC: request/response, events, `AbortSignal`, `AppError` serialisation. The in-process transport exists **for tests only**. | ADR-0008 §5, ADR-0017 | E | M | CORE-01 | BE-1 |
| 5 | CORE-03 | Logger port and redactor (exact secrets, URL path patterns, query keys); `salon-diag` ring buffers | SEC-02, DIAG-10 | M | M | CORE-01 | BE-2 |
| 6 | CORE-04a | Xtream factory: URL clean-up, the smart-paste parser (US-03), a credential-free `sourceKey`, the config/secrets split | ONB-02, ONB-03 | M | M | CORE-01, QA-01b | BE-1 |
| 7 | CORE-06 | `RequestScheduler`: ≤ 4 concurrent, priority lanes, timeouts of 10/30/15 s, backoff on 429 and 5xx (`Retry-After` through `HttpResponse.retryAfterMs` where the provider exposes it, otherwise 1, 2, 4 s), a refused login never retried. Account checks are paced by `SessionService` (`CORE-11a`), not here. **No circuit breakers.** | PERF-09, US-55 AC4, ADR-0004 §4 | M | M | CORE-01 | BE-1 |
| 8 | CORE-04b | Account check, categories, per-category items as pages, every quirk normalised, bad items skipped and counted. `xtreamFactory.create()` is `CORE-04c`'s (#39): the frozen `SourceProvider` requires `resolvePlayback` | ONB-06, PERF-01, ACC-04 | M | M | CORE-04a, CORE-06 | BE-1 |
| 9 | CORE-04d | **Byte guard:** `HttpRequest.maxBytes` from the profile's `limits.maxCategoryBytes`, abort before parsing, `CATEGORY_TOO_LARGE` with an oversize marker. **Also the web adapters** (TL, at the `CORE-01` freeze): the platform-web fetch `HttpTransport` (streamed byte counter, timeouts, abort, `retryAfterMs`) and the web `Clock` | m-11, ADR-0004 §7, US-26 AC5; 03 §3.4.2, §3.4.7 | M | M (was S) | CORE-04b, PLT-03, QA-02 (the fetch transport is tested against the mock server, 04 §6.3) | BE-1 (PLT reviews) |
| 10 | CORE-04c | Details (`get_vod_info`; `get_series_info` with both `episodes` shapes), now/next (base64), `resolvePlayback` (the original URL, never cached), the `listAllItems` role guard, `capabilities()`, and `xtreamFactory.create()` with the whole `SourceProvider` (moved from `CORE-04b`, #39) | MOV-02, SER-02, EPG-01, ADR-0004 §5 | M | M | CORE-04b | BE-1 |
| 11 | CORE-07a | idb `Db` adapter in `platform-web`, browser-mode tests | ADR-0007 | E | M | CORE-01 | BE-1 (PLT reviews) |
| 12 | CORE-07b | `CatalogueRepository`: stale-while-revalidate, TTLs, content hash, in-flight deduplication, 50 MB least-recently-used per source, quota handling | PERF-02, US-55 | M | M | CORE-04b, CORE-07a, CORE-18a (`langTags`) | BE-1 |
| 13 | CORE-07c | Data worker entry (classic worker) and `DataClient`. The `dataRuntime: 'main'` path, and a parity test, only if the owner's device test shows a profile needs it (OD-08: `worker` on every profile). | PERF-05, GA-1, ADR-0008 §5 | M | S | CORE-02, CORE-07b, PLT-03 | BE-1 |
| 14 | UI-01 | App shell: composition root, `AppContext`, `useStore`, hash router and navigation stack, lazy screens, overlay layer | ADR-0014, 03 §3.5–§3.6 | E | M | CORE-01 | FE-1 |
| 15 | UI-02a | Design tokens, base CSS, TV root scaling, focus-ring classes, icon sprite | A11Y-01, A11Y-05, I18N-01 | M | M | FND-05 | FE-1 |
| 16 | UI-02b | Component kit v1 with every state in UX §8.1 | UX §8 | M | M | UI-02a | FE-1 |
| 17 | UI-03 | i18n: typed catalogue split per feature (`messages.en.ts`, `messages.fr.ts`), `plural()`, `Intl` helpers with fallbacks, pseudo-locale, `dir="auto"` on provider text | I18N-01, I18N-04, I18N-05 | M | S | UI-01 | FE-1 |
| 18 | US-11a | **Focus engine** (`packages/focus`), **design PR first:** the tree (item, row, column, grid, zone, trap), index-based rows, lists and grids, `layout: 'free'` zones measured once per layout (`relayout`), zone memory, RTL-aware prev/next, ≥ 90 % coverage | NAV-01, ADR-0006 §2 | M | L | CORE-01, FND-06 | FE-1 |
| 19 | UI-04 | **`VirtualGrid` / `VirtualList`, design PR first:** fixed sizes, a window from the focused index, a recycled tile pool, anchored scrolling, the position pill, ≤ 1,500 elements | PERF-03, US-56 AC1 | M | M | US-11a | FE-1 |
| 20 | PLY-01a | **`PlaybackController` core, design PR first:** the US-47 state machine, the connection lease, the `release()` guarantees, the zap settle delay | PLY-27, LIVE-07, ADR-0005 | M | M | CORE-01 (not `CORE-04c`: the controller uses `DataClient.resolvePlayback` as a type only; `WSK-01` needs `CORE-04c`, #36) | PLT |
| 21 | PLY-01c | `html5` engine with engine contract tests against the mock server (v1 `PLY-03`) | PLY-03 | M | M | PLY-01a, QA-02 | PLT |
| 22 | CORE-10 | **`CatalogueService`** (contract in `packages/core/src/app/catalogue.ts`): the screen models' only way to the catalogue. `categories`, `items`, `movieDetail`, `seriesDetail`, `nowNext` and `onRevalidated` from the active account's `CatalogueRepository`, following the active account (`SessionService.active`; in `WSK-01`, the root's own store), so listeners move with an account switch | 03 §3.4.3, §3.4.4; US-07 AC2 | E | S | CORE-07c | BE-2 |
| 23 | US-18d | **Dropped (DL-2, 2026-12-25).** *Was:* CHiQ launcher, minimal (`apps/android-launcher`): asks for the Salon address once (staging for the owner's test, production for the household; changing it = clear the launcher's storage, `adb shell pm clear <android-package>`), opens it full screen, cleartext allowed for every host (`base-config`; the provider's API, stream hosts and posters are plain HTTP), top-level navigation only to the stored origin (`shouldOverrideUrlLoading`), Back bridged, `SalonLauncher/1` in the user agent. `launcher.yml` builds it unsigned in CI; it's signed on the laptop and installed with adb. Waits for `INF-4a` and `INF-4b`, which wait for the owner's OK to download the JDK and the Android build tools (O-20); `WSK-01` doesn't wait for it. | DIST-07, US-18 AC5, 04 §4.2, 06 §5.3 | M | M | CORE-01, FND-09, INF-4b, O-17 | PLT |
| 24 | WSK-01 | **Walking skeleton:** a production-mode build with a bare login (minimal `US-02`), one category list, a 2,000-item category in `UI-04`, one MP4 through `PLY-01a` and `PLY-01c`; deployed to staging. The 2,000-item category is the test-mode build's synthetic one, or any large category of the account the owner uses on staging. | G0b, PRD §9.1; OD-08 | E | M | rows 1–21 and `CORE-10` (row 22); not `US-18d` (row 23), which waits for the signing tools | FE-1 + PLT |
| 25 | QA-11 | **The owner tests the walking skeleton on staging** (replaces the G0b device session, OD-08): the web app first, the TVs when the owner chooses (the LG browser; the CHiQ's browser, then the Android app of ADR-0021), always with the QA account on staging (D-8). The owner reports defects; what a TV shows is fixed as profile data in `PLT-03` where it can be. No agent runs it. | G0b, PRD §9.1; OD-08 | E | — | WSK-01 | Owner (the orchestrator collects the findings) |

**M1.2 Core and accounts**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 26 | QA-03 | E2E harness: Playwright `tv-chromium` per PR (`@p1`, `@tv` specs), the other projects nightly, the remote helper (key 461 through CDP), the keys-only lint, network-allowlist and CSP-violation assertions | 04 §6.5, US-58 AC1 | E | M | FND-09, QA-02 | FE-1 (L5; OD-08) |
| 27 | QA-05 | Chromium 79 self-test, nightly | ADR-0013, GT-1 | E | M | GZ-04, FND-09 | OPS (L1; OD-08) |
| 28 | QA-08 | **Dropped (OD-08):** no agent or tool uses the QA accounts. Was: a provider drift check (read-only API calls, an anonymised diff against the fixture shapes) | DR-06 | — | — | — | — |
| 29 | CORE-05 | `SourceProvider` conformance suite: paging, error codes, credential-free output, the redaction list, the role guard, the size guard | E2 | E | S | CORE-04c, CORE-04d | BE-1 |
| 30 | CORE-08 | `salon-library` schema v1 and migrations; `LibraryRepository` with `updatedAt` and tombstones (**no** `changesSince`/`applyRemote`); `sourcePrefs` and `categoryPrefs` stores; the web `SecretStore`; the eviction canary | LIB-05, ACC-15, ADR-0007 §5 | M | M | CORE-07a | BE-2 |
| 31 | CORE-09a | Domain rules: progress and watched state (60 s / 95 %), the next episode across seasons, TMDB size rewriting, the adult keyword match | LIB-02, MOV-10, SER-03, PERF-04, PAR-02 | M | M | CORE-01 | BE-2 |
| 32 | CORE-18a | **Content languages, core:** the Arabic-aware normaliser `normaliseText` in `core/domain/text/normalise.ts`, imported by `core/search` (ADR-0019 §7 as amended by AM-21, PR #20), `classifyCategory()` with keyword rules as data (`dataVersion`), `languageChips()`, the US-63 AC4 fixtures (placeholder names) | OD-01, ADR-0019 §1, §5, §7 (AM-21) | M | M | CORE-01 | BE-2 |
| 33 | CORE-11a | `SessionService` (active account; status refresh, which paces account checks to at most once per 30 s with the classifier's `'play-refused'` bypass, moved here from `CORE-06`, and makes no `'timer'` checks while a stream plays, OD-08 G0-14; clock offset; countdown) and `AccountService` (validate, save, rename, delete, replace in place, host-change rule) | ACC-01 to ACC-04, ACC-15, NOTIF-01, ONB-06 | M | M | CORE-07c, CORE-08 | BE-2 |
| 34 | CORE-12 | `CompanionClient`, lite: reads `/api/v1/capabilities`; **a 404 means "no companion"**, and every companion feature stays hidden | ADR-0003, 03 §3.4.8 | E | S | CORE-01 | BE-2 |
| 35 | US-01 | Welcome screen (S01) | ONB-01 | M | S | UI-02b, UI-03 | FE-2 |
| 36 | US-02 | Login form (S02) with the field rules | ONB-02 | M | M | CORE-04a, UI-02b | FE-2 |
| 37 | US-03 | Smart paste box | ONB-03 | M | S | US-02 | FE-2 |
| 38 | US-51a | The error taxonomy end to end: code → words → actions; `ErrorPanel`; **Details** without credentials; the account-check conditions | DIAG-03, SEC-02 | M | M | CORE-01, UI-02b | BE-2 (codes) + FE-2 (words) |
| 39 | US-04 | Account check card (S03) with every outcome | ONB-06 | M | M | CORE-11a, US-51a | FE-2 |
| 40 | US-06 | Accounts manager (S07): rows, masked host, status, countdown, rename, delete | ACC-01 | M | M | CORE-11a | FE-2 |
| 41 | US-08 | Replace in place, including the different-host warning | ACC-03, LIB-05 | M | M | US-06 | FE-2 |
| 42 | US-07 | Quick switch (desktop; the TV header version is `UI-07`) | ACC-02 | M | S | US-06 | FE-2 |
| 43 | US-09 | Expiry chip and expiry banner | ACC-04, NOTIF-01 | M | S | CORE-11a | FE-2 |
| 44 | US-10 | Credential masking; the "remove all accounts" hook | ACC-15 | M | S | US-02 | FE-2 |
| 45 | US-50 | Account status (S08) | DIAG-01 | M | S | CORE-11a | FE-2 |
| 46 | US-54 | About and legal, with the licence list made at build time | SET-05 | M | S | FND-08, UI-02b | FE-2 + OPS |

**Exit criteria**
1. **The owner has tested the walking skeleton on staging** (OD-08 replaced G0b's device session, PRD §9.1): in a desktop browser, the production-mode build boots from the staging origin, opens a 2,000-item category (the test-mode build's synthetic one, or a large category of the owner's staging account) and scrolls it without a reload and within the element budget, and plays one MP4 through the 302 and the `PlaybackController`. The TVs follow when the owner chooses; GA-1, GA-2, GA-6 and the classifier's speed are checked on a TV then. **If the owner's test fails,** the TL and the PO decide the fix before more features are built; meanwhile M2 lanes take only items the failure doesn't touch.
2. The M1.2 stories pass their acceptance criteria: E2E `@p1` specs for "add an account" and "replace an expired account" on `tv-chromium`, component or unit tests for the rest, and a manual pass by the owner with the QA account on staging (OD-08).
3. `XtreamSource` passes the conformance suite, with one test per quirk and the byte guard tested on the `huge` scenario. Coverage floors (04 §6.7) are met.
4. **Storage inspection:** library records hold no user name, password or stream URL (US-08 AC5); redaction tests prove logs hold no credentials.
5. First JavaScript ≤ 150 KB gzip; es-check clean; the Chromium 79 self-test is green; `listAllItems` is unreachable from device code (lint rule and runtime guard test).
6. **Re-forecast** written (DL-12, §12).

**Demo (≈ 15 min).** Laptop on staging: paste the provider's message, check, save; a second account; switch; replace in place; About. The walking skeleton in a desktop browser, and on a TV if the owner has tried one.

### 4.3 M2: browse and watch (desktop TV mode and the Android emulator)
**Goal.** Everything a viewer does, in English and French, with the content-language step and automatic audio and subtitles, done on the desktop in TV mode with the keyboard as the remote, and smoke-tested in the emulator through the launcher.
**Checkpoints:** **M2.1 Browse** and **M2.2 Watch.** The touch layouts (`UI-06`, counted in M6) start here in FE-3's lane once the M2 screens exist.

**M2.1 Browse**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | US-11b | Input normaliser and `KeyMapProfile` data (desktop, default TV, the G0a profiles); key phases; key log | NAV-01, NAV-05 | M | M | US-11a, PLT-03 | FE-1 + PLT (data) |
| 2 | US-12 | Back pipeline: the history trap after the first input, a consumable Back, overlays closed, the stack popped with its focus snapshot, **back to the top of a grid first (AC5)**, "Leave Salon?" | NAV-02, ADR-0006 §4 | M | M | UI-01, US-11b | FE-1 |
| 3 | US-15 | UI mode detection (user-agent table as data), `?ui=` and Settings overrides, the low-effect TV mode | NAV-13, PERF-11 | M | M | UI-01, PLT-03 | FE-1 + PLT (data) |
| 4 | UI-07 | TV header: account strip (clock, expiry, account chip), TopNav tabs that select on focus, the account switcher popover (S06) | ACC-02, US-07 AC1 | M | M | US-11b, US-07 | FE-1 |
| 5 | US-30 | Image pipeline: TMDB sizes, ≤ 6 at a time, off-screen requests cancelled, initials placeholders | MOV-06, PERF-04, LIVE-13 | M | M | CORE-09a, UI-04 | FE-1 |
| 6 | CORE-18b | `ContentLanguageService` and the one visibility function (adult, override, "not sure", selection); `sourcePrefs.contentLanguages`; overrides matched again by `nameSnapshot` | OD-01, ADR-0019 §2–§3 | M | M | CORE-18a, CORE-08 | BE-2 |
| 7 | CORE-11b | `LibraryService`: favourites, progress, watched state, the adult switch, the O(1) badge index; lists filtered through the visibility function | LIB-01 to LIB-03, LIB-05, PAR-02 | M | M | CORE-08, CORE-09a, CORE-18b | BE-2 |
| 8 | CORE-14 | `DiagnosticsService`: perf-log spans (app share and network share), P50/P90, the M8 counters, the key log | DIAG-10 | M | M | CORE-03 | BE-2 |
| 9 | CORE-13 | `UpdateService`: checks `/version.json` on return to Home, offers "Update available", recovers from a failed chunk load | SRV-20, US-62 AC4 | M | S | UI-01 | BE-2 |
| 10 | US-63a | **"What does your family watch?"** (S20, first run, `#/languages`): four switches, the review list per section with counts, **Save and continue** focused, Back saves | US-63 AC1–AC9, AC11–AC14, UX §4.17 | M | M | CORE-18b, UI-04, US-04 | FE-2 |
| 11 | US-63b | **Settings → Content languages** (`#/settings/languages`): the same screen, changes apply at once, **Reset to automatic**; the category options action "Hide / show this category" writes an override (v1 `US-48a`) | US-63 AC10, US-48, UX §4.17 | M | M | US-63a, UI-08 | FE-2 |
| 12 | US-16 | Home rows and section tiles (S09) | HOME-01 | M | M | CORE-11b, UI-04, UI-07 | FE-2 |
| 13 | US-19 | Live channel browser (S10): category rail, channel rows with a star, logo fallback | LIVE-01, LIVE-13 | M | M | UI-04, US-30, CORE-10 | FE-2 |
| 14 | US-25 | Favourite channels: the star in ≤ 2 presses, Favourites as the first category | LIVE-09 lite, LIB-01 | M | S | US-19, CORE-11b | FE-2 |
| 15 | US-49 | Adult categories hidden by default; the Settings switch | PAR-02 lite | S (never cut) | S | CORE-18b, UI-08 | FE-2 |
| 16 | US-26 | Film categories and poster grid with sorting; first posters ≤ 3 s uncached, ≤ 1 s cached for 5,000 films; **"This category is too big to open on this TV"** with Back on `CATEGORY_TOO_LARGE` (AC5) | MOV-01, MOV-03 lite, UX §4.14.2 | M | M | UI-04, US-30, CORE-04d, CORE-10 | FE-3 |
| 17 | US-27 | Film detail (S12): details added as they arrive, the actions, never "undefined" | MOV-02 | M | M | US-26 | FE-3 |
| 18 | US-29a | **Language chips** (FR, AR, EN, SUB, DUB AR) on cards and detail pages; at most two on a card; chips the whole category shares are left off its grid. **Never cut.** | MOV-05, US-29 AC1–AC2, UX §4.18 | M (OD-01) | S | CORE-18a, US-27 | FE-3 |
| 19 | US-31 | Watched and progress markers on posters and episodes | MOV-10 | M | S | CORE-11b | FE-3 |
| 20 | US-32 | Series categories (reuses the grid) | SER-01 | M | S | US-26 | FE-3 |
| 21 | US-33 | Series detail (S13): seasons from the `episodes` keys, the season picker, virtualised episodes | SER-02 | M | M | US-32, CORE-10 | FE-3 |
| 22 | US-34 | Continue-series rules and the Up next row | SER-03 | M | S | US-33, CORE-09a | FE-3 |
| 23 | US-39 | Favourite films and series: detail-page toggle, Home rows, the Favourites category | LIB-01 | M | S | US-27, CORE-11b | FE-3 |
| 24 | UI-08 | Settings shell (S17) with the rows for UI mode, Content languages, Audio and subtitles, Interface language, adult categories, autoplay, data and privacy, Diagnostics, About | SET-*, NAV-13 | M | S | UI-02b | FE-3 |
| 25 | UI-09 | **French interface:** Settings → Display → Interface language, the choice stored as a `Setting` record (03 §5.2), the reviewed French in the `fr` catalogue (`satisfies Messages`), the +30 % label budget (buttons and tabs never truncate). The French `Intl` formats and their catalogue fallback for Chromium 79 shipped in `UI-03` (#38) | I18N-02, US-61 AC2–AC3, UX §7.6 | M (never cut) | M | UI-03, UI-08 | FE-1 + UX (strings) |
| 26 | US-53 | Data and privacy settings: clear the cache, clear progress, remove accounts, reset the app | SET-04 | S | S | UI-08 | FE-3 |
| 27 | QA-06 | Performance harness: CDP ×6 throttling, `DIAG-10` timings, DOM counts, the 30-minute soak; frame-time meter and heap sampler in test-mode builds | PERF-12, US-56 AC3, US-57 | E | M | QA-03, CORE-14 | QA + FE-1 |
| 28 | QA-09 | **QA beacon client** in test-mode builds only: Diagnostics reports and `DIAG-10` samples sent to the staging site with the `/qa/r` contract (§9.3); the decoder reads `/qa/r` lines; SEC-08 proves production-mode builds contain no beacon client | DL-11, 06 §3.9 | E | S | CORE-14, FND-08 | QA + BE-2 |
| 29 | UI-11 | **Only if G0-12 failed on a TV:** bundle one Arabic font subset for that profile, lazy and cached, outside the first download | I18N-06 | C | S | UI-02a; the owner's test shows G0-12 failing on a TV | FE-1 |

**M2.2 Watch**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 30 | PLY-01b | Recovery (request the original URL again; wait 1, 2, 4 s), resume saving (every 10 s, on pause, Back, error and hidden), idle timeouts, the failure classifier as data | PLY-14, LIVE-08, LIB-02 | M | M | PLY-01a, CORE-11b | PLT |
| 31 | US-43 | `RouteSelector`, the capability-table schema with the v1 data, `canPlayType` refinement, learned failures | PLY-03, MOV-04 | M | M | PLT-03, PLY-01a | PLT |
| 32 | PLY-01d | `hlsjs` engine: lazy chunk, self-hosted worker (`worker-src 'self'`), pinned version, contract tests including tracks; routed only where G0-4 and GT-3 passed (v1 `PLY-04`) | PLY-03, US-43 AC2, 04 B8 | M | M | PLY-01c | PLT |
| 33 | PLY-01e | Lifecycle adapter: `visibilitychange`/`pagehide` release within 2 s; a 30-s watchdog as the fallback (GA-4) (v1 `PLY-05`) | PLY-27 | M | S | PLY-01a | PLT |
| 34 | PLY-01f | **Track preferences** in the `PlaybackController`: after load, audio FR → AR → EN, subtitles AR → FR → EN when the audio is another language, the category hint when tracks carry no language, a per-item choice wins, re-applied when tracks change | PLY-05, PLY-06, ADR-0019 §6, ADR-0005 §7 | M (never cut) | M | PLY-01d, CORE-18a | PLT |
| 35 | US-42 | Player controls (S15, S16): film seek bar with a 500-ms commit, ±10 s with hold acceleration, live controls, a single `<video>` | PLY-01, NAV-05 | M | M | PLY-01c, US-11b | FE-2 |
| 36 | US-20 | Zapping: Up/Down (and CH± or PageUp/PageDown), wrap-around, the banner in ≤ 100 ms, only the last press tunes | LIVE-02, LIVE-07 | M | M | PLY-01a, US-19 | PLT + FE-2 |
| 37 | US-21 | Channel list and category overlays over the video; closed after 10 s without input | LIVE-04 | M | M | US-20 | FE-2 |
| 38 | US-23a | Info banner: number, name, logo, clock, for 4 s; never takes the focus | LIVE-06 | M | S | US-20 | FE-2 |
| 39 | US-24 | Live auto-reconnect acceptance: an 8-s stall, 3 tries, cancelled by a zap | LIVE-08 | M | S | PLY-01b | PLT |
| 40 | US-46 | Film recovery acceptance: a 10-s stall, position within ±2 s, a reload after a 5-min pause | PLY-14 | M | S | PLY-01b | PLT |
| 41 | US-47 | Release acceptance: page hidden, the 4-hour live idle prompt, Back; the network log shows no stream request afterwards | PLY-27 | M | S | PLY-01e | PLT + QA |
| 42 | US-40 | Resume points, **Resume** / **Start over**, the Continue watching row (≤ 20 items, each removable) | LIB-02, LIB-03 | M | M | PLY-01b, US-16 | FE-3 |
| 43 | US-36 | Next episode resolved just in time; series details refreshed first if older than 6 h | SER-10 | M | S | US-34, PLY-01a | PLT + BE-2 |
| 44 | US-28 | Playability badge, "Try here anyway", learned failures | MOV-04 | M | S | US-43, US-27 | PLT + FE-3 |
| 45 | US-45a | Desktop "Copy stream link" in a selectable field, with the first-use link warning | PLY-13, SEC-04 | M | S | US-43 | PLT + FE-3 |
| 46 | US-51b | Playback and catalogue error conditions: busy (one automatic retry after 3 s), expired, format, title removed, offline, provider down | DIAG-03 | M | M | PLY-01b, US-51a | BE-2 + FE-2 |
| 47 | US-52a | Diagnostics (S18): version, UI mode, user agent, screen, perf log with P50/P90, key log, last errors, rules `dataVersion`, "Show report as text" | DIAG-10 | S (kept) | M | CORE-14 | FE-3 + PLT |
| 48 | US-44a | **Subtitles and automatic tracks:** the subtitle menu, the automatic choice from `PLY-01f`, Settings → Playback → Audio and subtitles (both orders, Move up/down), the AC9 notice "Subtitles may not show on this device" | PLY-05, PLY-06, US-44 AC2–AC9, UX §4.12.2, §4.18 | M (never cut) | M | PLY-01f, UI-08 | PLT + FE-2 |
| 49 | QA-07 | Android emulator smoke test through the Android app (`AND-02`; the minimal launcher before 2026-12-25) (adb keys, screenshots) | E7, 04 §6.6 | E | S | QA-03, AND-02 | QA + PLT |
| 50 | US-29b | Clean titles (the rules, a 200-name anonymised test set) | MOV-05 | S (cut 1) | M | CORE-09a, US-27 | BE-2 + FE-3 |
| 51 | US-23b | Now/next in the banner, the channel rows and the info panel. **In by OD-08** (G0-6 worked on 2 of 5 panels; an empty answer shows nothing). | EPG-01 | S (cut 2) | M | US-23a, CORE-10 | FE-2 + BE-1 |
| 52 | US-35 | Autoplay-next card, "Still watching?", the Settings switch | SER-04, SER-05 | S (cut 3) | M | US-36, US-42 | FE-3 + PLT |
| 53 | US-22 | Previous channel (Left, or a button) | LIVE-05 | S (cut 4) | S | US-20 | FE-2 |
| 54 | US-44b | The audio track menu (shares `US-44a`'s code) | PLY-04, US-44 AC1 | S (cut 5) | S | US-44a | FE-2 |
| 55 | US-14a | Media keys | NAV-05, US-14 AC1 | S (cut 6) | S | US-11b, US-42 | FE-1 |
| 56 | US-20b | **Only if G0-16 failed on a device:** that profile starts muted and shows "Press OK for sound" (profile data plus one prompt) | GA-12, UX §4.11 | C | S | US-20, PLT-03 | PLT + FE-2 |
| 57 | PLY-07a | **A subtitle file from the device** (OD-09): where there is a file picker (desktop, phone), the Subtitles menu is always offered on films and episodes with **Load a subtitle file…** (`.srt`, `.vtt`; UTF-8, Windows-1256 and Windows-1252 read), shown as a WebVTT track from a `blob:` URL, with a timing offset | PLY-07, US-44, OD-09 | M | M | US-44a, PLY-01f | PLT + FE-2 |

**Exit criteria**
1. Every v0.1 Must story in M2 passes its acceptance criteria. The P1 journeys "choose content languages", "watch live and zap" and "watch a film and resume" have `@p1` E2E specs on `tv-chromium`; Back, focus (grids and free-form zones) and zap coalescing have `@tv` specs; everything else is proven at component or unit level. The nightly full E2E projects are green.
2. **Engine contract tests** with the mock server's counters: stream requests never overlap; after `release()` no further stream request goes out; a burst of zaps requests only the last channel; on the synthetic media, track preferences pick the French audio and turn Arabic subtitles on for the "other language" case.
3. **Milestone-exit performance run** (`QA-06`, CPU ×6): focus ≤ 100 ms P50 on a 2,000-item grid; ≤ 1,500 page elements; a cached category opens in ≤ 0.5 s P50; the app's share before a stream request ≤ 300 ms; heap growth ≤ 15 MB over 30 minutes.
4. The Chromium 79 self-test is green three nights in a row.
5. **French:** the type check proves every key exists in `fr`; the pseudo-locale and French fit the TV tab band at 1080p and 720p; dates and numbers are French where `Intl` supports it and fall back to the catalogue elsewhere.
6. **The QA account on the desktop (staging):** live plays (through hls.js if G0-4 passed, otherwise "Copy stream link" with the right message); an MP4 plays and resumes within ±5 s; an MKV plays in Firefox; the language step pre-ticks the real category list, and the PO records the corrections needed (input to M14).
7. **Android emulator smoke:** moved to the Android app's own items (ADR-0021, `AND-07`), since DL-2 dropped the minimal launcher. *Was:* through that launcher: Home, a category, the mock MP4; screenshots in the report.

**Demo (≈ 20 min, laptop in TV mode, arrow keys only, French menus).** The language step; Home → Live, five quick zaps (only the last channel tunes); the channel list; a film to 40 %, reload, **Resume**; a subtitled series episode with subtitles on by themselves; **Play S01E02**, then the next-episode card.

### 4.4 M3: the CHiQ launcher
**(OD-22, 2026-12-22)** The launcher below is replaced by the one Android app of [ADR-0021](adr/0021-android-app.md) and its `AND-xx` items (§6, step 3; listed in the ADR's "Delivery"). What the rows ask for (media keys, the L1 screen, the banner, other apps) stays asked of that app; the rows aren't built as they stand.

**Goal.** v0.1 on the real CHiQ, as the Android app. (Where §9 and the checklists still say "the launcher", read that app: ADR-0021.)

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | US-18e | **Dropped (DL-2, 2026-12-25): the Android app takes its place, and its L1 screen goes with it.** *Was:* Launcher, complete: media keys bridged, `SalonHost.openExternal()` through Android intents (VLC and other apps), the **L1 screen "Can't reach the Salon server"**, the launcher banner, the `SalonHost` bridge answering only while the main frame is on the stored origin (amended 2026-12-07: no per-host cleartext rule, it would block the provider) | DIST-07, US-18 AC5–AC6, UX §4.14.2 (L1) | M (never cut) | M | US-18d, PLT-03 | PLT |
| 2 | US-45b | Android "Open in another app" through the Android app's bridge (`app.openExternal`, `AND-01`; built by ADR-0021's `AND-11`); hidden if it doesn't work | PLY-13 | M | S | AND-11, US-43 | PLT |
| 3 | PLT-01 | CHiQ profile tuning from the first CHiQ runs: key map, user-agent match, capability rows (`dataVersion` bump with evidence) | NAV-01, PLY-03 | M | S | PLT-03, US-43 | PLT |
| 4 | US-18a | CHiQ setup: the signed Android app installed with adb (`AND-05a`), the setup note for the owner | DIST-06, DIST-07 | M | S | AND-05a, INF-4b | OPS + QA |
| 5 | QA-12 | CHiQ device run with the owner (staging, QA account): the §9.9 M3 checklist, `DIAG-10` measurements, 30 min of browsing, 1 h of live TV | PRD §5.1 | E | M | rows 1–4 | QA |

**Exit criteria**
1. The CHiQ opens Salon from its home screen as the Android app (ADR-0021), whose staging build is the one for QA. Data survives a TV reboot and an update of the app. The app starts without the home server, and what needs the server says so (*was:* the launcher and its L1 screen, dropped by DL-2).
2. With the CHiQ remote only, these pass: J2, J3, J4, J5, J7 and the language step (J1 is the typed login in v0.1); every row of the Back table (UX §5.2); the press budgets (UX §5.9).
3. Measured on the CHiQ with `DIAG-10`: cold start, live time to first frame, zap, film time to first frame and category opening are inside the PRD §5.1 budgets, or each miss is logged as an exception for the PO.
4. Subtitles behave as G0a recorded for the CHiQ: on by themselves for other-language content where the engine exposes tracks, the AC9 notice otherwise.
5. 30 minutes of browsing and 1 hour of live TV pass without a crash.

**Demo (≈ 20 min, on the couch).** From the CHiQ's home screen: Live, zap through Favourites, the channel list; a film with resume; start the same account on the laptop, and the TV shows "account busy"; Back to Home, then **Leave**.

### 4.5 M4: the LG
**Goal.** The oldest and riskiest engine passes the same TV checklist, plus the Magic Remote.

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | WOS-01 | LG profile from G0a and the first runs: key 461 and `backDelivery`, media keys, user-agent match, capability rows by webOS version | NAV-02, PLY-03, G0-1 | M | S | PLT-03 | WOS |
| 2 | US-13 | Magic Remote pointer: hover focuses, a click activates, the wheel scrolls; switching between pointer and arrows keeps the focus; a visible Back | NAV-03 | M | M | US-11b, UI-04 | WOS (FE-1 reviews) |
| 3 | WOS-02 | LG memory and frame-time hardening: element counts, image pool, low-effect CSS audit, heap sampling, a watch for page kills; the byte-guard threshold checked | PERF-03, PERF-11, US-56 | M | M | QA-06, WOS-01 | WOS + FE-1 |
| 4 | WOS-03 | Scaling at 720p, 1080p and 4K; full-screen video; the **Leave** behaviour (UV-1, UV-12) | US-12 AC3 | M | S | WOS-01 | WOS |
| 5 | US-18b | LG setup: bookmark, pinned to Home if the browser offers it, ≤ 3 presses, the setup note | DIST-06 | M | S | WOS-01 | OPS + QA |
| 6 | QA-13 | LG device run with the owner: the M3 checklist on the LG, pointer-only and keys-only passes, 30 min of browsing, 1 h of live TV, the M12 dry run with a household member | M12, M13 | E | M | rows 1–5 | QA |
| 7 | WOS-04 | **Only if D-9 triggers** (the LG fails a go criterion 1–4 at the owner's TV test; OD-08): a thin packaged shell (`DIST-02`, `disableBackHistoryAPI`, webOSTV.js) that opens the hosted origin, plus the Developer Mode keep-alive and its watchdog (`SRV-14`, `INF-6`) | PRD §9.1, 04 §4.3 | C | ≈ 5 agent-days (3 + 2, UNVERIFIED) | The owner's LG test, owner LG developer account | WOS + OPS |

**Exit criteria**
1. The M3 TV checklist passes on the LG.
2. **Pointer only** and **keys only** both pass (US-13 AC3); switching keeps the focus.
3. Key 461 works as Back through the history trap; **Leave** behaves as decided for UV-12.
4. The layout scales at the TV's resolution (and at 720p or 4K if available); full-screen video works.
5. 30 minutes of browsing and 1 hour of live TV with no page reload or kill; heap samples within budget where the browser exposes them.
6. The LG capability rows are verified for every format the badge uses.
7. The M12 dry run: a household member, unaided, first try.
8. Under D-9 only: the packaged shell passes items 1–7 and the keep-alive timer runs.

**Demo.** A household member uses the LG unaided: opens Salon, plays a favourite channel, zaps, opens a film, gets back to Home.

### 4.6 M5: production for the TVs
**Goal.** Both TVs switch to Salon in production (PRD §9.3, "v0.1 goes to production for the TVs").

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | GZ-09 | **Remove the probe from production** before the first production deploy, in the next owner-approved window (OD-08: it no longer waits for the go/no-go or the 8-day iPhone check); at the latest before row 6's promote. `SALON_PROBE=0` and re-run runbook step 7 through `infra-push.sh` (an owner-approved window: root in the CT), check that `/probe/` and `/probe/r` are gone, delete `/srv/salon/probe/` and `probe-report.log*` on the server (06 §6.4). | 06 §3.9, §8.2 step 7 | E | S | Owner window | OPS (orchestrator) |
| 2 | REL-01 | Endurance: 4 h of live TV and 30 min of browsing on each TV; a 30-min throttled soak on the desktop | M13, US-56 AC3 | M | M | M4 | QA |
| 3 | REL-02 | Reference-TV performance acceptance from `DIAG-10`; the 60 fps video protocol for zap and focus **only if** the `DIAG-10` numbers are borderline (CTO M-3); exception requests where needed | M1–M5, US-57 AC1 | M | M | REL-01 | QA |
| 4 | REL-03 | Security and privacy audit for v0.1: a full-session network log (M10); SEC-08 on the release build; IndexedDB inspection; Caddy logs hold no query strings (the server never sees a credential in v0.1); `Host`, port and response-header checks on all four origins | US-58, US-59, US-08 AC5 | M | M | M4 | QA + OPS |
| 5 | REL-04 | Design QA (UX §9) on both TVs, in English and French; axe; the pseudo-locale; a household member checks the French wording (O-28) | US-60, US-61, UX §9 | M | M | M4 | QA + UX |
| 6 | REL-05 | Release engineering: `0.1.0-rc.N` on staging; `CHANGELOG.md` by git-cliff; tag `v0.1.0`; **promote** the same `buildId`; rollback rehearsed on production in ≤ 1 min, then roll forward | US-62, SRV-20 | M | S | REL-01 to REL-04, GZ-09 | OPS |
| 7 | REL-06 | Close every Gate 0 unknown and UNVERIFIED item that affects the TVs; update the register | PRD §9.3 | E | S | M4 | QA |
| 8 | REL-07 | **TV acceptance session** with the owner: the launcher and the LG bookmark switched to the **production** origin, the household account entered there; M12 and M14 pass; the M7 baseline recorded; setup notes for both TVs handed over | M7, M12, M14 | M | S | REL-05 | PO + QA |

**Exit criteria** (PRD §9.3)
1. Every v0.1 Must story passes on the LG route and in the CHiQ's Android app, first on staging with the QA account.
2. G0b has passed: since OD-08, the owner has tested the build on both TVs.
3. The PRD §5.1 budgets are met on the reference TV, or the owner has approved a written exception.
4. SEC-08 passes, and a network log of a full session shows only allowed hosts (M10).
5. Setup notes exist for both TVs; deploy, promote and rollback have been rehearsed.
6. The owner's acceptance session passes M12 and M14 and records the M7 baseline. **0 open P1 or P2 defects** in the TV scope. The probe is gone from production.

### 4.7 M6: iPhone and desktop, v0.1 complete
**Goal.** Salon works like an app on the iPhone, at home and away, and on desktop Chrome and Firefox (PRD §9.3, "v0.1 is complete").

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | UI-06 | Touch layouts: phone portrait and landscape, tablet; BottomTabBar (4 tabs in v0.1), SideRail, Sheets; safe areas; targets ≥ 44 pt; S20 phone layout. **Starts in M2.** | PRD §5.3, US-17 AC3, A11Y-01 | M | L | UI-02b, the M2 screens | FE-3 |
| 2 | US-17 | Home Screen app: manifest, `apple-touch-icon`, dark launch screen, `viewport-fit=cover`, a one-time "Add to Home Screen" tip | DIST-03 | M | S | UI-06 | FE-3 |
| 3 | PLT-02 | iPhone player: landscape fills the viewport with our overlay (or the UV-8 fallback), tap shows the controls, system full-screen button, `playsinline`; tracks through Safari's `audioTracks`/`textTracks` | PLY-01, US-42 AC3 | M | M | US-42, UI-06 | PLT + FE-2 |
| 4 | US-45c | Open in VLC (`vlc-x-callback`, the fallback scheme, an "install VLC" hint after 2 s; Infuse if G0-3 calls for it) | PLY-13, SEC-04 | M | S | US-43, US-45a | PLT |
| 5 | US-18c | iPhone setup note: Tailscale with VPN On Demand, the tailnet address, Add to Home Screen | DIST-06, US-18 AC4 | M | S | — | OPS |
| 6 | US-60 | Accessibility basics: accessible names audit, the VoiceOver run (log in, open a film, play, pause, go back), fixes | A11Y-01, A11Y-03 lite, A11Y-05 | M | S | UI-06 | QA + FE-3 |
| 7 | QA-14 | iPhone device run with the owner, at home and away on mobile data; desktop Chrome and Firefox pass | US-17, US-18 | E | M | rows 1–6 | QA |
| 8 | REL-08 | v0.1 complete: `0.1.x` promoted; the M11 two-week clock starts; two weeks later the adoption check, the M8 counters, a retrospective, and the PO re-ranks v0.2 | M8, M11 | E | S | QA-14 | DL + PO |

**Exit criteria** (PRD §9.3)
1. The iPhone Home Screen app and desktop Chrome and Firefox pass the v0.1 Musts. Where G0a showed a capability doesn't exist on a device, the feature is hidden there with a clear message.
2. At home and away on mobile data: the same origin, the same data, full screen, safe areas respected. MKV films offer **Open in VLC** after the link warning.
3. The VoiceOver run passes; reduced motion is respected.
4. The G0-3 8-day storage result is recorded.
5. M11 is checked two weeks later.

### 4.8 Cut line
If v0.1 runs late, the PO cuts **in this order** (PRD §3.5), each time moving the item to v0.2 or Later without touching another story:
1. `US-29b` clean titles (`MOV-05`). **The language chips (`US-29a`) stay.**
2. `US-23b` now/next (`EPG-01`); also dropped by itself if G0-6 failed
3. `US-35` autoplay next and "Still watching?" for episodes (`SER-04`, `SER-05`); the 4-hour live check in US-47 stays
4. `US-22` previous channel (`LIVE-05`)
5. `US-44b` the audio track menu (`PLY-04`); automatic audio and the subtitle menu stay
6. `US-14a` media keys (`NAV-05`)

**Never cut:** any Must; the owner's decisions: the language step (`US-63a`, `US-63b`), built-in subtitles and preferred languages (`US-44a`, `PLY-01f`), French menus (`UI-09`), mixed-direction titles (`UI-03`), the Android app (`AND-02` to `AND-05a`) and the adult lock (`US-49`); and the test and measurement enablers (`QA-*`, `CORE-14`, `US-52a`).

### 4.9 The Fold 4 phase: rounds 12 to 15 (OD-13 to OD-19)
Since OD-14 the work finishes one device at a time, the Fold 4 first, in **rounds**: about a dozen items the orchestrator picks, reviews, merges and puts on staging together, then the owner tests. The rounds below cut across M2 to M6 and V2.0–V2.1. (added 2026-12-21, `DOC-0012b`; before it these items lived in the briefs and in [ADR-0020](adr/0020-several-accounts-together.md) §8)

**Status** is as of 2026-12-23. "Merged" means on `main` through the pull request named. The pull requests are those of the public repository.

**Round 12: the Fold 4, part 1** (OD-14 items 1 to 3). Its design PR for ADR-0020 is #16.

| # | ID | Item | Links | Pri | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | US-42c | Touch gestures in the player: double-tap to seek, swipe for the volume, sideways swipe to change channel | OD-14 item 2, NAV-08 lite, UX §5.8 | M | M | US-42 | FE-2 | Merged (#15) |
| 2 | CHORE-BUDGET-1 | Two CSS budgets, entry and all files; where the CSS and the first download go | PRD §5.1, 04 B6 | E | S | FND-08 | OPS | Merged (#17) |
| 3 | US-45d | "Open in another app" from a browser on an Android phone or tablet | PLY-13, US-45 | M | S | US-45a | PLT | Merged (#18) |
| 4 | UI-06b | Every screen finished on the Fold 4, folded, on its side and unfolded | OD-14 item 1, §4.7 row 1 | M | M | UI-06a | FE-3 | Merged (#19) |
| 5 | US-51c | A failed playback keeps the controls, its words in a panel over the bottom row | OD-14 item 3, DIAG-03, UX §4.14.2 | M | M | US-51b | FE-2 | Merged (#20) |
| 6 | US-47 | Release acceptance (§4.3 row 41): the page hidden, "Still watching?", Back | PLY-27 | M | S | PLY-01e | PLT | Merged (#21) |

**Round 13: the Fold 4, part 2, other sources** (OD-14 item 4 step 1, OD-15; ADR-0020 §8)

| # | ID | Item | Links | Pri | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|---|
| 7 | CORE-01b | Contract PR: `PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId` | ADR-0020 §6 | M | S | ADR-0020 | TL | Merged (#23) |
| 8 | DOC-0020 | ADR-0020 accepted and amended for OD-15; its sections in 02, 03 and 05 | OD-15 | M | M | OD-15 | TL | Merged (#24) |
| 9 | CORE-19a | `SourceSessionPool` and `PlayHolds`; the account services through them | ADR-0020 §1 | M | M | — | BE-2 | Merged (#25) |
| 10 | QA-02b | The mock provider serves several accounts, with busy, expired and failing streams per account | 04 §6.4 | M | M | QA-02 | BE-1 | Merged (#26) |
| 11 | BUG-PLY-12 | A failure stays through another app and the page hidden; no start while hidden | PLY-13, PLY-27 | M | S | US-45d, US-47 | PLT | Merged (#27) |
| 12 | BUG-CSS-IS-1 | Focused TV rows on Chromium 79: the CSS Modules step gets the floor's targets; `build:check` refuses `:is()` | 04 §1.5 B1, §1.6 | M | S | — | FE-1 | Merged (#29) |
| 13 | CORE-19b | Matching across accounts: category keys, item facts, levels | ADR-0020 §2 | M | M | 9 | BE-2 | Merged (#30) |
| 14 | PLY-28 | Other sources when a stream fails, the out marks, the controller with an origin | ACC-05, US-65 | M | L | 7, 9, 15 | PLT | Merged (#31) |
| 15 | CORE-19c | The source finder: an item's copies in the other accounts, bounded and remembered | ADR-0020 §2.4 | M | M | 9, 13 | BE-2 | Merged (#33) |
| 16 | CHORE-PLAYER-12 | The player's follow-ups from round 12 | US-42, US-42c, US-51c | M | S | 1, 5 | FE-2 | Merged (#32) |
| 17 | US-66 | Settings → Playback, "When a stream fails" | US-66 AC1 | M | S | 14 | FE-3 | Merged (#34) |
| 18 | US-65 | Other sources in the player: the panel's offers, the sheet, the notice, the source line | US-65 | M | M | 8, 14, 15 | FE-2 | Merged (#35) |

**Round 14: grouped Live TV and the account chooser, phone-to-TV login, next film** (OD-14 item 4 step 2, OD-15, OD-16, OD-17)

| # | ID | Item | Links | Pri | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|---|
| 19 | CORE-19e | The view ("All accounts" or one) and its choices, the account a library record plays from, any account's catalogue, the expiry facts across accounts | ADR-0020 §9, §10.4, §12 | M | M | 9 | BE-2 | Merged (#36) |
| 20 | CORE-19d | `GroupedLive`: groups, rows, visibility and favourites across libraries | ADR-0020 §4 | M | L | 9, 13, 19 | BE-2 | Merged (#41, #47) |
| 21 | US-69a | The account chooser: the chip names the view, "All accounts" first; routes with `acc` | US-69, UX §4.4 | M | M | 19 | FE-2 | Merged (#42) |
| 22 | US-67 | Grouped Live TV; Settings → Accounts, "Live TV from every account" | US-67, US-66 AC2, UX §4.6 | M | L | 7, 20, 21 | FE-3 | Merged (#48, #57) |
| 23 | US-68 | Content languages: choices for each server | US-68, UX §4.17 | S | S | 20 | FE-3 | Merged (#59) |
| 24 | CHORE-BUDGET-2 | The first download 148.0 → 134.0 KB: the `ui` and `core` packages declare their side effects | 04 B6 | E | S | — | FE-1 | Merged (#37) |
| 25 | BUG-CSP-VTT-1 | hls.js's subtitle tracks without the `data:` loads the CSP refuses | 03 §7.3 | M | S | PLY-01d | PLT | Merged (#38) |
| 26 | BUG-PLY-13 | Playback fixes left by round 13's reviews (the list is in its brief) | PLY-28, US-65 | M | S | 14, 18 | PLT | Merged (#40) |
| 27 | US-70 | Previous and next film from the player, and the end card; with `US-35` (§4.3 row 52), so "next" has one design for films and episodes | US-70, US-35, OD-17, UX §4.11.2, §4.11.8 | S | M | US-36, US-42c, US-51c | FE-2 + PLT | Merged (#44) |
| 28 | CHORE-PLAYER-13 | The player's follow-ups from round 13 (the list is in its brief) | US-42, US-65 | M | S | 18 | FE-2 | Merged (#50) |
| 29 | DOC-0012b | ADR-0012 amended for several accounts; US-05 and US-70 in 02; S04, S05 and the player's "next" in 05; 03 §4.7; this section | OD-16, OD-17 | M | M | OD-16, OD-17 | TL | Merged (#39) |
| 30 | CORE-01c | Contract PR: `HandoffEnvelope` v2 with a list of accounts, and its schema | ADR-0012 §3 | M | S | 29 | TL | Merged (#68), in round 15 |
| 31 | CMP-01 | Companion skeleton (§5 row 2), without the server: `capabilities` answers `handoff: false` until row 32 | §5 row 2 | M | M | CORE-01 | BE-1 | Merged (#43) |
| 32 | CMP-02 | Handoff module (§5 row 5): 1 to 20 accounts, 32 KB, 16 codes | §5 row 5, ADR-0012 | M | M | 30, 31 | BE-2 | Merged (#46) |
| 33 | CORE-17 | `HandoffService` (§5 row 6): receive, check, match, keep several at once; send | §5 row 6, 03 §4.7 | M | M | 30, CORE-12 | BE-2 | Merged (#49) |
| 34 | US-05a | Receive from my phone (S04, TV) (§5 row 7) | §5 row 7, UX §4.3.1 | M | M | 33 | FE-2 | Merged (#52) |
| 35 | US-05b | Send to TV (S05) (§5 row 8) | §5 row 8, UX §4.3.2 | M | M | 33 | FE-2 | Merged (#51) |
| 36 | INF-7 | Server extension (§5 row 1), **by the orchestrator after `CMP-01` is merged,** in a window the owner approves (O-31); staging first | §5 row 1, OD-16 item 4 | E | S | 31, O-31 | Orchestrator | Done on 2026-12-21 (#45); staging runs the companion |
| 36a | BUG-PLY-14 | The live bottom row on a phone once **Last channel** shows, and the account's name in the banner | US-42c, US-67, UX §5.8 | M | S | 22, 28 | FE-2 | Merged (#64) |
| 36b | CHORE-LIVE-15 | The channel list over the video shows what is in while an account is slow or down; two follow-ups of rows 22 and 23 | US-67 AC2, US-68, UX §4.11.3, §4.17 | M | S | 22, 23 | FE-3 | Merged (#65) |

**Round 15, the technical part:** three pieces without a screen and their follow-ups, built before the owner's test of round 14 (OD-18 item 3). The screens below use them. (added 2026-12-22, `DOC-R15`)

| # | ID | Item | Links | Pri | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|---|
| 37 | CORE-19f | The grouped film and series rails, by grouped Live TV's rules and code; the source an entry shows; favourites across libraries | US-69 AC3, AC7, ADR-0020 §11 | M | S | 13, 19, 20 | BE-2 | Merged (#56) |
| 38 | CORE-11c | The library across the accounts: Continue watching, Up next's records, favourites and badges from every taking-part library | US-69 AC3, ADR-0020 §10 | M | M | 19, 20 | BE-2 | Merged (#58) |
| 39 | US-29b, part 1 | Clean titles (§4.3 row 50), the rules only: `cleanTitle`, measured on 224 invented names. Part 2 is the data, part 3 the screens (rows 45 and 46) | MOV-05, US-29 AC1, AC4 | S (cut 1) | M | CORE-18a, 13 | BE-2 | Merged (#60) |
| 40 | CHORE-LIB-15 | The open points of rows 37 and 38 found in review, before a screen uses them | ADR-0020 §10, §11 | M | S | 37, 38 | BE-2 | Merged (#62) |
| 41 | CHORE-TITLE-15 | The open points of row 39 found in review | US-29 AC1 | E | S | 39 | BE-2 | Merged (#63) |

**Round 15, the screens:** they start while the owner tests round 14 (OD-19 item 1). What the owner reports on round 14 goes first. (added 2026-12-22)

| # | ID | Item | Links | Pri | Size | Depends on | Role | Status |
|---|---|---|---|---|---|---|---|---|
| 42 | US-69b, part 1 | The library and the film and series rails across the accounts wired to the app; ☆ and Resume on another server's page | US-69 AC3, ADR-0020 §10, §11, §12 | M | S | 37, 38, 40 | FE-2 | Merged (#69) |
| 43 | US-69b, part 2 | Home across the accounts | US-69 AC3, ADR-0020 §10, UX §4.5 | M | M | 42 | FE-2 | Merged (#76) |
| 44 | US-69c | Movies and Series across the accounts: one rail, one account's grid, the **From:** switch | US-69 AC3, AC7, ADR-0020 §11, UX §4.7 | M | M | 21, 42 | FE-3 | Merged (#75) |
| 45 | US-29b, part 2 | Clean titles in the data worker; the year rule of OD-19 item 3 | US-29 AC1 | S (cut 1) | M | 39, 41 | BE-1 | Merged (#70) |
| 46 | US-29b, part 3 | Clean titles on the screens: the removed tags as chips, the raw name in small text | US-29 AC2, AC3 | S (cut 1) | S | 44, 45, 48 | FE-3 | Merged (#78) |
| 47 | CHORE-PLAYER-15 | The player on the phone: Last channel's icon (OD-19 item 2), one line of controls on an episode, a banner that keeps its height, small points of round 14's reviews | US-22, US-23, US-42c, UX §4.11.4 | M | S | 36a, 36b | FE-1 | Merged (#71) |
| 48 | CORE-11d | Contract PR: `ItemSnapshot.name`, the raw name in a library record | 03 §5.2, US-29 | S | S | 45 | TL | Merged (#73) |
| 49 | CHORE-SHELL-15 | The TV header that came and went on the second row of a list; small points of this round's reviews | US-12 AC5, US-69, UX §4.4, §4.7 | M | M | 43, 44 | FE-1 | Merged (#77) |

`CORE-01c` (row 30) was made in this round too. **Round 15 is complete, and on staging since 2026-12-23.**

- **Production has no companion until its first promote:** its `/api/*` answers 502, and the handoff screens stay hidden there (US-05 AC7).
- **After round 15** come the new look (§6.1; the orchestrator's order, OD-20), then the features of OD-33 (§6), then OD-22's order: what is left of the Fold 4 phase, the CHiQ, the companion's search, the iPhone, the LG.

---

## 5. v0.2: the companion
**Goal.** The companion service arrives on CT 110 as two instances, production and staging (ADR-0010, 06 §3.9, §8.5). **Logging in on the TV from the phone comes first**, because daily trial replacement on a TV is the biggest remaining pain (OD-03). Then whole-catalogue search with Arabic-aware matching, then one card per film across the accounts (OD-24), then export/import, fast scrolling and the device report. **Since OD-16, rows 1, 2 and 5 to 8 are built in round 14** (§4.9), before v0.1 is complete; rows 3 and 4 stay with search.

**V2.0 Companion platform**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 1 | INF-7 | Server extension after a **new owner approval** (root in the CT): NodeSource Node (step E1), the two `salon-companion@` instances, users, env files, HMAC keys and the one sudo rule (step E2), step 7 re-run with `SALON_COMPANION=1`, `systemd-analyze security` recorded (GI-3). **Done 2026-12-21** (#45) | 06 §8.5, ADR-0016, OD-16 item 4 | E | S | CMP-01 merged, O-31 (was: v0.1 complete) | OPS (orchestrator) |
| 2 | CMP-01 | Companion skeleton: Fastify 5; guards (address allowlist, a `Host` allowlist of the instance's own two origins, `Origin` + JSON, body and rate limits); redacting logger; `health` (reports the running `buildId`) and `capabilities`; Rolldown bundle; `inject()` tests; `deploy.sh` uploads the companion part. **Done** (#43) | SRV-01, SEC-03, US-62 AC5, ADR-0010, ADR-0016 | M | M | CORE-01 (no longer `INF-7`: it is built and tested without the server) | BE-1 + BE-2 |
| 3 | QA-15 | **Companion memory benchmark** (04 §6.8, gate G20): the real companion against the mock provider serving the `QA-04` catalogue; fails above any limit in the **ADR-0011 budget table**. Written now with a stub build, so it gates `CMP-03a` from its design PR on. **Done** (#83); the real build replaced the stub in #100 | ADR-0011 §6, CTO M-2 | E | M | CMP-01, QA-04 | QA + BE-1 |
| 4 | GZ-02 | QA sink module, **staging instance only** (`SALON_QA_SINK=1` only in `staging.env`); test-mode builds switch from `/qa/r` to it; then `/qa/r` is removed. SEC-08 and a config check prove production has neither. | CTO C-12, ADR-0010 §2 | E | S | CMP-01, QA-09 | BE-2 + QA |

**V2.1 Phone-to-TV login (first user-facing item; round 14, one or several accounts per code)**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 5 | CMP-02 | Handoff module: code and poll token, **2-second polling** (no long-poll), read once, 10-min TTL, 5 wrong codes per minute per address, memory only, never logged; an envelope of 1 to 20 accounts, 32 KB at most, 16 open codes; `features.handoff` becomes `true`. **Done** (#46) | SRV-19, ONB-05, US-05 AC4–AC6, ADR-0012 | M | M | CMP-01, CORE-01c | BE-2 |
| 6 | CORE-17 | `HandoffService`: receive (create, poll every 2 s, check each account, match by server and user name, keep the ticked ones in one go without activating each) and send (the ticked saved accounts, or a new one after `ONB-06`). **Done** (#49) | ONB-05, US-05 AC2, AC3, AC9–AC11, 03 §4.7 | M | M | CORE-01c, CORE-12 (CMP-02 for the end-to-end test) | BE-2 |
| 7 | US-05a | Receive from phone (S04, TV): the code, a lazy QR code (lean-qr) for the same channel's tailnet origin, the validity; then one row per account with its result, all or some kept, a match updated, **Replace** only as an unticked offer (it was the default before OD-16). Hidden without the companion. **Done** (#52) | ONB-05, SRV-19, US-05, UX §4.3.1 | M | M | CORE-17, US-04, US-08 | FE-2 |
| 8 | US-05b | Send to TV (S05, phone, tablet and desktop): code input; the saved accounts with checkboxes and "All"; the new-details path; `#/send?code=`. Hidden without the companion. **Done** (#51) | ONB-05, UX §4.3.2 | M | M | CORE-17 | FE-2 |

**V2.2 Whole-catalogue search**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 9 | US-38 | `core/search` matching on the `CORE-18a` normaliser: word prefixes, one typo in words of 5+ letters, ranking, Arabic and Latin parts of a name both match; benchmark on 80k rows. **Done** (#82) | SRCH-02, SRCH-10, ADR-0011, ADR-0019 §7 | M | M | CORE-18a, QA-04 | BE-2 |
| 10 | CMP-03a | **Index builds, design PR first:** in a `worker_threads` worker; `indexId` = HMAC of the host plus a catalogue fingerprint if G0-9 passed, otherwise host plus user name; reuse for 6 h; lists fetched one after another with the Xtream adapter (`role: 'server'`); outbound guard; one file per account with no credentials and no host in `/var/lib/salon/<instance>/index/`, the matcher's prepared rows and the items in compressed blocks (format 1: `server/companion/src/modules/search-index/DESIGN.md` §5); one build at a time; classifier tags at build time; clean-up after 30 days. **Done** (design #91; #93, #92, #98, #100). Nothing asks for a build before `CORE-16` | SRV-07 lite, SRCH-03 lite, US-37 AC3–AC4, ADR-0011 | M | L | CMP-01, CORE-04c, US-38, QA-15 | BE-1 |
| 11 | CMP-03b | Search endpoint: exclusions from the visibility function, the adult flag, 50 results per kind, ≤ 200 ms P95, ≤ 50 KB. **Several accounts' indexes stay in memory together, within one budget in MB** (an amendment of ADR-0011 §6 in this item, which said one index at most, of 100 MB; one takes 20 to 35 MB). "One resident index" also stands in the PRD (§5.1, Memory) and in 03 (§2.4's diagram and §5.5): this item corrects them. **Done** (#104) | SRCH-01, SRV-07 lite | M | M | CMP-03a | BE-1 |
| 11a | CHORE-CMP-16 | A list is weighed before it is parsed. Goal: no answer of a provider can end the companion's process during a build (ADR-0011 §1, AM-33); and the worker or child process question is settled: the worker stays (AM-37). **Done** (#108); what the reviews of the search left followed as `CHORE-SEARCH-17` (#128) | ADR-0011 §1 | E | S | CMP-03a | BE-1 |
| 11b | CORE-01e | The index contract: what a build is doing, why it failed, and a way to stop it. **Done** (#97) | US-37 AC3, ADR-0011 §1 | M | XS | CMP-03a's design | TL |
| 12 | CMP-05 | **Paged category endpoint** `GET /api/v1/index/<id>/categories/<kind>/<cat>/items`, read by the device's catalogue repository on `CATEGORY_TOO_LARGE` (AM-39). **Done** (#116); it shows once an account has an index, which comes with `US-37` | m-11, ADR-0011 §7, US-26 AC5 | M | M | CMP-03a, CORE-04d | BE-1 |
| 13 | CORE-16 | `SearchService`, **design PR first: one account or every account together, from its first day** (OD-23 item 1; it was §6.2 row 4). The design amends what still says otherwise: PRD `ACC-14` and US-69 AC7, ADR-0020 (four places), ADR-0011 decision 5. Then: the server first, the worker fallback over cached categories, a 300-ms debounce, builds only when a person opens Search (OD-23 item 2), `search.scope`. **Design done** (#102), then five pull requests: four are done (#106, #112, #117, #118); the fifth, the wiring in the root, came with `US-37` (#176) | SRCH-01, SRCH-03, US-37 AC3, AC5 | M | L | US-38, CORE-12, CMP-03b, CORE-01e, CHORE-CMP-16 | TL + BE-2 |
| 14 | US-37 | Search screen (S14) and the Search tab: grouped results with language chips (US-29 AC5), scope notices; in the new look, on the stage of `UI-13b`. **Done for the phone, the Fold and the laptop** (#176), and for the TV, `UI-10` (#240) | SRCH-01, UX §4.10 | M | M | CORE-16, US-11b, UI-13b | FE-3 |
| 14a | CORE-20 | **One card per film and per series across the accounts, design PR first** (OD-24): where one category's lists are joined, within the byte guard; what a version is, two copies of one account and films without a year included; what the card opens; progress and favourites of a title that two accounts have; what shows without the companion; the PRD's story `US-71` with it, and what says otherwise today: PRD US-69 AC3 and AC7, `ACC-14`, `MOV-08`; ADR-0020 §5, §10.2, §11 and its consequences; 05 §4.7. **The design comes before `UI-15` and `UI-16`;** then the code. **Design done** (#105); of its code, 0 to 3 and 4a are done (#120, #119, #123, #124, #127) with what their reviews left (`CHORE-CARDS-17`, #130); 4b (the next copy when one fails, OD-26) and 5 (series in two accounts) are done too (#134, #138) | MOV-08, ACC-14, OD-24 | M | L | CORE-16's design | TL + BE-2, FE-2 |
| 14b | US-71 | The same on the screens: Movies and Series without **From: …** where the lists are joined, the versions on the film's and the series' page, Home's favourites, and the next episode offered from another account: **the owner's five choices, OD-25, and OD-26 for 4K.** Three parts (DESIGN.md §12): the grids, the pages with Home, the next episode elsewhere. The grids note no card before Home goes by title, or Home would show a film twice. With the second, **Clear watch progress** under All accounts clears every saved account's library, and its words in Settings change. **All merged:** the grids (#212); the pages with Home (#219), Sources (#222) and Play on a version that this device is known not to play (#230); the next episode elsewhere (#234); an account that never answers is named (#221). UNVERIFIED on the owner's devices | MOV-08, ACC-14, OD-25, OD-26 | M | M | CORE-20, US-37, UI-15, UI-16 | FE-2 |
| 14c | PERF-TURNS-1 | Accounts that never answer don't hold up the others: a call with nothing after 1 s gives its place to the next one (ADR-0020 §1.6). **Merged** (#226), with what its review left (#242: what the person asks for goes first). UNVERIFIED on the owner's devices and with real servers | ACC-14, ADR-0020 §1.6 | H | M | CORE-20 | BE-1 |
| 15 | CMP-04 | Measure a real index build on the **staging** instance (GI-7): time and peak memory against the ADR-0011 table | US-37 AC3, ADR-0011 §6 | E | S | CMP-03b | BE-1 + OPS |
| 16 | UI-10 | **Search on the TV, with its remote** (the TL, 2026-12-26; this row was the on-screen keyboard, only if UV-4 failed): the section first in the top line, the screen S14 for the remote, the TV's own keyboard (UX-13; UV-4 stays UNVERIFIED). The in-app keyboard is Later (`SRCH-05`) | US-37, UX §4.10 | S | M | US-37, UI-13b | FE-3 |

**V2.3 The rest**

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 17 | US-41 | Export and import: versioned JSON (`salon-export`), the "include accounts" warning, merge rules, an all-or-nothing import; carries language choices and track settings. Two pull requests: `US-41a` the service, `US-41b` its part of Settings. **Done** (#107, #111) | LIB-08, US-63 AC13 | S | M | CORE-08, UI-08 | BE-2 + FE-3 |
| 18 | US-14b | Holding a key speeds up long grids. **Done** (#110) | NAV-06, US-14 AC2 | S | S | US-11b, UI-04 | FE-1 |
| 19 | US-52b | Device capability report: formats and keys received | DIAG-05, US-52 AC5 | S | S | US-52a | PLT |
| 20 | QA-16 | v0.2 device runs on all four device types (staging, QA account): handoff to both TVs, search on both TVs, export on the iPhone and import on the laptop | PRD §9.3 | E | M | rows 1–19 | QA |
| 21 | REL-09 | v0.2 release: `0.2.0-rc.N` on staging, server-side credential inspection after handoffs and index builds (US-05 AC6, US-37 AC4), tag, promote, rollback rehearsal | US-62, PRD §9.3 | M | S | QA-16 | OPS + QA |

**V2.4 Beyond the provider** (OD-09)

| # | ID | Item | Links | Pri | Size | Depends on | Role |
|---|---|---|---|---|---|---|---|
| 22 | PLY-07b | Online subtitles through the companion: search by title, year and TMDB id, a list to pick from, the timing offset of `PLY-07a`; the account and key stay on the server; only titles and ids leave the house | PLY-07, OD-09 | M | M | CMP-01, PLY-07a, O-33 | BE-1 + FE-2 |
| 23 | US-64 | **Smart categories:** saved filters (rating ≥ N, year, language chips, genre where given) over the whole-catalogue index, shown first in the Movies and Series rails and as Home rows (HOME-04, HOME-05), result pages of a route of their own, beside `CMP-05`'s. **Design done** (#125: `packages/core/src/app/smart/DESIGN.md`), then eight small pull requests: the contract is done (#132); the server's two, the setting and the device's service are done (#136, #137, #135, #145), and opening a smart category may ask for a build, as opening Search does (OD-27); the three screens wait for the new look; `US-72`'s design (ADR-0024 §7, #150) says how the two stand together | MOV-03, HOME-04, HOME-05, OD-09 | M | L | CMP-03b, CHORE-SEARCH-17; its screens: CORE-16, CORE-20, UI-14, UI-15 | TL, BE-1, BE-2 + FE-3 |
| 23a | CORE-18c | **Languages read in more ways of naming a category:** other separators, two codes one after the other, plain words. Found on the owner's lists: of 3,737 names, 2,232 said no language to the old rules, about 1,000 to these. **Done** (#152); on the real lists 995 names stay unsure, most of them because they say no language | OD-29, ADR-0019 | M | S | CORE-18a | BE-2 |
| 23b | US-72 | **Salon's own categories:** one global list for all accounts, a language and a theme for each, by default in place of the providers' categories, which stay one step away; for films a category for each of the last three years with a genre filter. **Design done** (#150: ADR-0024), then small pull requests, in the order of its brief's §5: the reader and its words (#157, #164, #166, #194), the pages' contract and the companion (#162, #170, #172), the entries and their reading (#186, #195, #199, #211, #216, #220, #229, #236), Live TV's rail on every device (#208, #215), Hide (#217), a preparation once a day a server for the whole house (#223, #228, #231), Movies and Series (#227) with the genres under a year (#233, #239). **PR 7,** the headings, the counts, the list of languages and the lists of "Others" on Live TV's rail, is the last one. UNVERIFIED on the owner's devices. The rules are tested on real lists by the orchestrator (OD-29 item 4) | OD-29, OD-30 | M | L | CORE-18c, US-64; its screens: UI-15, UI-17 | TL, BE-2 + FE-3 |
| 23c | CORE-21 | **A film is looked for by its title in every account,** through the home server's index, and not only in a category of the same name: the owner's accounts never found one another's copies. **Done** (#151); then `CORE-21b` (#168) and `CORE-21d` (#177), both merged: its speed with many accounts of which some don't answer (22 accounts, 4 of them silent, took 94 s to 188 s before) | ADR-0020 §2.4 | M | M | CORE-16 | BE-2 |
| 24 | CMP-06 | **Brought forward (OD-29), designed with 23b (#150): the owner has the account and its key (O-34), and typed it on the home server on 2026-12-25 (step E3).** **Its pull requests are all merged** (its brief §5): the contract (#154), the client with the match and the cache (#165), the key's place (#163, #193), the notice in About (#188), the passes, at any hour for the first one (OD-31; #187, #196), and the logo (#197), which lets the passes start with the first release that has it. The night's own backup leaves the key out (06 §9, GI-13). **Still open:** `E3b` again after #193, with the owner's word. What the passes find on real lists: UNVERIFIED. Ratings and genres from an outside metadata service where the provider's are empty, cached on the server, the key on the server | OD-09, OD-29 | M | M | CMP-03a, O-34 | BE-1 |

**Exit criteria** (PRD §9.3)
1. Every v0.2 Must story passes on all four device types.
2. The companion stays within the ADR-0011 budget on CT 110 (`QA-15`, `CMP-04`). A deliberately broken companion build on staging is reverted automatically by `salon-activate`; production keeps running.
3. M6 (search P90 ≤ 1 s) and M7 (replacing an account and watching again in ≤ 2 min) pass.
4. QA finds no credential on the server's disk or in its logs after a handoff and an index build (US-05 AC6).
5. The QA sink exists only in the staging instance.

---

## 6. Every other feature, in phases (OD-20)
[OD-20](decisions-log.md) gives every remaining feature a place. The phases below run one after the other; the items inside a phase are in order too. A phase becomes rounds, as in §4.9, when its turn comes: only then does each item get its PRD story, its ID where it has none, its size checked and its brief. Sizes here are first estimates (UNVERIFIED). The ideas are described in [ideas-beyond-the-provider.md](ideas-beyond-the-provider.md).

**Now: five features, one at a time** ([OD-33](decisions-log.md), 2026-12-26). They come before everything in the table below that isn't done; the rest of the table keeps its order after them.

| # | Feature | Where |
|---|---|---|
| 1 | The Android app, until an installed version plays channels and films: the Fold 4, then the CHiQ | [ADR-0021](adr/0021-android-app.md), "Delivery" |
| 2 | Films and series sorted with the film database: a title is looked for by its name when the provider's number is wrong; the original language and the genres; the provider's category when nothing is found. The categories wanted: [OD-34](decisions-log.md) point 4. **Under way: `CMP-08`,** the server first, because the home server needs 20 to 26 hours of slow requests; then the contract, the device's service and the screens | `US-74`, [brief](briefs/CMP-08.md), [ADR-0024](adr/0024-salon-categories.md) §1.1, §6.1, §9 |
| 3 | The actors' pages. **The design and its pull requests: [`UI-23`](briefs/UI-23.md)** (US-75, 05 §4.9.1, ADR-0024 §9.2) | §6.2 row 5 |
| 4 | "Salon anywhere", [ADR-0025](adr/0025-salon-anywhere.md), in two parts ([OD-37](decisions-log.md)). **Part 1, accepted:** the library, then the accounts, shared at home by the screens that have the Android app and kept on the home server, encrypted, with nothing open to the internet. Three deliveries: [`SYNC-01`](briefs/SYNC-01.md) (favourites and places), then the backup, then the accounts. **Part 2, only proposed and not to be built:** a public `https` address behind a login, and streams through home when away; the owner is asked again after using part 1 | `SYNC-01` to `SYNC-04`, `SRV-11`; part 2: `SRV-12`, [ADR-0018](adr/0018-https-mode-deferred.md) |
| 5 | The option "Ramadan evenings", with prayer times and adhkar. It may miss Ramadan 2027 | §6.1.1 |

**A small item right after `SYNC-01`:** in the app, the same proof of the server (ADR-0025 §3) before today's calls that carry a login: an index being prepared, the phone-to-TV code.

**The whole order**

| Step | What | Where |
|---|---|---|
| 1 | Round 15: every account on Home, Movies and Series; clean titles; the player on the phone. **Done** | §4.9 |
| 2 | **The new look** (the TV first), then **Ramadan evenings** (OD-21): fifth in the table above since OD-33 | §6.1, §6.1.1 |
| 3 | The rest of the existing plan, in OD-22's order (item 8): **the CHiQ,** as the Android app of [ADR-0021](adr/0021-android-app.md), whose items (`AND-01` and on, in its "Delivery") replace §4.4's launcher; the companion's search and the rest of v0.2 (§5); the iPhone (§4.7); the LG (§4.5). `AND-00`, the measure on the TV, is **done** ([results](qa/and-00-results.md)): and `UI-21`'s rebuilt lists pass there, so the TV keeps web screens (§6.1, OD-28). `AND-01`, the app's contract, is **done** (#155). The rest of the app may start since `UI-21`'s result (2026-12-25); `INF-4b` waits for the owner's answer about the copies. Production (§4.6): decided at the end of each device's phase (OD-14 item 1) | §4, §5 |
| 4 | **Films and series** | §6.2 |
| 5 | Everyday comfort | §6.3 |
| 6 | Live TV and sport | §6.4 |
| 7 | The home's screens together | §6.5 |
| 8 | The people at home | §6.6 |
| 9 | The relay | §6.7 |
| 10 | When something calls for it | §6.8 |

**Why this order.** Films and series right after the existing plan (step 4) is the owner's choice. The new look at step 2 is the orchestrator's order, proposed to the owner, who has since chosen its direction (OD-22). The Ramadan evenings followed it because they were tied to a date; since OD-33 they come after "Salon anywhere", the owner's order. Then the small things that need no server and no outside account come first. Live TV follows, because the household uses it every day. The screens together need one shared base in the companion, and profiles are worth more once the screens share a library. The relay comes last: it needs a new container, the graphics chip and an owner window. **A phase isn't a wall:** a small item may ride along with a round that already changes the same screen, and the owner may pull anything forward.

### 6.1 The new look
Starts right after round 15. The owner chose the direction on 2026-12-22 ([OD-22](decisions-log.md)), "Le salon" in its colouring Velours, and said yes to its 18 changes: modern and simple, **the TV with its remote as the target**, to ship as an Android app. [docs/05](05-ux-design.md) has the rules and [docs/design](design/README.md) the pictures. (refined 2026-12-22, `UI-12`)

**What the order is for.** A usable TV version as early as possible (Home, Live TV and the player are what a household uses every day), with the Fold and the phone in the same items; the app works after every merge; two looks never show side by side on one device. (amended 2026-12-24, OD-28) **The TV's part of items 3 and 5 to 10 waited for `UI-21`, which passes on the TV since 2026-12-25,** and came in pull requests of its own.

**Where it stands (2026-12-26).** Items 1 to 9 are merged for every device. Of 10, J14's start on the last channel (#241) and J11 are left; then 11, `UI-20`. **UNVERIFIED on the real devices:** nothing merged since the evening of 2026-12-25 has been tried on the owner's TV or phone.

| # | ID | Item | Size | Lane; files | Depends on |
|---|---|---|---|---|---|
| 1 | UI-12 | The directions as pictures; the owner's choice; docs/05 rewritten, the cost measured; then the owner's answers (Velours, Rubik, J1 to J18) and one picture per screen in `docs/design/`, in two series: nothing is left to draw before an item starts. **Done** (#79, #81; the second pictures 2026-12-23) | M | Docs | — |
| 2 | UI-13a | **The paint:** the tokens under their old names, the font (files, tool, licence, budget lines), the icons, the shared pieces' shapes, the TV's four signs of focus. Every screen changes colour on the same day. **Can start as soon as 1 is merged;** its brief says what it must leave open for `AND-00`. **Done** (#90) | M | L5 FE-1; `ui/{styles,components,icons,virtual}`, `index.html`; the budget and licence tools with L1 | 1 |
| 2a | CORE-11e | Two small data pieces for the look: the picture's address in a library record (`ItemSnapshot.backdrop`), and the channel watched last, kept on the device with its time. **Done** (#85) | S | TL; L3 BE-2 | — ; beside 2 |
| 2b | CHORE-GRID-16 | A move in the TV's poster grid draws only what changed. It is faster on a slowed Chromium 79 (figures in #94); whether a move stays under 100 ms is judged on the real TV. **Done** (#94) | S | L5 FE-1; `ui/virtual`, with `features/browse` | 2 |
| 2c | CHORE-CSS-16 | Short class names in the build: all styles from 45.0 to 41.3 KB, so that the next screens have room. **Done** (#99) | S | L1 OPS | 4 |
| 2d | UI-21 | **The TV's list and wall rebuilt,** a prototype: recycled rows, each a layer painted once, the focus as one frame above them, the real look with the lamp's light and the arch's window, Salon's own data. Measured on the owner's TV: the limits are in [ADR-0021](adr/0021-android-app.md) §1.5, what is measured with them in [ADR-0023](adr/0023-tv-screens-in-compose.md) §3. **Done (#158), and it passes on the TV** (2026-12-25, [ADR-0021](adr/0021-android-app.md) §1.5): every screen of the TV uses it. `UI-21b` (#181): the rail of categories, the one place that Salon shows and that doesn't pass yet, waits at the remote's own pace; UNVERIFIED on the TV. `UI-21c` (#184): the rebuilt lists on every TV, the switch and the old tiles deleted ([brief](briefs/UI-21.md)); UNVERIFIED on the TV | L (the prototype stands for the design) | L5 FE-1, with L7 PLT for the measure; the files its brief names | 2b, `AND-00` |
| 3 | UI-13b | **The TV's stage,** in two pull requests. *First:* one top line, the wall, the table, side sheets, the stage's API frozen, Back in a section, the plain stage for the screens not redrawn yet; the laptop with it. *Second:* the accounts' side sheet with its second group (From, Sort, Hide), and the expiry line in the banner's place. **Design merged** (#84): its types are frozen, for the TV too since `UI-21`'s result. **Done:** the laptop's half (#160), the TV's half (#189), the accounts' sheet and the expiry line (#198) | L (two PRs) | L5 FE-1; `ui/shell`, `ui/components`, and **by name, lent by L6:** `features/accounts/{switcher.tsx,chooser.ts,switcher-model.ts,expiry-banner.tsx,expiry-banner-model.ts}` with their tests and styles | 2; for the TV's half 2d (done) |
| 4 | UI-13c | **The touch stage:** the table at the foot of the phone and the Fold, with its slot and tabs; the title's line with the round accounts button (J16); bottom sheets; the window, and the lamp's light, which shows only under a screen already redrawn. **Done** (#96), ahead of 3, which waited for `AND-00` | M | L5 FE-1; `ui/shell`, `ui/components` | 2 (it shares only the API's names with 3) |
| 5 | UI-14 | **Home,** with the evening grid. **Done:** the phone, the Fold and the laptop (#179), the TV (#204, with #203 and #207) | M | L6 FE-2; `features/home` | 3, 2a (else the poster and no last channel), US-69b (merged) |
| 6 | UI-17 | **Live TV** and the channel's side sheet. **Done:** the phone, the Fold and the laptop (#185), the TV (#206) | M | L6 FE-3; `features/live` | 3 (its second pull request for Hide) |
| 7 | UI-18 | **The player:** the live table, the film's keys, sheets, failure, end cards. **Done:** the phone, the Fold and the laptop (live #192, films and ends #210), the TV (live #232, films and ends #237) | L (four PRs: live; films and ends; the same two for the TV) | L6, a third agent, with L7 as reviewer; `features/{player,tracks,errors}` | 3 |
| 7a | CHORE-PLAYER-16 | "When a stream fails" is on **Switch automatically** by default, for films, episodes and channels (J9). One constant, its tests, and ADR-0020's open question 2 closed; a device that has a choice keeps it. **Done** (#210) | XS | L7 PLT; `core/app/playback/other-sources-setting.ts` | 7's second pull request, whose failure screen says what happens |
| 8 | UI-15 | Movies and Series: categories, grid. **Done:** the phone, the Fold and the laptop (#202), the TV without a toolbar (#235) | M | L6; `features/browse` | 3 (both), US-69c, `CORE-20`'s design |
| 9 | UI-16 | The film and series pages, with their sheet "About this film" or "About this series". **Done:** the TV (#205), the phone, the Fold and the laptop (#209), the review's points (#213) | M | L6; `features/{movie-detail,series-detail}` | 3, US-29b part 3, `CORE-20`'s design |
| 10 | UI-19 | Accounts, Settings, sign-in, the phone-to-TV screens, languages, Diagnostics, empty and error states. **Merged for every device:** Settings, languages, Diagnostics, About (#218, #224); accounts, sign-in, handoff (#238); the start on the last channel (J14, #241). **Open:** J11, in work | L (three PRs: accounts and handoff; the rest; J14's start on the last channel, `UI-19c`) | L6; `features/{accounts,onboarding,handoff,languages,settings,diagnostics,stream-link}` | 3 |
| 11 | UI-20 | **Next, once 10 is whole.** **The look measured on a TV** and the clean-up: Chromium 79 with a slowed processor on every screen, what is left of the old styles and names deleted; the owner checks it on the CHiQ and the LG at their turn | M | L5 FE-1 | 5 to 10 |

**What runs in parallel**
- **First wave:** 2, 2d, 3 and 4 are done, and so is `AND-00`. **Now:** what is left of 10, then 11.
- **The TV's part** of 5 to 10 followed 3's TV half, screen by screen: all of it is merged.
- **Second wave, together:** 5, 6 and 7 (three folders that share no file). **Done:** everything a household does every day is in the new look on the Fold, the phone, the laptop and the TV.
- **Third wave, together:** 8, 9 and 10. 8 and 9 are done, 10 but for J11.
- **Shared files are written by L5 only** (`ui/components`, `ui/shell`, `ui/styles`). The accounts' sheet and the expiry line are drawn over every section by the shell, so their five files go to 3 too; `UI-14`, `UI-15`, `UI-17` and `UI-19` use them and write none of them. A screen that needs a change there asks for it in a small PR of its own, before or after, never inside its own.

**How the app stays whole**
- **After 2:** old layouts, new colours, font, icons and focus, on every screen at once. It works because the tokens keep their names as roles (05 §2.1).
- **After 3** (its TV half, after `UI-21`): the TV has its new frame. A screen not redrawn yet stands on **the plain stage** (05 §3.2): the table from y 134, which leaves 892 TV px where today's screens need 828. It looks like a page of the new app with fewer pieces, not like the old one.
- **After 4** (merged before 3): the same on touch. Between 4 and 3 the TV and the laptop have the new paint with their old header: that is the only time two frames exist, and never on one device. The lamp's light comes screen by screen: each of 5 to 10 turns it on under its own, on touch (`touchLight`, `UI-13c`). In the player there is no light while something plays; when nothing plays (a failure, the end of a film) the wall is back and so is the light, `low` or `faint`, which `UI-18` turns on.
- Each screen of 5 to 10 is then replaced whole, in one PR (two for 7 and 10), for the Fold, the phone and the laptop together, and for the TV in a PR of its own after `UI-21`. Until then the TV keeps that screen as it is today; the old styles that only the TV still needs go with the TV's PR.

**Where the old styles go.** The limit for all styles is 64 KB since `UI-20` (45 before the look, 70 while old and new screens lived side by side, `CHORE-BUDGET-3`) and they stood at 38.9 before the look (45.0 with `UI-13a` and `UI-13c`, 41.3 since `CHORE-CSS-16`); the prototype of the frame, the pieces and the evening grid adds 2.7 KB with nothing removed. **So an item deletes what it replaces, in the same PR,** and its PR gives the three figures of `pnpm build:check` before and after.

| Item | Deletes (gzip, today) |
|---|---|
| UI-13a | `--color-tile-*`, the initials of posters, the old ring; the selection bars of `rows`, `choice` and `badges` |
| UI-13b, UI-13c | The two header lines, their slide, the side rail and the tab bar in `shell.module.css` and `header.module.css`; the expiry banner's boxes |
| UI-14 | `home` (1.0 KB): the row Up next, the tiles as last row, the row of favourite channels |
| UI-17 | `live` (1.4 KB): the third column, the star as a control on the TV |
| UI-18 | `player-screen` (4.7 KB, the largest), `error-dialog` (1.3), `tracks` (0.8): the banner, the info panel, the old bars |
| UI-15 | `browse` (0.9 KB): the TV's toolbar |
| UI-16 | `movie-detail` (1.5 KB), `series-detail` (1.4 KB) |
| UI-19 | `receive` (1.8), `send` (1.5), `diagnostics` (1.5), `settings` (1.4), `languages` (1.4), `account-form` (0.8), `welcome` (0.6): what §4's frames no longer use |
| UI-20 | The aliases (`color-scrim`…), any class without a user, the popovers on TV |

**What each item proves,** besides its own criteria
- **On the TV first:** every path of 05 §5.9 that crosses the screen, by keys alone, in a test; the focus never lost, never under anything.
- **On Chromium 79,** headless with the processor slowed 6 times: the focus moves within 100 ms while the wall changes (`UI-20` repeats it on all screens together). Not at the end only: a slow idea must be found while it is cheap to drop.
- Pictures of the four devices, with mock data, in both languages, one with a long Arabic title and one without any image.
- The budgets, on `main` after #237 (2026-12-26): **first download 147.7 KB of 150,** so 2.3 are left and the limit doesn't move; entry styles 8.2 of 15; **all styles 63.1 of 70.** The 70 were for the time in which old and new screens lived side by side (`CHORE-BUDGET-3`). **`UI-20` deleted the last old styles: 62.8 KB, limit 64** ([04](04-tech-stack.md) B6). The old ones weighed little, since each item had deleted its own; 45 can't be reached without taking styles from the new screens. About 25 KB of the sum is gzip starting again in each of the 56 files: as one file they are 38 KB. A lazy chunk ≤ 60 KB: the nearest are the TV's Live TV (56.2) and its Movies and Series (56.1). Two pull requests that each fit can pass a limit together, as #116 and #124 did: each one merges `main` before its last push, and says where it stands.

**Two known defects are solved here**
- **Pale marks on the TV's white focus** (`CHORE-PLAYER-15`: the greys were fixed, not the coloured marks): **UI-13a** turns every mark token to ink inside a focused control (05 §2.3), in one stylesheet, with a test per mark. UI-20 looks at every screen for one that escaped.
- **The live banner that jumps from 202 to 74 to 202 px at each channel change on the TV:** **UI-18**, first PR. The table has one height whatever is known (05 §4.11.3); the test zaps 20 times on slow data and the table's box never changes.

#### 6.1.1 Ramadan evenings, prayer times and adhkar
An option, off until a household turns it on ([OD-21](decisions-log.md)). It comes right after "Salon anywhere" (OD-33); once part 1 of it is delivered (OD-37), the owner is asked whether the evenings come before its part 2. Ramadan 2027 is expected on 8 February: the option may miss it. The mosque, the city and the texts stay on the home server, never in the repository.

**Language** ([OD-22](decisions-log.md), "How"): everything the option shows (screens, lines, notices) is in Arabic only, the original language of the texts, whatever the language of the menus; changing the app's language doesn't touch it. Digits are always 0 to 9. How an Arabic block stands in a French or English screen: 05 §7.8. The option's own switch and settings follow the language of the menus.

| # | Item | Needs | Size |
|---|---|---|---|
| 1 | Prayer times: the companion imports a mosque's yearly calendar from a file, checks it (order, jumps, clock changes, maghrib against the sun) and shows sample days to confirm. A calculation only checks it, or stands in for it with the word "calculated" | The companion; a short ADR first (where the times and texts come from, what is stored, the calendar file's format and terms: UNVERIFIED) | M |
| 2 | One quiet line by the clock on Home, in Arabic: the next prayer, or the hour of iftar with the time left. The start of Ramadan and Eid: expected, then confirmed by the household | 1; the new Home (`UI-14`) | S |
| 3 | In the player, one short notice at prayer time, in Arabic, that never takes the focus. For each device: nothing, the notice, or the notice and a pause; a live channel is released, then joined again. No sound in the first version | 1 | S–M |
| 4 | Tonight's new episodes of the series the household follows | The device asks for the followed series only; §6.2 row 2 replaces it later | S |
| 5 | Adhkar of the morning and evening **on the TV and on the phone**, one per screen, with their count and source, in their time of day; on the TV with the arrows, OK and Back. The texts in a naskh typeface of about 30 KB made for full vowel marks, loaded on these screens only; the app cuts their lines itself (05 §7.8). It may come after 8 February | 1; the texts with their terms, checked against a printed edition | M–L |

Salon can't alert anyone while it is closed (a web notification needs HTTPS), and says so. On production this needs the companion there first.

### 6.2 Films and series
| # | Item | IDs | Needs | Size |
|---|---|---|---|---|
| 1 | **To watch** list, season tracking ("7 of 10"), **Mark season watched**, watch history | MOV-09, SER-06, LIB-04 | The device; the lists follow the household once the screens sync (§6.5) | M |
| 2 | New arrivals: "New films this week", "New episodes", a New badge | HOME-03, SER-09 | The index (`CMP-03a`) and a record of what each build added | M |
| 3 | The title link map: which film or series this is, for certain; **Not this film?** corrects it. Then outside ratings, French titles and plots, better pictures | `CMP-06` grows into it | The index, O-34 | L |
| 4 | What is left of one card per film: **it comes earlier, right after the search** (`CORE-20`, `US-71`, §5; OD-24), and so does search in every account (`CORE-16`, `US-37`; OD-23 item 1). Here: the copies that names alone can't join, with 3. In the player, **Audio** also offers the other copies ("العربية, another copy") and goes on at the same minute | MOV-08, ACC-05, ACC-14 | 3; the source finder (`CORE-19c`) for a first version | L |
| 5 | Actor and director pages (the actors' come first, `UI-23`: OD-33), similar titles, collections in order, awards | MOV-11, MOV-12, HOME-12, SRCH-09 | 3 | L |
| 6 | Trailers | MOV-07 | The provider's field, else 3 | S |
| 7 | **Skip intro** and recap; the next-episode card at the credits | SER-07 | 3 for community timings, or marked once by the household | M |
| 8 | "Where were we?": the plots of the last episodes seen, after a long pause. "Coming up": the next episode's date | | The device; 3 and TVmaze for dates | S, then M |
| 9 | "Tell me when it arrives", for a film no account has | | 3, 2 | M |
| 10 | Pick by time and by mood: "I have 1 h 30", "We have until ten"; **Tonight**, six films not seen yet, the same on every screen that day; genres and children's films read from the category names; one Action rail instead of three | US-64 grows, HOME-07, SRCH-08 | The index, film lengths from 3. "Not seen yet" is per screen until §6.5 row 3 shares the history | M |
| 11 | "What's inside, before Play": the real languages and resolution of a file | | **An ADR first:** the companion would open a stream address and use the account's connection for a moment | M |
| 12 | **Films and episodes kept on the phone,** on the phone only: "On this phone", the next episodes of a series, deleted after watching, the resume point kept. Recommended: a small Android app that downloads and plays without the network | MOV-13, DIST-04 (part) | **An ADR first** (OD-21, ADR-0013): the app, or a file in Downloads. For the app: the JDK and the keystore (O-20). §6.5 row 1 before a download can give way to the other screens (OD-10 item 3) | More than one L |
| 13 | "You may like", from the household's own history, computed at home | PERS-11 (`REC-01`), HOME-11 | 1, 3. The history is on each device until §6.5 row 3: the first version uses one screen's own history, sent with the request and not kept | L |

### 6.3 Everyday comfort (the device alone, mostly small)
| # | Item | IDs | Size |
|---|---|---|---|
| 1 | "Will it last until the end?": before Play, when the account stops before the film does, with the other account offered | US-09 grows | S |
| 2 | Each series and channel keeps its settings: languages, subtitle timing, a lower volume | US-44 grows | S |
| 3 | Sleep timer; "I fell asleep": the next day, back to the last moment someone touched the remote | PLY-11 | S |
| 4 | "Two episodes, then goodnight": 1, 2 or 3 episodes, then a calm screen instead of the next one | | S |
| 5 | Touch lock in the player on the phone and tablet | | S |
| 6 | "This copy is bad": one press, that copy goes last and another one is offered | US-65 grows | S |
| 7 | Subtitles made for a TV: large, boxed, two languages at once; timing fixed in two presses; "What did they say?" (back 10 s with subtitles) | PLY-08 | M |
| 8 | No spoilers: episodes not seen yet hide their picture and plot | | S |
| 9 | "Oops": 10 seconds to go back to a film left by accident. A dimmed Home after 23:00 | | S |
| 10 | Night mode for the sound; zoom and aspect | PLY-23, PLY-09 | S |
| 11 | "Last film standing": five posters, each person removes one, the last one plays | | S |
| 12 | Half-folded mode on the Fold (UNVERIFIED on the Fold 4) | | M |
| 13 | Text size, colour keys, a warning on mobile data (the start screen, `PERS-05`, comes with `UI-19`: OD-22, J14) | A11Y-02, NAV-04 | S each |
| 14 | "No network": a screen of its own (05 §4.14), in place of the usual failure with its words | US-51b grows | S |

### 6.4 Live TV and sport
| # | Item | IDs | Needs | Size |
|---|---|---|---|---|
| 1 | "On now" for the favourites, with "just started". "At this hour": the channel usually watched now is already selected on Home | | The provider's guide | S |
| 2 | **Our channels:** the household's own list from 1 to 20, whichever account delivers them. It finds its channels again after a renaming or with a new provider, asks when it isn't sure, and can be undone | LIVE-10, LIB-06, LIVE-09, LIVE-03 | The device | M |
| 3 | The accounts at a glance: which one stops when, which one is busy, how many screens were seen to play together; a new account's report card, "has 13 of your 14 channels, all 5 of your series, 31 of your 40 films" | ACC-06 | 2; the index for films; §6.5 row 1 for "busy" (`active_cons` is wrong, OD-08) | S, then M |
| 4 | One row for a channel's copies (SD, HD, 4K, backup), the best one first, another when it fails or keeps stopping; a word on channels that often fail. The companion checks the favourites on a spare connection, once §6.5 row 1 exists | LIVE-12, LIVE-17, LIVE-24 | The device first | M |
| 5 | The TV guide: 7 days, from outside sources where the provider has none; programme search; reminders | EPG-02 to EPG-07, HOME-08, LIVE-19 | The companion | L |
| 6 | "Watch it from the start": from the catalogue when the film is there, else from the channel's archive; past programmes | CU-01 to CU-04 | 5, the index | M |
| 7 | Pause and go back a few minutes on live, "40 s behind" and **Back to live**, where the browser keeps enough video | LIVE-20 | The device | M |
| 8 | Matches: your teams and competitions, on which channel, scores hidden until asked. "Match night": sources ready before kick-off, no pop-ups, one key for a bad picture | LIVE-23 | 5, the owner's list of teams (O-36); §6.5 row 1 for the other screens' part | L |
| 9 | "Back in 3 minutes": zap during the adverts, and Salon returns to the channel | | The device | S |
| 10 | With a second connection, where the provider accepts one: faster zapping, moving previews, 2 to 4 channels at once | LIVE-16, LIVE-21, OD-10 | The device for what the viewer starts (2 to 4 channels, faster zapping); §6.5 row 1 for moving previews, which open a stream by themselves (OD-10 item 3) | L |

### 6.5 The home's screens together
Row 1 is the base of most of the others: which screens exist, what each one plays, short messages between them. It needs a key for each device, or anyone on the home Wi-Fi could drive a TV (an ADR first).

| # | Item | IDs | Needs | Size |
|---|---|---|---|---|
| 1 | The shared base: names of the screens, who is watching what. These are the heartbeats of OD-10 item 3 and ADR-0020 §5 | SYNC-05 | The companion | M |
| 2 | **Play on the TV**, from the phone, at the same minute; the phone as a remote, with the keyboard for search | SYNC-07, NAV-11 | 1 | M |
| 3 | Favourites, resume points and choices shared by every screen | SYNC-01 to SYNC-04, SYNC-08 | 1; a database, and backups outside the server (O-26, OD-05); the first four come earlier, with part 1 of [ADR-0025](adr/0025-salon-anywhere.md) (OD-33, OD-37), without row 1 | L |
| 4 | "May I have the connection?": now, after this episode, or no | SYNC-06 | 1 | M |
| 5 | The server's hand on the TV: turn it on, open Salon, really turn it off at the end of the sleep timer (UNVERIFIED on both TVs) | | 1, and **an ADR first:** the companion's outbound guard refuses home addresses (03 §7.2) | M per TV |
| 6 | "Fix the TV from my phone": see its error, put a channel on, use the other account, reload; the TV shows that someone is helping | DIAG-07 | 1 | M |
| 7 | Tonight's running order, filled from any phone | | 1 | M |
| 8 | A new TV like the old one: the same code also brings languages, hidden categories and favourites | LIB-08 grows | Export and import (`US-41`) | S |
| 9 | Your own subtitles on your phone, in step with the TV | | 1, subtitle files (`PLY-07b`) | M |
| 10 | "Dinner in five minutes": a message and a countdown on the TV, from chosen phones | | 1 | S |

### 6.6 The people at home
| # | Item | IDs | Needs | Size |
|---|---|---|---|---|
| 1 | Profiles: each person's rows, places and languages | PAR-01 | §6.5 row 3 | L |
| 2 | Children: a profile that shows only what a parent chose, a PIN, screen time | PAR-03 to PAR-07, PAR-09, PAR-10 | 1. The PIN alone comes earlier if children use the TVs alone (Q7) | M |
| 3 | Family channels: a channel made of the series you choose, which just plays | | The device; the episode limit of §6.3 row 4 | M |
| 4 | "This is our series": a place shared by two people. "Mum recommends". "Our year": what the household watched | HOME-13 | 1 | S |
| 5 | Choose together: everyone swipes on their phone, the first film all agree on appears | | §6.5 row 1 | M |
| 6 | Family skips: a scene marked once is skipped from then on | | §6.5 row 3 | M |
| 7 | The interface in Arabic, right to left | I18N-03 | Earlier if someone at home reads only Arabic (Q19) | L |

### 6.7 The relay
A new container (`CT 111 salon-media`, `INF-5`) with the graphics chip, in an owner window.

| # | Item | IDs | Size |
|---|---|---|---|
| 1 | Every audio language and subtitle inside a film, on every screen; MKV and HEVC on the iPhone | SRV-02 to SRV-05 | L |
| 2 | Pause and rewind live TV without limit | | M |
| 3 | A lighter picture on mobile data; sound only | SRV-06 | M |
| 4 | Subtitles translated, or read aloud in French or Arabic. Files from outside need only the companion; the relay adds the subtitles inside the films | PLY-26 | L |

### 6.8 When something calls for it
| Item | IDs | Trigger |
|---|---|---|
| Native Android TV app | DIST-01, PLY-02 | The CHiQ's launcher limits playback (M3) |
| Packaged LG app | DIST-02, SRV-14, INF-6 | Only under D-9 (`WOS-04`) |
| M3U lists and other sources | ACC-10 | The household gets such an account |
| Several server addresses per account | ACC-08 | A provider gives them |
| HTTPS mode | ADR-0018, SRV-12 | G0-17, or a browser blocks our origin; else with part 2 of ADR-0025, if the owner says yes to it (OD-37) |
| Accounts kept on the server, for builds and checks at night | SRV-11 | The owner said yes, encrypted (OD-32 point 3): with part 1 of [ADR-0025](adr/0025-salon-anywhere.md) (OD-37), its row 6; §6.2 rows 2 and 9 get fresher |
| Backups outside the server, notifications when something is down | INF-5, CTO m-16 | The library's copy: decided (OD-37), ADR-0025 row 5, before any login is stored. The rest: O-26; **required before** the rest of §6.5 row 3 |
| Watch the same film at the same time from two homes | SYNC-11 | Two homes use Salon |

### 6.9 Where each "Later" feature of the PRD goes
Every feature that PRD §3 marks **Later**, wholly or in part. The ones named in the tables above come with their row; the others come with the phase that changes the same screen. **(W)** marks the ones the PRD puts at W (won't, for now) and no row above takes up: they are last in their phase, because most need something a web page can't do or don't fit every device. The owner can ask for one by name.

| Phase | PRD features |
|---|---|
| §6.1 New look | A11Y-04, HOME-06, PERS-05 (with `UI-19`), PERS-06 (W), PERS-07 |
| §6.2 Films and series | HOME-01 (rest), HOME-03, HOME-07, HOME-10, HOME-11, HOME-12, LIB-04, LIB-07, MOV-07, MOV-08 (rest), MOV-09, MOV-11, MOV-12, MOV-13, NOTIF-03, PERF-07, PERF-08, PERS-11, SEC-07 (with `PLY-07b`, V2.4), SER-06, SER-07, SER-08 (W), SER-09, SER-11, SRCH-07, SRCH-08, SRCH-09, SRCH-11 (W) |
| §6.3 Everyday comfort | A11Y-02, A11Y-03 (rest), A11Y-06, A11Y-07, DIAG-02, DIAG-04, DIAG-06, HOME-09, NAV-04, NAV-06 (rest), NAV-07, NAV-08 (rest), NAV-09, NAV-12 (W), ONB-04, ONB-07, ONB-08, PERF-10, PERF-13, PERS-02, PERS-03, PERS-04, PERS-08 (W), PERS-09, PERS-12 (the idle screensaver), PLY-08, PLY-09, PLY-10 (W), PLY-11, PLY-12, PLY-15, PLY-20, PLY-21, PLY-23, PLY-24 (W), SET-01, SET-02, SET-07, SET-08, SRCH-05 |
| §6.4 Live TV and sport | ACC-06, CU-01 to CU-04, DIAG-08, EPG-02 to EPG-07, HOME-08, LIB-06, LIVE-03, LIVE-09 (rest), LIVE-10 to LIVE-12, LIVE-14 to LIVE-21, LIVE-23, LIVE-24, NOTIF-04, SRV-08 |
| §6.5 The home's screens together | DIAG-07, NAV-11, NOTIF-02, PLY-16, SET-03, SRV-09, SRV-15, SRV-18 (W), SYNC-01 to SYNC-10 |
| §6.6 The people at home | HOME-13, I18N-03, LIB-09, PAR-01, PAR-02 (rest), PAR-03 to PAR-07, PAR-08 (W), PAR-09, PAR-10, SEC-06 |
| §6.7 The relay | CU-05, PLY-22, PLY-25 (W), PLY-26, SRV-02 to SRV-06 |
| §6.8 When something calls for it | ACC-07 to ACC-11, ACC-12 (W), ACC-13 (W), ACC-15 (rest), DIAG-09, DIST-01, DIST-02, DIST-04 (rest), DIST-05 (W), NAV-10 and SRCH-06 (the microphone needs HTTPS or a native app), NOTIF-05, NOTIF-06 (W), ONB-09, PERF-06, PLY-02, PLY-17, PLY-18 (W), PLY-19, SET-06, SRCH-03 (rest), SRCH-04, SRV-07 (rest), SRV-10 to SRV-14, SRV-16, SRV-17 (W), SYNC-11 |
| **Parked,** not in a phase | LIVE-22 (recording): the PRD parks it for legal and storage reasons, and it needs the owner's own decision |

---

## 7. Parallel work and module ownership

### 7.1 Lanes
One lane = one agent at a time, writing only inside its folders. Others contribute only through a PR that the lane owner reviews.

| Lane | Agent | Owns (writes) | Contributes by PR to | Active |
|---|---|---|---|---|
| L1 Toolchain and infra | OPS | root configuration, `.github/`, `tools/` gates and lint rules, `tools/git-hooks/`, `tools/smoke-*` (with `QA-05`, OD-08), `infra/`, `scripts/`, the catalog, `pnpm-lock.yaml` | — | Step A, M0, then on request |
| L2 Core data | BE-1 | `core/sources`, `core/data`, `core/rpc`, `core/worker`, `platform-web/db`, the platform-web fetch `HttpTransport` and web `Clock` (`CORE-04d`, PLT reviews), `apps/web/src/data-worker.ts`; since OD-08 also `packages/test-fixtures/**` (with the mock provider) and `tools/make-test-media` | — | M1 → v0.2 |
| L3 Core domain and services | BE-2 | `core/domain` (except `ids`, including `language/` and the normaliser `text/normalise.ts`, ADR-0019 AM-21), `core/search`, `core/schemas`, `core/app` (except `playback/`) | error-code words in the message fragments (FE) | M1 → v0.2 |
| L4 Companion | BE-1, BE-2 | `server/companion`, one sub-folder per module | `core/schemas` (BE-2) | v0.2 |
| L5 Shell, focus, design system | FE-1 | `packages/focus`, `ui/shell`, `ui/components`, `ui/virtual`, `ui/styles`, `ui/icons`, the `ui/i18n` aggregator, `apps/web/src/main.ts`, `apps/web/index.html`; since OD-08 also the `e2e/` harness and helpers (`QA-03`) | — | M1 → M6 |
| L6 Features | FE-2, FE-3 | `ui/features/<id>/**` with `messages.en.ts` and `messages.fr.ts`; `e2e/<area>/*.spec.ts` for their own stories | the registration line in `main.ts` (FE-1) | M1 → v0.2 |
| L7 Playback and platform | PLT | `core/app/playback`, `core/capabilities` (data), `platform-web` except `db/`, the fetch transport and the web `Clock` (L2, `CORE-04d`), `apps/android` and `packages/platform-android` (ADR-0021) | key-map data shared with WOS | Step A (probe) → v0.2 |
| L8 LG | WOS | Nothing alone: LG rows of `core/capabilities` and the key maps through PLT; pointer mode in `packages/focus` through FE-1; `apps/webos` only under D-9 | L5, L7 | Step A, M4 |
| L9 QA | **No agent** (OD-08) | Nothing. Its paths moved: `packages/test-fixtures/**` and `tools/make-test-media` to L2, the `e2e/` harness to L5, `tools/smoke-*` to L1, `docs/qa/` and `docs/09-gate0-results.md` to the orchestrator. `tools/{record-fixtures,anonymise-fixtures,gate0-probe,provider-probe}` are not run or built | — | — |
| Contract owner | TL | `core/ports`, `core/domain/ids`, the Data API types, the error-code list, the `SalonHost` bridge. Changed only through a contract PR. | — | Always |

### 7.2 Hotspots and the rules that keep lanes apart
1. **Contracts:** only through a contract PR reviewed by the TL and one agent from each consuming lane; a port change also needs an ADR. Consumers code against the frozen version and its fakes meanwhile.
2. **Dependencies:** only L1 adds them, one PR at a time, with the TL's approval (size, licence, maintenance, the 14-day rule).
3. **Feature registration** (`apps/web/src/main.ts`): FE-1 owns it; adding a feature is a one-line PR.
4. **i18n:** each feature keeps its strings in `features/<id>/messages.en.ts` and `messages.fr.ts`; the aggregator only spreads them, so two features never edit the same file, and `fr` still `satisfies Messages` (04 §3.1). TL to confirm the file split; it changes no architecture.
5. **Design tokens** (`styles/tokens.css`): FE-1 owns them; UX approves.
6. **Capability table, key maps and content-language rules:** data with a `dataVersion`. PLT owns the first two and BE-2 the rules (the PO decides their content). Changes come with device evidence (a G0a result or a Diagnostics report) or fixture tests.
7. **Error messages:** BE-2 owns the codes and FE the words, changed together in one PR.
8. **Git hygiene:** one worktree per agent; branches ≤ 2 days, rebased daily; squash merge; merge order follows the dependency order of §4–§5.

### 7.3 What must be sequential
1. `INF-3`. Nobody touches `pve1` outside `INF-3`'s window. (`GZ-07`, `GZ-05` and `GZ-08` were dropped or replaced by OD-08.)
2. `FND-02` → `FND-03` → the other M0 items, by one agent.
3. The `CORE-01` freeze (done 2026-12-08, OD-08) → every lane fans out.
4. `PLT-03` (data v1) → `CORE-04d`, `CORE-07c`, `US-11b`, `US-15`, `US-43`.
5. `CORE-04a` → `CORE-04b` → `CORE-04c` → `CORE-07b` → `CORE-07c` → `CORE-10` → `WSK-01`: the longest chain (BE-1, then BE-2). `CORE-07b` also needs `CORE-18a` (BE-2).
6. `US-11a` → `UI-04` → every TV screen; both start with design PRs.
7. `PLY-01a` → `PLY-01c` → `PLY-01d` → `PLY-01f` → the player stories.
8. `WSK-01` → the owner's test (`QA-11`, OD-08) → M2 work that depends on what it shows.
9. **Device sessions run one at a time:** one connection per account, one owner.
10. M5 release work only after M4; `GZ-09` before `REL-05`'s promote.
11. The handoff (round 14, OD-16): `DOC-0012b` → the envelope's contract PR → `CMP-02` and `CORE-17` → `US-05a`, `US-05b`; `CMP-01` → `CMP-02`; `INF-7` by the orchestrator after `CMP-01`, in an owner window. v0.2: `QA-15` before `CMP-03a`'s implementation; `US-38` → `CMP-03a` and `CORE-16`.

### 7.4 Waves
> The original waves. Since OD-14 the work goes in rounds, one device at a time; rounds 12 to 15 are in §4.9, and wave 4's companion skeleton, handoff, S04 and S05 are in round 14.

```mermaid
flowchart TB
  subgraph W0["Wave 0 · Step A + M0 in parallel"]
    w0a["Orchestrator: INF-3 runbook → GZ-07 probe deploy"]
    w0b["GZ-03 provider run, GZ-06 results (device sessions dropped, OD-08)"]
    w0c["OPS: FND-02 → FND-03 → FND-04…FND-09, INF-4a/4b, INF-2"]
    w0d["TL + BE: CORE-01 frozen with OD-08's values (PR #13)"]
  end
  subgraph W1["Wave 1 · M1"]
    w1a["BE-1: fixtures, mock provider, RPC, Xtream adapter, scheduler, byte guard and transport, repository, worker"]
    w1b["BE-2: logger, CatalogueService, library DB, domain rules, classifier, services"]
    w1c["FE-1: shell, tokens, components, i18n, focus engine, virtualiser, E2E harness"]
    w1d["PLT: PlaybackController, html5 engine, minimal launcher → WSK-01"]
    w1e["FE-2: onboarding and account screens"]
    w1f["OPS: Chromium 79 self-test; the owner: tests the walking skeleton"]
  end
  subgraph W2["Wave 2 · M2"]
    w2a["FE-1: key maps, Back, header, images, French"]
    w2b["FE-2: language step, Home, Live, player screens"]
    w2c["FE-3: Movies, Series, Settings, chips → touch layouts"]
    w2d["PLT: recovery, RouteSelector, hls.js, lifecycle, track preferences"]
    w2e["BE-2: content-language service, library, diagnostics, update"]
    w2f["QA: perf harness, QA beacon, emulator smoke"]
  end
  subgraph W3["Wave 3 · M3 → M6"]
    w3a["PLT: launcher complete, CHiQ profile, iPhone player, VLC"]
    w3b["WOS: LG profile, pointer, memory (+ WOS-04 under D-9)"]
    w3c["FE-3: touch layouts, Home Screen app"]
    w3d["QA: device runs one at a time, release acceptance"]
  end
  subgraph W4["Wave 4 · v0.2"]
    w4["BE: companion → handoff → index and search; FE: S04, S05, S14; QA: benchmark, sink, runs"]
  end
  W0 --> W1 --> W2 --> W3 --> W4
```

---

## 8. Definitions of Ready and Done

### 8.1 Definition of Ready (a work item may start when…)
1. It has an ID, a title and its links: PRD stories and feature IDs, or the ADR or document section for a technical item.
2. **Its brief exists:** `docs/briefs/<ID>.md`, at most two pages, from the template in [`briefs/README.md`](briefs/README.md): goal, acceptance criteria **copied**, exact contracts and types, the doc sections that apply, files and lane, test plan, budgets, privacy notes. The TL writes technical briefs, the PO story briefs; the other one reviews (CTO M-9).
3. Its acceptance criteria are testable.
4. UI items name their **UX screen and state** (S-number, focus map, error and empty states).
5. It's **S or M**, or an L already split into mergeable slices. **An L item with design judgment** (`US-11a`, `UI-04`, `PLY-01a`, `CMP-03a`, or any other the TL names) **starts with a design PR**: interfaces and tests, no implementation, reviewed by the TL.
6. Its dependencies are Done, **or** the contract exists with a fake the agent can code against.
7. It has an owning lane and a reviewer from a different agent. Its files lie inside the lane, or the cross-lane change is announced (§7.2).
8. The affected budgets are known, and every Gate 0 result it depends on is recorded in `docs/09-gate0-results.md`.
9. Its privacy impact is noted (credentials, a new host, logs, storage); if any, the TL reviews it.
10. No owner question blocks it. If it needs an account or a device session, that's scheduled.

### 8.2 Definition of Done (one work item)
**Code and review**
- [ ] Merged to `main` by the orchestrator (squash) with a Conventional-Commit title and `Refs: <ID>`.
- [ ] An approving verdict from **a different agent**; the TL's verdict on contract, security, infrastructure and dependency changes.
- [ ] The PR checklist is complete: budgets, SEC-08, "ADR needed?", "port changed?", a trace or screenshot for UI changes **with mock data only**.

**Quality gates (lean, CTO M-4)**
- [ ] `pnpm verify` and the per-PR CI gates are green (§9.2). Coverage floors met (04 §6.7). No lint rule disabled without a written reason.
- [ ] Tests at the right level: unit tests for logic; component tests for views (states, accessible names, no literal text); **an E2E spec only if the item is a P1 journey or a TV-only behaviour** (Back, focus, zap), tagged `@p1` or `@tv`; every bug fix comes with a test that reproduces it.
- [ ] Size budgets pass (G9). Timing budgets are not judged per PR: they're measured at the milestone exit (§9.6).
- [ ] Platform floor: es-check and the compat lint are clean. A red nightly Chromium 79 self-test the next morning reopens the item.
- [ ] Privacy: no credentials or stream URLs in logs, storage, page URLs or reports (redaction tests); SEC-08 and the network-allowlist assertion green.
- [ ] i18n and accessibility: every string in the catalogue with its `en` and `fr` keys (French may be a UX draft); logical CSS; exactly one focused element; `dir="auto"` on provider text.

**Verification**
- [ ] **Deployed to the staging origin (`:8080`)** by the next staging deploy of `main`, and smoke-tested on the desktop. The staging companion instance is included since `INF-7` (2026-12-21; before it staging was static only) (CTO B-1).
- [ ] Device-specific criteria are listed for the next owner session; until they pass there, the item is "Done, device pending".

**Documentation**
- [ ] ADR added or amended when a decision or a port changed.
- [ ] `dataVersion` bumped, with evidence, when capability, key-map or language-rule data changed.
- [ ] The UNVERIFIED register and the setup notes updated where it applies.
- [ ] The brief's status line says Done, with the PR number and `buildId`.

### 8.3 Definition of Done (a milestone)
1. Every exit criterion is met, with evidence in the milestone report.
2. The milestone's checklist (§9.9) is signed off by QA, with the **milestone-exit performance run** where the milestone has timing criteria.
3. **0 open P1 and P2 defects** in the milestone's scope, or a written PO waiver for a P2.
4. The owner has seen the demo; the feedback is logged as backlog items.
5. The forecast is updated (§12) and the risks reviewed (§10).

### 8.4 Definition of Done (a release)
PRD §9.3 for the release in full, plus: the `REL-*` items for it done, `CHANGELOG.md` written by git-cliff and the version tagged, the same `buildId` promoted from staging to production, the rollback rehearsed, the owner's acceptance recorded.

### 8.5 Defect severity

| Severity | Meaning | Examples | Rule |
|---|---|---|---|
| **P1 Blocker** | Unsafe or unusable | Page crash or kill; a credential leak (UI, log, export, network, report); library data lost; can't log in or play on a supported device; two streams at once; a dead end with no way back; a household account seen on staging | Fixed before any other work. Blocks the milestone. |
| **P2 Major** | An acceptance criterion fails, with a workaround | A budget missed by more than 20 %; a generic "Error"; focus lost after Back; a wrong badge; subtitles not turned on where the engine exposes them | Blocks the milestone unless the PO waives it in writing |
| **P3 Minor** | Rare or small | A cosmetic misalignment on one device; a slow edge case; a French string that's awkward but correct | Planned into the next milestone |
| **P4 Trivial** | Polish | Wording, spacing | Batched |

---

## 9. Test strategy

### 9.1 Principles
1. **Test low, verify high.** Logic is proven by fast tests in Node; real devices only confirm what emulation can't.
2. **The mock provider is the provider** in every automated run: the 302 token chain, range requests, the single connection, every quirk, tracks.
3. **The single-connection rule, "no full list on a device" and the byte guard are asserted automatically** (engine counters, network-log assertions, the `huge` scenario), not just reviewed.
4. **The TV is tested as a TV:** keys only, production-mode or test-mode builds only (never the dev server), a Chromium 79 engine every night, and the real TVs at G0a, G0b and M3–M5.
5. **Nothing real in the repository:** fixtures are anonymised and scanned by SEC-08 like the build; raw recordings and raw device reports stay out of git until reviewed.

### 9.2 Levels and when they run (lean, CTO M-4; 04 §6.1, §7.6)

| Level | What it proves | Runs | Owner |
|---|---|---|---|
| Unit (Node) | Every quirk, rule and state transition: the playback state machine and track selection with fake engines and a fake clock; scheduler limits; TTLs; the classifier and the normaliser on placeholder fixtures; from v0.2, search ranking and handoff TTL and rate limits | Pre-push (affected), every PR | The authoring lane |
| Component and DOM | Focus by index and in free-form zones; Back consumption; RTL mapping; view states; accessible names; ≤ 1,500 elements; `dir="auto"` | Every PR | FE |
| Browser mode and contracts | The `SourceProvider` conformance suite (with the size guard); engine contracts (no overlap, `release()` means silence, tracks); the idb adapter and migrations; shared schemas; from v0.2 the companion through `inject()` | Every PR | BE, PLT, QA |
| E2E per PR | `tv-chromium`, keys only: the P1 journeys (add an account, choose content languages, watch live and zap, watch a film and resume, replace an expired account; from v0.2 receive from phone and search) and the TV-only behaviours (Back through the trap, focus, zap coalescing) | Every PR | QA, plus feature agents for their own specs |
| E2E full | Every journey in `tv-chromium`, `tv-chromium-720`, `desktop-firefox` and `iphone-webkit` | Nightly, release | QA |
| Old engine | The Chromium 79 self-test: boot, worker + IndexedDB, a 2,000-item category, 20 focus moves, Back through the trap | Nightly, release | QA |
| Performance | PRD §5.1 timings and memory at CPU ×6. Nightly runs are informational; a regression opens an issue reviewed at the next **milestone exit**, where the budgets are judged | Nightly (trend), milestone exits (gate), release | QA |
| Accessibility, unused code, licences, audit | axe, knip, licences, `pnpm audit` | Nightly, release | QA, OPS |
| Companion memory (v0.2) | The ADR-0011 table (`QA-15`, G20) | PRs touching `server/companion`, `core/search` or `core/sources`; nightly | QA + BE-1 |
| Device sessions | §9.5 matrix and §9.9 checklists | Step A, G0b, M3–M6, each release | QA with the owner |
| Exploratory | A 30-minute charter per device per milestone ("break Back", "abuse the account switch", "zap during a reconnect", "untick everything in the language step") | M3–M6 | QA |

### 9.3 Environments

| Environment | Where | Data | Used for |
|---|---|---|---|
| Local development | Laptop, `vite dev` on localhost | Mock provider | Development only. **Never used on a TV** (04 B9). |
| CI | GitHub Actions on the repository `salon` (public, OD-12) | Fixtures, mock provider (port 8899); companion in test configuration from v0.2 | The gates of §9.2. Nothing is deployed from CI. |
| **Staging** | CT 110, `http://<lan-address>:8080/` and `http://salon.<tailnet>.ts.net:8080/`; the `web/staging` link; from v0.2 `salon-companion@staging` | **The QA account only** (D-8) | Every pre-release check and device session from M1 on. Accepts test-mode builds. Shows the Staging badge. Device reports come back through **`/qa/r`** in v0.1 and the staging QA sink in v0.2. |
| Production | CT 110, `http://<lan-address>/` and `http://salon.<tailnet>.ts.net/` (no port); `web/current`; from v0.2 `salon-companion@prod` | The household's accounts, from M5 on | Step A: the probe at `/probe/` only (the one QA-account exception, before household data exists). M0–M4: the bootstrap page and promote rehearsals. From M5: the household. Accepts production-mode builds promoted from staging only. |

**The staging QA beacon contract** (06 §3.9; confirmed by QA here): `GET /qa/r?dev=<device>&run=<runId>&seq=<n>&of=<total>&d=<base64url part ≤ 1,500 chars>` on the staging site only. `dev` is `lg`, `chiq`, `iphone`, `laptop` or `other`; `run` is `<buildId>-<session>-s<sendNo>`. Caddy answers `204` and logs one JSON line per request to `/var/log/caddy/qa-report.log`. Reports carry no credentials, provider host or tailnet name. Production never has it; the v0.2 staging QA sink replaces it.

### 9.4 Fixtures and the QA account
- **The QA account file** is `~/.config/salon/qa-account.env` on the laptop, mode 600, written by the owner (D-8). The scripts expect `SALON_QA_BASE_URL` (shape `http://provider.example:8080`), `SALON_QA_USER`, `SALON_QA_PASS`, and optionally `SALON_QA_BASE_URL_2`, `SALON_QA_USER_2` and `SALON_QA_PASS_2` for a second account on the same panel (G0-9). Every account needs its own base URL line; the suffix may be written with or without the underscore (`tools/provider-probe/README.md`). UNVERIFIED that the owner's file uses these names: a script that misses one prints only the missing **name**, never a value. **Agents never open, print or copy the file.** Since OD-08 no agent or tool reads it: the owner uses the QA accounts on staging.
- **Recording** is dropped (OD-08): fixtures are hand-written placeholders (`QA-01b`).
- **The anonymiser** is deterministic: host → `provider.example:8080`; user and password → `USER` and `PASS`; title words → `Example Title 0001`, **keeping tags, years, prefixes and language markers** (`FR |`, `[مترجم]`, `(2019)`), so the clean-titles and classifier rules meet real-shaped names; image URLs → the mock image host; lists ≤ 50 items per category. Category names in committed fixtures are **placeholders that keep each name's pattern**, never the provider's real list (ADR-0001, US-63 AC4).
- **Large catalogues are generated** (`QA-04`), never recorded. The drift check (`QA-08`) is dropped (OD-08); a change of shape shows as a defect in the owner's tests and is fixed with a new hand-written fixture.
- **Scenarios:** `healthy`; `trial-expiring`, `no-expiry`; `expired`, `banned`, `disabled`; `auth-refused`; `not-xtream`; `provider-down`, `rate-limited`, `slow`; `quirks`; `no-m3u8`; `languages` (every rule kind of ADR-0019 on placeholder names); `adult`; `titles-200`; `large` and `huge`; `epg-failing`; `streams` (302 → token, 206, the second-stream refusal as G0-5 showed, CORS on and off, two audio renditions and an Arabic subtitle track).

### 9.5 Device test matrix

| # | Target | Driven by | Automated | Manual | When |
|---|---|---|---|---|---|
| D1 | Desktop Chromium (Playwright), TV mode 1080p and 720p | Keys only | E2E `tv-chromium` (PR), `tv-chromium-720` (nightly); perf ×6; axe | — | PRs, nightly |
| D2 | Desktop Firefox (Playwright, and the owner's laptop) | Keyboard and mouse | E2E `desktop-firefox` (nightly) | MKV; live through hls.js if G0-4 passed | Nightly; M2, M6 |
| D3 | WebKit, iPhone profile (Playwright) | Touch | E2E `iphone-webkit` (nightly) | — | Nightly |
| D4 | Chromium 79 snapshot, headless | CDP keys | Self-test | — | Nightly, release |
| D5 | Android emulator (Android 13) with the launcher | adb key events | Smoke script | — | From M2; release |
| D6 | **CHiQ** through the `DIST-07` launcher | Remote; adb with the owner's OK | adb smoke (optional) | Full TV checklist | G0a, G0b, M3, M5, every release |
| D7 | **LG browser** (or the packaged shell under D-9) | Remote: D-pad and Magic Remote | — | Full TV checklist and pointer pass | G0a, G0b, M4, M5, every release |
| D8 | **iPhone** Home Screen app over the tailnet | Touch | — | Touch checklist, VoiceOver, away test | G0a, M6, every release |
| D9 | Desktop Chrome and Edge (the owner's laptop) | Keyboard and mouse | — | Spot checks; the HTTPS-warning check (G0-17) | G0a, each milestone demo |

### 9.6 Performance
TVs have no devtools, so every on-device timing comes from the app's own `DIAG-10` log. Test-mode builds on staging add a `?perf=1` frame-time meter and a heap sampler (`performance.memory` where Chromium exposes it; UNVERIFIED on the LG browser) and send results through `/qa/r`.

| Metric (PRD §5.1) | Target | Automated proxy (nightly trend) | On the device (milestone exits) |
|---|---|---|---|
| Cold start, warm cache (M1) | P50 2.5 s · P90 4 s | Playwright ×6, the `DIAG-10` "home ready" span | 10 reloads per TV |
| Cold start, no cache | 5 s · 8 s | The same with storage cleared | 3 runs per TV |
| Focus response (M5) | 100 ms · 150 ms | Key → focus class on a 2,000-item grid, ×6 | `DIAG-10` key-to-frame spans; 60 fps video only if borderline |
| Scroll smoothness | ≥ 30 fps; ≤ 1,500 elements | CDP frame metrics; DOM-count assertion | Frame-time meter, 10 s held Down on 2,000 channels |
| Zap time (M3) | 3 s · 5 s; app share ≤ 300 ms plus the settle delay | Mock provider with a fixed 500 ms delay | `DIAG-10` app and provider shares, 20 zaps; 60 fps video only if borderline |
| Live and film time to first frame (M2, M4) | 3 s · 5 s; 4 s · 7 s | Mock provider | `DIAG-10`, 20 and 10 starts |
| Category opening | Cached 0.5 s · 1 s; uncached 3 s · 6 s | Generated 2,000 and 5,000 categories, ×6 | `DIAG-10`, 10 opens |
| Language step | Usable ≤ 2 s cached, ≤ 5 s uncached; classification ≤ 100 ms (US-63 AC12) | Component test with 350 placeholder names | G0b, M3, M4 |
| Memory | Growth ≤ 15 MB in 30 min; heap ≤ 120 MB | 30-min soak ×6 | 30-min browsing + 4-h live per TV (`REL-01`) |
| Size | 150 KB first JS · 60 KB per screen · 30 KB CSS · 400 KB first load | G9 on every PR | — |
| v0.2: search; index build | Device P90 ≤ 1 s, server P95 ≤ 200 ms; build within the ADR-0011 table | `QA-15` benchmark; E2E | `CMP-04` on staging; 20 queries per TV |

**Regression policy (lean).** A nightly result worse than its budget, or 10 % worse than the 7-night median, opens a P3 issue that is reviewed at the next milestone exit. At a milestone exit a budget breach blocks the exit unless the owner approves a written exception.

### 9.7 Security and privacy tests
- **Automated, every PR:** SEC-08 on the build and the fixtures; redaction unit tests; the E2E network allowlist (US-58 AC1); the CSP-violation assertion; the four safety lint rules; from v0.2, every companion guard has a test (address, `Host`, `Origin`, body and rate limits, outbound guard) and the handoff's read-once, TTL and wrong-code limit.
- **Manual, v0.1 (`REL-03`):** a full-session network log on the desktop (M10); IndexedDB inspection (no user name or password in library records); the Caddy access logs hold no query strings; `Host` and port checks on the four origins (an unknown `Host` gets 421; 8787, 8788 and 2019 are unreachable); response headers.
- **Manual, v0.2 (`REL-09`):** after a handoff and an index build on staging, `journalctl` and `/var/lib/salon/staging` are searched for the QA account's user name and password by a script that reads the private file and prints only the hit count, which must be zero (US-05 AC6, US-37 AC4).
- **Device reports:** decoded probe and QA-beacon JSON is reviewed for hosts, user names and tailnet names by a second agent before anything is committed (§14).

### 9.8 Real accounts and the single connection: the protocol
1. **Automated tests never use the real provider** (DL-7). CI holds no credentials.
2. **The real provider is used only in** the owner's own tests and, from v0.2, `CMP-04` index builds. Since OD-08 no agent or tool calls it (the `GZ-03` run of 2026-12-08 was the last).
3. **The QA account only, and only on staging** (D-8), except the Step A probe on the production `/probe/` page before household data exists. The household's accounts are entered on production only, from M5 on, by the owner.
4. **Credentials never appear** in chat, PRs, issues, documents, screenshots, logs or reports. On the devices the owner types or pastes them; from v0.2 the handoff carries them.
5. **Test windows:** each session is agreed in the weekly note. During a window nobody else streams on the QA account; **one device streams at a time**, and leaving the player on one device comes before starting on the next; deliberate "account busy" tests are scheduled steps.
6. **Be gentle with the provider:** scripts follow the scheduler's limits; a refused login is never retried; full lists are fetched at most once per probe run, and from v0.2 index builds at most once per 6 h.

### 9.9 Manual checklists per milestone
QA runs them with the owner. Each line is pass or fail with a note; a fail opens a defect with its severity.

**Step A (sessions per §3.1 `GZ-05`; ≈ 2 h plus 5 min eight days later). Not run: OD-08 dropped these sessions.**
- [ ] V1–V12 pass (V9 and V10 on the devices); both channels' bootstrap pages load on the LAN and the tailnet.
- [ ] The probe runs end to end on the LG, the CHiQ, the iPhone (Home Screen app) and the laptop; every report decodes.
- [ ] Picture, sound and subtitle questions answered for live HLS, MP4, MKV, the `[مترجم]` film and the "English Sub" episode.
- [ ] Key log on both TVs; the LG pointer/arrow switch; the Arabic specimen answered on both TVs.
- [ ] Power-off at the wall on both TVs: the storage marker survives (or not).
- [ ] Chrome and Edge on both production origins: any HTTPS warning recorded.
- [ ] Eight days later: the iPhone's storage marker is KEPT (or not).

**M0 (≈ 10 min, laptop)**
- [ ] Staging and production `version.json`; a deploy changes the staging `buildId`; promote and rollback ≤ 1 min each.
- [ ] Production refuses a test-mode build; the Staging badge shows on `:8080` only.

**M1 (the owner's test of the walking skeleton; ≈ 15 min laptop)**
- [ ] The skeleton boots from staging in a desktop browser, and on the LG and in the CHiQ launcher when the owner tests them; a 2,000-item category scrolls; an MP4 plays.
- [ ] A pasted provider message fills all three fields; the check card shows status, expiry, trial, maximum connections; a wrong password gives a specific message and no retry.
- [ ] Two accounts saved; switch; rename; delete (asks first); replace in place (same host keeps the nickname; a different host warns).
- [ ] IndexedDB inspected: no user name or password outside the secrets store.

**M2 (≈ 30 min, laptop in TV mode; emulator screenshots attached)**
- [ ] Arrow keys only: every screen reachable, exactly one element focused, Back goes up one level, back to the top of a grid first, the Leave dialog on Home.
- [ ] The language step: defaults, a tick and an untick, Save; the effect on Live, Movies, Series and Home; Settings → Content languages → Reset to automatic.
- [ ] Chips on cards and detail pages; a too-big category shows its message.
- [ ] Zap burst: one stream request in the network log; channel overlay; info banner.
- [ ] Film resume within ±5 s; series continue and next episode; subtitles on by themselves for the "other language" mock item; the subtitle menu and the audio and subtitle settings.
- [ ] French menus throughout; nothing truncated.
- [ ] Error messages for expired, busy, format, provider down: never a generic "Error".

**M3 (≈ 60 min, CHiQ) — also the base TV checklist for M4**
- [ ] Opens from the CHiQ home screen through the launcher; data survives a TV reboot and a redeploy; the L1 screen shows when the TV's network is briefly disconnected before opening Salon (the server itself is never stopped for this).
- [ ] Journeys J2, J3, J4, J5, J7 and the language step with the remote only; the UX §5.2 Back table; the §5.9 press budgets.
- [ ] `DIAG-10` report through `/qa/r`: cold start, live and film time to first frame, zap, category opening.
- [ ] Frame-time meter during a 10-s hold on 2,000 channels.
- [ ] The `[مترجم]` film and the "English Sub" episode: subtitles as G0a recorded.
- [ ] Open in VLC through the launcher.
- [ ] 30 min of browsing + 1 h of live TV: no crash. The Home button on the remote → the stream stops within 2 s.

**M4 (≈ 60 min, LG, plus ≈ 15 min M12 dry run)**
- [ ] The M3 checklist on the LG.
- [ ] Pointer-only and keys-only passes; switching keeps the focus; key 461 Back everywhere; Leave per UV-12.
- [ ] Full-screen video; the layout at the TV's resolution.
- [ ] Badges match the LG capability rows.
- [ ] 30 min of browsing + 1 h of live TV: no page reload; heap samples recorded.
- [ ] M12 dry run: a household member, unaided, first try.

**M5 (≈ 2 h acceptance session plus the endurance runs)**
- [ ] The full TV checklist on both TVs on the release candidate, on staging, then the promoted build on **production**.
- [ ] The probe is gone from production; the launcher and the LG bookmark point at production.
- [ ] M12 on each TV; M14 counted during the household's own language step; the M7 baseline timed.
- [ ] 4 h of live TV per TV with 0 crashes (M13).
- [ ] Network log, storage and log inspections clean (M10).
- [ ] Rollback rehearsal on production in ≤ 1 min, then roll forward. Setup notes handed over.

**M6 (≈ 45 min at home + 20 min away)**
- [ ] Opens from the Home Screen icon, full screen, safe areas, portrait and landscape.
- [ ] Away on mobile data with Tailscale: the same app and the same data.
- [ ] Live, MP4, resume; MKV → badge → link warning → VLC; the "install VLC" hint.
- [ ] VoiceOver: log in, open a film, play, pause, go back.
- [ ] Desktop Chrome and Firefox: the v0.1 Musts.
- [ ] The 8-day storage result recorded.

**v0.2 (`QA-16`, all four devices on staging)**
- [ ] Receive from phone on both TVs: code → account sent from the iPhone and the laptop → check card in ≤ 3 s → Replace; the QR page opens on the iPhone.
- [ ] Search on both TVs: Arabic with and without hamza, diacritics or ال, the Latin part of a bilingual name, one typo; results ≤ 1 s P90; companion stopped → the limited-search notice.
- [ ] A huge category opens page by page.
- [ ] Export on the iPhone, import on the laptop; an invalid file is rejected.
- [ ] Server logs and disk: zero hits for the QA credentials after a handoff and an index build.

### 9.10 Defect handling
- **Template:** device and browser, `buildId`, UI mode and language; steps, expected and actual; the **Diagnostics report text** (already redacted) or the `/qa/r` run ID; a photo or video if visual; severity (§8.5).
- **Triage:** daily, by DL and QA. A P1 is fixed before any other work. Every fix carries a regression test at the lowest level that reproduces it. Device-only defects are re-checked at the next device session.
- **Data defects** (a wrong route, badge, key or language guess) are fixed in the data first, with the device evidence attached.

---

## 10. Risk register
L = likelihood, I = impact (Low, Medium, High). Reviewed at every milestone exit. Since OD-08 there is no QA agent: a risk owned by QA below is owned by the orchestrator (DL).

| ID | Risk | L | I | Mitigation | Early warning | Owner |
|---|---|---|---|---|---|---|
| DR-01 | **Old webOS Chromium:** newer JS or CSS slips in and breaks the LG | M | H | The four-layer floor; the nightly Chromium 79 self-test; G0a sets the real floor from the user agent; G0b with the real build | Self-test failure; es-check findings | TL / QA |
| DR-02 | **The LG browser kills the page under memory pressure** | M | H | Budgets; parsing in the worker; the byte guard; ≤ 1,500 elements; G0a heap numbers; G0b; `WOS-02`; D-9 as the fallback | G0a GA-9; reloads at G0b or in M4 | WOS / QA |
| DR-03 | **LG Developer Mode expiry** (only under D-9): a lapse deletes the app and its data | L (H under D-9) | H | Keep-alive timer, watchdog, manual extend; export from v0.2; the owner accepted the risk (D-9) | The go/no-go triggers D-9 | DL / OPS |
| DR-04 | **MKV on the iPhone** (about 27 % of films) | H | M | Badge and Open in VLC; Infuse as fallback; the relay Later | G0-3 VLC test fails | PLT / PO |
| DR-05 | **No fresh QA account** when a session needs one | M | M | A dedicated QA account (D-8); mock provider for everything automated; sessions scheduled a week ahead | The owner's test finds the account expired | DL / owner |
| DR-06 | **Provider changes** (API shape, host, CORS, token lifetime, busy signal) | M | M | The adapter owns every quirk; capability and language rules are data; `QA-08` is dropped (OD-08), so drift shows in the owner's tests and daily use | A defect from the owner | BE / DL |
| DR-07 | **Single-connection collisions** during testing | H | M | The QA account is separate from the family's; one device streams at a time; agreed windows | Unexpected `ACCOUNT_BUSY` in reports | QA / DL |
| DR-08 | **The provider blocks the account or IP** after repeated logins or list downloads | L | H | Scheduler limits for scripts; no retry on a refused login; full lists at most once per probe run | 429 or refusals in probes | QA |
| DR-09 | **Device surprises change v0.1** | M | H | OD-08 dropped G0a's device part: the owner accepted that a TV problem shows at the first TV test (decisions-log OD-08). Settings are profile data; D-9 and the launcher route costed | The owner's first test on each TV | PO / DL |
| DR-10 | **No CORS on the stream chain:** hls.js unusable where needed | M | M | Native HLS where possible; Copy link; a data-only route change | G0-4, GT-3 | PLT |
| DR-11 | **iOS evicts the Home Screen app's storage** | L–M | M | The 8-day check; the eviction canary; export from v0.2 | G0-3 | PO |
| DR-12 | **The owner is a bottleneck** | M | H | Batched weekly asks; scripted sessions ≤ 60 min; stated defaults; standing deploy approval | An approval pending for more than 3 days | DL |
| DR-13 | **Toolchain friction** | L | M | Versions ≥ 14 days old in `toolchain-lock.md`; TS 6 only; Preact 10; M0 proves the toolchain on an empty app | M0 overrun | OPS / TL |
| DR-14 | **Slow laptop plus parallel agents:** long `verify` runs, flaky E2E | H | M | GitHub Actions; affected-only pre-push; E2E per PR on `tv-chromium` only; the WIP cap | `pnpm verify` > 5 min; E2E flake rate > 2 % | OPS |
| DR-15 | **Merge conflicts or contract drift** | M | M | Contracts first; lanes; per-feature message files; small PRs; daily rebase | More than 2 contract PRs a week | TL / DL |
| DR-16 | **Scope creep** | M | H | OD-03 slices; the cut order; new ideas start in v0.2 or Later; the re-forecast after M1 | M2.1 late by more than 20 % | DL / PO |
| DR-17 | **Credentials leak** into fixtures, logs, reports, screenshots, chat or commits | L | H | SEC-08; redaction tests; private files never opened by agents; raw device reports reviewed before commit | Any SEC-08 finding | QA / TL |
| DR-18 | **Tailscale in the unprivileged LXC fails** (GI-1) | M | L | The documented fallbacks (06 §1.6) | Step 12 | OPS |
| DR-19 | **The v0.2 index build exceeds memory** | M | M | The ADR-0011 table; builds in `worker_threads`; `QA-15` before `CMP-03a`; `CMP-04` on staging | The benchmark | BE / OPS |
| DR-20 | **The server is down, so the app is down** | L | H | Starts on boot; health timer; one-command rollback; BIOS power-on (O-26); the launcher's L1 screen | Health-check failures | OPS |
| DR-21 | **Testing touches the household's library** | L | M | Separate staging origins; QA account only; the probe clears its own storage and is removed before the first production deploy (`GZ-09`) | — | DL |
| DR-22 | **Documents disagree, an agent builds the wrong version** | L | L | The consolidation is done (OD-06); the precedence rule in `AGENTS.md`; briefs copy the criteria | Review comments citing two documents | TL |
| DR-23 | **Agents can't see the TVs** | H | M | The probe beacon, the `/qa/r` beacon, Diagnostics, adb screenshots with the owner's OK, the bug template | Defects needing more than 2 rounds of questions | QA |
| DR-24 (new) | **The language rules guess wrong** (kids and anime, unlabelled subtitled series) | H | L | "Not sure" categories shown; one-press overrides; rules as data with fixtures; M14 | The M14 count above 15 | PO |
| DR-25 (new) | **Subtitles are separate tracks some engines can't show** | M | M | G0-18; the AC9 notice; external player; a native player Later | G0-18, GA-10 | PLT |
| DR-26 (new) | **A browser warns about or blocks our plain-HTTP origins** | L–M | H | G0-17; HTTPS mode costed and deferred (ADR-0018) | G0-17, later browser updates | TL |
| DR-27 (new) | **The launcher keystore is lost**, so updates need an uninstall that deletes the TV's data | L | H | Two offline copies before the first install (`INF-4b`); never in CI or on the server; export from v0.2 | — | OPS / owner |
| DR-28 (new) | **Backups sit on the same disk as everything** (OD-05) | M | M | v0.1 keeps household data on the devices, not the server; an off-box target before sync (Later) | — | OPS / owner |
| DR-29 (new) | **One GitHub login for all agents:** no formal approvals, perhaps no branch protection | M | L | Verdict comments; orchestrator-only merges; the pre-push hook refuses `main` | A merge without a verdict | DL |
| DR-30 (new) | **French wording is awkward or wrong** | M | L | UX drafts; the +30 % label budget; a household member checks before M5 (O-28) | Owner feedback | UX / PO |
| DR-31 (new) | **The CHiQ test needs the Android app**, and signing waited for the owner's OK to download the tools (O-20). Given on 2027-01-01: the test app can be signed; the household's own waits for its key's two copies | M | M | `INF-4a` is done; `INF-4b` as soon as the owner says where the copies go; `WSK-01` no longer waits for it (OD-08), so the web app is tested first | O-20 open for more than a week | PLT / OPS |

---

## 11. What the owner provides, and when
Answered on 2026-12-07: OD-01 to OD-05. Open questions go out batched in the weekly note. "Default" is what happens without an answer.

| # | What | Status | Needed before | Default if no answer |
|---|---|---|---|---|
| O-1 | Plan and documents; PRD refinements A1–A5; LG before iPhone | Answered (D-1, D-11) | — | — |
| O-2 | Private GitHub repository with Actions | Answered (D-3); `salon` exists | — | — |
| O-3 | User-space tools on the laptop, including a user-space JDK | Answered (Q-T3) | — | — |
| O-4 | How agents reach `pve1` | Answered (D-6): the existing root SSH through `infra-push.sh` in approved windows; no new keys | — | — |
| O-5 to O-8 | Infra approvals A1–A4 | Answered (D-5). Live actions at step 12: merge the policy draft, approve the node | `INF-3` step 12 | Step 12 waits |
| O-9 | Credentials in server memory only | Answered (D-10) | v0.2 | — |
| O-10 | Standing approval for app deploys | Answered (D-16) | — | — |
| O-11, O-12 | LG and CHiQ model and versions | Replaced: the probe detects them (D-7) | — | — |
| O-13 | iOS version | Replaced: the probe detects it (D-7) | — | — |
| O-13b | **VLC on the iPhone:** installed, or OK to install? (PRD Q4) | Open | M6 (`US-45c`; `GZ-05` dropped, OD-08) | Install VLC before the iPhone test |
| O-14 | Tailscale always on for the iPhone | Answered (D-15); the owner turns on VPN On Demand | `GZ-05` | — |
| O-15 | **The QA account file** (§9.4), and a second account on the same panel for G0-9 | Done; since OD-08 no agent or tool reads the file | — | G0-9 is not run |
| O-16 | Step A device sessions (≈ 2 h) and 5 min eight days later | Dropped (OD-08) | — | — |
| O-17 | **adb control of the CHiQ by agents** (installs, key events, screenshots) | Open | `US-18d` (M1) | adb only to install the launcher, with the owner present |
| O-18 | Device reports from test builds | Replaced: probe beacon (Step A), `/qa/r` (v0.1, staging), staging QA sink (v0.2); production never | — | — |
| O-19 | **Q10:** do successive trial accounts use the same host and port? | Open (Q11 answered: Salon) | v0.2 index keying; the `LIB-05` warning | Assume yes; G0-9 checks it |
| O-20 | **JDK:** the OK to download the JDK and the Android build tools, user-space (default) or `sudo apt`; **where the two keystore copies go** | **The first half is answered** (2027-01-01): yes, in user space; `INF-4a` is done. The copies are open; `INF-4b` and so the first install of the household's own "Salon" wait for it | `INF-4a` (JDK), `INF-4b` (copies) | User-space JDK; the first launcher install waits for the copies |
| O-21 | Content languages (Q6); children unsupervised (Q7) | Q6 answered (OD-01); Q7 default (D-13: no PIN in v0.1) | — | — |
| O-22 | The owner's test of the walking skeleton (replaces the G0b session, OD-08) | When the owner chooses | M1 exit | The web app first |
| O-23 | CHiQ session (≈ 60 min) | — | M3 exit | — |
| O-24 | LG session, a household member for the M12 dry run; Magic Remote habits (UX Q3); an LG developer account only under D-9 | — | M4 exit | — |
| O-25 | TV acceptance session (≈ 2 h); budget exceptions; approval of `0.1.0` | — | M5 | — |
| O-26 | **Operations:** BIOS power-on after a power cut; who runs the monthly Proxmox update; fixed addresses for the TVs on the FRITZ!Box; guests on the isolated guest Wi-Fi; an off-box backup target | Open, but the last: the laptop once a week, and a printed sheet (OD-37) | M5 handover | Ask at handover |
| O-27 | **Q19:** is anyone at home Arabic-only? | Open | v0.2 planning | The Arabic interface stays Later |
| O-28 | **Who checks the French wording;** chip labels ("VOST", "Doublé AR", or longer words) | Open | M2 exit (strings), M5 (acceptance) | UX drafts ship, fixed on feedback |
| O-29 | Should the TVs open on Home or on Live TV favourites? | Open | M2 | Home |
| O-30 | iPhone sessions, at home and away | — | M6 | — |
| O-31 | A window for the companion's server extension (`INF-7`: root in CT 110, steps E1 and E2, step 7 re-run) | **Settled:** the owner approved the window; done on 2026-12-21 (`INF-7`, #45) | — | Production gets its companion at its first promote |
| O-32 | **Confirm two interpretations** recorded in OD-06: the QA account on the production `/probe/` page in Step A; `NAV-01`/`-02`/`-03`/`-05`/`-13` in v0.1 although OD-03 doesn't list them | The first is moot (OD-08: no agent uses the QA account on the probe); the second is open | — | Proceed as written |
| O-33 | **Online subtitles (OD-09):** which service, and the owner's account with it (the key stays on the home server) | Open | V2.4 (`PLY-07b`) | `PLY-07b` waits; files from the device (`PLY-07a`) work |
| O-34 | **Outside metadata (OD-09):** the account with the film database (for example TMDB) and its key, kept on the home server, for ratings, genres and more where the provider's are empty | **TMDB** (OD-29 item 3). **Done on 2026-12-25: the owner has the account and the key,** keeps it, and typed it on the home server the same day (step E3) | V2.4 (`CMP-06`), §6.2 row 3 | The provider's own ratings and genres |
| O-35 | **Prayer times and adhkar (OD-21):** the files an installation needs to turn the option on (a calendar, the texts), put on its own home server and nowhere else | Closed: an option, off by default | — | The option stays off |
| O-36 | **Teams and competitions to follow (OD-20)** | Open | §6.4 row 8 | The matches phase starts by asking |

---

## 12. Forecast and critical path

### 12.1 Effort per step (indicative, UNVERIFIED)
Weights: S = 0.5, M = 1.5, L = 3.5 agent-days. The reserve covers integration and device defects and is larger where devices are involved. **All numbers are UNVERIFIED** and are replaced by the re-forecast at the end of v0.1 M1 (DL-12), from measured throughput per lane. They are not yet updated for OD-08 (Step A's device sessions, `QA-08` and the agent part of `QA-11` gone) or for the `CORE-01` freeze (`CORE-10` added, `CORE-04d` S → M); the re-forecast takes them in.

| Step / milestone | Items | Planned agent-days | Reserve | Conditional | Parallel agents | Owner time |
|---|---|---|---|---|---|---|
| Step A (remaining) | 7 (+4 done) | 7.5 | +2 | — | 2–3 | ≈ 3 h + 5 min |
| M0 | 15 | 15.5 | +3 | — | 2–3 | 10 min |
| M1 | 45 | 56.5 | +10 | — | 5 | ≈ 45 min |
| M2 | 54 (+2 C) | 58 | +12 | +1 (`UI-11`, `US-20b`) | 5 | 20 min |
| M3 | 5 | 4.5 | +3 | — | 2–3 | ≈ 75 min |
| M4 | 6 (+1 C) | 6 | +4 | +5 (`WOS-04`, D-9) | 2–3 | ≈ 75 min |
| M5 | 8 | 8 | +5 | — | 3–4 | ≈ 2 h |
| M6 | 8 | 9 | +4 | — | 3 | ≈ 65 min + 2 weeks of use |
| **v0.1 total** | **148** | **165** | **+43** | **+6** | | |
| v0.2 | 20 (+1 C) | 25 | +6 | +1.5 (`UI-10`) | 3–4 | ≈ 2 h |

**What this means (UNVERIFIED).** The TVs reach production after about 156 planned agent-days (Step A to M5), about 195 with reserve. The v1 plan delivered nothing to the household until its whole first release was done (about 177 + 47 agent-days), which included search, handoff and export/import. The lean plan also **adds** owner-requested scope that v1 didn't have: the content-language step and chips, track preferences, French menus, the default launcher and the walking skeleton, about 15 agent-days together. Its main gains are the order (the riskiest assumptions retired in week 1 by G0a and by about week 4 by G0b) and value on the TVs before the iPhone and the companion.

**Calendar (UNVERIFIED).** If an agent-day is about a working day and 4–5 agents stay busy: Step A about 1 week (owner sessions dominate; M0 runs alongside); M1 about 2.5–3 weeks; M2 about 3 weeks; M3 to M5 about 2 weeks (device sessions); **the TVs in production about 8–10 weeks after Step A starts**; the iPhone 1–2 weeks later; v0.2 about 2 weeks after that. AI agents may write code faster than this, but verification on the slow laptop and the owner's availability won't speed up.

### 12.2 Critical path

```mermaid
flowchart LR
  d["FND-02 → FND-03"] --> e["CORE-01 draft"]
  e --> f["CORE-01 frozen (OD-08)<br/>PLT-03 data v1"]
  o["O-20 owner OK"] --> g["INF-4a → INF-4b<br/>signing"] --> h["US-18d<br/>minimal launcher"]
  f --> i["Data chain: CORE-04a → 04b → 04c<br/>→ 07b → 07c → CORE-10"]
  f --> j["US-11a → UI-04<br/>(design PRs)"]
  f --> k["PLY-01a → PLY-01c"]
  i --> w["WSK-01"]
  j --> w
  k --> w
  w --> t["QA-11<br/>the owner's test"] --> m2["M2"] --> m3["M3 CHiQ"] --> m4["M4 LG"] --> m5["M5 TVs live"]
  h --> m3
```

The things most likely to stretch it: **owner availability** for the tests on staging and the TV sessions (DR-12); the **BE-1 data chain** in M1 (split CORE-04 work across BE-1 and BE-2 if it lags); and **signing** for the launcher (DR-31), which waits for the owner's OK (O-20) but no longer blocks `WSK-01`.

---

## 13. The first 10 Ready items
The M1 wave, after the `CORE-01` freeze (PR #13) and OD-08. In order. Each still needs its brief (`docs/briefs/<ID>.md`) before it starts. Rows 8 and 10 start with a design PR (interfaces and tests, no implementation) that the TL reviews (DL-14); a design PR may code against the frozen contract and its fakes before its dependencies are done (Definition of Ready 6).

| # | ID | Item | Role | Lane | Depends on | Acceptance (one line) |
|---|---|---|---|---|---|---|
| 1 | CORE-06 | `RequestScheduler` | BE-1 | L2 | CORE-01 (done) | ≤ 4 at a time, priority lanes, 10/30/15 s timeouts, backoff on 429 and 5xx using `retryAfterMs` when present, a refused login never retried; unit tests on the fake `Clock` |
| 2 | CORE-02 | Worker RPC | BE-1 | L2 | CORE-01 (done) | Request/response, events, `AbortSignal` and `AppError` serialisation round-trip in tests; the in-process transport exists for tests only |
| 3 | CORE-03 | Logger port and redactor; `salon-diag` ring buffers | BE-2 | L3 | CORE-01 (done) | Redaction tests: exact secrets, URL path patterns and query keys never reach a log entry |
| 4 | CORE-07a | idb `Db` adapter in `platform-web` | BE-1 (PLT reviews) | L2 | CORE-01 (done) | The `Db` port passes its browser-mode tests |
| 5 | QA-01b | Hand-written quirk and content-language fixtures, `FixtureTransport`; no recording (OD-08) | BE-1 | L2 | FND-08 (done), CORE-01 (done) | Every quirk of 04 §6.3 has a placeholder fixture; SEC-08 passes on them; `FixtureTransport` serves them through the `HttpTransport` port |
| 6 | UI-01 | App shell: composition root, `AppContext`, `useStore`, hash router and navigation stack, lazy screens, overlay layer | FE-1 | L5 | CORE-01 (done) | The shell boots in a production-mode build; component tests for the router, the stack and the overlay layer |
| 7 | UI-02a | Design tokens, base CSS, TV root scaling, focus-ring classes, icon sprite | FE-1 | L5 | FND-05 (done) | Stylelint clean (logical longhands, no flexbox `gap`); tokens as UX §8 |
| 8 | US-11a | Focus engine (`packages/focus`): **design PR** | FE-1 | L5 | CORE-01 (done), FND-06 (done) | The TL approves the design PR (the tree, zones, memory, RTL prev/next) |
| 9 | PLT-03 | Capability, user-agent and key-map data v1 with OD-08's starting values | PLT (+ WOS data) | L7 | CORE-01 (done) | The data type-checks against `CapabilityTable` and `KeyMapProfile`; `dataVersion` 1; tests for the first-match rules |
| 10 | PLY-01a | `PlaybackController` core: **design PR** | PLT | L7 | CORE-01 (done); CORE-04c for the implementation | The TL approves the design PR (the US-47 state machine, the lease, the `release()` guarantees, the zap settle delay) |

Right behind them: `CORE-04a` (after `QA-01b`), `QA-02`, `CORE-08`, `CORE-09a`, `CORE-12`, `UI-02b`, `UI-03`, and `CORE-18a` (ADR-0019 AM-21 is merged). `US-18d` is dropped (DL-2); the signing tools (`INF-4a`) are there since 2027-01-01, and `INF-4b` waits for the owner (O-20).

---

## 14. Open questions and remaining inconsistencies
**For the PO, the TL, OPS and the orchestrator** (the owner's questions are in §11):
1. **Closed (2026-12-07, tech-lead review).** PRD §9.1 now runs G0b with the production-mode build on the **staging** origin and the QA account (D-8), as this plan does.
2. **Closed (2026-12-07, tech-lead review).** 06 §5.2 and §6.4 now deploy with `--exclude '*.mjs' --exclude '*.md'` and fetch `probe-report*` (rotated `.gz` logs included), like `GZ-07`.
3. **Closed (2026-12-07, tech-lead review).** The root `.gitignore` excludes `/out/` and `docs/09-gate0-results/raw/` (and no longer excludes the companion env templates under `infra/ct/salon/etc/salon/`). Decoded reports are committed only after a second agent has reviewed them for leaks.
4. **`decode-reports.mjs`** reads only `/probe/r` lines. `QA-09` extends it (or adds a sibling) for `/qa/r`.
5. **UX** has no design for the Staging badge that `FND-07` adds on `:8080` origins. **UX:** a small badge spec.
6. **Closed (2026-12-07, tech-lead review, AM-19).** ADR-0019 §4 and 03 §4.10 now say "Settings → Content languages" with the review groups "Your languages / Not sure / Other languages", like PRD US-63 and UX §4.17.
7. **Closed (2026-12-07, tech-lead review).** 04 §6.6 lists `probe-worker.js` and the laptop-only `dev-serve.mjs`.
8. **The QA account file's variable names** (§9.4) are a proposal; UNVERIFIED that the owner's file uses them. Moot since OD-08: no agent or tool reads the file.
9. **GitHub plan:** answered by OD-12: the repository is public, so branch protection is available and DL-15 can be enforced by GitHub as well as by the hook and the working agreement.
10. **`toolchain-lock.md`** sign-off boxes are unticked: `FND-02` closes them.
11. **Closed (2026-12-07, tech-lead review); changed by OD-08 (2026-12-08).** 06 §3.4, §3.9, §6.4, the §7 checklist, §8.2 step 7, `infra/local.env.example` and the probe README remove the probe on `GZ-09`'s condition: before the first production deploy. It no longer waits for the go/no-go or the 8-day iPhone storage check (G0-3).
12. **Closed (2026-12-07, tech-lead review).** 06 §3.9 and §10.2 no longer ask QA to confirm `/qa/r` (confirmed in §9.3, OD-06).
13. **Roles after OD-08 (orchestrator).** `QA-06`, `QA-07`, `QA-09`, `QA-12` to `QA-16` and several `REL-*` rows still name QA as their role. The orchestrator reassigns each one when it becomes Ready; the owner's device runs (`QA-12`, `QA-13`, `QA-14`, `QA-16`) become the owner's own tests.
14. **v0.2 search builds and G0-14 (PO).** `CORE-16` builds the index "on request only, with a warning, if G0-14 failed". G0-14 did not run, and OD-08 only settled the playing device's own checks. **Settled by OD-23 item 2, OD-27 and OD-30:** at first a build starts only when a person opens Search or a smart category, and from `US-72`'s sixth pull request on, Movies or Series, once a day a provider at most. The warning isn't needed then; if the owner's try shows that a build disturbs a film, it comes back.

**For the owner, from M1's pull requests (2026-12-08).** Each is open unless it says closed; the default is what was built, and it stays unless the owner says otherwise.

15. **Smart-paste labels beyond US-03 AC2.** `CORE-04a` also reads the French `portail`, `lien`, `identifiant`, `nom d'utilisateur` and `mdp`, the English `link`, `dns`, `m3u`, `pwd` and `passwd`, twelve Arabic labels, and `Port` lines (the list: `docs/briefs/CORE-04a.md` §11 point 1; #31). **Default applied:** accepted.
16. **Stream links without `/live/`, `/movie/` or `/series/`.** A pasted `…/USER/PASS/1234` gives the server but no credentials, because US-03 AC1 (c) names only those three paths (#31). **Default applied:** as built; accepting the short form is one line.
17. **Closed (2026-12-22, `US-29b` part 2, #70).** `ItemSummary.title` is the clean title of the provider's own `title` field (films, series), else of `name`.
18. **The position pill in v0.1.** 05 had it with `NAV-06` in v0.2; `UI-04` built it (§4.2 row 19, #40): TV mode only, shown during key repeat and wheel scrolling, hidden after 800 ms. **Default applied:** it ships in v0.1 on TV (05 §5.3 rule 5).
19. **The French strings are drafts** (05 §10.2, O-28): `UI-03`'s "Préproduction" (the Staging badge), "Cet écran ne s’est pas chargé.", "Réessayer" and the day, month and unit abbreviations, and every French string after them. **Default applied:** the drafts ship; the owner reviews them on staging, and `UI-09` takes the corrections.
20. **US-63 AC4's 95 % check** needs "the anonymised fixture made from the captured catalogue", which OD-08 dropped. **Default applied:** `CORE-18a` passes every placeholder case of AC4's table and of `QA-01b`; the 95 % check becomes the owner's review of the S20 review list on a device (`US-63a`, on staging).

**v1 inconsistencies I-1 to I-8 are all closed** by the consolidation (`FND-11`, OD-06): I-1 = C-5 (UTC `buildId`), I-2 = C-6 (NodeSource, v0.2 only), I-3 = C-2 (gzip only), I-4 = C-1 (the ADR-0011 table replaces both memory values), I-5 = B-1 (staging channel designed in 06 §3.9), I-6 (the repository has its baseline commit and remote), I-7 = C-4 (Caddy on all addresses), I-8 = DL-2 (the CHiQ launcher, no APK before Later).

---

## Appendix A: Story → backlog item → milestone

| Story | Backlog items | Release, milestone |
|---|---|---|
| US-01 | US-01 | v0.1 M1 |
| US-02 | CORE-04a, US-02 (minimal version in WSK-01) | v0.1 M1 |
| US-03 | CORE-04a, US-03 | v0.1 M1 |
| US-04 | CORE-04b, CORE-11a, US-04 | v0.1 M1 |
| US-05 | CORE-01c, CMP-01, CMP-02, CORE-17, US-05a, US-05b, INF-7 | v0.2 V2.1, built in round 14 (OD-16) |
| US-06 | CORE-11a, US-06 | v0.1 M1 |
| US-07 | US-07, UI-07 (TV header), PLY-01a (AC2) | v0.1 M1, M2 |
| US-08 | CORE-08, CORE-11a, US-08 | v0.1 M1 |
| US-09 | CORE-11a, US-09 | v0.1 M1 |
| US-10 | CORE-08, US-10, US-53 (AC3) | v0.1 M1, M2 |
| US-11 | US-11a, US-11b | v0.1 M1, M2 |
| US-12 | US-12 (including AC5, back to the top), WOS-01 (LG) | v0.1 M2, M4 |
| US-13 | US-13 | v0.1 M4 |
| US-14 | US-14a (AC1, `NAV-05`), US-14b (AC2, `NAV-06`) | v0.1 M2 (Should); v0.2 |
| US-15 | US-15 | v0.1 M2 |
| US-16 | US-16 | v0.1 M2 |
| US-17 | US-17, UI-06 | v0.1 M6 |
| US-18 | US-18d, US-18e, US-18a, US-18b, US-18c | v0.1 M1, M3, M4, M6 |
| US-19 | US-19, US-30 | v0.1 M2 |
| US-20 | PLY-01a, US-20, US-20b (conditional) | v0.1 M2 |
| US-21 | US-21 | v0.1 M2 |
| US-22 | US-22 | v0.1 M2 (Should) |
| US-23 | US-23a, US-23b (conditional) | v0.1 M2 |
| US-24 | PLY-01b, US-24 | v0.1 M2 |
| US-25 | US-25 | v0.1 M2 |
| US-26 | US-26, CORE-04d (AC5), CMP-05 (v0.2 paging) | v0.1 M2; v0.2 |
| US-27 | US-27 | v0.1 M2 |
| US-28 | US-43, US-28 | v0.1 M2 (iPhone accepted in M6) |
| US-29 | US-29a (chips), US-29b (clean titles, Should), US-37 (AC5) | v0.1 M2; v0.2 |
| US-30 | CORE-09a, US-30 | v0.1 M2 |
| US-31 | US-31 | v0.1 M2 |
| US-32 | US-32 | v0.1 M2 |
| US-33 | US-33 | v0.1 M2 |
| US-34 | CORE-09a, US-34 | v0.1 M2 |
| US-35 | US-35, with US-70 | v0.1 M2 (Should), round 14 |
| US-36 | US-36 | v0.1 M2 |
| US-37 | CMP-03a, CMP-03b, CORE-16, US-37, CMP-04 | v0.2 V2.2 |
| US-38 | CORE-18a (normaliser), US-38 | v0.1 M1 (normaliser); v0.2 V2.2 |
| US-39 | CORE-11b, US-39 | v0.1 M2 |
| US-40 | PLY-01b, US-40 | v0.1 M2 |
| US-41 | CORE-08, US-41 | v0.2 V2.3 (M3 if G0-15 fails on the CHiQ) |
| US-42 | US-42, US-42c (touch gestures), PLT-02 (iPhone) | v0.1 M2, round 12, M6 |
| US-43 | US-43, PLY-01c, PLY-01d | v0.1 M1, M2 |
| US-44 | PLY-01f, US-44a, US-44b (Should) | v0.1 M2 |
| US-45 | US-45a, US-45d (Android browsers), US-45b, US-45c | v0.1 M2, round 12, M3, M6 |
| US-46 | PLY-01b, US-46 | v0.1 M2 |
| US-47 | PLY-01a, PLY-01e, US-47 | v0.1 M2 |
| US-48 | Folded into US-63 (US-63b: the category options action) | v0.1 M2 |
| US-49 | CORE-09a, CORE-18b, US-49 | v0.1 M2 |
| US-50 | US-50 | v0.1 M1 |
| US-51 | US-51a, US-51b, US-51c | v0.1 M1, M2, round 12 |
| US-52 | CORE-14, US-52a (AC1–AC4), US-52b (AC5) | v0.1 M2; v0.2 V2.3 |
| US-53 | US-53 | v0.1 M2 |
| US-54 | US-54 | v0.1 M1 |
| US-55 | CORE-04b, CORE-06, CORE-07b, CORE-07c; accepted in REL-02 | v0.1 M1, M5 |
| US-56 | UI-04, QA-06, WOS-02; accepted in REL-01 | v0.1 M1, M2, M4, M5 |
| US-57 | FND-08, QA-06; accepted in REL-02 | v0.1 M0, M2, M5 |
| US-58 | INF-1, INF-3, CORE-03, QA-03; accepted in REL-03; CMP-01 (v0.2) | Step A, v0.1 M1, M5; v0.2 |
| US-59 | FND-08; accepted in REL-03 | v0.1 M0, M5 |
| US-60 | UI-02a, US-60; accepted in REL-04 | v0.1 M1, M6, M5 |
| US-61 | UI-03, UI-09, FND-05, UI-11 (conditional); accepted in REL-04 | v0.1 M1, M2, M5 |
| US-62 | INF-2, INF-3, CORE-13, REL-05; AC5: CMP-01 | v0.1 M0, M2, M5; v0.2 |
| US-63 | CORE-18a, CORE-18b, US-63a, US-63b | v0.1 M1, M2 |
| US-65 | CORE-01b, CORE-19a, CORE-19b, CORE-19c, PLY-28, US-65 | v0.1, round 13 |
| US-66 | US-66 (AC1), US-67 (AC2) | v0.1, rounds 13 and 14 |
| US-67 | CORE-19d, US-67 | v0.1, round 14 |
| US-68 | CORE-19d, US-68 | v0.1, round 14 |
| US-69 | CORE-19e, US-69a; CORE-11c, CORE-19f, US-69b, US-69c for AC3's Home, Movies and Series | v0.1, round 14, then as scheduled |
| US-70 | US-70 | v0.1 (Should), round 14 |
| US-71 (written by `CORE-20`'s design) | CORE-20, US-71 | v0.2 V2.2 (OD-24 to OD-26) |
| §9.1 LG fallback (`DIST-02`, `SRV-14`) | WOS-04 (conditional) | v0.1 M4, only under D-9 |

Every v0.1 and v0.2 story in PRD Appendix A is covered, so every committed feature ID is covered through it.

## Appendix B: What happened to the v1 items

| v1 item | In v2 |
|---|---|
| FND-01 | M0. The baseline commit and remote exist; branch protection depends on the GitHub plan. |
| FND-02 to FND-09 | M0, slimmed: TS 6 only (no TS 7 alias), four lint rules instead of seven, no lefthook or commitlint, licences and audit nightly |
| FND-10 | Split: `FND-10a` done (AGENTS.md, brief template); `FND-10b` in M0 |
| FND-11 | **Done 2026-12-07** (OD-06). Its v1 text ("write ADR-0018 runtime model and ADR-0019 tailnet identity") is obsolete: ADR-0018 is HTTPS mode, ADR-0019 content languages; the infra candidate ADRs take numbers from 0020. |
| CORE-01 | M0, frozen after the go/no-go; adds `LangTag`, `CATEGORY_TOO_LARGE`, the profile limits, `TrackPreferences`, `SalonHost` |
| CORE-02 to CORE-09a, CORE-11a | M1. CORE-06 without circuit breakers; CORE-07c without the parity test (S); CORE-08 without `changesSince`/`applyRemote`; CORE-09a without prefix extraction |
| CORE-11b, CORE-13, CORE-14 | M2 |
| CORE-12 | M1, "lite" (404 = no companion) |
| CORE-16, CORE-17 | v0.2 |
| CMP-01 | Moved from M0 to v0.2 V2.0 |
| CMP-02 | v0.2 V2.1, with 2-second polling instead of a long-poll |
| CMP-03a, CMP-03b | v0.2 V2.2; CMP-03b follows the ADR-0011 table and its amendment (several residents within one budget in MB) |
| CMP-04 | v0.2, on the staging instance |
| GZ-01 | Done: hand-written, not built with Vite; deployment is `GZ-07` |
| GZ-02 | v0.2, staging instance only; v0.1 uses the `/qa/r` beacon (`QA-09`) |
| GZ-03 | Step A; adds the largest category per kind and G0-14 |
| GZ-04 | M0 |
| GZ-05 | Step A with the hand-written probe; the comparison of CHiQ browsers is replaced by the launcher route (D-2) |
| GZ-06 | Step A; the results file is `docs/09-gate0-results.md` (C-17); capability data v1 moved to `PLT-03` (M1) |
| QA-01 to QA-03, QA-08 | M1 |
| QA-04 | M0 (the probe makes its own synthetic lists) |
| QA-05 | M1 (was M2) |
| QA-06 | M2; budgets judged at milestone exits, not by a nightly P2 rule |
| QA-07 | M2, through the minimal launcher |
| QA-12, QA-13, QA-14 | M3, M4, M6 |
| UI-01 to UI-03, UI-07, UI-08 | Kept; UI-03 adds `messages.fr.ts` |
| UI-04 | M1, with a design PR |
| UI-06 | M6 (starts in M2) |
| US-11a | M1, with a design PR |
| US-14 | Split: `US-14a` (NAV-05, M2, cut 6), `US-14b` (NAV-06, v0.2); AC3 is now US-12 AC5 |
| US-18a, US-18b, US-18c | M3, M4, M6 |
| US-18d | No longer conditional: the minimal launcher in M1 (G0b); the complete launcher is `US-18e` (M3) |
| US-29 | Split: `US-29a` language chips (never cut), `US-29b` clean titles (cut 1) |
| US-37, US-38, US-05a, US-05b | v0.2 |
| US-41 | v0.2 (M3 only if G0-15 fails on the CHiQ) |
| US-44 | Split: `US-44a` subtitles and automatic tracks (Must), `US-44b` audio menu (cut 5) |
| US-48a | Folded into `US-63b` |
| US-48b | Dropped: the prefix filter is replaced by the classifier (OD-01) |
| US-52b | v0.2 |
| US-53 | M2 (was M3) |
| PLY-01a, PLY-01b | Kept (M1, M2) |
| PLY-03, PLY-04, PLY-05 (v1 backlog rows) | Renamed `PLY-01c`, `PLY-01d`, `PLY-01e` (they clashed with PRD feature IDs) |
| PLT-01, PLT-02, WOS-01 to WOS-03 | Kept (M3, M6, M4) |
| INF-1 | Done |
| INF-2 | Done 2026-12-08 (PR #11): `scripts/deploy.sh`, `salon-activate` tests; staging deploy proven |
| INF-3 | Step A: steps 2–12 (was 0–16) through `infra-push.sh` |
| INF-4 | Changed (no CT 112): `INF-4a` signing tools (Step A), `INF-4b` keystore (M0); the CI workflow is part of `US-18d` |
| REL-01 to REL-07 | M5, for the TVs; REL-02 uses the 60 fps video protocol only if `DIAG-10` is borderline |
| REL-08 | M6: v0.1 complete, the M11 clock, retrospective, v0.2 re-rank |
| **New in v2** | `CORE-04d`, `CORE-18a`, `CORE-18b`, `PLY-01f`, `US-63a`, `US-63b`, `UI-09`, `UI-11` (C), `US-20b` (C), `US-18e`, `WSK-01`, `PLT-03`, `QA-09`, `QA-11`, `QA-15`, `QA-16`, `GZ-07`, `GZ-08`, `GZ-09`, `CMP-05`, `UI-10` (C), `WOS-04` (C), `REL-09`, `INF-7` (from 06) |

---

**Document history**
- v1 (2026-12-07): first version, Delivery Lead with the QA Lead.
- v2 (2026-12-07): rewritten for the lean plan (OD-03), content languages and French menus (OD-01, OD-02), the name Salon (OD-04) and the CTO review: Step A with G0a and the go/no-go (M-1, M-6, M-7); v0.1 milestones TVs first with G0b (M-3); v0.2 with the handoff first; lean gates, E2E scope and milestone-exit performance (M-4); briefs and design PRs (M-9); staging in every Definition of Done (B-1); `FND-11` done (B-2).
- v2.1 (2026-12-08): OD-08 (no G0a device sessions, no go/no-go, no QA agent; the owner tests the real app on staging) and the plan changes of the `CORE-01` freeze (PR #13): `CORE-10` added; `CORE-06`, `CORE-04d`, `CORE-07b`, `CORE-11a`, `CORE-18a` changed; `QA-01` became `QA-01b`; QA roles moved to BE-1, FE-1 and OPS; `QA-08` dropped; `QA-11` became the owner's test; `WSK-01` no longer waits for `US-18d`; §13 is the M1 wave.
- v2.2 (2026-12-21, `DOC-0012b`): §4.9, the Fold 4 phase with rounds 12 to 14 and their status; OD-16 brings V2.0 rows 1–2 and V2.1 forward (rows, dependencies, §7.3 item 11, O-31); OD-17's `US-70`; Appendix A gains US-65 to US-70.
- v2.3 (2026-12-22, `DOC-R14`): §4.9 with round 14 merged, but for `CORE-01c` (merged the same day, #68), and round 15's technical part; O-31 settled.
- v2.4 (2026-12-22, OD-19): §4.9 gains round 15's screens, rows 42 to 47.
- v2.5 (2026-12-22, `UI-12`, OD-22): the device order (the CHiQ before the companion's next items and the iPhone); §6.1 refined (order, lanes, waves, where the old styles go, what each item proves); §6.1.1 in Arabic only, the adhkar on the TV too.
- v2.6 (2026-12-23, `DOC-R15b`): §4.9 with round 15 complete, rows 48 and 49 added; the handoff's rows in §5 done; the state of §6.1 rows 1 to 3; §14 item 17 closed.
- v2.7 (2026-12-25): DL-2 and what follows from it (the Android app in the launcher's place, `US-18d` and `US-18e` dropped, the never-cut line); the state of rows 23a to 24, of `AND-01` and of `UI-21`; the limit for all styles at 50 KB for a time.
- v2.8 (2026-12-25): what #161's review left on the launcher (`QA-11`, `FND-09`, M0, M2 and M3, `US-45b`'s dependency); the state of rows 23a to 24 and of `UI-21`.
- v2.9 (2026-12-25): `UI-21`'s result on the TV (web screens stay), and what starts with it (§6.1); row 24's state for OD-31.
- v2.10 (2026-12-26): what is merged of the new look (§6.1: rows 2d to 10, the waves, the budgets), of rows 13 to 14b and 23b to 24; row 14c added (`PERF-TURNS-1`).
