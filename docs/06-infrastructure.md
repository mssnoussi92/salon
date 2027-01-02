# 06 — Infrastructure and operations

| | |
|---|---|
| **Stage** | Infrastructure design, runbook and `infra/` as code. **Runbook step 1 (read-only preflight) ran on 2026-12-07** (facts in [`decisions-log.md`](decisions-log.md) OD-05). Steps 2–12 were finished on 2026-12-08 ([`09-gate0-results.md`](09-gate0-results.md)). **The v0.2 extension (steps E1 and E2, and step 7 with the companion) ran on 2026-12-21** (`INF-7`; results in §8.5). |
| **Role** | DevOps / Infrastructure Engineer |
| **Date** | 2026-12-07 |
| **Status** | v2, amended 2026-12-07 for the owner decisions OD-02 to OD-05 and the CTO review ([`08-cto-review.md`](08-cto-review.md): B-1, C-1 to C-6, C-10 to C-12, C-16, M-2, m-1, m-2, m-13). Ready for the bootstrap window. |
| **Inputs** | [`decisions-log.md`](decisions-log.md) (OD-01 to OD-05; outranks everything else), [`00-context.md`](00-context.md) §4 and §6, [`02-prd.md`](02-prd.md) (§5.5, §5.6, §5.10, US-17, US-18, US-58, US-62, `SRV-*`, `DIST-*`), [`03-architecture.md`](03-architecture.md) (§2.5, §6.4, §6.7, §7), ADR [0003](adr/0003-client-side-first-with-optional-server.md), [0009](adr/0009-delivery-per-device.md), [0010](adr/0010-home-server-services.md), [0011](adr/0011-whole-catalogue-search-index.md) (the memory budget table), [0012](adr/0012-phone-to-tv-account-handoff.md), [0013](adr/0013-no-secure-context-baseline.md), [0016](adr/0016-companion-server-stack.md), [0018](adr/0018-https-mode-deferred.md) |
| **Feeds** | `infra/` (the files this document describes), the tech lead (deploy script, companion settings), QA (security and operations checks), the orchestrator (the bootstrap runbook in §8, run only through `infra/bin/infra-push.sh` in owner-approved windows) |

**How to read this document**
- **Shell prompts**
  - `pve1#` is a root shell on the Proxmox host.
  - `ct110#` is a root shell inside container 110.
  - `deploy@ct110$` is the unprivileged deploy user inside the container.
  - `laptop$` is the owner's laptop, as a normal user (no sudo).
- **Release vocabulary (OD-03):**
  - **Step A** is the server bootstrap plus the device test (G0a probe page).
  - **v0.1** "Watch" is the first app release; the server is **Caddy only** (static production and static staging).
  - **v0.2** adds the companion service (Node), as a production and a staging instance.
  - **Later** covers what the PRD called R2 and R3.
- **Placeholders:** `<tailnet>` (the tailnet's MagicDNS label, as in `salon.<tailnet>.ts.net`), `<lg-ip>`, `<chiq-ip>`, `<provider-host>`, `owner@example.com`. No real credentials, provider hosts, user names or tailnet names appear anywhere, here or in `infra/`.
  - **LAN addresses** (OD-12: the repository is public, so it holds no household address): `<lan-subnet>` (the home LAN, one /24), `<router-address>` (the FRITZ!Box), `<pve1-address>`, `<salon-address>` (CT 110), `<salon-media-address>` (CT 111, Later) and `<salon-build-address>` (CT 112, not planned). Mermaid diagrams write them in capitals (`SALON_ADDRESS`). The real values live only in the git-ignored `infra/local.env` and on the server; `pnpm sec08:repo` fails on any private address in a tracked file.
- **The files are the source of truth for exact text.** The reference blocks below are copies of files in `infra/` (task INF-1, done). If a block here and its file ever disagree, the file is what runs; fix this document.
- **UNVERIFIED** marks an assumption nobody has tested on this hardware yet. All of them are collected in §9, each with a check and a fallback. Most are checked automatically by the runbook step that first depends on them.
- **Checked on 2026-12-07** (sources in §11):
  - Proxmox's template index lists `debian-13-standard_13.6-1_amd64.tar.zst`. Step 2 still looks up the newest name at run time.
  - Tailscale publishes an apt repository for Debian 13 "trixie".
  - Tailscale's own LXC guide uses `dev0: /dev/net/tun`.
  - Debian 13 containers need `nesting=1`.
  - The hstspreload.org API reports `ts.net` as **not** preloaded.
  - **Chrome 158 with default settings (checked 2026-12-08, OD-07)** tries HTTPS first on a plain-HTTP address that looks public, such as `http://salon.<tailnet>.ts.net/`, and shows a warning page instead of falling back when that fails. Single-label names (`http://salon/`) and IP literals load over plain HTTP. Hence the tailnet origin is the MagicDNS short name.
  - Caddy's directive sorting keeps a named-matcher `handle` in its written place: single-path handles are not sorted past it. Caddy's `log_name` directive and the `no_hostname` log option route chosen requests to their own log file.
- **Facts from the pve1 preflight (OD-05, step 1):** Proxmox VE 9.3.1, 8 threads, about 31 GB of RAM, storages `local` (dir) and `local-zfs` (ZFS), no guests, no templates, no `cluster.fw`, firewall disabled, `<salon-address>` to `<salon-build-address>` free, gateway `<router-address>`. Backups can only go to the same disk for now.

---

## 0. Summary

**The infrastructure in one paragraph.** One **unprivileged Debian 13 LXC**, `salon` (CT 110), hosts everything Step A, v0.1 and v0.2 need:
- **Size and address:** 2 cores, 1536 MB of RAM (the ADR-0011 budget table) and 4 GB of disk on `local-zfs`, at the static address `<salon-address>` on `vmbr0`.
- **Native systemd services, no Docker:**
  - **Caddy** serves two static sites: **production on port 80** and **staging on port 8080** (§3.9). In Step A the production site also serves the G0a probe page at `/probe/` and answers its result beacon.
  - **tailscaled** runs in kernel TUN mode. It gives the iPhone and the laptop the stable name `salon.<tailnet>.ts.net`.
  - **From v0.2 only:** the Node companion as two instances of one templated unit, `salon-companion@prod` on `127.0.0.1:8787` and `salon-companion@staging` on `127.0.0.1:8788`. Each site's `/api/*` goes to its own instance. **v0.1 has no Node on the server at all.**

Work that needs a host device or lots of CPU gets **its own small container from the same template**, and only when it's needed:
- `salon-media` (CT 111, Later): the ffmpeg relay, with the iGPU passed through
- `salon-build` (CT 112): the agents' tests and builds (OD-18, §1.8). Not part of Salon. The CHiQ launcher APK is still built unsigned in GitHub Actions and signed on the laptop (OD-02 D-3).

Nothing is reachable from the internet. Four filter layers stack up:
1. Proxmox's guest firewall
2. nftables inside the container
3. the tailnet policy
4. Caddy's (and, from v0.2, the companion's) address and `Host` checks

Deploys run from the laptop as the unprivileged user `deploy`. An upload lands in a holding folder; `salon-activate --channel staging <buildId>` puts it live on staging, and `salon-activate --channel prod <buildId>` **promotes** a build already proven on staging, without rebuilding. Each switch is an atomic symlink rename with a health check. Rollback takes under a minute.

Infrastructure changes are a different path: the orchestrator runs the scripts in `infra/runbook/` **only through `infra/bin/infra-push.sh`**, over the owner's existing root SSH, in windows the owner approved, with a transcript of every step (OD-02 D-6). Operations are automatic where that's safe: nightly `vzdump` backups, unattended security updates in the container, a health-check timer, and journald logs kept for 7 days. Proxmox host updates stay with a human.

```mermaid
flowchart LR
  subgraph LAN["Home LAN LAN_SUBNET · FRITZ!Box · no port forwarding"]
    LG["LG TV · browser<br/>http://SALON_ADDRESS/"]
    CHIQ["CHiQ TV · launcher (DIST-07)<br/>http://SALON_ADDRESS/"]
    LAP["Laptop · tailnet member<br/>deploys over SSH as deploy;<br/>runs infra steps via infra-push.sh"]
    subgraph PVE["pve1 · Proxmox VE 9.3.1 · PVE1_ADDRESS"]
      PFW["Proxmox guest firewall<br/>(host firewall stays off)"]
      subgraph CT110["CT 110 salon · SALON_ADDRESS · 2 cores / 1536 MB"]
        NFT["nftables"]
        CAD["Caddy<br/>:80 production · :8080 staging<br/>static files (+ /probe/ in Step A)"]
        CP["v0.2: salon-companion@prod<br/>127.0.0.1:8787"]
        CS["v0.2: salon-companion@staging<br/>127.0.0.1:8788 (QA sink)"]
        TSD["tailscaled<br/>tailscale0"]
      end
      CT111["CT 111 salon-media · Later<br/>ffmpeg + /dev/dri/renderD128"]
    end
  end
  GHA["GitHub Actions (public repo salon)<br/>web build · unsigned launcher APK"]
  IPH["iPhone · Tailscale app<br/>http://salon.TAILNET.ts.net/"]
  PROV["IPTV provider · plain HTTP"]
  LG --> PFW
  CHIQ --> PFW
  LAP --> PFW
  PFW --> NFT --> CAD
  CAD -.->|"v0.2: /api/* on :80"| CP
  CAD -.->|"v0.2: /api/* on :8080"| CS
  IPH -->|"WireGuard"| TSD --> CAD
  CAD -.->|"Later: /relay/*"| CT111
  GHA -->|"artifacts"| LAP
  LG -->|"API + streams, direct"| PROV
  IPH -->|"API + streams, direct"| PROV
  CP -.->|"v0.2: index builds, on demand"| PROV
  CT111 -.->|"Later: one stream per account"| PROV
```

### 0.1 Key decisions

| # | Decision | Why | Section |
|---|---|---|---|
| INF-01 | **One unprivileged LXC, `salon` (CT 110)**, Debian 13, **2 cores / 1536 MB** (ADR-0011 budget table) / 4 GB on `local-zfs`, `onboot=1` (amended 2026-12-07, OD-02 D-4, CTO M-2) | Small, isolated, easy to back up. Room for both channels and, from v0.2, both companion instances. | §1.2 |
| INF-02 | **Static IPv4 `<salon-address>/24`** set in Proxmox, **outside the FRITZ!Box DHCP pool**, and registered on the FRITZ!Box by name. SLAAC IPv6 for better Tailscale paths only. | The address *is* the app's origin, and therefore its storage, so it must never change. A static address doesn't depend on the router being up. | §1.4 |
| INF-03 | **`nesting=1` only.** No `keyctl`, `fuse` or `mknod`. | Debian 13's systemd needs nesting in an unprivileged CT. Nothing else here needs more. | §1.5 |
| INF-04 | **`dev0: /dev/net/tun`** for Tailscale in kernel mode | Tailscale's documented method for unprivileged CTs. Caddy sees real tailnet addresses. | §1.6 |
| INF-05 | **Native systemd services, not Docker, not one CT per service.** New CTs only for device or resource isolation (relay). | Smallest footprint; one update path (apt); first-class Proxmox backups; loopback-only companion instances | §2 |
| INF-06 | **Caddy listens on every address of the CT.** Exposure is controlled by the firewall layers plus `remote_ip` and `Host` checks. Accepted in ADR-0010 (CTO C-4). | Binding to the tailnet address breaks at boot whenever tailscaled is slower than Caddy. | §3.4 |
| INF-07 | **Tailscale node tagged `tag:salon`**, `--accept-dns=false`, with a tailnet policy that lets household devices reach only `tcp:80` and `tcp:8080` (and `tcp:22` for admins) | Tagged nodes don't expire. The server can't reach any other tailnet device. Proxmox keeps control of `/etc/resolv.conf`. | §4.3–§4.4 |
| INF-08 | **No HTTPS**, not even Tailscale certificates. A costed HTTPS mode is deferred (ADR-0018). | Mixed content would break the HTTP-only provider (ADR-0013). Certificates also publish the tailnet name in public CT logs. | §4.6 |
| INF-09 | **Proxmox guest firewall on CT 110**, with the host's own firewall **explicitly off** so pve1 behaves exactly as before. It blocks the CT from reaching pve1 and the router's admin pages. Switched on behind a 10-minute dead man's switch. | The outer layer a compromised container can't switch off. | §4.7–§4.8 |
| INF-10 | **App deploys need no root anywhere.** Upload as `deploy`, then `salon-activate --channel staging\|prod <buildId>`: companion first (v0.2), then web, a health check at each switch, automatic revert on failure. **In v0.1 `deploy` has no sudo rule at all**; v0.2 adds exactly one (restart the two companion instances). | Least privilege; meets US-62 (one command; rollback ≤ 1 min); standing approval for app deploys (OD-02 D-16) | §5.2 |
| INF-11 | **The CHiQ launcher APK is built unsigned in GitHub Actions and signed on the laptop** (amended 2026-12-07, OD-02 D-3). The keystore never touches CI or the server and has two offline copies. CT 112 isn't needed. | A CI or server compromise can't produce a trusted update. Losing the key means reinstalling and losing app data. | §5.3 |
| INF-12 | **Nightly `vzdump` (snapshot mode) to `local`**, keeping 7 daily, 4 weekly and 3 monthly copies. ZFS snapshots before infra changes. Infrastructure as code in the repo is the real recovery plan. **`local` is on the same disk (OD-05):** this protects against mistakes, not against a disk failure. An external target is a Later item. | Step A and v0.1 have no irreplaceable server state. | §6.1 |
| INF-13 | **Unattended upgrades inside the CTs. Proxmox host updates are manual and monthly.** | Containers are disposable and low risk. A hypervisor update needs a human and a reboot window. | §6.2 |
| INF-14 | **Every CT has hard caps** (cores, `cpuunits`, memory, swap 0), plus systemd limits per service. The heavy CTs get lower CPU weights. | Neither the relay nor anything else can starve Proxmox or the app server. | §6.5 |
| INF-15 | **Staging is a second channel in the same CT** (new 2026-12-07, CTO B-1, OD-02 D-4): a second Caddy site on `:8080` and, from v0.2, a second companion instance. Promote = point production at a `buildId` staging has shown; never rebuild. Staging only ever sees the QA account. | No new IP, tailnet node or runbook run. A broken staging build can't touch production. | §3.9 |
| INF-16 | **The hypervisor is reached only through `infra/bin/infra-push.sh`** (new 2026-12-07, OD-02 D-6, CTO m-13): the owner's existing root SSH, in owner-approved windows, one reviewed script per step, a transcript per step. **No new keys on pve1.** | The most sensitive permission in the project stays narrow, logged and reviewable. | §8.1 |

### 0.2 What changes on pve1 (and what doesn't)
The owner was told that "nothing else on your server changes". This is the complete list of what the bootstrap touches on the host.

| Change | Reversible with |
|---|---|
| One Debian 13 template downloaded to the `local` storage (about 130 MB) | `pveam remove` |
| New container 110 on `local-zfs`. Later, possibly 111. | `pct destroy` (after `protection 0`) |
| **The datacenter firewall switched on, with the host firewall explicitly off.** Only guests that opt in (`firewall=1` on their NIC) are filtered. Host traffic, including SSH and port 8006, is unchanged. | Set `enable: 0` in `cluster.fw` |
| During step 10 only: a transient systemd timer `salon-fw-deadman` that would switch the datacenter firewall off again after 10 minutes. Step 10b removes it. | Gone after step 10b, or after it fires |
| One backup job ("Salon daily"), with its backup files on `local` | Delete the job; `pvesm free` the files |
| While a step runs: one temporary file `/tmp/salon-step.*` (mode 0600), deleted when the step ends | — |
| **Unchanged:** the kernel, host packages, apt repositories, `vmbr0`, storage definitions, the ZFS settings, the host's DNS, `/root/.ssh/authorized_keys` (no new keys). The iGPU needs **no** host change for the relay (§1.7). | — |

### 0.3 Owner approvals (given 2026-12-07, OD-02 D-5 and D-6)
1. **A1 (addresses):** yes. The preflight found `<salon-address>` to `<salon-build-address>` free, and the DHCP clients seen sit above them (OD-05). **The owner glances at the FRITZ!Box DHCP pool when convenient. It doesn't block the bootstrap.**
2. **A2 (firewall):** yes. Datacenter firewall on, host firewall explicitly off (§4.8).
3. **A3 (tailnet):** yes. The owner merges the policy draft (§4.4, `infra/tailscale/policy.hujson.example`) **before step 12** and approves the node's login link **during step 12**.
4. **A4 (backups):** yes, nightly to `local`, with the same-disk risk understood (§6.1).
5. **D-6 (hypervisor access):** the owner's "go" on 2026-12-07 opens the window for runbook steps 1–12, run through `infra-push.sh` only. Anything else that needs root on pve1 or in the CT (for example the v0.2 extension in §8.5, or a host update) asks the owner again.

**What the owner does live during the bootstrap** (nothing else needs them):
- a glance at the FRITZ!Box DHCP pool (any time; not blocking)
- merging the tailnet policy in the admin console (before step 12)
- opening the login link and approving the `salon` machine (during step 12; also the device approval if that tailnet setting is on)

---

## 1. Proxmox design (pve1)

### 1.1 Guest inventory and numbering
No guests existed at the preflight (OD-05). IDs 110–119 are reserved for Salon, so the project is easy to spot and tidy.

| CTID | Hostname | Release | Role | LAN address | `onboot` / order |
|---|---|---|---|---|---|
| **110** | `salon` | **Step A** | Caddy (production and staging sites), tailscaled; companion instances from v0.2 | `<salon-address>/24` | yes / 1 |
| 111 | `salon-media` | Later (remux, then transcode) | ffmpeg relay, iGPU | `<salon-media-address>/24` | yes / 2 |
| 112 | `salon-build` | Development tool, not a release (OD-18, §1.8) | The agents' tests and builds: git, Node, pnpm, Chromium | `<salon-build-address>/24` | yes / 3 |
| 199 | (temporary) | — | Restore tests only, never networked | none | no |

All of them are **unprivileged**, built from the same Debian 13 template, and tagged `salon`.

### 1.2 The `salon` container (CT 110)
Created by runbook step 3 (`infra/runbook/03-ct-create.sh`) with the values from `infra/local.env`.

| Setting | Value | Note |
|---|---|---|
| Template | `debian-13-standard_<newest>_amd64.tar.zst` from `pveam` (13.6-1 on 2026-12-07) | Looked up at run time (step 2) |
| Type | **Unprivileged** (`unprivileged: 1`) | Root in the CT is UID 100000 on the host |
| Features | `nesting=1` | §1.5 |
| CPU | `cores: 2`, `cpuunits: 200` | From the ADR-0011 budget table. Double the default weight: the interactive app wins any contention. `cores` is the cap, so no `cpulimit`. |
| Memory | `memory: 1536`, `swap: 0` | From the ADR-0011 budget table. No swap, so credentials held in memory (v0.2) can't be paged to disk, and an out-of-memory condition stays inside the CT's cgroup (§1.3). |
| Root disk | `local-zfs:4` (a ZFS subvolume with a 4 GiB quota) | Thin: only used blocks consume pool space. It can be grown online with `pct resize 110 rootfs 8G` (planned for Later). |
| Network | `net0: name=eth0,bridge=vmbr0,ip=<salon-address>/24,gw=<router-address>,ip6=auto,firewall=1` | The MAC is generated once and stays in the config. `firewall=1` lets the Proxmox guest firewall apply (§4.8). |
| DNS | Inherited from the host (no `--nameserver`) | Proxmox copies the host's settings when neither `nameserver` nor `searchdomain` is set |
| Devices | `dev0: /dev/net/tun` | §1.6 |
| Time zone | `timezone: host` | The CT uses the host clock. pve1 must keep NTP running (chrony by default). |
| Boot | `onboot: 1`, `startup: order=1` | US-62 AC1 |
| Safety | `protection: 1`, set by step 12b at the end of the bootstrap | Prevents accidental removal of the CT or its disk |
| Metadata | `tags: salon`; a description pointing to this document | |

**Expected `pct config 110` after the bootstrap** (`infra/proxmox/lxc-110.conf.reference`; the MAC will differ, and step 12b compares the two):
```
arch: amd64
cores: 2
cpuunits: 200
description: Salon app server: Caddy (production :80, staging :8080) and Tailscale; companion instances from v0.2. Runbook: docs/06-infrastructure.md section 8
dev0: /dev/net/tun
features: nesting=1
hostname: salon
memory: 1536
net0: name=eth0,bridge=vmbr0,firewall=1,gw=<router-address>,hwaddr=BC:24:11:XX:XX:XX,ip=<salon-address>/24,ip6=auto,type=veth
onboot: 1
ostype: debian
protection: 1
rootfs: local-zfs:subvol-110-disk-0,size=4G
startup: order=1
swap: 0
tags: salon
timezone: host
unprivileged: 1
```

### 1.3 Sizing rationale
**The companion's memory numbers live in one place: the budget table in ADR-0011 (decision 6).** This document doesn't repeat them (CTO C-1, M-2). The CT size (2 cores, 1536 MB) comes from the same table.

**Memory (1536 MB):**

| Consumer | Step A and v0.1 | From v0.2 |
|---|---|---|
| systemd, journald, sshd, cron | about 40 MB | the same |
| Caddy (both sites) | 20–40 MB | the same |
| tailscaled | 30–60 MB | the same |
| `salon-companion@prod` | — | capped by its `MemoryMax` (ADR-0011 table) |
| `salon-companion@staging` | — | capped by its `MemoryMax` (ADR-0011 table); QA account only |
| Page cache (static files, index files) | the rest | the rest (reclaimable) |

Step A and v0.1 use about 150 MB of the 1536 MB. In v0.2, the two `MemoryMax` caps together still leave about 500 MB for the OS, Caddy, tailscaled and the page cache. The measurement that confirms the table comes from the CI benchmark and then `CMP-04` on CT 110 (GI-7). If the table changes, it changes in ADR-0011 first, then in the drop-ins of §3.5 and `CT_MEM` in `infra/local.env`. Each is one command on a running CT (`pct set 110 --memory …`, `systemctl daemon-reload`), with no rebuild.

**CPU (2 cores):** static files are cheap. From v0.2, index builds run in a `worker_threads` worker (ADR-0011), so one core can build while the other keeps Caddy and the API responsive.

**Disk (4 GB):**

| Item | Estimate |
|---|---|
| Debian base and updates | 0.6 GB |
| Caddy and Tailscale (Node from v0.2) | 0.3 GB |
| apt cache (auto-cleaned weekly) | ≤ 0.2 GB |
| journald (capped) and the Caddy report logs (rotated, §6.4) | ≤ 0.3 GB |
| Releases: one shared folder per tree for both channels, the 5 newest kept plus whatever a channel points at | < 0.2 GB |
| Index files from v0.2 (budgets in the env files: production 500 MB, staging 200 MB) | ≤ 0.7 GB |
| **Headroom** | ≥ 1.5 GB |

Used after the first deploy with a companion part (2026-12-21): 20 % of the 4 GB. The health check warns at 80 % (§6.3). Later, the catalogue cache needs about 1 GB, so the plan grows the root disk to 8 GB then.

### 1.4 Addressing, names and origins

**The address is the app's identity.** Browser storage belongs to the exact origin, including the port (ADR-0009), so each device must always open the same URL.

