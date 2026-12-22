# Salon planning documents: index and rules

Status: **planning consolidated on 2026-12-07** (owner decisions OD-01 to OD-05 applied, CTO review closed; see [`decisions-log.md`](decisions-log.md) OD-06). Every ADR is accepted. The server tooling (`infra/`) and the G0a probe (`tools/gate0-probe/`) are built and tested on the laptop only. No application code exists yet. **Next: Step A**, the server bootstrap and the device test ([`07-delivery-plan.md`](07-delivery-plan.md) §3).

**Agents start with [`AGENTS.md`](../AGENTS.md)** at the repository root, then the brief for their work item.

## Documents

| # | Document | Owner role | What it answers |
|---|---|---|---|
| — | [decisions-log.md](decisions-log.md) | Owner (recorded by the orchestrator) | The owner's decisions, newest first (OD-01 onwards), and the consolidation record (OD-06). Outranks everything else. |
| 00 | [00-context.md](00-context.md) | Orchestrator | Starting facts: devices, provider API, server, laptop; the owner's first decision (§6) |
| 01 | [01-discovery/feature-brainstorm.md](01-discovery/feature-brainstorm.md) | Product Owner | Every possible feature (266), personas, journeys (historical input) |
| 01 | [01-discovery/market-and-api-research.md](01-discovery/market-and-api-research.md) | Analyst | Competitors, the full Xtream API, LG / Android TV / iOS limits, legal framing (historical input) |
| 02 | [02-prd.md](02-prd.md) | Product Owner | **What** we build: feature IDs, priorities, releases (Step A / v0.1 / v0.2 / Later), user stories, NFRs, Gate 0 (§9.1) |
| 03 | [03-architecture.md](03-architecture.md) | Architect | **How** it fits together: layers, ports and contracts, data flows, security, extensibility |
| — | [adr/](adr/README.md) | Architect / Tech lead | ADR-0001 to ADR-0019, all accepted; the precedence rule and the amendments table (AM-01 to AM-19). Newest: [0018 HTTPS mode (deferred)](adr/0018-https-mode-deferred.md), [0019 Content languages](adr/0019-content-languages.md). |
| 04 | [04-tech-stack.md](04-tech-stack.md) | Tech lead | Libraries, tooling, testing, repository layout |
| — | [toolchain-lock.md](toolchain-lock.md) | Tech lead | The exact pinned versions (14-day rule); re-resolved and signed off in `FND-02` |
| 05 | [05-ux-design.md](05-ux-design.md) | UX designer | Design system, screens (TV and phone), remote navigation, English and French copy |
| — | [design/](design/README.md) | UX designer | One picture per screen of the look "Le salon" (OD-22), its icons and ornaments; everything in them is invented. 05 wins where they differ |
| 06 | [06-infrastructure.md](06-infrastructure.md) | DevOps | Proxmox CT 110, Caddy (production and staging), Tailscale, deploys, backups, the bootstrap runbook (§8) |
| 07 | [07-delivery-plan.md](07-delivery-plan.md) | Delivery lead + QA | Work order: Step A, v0.1 milestones M0–M6, v0.2, Later; backlog, Definitions of Ready and Done, test strategy, risks, owner inputs |
| 08 | [08-cto-review.md](08-cto-review.md) | CTO | Independent review (B-1, B-2, C-1 to C-17, M-1 to M-9, m-1 to m-16); all items resolved, see OD-06 |
| 09 | [09-gate0-results.md](09-gate0-results.md) | Orchestrator (since OD-08; was the QA lead) | Gate 0 results: the provider, tooling and infrastructure checks; the device checks were not run (OD-08) (07 `GZ-06`) |
| — | [briefs/](briefs/README.md) | TL and PO | One brief per work item (`briefs/<ID>.md`, ≤ 2 pages), and the template |
| — | [lanes.md](lanes.md) | Delivery lead | The lane map by path: who writes which folder, who contributes by PR (from 07 §7) |
| — | [qa/](qa/) | Orchestrator (since OD-08; was the QA lead) | Device checklist templates for the owner's tests: TV, iPhone, desktop (from 07 §9.5, §9.9) |

## Code and tooling that the documents refer to

| Path | What it is | Documented in |
|---|---|---|
| [`AGENTS.md`](../AGENTS.md) | Entry point for every agent: what Salon is, precedence, non-negotiables, lanes, commands, git and PR workflow | — |
| [`infra/`](../infra/README.md) | Infrastructure as code for pve1 and CT 110: runbook scripts, `infra-push.sh`, firewall and tailnet files, `salon-activate`, `salon-healthcheck` | 06 §3.7, §8 |
| [`tools/gate0-probe/`](../tools/gate0-probe/README.md) | The G0a probe page (hand-written, no build step) served at `/probe/` in Step A, and its laptop-only decoder | 02 §9.1, 06 §3.9, §5.2 |

## Precedence rule (when documents disagree)
The higher rule wins. Every agent applies it; nobody implements the lower version. The same rule is at the top of [`adr/README.md`](adr/README.md) and in `AGENTS.md`.

1. **Owner decisions** win over everything: [`00-context.md`](00-context.md) §6 and [`decisions-log.md`](decisions-log.md) (OD-01, OD-02, …).
2. **What** the product does: [`02-prd.md`](02-prd.md), as amended by the owner's decisions and the accepted PRD refinements A1–A5 ([`03-architecture.md`](03-architecture.md) §0.2).
3. **How** it is built: the **newest accepted ADR** on the topic, then by topic:
   - [`03-architecture.md`](03-architecture.md) for contracts and modules
   - [`04-tech-stack.md`](04-tech-stack.md) for tools (exact versions in [`toolchain-lock.md`](toolchain-lock.md))
   - [`06-infrastructure.md`](06-infrastructure.md) for the server and operations
   - [`05-ux-design.md`](05-ux-design.md) for look and interaction
4. [`07-delivery-plan.md`](07-delivery-plan.md) **only sequences work**. It never overrides a technical decision.

A disagreement found while working is reported to the TL (technical) or the PO (product). The lower document gets fixed; nobody keeps two versions.

## Rules for every contributor (human or agent)
The full list, with links, is in [`AGENTS.md`](../AGENTS.md) ("Non-negotiables"). The four that matter most:
- No real credentials, provider hosts, user names, tailnet names or personal data in the repository, PRs, logs or screenshots. Use placeholders (`http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet>`).
- Oldest browser engine supported: Chromium 79, until the G0a probe reports each TV's real engine. No secure-context APIs (no service worker, `crypto.subtle`, `randomUUID`), because the app is served over plain HTTP.
- Never download a whole catalogue list on a device. Never open two streams at once (accounts allow 1 connection).
- The QA account is used on the staging origins (`:8080`) only; the household's accounts only ever meet production.