| Item | Decision |
|---|---|
| **LAN address** | **`<salon-address>`**, static in the CT config. It sits next to pve1 (`<pve1-address>`) and outside the FRITZ!Box's factory DHCP pool. The preflight found it free (OD-05). **The owner glances at the pool on this FRITZ!Box** (Home Network → Network → Network Settings → IPv4 settings; menu names UNVERIFIED for the installed FRITZ!OS) when convenient. |
| Why not a DHCP reservation | The CT would depend on the router at boot. After a power cut the M920q may boot before the FRITZ!Box. A static address outside the pool can't collide and needs nothing from the router. |
| Router registration | Once the CT is up, the owner may name the device "salon" in the FRITZ!Box network list, so it's recognisable. Optional. |
| Gateway | `<router-address>` (OD-05). Step 1 re-checks it at the start of every window. |
| IPv6 | `ip6=auto` (SLAAC). **Reason:** it gives Tailscale direct IPv6 paths to the iPhone on mobile data, so fewer DERP relays. Nothing listens publicly on IPv6: the FRITZ!Box blocks unsolicited inbound IPv6 by default (never enable "permit access" for this device), the guest firewall drops it, and nftables accepts the web ports only from the IPv4 LAN and `tailscale0`. **If the owner prefers no global IPv6:** keep `ip6=auto` out of the config and add `net.ipv6.conf.eth0.disable_ipv6 = 1` in `/etc/sysctl.d/` in the CT. |
| **Canonical origins** (exactly four; amended 2026-12-07, CTO C-10, C-11; tailnet name amended 2026-12-08, OD-07) | See the table below. No other names are advertised: each extra name would be another origin with its own, separate storage. The full name `salon.<tailnet>.ts.net` and the tailnet IPv4 are accepted as `Host` aliases (tools; the fallback for a device whose MagicDNS fails), never advertised. |
| TV addresses | **Ask the owner to reserve fixed addresses for the LG and CHiQ TVs** on the FRITZ!Box. That's needed for `adb` (§5.3) and `ares-*` (§5.4). |

| Channel | TVs (LAN, IP literal so the TVs don't depend on FRITZ!Box DNS; G0-11) | iPhone and laptop (tailnet MagicDNS short name, at home and away; US-18 AC4; OD-07) | Who uses it |
|---|---|---|---|
| **Production** (port 80, **no port in the URL**) | `http://<salon-address>/` | `http://salon/` | The household |
| **Staging** (port 8080) | `http://<salon-address>:8080/` | `http://salon:8080/` | QA and the team, **with the QA account only** (§3.9) |

### 1.5 Container features: `nesting=1`, and nothing else
- **Why nesting is needed.** Debian 13's systemd sets up mount namespaces for sandboxed services: `PrivateTmp`, `ProtectSystem` and credential imports. Under the default AppArmor profile of an unprivileged CT, those mounts are refused unless nesting is on. Reported symptoms without nesting:
  - an empty console on Debian 13
  - logins that hang for 25 s on Debian 11 and 12
  - services that fail on credentials
  
  A Proxmox developer patch now warns about it at start-up (§11). Our own units (§3.5) rely on that sandboxing.
- **The cost.** Proxmox documents that nesting "will expose procfs and sysfs contents of the host to the guest". In an unprivileged CT those views are read-only and owned by unmapped IDs. This is Proxmox's recommended setup for unprivileged containers. Accepted.
- **Not enabled:**
  - `keyctl`: needed for Docker, which we don't run. Tailscale's guide sets it, but nothing here uses the kernel keyring. Add it only if a test shows tailscaled needs it (UNVERIFIED, §9).
  - `fuse`, `mknod`
  - any raw `lxc.apparmor.profile` override
  - bind mounts from the host

### 1.6 `/dev/net/tun` for Tailscale
- **Primary (Tailscale's documented Proxmox method):** `pct set 110 --dev0 /dev/net/tun` (step 3). Proxmox creates the device node and the cgroup permission itself. The setting appears in the GUI, Proxmox validates it, and it survives a backup and restore.
- **Check (step 3):** inside the CT, `/dev/net/tun` is a character device `10, 200`. Step 12 then checks that `tailscale up` succeeds and `tailscale0` has a `100.x` address.
- **Fallback 1** (if the `dev0` route misbehaves on PVE 9.3, UNVERIFIED): remove `dev0` and add Tailscale's raw lines to `/etc/pve/lxc/110.conf`:
  ```
  lxc.cgroup2.devices.allow: c 10:200 rwm
  lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
  ```
- **Fallback 2** (only with the owner's approval, because it changes the host): Tailscale on pve1 as a subnet router for `<salon-address>/32`. The CT would then see the host's address instead of the client's, so the tailnet allowlists would need to change. Not recommended.
- **Userspace networking (`--tun=userspace-networking`) is rejected.** Caddy would see `127.0.0.1` instead of the real client, which defeats the source-address checks (ADR-0010).

### 1.7 iGPU passthrough for the relay (`salon-media`, CT 111, Later)
ADR-0010 puts the relay in its **own** CT, so the iGPU and the ffmpeg load stay away from the app server.

**When it's actually needed:** the **remux** relay (`SRV-02`) copies the video and transcodes only the audio, on the CPU. It doesn't need the iGPU. The iGPU matters for the **transcode** relay (`SRV-03`: HEVC or 10-bit to H.264). The passthrough is designed now so it can be switched on cheaply.

**Host side.** No change. `/dev/dri/renderD128` already exists (context §4). The `i915` driver is loaded by the Proxmox kernel. Optional, and only if a test shows low-power (VDENC) encoding is needed: HuC firmware through `options i915 enable_guc=2`. That's a host change, so it needs the owner's approval (UNVERIFIED whether it's needed at all).

**Container config (Proxmox 9).** The `devN` option creates the node inside the CT with the **container-side** GID you give it. No manual `lxc.idmap` is needed.
```
dev0: /dev/dri/renderD128,gid=<RENDER_GID>,mode=0660
```
- `<RENDER_GID>` is the GID of the `render` group **inside CT 111** (`pct exec 111 -- getent group render`). It varies between images: forum reports show values from 104 to 993. Look it up; never assume it.
- `mode=0660`: owner root, group render, nobody else. Several guides use `0666`. Don't: it lets any CT process use the GPU.
- Only `renderD128` is passed through, not `card0`. VAAPI encoding and decoding need only the render node.

**Inside CT 111:**
- **Packages:**
  - `ffmpeg` (Debian 13's build)
  - `vainfo`
  - `intel-media-va-driver-non-free`, the iHD driver for Gen 9.5 / UHD 630. It needs Debian's `non-free` component. UNVERIFIED whether the free `intel-media-va-driver` is enough for H.264 encoding on Gen 9.5; use the non-free one.
- **The relay user** `salon-relay` is a member of `render`.
- **Use VAAPI, not QSV.** The current oneVPL GPU runtime doesn't support Gen 9.x iGPUs. The legacy Media SDK is discontinued and not reliably packaged. VAAPI through `h264_vaapi` and `hevc_vaapi` is the robust path with Debian's ffmpeg.
- **Verify:**
  ```
  ct111# ls -ln /dev/dri/renderD128          # crw-rw---- 1 0 <RENDER_GID> 226, 128
  ct111# sudo -u salon-relay vainfo --display drm --device /dev/dri/renderD128
  #   expect: driver "Intel iHD", VAProfileH264Main … VAEntrypointEncSlice (or EncSliceLP)
  ct111# sudo -u salon-relay ffmpeg -hide_banner -vaapi_device /dev/dri/renderD128 \
           -f lavfi -i testsrc2=size=1920x1080:rate=25 -t 10 \
           -vf 'format=nv12,hwupload' -c:v h264_vaapi -b:v 6M -f null -
  #   expect: "speed=" well above 1x (UNVERIFIED target: ≥ 4x for 1080p on UHD 630)
  ```

### 1.8 The build container (`salon-build`, CT 112)
(amended 2026-12-22, OD-18; before, OD-02 D-3 had it as "not needed")

**What it is for:** the agents' heavy commands (tests, coverage, builds, browser checks), which are slow on the laptop (a 4-core Celeron N5100). It is a development tool, not part of Salon: nothing Salon serves depends on it, and it can be stopped or destroyed at any time.

| Setting | Value |
|---|---|
| Type | Unprivileged, `nesting=1`, the same Debian 13 template |
| Resources | 6 cores, `cpuunits` 50 (Salon's CT has 200, so Salon wins any contention), 16 GB, no swap, 40 GB on `local-zfs` |
| Address | `<salon-build-address>`, static; IPv6 off |
| Login | `builder` over SSH, from the LAN only, with the laptop's existing deploy key; no sudo |
| Firewall (`112.fw`, §4.8) | In: SSH and ping from the LAN. Out: the internet and the router's DNS. **Nothing else at home:** not the router's pages, not pve1, not CT 110, no household device; every private range, link-local, multicast, broadcast and all of IPv6 are dropped |
| Backup | None |

- **It holds no secret:** no key, no GitHub login, no `infra/local.env`, no household or QA account. It gets the repository's commits and the uncommitted changes git would list, and nothing git ignores.
- **Created by** `infra/runbook/build/B1-build-ct.sh`, in a window the owner approves. The step tests the isolation before it installs anything, and stops the container if pve1, CT 110 or the router answers. The container starts with pve1 only once every check has passed.
- **UNVERIFIED:** the router may answer on its own public address from inside the house. That address changes, so a fixed rule can't drop it. The router's pages ask for its password there too.
- **Used through** `infra/bin/build-box.sh -- <command>`, and `SALON_BUILD_BOX=1 git push` for the pre-push hook. At most 2 commands run at once (`/etc/salon-build-slots`), so tests don't time out under load. A command waits for a slot; a push doesn't: the hook asks `build-box.sh --free` first (exit 76: every slot is taken; no answer in 20 s counts as no container), and then runs only `SEC-08` and Prettier on the changed files, on the laptop. CI runs the full checks on the pull request. `SEC-08` on what is pushed (tech stack §7.4) runs before all this, always on the laptop. When the container doesn't answer, the script exits 75 and the command runs on the laptop. `--get` brings back only what a command makes (`dist`, `coverage`, `.vitest`, a folder under `out/`), without links.
- **The gates don't change:** the same commands, lockfile and pinned Node; a review by another agent; and GitHub's CI still has to pass on every PR.
- **The launcher APK stays in GitHub Actions** (`DIST-07`, OD-02 D-3), signed on the laptop (§5.3). What the laptop needs for that:
  - `openjdk-21-jdk-headless` from the Mint/Ubuntu apt repositories. It needs `sudo`, so **installing it needs the owner's approval** (or the owner runs the one command).
  - or the tech stack's user-space JDK (a Temurin tarball under `~/.local/`, no sudo; tech stack §4.2). The owner picks (open question §10.3).
  - `apksigner` and `zipalign` come from the Android build-tools, installed in user space (§5.3).

---

## 2. Runtime model: native systemd services in one CT, split only when there's a reason

| Criterion | **Native systemd in one LXC (chosen)** | Docker inside the LXC | One LXC per service |
|---|---|---|---|
| Footprint | About 150 MB of RAM for Caddy and tailscaled; the companion instances add only themselves (v0.2) | Adds dockerd and containerd (about 100–150 MB), plus image layers | Several base systems to patch and back up |
| Proxmox fit | First class | Proxmox's admin guide recommends running application containers in a **VM**, not an LXC. In an unprivileged LXC it needs `nesting` + `keyctl`, and overlay storage on ZFS has known quirks. | First class |
| Updates | `apt` and unattended-upgrades for everything, including Caddy, Tailscale and (v0.2) Node through their vendor repos | Images need their own update loop, outside unattended-upgrades | Several times the apt work |
| Isolation between Caddy and the companion | Separate users (one per instance), systemd sandboxing, companions on loopback only | Namespaces: a marginal gain between processes that trust each other | Strong but counter-productive: the companion would have to listen on the LAN, which **widens** the attack surface |
| Networking | `127.0.0.1:8787` and `:8788`. Nothing to configure. | A Docker bridge and NAT rules interfering with Tailscale's nftables rules | Cross-CT traffic over `vmbr0` plus firewall rules |
| Backups and rollback | One `vzdump` or snapshot covers everything | The same, plus volumes | Several, which must be coordinated |
| Debugging | `systemctl`, `journalctl` | Plus `docker logs` and image tags | Spread across CTs |
| Reproducibility | `infra/` (§3.7) plus this runbook | Best (Dockerfiles) | Infrastructure as code |

**Decision.** Run Caddy, tailscaled and (from v0.2) the companion instances as native systemd services in CT 110. Staging is a second site and a second instance in the same CT, not a second CT (§3.9). **Start a new CT only when at least one of these is true:**
1. it needs a **host device** (the iGPU for the relay)
2. it can consume **a lot of CPU or RAM** (ffmpeg)
3. it has a **different exposure or trust level**
4. it has a **different lifecycle** (build toolchains)

**How this stays extensible:**
- **A new companion module** (sync, catalogue, EPG, image proxy) is **code only**. It goes into the same process and the same templated unit (architecture §8.5). The only infra change might be a bigger disk or memory limit, decided in the ADR-0011 table.
- **A new heavy service** gets a new CT from the same template and the same runbook pattern (§8.3), plus one `reverse_proxy` route in Caddy so it stays same-origin.
- **A new device shell** (launcher APK, `.ipk`) doesn't change the server at all, except for the optional `/downloads/` route (§3.6).
- **Docker could replace systemd later** if the owner wants it (ADR-0010 alternatives). That would be a new ADR and would point to a VM, not to this CT.

---

## 3. Services inside `salon`

### 3.1 Processes and ports
(amended 2026-12-07, CTO B-1, OD-03)

| Port | Protocol | Process (unit) | Bound to | Reachable from | Release |
|---|---|---|---|---|---|
| **80** | tcp | Caddy production site (`caddy.service`) | All CT addresses (INF-06) | **LAN IPv4 `<lan-subnet>` and `tailscale0` only** (firewalls); `Host` and `remote_ip` checked by Caddy | Step A |
| **8080** | tcp | Caddy staging site (same `caddy.service`) | All CT addresses | The same as port 80 (§3.9) | Step A |
| **22** | tcp | OpenSSH (`ssh.service`); only the user `deploy` may log in | All | LAN, plus tailnet admins (tailnet policy) | Step A |
| 41641 | udp | tailscaled (`tailscaled.service`) | All | WireGuard peers (authenticated by WireGuard) | Step A |
| 443 | tcp | Nothing | — | **Rejected with a TCP reset** (LAN and tailnet), so any browser "try HTTPS first" attempt fails instantly (§4.9) | Step A |
| 2019 | tcp | Caddy admin API | **Off** (`admin off`) | — | — |
| **8787** | tcp | `salon-companion@prod.service` | **`127.0.0.1` only** | The production Caddy site only | **v0.2** |
| **8788** | tcp | `salon-companion@staging.service` | **`127.0.0.1` only** | The staging Caddy site only | **v0.2** |
| 8790 | tcp | Relay (CT 111, `salon-relay.service`) | `<salon-media-address>` | **CT 110 only** | Later |

In Step A and v0.1, `/api/*` on either site falls through to the static file server and returns **404** (ADR-0010). Nothing listens on 8787 or 8788 until the v0.2 extension (§8.5). Since 2026-12-21, staging's companion answers `/api/*` on `:8080`. Production's `/api/*` answers **502** until its first promote: the route is there, and its companion starts with its first release.

### 3.2 Users and groups

| User | Type | Purpose | Can write to |
|---|---|---|---|
| `root` | Password locked | Administration only, through `pct exec` from pve1 (the runbook) or `pct enter`. No SSH login. | Everything |
| `deploy` | Normal user, SSH key only | Uploads releases and the probe page, runs `salon-activate`. **No sudo rule in Step A and v0.1.** From v0.2, exactly one: restart `salon-companion@prod` or `@staging`. | `/srv/salon/{web,companion,probe,.incoming,.channels}/**` |
| `salon-prod` (v0.2) | System user, no shell, no home | Runs `salon-companion@prod` | `/var/lib/salon/prod` (its `StateDirectory`) |
| `salon-staging` (v0.2) | System user, no shell, no home | Runs `salon-companion@staging` | `/var/lib/salon/staging` |
| `caddy` | System user (Debian package) | Runs Caddy | Its own data directories and `/var/log/caddy`; reads `/srv/salon` |
| `salon-webos` (Later) | System user | Developer Mode keep-alive (§5.4) | `/var/lib/salon-webos` |

One user per companion instance means the staging process can't read production's state or key file, even if it's compromised.

### 3.3 Directory layout
(amended 2026-12-07: channels, probe, gzip only)
```
/srv/salon/                            root:root 0755
├── web/                               deploy:deploy 0755
│   ├── releases/<buildId>/            index.html, version.json, icons, assets (+ .gz siblings; no .br, CTO C-2)
│   │   └── bootstrap/                 placeholder page from step 9; removed by hand after the first promote (§8.2)
│   ├── current -> releases/<buildId>  PRODUCTION: chooses index.html and version.json on :80
│   └── staging -> releases/<buildId>  STAGING: the same on :8080
├── companion/                         deploy:deploy 0755 (empty until v0.2)
│   ├── releases/<buildId>/            server.mjs, index-worker.mjs, tmdb-worker.mjs (three bundled files) + any native add-ons
│   ├── current -> releases/<buildId>  read by salon-companion@prod
│   └── staging -> releases/<buildId>  read by salon-companion@staging
├── probe/                             deploy:deploy 0755. Step A: the G0a probe page, served at /probe/ on :80
├── downloads/                         (Later, SRV-13) signed APKs + .sha256, served at /downloads/
├── .incoming/                         deploy 0750: uploads wait here (same filesystem, so `mv` is atomic)
└── .channels/                         deploy 0755: salon-activate's records
    ├── prod.previous, staging.previous   the buildId each channel rolls back to
    ├── prod.log, staging.log             UTC time, action, buildId (one line per switch)
    ├── staging.history                   every buildId that has been live on staging (promote proof)
    └── activate.lock                     one salon-activate at a time

/var/log/caddy/                        caddy:caddy 0755
├── probe-report.log                   0644, Step A only: the probe beacon's requests (§6.4)
└── qa-report.log                      0644, the staging QA beacon's requests (§3.9, §6.4)

/etc/salon/                            root:root 0755 (made in step 5; its contents arrive with v0.2)
├── prod.env                           root:salon-prod 0640, non-secret settings (§3.5)
├── staging.env                        root:salon-staging 0640, the only file with SALON_QA_SINK=1
└── secrets/                           root:root 0711
    ├── prod/index-hmac.key            dir root:salon-prod 0750; key 0640, 32 random bytes (architecture A4)
    ├── prod/tmdb.token                root:salon-prod 0640, once the owner has typed it (E3, §8.5)
    └── staging/                       dir root:salon-staging 0750; its own index-hmac.key, and the same tmdb.token

/var/lib/salon/                        (v0.2) StateDirectory parent
├── prod/                              salon-prod 0700: index/<indexId>.rows, tmdb/ (CMP-06), later sync/ and catalogue/
├── staging/                           salon-staging 0700: index/ (QA account only), tmdb/
└── backup-check/tmdb/passed           root: the archive in which step E3a found neither the key nor the two folders

/usr/local/bin/salon-activate          root:root 0755 (deploy, promote, roll back, list; §5.2)
/usr/local/bin/salon-healthcheck       root:root 0755 (§6.3)
/usr/local/sbin/salon-tmdb-key         root:root 0755, the owner's own command (E3, §8.1)
```
**URL mapping (both sites):**
- `/r/<buildId>/…` → `/srv/salon/web/releases/<buildId>/…`, cached for a year (ADR-0009). Every retained release's assets stay reachable from both channels, so open apps never get a 404 for a lazy chunk. **Production hides each release's own pages** (`*.html`, `version.json`, and directory requests) under `/r/`, because its `index.html` and `/version.json` always come from `web/current`; so a staging-only test-mode build can't be opened at `http://<lan-address>/r/<test-buildId>/index.html` (ADR-0009 §4). Staging serves them.
- `/`, `/index.html`, `/version.json` and root-level icons → `web/current/…` on `:80` and `web/staging/…` on `:8080`, with `no-cache`.
- Production only, Step A only: `/probe/…` → `/srv/salon/probe/…`, and `/probe/r` → `204` (the beacon).
- Staging only: `/qa/r` → `204` (the QA beacon, §3.9).

### 3.4 Caddy configuration
(amended 2026-12-07: staging site, `/probe/` and its beacon, gzip only (C-2), `worker-src 'self'` (C-3), listen on all addresses (C-4))

Installed from **Caddy's official apt repository** (step 7), so security fixes arrive through unattended-upgrades. The file is `infra/ct/salon/etc/caddy/Caddyfile`, rendered by `infra/render.sh` with the values in `infra/local.env` (§3.7). Step 7 runs `caddy validate` on the new file before it replaces the live one, then restarts Caddy.

Below is the file **as rendered for Step A** (`SALON_PROBE=1`, `SALON_COMPANION=0`, tailnet name set). Lines still starting with `#@companion` are switched on by `SALON_COMPANION=1` in v0.2 (on the server since 2026-12-21). Before the first production deploy (delivery plan `GZ-09`; since OD-08 it no longer waits for the go/no-go or the 8-day iPhone storage check), `SALON_PROBE=0` removes the probe lines and step 7 is re-run, so **production then carries no beacon at all** (ADR-0010).

```caddyfile
# /etc/caddy/Caddyfile: Salon
# Rendered by infra/render.sh from infra/ct/salon/etc/caddy/Caddyfile. Never edit it on the server.
# Design: docs/06-infrastructure.md §3.4 (sites, headers, logs) and §3.9 (staging channel).
# Apply: runbook step 7 (validates, then `systemctl restart caddy`; `reload` needs the admin API).
{
	admin off
	auto_https off

	# Caddy's own log, with the requests that failed (a 502 while a companion restarts). The
	# filter in (access_log) doesn't cover it: without this one, those lines would carry the
	# request headers (the handoff's X-Poll-Token) and full /api paths (§6.4).
	log default {
		output stderr
		format filter {
			request>uri regexp "^(/api/v1/[a-z]+).*|\?.*$" "$1"
			request>headers delete
			wrap json
		}
	}
}

# Headers on every response of both sites. This block deletes a header (-Server), which
# makes Caddy defer the whole block to response time. That's why the CSP headers are
# separate directives below and never part of this block.
(common_headers) {
	header {
		Referrer-Policy "no-referrer"
		X-Content-Type-Options "nosniff"
		-Server
	}
}

# CSP of the app on both channels (architecture §7.3). worker-src 'self': the hls.js worker
# is served from our origin (C-3). media-src keeps blob: because MSE playback uses blob: URLs.
# Each site defines @app (everything except /probe/*).
(app_csp) {
	header @app Content-Security-Policy "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' http: https: data: blob:; media-src 'self' http: https: blob:; connect-src 'self' http: https:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
}

# Main access log: static requests only, no query strings, no request headers (§6.4).
# The companion (v0.2) logs /api itself, with route templates.
(access_log) {
	log {
		output stderr
		format filter {
			request>uri regexp "\?.*$" ""
			request>headers delete
			wrap json
		}
	}
	log_skip /api/*
}

# Household only (US-58 AC3). The firewalls already enforce this; this is layer 4.
# A named-matcher handle keeps its written order against single-path handles, so it runs first.
(household_only) {
	@outside not remote_ip <lan-subnet> 100.64.0.0/10 fd7a:115c:a1e0::/48 127.0.0.1/32 ::1/128
	handle @outside {
		respond "Forbidden" 403
	}
}

# Immutable release assets, shared by both channels: /r/<buildId>/… (ADR-0009).
# gzip only (C-2): browsers don't offer Brotli on plain-HTTP pages.
# The staging site imports this as is. The production site has its own copy below that
# hides every release's pages, so a staging-only test-mode build can't be opened there.
(release_assets) {
	handle /r/* {
		uri strip_prefix /r
		root * /srv/salon/web/releases
		header Cache-Control "public, max-age=31536000, immutable"
		file_server {
			precompressed gzip
		}
	}
}

# ---------------------------------------------------------------------------------------
# Production channel, port 80. Origins: http://<lan-address> (TVs) and
# http://salon (iPhone, laptop), no port in the URL (C-10). The full tailnet name and the
# tailnet IP are Host aliases only (OD-07); the IP appears only when SALON_TS_IP is set.
# ---------------------------------------------------------------------------------------
http://<salon-address>, http://salon, http://salon.<tailnet>.ts.net, http://100.x.y.z {
	import common_headers
	@app not path /probe/*
	import app_csp
	import access_log
	import household_only

	# v0.2: the production companion instance.
	#@companion handle /api/* {
	#@companion 	reverse_proxy 127.0.0.1:8787
	#@companion }

	# Later: handle /relay/*     { reverse_proxy <salon-media-address>:8790 }
	# Later: handle /downloads/* { root * /srv/salon; header Cache-Control "no-cache"; file_server }

	# Step A only (SALON_PROBE=1): the G0a probe page and its result beacon. The beacon's query
	# carries the redacted report, so its requests go to their own log file, never to the main
	# access log. The file is 0644 so the deploy user can fetch it (docs/06 §5.2).
	header /probe/* Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' http: data:; media-src 'self' http: blob:; connect-src 'self' http:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	log probe_report {
		no_hostname
		output file /var/log/caddy/probe-report.log {
			mode 0644
			roll_size 10MiB
			roll_keep 5
		}
		format filter {
			request>headers delete
			wrap json
		}
	}
	handle /probe/r {
		log_name probe_report
		header Cache-Control "no-store"
		respond 204
	}
	handle /probe/* {
		root * /srv/salon
		header Cache-Control "no-cache"
		encode gzip
		file_server
	}
	handle /probe {
		redir * /probe/ 308
	}

	# Release assets, like (release_assets), but production never serves a release's own pages:
	# its index.html and /version.json always come from web/current. Hiding *.html and
	# version.json under /r/ means a staging-only test-mode build (test hooks, QA client) can't
	# be opened on a production origin, e.g. /r/<test-buildId>/index.html (ADR-0009 §4).
	# A directory request finds no index file and gets 404 too.
	handle /r/* {
		uri strip_prefix /r
		root * /srv/salon/web/releases
		header Cache-Control "public, max-age=31536000, immutable"
		file_server {
			precompressed gzip
			hide *.html *.html.gz version.json version.json.gz
		}
	}

	handle {
		root * /srv/salon/web/current
		header Cache-Control "no-cache"
		file_server {
			precompressed gzip
		}
	}
}

# ---------------------------------------------------------------------------------------
# Staging channel, port 8080 (docs/06 §3.9). Same names on :8080, so a separate origin with
# separate browser storage. Only the QA account is ever used here (OD-02 D-8).
# ---------------------------------------------------------------------------------------
http://<salon-address>:8080, http://salon:8080, http://salon.<tailnet>.ts.net:8080, http://100.x.y.z:8080 {
	import common_headers
	@app not path /probe/*
	import app_csp
	import access_log
	import household_only

	# v0.2: the staging companion instance (the only one with the QA sink).
	#@companion handle /api/* {
	#@companion 	reverse_proxy 127.0.0.1:8788
	#@companion }

	# QA beacon, staging only (ADR-0010 §2): same contract as the probe beacon
	# (GET /qa/r?dev=&run=&seq=&of=&d=), answered 204 and logged to its own file.
	log qa_report {
		no_hostname
		output file /var/log/caddy/qa-report.log {
			mode 0644
			roll_size 10MiB
			roll_keep 5
		}
		format filter {
			request>headers delete
			wrap json
		}
	}
	handle /qa/r {
		log_name qa_report
		header Cache-Control "no-store"
		respond 204
	}

	import release_assets

	handle {
		root * /srv/salon/web/staging
		header Cache-Control "no-cache"
		file_server {
			precompressed gzip
		}
	}
}

# Any other Host header (a DNS-rebinding attempt, a typo, a raw tailnet IP): refused.
:80 {
	respond "Unknown host" 421
}

:8080 {
	respond "Unknown host" 421
}
```
**Notes:**
- **Handler order.** Every route is a `handle` block, so Caddy's documented sorting applies. The `handle @outside` from `household_only` uses a named matcher, so it **keeps its written place, first**, and single-path handles are never sorted past it. The single-path handles after it are sorted among themselves, most specific first (`/probe/r`, `/probe/*`, `/probe`, `/r/*`), and the catch-all `handle` comes last.
- **Headers in two kinds of blocks.** The `common_headers` block deletes a header (`-Server`), which makes Caddy defer that whole block to response time. The CSPs are therefore separate `header` directives with their own matchers: the app CSP on every path except `/probe/*` (`@app`), and the probe CSP on `/probe/*` only. Step 9 checks that a `200` page carries the CSP, `Referrer-Policy`, `nosniff` and `no-cache`, and no `Server` header.
- **The app CSP** (architecture §7.3) has `worker-src 'self'`, because the hls.js worker is served from our own origin (CTO C-3, tech stack B8). `media-src` keeps `blob:`, because MSE playback uses `blob:` media URLs.
- **The probe CSP** is the one in the G0a probe contract (ADR-0010, `tools/gate0-probe/`): `default-src 'none'`, with `http:` allowed for images, media and `connect-src`, so the probe can reach the provider directly.
- **The beacons write to their own files.** `/probe/r` (production, Step A) and `/qa/r` (staging) answer `204` with no body. `log_name` sends those requests to a named logger with `no_hostname`, which writes JSON lines to `/var/log/caddy/probe-report.log` or `qa-report.log`, **with** the query string (it carries the redacted report) and without request headers. The main access log keeps stripping query strings. The files are `0644`, so `deploy` can fetch them (§5.2), rotate at 10 MiB and keep 5 files. Step 7 checks all of it (GI-11).
- **gzip only** (CTO C-2, ADR-0015): `precompressed gzip`, and `encode gzip` for the hand-written probe files. Browsers don't offer Brotli on plain-HTTP pages.
- **No `flush_interval`.** The phone-to-TV handoff polls every 2 seconds (OD-03), so no long-poll goes through Caddy (the former GI-6 is dropped).
- **Symlinks:** Caddy opens files on every request, so switching `current` or `staging` takes effect immediately without a restart.
- **Client address for the companion (v0.2):** Caddy overwrites `X-Forwarded-For` for untrusted clients. Each companion instance trusts that header **only** when the TCP peer is `127.0.0.1`.
- **`systemctl reload caddy` doesn't work with `admin off`.** Always `restart` (about 1 s).
- **UNVERIFIED** (all checked by step 7 or QA, §9):
  - that `request>headers delete` removes the whole header map from the access log (the docs show deleting single headers); QA's US-05 AC6 inspects a log line. The same filter on Caddy's own log passed step 7 on 2026-12-21 (GI-5)
  - that Caddy ignores `:80` in the `Host` header when matching the production site
  - that `log_name` sends a beacon request **only** to its named logger, and never also to the main log (GI-11)
  - that `hide *.html …` in the production `/r/*` file server also hides the index file of a directory request, so `/r/<buildId>/` gets `404` (step 9 checks `/r/bootstrap/index.html` and `/r/bootstrap/` on `:80`)

### 3.5 Companion service (v0.2 only)
(amended 2026-12-07: templated unit with two instances, CTO B-1; memory per ADR-0011, C-1/M-2; Node from NodeSource, C-6)

**Not installed in Step A or v0.1.** The v0.2 extension (§8.5, steps E1 and E2) installed it on 2026-12-21. `salon-companion@staging` runs; `salon-companion@prod` is enabled but stays inactive until production has a release.

One templated unit, `/etc/systemd/system/salon-companion@.service`, runs two instances:

| Instance | Listens on | User | State | Settings | Memory and heap |
|---|---|---|---|---|---|
| `salon-companion@prod` | `127.0.0.1:8787` | `salon-prod` | `StateDirectory=salon/prod` | `/etc/salon/prod.env` | drop-in `salon-companion@prod.service.d/limits.conf`, values from the ADR-0011 table |
| `salon-companion@staging` | `127.0.0.1:8788` | `salon-staging` | `StateDirectory=salon/staging` | `/etc/salon/staging.env` (**the only file with `SALON_QA_SINK=1`**) | drop-in `salon-companion@staging.service.d/limits.conf`, values from the ADR-0011 table |

```ini
# /etc/systemd/system/salon-companion@.service (abridged: the header comment is in the file)
[Unit]
Description=Salon companion API (%i)
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=120
StartLimitBurst=5

[Service]
Type=simple
User=salon-%i
Group=salon-%i
EnvironmentFile=/etc/salon/%i.env
# SALON_ENTRY points into the channel's tree: companion/current (prod) or companion/staging.
# Until a channel has a companion release, the unit is skipped, not failed.
ExecCondition=/usr/bin/test -f ${SALON_ENTRY}
ExecStart=/usr/bin/node ${SALON_ENTRY}
WorkingDirectory=%S/salon/%i
Restart=on-failure
RestartSec=2
StateDirectory=salon/%i
StateDirectoryMode=0700
UMask=0077

# Resources (MemoryHigh, MemoryMax and NODE_OPTIONS live in the per-instance drop-in)
LimitCORE=0
MemorySwapMax=0
TasksMax=64

# Sandboxing (works in an unprivileged CT with nesting=1; check with `systemd-analyze security`).
# If one line fails with status=226/NAMESPACE inside the CT, remove only that line and record it (GI-3).
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
SystemCallArchitectures=native
CapabilityBoundingSet=
# Never MemoryDenyWriteExecute=yes: V8's JIT needs writable and executable memory.
# No IPAddressDeny/Allow: it needs BPF cgroup programs, not available in an unprivileged CT (UNVERIFIED).

[Install]
WantedBy=multi-user.target
```
- **The drop-ins** hold `MemoryHigh` (90 % of `MemoryMax`), `MemoryMax` and `Environment=NODE_OPTIONS=--max-old-space-size=…`, copied from the ADR-0011 table. **Change the table first**, then the drop-in.
- **`ExecCondition`** keeps an instance "skipped" instead of "failed" until its channel has a companion release, so the health check and `systemctl --failed` stay quiet in between. systemd expands `${SALON_ENTRY}` from the `EnvironmentFile` in `ExecCondition=` as it does in `ExecStart=`: staging started with its first release (2026-12-21), which a literal `${SALON_ENTRY}` would have prevented.

**Settings** (`/etc/salon/prod.env`; `staging.env` differs only where noted):
```sh
# Never a secret here: only the path to a key file. No SALON_QA_SINK in production.
NODE_ENV=production
SALON_INSTANCE=prod                                          # staging
SALON_ENTRY=/srv/salon/companion/current/server.mjs          # …/companion/staging/server.mjs
SALON_LISTEN_HOST=127.0.0.1
SALON_LISTEN_PORT=8787                                       # 8788
SALON_LAN_CIDRS=<lan-subnet>
SALON_TAILNET_CIDRS=100.64.0.0/10,fd7a:115c:a1e0::/48
SALON_ALLOWED_HOSTS=<salon-address>,salon,salon.<tailnet>.ts.net,100.x.y.z   # staging: the same with :8080
SALON_APP_ORIGINS=http://<salon-address>,http://salon,http://salon.<tailnet>.ts.net,http://100.x.y.z
                                                             # staging: the same with :8080
SALON_TRUSTED_PROXY=127.0.0.1
SALON_STATE_DIR=/var/lib/salon/prod                          # /var/lib/salon/staging
SALON_INDEX_DIR=/var/lib/salon/prod/index                    # /var/lib/salon/staging/index
SALON_INDEX_DISK_BUDGET_MB=500                               # 200
SALON_INDEX_HMAC_KEY_FILE=/etc/salon/secrets/prod/index-hmac.key   # …/secrets/staging/index-hmac.key
SALON_TMDB=0                                                 # 1 from step E3 on; both the same
SALON_TMDB_TOKEN_FILE=/etc/salon/secrets/prod/tmdb.token     # …/secrets/staging/tmdb.token
#                                                              staging.env only: SALON_QA_SINK=1
```
- **Each instance allowlists only its own channel's two origins.** A staging page can't call the production API, and the other way round.
- **The companion refuses to start** when one that it reads is missing or wrong, and names it. Since `CMP-03a` these are also `SALON_INDEX_DIR`, `SALON_INDEX_DISK_BUDGET_MB` and `SALON_INDEX_HMAC_KEY_FILE`. It makes the index folder itself, inside the unit's `StateDirectory`; the key must have 32 bytes or more, as step E2 makes it. It doesn't read `SALON_STATE_DIR` and `SALON_QA_SINK`.
- **`SALON_TMDB`** (`CMP-06`): absent, empty or 0, the film database is off, and the name of its key's file isn't read either. With 1, **a missing key doesn't stop the companion**: it warns at each start, and `/api/v1/health` has `tmdbKey`: `present`, `missing` (a blank file too), or `refused` once TMDB has said no to it, until it takes it or the companion starts again. **With 0 at a start, all that came from TMDB is deleted:** its answers in `/var/lib/salon/<instance>/tmdb`, and the index files that hold some. With 1 and the key missing nothing is asked, and nothing deleted but what is too old. **A release whose About has no notice of TMDB asks nothing either,** whatever the key; `pnpm build` looks for it, and the log says so at the start.
- The variable names are proposals. The tech lead finalises them (ADR-0016). **No secret is ever passed as an environment variable:** only the *path* to a key file.

**Node runtime** (CTO C-6, step E1): from the **NodeSource apt repository**, pinned to the major named in the tech-stack document (`NODE_MAJOR` in `infra/local.env`, 26 today), with an apt pin at priority 600 so Debian's own `nodejs` never wins. Debian 13's `nodejs` is the 20.x line, which upstream stopped supporting in April 2026. Within one major, the native-addon ABI is stable, so unattended patch updates are safe. A major upgrade is a planned change. Node is **not** installed before v0.2; E1 installed 26.15.1 on 2026-12-21.

### 3.6 Optional services (Later)

| Service | Where | Design | Infra impact |
|---|---|---|---|
| **Sync API + SQLite** (`SRV-09`) | A module **inside the production companion process** | DB at `/var/lib/salon/prod/sync/sync.sqlite` (WAL mode). A nightly `salon-sqlite-backup.timer` (02:45) writes an application-consistent copy with SQLite's online backup (`VACUUM INTO`) to `/var/lib/salon/prod/backup/` and keeps 7. The 03:15 `vzdump` then contains a clean copy. **No credentials** before ADR-0025's row 6. *(Part 1 of ADR-0025, accepted, replaces the two copies: the folder is left out of the `vzdump`, and one sealed copy a week goes to the laptop.)* | `MemoryMax` reviewed in ADR-0011; an off-box copy becomes necessary (§6.1) |
| **Nightly catalogue cache** (`PERF-06`/`SRV-07`, needs the **vault**) | Inside the production companion, **triggered by a systemd timer** | `salon-catalogue.timer` (`OnCalendar=*-*-* 04:30`, `RandomizedDelaySec=20m`, `Persistent=true`) runs `curl -fsS -X POST http://127.0.0.1:8787/internal/v1/catalogue/refresh`. Caddy never forwards `/internal/*` (it isn't under `/api/`), and the companion accepts it only from `127.0.0.1` **without** `X-Forwarded-For`. One account at a time, with the outbound guard. Output in `/var/lib/salon/prod/catalogue/`, with a 1 GB budget. | Root disk grown to 8 GB (`pct resize 110 rootfs 8G`, online) |
| **Vault key** (Q5 = yes, OD-37; part 1 of [ADR-0025](adr/0025-salon-anywhere.md), accepted: it is the library's key and comes with the library, `SYNC-01`) | `/etc/salon/secrets/prod/library.key`, 0600 `salon-prod`; staging has another | **Excluded from `vzdump`** (`--exclude-path`), as architecture §5.6 asks. The printed recovery sheet has it, from ADR-0025's row 5 on. Until then a lost key means a new library, filled again by the devices. | Backup job gains an exclude |
| **Relay** (`SRV-02/04/05`, then `SRV-03`) | **CT 111 `salon-media`** | `salon-relay.service` (a Node session manager running ffmpeg child processes) on `<salon-media-address>:8790`. It accepts only CT 110 (guest firewall + nftables) **and** a shared bearer token (`/etc/salon/secrets/relay-token` in both CTs). HLS segments go to a size-limited tmpfs at `/run/salon-relay`. At most 2 sessions in total and 1 per account (`SRV-05`). The unit has `KillMode=control-group`, so stopping it kills every ffmpeg. The iPhone reaches it at `/relay/*` through Caddy (same origin). | New CT (§8.3); one Caddy route; limits in §6.5 |
| **APK distribution** (`SRV-13`) | Caddy route `/downloads/*` on production | Static files `salon-android-<version>.apk` plus `.sha256`, uploaded by `deploy` (§5.3) | None |
| **LG Developer Mode keep-alive** (`SRV-14`) | A systemd timer in CT 110, user `salon-webos` | §5.4 | Node webOS CLI under `/opt/webos-cli`; outbound to the LG TV on `tcp/9922` |
| **EPG service, image proxy** (`SRV-08`, `PERF-08`) | Companion modules | Caches under `/var/lib/salon/prod/`, each with a disk budget; the outbound guard applies | Disk budget |

### 3.7 Infrastructure as code: the `infra/` folder (built 2026-12-07, INF-1)
Everything the server needs, apart from secrets and household-specific values, lives in the repo. Real values go in **`infra/local.env`**, which is git-ignored and kept only on the laptop. It's **parsed, never sourced**: only known keys are accepted, and a value may contain only letters, digits and `. _ / : -` (`infra/lib/env.sh`).

```
infra/
├── README.md                      how to render and run a step; the step order
├── .gitignore                     local.env, out/, transcripts/
├── local.env.example              PVE_HOST, CTID=110, CT_IP, LAN_CIDR, GW, CT_MEM=1536, CT_CORES=2,
│                                  SALON_TS_FQDN (filled at step 12), SALON_PROBE, SALON_COMPANION, SALON_TMDB,
│                                  NODE_MAJOR, BUILD_IP (CT 112, optional)
├── lib/env.sh                     loads and validates local.env (CT_IP and GW inside LAN_CIDR, FQDN shape, …)
├── render.sh                      renders ct/, proxmox/, tailscale/ into out/; packs out/bundle.tgz (deterministic)
├── bin/
│   ├── infra-push.sh              THE way a step reaches pve1 (§8.1)
│   ├── build-box.sh               runs a heavy command of a work tree on CT 112 (§1.8)
│   ├── check-from-laptop.sh       read-only checks from the laptop (origins, headers, blocked ports, deploy login)
│   └── review-transcript.sh       makes the redacted copy of a raw transcript (the only one to quote)
├── runbook/
│   ├── lib.sh                     helpers prepended to every step: say, ok, warn, fail, stop, check, put_file, …
│   ├── 01-preflight.sh … 12b-finish.sh   one script per step (§8.2)
│   ├── v0.2/E1-node.sh, E2-companion.sh   the v0.2 extension (§8.5)
│   ├── v0.2/E3a-tmdb-backup.sh, E3b-tmdb.sh   the place of the film database's key (§8.5)
│   ├── v0.2/M1-tmdb-share.sh     a read-only measure, sent by bin/tmdb-share.sh (CMP-06)
│   └── build/B1-build-ct.sh       CT 112 (§8.4)
├── proxmox/
│   ├── lxc-110.conf.reference     expected `pct config 110` (§1.2)
│   └── firewall/{host,cluster,110,112}.fw    §4.8
├── tailscale/policy.hujson.example       §4.4
├── ct/salon/                      mirrors the CT's filesystem
│   ├── etc/caddy/Caddyfile
│   ├── etc/nftables.conf
│   ├── etc/systemd/system/nftables.service.d/salon.conf
│   ├── etc/systemd/journald.conf.d/salon.conf
│   ├── etc/apt/apt.conf.d/52salon-unattended-upgrades
│   ├── etc/needrestart/conf.d/salon.conf
│   ├── etc/ssh/sshd_config.d/10-salon.conf
│   ├── etc/systemd/system/salon-healthcheck.{service,timer}
│   ├── etc/systemd/system/salon-companion@.service                 v0.2
│   ├── etc/systemd/system/salon-companion@{prod,staging}.service.d/limits.conf   v0.2
│   ├── etc/salon/{prod,staging}.env                                 v0.2
│   ├── etc/sudoers.d/salon-deploy                                   v0.2
│   ├── srv/salon/web/releases/bootstrap/{index.html,version.json}
│   ├── srv/salon/probe/index.html                                   placeholder until the real probe is deployed
│   ├── usr/local/bin/{salon-activate,salon-healthcheck}
│   └── usr/local/sbin/salon-tmdb-key                                v0.2 (E3)
├── ct/salon-build/                CT 112: etc/ssh/sshd_config.d/10-salon-build.conf, usr/local/bin/salon-build-run
├── transcripts/                   step transcripts, raw/ and reviewed: git-ignored, kept on the laptop (OD-12)
└── out/                           rendered files and the bundle (git-ignored, rebuilt on every push)
```
**Rendering** (`infra/render.sh`; there is no `.tmpl` suffix, every file under `ct/`, `proxmox/` and `tailscale/` is rendered):
- `@@NAME@@` is replaced by a value from `local.env` or a derived one: `PROD_SITES`, `STAGING_SITES` (the Caddy site addresses), `PROD_HOSTS`, `STAGING_HOSTS`, `PROD_ORIGINS`, `STAGING_ORIGINS` (the allowlists of §4.2), `LAN_PREFIX`. **A token left over is an error.**
- Lines starting with `#@probe ` are switched on by `SALON_PROBE=1` (Step A). Lines starting with `#@companion ` are switched on by `SALON_COMPANION=1` (v0.2).
- The deploy user's `authorized_keys` line is built from `~/.ssh/salon_deploy.pub` with its `from=` restriction (§5.2).

**Built in INF-2** (2026-12-08): `scripts/deploy.sh` on the laptop (build check → upload → `salon-activate --channel …` → smoke test from outside, §5.2), and the tests of `salon-activate` against a local tree (`tools/salon-activate.test.ts`, run by `pnpm verify`; `SALON_ROOT` makes that possible). `salon-rollback` and `salon-releases` from the first draft are now `salon-activate --rollback` and `--list`.

`.gitignore` at the repo root covers `*.jks`, `*.p12`, `*.keystore`, `*.pass` and `*.key`, the laptop's `/out/`, the decoded G0a reports (`docs/09-gate0-results/raw/`) and the step transcripts (`infra/transcripts/`, OD-12). It re-includes the companion env templates (`!infra/ct/salon/etc/salon/*.env`): they hold only `@@placeholders@@` and non-secret settings, and a fresh clone needs them for the v0.2 bundle (step E2). The repository is public (OD-12), so `SEC-08`'s repository mode (`pnpm sec08:repo`, in `pnpm verify`, the pre-push hook and CI) scans every tracked file, `infra/` included, for private and tailnet addresses, private networks narrower than their whole range, tailnet names that aren't placeholders, home-folder paths and e-mail addresses. The household's values live only in `infra/local.env`.

### 3.8 Secrets

| Secret | Where | Owner and mode | In `vzdump`? | Rotation and loss |
|---|---|---|---|---|
| Index HMAC keys (v0.2), one per instance | `/etc/salon/secrets/{prod,staging}/index-hmac.key` | root:salon-`<instance>` 0640, in a 0750 directory | Yes (low value) | New key = new `indexId`s; devices rebuild their indexes. Harmless. Created only if missing (E2). |
| **TMDB's key** (`CMP-06`), the same for both instances | `/etc/salon/secrets/{prod,staging}/tmdb.token` | root:salon-`<instance>` 0640 | **No** (excluded, step E3a), nor what comes from TMDB | Only the owner types it, with `salon-tmdb-key` (§8.1). A new one: the same command again. Lost, as after a restore: E3a, E3b, then the command; TMDB's account settings show it again (UNVERIFIED). Taken away: `salon-tmdb-key --remove`, which also deletes all that came from TMDB. **Once shown anywhere, it is replaced at TMDB.** |
| Tailscale node state | `/var/lib/tailscale/` | root 0600 | Yes, so a restore keeps the same node and name | If compromised: remove the node in the admin console and re-run step 12 |
| SSH host keys | `/etc/ssh/ssh_host_*` | root | Yes | Regenerate, then update `known_hosts` on the laptop |
| **Deploy key** (private) | Laptop `~/.ssh/salon_deploy` | Owner, 0600. A passphrase plus `ssh-agent` is recommended, **and required** before the library's first weekly copy, for the hypervisor's key too (OD-37). | No | Replace `authorized_keys` in the CT (re-run step 8 with the new public key). **Whoever holds this key can ship JavaScript to every device**, so treat it like a password. |
| **Launcher signing keystore** (`DIST-07`, v0.1) | Laptop `~/.config/salon/keys/salon-release.p12` plus `keystore.pass` | Owner, 0600 | **Never on the server, never in CI** | **Cannot be rotated** for sideloaded apps. Losing it means uninstalling and losing the app's data. **Two offline copies are mandatory** (OD-02 D-2, §5.3). |
| QA account (OD-02 D-8) | Laptop `~/.config/salon/qa-account.env`, 0600 | Owner and the QA agent | Never on the server | Used on **staging origins only** (§3.9). Never in the repo, a transcript or a chat. |
| Relay token (Later) | `/etc/salon/secrets/relay-token` in CT 110 and CT 111 | root:service-group 0640 | Yes | Rotate on both sides, then restart both services |
| The library's key (Later, `SYNC-01`; ADR-0025 §4) | `/etc/salon/secrets/prod/library.key` | salon-prod 0600 | **No** (excluded); the printed sheet has it | Loss = a new library, filled by the devices, and the accounts sent again |
| webOS Developer Mode SSH key (Later) | `/var/lib/salon-webos/.ssh/` (written by `ares-novacom --getkey`) | salon-webos 0600 | Yes | Re-run `--getkey` with the passphrase shown on the TV |
| **Provider credentials** | **Nowhere on disk.** None on the server at all in Step A and v0.1. From v0.2, process memory only: a handoff for ≤ 10 min, an index build for its duration (OD-02 D-10). | — | — | — |

**Rules:**
- Secrets never appear in the repository, unit files, the Caddyfile, environment variables, command lines (where `ps` can see them), logs or step transcripts.
- Key files are written with `umask 077`, then the group is granted read access explicitly.
- systemd `LoadCredential=` would be nicer than group-readable files. It's **UNVERIFIED** inside an unprivileged CT, so it's an optional improvement after a test (§9).
- The probe and QA beacons carry redacted reports only: **never credentials or the provider host** (the probe contract). `review-transcript.sh` and `SEC-08` look for leaks.

### 3.9 Staging channel
(new 2026-12-07, CTO B-1, C-11, C-12; OD-02 D-4 and D-8)

**Design in one line:** staging is a second **origin** on the same CT: a second Caddy site on port 8080 with the same names, and from v0.2 a second companion instance. **No new IP, no new tailnet node, no new CT.** A separate staging CT would isolate better but costs an IP, a tailnet node and a second runbook run, which isn't worth it for one household.

| | **Production** | **Staging** |
|---|---|---|
| Origins | `http://<salon-address>`, `http://salon` (aliases: the full tailnet name, the tailnet IP) | `http://<salon-address>:8080`, `http://salon:8080` (the same aliases on `:8080`) |
| Caddy site | `:80`, root `/srv/salon/web/current` | `:8080`, root `/srv/salon/web/staging` |
| Shared | the same headers, CSP, `household_only` check, access log and `/r/<buildId>/` release assets | the same |
| Extras | Step A only: `/probe/` and its beacon `/probe/r` | the QA beacon `/qa/r` (below) |
| `/api/*`, Step A and v0.1 | 404 (static only) | 404 (static only) |
| `/api/*`, from v0.2 (502 while the channel's companion has no release yet) | `salon-companion@prod`, `127.0.0.1:8787` | `salon-companion@staging`, `127.0.0.1:8788` |
| Companion user, state, settings | `salon-prod`, `/var/lib/salon/prod`, `/etc/salon/prod.env` | `salon-staging`, `/var/lib/salon/staging`, `/etc/salon/staging.env` |
| QA sink (`GZ-02`) | **Never** | `SALON_QA_SINK=1`, in `staging.env` only |
| Memory (v0.2) | ADR-0011 table (production row) | ADR-0011 table (staging row); QA account only |
| Release links | `web/current`, `companion/current` | `web/staging`, `companion/staging` |
| Builds accepted | `version.json` `mode: "production"` only, and only a `buildId` that has been live on staging | any build, including `mode: "test"` (ADR-0009 §4) |
| Credentials | the household's accounts | **the QA account only** (OD-02 D-8) |

**Deploy, promote, roll back** (details in §5.2):
- `salon-activate --channel staging <buildId>` takes an upload from `.incoming/<buildId>/` (or a release already on disk) and points `staging` at it. Each `buildId` that goes live on staging is recorded in `.channels/staging.history`.
- **Promote** = `salon-activate --channel prod <buildId>`. It points production at a `buildId` **staging has already shown**. Nothing is rebuilt or uploaded: the files are the same bytes staging served. It refuses an ID that isn't in `staging.history` and any build whose `version.json` says `mode: "test"`.
- `salon-activate --channel staging|prod --rollback` goes back to that channel's previous `buildId`. The other channel is never touched.
- The v0.2 exit criterion "a deliberately broken companion build on staging is reverted automatically" (delivery plan §5, exit criterion 2) is met by `salon-activate`: the staging companion is restarted, `/api/v1/health` on the staging site must report the new `buildId` within 20 s, otherwise staging is switched back. Production keeps running throughout.

**Four origins in every allowlist** (§4.2). Each companion instance allowlists only its own channel's two origins.

**Network:** `tcp/8080` is open exactly where `tcp/80` is: `110.fw` (from the LAN), nftables (`eth0` from the LAN, and `tailscale0`) and the tailnet grant. The policy tests check that 8787 and 8788 are **denied** from the tailnet (§4.4).

**QA beacon (staging only, stopgap until the v0.2 QA sink).** ADR-0010 asks OPS and QA to confirm a Caddy-only beacon if QA needs device reports from staging before v0.2. Recommended, and built:
- `GET http://<staging-origin>/qa/r?dev=&run=&seq=&of=&d=<base64url ≤ 1500 chars>`, the same contract as the probe beacon
- Caddy answers `204` with no body and writes one JSON line per request to `/var/log/caddy/qa-report.log` (0644, 10 MiB × 5)
- reports never contain credentials or the provider host
- **production never has a QA sink or a QA beacon.** The probe beacon `/probe/r` on production exists in Step A only and is removed (`SALON_PROBE=0`, delivery plan `GZ-09`) before the first production deploy. Since OD-08 the probe is no longer used, so this no longer waits for the go/no-go or the 8-day iPhone storage check (G0-3).
- **Confirmed by QA** (delivery plan §9.3, OD-06): the path `/qa/r` and the query names above. The v0.2 QA sink in the staging companion replaces it; then `/qa/r` is removed.

**Isolation rule: staging never receives household credentials.** Only the QA account is used on staging origins (OD-02 D-8; delivery plan §9.4, §9.8). How that holds:
- Staging origins are separate origins, so their browser storage (accounts, library) is separate from production's on the same device.
- From v0.2 the staging companion is a separate process, user, state directory and HMAC key, with a smaller index budget and memory cap. It can't read production's files.
- Nothing technical stops a person from typing a household password into a staging page. The rule is a working agreement: staging URLs are given only to QA and the team, never bookmarked on the household's devices, and the QA account file stays on the laptop. A visible marker helps: `FND-07` adds a Staging badge when the app runs on a `:8080` origin (delivery plan §9.3); its UX spec is still open (delivery plan §14 item 5).

**What staging can still affect:** CPU (both channels share 2 cores, and `cpuunits` is per CT) and disk (one shared releases folder, separate index budgets). Memory can't spill over: each instance has its own `MemoryMax`.

---

## 4. Network and access

### 4.1 Access paths

| Who | Path | URL |
|---|---|---|
| LG TV, CHiQ TV (LAN) | Plain HTTP on the LAN → guest firewall → nftables → Caddy | `http://<salon-address>/` |
| iPhone (home and away), laptop | Tailscale (WireGuard) → `tailscale0` → nftables → Caddy | `http://salon/` (MagicDNS short name, OD-07) |
| QA and the team (staging) | The same paths, port 8080 | `http://<salon-address>:8080/`, `http://salon:8080/` |
| Laptop (app deploy) | SSH as `deploy`, on the LAN or the tailnet | `ssh salon` (or `ssh salon-ts`) |
| Orchestrator (infra steps) | `infra/bin/infra-push.sh` → the owner's existing root SSH to pve1 → `pct exec 110` for CT steps | — (§8.1) |
| Owner (administration) | SSH to pve1 (as today), then `pct enter 110` | — |
| Internet | **Nothing.** No port forwarding, no IPv6 "permit access", no Tailscale Funnel, no public DNS name. | — |

### 4.2 Canonical origins and the `Host` allowlist
(amended 2026-12-07: four origins, CTO C-10, C-11; 2026-12-08: the tailnet origin is the short name, OD-07)
- **Exactly four origins** (§1.4): two for production on port 80 (**no port in the URL**) and two for staging on port 8080.
- **Aliases** (OD-07): the allowlist also accepts the full tailnet name and, when `SALON_TS_IP` is set, the tailnet IPv4, on both ports. They exist for tools and as the fallback for a device whose MagicDNS fails; they are never advertised.
- The values appear in three places, all rendered from `infra/local.env` by `render.sh`, so they can't drift:
  1. Caddy's site addresses (`@@PROD_SITES@@`, `@@STAGING_SITES@@`). They are the `Host` allowlist: any other `Host` gets **421** from the `:80` and `:8080` catch-all sites (the DNS-rebinding defence).
  2. From v0.2, each companion instance's `SALON_ALLOWED_HOSTS` and `SALON_APP_ORIGINS` (`@@PROD_HOSTS@@`/`@@PROD_ORIGINS@@` in `prod.env`, the staging pair in `staging.env`). Each instance checks `Host` and `Origin` again, against **its own channel only**.
  3. From v0.2, `/api/v1/capabilities.appOrigins`, which the companion reads from `SALON_APP_ORIGINS`.
- Before step 12 the tailnet name isn't known: `SALON_TS_FQDN` is empty and the sites serve the LAN origins only. Step 12 fills it in (and optionally `SALON_TS_IP`) and re-runs step 7; `render.sh` derives the short name `salon` from it.

### 4.3 Tailscale inside the container
- **Install** from Tailscale's own apt repository for `trixie`, with a `signed-by=` keyring (step 12).
- **Join:**
  ```
  tailscale up --hostname=salon --advertise-tags=tag:salon --accept-dns=false --timeout=15m
  ```
  This prints a login URL and waits up to 15 minutes. **The owner opens it** on the laptop and approves it (A3). There's no auth key to handle. The orchestrator runs this step in the background and reads the link from the raw transcript (§8.1).
- **Why a tag:** a tagged node has **no key expiry** by default, so the server never silently drops off after 180 days. The node also belongs to the tailnet, not to a person, and the policy can treat it as a destination only.
- **`--accept-dns=false`:** Proxmox writes `/etc/resolv.conf` in the CT at every start. The server never needs to resolve tailnet names, because it never initiates connections to tailnet peers.
- **Not used:**
  - `--ssh` (Tailscale SSH): OpenSSH is enough
  - `--advertise-routes`. Since [OD-32](decisions-log.md) the node offers a way out to the internet (`--advertise-exit-node`, step 12c, §4.10): not used, to be undone (OD-33)
  - `--shields-up`: that would block the iPhone
  - Funnel, Serve and `tailscale cert`
- **Name check (step 12):** the node's DNS name must be exactly `salon.<tailnet>.ts.net.`. If it's `salon-1…`, another device already has the name: **STOP**, rename or remove that device in the admin console, then re-run. The iPhone's origin depends on the name.
- **Netfilter:** leave tailscaled's default `--netfilter-mode`. It creates its own tables, and **ours never flushes the whole ruleset** (§4.9). Step 12 checks that our table survives tailscaled's start. If the two ever conflict (UNVERIFIED), use `--netfilter-mode=off`: our table already allows what's needed on `tailscale0`, plus its own anti-spoofing.
- **Updates** come through apt and unattended-upgrades. Don't also turn on `tailscale set --auto-update`: use one update path, not two.

### 4.4 Tailnet policy (the owner edits it in the admin console; A3)
(amended 2026-12-07: `tcp:8080` for staging; tests deny 8787 and 8788)

A draft in the current "grants" syntax: `infra/tailscale/policy.hujson.example`. **The owner merges it with the existing policy before step 12; don't paste it over the top.** The admin console validates it on save and runs the `tests`. UNVERIFIED: `autogroup:self` as a grant destination. If the editor rejects it, keep the owner's existing device-to-device rule unchanged.

```jsonc
{
  // Only tailnet admins (the owner) may put this tag on a machine.
  "tagOwners": {
    "tag:salon": ["autogroup:admin"]
  },

  "grants": [
    // KEEP the owner's existing rule between their own devices. Example:
    { "src": ["autogroup:member"], "dst": ["autogroup:self"], "ip": ["*"] },

    // Household devices -> Salon: production (80) and staging (8080). 443 only so nftables
    // can send an instant TCP reset to HTTPS-first attempts (nothing listens there, §3.1).
    { "src": ["autogroup:member"], "dst": ["tag:salon"], "ip": ["tcp:80", "tcp:8080", "tcp:443"] },

    // The owner -> deploy over SSH.
    { "src": ["autogroup:admin"], "dst": ["tag:salon"], "ip": ["tcp:22"] }

    // No grant to autogroup:internet: the way out through home (§4.10) isn't used (OD-33).

    // Deliberately absent: any grant with tag:salon as the SOURCE.
    // A compromised server can't reach the laptop or the iPhone over the tailnet.
  ],

  "tests": [
    {
      "src": "owner@example.com",
      "accept": ["tag:salon:80", "tag:salon:8080", "tag:salon:443", "tag:salon:22"],
      "deny":   ["tag:salon:8787", "tag:salon:8788"]
    }
  ]
}
```
- `owner@example.com` is a placeholder: the owner puts their own login in the test when merging.
- In a single-user tailnet, `autogroup:member` is just the owner's devices, which is the requirement: "only owner devices reach it". If other people join the tailnet later, they also get ports 80 and 8080. That's fine for household members. For anyone else, replace `autogroup:member` with a group.
- Check also:
  - **MagicDNS** is on (Admin → DNS). It's the default for new tailnets.
  - If **device approval** is on, approve the new machine during step 12.
  - Leave the **HTTPS certificates** setting alone (§4.6).

### 4.5 Nothing public: FRITZ!Box checklist (the owner checks when convenient; menu names are UNVERIFIED for the installed FRITZ!OS)
- [ ] The DHCP pool doesn't include `<salon-address>` to `<salon-build-address>` (A1; the preflight already found them free, OD-05).
- [ ] No port sharing (port forwarding) to `<salon-address>`, `<salon-media-address>` or `<salon-build-address>`.
- [ ] No IPv6 "permit access" or exposed host for these devices.
- [ ] "Permit independent port sharing" (UPnP or PCP) is **off** for these devices. Tailscale works fine with NAT traversal; we don't want it opening router ports.
- [ ] Guests use the **guest Wi-Fi**, which is isolated from the LAN (architecture §10.2 Q2). This closes most LAN-side attacks on the server.
- [ ] Optional, and the owner's call: the BIOS of the M920q set to power on after a power loss, so the app comes back by itself (Q13).

### 4.6 HTTPS through Tailscale certificates: not used (ADR-0018)
How it would work: enable "HTTPS certificates" in the tailnet's DNS settings. Then either set `TS_PERMIT_CERT_UID=caddy` in `/etc/default/tailscaled` and give Caddy a `salon.<tailnet>.ts.net` site on 443 (Caddy can obtain the certificate from tailscaled), or run `tailscale cert` and point Caddy at the files.

**Why we don't do it:**
1. **Mixed content.** An `https://` page can't call the provider's `http://` API or load its `http://` streams. Images get upgraded or blocked. The app would break unless every API call and stream were proxied through the M920q. That's `SRV-12`, parked (ADR-0009, ADR-0013).
2. **It's a new origin.** `https://salon…` has storage separate from `http://salon…`, so the iPhone would lose its accounts and library.
3. **The name becomes public.** Certificates are written to public Certificate Transparency logs, which reveals the tailnet name.
4. **There's nothing to gain now.** The tailnet already encrypts the iPhone's traffic end to end, and a secure context isn't needed (ADR-0013).

A costed HTTPS mode is recorded as deferred in ADR-0018. Revisit only through that ADR, together with `SRV-12`.

### 4.7 Firewall layers

| Layer | Where it's enforced | Sees | Rules | Survives a compromised CT? |
|---|---|---|---|---|
| **L0 Router** | FRITZ!Box | Internet ↔ LAN | No forwarding, no IPv6 exposure (§4.5) | Yes |
| **L1 Proxmox guest firewall** | pve1, on CT 110's veth (`firewall=1`) | LAN ↔ CT. Tailnet traffic appears here only as WireGuard UDP. | In: `80`, `8080`, `22` and ICMP from the LAN; `udp/41641`; `443` rejected. Out: DNS to the router only; **pve1 and the router's other services blocked**. | **Yes.** This is why it exists. |
| **L2 nftables in the CT** | CT 110 | Every interface, **including `tailscale0`** | §4.9 | No (defence in depth) |
| **L3 Tailnet policy** | Tailscale coordination | Tailnet peers | §4.4 | Yes |
| **L4 Application** | Caddy `remote_ip` + `Host` (both sites); from v0.2, each companion instance's address, `Host`, `Origin` and rate-limit guards, and the outbound (SSRF) guard | HTTP | ADR-0010 §3 | No |

### 4.8 Proxmox firewall configuration (A2)
(amended 2026-12-07: `tcp/8080`; written with `cp`; dead man's switch)

**The datacenter switch** has to be on for any guest rules to apply. The host's own rules stay off, so pve1 keeps behaving exactly as today: no default `DROP`, no change to SSH or port 8006. The preflight found no `cluster.fw` and the firewall disabled (OD-05), so there's no existing setup to merge with.

```ini
# /etc/pve/nodes/<node>/host.fw   (written FIRST)
[OPTIONS]
enable: 0
```
```ini
# /etc/pve/firewall/cluster.fw  (written LAST)
[OPTIONS]
enable: 1
```
```ini
# /etc/pve/firewall/110.fw: CT 110 "salon" (infra/proxmox/firewall/110.fw, rendered)
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: ACCEPT
macfilter: 1
ndp: 1
log_level_in: nolog

[RULES]
IN ACCEPT -source <lan-subnet> -p tcp -dport 80 -log nolog # Salon production site (LAN)
IN ACCEPT -source <lan-subnet> -p tcp -dport 8080 -log nolog # Salon staging site (LAN)
IN REJECT -source <lan-subnet> -p tcp -dport 443 -log nolog # instant failure for any HTTPS-first attempt
IN ACCEPT -source <lan-subnet> -p tcp -dport 22 -log nolog # deploy over SSH (LAN)
IN ACCEPT -source <lan-subnet> -p icmp -log nolog # ping from the LAN
IN ACCEPT -p udp -dport 41641 -log nolog # Tailscale WireGuard, direct connections
OUT ACCEPT -dest <router-address> -p udp -dport 53 -log nolog # DNS via the FRITZ!Box
OUT ACCEPT -dest <router-address> -p tcp -dport 53 -log nolog # DNS via the FRITZ!Box (TCP)
OUT DROP -dest <router-address> -log nolog # router admin, TR-064, etc.
OUT DROP -dest <pve1-address> -log nolog # the hypervisor: never reachable from the app CT
```
- **Order matters:** first match wins.
- **Established traffic** (replies) is always allowed.
- **IPv6:** `ndp: 1` keeps neighbour discovery and router advertisements working for SLAAC. No IPv6 service rule exists, so inbound IPv6 is dropped by policy.
- **Other LAN destinations stay reachable from the CT on purpose.** Tailscale's direct paths to the laptop and iPhone at home need them, and so will a Later keep-alive to the LG TV on `tcp/9922`.
- **The comment lines** at the top of the files in `infra/` start with `#`. UNVERIFIED that `pve-firewall` accepts them in every section; step 10 runs `pve-firewall compile` and stops on any error.
- **UNVERIFIED:** that guest `OUT` rules also filter guest-to-host traffic on PVE 9.3 with the iptables backend (GI-4). Step 10 tests it from inside the CT and **STOPs** if pve1's port 8006 or the router's port 80 is reachable. The fallback is the same blocks as nftables output rules in the CT (defence in depth only), noted as a weaker guarantee.

**How step 10 writes the files** (`/etc/pve` is the cluster filesystem, which doesn't take `chmod` or `chown`, so plain `cp`):
1. STOP if any of the three files already exists and differs from ours.
2. `host.fw` first (host firewall explicitly off), then `110.fw`.
3. **Arm a dead man's switch:** a transient systemd timer (`systemd-run --unit=salon-fw-deadman --on-active=10min …`) that writes `enable: 0` to `cluster.fw` after 10 minutes.
4. `cluster.fw` last (datacenter on), `pve-firewall compile`, wait 20 s, then the checks.
5. **Step 10b** has to run within 10 minutes over a **new** SSH connection. Reaching pve1 at all proves host SSH is unaffected; 10b then disarms the timer. If anything had locked the orchestrator out, the firewall switches itself off.

```ini
# /etc/pve/firewall/111.fw: CT 111 salon-media (Later; not in infra/ yet)
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: ACCEPT
ndp: 1

[RULES]
IN ACCEPT -source <salon-address> -p tcp -dport 8790 -log nolog # relay: only the app CT
IN ACCEPT -source <lan-subnet> -p tcp -dport 22 -log nolog # deploy (LAN)
OUT ACCEPT -dest <router-address> -p udp -dport 53 -log nolog
OUT ACCEPT -dest <router-address> -p tcp -dport 53 -log nolog
OUT DROP -dest <lan-subnet> -log nolog # no LAN access at all (replies are still allowed)
```
`112.fw` (CT 112, OD-18; `infra/proxmox/firewall/112.fw`): like 111, but with `IN` limited to `tcp/22` and ping from the LAN. Outbound to the internet is needed (Debian, NodeSource, npm, Playwright). Because it runs code from npm, it also drops every private range, link-local, multicast, broadcast and IPv6, and sets `dhcp: 0` and `ndp: 0` (pve-firewall accepts both before a guest's rules otherwise) and `ipfilter: 1`.

**Not used:** the `nftables: 1` backend (`proxmox-firewall`). It's opt-in, every guest has to restart after switching it, and it can't `REJECT` guest traffic. Stay on the default backend.

**Rollback (any time):** set `enable: 0` in `cluster.fw` (`printf '[OPTIONS]\nenable: 0\n' > /etc/pve/firewall/cluster.fw`), or click Datacenter → Firewall → Options. In an emergency, from the console, `pve-firewall stop`. **Stop CT 112 first** (`pct stop 112`): both ways also remove its isolation.

### 4.9 nftables inside the CT
(amended 2026-12-07: `tcp/8080`)

**Debian's defaults are dangerous here.** Debian's `/etc/nftables.conf` starts with `flush ruleset`, and `nftables.service` runs `nft flush ruleset` when it stops. Either one would **wipe Tailscale's own tables**. We replace both (step 6).

```
#!/usr/sbin/nft -f
# /etc/nftables.conf: Salon (infra/ct/salon/etc/nftables.conf, rendered)
# NEVER add "flush ruleset": it would delete Tailscale's tables. Only our own table is replaced.
table inet salon
delete table inet salon

table inet salon {
	set lan4 {
		type ipv4_addr
		flags interval
		elements = { <lan-subnet> }
	}

	chain input {
		type filter hook input priority filter; policy drop;

		ct state established,related accept
		ct state invalid drop
		iif "lo" accept

		# Anti-spoofing: tailnet source addresses are only valid on tailscale0.
		iifname != "tailscale0" ip saddr 100.64.0.0/10 drop
		iifname != "tailscale0" ip6 saddr fd7a:115c:a1e0::/48 drop

		meta l4proto { icmp, ipv6-icmp } accept

		# Web: production (80) and staging (8080), from the LAN (IPv4) and the tailnet only.
		iifname "eth0" ip saddr @lan4 tcp dport { 80, 8080 } accept
		iifname "tailscale0" tcp dport { 80, 8080 } accept

		# Make any HTTPS-first attempt fail instantly instead of timing out.
		iifname "eth0" ip saddr @lan4 tcp dport 443 reject with tcp reset
		iifname "tailscale0" tcp dport 443 reject with tcp reset

		# Deploy over SSH: LAN, and tailnet admins (the tailnet policy restricts who).
		iifname "eth0" ip saddr @lan4 tcp dport 22 accept
		iifname "tailscale0" tcp dport 22 accept

		# Tailscale WireGuard (direct connections).
		iifname "eth0" udp dport 41641 accept

		# Everything else is dropped, including the companion ports 8787 (production) and
		# 8788 (staging) from v0.2, which listen on 127.0.0.1 only anyway.
	}

	# The way out through home (step 12c, docs/06 §4.10): a device of the tailnet that chose this node
	# as its exit node reaches the internet over IPv4, and nothing at home.
	set notPublic4 {
		type ipv4_addr
		flags interval
		elements = { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/3 }
	}

	chain prerouting {
		type filter hook prerouting priority filter; policy accept;

		# No way out over IPv6: say so at once, so that a device takes IPv4 without waiting.
		iifname "tailscale0" ip6 daddr != fd7a:115c:a1e0::/48 reject with icmpv6 admin-prohibited
	}

	chain forward {
		type filter hook forward priority filter; policy drop;

		iifname "eth0" oifname "tailscale0" ct state established,related accept
		iifname "tailscale0" oifname "eth0" ip daddr @notPublic4 reject with icmp admin-prohibited
		iifname "tailscale0" oifname "eth0" ip daddr @lan4 reject with icmp admin-prohibited
		iifname "tailscale0" oifname "eth0" meta nfproto ipv4 accept
	}

	# No output chain: egress is limited by the Proxmox guest firewall (§4.8) and, from v0.2,
	# the companion's outbound guard.
}
```
```ini
# /etc/systemd/system/nftables.service.d/salon.conf
[Service]
ExecStop=
ExecStop=-/usr/sbin/nft delete table inet salon
```
- The `-` prefix lets `nftables.service` stop cleanly even if our table is already gone.
- Several base chains on the same hook all have to accept a packet, so tailscaled's chains and ours combine safely.
- `ct state` relies on `nf_conntrack`, which the host already loads (the Proxmox firewall uses it).
- The rendered file passed `nft -c` locally (2026-12-07). Step 6 checks it again with `nft -c` inside the CT before loading it.

---

### 4.10 The way out through home (OD-32): not used
**Not used since [OD-33](decisions-log.md) (2026-12-26).** Step 12c ran on CT 110 on 2026-12-26, but the exit node was never approved in the admin console, so no device can take it. The next server window that the owner opens undoes it ("Undo" below). The text stays as the record of what is on the server until then.

Some provider accounts answer only from the home's internet connection. A household device that is away can take CT 110 as its Tailscale **exit node**: all its traffic, Salon's calls and streams included, then leaves from home. Salon itself doesn't change, and keeps its address, so the device keeps its accounts and library.

- **Server:** step 12c (`infra/runbook/12c-exit-node.sh`): `tailscale set --advertise-exit-node`, IPv4 forwarding (`/etc/sysctl.d/90-salon-exit.conf`) and the `prerouting` and `forward` chains of §4.9. No package, no new container.
- **Owner, in the admin console:** a grant from `autogroup:member` to `autogroup:internet`, no longer in the draft of §4.4, then Machines → `salon` → Edit route settings → **Use as exit node**. **On the device:** the Tailscale app → Exit node → `salon`; back to None at home.
- **No private address at home is reached through it:** the tailnet's grant covers public addresses only, and the `forward` chain refuses the home network and every private range. The router's own public address stays reachable, as from any connection at home. A LAN device can't use the CT as a router either.
- **IPv4 only.** IPv6 is refused at once, so a device falls back to IPv4. With IPv6 forwarding on, the kernel would ignore the router's announcements, and Tailscale could lose its direct IPv6 paths.
- **Limits:** a stream away from home uses the home's **upload**. When no direct path is found, Tailscale relays through its own servers, which can be too slow for video (`tailscale status` says "relay"). One stream per account still holds.
- **Undo:** `tailscale set --advertise-exit-node=false`, delete the sysctl file, `sysctl -w net.ipv4.ip_forward=0`. The `prerouting` and `forward` chains of §4.9 may stay: with forwarding off, nothing passes through them. If it came back on, `forward` would let a device of the tailnet out to the internet again. In the console, remove the grant to `autogroup:internet` if it was added.
- **UNVERIFIED** until the owner's test: a video through it on mobile data, and which accounts it opens.

## 5. Delivery pipelines

### 5.1 Overview
(amended 2026-12-07: channels, GitHub Actions for the launcher, OD-02 D-3)

```mermaid
flowchart LR
  subgraph GH["GitHub (public repo salon)"]
    CI["Actions: checks, web build,<br/>unsigned launcher APK"]
  end
  subgraph Laptop["Laptop (no sudo, no IDE)"]
    SRC["Monorepo (git)"] --> WB["Web build (+ companion from v0.2)<br/>Node in user space"]
    SIGN["zipalign + apksigner<br/>keystore stays here"]
    ADB["adb install"]
    PUSH["infra/bin/infra-push.sh<br/>(infra steps only)"]
  end
  subgraph CT110["CT 110 salon"]
    INC[".incoming/"] --> ACT["salon-activate --channel staging<br/>(companion → health → web → health)"]
    ACT --> STG["staging :8080"]
    STG -->|"promote: same buildId"| PRD["production :80"]
  end
  SRC -->|"git push"| CI
  CI -->|"gh run download"| SIGN --> ADB --> CHIQ["CHiQ TV"]
  WB -->|"rsync as deploy"| INC
  PUSH -.->|"root SSH to pve1, approved windows"| CT110
```

**Prerequisites on the laptop (user space, no sudo):**
- Node for builds: present (26.14, OD-05). The version and install method come from the tech-stack document.
- `git` and `gh` (logged in with the `repo` and `workflow` scopes, OD-05). The repository is the public GitHub repo `salon` (OD-12, which replaced OD-02 D-3's private repo; the history before it is in the private `salon-archive`); the local folder keeps its old path.
- `rsync` and `ssh` (present on Linux Mint; check with `rsync --version`)
- `adb` (present)
- **For the launcher only:** a JDK (none yet, OD-05; installing `openjdk-21-jdk-headless` needs the owner's approval, §1.8), then `apksigner` and `zipalign` from the Android build-tools in user space (`sdkmanager "build-tools;<ver>"`; the tech lead pins the version).
- Later, for the packaged LG app: `@webos-tools/cli` installed with `npm --prefix ~/.local`.

### 5.2 Web app and companion: build, deploy, promote, roll back
(amended 2026-12-07: channels and promote, CTO B-1; `buildId` in UTC, C-5; gzip only, C-2; `salon-activate` replaces activate/rollback/releases)

**Commands:**
- `laptop$ scripts/deploy.sh --channel staging` builds, checks, uploads and activates on staging, then runs the smoke test from the laptop (INF-2). Target: under 2 minutes, with the static site **never** unavailable and, from v0.2, the API unavailable for about 1–2 s (PRD §5.5 allows ≤ 5 s). Options (amended 2026-12-08, INF-2): `--no-build` deploys `dist/` as it is (still checked); `--test-build` builds in test mode (staging only); `--build-id <id>` puts a release already on the server back on staging (no build, no upload); `--dry-run` prints the plan and connects to nothing; `--env FILE` (default `infra/local.env`); `--web-only` leaves the companion part out. **The companion part (amended 2026-12-21, CMP-01):** `dist/companion/` goes to `.incoming/<buildId>/companion/` when `salon-companion@staging.service` is installed (E2); until then every deploy is web only, and the script says so. The smoke test of a release with a companion part also asks `/api/v1/health` for the `buildId` and `/api/v1/capabilities` for a 200. `SALON_SSH=salon-ts` deploys over the tailnet alias. The script logs in only as `deploy` (it checks `id -un` first) and prints origins as `LAN` / `tailnet`, never by address.
- `laptop$ ssh salon salon-activate --channel prod <buildId>` **promotes**: production takes a `buildId` staging has shown. Nothing is built or uploaded. `scripts/deploy.sh --channel prod --build-id <buildId>` does the same with checks around it: it refuses a dirty working tree, reads `salon-activate --list` to refuse an ID that isn't `[proven on staging]` or is a `[test build]` before it switches anything (`salon-activate` checks both again), and ends with the smoke test on the production origins.
- `laptop$ ssh salon salon-activate --channel prod --rollback` (or `--channel staging --rollback`).
- `laptop$ ssh salon salon-activate --list` shows every release and what each channel serves.

```mermaid
sequenceDiagram
  autonumber
  participant L as Laptop (deploy.sh)
  participant S as CT 110 (deploy user, salon-activate)
  participant C as salon-companion@staging (v0.2)
  participant K as Caddy staging site (:8080)
  L->>L: build → dist/web (index.html, version.json, r/… assets + .gz) [+ dist/companion with server.mjs and its two workers from v0.2]
  L->>L: checks: size budgets, SEC-08 content-free scan, version.json.buildId == BUILD_ID, mode production|test
  L->>S: rsync -a dist/web/ → .incoming/BUILD_ID/web/ [and dist/companion/ → .incoming/BUILD_ID/companion/]
  L->>S: ssh salon salon-activate --channel staging BUILD_ID
  S->>S: validate the ID and the upload, then mv into web/releases/ID [and companion/releases/ID] (atomic rename)
  opt the release has a companion part (v0.2)
    S->>S: switch companion/staging → releases/ID (atomic)
    S->>C: sudo systemctl restart salon-companion@staging
    S->>K: GET /api/v1/health (Host: LAN:8080) until buildId == ID (≤ 20 s)
    alt companion unhealthy
      S->>S: switch companion/staging back, restart, exit 1 (web untouched)
    end
  end
  S->>S: switch web/staging → releases/ID (atomic)
  S->>K: GET /version.json (Host: LAN:8080) → buildId == ID? (≤ 5 s)
  alt mismatch
    S->>S: switch both back, restart the companion, exit 1
  end
  S->>S: record staging.previous, staging.log, staging.history; prune (keep the 5 newest + anything referenced)
  L->>L: smoke test from outside: both staging origins return the new buildId
  Note over L,S: Later, after QA on staging: ssh salon salon-activate --channel prod ID (same steps on :80 / @prod, no upload, no build)
```

**Guarantees and rules:**
- **The atomic switch** is one rename, never `ln -sfn` straight onto the live link:
  ```
  ln -sfn "releases/$ID" /srv/salon/web/.staging.new && mv -Tf /srv/salon/web/.staging.new /srv/salon/web/staging
  ```
- **The server is deployed first, then the web app** (expand, then contract). A channel's companion must keep serving that channel's previous web release correctly. `/api/v1` is versioned, and a breaking change needs `/api/v2` alongside it (architecture §5.7). A web-only release keeps the channel's current companion.
- **Old chunks never 404.** Assets live under `/r/<buildId>/`, shared by both channels, and the last 5 releases (plus anything a channel or a `.previous` points at) stay on disk (ADR-0009).
- **Upload then activate.** A half-finished upload is never visible, because it sits in `.incoming/` until the rename. **Uploads go to staging only**; `--channel prod` refuses anything in `.incoming/`.
- **Promote rules** (§3.9): production takes only a `buildId` listed in `.channels/staging.history`, and only if its `version.json` says `"mode": "production"`. Test-mode builds (with QA hooks) run on staging only (ADR-0009 §4).
- **The `buildId` is sortable and strict:** `YYYYMMDD-HHMM-<sha>`, the build time **in UTC** plus the 7–12 character git short hash, for example `20261207-1830-1a2b3c4` (CTO C-5, ADR-0009). The SemVer version stays in `version.json`. `salon-activate` refuses anything that doesn't match `^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$`, and a `buildId` is never reused.
- **gzip only** (CTO C-2): the build writes `.gz` siblings, never `.br`.
- **Nothing needs root.** `deploy` owns the release trees, `.incoming/`, `.channels/` and `/srv/salon/probe/`. **In Step A and v0.1 it has no sudo rule at all.** From v0.2 it gets exactly one (installed by step E2):
  ```
  # /etc/sudoers.d/salon-deploy   (0440, checked with visudo -cf)
  deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart salon-companion@prod.service, /usr/bin/systemctl restart salon-companion@staging.service
  ```
- **The scripts in the CT** (`/usr/local/bin/salon-*`) are owned by root, so `deploy` can't change them. They change only through the infra path (`infra-push.sh` → pve1 → `pct push`), which is reviewed and needs an owner-approved window.
- **The first deploy** finds the `bootstrap` placeholder on both channels. It becomes `staging.previous`, so even the first rollback has somewhere to go.
- **Standing approval:** app deploys by `deploy` (staging, promote, rollback) need no per-deploy approval (OD-02 D-16).

**Rollback (US-62 AC3, ≤ 1 min):**
- `ssh salon salon-activate --channel prod --rollback` switches production back to `.channels/prod.previous` (companion first, then web, with the same health checks). Staging is untouched.
- Going to an older retained release: promote it again by `buildId` (it's in `staging.history`).
- If the laptop is unavailable: `pve1# pct exec 110 -- runuser -u deploy -- salon-activate --channel prod --rollback`.

**The G0a probe page (Step A)** isn't a release. `deploy` copies it straight into place, and Caddy serves it at `/probe/` on the production site:
```
laptop$ rsync -a --delete --exclude '*.mjs' --exclude '*.md' tools/gate0-probe/ salon:/srv/salon/probe/
laptop$ curl -sI http://<salon-address>/probe/ | grep -i content-security-policy        # the probe CSP
laptop$ scp 'salon:/var/log/caddy/probe-report*' out/probe/                              # fetch the beacon reports, rotated .gz files too
laptop$ node tools/gate0-probe/decode-reports.mjs out/probe/probe-report*
```
Only the runtime files are deployed (`index.html`, `probe.css`, `probe.js`, `probe-worker.js`, `vendor/`); `decode-reports.mjs`, `dev-serve.mjs` and the `README.md` stay on the laptop (delivery plan `GZ-07`, probe README). The self-test that step 7 sends (`dev=salon-selftest`) is in the same log; the decoder skips it. `out/` is git-ignored; the decoded reports go to `docs/09-gate0-results/raw/` (also git-ignored) and are committed only after a second agent's leak review.

**SSH settings on the laptop** (deploy over the LAN at home, or the tailnet):
```
# ~/.ssh/config
Host salon
    HostName <salon-address>
    User deploy
    IdentityFile ~/.ssh/salon_deploy
    IdentitiesOnly yes
Host salon-ts
    HostName salon.<tailnet>.ts.net
    User deploy
    IdentityFile ~/.ssh/salon_deploy
    IdentitiesOnly yes
```
The key is made once on the laptop, before step 8: `ssh-keygen -t ed25519 -f ~/.ssh/salon_deploy -C salon-deploy` (a passphrase is recommended). `render.sh` turns the public key into the `authorized_keys` line, which limits it to the LAN and tailnet ranges and disables forwarding:
```
from="<lan-subnet>,100.64.0.0/10,fd7a:115c:a1e0::/48",no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA… salon-deploy
```
```
# /etc/ssh/sshd_config.d/10-salon.conf
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers deploy
AllowTcpForwarding no
AllowAgentForwarding no
X11Forwarding no
```
Step 8 prints the CT's host key fingerprint, and `check-from-laptop.sh` records it on first connect (`accept-new`).

### 5.3 Android TV: the WebView launcher (`DIST-07`, v0.1) and the native APK (`DIST-01`, Later)
(amended 2026-12-07: built in GitHub Actions, signed on the laptop, OD-02 D-2 and D-3; CT 112 not needed)

**"Salon staging", the test app** (added 2027-01-01, `INF-4a`; the Android app of ADR-0021 replaces the launcher, and its own "Salon" follows the rest of this section with `INF-4b`):
```
laptop$ gh workflow run android.yml --ref main         # a merge that touches only the web starts no run
laptop$ scripts/android-app.sh key                     # once: the test app's key
laptop$ scripts/android-app.sh fetch <run id>          # salon-staging-unsigned, from a green run on main only
laptop$ scripts/android-app.sh sign out/apk/salon-staging-unsigned.apk
laptop$ scripts/android-app.sh install                 # on the only device that adb sees
```
- **Its key isn't the household's.** It is made on the laptop, in `~/.local/share/salon-signing/` (0600, never in the repository, CI or the server), and has no second copy: if it is lost, the test app is deleted and installed again, and what it held is lost with it.
- **The owner's word** is needed to make the key, and for each installation.
- The script refuses another app than `household.salon.app.staging`, a debuggable build, an app that another key signed, and its own output as what to sign. `sign` removes the signed app of before first, so a refusal leaves none to install. It prints no password and no serial number or address of a device.
- The owner's first evening with it on the phone: [checklist-phone-app](qa/checklist-phone-app.md); on the TV: [checklist-tv-app](qa/checklist-tv-app.md).
- The tools and their versions: [toolchain-lock](toolchain-lock.md), "Tools from outside npm".

**Build** (in GitHub Actions, never on the laptop and never on the server):
1. A workflow in the `salon` repository (public since OD-12) builds the launcher with the Gradle wrapper (`./gradlew --no-daemon assembleRelease`). There's **no `signingConfig`** in Gradle and **no signing secret in CI**, so the output is `app-release-unsigned.apk`. The workflow uploads it as an artifact, with its SHA-256.
2. `laptop$ gh run download <run-id> -n launcher-apk -D out/apk/` fetches it. The artifact and job names are the tech lead's; these are examples.

**Signing (on the laptop only):**
```
laptop$ zipalign -p -f 4 out/apk/app-release-unsigned.apk out/apk/app-aligned.apk
laptop$ apksigner sign --ks ~/.config/salon/keys/salon-release.p12 --ks-key-alias salon \
          --ks-pass file:$HOME/.config/salon/keys/keystore.pass \
          --out out/apk/salon-launcher-<version>.apk out/apk/app-aligned.apk
laptop$ apksigner verify --verbose --print-certs out/apk/salon-launcher-<version>.apk
laptop$ sha256sum out/apk/salon-launcher-<version>.apk > out/apk/salon-launcher-<version>.apk.sha256
```
`zipalign` runs **before** `apksigner`. Aligning afterwards would invalidate the signature.

**The keystore (created once, when the launcher is first built):**
```
laptop$ install -d -m 0700 ~/.config/salon/keys
laptop$ (umask 077; head -c 32 /dev/urandom | base64 > ~/.config/salon/keys/keystore.pass)
laptop$ keytool -genkeypair -v -storetype PKCS12 \
          -keystore ~/.config/salon/keys/salon-release.p12 -alias salon \
          -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Salon" \
          -storepass:file ~/.config/salon/keys/keystore.pass
```
- **No personal data** in the certificate subject. PKCS12 uses the store password for the key too.
- **Back it up now**, before the first install: copy `salon-release.p12` and `keystore.pass` to **two** offline places, for example a password manager attachment and an encrypted USB stick (OD-02 D-2; where exactly is owner question §10.3).
- Losing it means every future update needs an uninstall, which deletes the app's data on the TV. Only `LIB-08` export/import or Later sync would save the library.
- It never goes into the repo, CI, the server or a backup on the M920q.

**Install on the CHiQ** (`adb` already works from the laptop):
```
laptop$ adb connect <chiq-ip>:5555          # or the pairing port, exactly as already used today
laptop$ adb -s <chiq-ip>:5555 install -r out/apk/salon-launcher-<version>.apk
laptop$ adb -s <chiq-ip>:5555 shell monkey -p <android-package> -c android.intent.category.LEANBACK_LAUNCHER 1
```
- **The launcher holds no app code and no address.** It asks for the Salon address once (ADR-0009), so a new web release never needs a new APK. For G0b and QA it gets the staging address (`http://<salon-address>:8080/`); at `REL-07` it's switched to production by clearing its storage (`adb -s <chiq-ip>:5555 shell pm clear <android-package>`, which also deletes the staging origin's QA data) and entering `http://<salon-address>/`.
- **Cleartext is allowed for every host** (`<base-config cleartextTrafficPermitted="true">`), because the provider's API, stream hosts and posters are plain HTTP. The launcher keeps the page on the stored origin in code, not in the network security config (ADR-0009).
- **`-r` keeps the app's data.** It fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` if the signature differs. Don't "fix" that by uninstalling without exporting first.
- **`versionCode` only ever increases.** To roll back, rebuild the older commit with a **new, higher** `versionCode` (roll forward). `adb install -r -d` (downgrade) may be refused for release builds (UNVERIFIED), so don't rely on it.
- **Later (`SRV-13`):** signed APKs and their `.sha256` can also be uploaded to `/srv/salon/downloads/`, so the TV or a phone can fetch them.

### 5.4 LG webOS TV
**v0.1: the browser, no Developer Mode** (`DIST-06`):
- Open `http://<salon-address>/` in the LG web browser.
- Bookmark it and pin it to the Home launcher if the browser offers that (UNVERIFIED, G0-1).
- Nothing on the server is specific to webOS.

**Later (or earlier, if the LG browser fails the go criteria, OD-02 D-9): the packaged `.ipk`** (`DIST-02`). The owner does steps 1–3; the laptop does the rest.
1. Create a free account on LG's webOS TV developer site (the owner's own login; never stored by us).
2. On the TV:
   - LG Content Store → install **Developer Mode** → sign in → **Dev Mode Status: ON**. The TV reboots.
   - Back in the app, turn **Key Server: ON**, and note the TV's IP address and the **6-character passphrase** shown on screen.
3. Reserve the TV's IP address on the FRITZ!Box (§1.4).
4. On the laptop, install the CLI. LG's current CLI is **`@webos-tools/cli`**; the older TV-only CLI was discontinued in March 2024.
   ```
   laptop$ npm install -g --prefix ~/.local @webos-tools/cli
   laptop$ ares-config --profile tv
   laptop$ ares-setup-device        # interactive: add "lgtv", host <lg-ip>, port 9922, user prisoner
   laptop$ ares-novacom --device lgtv --getkey     # enter the passphrase shown on the TV
   ```
5. Package, install and launch:
   ```
   laptop$ ares-package dist/webos -o out/ipk
   laptop$ ares-install --device lgtv out/ipk/<webos-app-id>_<version>_all.ipk
   laptop$ ares-launch --device lgtv <webos-app-id>
   ```

**Keeping Developer Mode alive** (`SRV-14`, with the packaged app):
- **Facts:**
  - A session lasts **1000 h** (about 41 days). It can be extended only **before** it expires, and only while the TV is on and connected.
  - When it expires and the TV reboots, Developer Mode turns off and **the sideloaded apps are uninstalled**, together with their data.
  - Ten reboots without a network also turn it off.
- **Strategy:**
  1. **Automated (primary).** A `salon-webos-extend.timer` in CT 110 runs as `salon-webos` **every evening at 20:30 and 21:30**, when the TV is likely on.
     - If the last *successful* extension was more than 7 days ago, it runs `ares-launch --device lgtv com.palmdts.devmode -p "extend=true"`. That replaced the old `ares-extend-dev` in CLI v3, according to an answer on LG's developer forum. **UNVERIFIED**: the exact parameter syntax and whether it really resets the timer. Test it in the spike and compare "Remain Session" on the TV before and after.
     - It records the result in `/var/lib/salon-webos/last-extend`.
     - When the TV is off, the attempt simply fails and is retried the next evening.
  2. **Watchdog.** If there has been no successful extension for **21 days**, the health check logs an error, and `/api/v1/health` shows `webosDevModeWarning`, so the Diagnostics screen can tell the owner. With Q17, it could also send a push notification.
  3. **Manual fallback.** Open the Developer Mode app on the TV and press **EXTEND**. It takes 10 seconds, and the watchdog says when.
  4. **Last resort only:** the community `ResetDevModeSession` web endpoint. It's undocumented and reported unreliable, and it needs a session token read from the TV.
  5. **If it lapses anyway:** re-enable Developer Mode, reinstall the `.ipk` (5 minutes), then restore the library through export/import or Later sync.
- **Infra needs:**
  - Node and the CLI in CT 110 under `/opt/webos-cli` (so it needs the v0.2 Node, or its own)
  - the TV's SSH key in `salon-webos`'s home (§3.8)
  - outbound `tcp/9922` to `<lg-ip>`, already allowed by §4.8

### 5.5 iPhone (`DIST-03`, US-17)
1. Install **Tailscale** from the App Store and sign in to the owner's tailnet. Allow the VPN configuration when iOS asks.
2. In the Tailscale app, turn on **VPN On Demand**, so the tailnet is always up at home and away and the origin always resolves (OD-02 D-15). Without Tailscale running, the name doesn't resolve and the app can't open. Help explains this.
3. In **Safari**, open `http://salon/`. Type the `http://` and the trailing `/` explicitly the first time, or Safari searches for the word (OD-07).
4. Tap **Share → Add to Home Screen**, then always open Salon from that icon. It has its own storage, separate from Safari's (US-17 AC4).

**Checks** (part of G0-3, plus infra check GI-2 in §9):
- The page loads over plain HTTP and isn't forced to HTTPS (a single-label name; port 443 is rejected instantly anyway). **UNVERIFIED** until V9.
- The icon opens full screen.
- The data is still there 8 days later.

**Fallback** if Safari can't resolve or open `http://salon/`: use the node's tailnet IPv4 address as the origin, `http://100.x.y.z/`. It's stable while the node exists. It's already in the `Host` allowlist once `SALON_TS_IP` is set (OD-07). Choose before the household stores data on the iPhone: changing the origin later means moving the data (export/import).

### 5.6 Device setup notes (`DIST-06`, given to the owner after the bootstrap)

| Device | Address | Setup | Updates |
|---|---|---|---|
| LG TV (v0.1) | `http://<salon-address>/` | Browser → address → bookmark/pin | Automatic: reload offered on Home |
| CHiQ TV (v0.1) | `http://<salon-address>/`, entered once in the launcher | The `DIST-07` launcher (§5.3) | Automatic for the app; a new APK only if the launcher itself changes |
| iPhone | `http://salon/` | §5.5 | Automatic |
| Laptop | `http://salon/` (the same origin at home and away) | Bookmark | Automatic |
| **Staging** (QA and the team only) | `:8080` on the same two names | Never on the household's devices; QA account only (§3.9) | Each staging deploy |
| Native APK (Later) | Server address entered once in Settings | §5.3 | New APK |
| LG `.ipk` (Later, or per D-9) | Server address entered once in Settings | §5.4 | New `.ipk` |

---

## 6. Operations

### 6.1 Backups
(amended 2026-12-07: same-disk risk from OD-05)

**What has value:**
- **Step A, v0.1 and v0.2:** almost nothing on the server. Accounts and libraries live on the devices (D8), indexes can be rebuilt, and the releases are in the repo and CI. **The real recovery plan is `infra/` plus the repo.**
- **Later:** the sync database, and the vault if Q5 allows it.

| Item | Decision |
|---|---|
| Job | **"Salon daily"**: **03:15 every day**, CT 110 (CT 111 added Later, because its config is worth keeping even though it holds no state), `mode snapshot` (ZFS, no downtime), `compress zstd`. Created by step 11, which also takes a first backup. |
| Target | Storage `local` (`/var/lib/vz`). It accepts the `backup` content type (step 1 checks it). |
| **Risk (OD-05)** | `local` is **on the same disk** as the CT and Proxmox itself. These backups protect against mistakes (a bad change, a deleted CT), **not against a disk failure**. Accepted for now because nothing irreplaceable lives on the server. **An external target (USB disk or NAS) is a Later item**, needed before sync exists (owner question §10.3). |
| Retention | `keep-daily=7,keep-weekly=4,keep-monthly=3`. About 14 archives of about 250 MB each, under 4 GB in total. |
| Not backed up | TMDB's key, `/var/lib/salon/*/tmdb` and `/var/lib/salon/*/index` (`CMP-06`), by one `--exclude-path` each on the job, whether step 11 creates it or E3a finds an older one, and on the archive that step 11 makes by hand. The one list is `BACKUP_LEFT_OUT` in `infra/runbook/lib.sh`: a monthly copy would keep TMDB's facts past their six months, and all three can be typed or made again. **A restored container has none of them:** the devices' indexes are built again when they ask, and E3 is run again (§8.5). Later: the vault key |
| Before risky changes | `pct snapshot 110 pre-<change>-<date>`; delete it after a week (`pct delsnapshot`). A snapshot has everything, TMDB's key too, so the week is a rule since E3. Step 12b leaves the snapshot `bootstrap-done`, from before any key. |
| Later consistency | A nightly SQLite online backup at 02:45 (§3.6), so every `vzdump` contains a clean copy |
| **Off-box copy** (Later) | Either the owner's USB disk added as a second Proxmox storage with a weekly job, or a weekly pull to the laptop (`scp` of the newest `vzdump-lxc-110-*.tar.zst`). A Proxmox Backup Server is overkill for one household. |
| Notifications | Backup jobs report failures through Proxmox's notification system. Its default target mails root@pam, which reaches nobody unless the owner set an address. Optional: the owner adds an email or webhook target (Datacenter → Notifications). |

**Quarterly restore test**, on a throwaway ID with **no network**, so the IP and MAC can't clash (an owner-approved window, through `infra-push.sh` like any other host step):
```
pve1# pct restore 199 /var/lib/vz/dump/vzdump-lxc-110-<newest>.tar.zst --storage local-zfs --unique 1
pve1# pct set 199 --delete net0 && pct set 199 --onboot 0 --protection 0 --hostname salon-restoretest
pve1# pct start 199 && pct exec 199 -- ls /srv/salon/web/current/ /srv/salon/web/staging/ /etc/caddy/Caddyfile
pve1# pct stop 199 && pct destroy 199
```

### 6.2 Updates

| What | How | When | Who |
|---|---|---|---|
| Debian packages in the CTs | `unattended-upgrades` with origins Debian, Debian-Security and the stable updates | Daily (`apt-daily-upgrade.timer`, about 06:00 ± 1 h) | Automatic |
| Caddy, Tailscale and, from v0.2, NodeSource (vendor repos) | The same unattended run, matched by repository host (`site=`) in `52salon-unattended-upgrades`. UNVERIFIED that each vendor repository matches; steps 7 and 12 (and E1) print the dry run so it's checked once. The NodeSource repo stays on one major. | Daily | Automatic |
| Restarting services after library or binary updates | `needrestart` in automatic mode (`$nrconf{restart} = 'a'; $nrconf{kernelhints} = 0;`). Package scripts restart Caddy and tailscaled themselves; from v0.2, needrestart restarts the companion instances when Node changes. | With each update | Automatic (from v0.2, about 1–2 s of API downtime) |
| Reboots | **Never automatic** inside the CTs. There's no kernel inside a CT. | — | — |
| **Proxmox host** | `apt update && apt full-upgrade` (**never** `apt upgrade` on Proxmox). Read the changelog first. Reboot only for a new kernel; CTs restart by themselves (`onboot`). | **Monthly**, in a quiet window | **The owner**, or the orchestrator with explicit approval each time (owner question §10.3) |
| Proxmox / Debian major versions | Separate planned projects. For the CTs, **rebuild from the runbook on the new template** rather than `dist-upgrade` in place (cattle, not pets). | Rarely | Owner plus the team |
| Node major, Caddy major | A planned change: bump `NODE_MAJOR`, test on staging, promote | When the tech lead decides | Team |
| iPhone Tailscale app | App Store automatic updates | — | Automatic |

```
// /etc/apt/apt.conf.d/52salon-unattended-upgrades
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";

Unattended-Upgrade::Origins-Pattern {
        "origin=Debian,codename=${distro_codename},label=Debian";
        "origin=Debian,codename=${distro_codename}-security,label=Debian-Security";
        "origin=Debian,codename=${distro_codename}-updates";
        // Vendor repositories, matched by host name. UNVERIFIED that every vendor's Release
        // file suits "site=": check the "Allowed origins" and candidate list printed by
        // `unattended-upgrade --dry-run --debug` after steps 7 and 12a (and E1 in v0.2).
        "site=dl.cloudsmith.io";      // Caddy (the only Cloudsmith repository configured)
        "site=pkgs.tailscale.com";    // Tailscale
        "site=deb.nodesource.com";    // Node, v0.2 only; one major (docs/06 §3.5)
};

Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::SyslogEnable "true";
```

### 6.3 Health checks and monitoring
**Layers:**
1. **Self-healing.**
   - Caddy and tailscaled restart through their package units; from v0.2, `Restart=on-failure` on the companion instances.
   - `onboot: 1` on the CTs.
   - The health check doesn't restart anything itself, so it can't make things worse.
2. **`salon-healthcheck.timer`** (every 5 minutes, starting 2 minutes after boot) runs `/usr/local/bin/salon-healthcheck` as a oneshot unit:

   | Check | Pass | Release |
   |---|---|---|
   | `GET http://127.0.0.1/version.json` with `Host: <salon-address>` (production) | 200 and valid JSON with a `buildId` | Step A |
   | `GET http://127.0.0.1:8080/version.json` with `Host: <salon-address>:8080` (staging) | the same | Step A |
   | Root disk use | < 80 % (warning), < 90 % (error) | Step A |
   | `tailscale status --json` → `BackendState` | `Running` (once Tailscale is installed) | Step A |
   | `GET /api/v1/health` through each site, with that site's `Host` header (the companion refuses unknown hosts) | 200, for each instance that is enabled **and** has a release | v0.2 |
   | Each instance's `MemoryCurrent` against its `MemoryMax` (`systemctl show`) | < 90 % (warning) | v0.2 |
   | `/var/lib/salon` size | < 900 MB (warning; the env files hold the real budgets) | v0.2 |
   | Days since the last Developer Mode extension | < 21 | Later |

   A failure is logged as `salon-health: <check> failed: …` at priority `err`, and the unit is marked failed, so it shows in `systemctl --failed`.
3. **Human view.**
   - `http://<salon-address>/version.json` (production) and `:8080/version.json` (staging) in any browser. From v0.2, `/api/v1/health` too (PRD §5.10).
   - The app's Diagnostics screen shows the companion's status (v0.2).
   - Proxmox shows the CT's resource graphs.
4. **Push notifications** (optional, Later, Q17). Failures are logged but nobody is told (CTO m-16, accepted). A failed health check could send a message through a channel the owner picks. Nothing leaves the house unless the owner decides it should.

**Cheat sheet:**

| Question | Command |
|---|---|
| Is everything up? | `pve1# pct exec 110 -- systemctl --failed` · `… systemctl status caddy tailscaled 'salon-companion@*'` |
| Recent problems | `pve1# pct exec 110 -- journalctl -p warning -S -24h` |
| Companion log (v0.2) | `… journalctl -u salon-companion@prod -S -1h -o cat` (or `@staging`) |
| Static access log | `… journalctl -u caddy -S -1h -o cat \| jq -c '{ts,status:.status,host:.request.host,uri:.request.uri,ip:.request.remote_ip}'` |
| Probe and QA reports | `scp 'salon:/var/log/caddy/probe-report*' out/probe/` (§5.2, rotated `.gz` files included); `qa-report*` likewise |
| Health history | `… journalctl -t salon-health -S -7d` |
| Which release is live? | `ssh salon salon-activate --list` · `curl -s http://<salon-address>/version.json` · `curl -s http://<salon-address>:8080/version.json` |
| Tailnet status | `pve1# pct exec 110 -- tailscale status` |
| Resources | `pve1# pct status 110 --verbose` · `pct exec 110 -- systemd-cgtop -1` |
| Backups | `pve1# pvesm list local --content backup` |

### 6.4 Logs
```ini
# /etc/systemd/journald.conf.d/salon.conf
[Journal]
Storage=persistent
SystemMaxUse=200M
MaxRetentionSec=7day
```
- **Sources:**
  - Caddy: JSON access log for **static files only**, with **no query strings and no request headers** (§3.4), both sites in one journal (the `host` field tells them apart). Requests that fail inside Caddy (a 502 while a companion restarts) are logged by its default logger, with the same rule: no headers, no query string, and `/api` paths cut after the module's name
  - from v0.2, each companion instance: JSON lines with **route templates**, never raw paths, bodies or query strings (ADR-0010 §4)
  - tailscaled, sshd, apt, the health check
- **The one exception: the beacon logs.** `/var/log/caddy/probe-report.log` (production, Step A only) and `/var/log/caddy/qa-report.log` (staging) keep the beacon's query string, because the query **is** the report. The contract says a report never contains credentials or the provider host; it carries device facts and test results, base64url-encoded, at most 1500 characters per request. The files are 0644 (so `deploy` can fetch them), outside the journal, rotated at 10 MiB and kept 5 deep. **Before the first production deploy** (`GZ-09`; OD-08), `SALON_PROBE=0` and a re-run of step 7 remove the route, and the orchestrator deletes `probe-report.log*` in the same window.
- **Never logged anywhere:** credentials, full stream URLs, handoff envelopes, poll tokens (`X-Poll-Token` is in a request header, and request headers aren't logged), device tokens (Later). QA checks the logs and the disk under US-05 AC6.
- **Step transcripts** (`infra/transcripts/`) stay on the laptop and are git-ignored, raw and reviewed alike: since OD-12 none is committed (the reviewed copies of Step A are in the private `salon-archive` repository). A transcript is quoted only from the copy made by `review-transcript.sh` (tailnet names, tailnet addresses, global IPv6 addresses, MACs, node keys and login links redacted; it refuses files that look like they contain credentials or provider API paths), and never a line with a LAN address or a home folder (§8.1).
- The pve1 host logs are left as they are.

### 6.5 Resource limits (the relay must never starve Proxmox)
(amended 2026-12-07: CT 110 per the ADR-0011 table, CTO C-1, M-2)

| CT | `cores` | `cpulimit` | `cpuunits` (default 100) | `memory` / `swap` | Disk | Service-level limits |
|---|---|---|---|---|---|---|
| 110 `salon` | **ADR-0011 table** (2) | — (`cores` is the cap) | **200** | **ADR-0011 table** (1536) / 0 | 4 GB (8 GB Later) | Companion instances (v0.2): `MemoryMax` and V8 heap **per the ADR-0011 table**, set in the drop-ins of §3.5; `TasksMax=64` each |
| 111 `salon-media` (Later) | 4 | **2** | **50** | 2048 / 0 | 8 GB | relay: `CPUQuota=180%`, `MemoryMax=1536M` (includes the tmpfs), `TasksMax=256`, `Nice=5`; tmpfs segments `size=768M`; **at most 2 sessions** |
| 112 `salon-build` (OD-18, §1.8) | 6 | — (`cores` is the cap) | **50** | 16384 / 0 | 40 GB | `salon-build-run`: 2 commands at once, 40 min each |
| **Worst case with 110 and 111** | — | **≤ 4 of 8 threads** | | **≤ 3.5 GB of 31 GB** | ≤ 12 GB of about 456 GB free | |

- **Host headroom.** At least 4 threads and about 27 GB of RAM stay free for Proxmox, the ZFS ARC (which shrinks under pressure) and anything the owner adds later. CT 112 changes that while agents work: with 110 and 112 busy, about 13 GB stay free and the threads are shared by weight. Before CT 111 is created, lower CT 112 or stop it while the relay runs.
- **Weights decide under contention.** The app (200) beats a relay (50). A TV browsing while the relay transcodes still feels instant.
- **Swap 0 everywhere.** An out-of-memory condition stays inside one CT's cgroup (and, in CT 110, inside one companion instance's cgroup) and is handled by `Restart=` there. It never pushes the host into swap.
- The iGPU isn't shared with anything else on the host, so there's nothing to arbitrate.

### 6.6 Disaster recovery

| # | Scenario | Detection | Recovery | RTO | Data lost |
|---|---|---|---|---|---|
| D1 | Bad app release on production | `salon-activate` health checks, the smoke test, or a household report | `ssh salon salon-activate --channel prod --rollback` | ≤ 1 min | None |
| D2 | Companion crash loop (v0.2) | `systemctl --failed`, the health check, "Search is limited" in the app | Read the journal → roll the channel back → fix forward | Minutes | None (memory only) |
| D3 | A bad package or infra change in the CT | The health check; the app down | `pct rollback 110 <snapshot>` (after `--protection 0`), or restore last night's `vzdump` | 10 min | Nothing meaningful before Later sync |
| D4 | CT deleted or corrupted | The app down | `pct restore 110 <archive> --storage local-zfs` (same IP, same MAC, same Tailscale identity); once TMDB's key is in use, step E3 again (§8.5) | 15 min | As D3; the search indexes, built again |
| D5 | Tailscale node removed or broken | The iPhone can't connect; `tailscale status` | Re-run step 12 (§4.3); rename it back to `salon`; delete the stale node | 10 min | None. **The iPhone's origin survives** if the name is the same. |
| D6 | M920q disk or host failure | Everything down | The owner reinstalls Proxmox VE 9. **The `local` backups are lost with the disk (OD-05)**, so: **rebuild with the runbook** (steps 1–12, about 1 h), then re-upload the newest release to staging and promote it. | Hours | Nothing before Later sync (data lives on the devices). With sync: since the last off-box copy. |
| D7 | Laptop lost or dead | — | Clone the repo from GitHub (`salon`). Restore the keystore from its offline copy. Create a **new** deploy key and re-run step 8 with it. | Hours | Uncommitted work only |
| D8 | Launcher keystore lost | — | A new key, then uninstall and reinstall on the CHiQ. The library comes back through export/import or sync. | 30 min | The launcher's local data, unless exported or synced |
| D9 | LG Developer Mode lapsed (packaged app only) | The app disappeared from the TV | Re-enable Developer Mode, `ares-install`, import the library | 30 min | The `.ipk`'s local data, unless exported or synced |
| D10 | Address conflict on `<salon-address>` | Intermittent failures; a duplicate in the FRITZ!Box list | Find the device in the FRITZ!Box list, fix the DHCP pool, renew its lease | 15 min | None |

**Preconditions for these RTOs:**
- the repo is pushed to the GitHub remote (`salon`, public since OD-12)
- the last 10 build artefacts stay available (CI artifacts or `out/` on the laptop)
- the keystore has two offline copies
- this document and `infra/` are kept up to date

### 6.7 Routine calendar

| When | What | Who |
|---|---|---|
| Daily (automatic) | Unattended upgrades in the CTs; backup at 03:15 with pruning; a health check every 5 minutes; (Later) SQLite backup at 02:45 and Developer Mode extension attempts | Machines |
| Monthly (15 min) | Proxmox host update (§6.2). Check `pvesm status` and that recent backups exist. `journalctl -p warning -S -30d` in CT 110. Look for unknown devices in the Tailscale admin console. | Owner, or the orchestrator with approval |
| Quarterly | Restore test (§6.1). Review the tailnet policy. From v0.2, `systemd-analyze security salon-companion@prod`. Prune old snapshots. | Orchestrator, with approval |
| Yearly | Confirm the keystore copies still open. Plan Node, Debian and Proxmox majors. | Owner plus the team |

---

## 7. Security hardening checklist
Tick every item during the bootstrap (§8; most are checked by the step scripts) and again at the quarterly review.

**Proxmox host (pve1)**
- [ ] Nothing changes on the host except §0.2. No new repositories, packages, kernel options or SSH keys.
- [ ] Host firewall explicitly `enable: 0`. Datacenter firewall `enable: 1`, for guests only. The dead man's switch is disarmed (step 10b).
- [ ] The Proxmox UI and SSH are reachable only on the LAN (unchanged). Recommended, though outside this project: two-factor authentication on the Proxmox UI (owner's choice).
- [ ] Every step that touched pve1 has a reviewed transcript in `infra/transcripts/` on the laptop (git-ignored, OD-12).

**Containers**
- [ ] All unprivileged. `nesting=1` only. No `keyctl`, `fuse`, `mknod` or raw AppArmor overrides. No host bind mounts.
- [ ] Only the devices that are needed: `/dev/net/tun` (110); Later `/dev/dri/renderD128` with `mode=0660` and the `render` GID (111).
- [ ] `swap: 0`; `protection: 1`; resource caps as in §6.5.
- [ ] Root password locked. No root SSH. Administration through `pct exec` / `pct enter` only.
- [ ] Nothing listens except what §3.1 lists for the current release (`ss -tulpn`). Any MTA from the template (postfix or exim) purged.

**Network**
- [ ] Guest firewall on every Salon CT (`firewall=1` on the NIC, `enable: 1` in `<id>.fw`), with the rules from §4.8, **including `tcp/8080`**.
- [ ] nftables in CT 110 from §4.9 (ports 80 and 8080). **No `flush ruleset` anywhere.** The `ExecStop` override is in place.
- [ ] From v0.2, both companion instances listen on `127.0.0.1` only. The Caddy admin API is off.
- [ ] FRITZ!Box checklist §4.5 done; guests on the guest Wi-Fi.
- [ ] Port 443 rejected; no TLS certificates issued for the tailnet name.

**Tailscale**
- [ ] The node is tagged `tag:salon`, its name is exactly `salon`, and key expiry is off (tagged).
- [ ] The policy gives `tcp:80` and `tcp:8080` to members and `tcp:22` to admins, and **no grants from `tag:salon`**. The policy tests pass, including the denials of 8787 and 8788.
- [ ] `--accept-dns=false`; no subnet routes, Tailscale SSH, Serve or Funnel. The exit node is on only since step 12c (§4.10).

**Services**
- [ ] Caddy sends the CSP (`worker-src 'self'`) and the other headers on both sites (§3.4, architecture §7.3), and the probe CSP on `/probe/*`. Unknown `Host` → 421 on both ports. Outside source → 403.
- [ ] Access logs contain no query strings or request headers. Only the two beacon logs keep queries, and they hold no credentials (§6.4).
- [ ] Before the first production deploy (delivery plan `GZ-09`; since OD-08 it no longer waits for the go/no-go or the 8-day iPhone check): `SALON_PROBE=0`, step 7 re-run, `/probe/` gone, `/srv/salon/probe/` and `probe-report.log*` deleted.
- [ ] From v0.2: each instance runs as its own user with the sandboxing from §3.5. `systemd-analyze security salon-companion@prod` scores "OK" or better, or every deviation is documented (2026-12-21: **3.0 "OK"** for both instances, with every line of §3.5 in place). `LimitCORE=0`; no secrets in environment variables; key files 0640 or tighter; `UMask=0077`. **`SALON_QA_SINK` appears only in `staging.env`.**

**Deploy path and supply chain**
- [ ] The deploy key is ed25519, limited with `from=` and no forwarding, ideally with a passphrase. Only `deploy` may log in over SSH.
- [ ] `deploy` has **no sudo rule in v0.1**, and exactly one from v0.2. `/usr/local/bin/salon-*` are owned by root.
- [ ] Production only ever serves a `buildId` that staging has shown, built in production mode.
- [ ] Vendor apt repos use `signed-by=` keyrings. Lockfiles and vulnerability checks in the build (PRD S8). `SEC-08` passes.
- [ ] The launcher keystore is on the laptop only, with two offline copies. No signing secret in GitHub.

**Verification tests (QA, after the bootstrap; `infra/bin/check-from-laptop.sh` does most of them)**
- [ ] From the LAN: `curl -H 'Host: evil.example' http://<salon-address>/` → 421, and the same on `:8080`.
- [ ] `curl http://<salon-address>:8787/` and `:8788/` → connection refused or filtered.
- [ ] From inside CT 110: `curl -m3 -k https://<pve1-address>:8006/` → timeout (the hypervisor is unreachable). Step 10 checks this.
- [ ] From inside CT 110: `curl -m3 http://<router-address>/` → timeout (the router admin is unreachable), while DNS still resolves. Step 10 checks this.
- [ ] From a tailnet device that isn't a member (if one exists): no access.
- [ ] From v0.2, after a handoff and an index build on staging with the QA account: `grep -r` over `/var/lib/salon` and the journal finds no test password (US-05 AC6).

---

## 8. Server bootstrap runbook (Step A)
(rewritten 2026-12-07: scripts in `infra/runbook/`, run only through `infra-push.sh`; OD-02 D-5, D-6; OD-05; CTO C-16, m-13)

### 8.1 How every step runs
**The rules (OD-02 D-6, CTO m-13):**
- **Only through `infra/bin/infra-push.sh`.** No hand-typed commands on pve1 or in the CT. If something has to happen that no script covers, write or fix the script first, review it, then run it.
- **One exception, the owner's own (2026-12-25, `CMP-06`, [ADR-0024](adr/0024-salon-categories.md) §9): `salon-tmdb-key`.** **The owner alone types or removes the film database's key,** as root, by the one command written in the brief of `CMP-06` §5 (`--remove` after it takes the key away). It can't go through `infra-push.sh`, which gives a step no input and keeps a transcript. **The orchestrator's step may ask "accepted, refused or missing", in an approved window:** `E3b` runs the command's `--check`, which sends the key that is there to TMDB and prints one word for each instance (or that TMDB didn't answer), never the key. No agent runs it in another way. The command comes with step `E3` (§8.5); nothing else is typed by hand.
- **Only in an owner-approved window.** The owner's "go" on 2026-12-07 covers **steps 1–12** below. The v0.2 extension (§8.5), host updates and anything else that needs root ask the owner again (OD-02 D-16).
- **The existing root SSH, nothing new.** `infra-push.sh` connects as `root@<pve1-address>` with the laptop's existing key (`BatchMode=yes`, so it never prompts). **No new keys are added on pve1.** The deploy key made in step 0 is for the CT's unprivileged `deploy` user only.
- **A transcript of every step.** `infra-push.sh` tees everything to `infra/transcripts/raw/<YYYYMMDD-HHMMSS>-<step>.log` (git-ignored), with a header: the step, where it ran, the SHA-256 of the script and of the bundle, the repo revision (and whether `infra/` had uncommitted changes), the start time. After each step, `infra/bin/review-transcript.sh` makes the redacted copy in `infra/transcripts/`, which the orchestrator reads once. **Transcripts are never committed** (OD-12: the repository is public): the whole folder is git-ignored and the orchestrator keeps it on the laptop. A milestone report quotes only lines of a reviewed copy, none with a LAN address or a home folder. The reviewed copies committed before OD-12 are in the private `salon-archive` repository.
- **STOP means stop.** On exit code 3 the orchestrator changes nothing more, reports the transcript to the owner, and waits. Never improvise on the hypervisor.

**What `infra-push.sh` does** (`./infra/bin/infra-push.sh [--ct 110] [--dry-run] <step-name> <script>`):
1. Checks the step name and that the script's `# infra-push target: host|ct` line matches `--ct` (it refuses a mismatch), and refuses scripts that set their own `EXIT` trap.
2. Loads and validates `infra/local.env`, runs `render.sh`, and packs `out/bundle.tgz` (deterministic, so its SHA-256 identifies exactly what was sent).
3. Builds one payload: `set -euo pipefail`, the exported values, `runbook/lib.sh`, the bundle (base64, unpacked into a private temporary directory that is deleted at the end), the step script, and a final done marker.
4. Sends it over SSH. **Host steps** run the payload from a 0600 temporary file with `bash`, stdin closed. **CT steps** check that CT 110 is running, `pct push` the payload to `/root/.salon-step.sh` (0700) in the CT, run it with `pct exec 110 -- bash`, stdin closed, and delete it.
5. Prints the result. **Exit codes:** **0** done and verified; **3** STOP; **4** the step ended without its done marker (treated as failed); **255** SSH failed; anything else failed.

`--dry-run` builds the payload under `infra/out/` and connects to nothing.

Each step script is **idempotent where practical** (re-running a finished step only re-checks it), declares its target, refuses to run outside `infra-push.sh`, and **ends with its own verification**: every check prints `OK` or `FAIL`, and any `FAIL` fails the step. The Undo line in each script's header says how to reverse it.

**Step 12 waits for the owner.** `tailscale up` prints a login link and waits up to 15 minutes. The orchestrator runs that step in the background, reads the link from the newest `infra/transcripts/raw/*-12a-tailscale.log`, and sends it to the owner. The link is redacted from the reviewed copy.

### 8.2 The steps

#### Step 0: laptop preparation (no server access)
- `cp infra/local.env.example infra/local.env`, then set the household's values (the example holds documentation addresses, RFC 5737): `PVE_HOST=<pve1-address>`, `CTID=110`, `CT_IP=<salon-address>`, `LAN_CIDR=<lan-subnet>`, `GW=<router-address>`, `CT_MEM=1536`, `CT_CORES=2`, `SALON_TS_FQDN=` (empty until step 12), `SALON_PROBE=1`, `SALON_COMPANION=0`.
- Make the deploy key: `ssh-keygen -t ed25519 -f ~/.ssh/salon_deploy -C salon-deploy` (a passphrase is recommended). Needed by step 8.
- `infra/render.sh` must finish without errors; `./infra/bin/infra-push.sh --dry-run 02-template infra/runbook/02-template.sh` must build a payload.
- Local validation passed on 2026-12-07: `bash -n` and `shellcheck` on every script, `nft -c` on the rendered nftables file, `render.sh` with the example values, `infra-push.sh` against a stand-in `ssh`, and `salon-activate` against a local tree.

#### Step 1: preflight on pve1 (read-only) — **DONE 2026-12-07**
- **Script:** `01-preflight.sh` (host). Changes nothing. Re-run it at the start of every later window: it recognises CT 110 and our own firewall files once they exist.
- **Result on 2026-12-07 (OD-05):**
  - Proxmox VE **9.3.1**, kernel 7.0.14-30-pve, **8 threads, about 31 GB RAM**, ZFS `rpool` with about 456 GB free
  - storages `local` (dir) and `local-zfs` (zfspool), both active; `local` accepts backups. **No other backup target**, so backups land on the same disk (§6.1; an external target is a Later item)
  - **no guests**, **no templates** downloaded, **no backup jobs**
  - `vmbr0` = `<pve1-address>/24`, **gateway `<router-address>`**
  - **firewall disabled, no `cluster.fw`**: nothing to adapt in step 10
  - `<salon-address>` to `<salon-build-address>`: no ping reply and no neighbour entry (free); the DHCP clients seen fit the FRITZ!Box default pool
  - no Tailscale on the host (correct: it goes inside CT 110 only)
- **STOP if** (on any re-run): the default gateway isn't `GW`; `CT_IP` answers or has a neighbour entry (unless CT 110 `salon` already exists); CT 110 exists and isn't `salon`; `local` doesn't accept backups; `local-zfs` isn't active; `/dev/net/tun` is missing; a firewall file exists that isn't byte-identical to ours.

#### Step 2: download the Debian 13 template
- **Script:** `02-template.sh` (host). `pveam update`, picks the newest `debian-13-standard_*_amd64.tar.zst` from the official index (13.6-1 on 2026-12-07), downloads it to `local` unless it's already there.
- **Verification:** the template is listed by `pveam list local`.
- **STOP if:** `pveam update` fails; the index has no Debian 13 template; the download fails. Never fall back to an unofficial template.
- **Undo:** `pveam remove local:vztmpl/<template>`.

#### Step 3: create and start CT 110
- **Script:** `03-ct-create.sh` (host). `pct create 110` with the values of §1.2 (hostname `salon`, tag `salon`, unprivileged, `nesting=1`, `CT_CORES`/`CT_MEM`, `cpuunits 200`, `swap 0`, `local-zfs:4`, the static `net0` with `firewall=1`, `timezone host`, `onboot 1`, `startup order=1`), then `dev0: /dev/net/tun`, then start.
- **Verification:** the config shows the §1.2 values; `/dev/net/tun` in the CT is a character device `10, 200`; `eth0` has `<salon-address>/24`; the gateway answers from the CT; DNS resolves `deb.debian.org`; `pct exec` runs a bash command.
- **STOP if:** no template (step 2 first); CT 110 exists with another hostname; `CT_IP` answers ping before the CT exists.
- **Undo:** `pct stop 110 && pct destroy 110` (before step 12b sets protection).

#### Step 4: base system inside the CT
- **Script:** `04-base-system.sh` (`--ct 110`). `apt-get full-upgrade`; installs `ca-certificates curl gnupg jq less nftables rsync sudo unattended-upgrades needrestart`; purges any MTA (postfix, exim); locks root's password; installs the journald (§6.4), unattended-upgrades (§6.2) and needrestart settings; enables the apt timers.
- **Verification:** root locked; no MTA; journald persistent; apt timers enabled; `unattended-upgrade --dry-run` runs; only port 22 listening.
- **Undo:** none needed (the CT is new); a later problem is fixed forward or with `pct rollback`.

#### Step 5: users and directories
- **Script:** `05-users-dirs.sh` (`--ct 110`). The `deploy` user (no password), `/srv/salon` and its trees, `.channels/`, `.incoming/` (§3.3), and the empty `/etc/salon`.
- **Verification:** owners and modes as in §3.3; `deploy`'s password field is locked.

#### Step 6: nftables
- **Script:** `06-nftables.sh` (`--ct 110`). Checks the file with `nft -c`, installs `/etc/nftables.conf` and the `ExecStop` drop-in (§4.9), enables `nftables.service` and loads our table. **Never** `flush ruleset`.
- **Verification:** `table inet salon` is loaded with ports 80, 8080, 22 and 443 (reset) as designed; `ExecStop` no longer flushes the ruleset.
- **Undo:** `pct exec 110 -- systemctl disable --now nftables`. `pct exec` doesn't use the network, so it can't lock anyone out.

#### Step 7: Caddy (both sites; probe route in Step A)
- **Script:** `07-caddy.sh` (`--ct 110`). Adds Caddy's apt repository (STOP if its line has no `signed-by=` keyring), installs `caddy`, makes `/var/log/caddy`, writes the new Caddyfile beside the live one, **`caddy validate`**, then moves it in place and restarts Caddy.
- **Verification:**
  - Caddy listens on 80 and 8080; an unknown `Host` gets 421 on both
  - both sites answer (200, or 404 before step 9 puts the placeholder in); the header checks run once both return 200
  - **probe beacon** (Step A): `GET /probe/r?dev=salon-selftest&run=step07-<unix time>&seq=1&of=1&d=e30` → 204 with the probe CSP; the line lands in `probe-report.log` (mode 0644) and **not** in the journal. `run` is new each time, so a line from an earlier run can't pass the check. With `SALON_PROBE=0`: `/probe/r` no longer answers 204
  - **QA beacon:** `/qa/r` on staging → 204, logged to `qa-report.log` with the same `run`; production has **no** `/qa/r`
  - the main access log has no query strings
  - **`/api` routes** (`SALON_COMPANION=1`): `/api/v1/health` on both sites → 200, or 502 while that channel has no companion running; a 404 means the route is missing
  - **Caddy's own log** (`SALON_COMPANION=1`): a request to production's `/api/v1/selftest/<token>` that fails inside Caddy, with the token also in `X-Poll-Token` and in the query, leaves no token in the journal (§6.4). It warns if it finds no line for that request, because the check then proves nothing. It needs a production without a companion: once production has one, the step skips it and says so
  - when `SALON_TS_FQDN` is set, the tailnet names are configured on both sites
- **Re-run** after step 12 (tailnet names), after `SALON_PROBE=0` (`GZ-09`, before the first production deploy), and after `SALON_COMPANION=1` (v0.2, `/api/*` routes).
- **STOP if:** the repository line isn't signed. A failing `caddy validate` fails the step and leaves the live file untouched.

#### Step 8: the deploy user's SSH, and `salon-activate`
- **Script:** `08-deploy-user.sh` (`--ct 110`). Installs `~deploy/.ssh/authorized_keys` (0600, the restricted line from §5.2), `sshd_config.d/10-salon.conf` (`sshd -t` first; then restarts `ssh.service`, because a reload fails under Debian 13's socket activation; open sessions survive), and `/usr/local/bin/salon-activate` (root 0755).
- **Verification:** `sshd -T` shows the hardening values; the key line carries `from=` and no-forwarding options; `deploy` owns its `.ssh`; **`deploy` has no sudo rights**, checked only until E2 has installed its one rule (§8.5; E2 checks that rule); `salon-activate --list` runs as `deploy`. Prints the host key fingerprint for the transcript.
- **STOP if:** `deploy` is missing (step 5); the bundle has no deploy key (step 0).
- **Undo:** remove `authorized_keys` (deploy can no longer log in).

#### Step 9: placeholder release, probe directory, health timer
- **Script:** `09-web-probe.sh` (`--ct 110`). Installs the `bootstrap` release (owned by `deploy`) and points `web/current` and `web/staging` at it **only if** they don't exist yet; makes `/srv/salon/probe/` (owned by `deploy`) with a placeholder page if empty; installs and starts `salon-healthcheck.timer`.
- **Verification:** both channels' `version.json` carry a `buildId`; the full header checks pass on `:80` and `:8080` (CSP with `worker-src 'self'` and `media-src … blob:`, `Referrer-Policy`, `nosniff`, `no-cache`, no `Server`); `/probe/` → 200 with the probe CSP; `/probe` → 308; `/r/bootstrap/…` is served with the immutable cache header; the health timer is active and its last run passed.
- **Never repoints a channel** that already serves a real release.

#### Step 10: the Proxmox firewall (A2), with a dead man's switch
- **Scripts:** `10-firewall.sh` (host), then **within 10 minutes** `10b-firewall-confirm.sh` (host).
- **What 10 does** (§4.8): checks the node directory and `firewall=1` on `net0`; STOP if any firewall file exists with other content; copies `host.fw` (off) **first**, then `110.fw`; arms `salon-fw-deadman` (10 minutes); copies `cluster.fw` (on) **last**; `pve-firewall compile`; waits 20 s.
- **Verification in 10:** the firewall is enabled and running; the host firewall says `enable: 0`; from the CT, its own site answers, DNS works and the internet is reachable; **GI-4**: from the CT, pve1's port 8006 and the router's port 80 time out.
- **What 10b does:** it can only run if a **new** SSH connection to pve1 works, which proves host SSH is unchanged. It disarms the timer if `cluster.fw` still says `enable: 1`.
- **Then, from the laptop:** `infra/bin/check-from-laptop.sh` confirms pve1's UI on 8006 still answers and both LAN origins work, and that 8787, 8788 and Caddy's admin port 2019 aren't reachable.
- **STOP if:** the node directory is missing; `net0` lacks `firewall=1`; a firewall file has foreign content; `pve-firewall compile` fails; **GI-4 fails** (decide with the owner: keep the firewall and add nftables output rules in the CT, or let the dead man's switch revert); in 10b, `cluster.fw` has already been reverted (re-run 10 when ready).
- **Undo:** `printf '[OPTIONS]\nenable: 0\n' > /etc/pve/firewall/cluster.fw`. In an emergency, from the console: `pve-firewall stop`. Stop CT 112 first: this also removes its isolation.

#### Step 11: backups (A4)
- **Script:** `11-backups.sh` (host). Creates the job "Salon daily" once (03:15, CT 110, `local`, snapshot, zstd, keep 7 daily / 4 weekly / 3 monthly, without the three places of §6.1), and a first backup unless one from today exists. Prints the same-disk risk (OD-05).
- **Run again after the job was deleted, with TMDB's key in place:** then E3a again, as the last line says. A job made anew takes back the word of E3a's last look, so `E3b` and `salon-tmdb-key` ask for the next one (not when the container is off).
- **Verification:** the job exists and is enabled; an archive of CT 110 is on `local`.
- **STOP if:** `local` doesn't accept backups.
- **Undo:** `pvesh delete /cluster/backup/<job-id>`; `pvesm free <volid>` for the archives.

#### Step 12: Tailscale (A3), then the tailnet origins, then finish
1. **Owner, before:** merge `infra/tailscale/policy.hujson.example` into the tailnet policy (§4.4). Check MagicDNS is on.
2. **`12a-tailscale.sh`** (`--ct 110`, in the background): Tailscale's apt repository (STOP if not signed), `tailscaled` enabled, then `tailscale up --hostname=salon --advertise-tags=tag:salon --accept-dns=false --timeout=15m`.
   - **Owner, during:** open the login link (the orchestrator sends it) and approve the `salon` machine; approve the device too if device approval is on.
   - **Verification:** `BackendState` is `Running`; the node carries `tag:salon`; its DNS name is exactly `salon.<tailnet>.ts.net.`; `tailscale0` has a `100.x` address; our nftables table survived tailscaled's start. Prints the value for `SALON_TS_FQDN`.
   - **STOP if:** `/dev/net/tun` is missing in the CT (§1.6 fallback 1; never userspace networking); the repository isn't signed; `tailscale up` didn't finish (not approved in time, or the tag was refused because the policy isn't merged); the name isn't exactly `salon` (another device has it: rename or remove it in the admin console, then re-run).
3. **Laptop:** set `SALON_TS_FQDN=salon.<tailnet>.ts.net` in `infra/local.env` (the only place the tailnet name is written).
4. **Re-run step 7.** The Caddyfile gains the tailnet names on both sites.
5. **Laptop:** `infra/bin/check-from-laptop.sh` (the laptop on the tailnet). It requests the tailnet origins, which is what GI-1 looks for next.
6. **`12b-finish.sh`** (host):
   - **GI-1:** a `100.x` client address appears in Caddy's log of the last 2 hours (kernel TUN mode works). STOP otherwise.
   - **V7:** `pct reboot 110`, then production, staging and Tailscale come back by themselves; our nftables table is back; no failed units; listeners as in §3.1.
   - compares `pct config 110` with `lxc-110.conf.reference` (STOP on a difference other than the MAC)
   - takes the snapshot `bootstrap-done` and sets `protection: 1`
   - **STOP if:** `SALON_TS_FQDN` is empty or the live Caddyfile has no tailnet site; GI-1 fails; the config differs from the reference.
- **Undo (12a):** `tailscale logout` in the CT and remove the node in the admin console.

#### Verification matrix (V1–V12; was step 15)
`check-from-laptop.sh` covers the laptop rows; the step scripts cover the rest.

| # | From | Check | Expected | Where |
|---|---|---|---|---|
| V1 | Laptop (LAN) | `http://<salon-address>/version.json` and `http://<salon-address>:8080/version.json` | 200, `bootstrap` on both | check-from-laptop |
| V2 | Laptop (tailnet) | the same on `http://salon.<tailnet>.ts.net/` and `:8080/` | 200 on both | check-from-laptop |
| V3 | Laptop | Unknown `Host` header on 80 and 8080 | 421 | check-from-laptop, step 7 |
| V4 | Laptop | Ports 8787, 8788 and 2019 from the LAN; port 443 | Blocked; 443 fails immediately | check-from-laptop |
| V5 | Laptop | `ssh salon true`; `ssh root@<salon-address>` | OK; refused | check-from-laptop |
| V6 | CT 110 | Reach `<pve1-address>:8006` and `<router-address>:80` | Timeout (both) | step 10 (GI-4) |
| V7 | pve1 | `pct reboot 110`, then V1 and V2 come back | OK. Services and Tailscale come back by themselves. | step 12b |
| V8 | CT 110 | `systemctl --failed`; `ss -tulpn` | Nothing failed; listeners as in §3.1 (80, 8080, 22, 41641) | step 12b |
| V9 | iPhone | §5.5: open the production tailnet URL in Safari | The bootstrap page over `http://` (GI-2) | device session (G0a) |
| V10 | LG and CHiQ browsers | `http://<salon-address>/` | The bootstrap page | device session (G0a) |
| V11 | Laptop | Response headers on both sites | CSP with `worker-src 'self'`, `Referrer-Policy`, `nosniff`, no `Server` | check-from-laptop, step 9 |
| V12 | Laptop | `/probe/` on production; the self-test beacon in `probe-report.log`; `/qa/r` only on staging | Probe CSP; 204; logged to its own file | check-from-laptop (`/probe/` CSP), step 7 (beacons) |

`systemd-analyze security salon-companion@prod` (the old V11) moves to the v0.2 extension (§8.5).

#### Handover
- Commit `infra/` (never `local.env`); the transcripts stay on the laptop (OD-12). The tailnet name and the LAN addresses exist **only** in `infra/local.env` and on the server.
- Tell the owner:
  - the production URLs (§1.4), and that the `:8080` ones are for QA only
  - the device setup notes (§5.6)
  - the FRITZ!Box checklist (§4.5)
  - the monthly routine (§6.7)

#### First real deploy (when the first build exists)
1. Deploy the G0a probe page (§5.2) right after the bootstrap; the device sessions use it.
2. `laptop$ scripts/deploy.sh --channel staging` (§5.2). QA tests on staging with the QA account.
3. `laptop$ ssh salon salon-activate --channel prod <buildId>` (promote).
4. `laptop$ ssh salon salon-activate --list`
5. Once neither channel nor a `.previous` points at `bootstrap`, remove it: `ssh salon rm -rf /srv/salon/web/releases/bootstrap` (`salon-activate` never prunes it, because its name isn't a `buildId`).

### 8.3 Later: CT 111 `salon-media` (relay)
Not in `infra/` yet. When it's built, it follows the same pattern: one script per step under `infra/runbook/`, run through `infra-push.sh` in an approved window. The design:
```
pve1# pct create 111 "local:vztmpl/${TEMPLATE}" --hostname salon-media --tags salon \
        --description "Salon relay: ffmpeg + VAAPI. Stateless. Runbook: docs/06-infrastructure.md" \
        --unprivileged 1 --features nesting=1 \
        --cores 4 --cpulimit 2 --cpuunits 50 --memory 2048 --swap 0 \
        --rootfs local-zfs:8 \
        --net0 name=eth0,bridge=vmbr0,ip=<salon-media-address>/24,gw=<router-address>,firewall=1 \
        --timezone host --onboot 1 --startup order=2
pve1# pct start 111
pve1# pct exec 111 -- sh -c 'getent group render || groupadd --system render; getent group render'
pve1# RENDER_GID=$(pct exec 111 -- getent group render | cut -d: -f3); echo "render GID in CT 111: $RENDER_GID"
pve1# pct set 111 --dev0 /dev/dri/renderD128,gid=${RENDER_GID},mode=0660
pve1# pct reboot 111
pve1# pct exec 111 -- ls -ln /dev/dri/renderD128          # crw-rw---- 1 0 <RENDER_GID> 226, 128
```
Inside CT 111:
1. Add `non-free` to the Debian components. Edit whichever file the template uses: `/etc/apt/sources.list.d/debian.sources` (deb822 `Components:` line) or `/etc/apt/sources.list`.
2. Install the packages:
   ```
   ct111# apt-get update && apt-get -y install --no-install-recommends ffmpeg vainfo intel-media-va-driver-non-free
   ```
3. `useradd --system --no-create-home --groups render salon-relay`
4. Run the checks in §1.7.
5. Set up the `deploy` user and SSH as in step 8. Install the relay unit with the limits from §6.5.
6. Add `111.fw` (§4.8).
7. Add `/relay/*` to the production Caddyfile in CT 110 (and to staging if a staging relay is wanted).
8. Add `111` to the backup job's `--vmid` list (`pvesh set /cluster/backup/<job-id> --vmid 110,111`).

### 8.4 CT 112 `salon-build` (OD-18)
The design is in §1.8. Root on pve1, so the owner approves each window (OD-02 D-6).

1. **Laptop:** set `BUILD_IP` (`<salon-build-address>`) in `infra/local.env`.
2. **`B1-build-ct.sh`** (host): `112.fw`, the container, its isolation test, then the packages, Node, pnpm, the `builder` user and `salon-build-run`. **STOP if** the guest firewall is off or doesn't accept `112.fw`, the address is in use, CT 112 exists and isn't ours, or an address of the isolation test doesn't answer pve1 (the test would prove nothing).
3. **Laptop:** `infra/bin/build-box.sh --status` (compare the host key with the one step B1 printed), then `infra/bin/build-box.sh -- pnpm exec playwright install chromium`.

**Remove it:** `pct stop 112 && pct destroy 112` on pve1, delete `/etc/pve/firewall/112.fw`, empty `BUILD_IP`, and delete `~/.ssh/salon_build_known_hosts` on the laptop (a new container has a new host key).

### 8.5 v0.2 extension: Node and the two companion instances
**Not part of the Step A / v0.1 window.** It needs its own owner approval (root in the CT). **Items 1 to 4, and item 5 for staging, were done on 2026-12-21** (`INF-7`, OD-16; PRs #43 and #45), in a window the owner approved:
- **E1:** Node **26.15.1**, from NodeSource's `node_26.x` repository.
- **E2:** passed on its second run. The first stopped at a check of its own that read a comment in `prod.env` as a setting; #45 fixed the check.
- **Sandboxing (GI-3):** every line of §3.5 works in the CT. `systemd-analyze security` gives **3.0 "OK"** for `salon-companion@prod` and `salon-companion@staging`. Staging's instance started, so `${SALON_ENTRY}` expands in `ExecCondition=` and `WorkingDirectory=` works together with `StateDirectory=` (both were UNVERIFIED).
- **Step 7** with `SALON_COMPANION=1`: both sites route `/api`. A request that failed inside Caddy (502) left no header, path detail or query in its log.
- **First staging deploy with a companion part:** the smoke test passed on the LAN and the tailnet. `salon-companion@staging` ran with 0 restarts and about 54 MB of its 384 MB; the root disk was at 20 % of 4 GB.
- **Production:** `salon-companion@prod` is installed and enabled but inactive, because production has no release. Its `/api` answers 502 until the first promote, and `GZ-09` still comes before that.

The steps, for a rebuild:

1. **Laptop:** set `SALON_COMPANION=1` and check `NODE_MAJOR` in `infra/local.env`. `render.sh` then includes both env files and switches on the `/api/*` routes.
2. **`E1-node.sh`** (`--ct 110`): NodeSource's key and repository for `node_<NODE_MAJOR>.x`, an apt pin at priority 600, `nodejs`. **Verification:** `node --version` has the right major and comes from NodeSource. **STOP if** `NODE_MAJOR` is empty.
3. **`E2-companion.sh`** (`--ct 110`):
   - system users `salon-prod` and `salon-staging`
   - `/etc/salon/secrets/` (0711), one 0750 directory per instance, and a 32-byte `index-hmac.key` per instance (0640), created only if missing
   - `/etc/salon/prod.env` and `staging.env` (0640, group = the instance's user)
   - the templated unit and the two drop-ins; `systemd-analyze verify`; both instances enabled (they stay skipped until their channel has a companion release)
   - `/etc/sudoers.d/salon-deploy`, checked with `visudo -cf`
   - **Verification:** `SALON_QA_SINK` only in `staging.env`; ports 8787/8788 in the env files; each instance's `MemoryMax` matches the ADR-0011 table; `salon-staging` reads its own key and **can't** read production's; the sudo rule is exactly the two restarts. Prints `systemd-analyze security` for both instances (the old V11; GI-3). Warns if the live Caddyfile has no `/api` route.
   - **STOP if** `SALON_COMPANION` isn't 1 or Node is missing.
4. **Re-run step 7** so `/api/*` reaches the instances. Until it has run, deploy with `scripts/deploy.sh --channel staging --web-only`: once E2 has installed the units, a normal deploy brings the companion part, `salon-activate` finds no `/api` route to check it through, and puts staging back.
5. **First companion deploy:** a staging release with a `companion/` part starts `salon-companion@staging`; QA checks `/api/v1/health` on the staging site; promoting it starts `salon-companion@prod`.
6. `CMP-04`: measure a real index build on staging against the ADR-0011 table (GI-7).

#### Step E3: the place of the film database's key (`CMP-06`, [ADR-0024](adr/0024-salon-categories.md) §9)
**Run on 2026-12-25, in a window of its own** (root on pve1 and in the CT): the staging says the key is there. **`E3a` ran once more on 2026-12-26 at 09:13,** on the archive that the night's own run made: none of the three things it looks for (the key, TMDB's data, the indexes) is in it, `exit=0`. `E3b` hasn't been run again since `CHORE-E3-21` (#193), so the corrected `salon-tmdb-key` isn't on the server yet: that needs the owner's word. Two halves, in this order, because the key can't be typed before a backup was seen to leave it out. Without it nothing changes: `SALON_TMDB=0`, or no line at all, is the companion as it was.

1. **Laptop:** `SALON_TMDB=1` in `infra/local.env`.
2. **`E3a-tmdb-backup.sh`** (host): the job "Salon daily" gets three `--exclude-path`, and keeps the rest as it is. Then the proof, since `--exclude-path` in a scheduled job is known from Proxmox's documentation and source only: the job is read back, a marked file is put in each of the three places, one backup is made with the paths that the job gave back, and the archive is read.
   - **To go on:** two `OK` under "Verification", the line `GO ON  with E3b`, `exit=0`.
   - **STOP if:** the job isn't there exactly once, or another job may save CT 110 too; the paths don't come back as written, or something else of the job changed; the archive has one of the marks, or lacks the file that should be in it. After each of these the key can't be typed: `E3b` and `salon-tmdb-key` refuse.
   - **Once more after the next night:** it makes no backup then, and looks into the newest archive, the job's own. With something in it: STOP, the owner takes the key away, and only a later archive of the job's without them opens the way again (not one made by hand).
3. **`E3b-tmdb.sh`** (`--ct 110`): both env files, the command `/usr/local/sbin/salon-tmdb-key`, a restart of the instances whose settings changed. **The first time it ends with STOP (`exit=3`), as expected,** after `OK    the switch is on for both`, `production: missing`, `staging: missing` and the line for the owner:
   ```
   ssh -t root@<pve-host> pct exec 110 -- /usr/local/sbin/salon-tmdb-key
   ```
   - **Another STOP:** `SALON_TMDB` isn't 1, E2 hasn't run, E3a hasn't passed, or TMDB doesn't answer the container (its firewall, §4.8).
4. **The owner** runs that line in their own terminal, pastes the "API Read Access Token", of which nothing shows, and reads **"accepted"**. "Refused", "no answer" and "that isn't the API Read Access Token" change nothing. Nobody asks the owner for the key, and nobody reads the file.
5. **`E3b` again. To go on:** `production: accepted`, `staging: accepted`, the line `GO ON  E3 is finished`, `exit=0`. With a release that has `CMP-06`, also `the staging companion says: present`, and Diagnostics shows "Film database: The home server has its key".

**After a restore or a rebuild of the container:** E3a, E3b, the owner's line, E3b. In between, the companion's log and Diagnostics say that the key is missing, and nothing is deleted.

**Undo:** the owner's line with ` --remove` after it: it deletes both key files first, whatever the settings say, then turns the switch off on the server and deletes all that came from TMDB and the indexes. It says what it did, line by line; a line with NOT, and exit 1, is something left: run it again. Then `SALON_TMDB=0` in `infra/local.env`, or the next E2 turns it on again. The job may keep its three paths: they do no harm.

---

## 9. Infrastructure checks and the UNVERIFIED register
These add to Gate 0 (PRD §9.1, architecture §1.4). Each has a fallback that's already designed. Most are checked automatically by the runbook step named in "When".

| ID | Check | When | If it fails |
|---|---|---|---|
| **GI-1** | Tailscale in **kernel TUN mode** in an unprivileged CT on PVE 9.3 with `dev0: /dev/net/tun`; Caddy logs `100.x` client addresses | Step 12 (12a, then 12b) | Raw `lxc.*` lines (§1.6); then, with the owner's approval, Tailscale on the host |
| **GI-2** | iPhone Safari opens `http://salon/` (the MagicDNS short name, OD-07) **without being upgraded to HTTPS**, and Add to Home Screen works. Chrome 158 on the laptop passes; it fails on `http://salon.<tailnet>.ts.net/` (2026-12-08) | V9 / G0-3 | The tailnet IP literal as the iPhone origin (§5.5; already an allowed alias) |
| **GI-3** | The systemd sandboxing in §3.5 works in the CT (no `226/NAMESPACE`). **Passes (2026-12-21):** `salon-companion@staging` runs with every directive, 0 restarts and about 54 MB of its 384 MB | v0.2, step E2 and the first companion deploy | Drop only the failing directive and document it |
| **GI-4** | Guest `OUT` rules block CT → pve1 and CT → router admin | Step 10 (STOP if not) | nftables output rules in the CT; note the weaker guarantee |
| **GI-5** | Caddy's log filter (`request>headers delete`, the query regexp) gives clean logs; `Host` matching ignores `:80`. **Partly settled (2026-12-21):** a request that failed inside Caddy left no header, path detail or query in Caddy's own log. The access log and `:80` are still UNVERIFIED | Step 7 / QA US-05 AC6 | Delete headers one by one (`request>headers>X-Poll-Token delete`, …) |
| ~~GI-6~~ | Dropped 2026-12-07: the handoff polls every 2 s (OD-03), so no long-poll goes through Caddy | — | — |
| **GI-7** | Peak memory of an index build fits the production and staging `MemoryMax` of the **ADR-0011 table** | A CI benchmark on the generated catalogue (M1–M2, ADR-0011), confirmed by `CMP-04` on staging (v0.2) | Change the ADR-0011 table first (a streaming parser, or a bigger CT), then the drop-ins and `CT_MEM` |
| **GI-8** (Later) | `vainfo` shows the iHD driver with H.264 `EncSlice`; ffmpeg `h264_vaapi` ≥ 4× real time at 1080p | §8.3 | Check that the non-free driver is installed; try `enable_guc=2` on the host (owner approval); CPU transcoding as a last resort, capped |
| **GI-9** (Later) | `ares-launch … com.palmdts.devmode -p "extend=true"` really resets "Remain Session" | The packaged-LG spike | Manual EXTEND with the watchdog reminder; the community endpoint as a last resort |
| **GI-10** (Later) | `adb install -r -d` downgrade of a release APK | When a launcher rollback is first needed | Roll forward with a higher `versionCode` (already the plan) |
| **GI-11** (new) | Caddy's beacon logging: `log_name` sends `/probe/r` and `/qa/r` to their own files **only** (not also to the main log), `no_hostname` keeps other requests out of those files, `mode 0644` applies | Step 7 (self-test beacon, then checks both logs) | If beacon lines **also** reach the journal: harmless, because the main log strips queries; relax step 7's check and record it. If they **don't** reach their own file: in Step A only, log the whole production site to `probe-report.log` with queries (nothing on it carries credentials in a query before v0.2), and the decoder keeps only `/probe/r` lines |
| **GI-12** (new) | `infra-push.sh` mechanics on the real hosts: `pct push` then `pct exec 110 -- bash` returns the script's exit code; stdin closed; the done marker arrives; the temporary files are removed | Step 2 (host) and step 4 (first CT step) | Fall back to `pct exec 110 -- bash -s < payload` over the same SSH session; fix `infra-push.sh` before going on |
| **GI-13** (`CMP-06`) | `--exclude-path` in the nightly job leaves out the three places of step E3. Read in Proxmox's documentation and in the source of its scheduler, which gives a job's settings to the same `vzdump`. **On 2026-12-25 an archive made by hand on the server with the job's own paths had none of the three marked files. On 2026-12-26 at 09:13 the job's own archive, made at night, was read: it has neither the key, nor TMDB's data, nor the indexes** (`exit=0`). **Confirmed** | Step E3a: an archive made by hand with the job's paths, then the night's own (run it again the next day) | STOP before a key can be typed. Then a `/etc/vzdump.conf` with the same paths, which holds for every container, or the key's folder on a mount point with `backup=0`: the orchestrator chooses with the owner |

**Other UNVERIFIED items** (each is checked the first time it matters):
- the Caddyfile as a whole: it couldn't be validated on the laptop (running a downloaded Caddy binary there wasn't allowed). Step 7 runs `caddy validate` before the file goes live, so a mistake fails the step without touching the running Caddy.
- that `pve-firewall` accepts the `#` comment lines at the top of our `.fw` files (step 10's `compile`)
- that step 11 finds its own job in `pvesh get /cluster/backup --output-format json` by the comment "Salon daily" (otherwise a re-run would create a second job; check after the first run)
- the `tailscale up --timeout` and `tailscale status --peers=false` flags on the installed Tailscale version (step 12a)
- the unattended-upgrades `site=` patterns for the vendor repositories (§6.2; checked by the dry runs in steps 7 and 12a)
- Debian 13's ssh socket activation in the template (step 8 restarts `ssh.service`)
- `adduser --comment` on Debian 13's `adduser` (step 5)
- FRITZ!OS menu names (§1.4, §4.5)
- `autogroup:self` in grants (§4.4)
- `LoadCredential=` in an unprivileged CT (§3.8)
- whether `keyctl` is ever needed by tailscaled (§1.5)
- the JDK, `apksigner` and `zipalign` on the laptop (§5.1; installed on 2027-01-01, `INF-4a`)
- the render GID in CT 111 (looked up, never assumed)
- whether the free `intel-media-va-driver` would be enough (§1.7)
- that the guest firewall's `ndp: 1` lets router advertisements through, so the CT's SLAAC IPv6 address survives once the firewall is on (§4.8). If it doesn't, only Tailscale's direct IPv6 paths are lost; the app is unaffected.

---

## 10. Refinements to the architecture, handover and owner questions

### 10.1 Refinements to accepted decisions

| # | ADR / section | Refinement | Status (2026-12-07) |
|---|---|---|---|
| R-1 | ADR-0010 §1, architecture §2.5 | Caddy **listens on every address**. Exposure is enforced by the guest firewall, nftables (`eth0` LAN-only, `tailscale0`), `remote_ip` and `Host`. | **Accepted** (CTO C-4; ADR-0010 amended) |
| R-2 | ADR-0010 §1 | Two release trees (`web/`, `companion/`) share one `buildId`. The companion is switched first, then the web app. | Accepted; now per channel (§3.9) |
| R-3 | ADR-0010 (LXC spec) | `features: nesting=1`, `swap: 0`, `cpuunits: 200` | Accepted |
| R-4 | ADR-0010, architecture §2.5 | The Tailscale node is **tagged** (`tag:salon`), with `--accept-dns=false` and a policy with no grants *from* the server | Accepted (OD-02 D-5 A3) |
| R-5 | Architecture §10.1 item 6, tech stack §5.2 | Node comes from NodeSource, pinned to one major, installed only from v0.2 | **Accepted** (CTO C-6, I-2) |
| R-6 | ADR-0010 §1 | The **Proxmox guest firewall** as the outer layer, with **egress blocks** to pve1 and the router admin | Accepted (OD-02 D-5 A2) |
| R-7 | ADR-0010 §5 | The iGPU is needed only for `SRV-03`. The remux relay works without it. VAAPI, not QSV, on UHD 630. | Accepted (CTO C-14) |
| R-8 | ADR-0009 §5 | The launcher APK is built unsigned **in GitHub Actions** and **signed on the laptop**. The keystore is never in CI or on the server. | **Accepted** (OD-02 D-3; amended from "built in CT 112") |
| R-9 | Architecture §6.7 | `log_skip /api/*` in Caddy. Static access logs have no query strings or headers; only the beacon logs keep queries (§6.4). Caddy's admin API is off. | Accepted |
| R-10 (new) | ADR-0010, ADR-0009, 06 §3.9 | **Staging is a second channel in the same CT**: Caddy `:8080`, `salon-companion@staging` from v0.2, the QA sink only there, promote by `buildId` without rebuilding, four origins (§3.9) | **Accepted** (CTO B-1, C-11, C-12; OD-02 D-4) |

**Candidate ADRs** (numbers assigned by the orchestrator; 0018 and 0019 are taken):
- "Runtime model: native systemd in LXC, and when to split a service into a new CT" (§2)
- "Tailnet identity and policy for the server" (§4.3–§4.4)
- "Signing-key custody for Android builds" (§5.3)

### 10.2 Implementation tasks that come out of this document
- **INF-1: done 2026-12-07.** `infra/` as described in §3.7: the CT files, the Proxmox firewall files, the tailnet policy draft, `render.sh`, `local.env.example`, `infra-push.sh`, the runbook scripts for steps 1–12 and the v0.2 extension, `salon-activate` and `salon-healthcheck`. Validated locally (§8.2 step 0).
- **INF-2: built 2026-12-08** (PR #11, `docs/briefs/INF-2.md`). `salon-activate` (deploy, promote, rollback, list) and `salon-healthcheck` exist since INF-1; `scripts/deploy.sh --channel staging|prod` on the laptop; the automated tests of `salon-activate` against a local tree (atomic switch, revert on a failed health check, the promote rules, rollback, pruning, the lock), using `SALON_ROOT` (`tools/salon-activate.test.ts`), and of `deploy.sh`'s arguments and dry-run plans (`tools/deploy.test.ts`).
- **INF-3:** run steps 2–12 (§8.2) through `infra-push.sh` in the approved window, with reviewed transcripts. Then deploy the G0a probe page.
- **INF-4 (changed):** no CT 112. The launcher's GitHub Actions workflow (tech lead), the laptop signing setup (JDK and build-tools, **after the owner approves the JDK**), the keystore ceremony with two offline copies, and an `apk-install` helper.
- **INF-5 (Later):** CT 111, the relay unit, the `/relay` route, adding 111 to the backups, the SQLite backup timer, an external backup target.
- **INF-6 (Later, or with D-9):** the `.ipk` pipeline and the Developer Mode keep-alive timer.
- **INF-7: done 2026-12-21** (v0.2; PRs #43 and #45). The extension (§8.5) in an owner-approved window, step 7 re-run, `systemd-analyze security` recorded for both instances. The results are in §8.5.

**Open items for other owners** (found while building `infra/`; amended 2026-12-07: QA confirmed `/qa/r` (delivery plan §9.3, OD-06); the probe's decoder skips `dev=salon-selftest` and its clean-up removes only its own storage keys):
- **Tech lead (v0.2):** `/api/v1/health` must report the running `buildId` and answer through Caddy with the channel's `Host` header (both `salon-activate` and the health check use that path). **Done:** `CMP-01` (#43); the first staging deploy with a companion part passed through it on 2026-12-21.

### 10.3 Questions only the owner can answer
Answered on 2026-12-07 (OD-02): A1–A4 (yes), hypervisor access (D-6), staging (D-4), the iPhone kept on the tailnet (D-15), the launcher route and two offline keystore copies (D-2). Still open:
1. **JDK on the laptop:** may we install `openjdk-21-jdk-headless` with `sudo apt` (or will you run that one command), or should we use the user-space JDK from the tech stack? It's needed only to create the keystore and sign the CHiQ launcher (§1.8).
2. **Keystore copies:** where exactly should the two offline copies of the signing key go (a password manager attachment, an encrypted USB stick)?
3. **Host updates:** will you run the monthly Proxmox update yourself, or should the orchestrator do it with your approval each month?
4. **Power:** may we ask you to set the M920q's BIOS to power on after a power cut, so Salon comes back on its own?
5. **External backup target:** answered on 2027-01-02 (OD-37): the laptop, once a week, with a printed sheet kept elsewhere (ADR-0025 §4, its row 5). Until that row each device's own copy is the library's backup.
6. **TV addresses:** can you reserve fixed addresses for the LG and CHiQ TVs on the FRITZ!Box (for `adb` and, if ever needed, `ares-*`)?

---

## 11. Sources (checked 2026-12-07)
- Proxmox `pct.conf(5)`: the `devN` (path, uid, gid, mode), `features`, `net[n]`, `cpulimit`, `cpuunits`, `swap` and `protection` options: https://pve.proxmox.com/pve-docs/pct.conf.5.html
- Proxmox firewall (cluster and host `enable` options, guest options, rule syntax, `proxmox-firewall` differences): https://pve.proxmox.com/wiki/Firewall
- Proxmox template index (contains `debian-13-standard_13.6-1_amd64.tar.zst`): http://download.proxmox.com/images/aplinfo-pve-9.dat
- Debian 13 containers need nesting: https://forum.proxmox.com/posts/833838 ("LXC Debian 13 with nesting disabled: no console"), and a Proxmox developer patch that adds a start-up warning about it: https://lore.proxmox.com/20251119142738.26840-4-r.obkircher@proxmox.com/
- iGPU passthrough to unprivileged CTs with `devN` + `gid`: https://forum.proxmox.com/threads/solved-igpu-passthrough-into-unprivileged-lxc.158325/
- Tailscale in LXC (`dev0: /dev/net/tun`; raw lines for older PVE): https://tailscale.com/kb/1130/lxc-unprivileged
- Tailscale apt repository for trixie: https://pkgs.tailscale.com/stable/debian/trixie.tailscale-keyring.list
- Tailscale HTTPS certificates (and Certificate Transparency): https://tailscale.com/kb/1153/enabling-https
- HSTS preload status of `ts.net` ("unknown" = not preloaded): https://hstspreload.org/api/v2/status?domain=ts.net
- Caddy directive sorting ("a directive with any other matcher … keeps the order it appears"; single-path directives aren't sorted past it): https://caddyserver.com/docs/caddyfile/directives ; log filters, `no_hostname`, `output file … mode`, `roll_size`, `roll_keep`: https://caddyserver.com/docs/caddyfile/directives/log ; `log_name`: https://caddyserver.com/docs/caddyfile/directives/log_name ; matchers: https://caddyserver.com/docs/caddyfile/matchers
- Caddy apt repository: https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt
- NodeSource repository key: https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key
- LG Developer Mode app (`ares-novacom --getkey`, the passphrase, extension rules, expiry behaviour): https://webostv.developer.lge.com/develop/getting-started/developer-mode-app
- webOS CLI (`@webos-tools/cli`; the TV-only CLI discontinued in March 2024): https://webostv.developer.lge.com/develop/tools/cli-introduction , https://www.npmjs.com/package/@webos-tools/cli
- Extending Developer Mode from the CLI (`ares-launch com.palmdts.devmode -p extend=true`; 1000 h): https://forum.webostv.developer.lge.com/t/whats-the-way-to-extend-dev-time-with-webos-cli/28033
- Community keep-alive approaches (the unofficial endpoint, reported unreliable): https://github.com/webosbrew/dev-manager-desktop/issues/256 , https://github.com/SR-Lut3t1um/Webos-renew-dev
