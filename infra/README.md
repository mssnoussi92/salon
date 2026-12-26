# infra/: the Salon server as code

Everything CT 110 `salon` on pve1 needs, except secrets and household values. The design
lives in [`docs/06-infrastructure.md`](../docs/06-infrastructure.md); this folder turns its
reference blocks into real files (task INF-1). When the two disagree, fix the doc first.

**Step A and v0.1 run Caddy only** (a production site on `:80`, a staging site on `:8080`).
The companion (Node) came with v0.2's extension steps `E1` and `E2`, run on 2026-12-21 (docs/06 §8.5).

## What is here

| Path | What |
|---|---|
| `local.env.example` | The household values (addresses, CT size, switches), with documentation addresses (RFC 5737) in place of the real ones. Copy to `local.env` (git-ignored) and set the real addresses there only: the repository is public (OD-12). |
| `render.sh` | Renders `ct/`, `proxmox/`, `tailscale/` with `local.env` into `out/` and packs `out/bundle.tgz`. Laptop only. |
| `bin/infra-push.sh` | **The only way a step reaches pve1** (OD-02 D-6). Sends one step with the bundle over the owner's existing root SSH, tees a transcript. |
| `bin/check-from-laptop.sh` | The laptop side of the verification: origins, headers, blocked ports, deploy login. Read-only. |
| `bin/review-transcript.sh` | Makes the redacted copy of a raw transcript, the only form in which one may be quoted. |
| `runbook/NN-*.sh` | One script per bootstrap step (docs/06 §8). Each is idempotent where practical and ends with its own verification. |
| `runbook/lib.sh` | Helpers prepended to every step (`say`, `check`, `stop`, `put_file`, …). |
| `bin/build-box.sh` | Runs a heavy command (tests, a build) of a work tree on the build container instead of the laptop (OD-18). |
| `runbook/build/B1-build-ct.sh` | Creates that container, CT 112 `salon-build` (docs/06 §1.8). Not part of Salon. |
| `runbook/v0.2/E*.sh` | v0.2 extension: Node, then the two companion instances; `E3a` and `E3b`, the place of the film database's key (`CMP-06`). **Not part of the v0.1 window.** |
| `bin/tmdb-share.sh`, `runbook/v0.2/M1-tmdb-share.sh` | A read-only measure for `CMP-06`: what share of the titles TMDB recognises, in numbers alone. The first builds the program into the second and sends it. |
| `ct/salon/` | Files for CT 110, laid out like its filesystem: Caddyfile, nftables, systemd units, `salon-activate`, `salon-healthcheck`, `salon-tmdb-key`, sshd, journald, apt and needrestart settings, the placeholder release. |
| `ct/salon-build/` | Files for CT 112: its sshd settings and `salon-build-run`. |
| `proxmox/` | `firewall/{host,cluster,110,112}.fw` and `lxc-110.conf.reference` (what `pct config 110` should show). |
| `tailscale/policy.hujson.example` | The tailnet policy draft the owner merges before step 12a. |
| `transcripts/` | Step transcripts, raw (`raw/`) and reviewed: git-ignored, kept on the laptop (OD-12). |
| `out/` | Rendered files and the bundle (git-ignored, rebuilt on every push). |

## Templates
Every file under `ct/`, `proxmox/` and `tailscale/` is rendered; there is no `.tmpl` suffix.
- `@@NAME@@` is replaced by a value from `local.env` or a derived one (`PROD_SITES`, `STAGING_SITES`, `PROD_HOSTS`, `STAGING_HOSTS`, `PROD_ORIGINS`, `STAGING_ORIGINS`, `LAN_PREFIX`). A token left over is an error.
- Lines starting with `#@probe ` are uncommented when `SALON_PROBE=1` (Step A: `/probe/` and its beacon).
- Lines starting with `#@companion ` are uncommented when `SALON_COMPANION=1` (v0.2: `/api/*`).

## Run a step

```sh
cp infra/local.env.example infra/local.env      # once; set the household's addresses
infra/render.sh                                 # optional: see what will be sent
./infra/bin/infra-push.sh 02-template infra/runbook/02-template.sh                 # on pve1
./infra/bin/infra-push.sh --ct 110 04-base-system infra/runbook/04-base-system.sh   # inside CT 110
```

- Each script declares where it runs (`# infra-push target: host` or `ct`); `infra-push.sh` refuses a mismatch.
- `--dry-run` builds the payload in `out/` and connects to nothing.
- Exit codes: **0** done and verified, **3 STOP** (report to the owner, change nothing more), anything else failed. A step that ends without its done marker counts as failed.
- Only in a window the owner approved. The owner's "go" on 2026-12-07 covers steps 1–12 (OD-02 D-6). Root or hypervisor changes outside that list ask the owner again (D-16).
- No new keys on pve1. The deploy key (`~/.ssh/salon_deploy`, made on the laptop before step 8) is for the CT's unprivileged `deploy` user only.

### The one thing that isn't a step
The owner alone types or removes the film database's key, on the server, with `salon-tmdb-key`
(docs/06 §8.1, §8.5): `infra-push.sh` keeps a transcript and gives a step no input. No agent asks
for the key or reads its file. Step E3b runs the command's `--check`, which says "accepted",
"refused" or "missing". `tools/salon-tmdb-key.test.ts` and `tools/runbook-e3.test.ts` try all of it
with stand-ins and look for the key everywhere.

### Step 12a waits for the owner
`tailscale up` prints a login link and waits up to 15 minutes. Run that step in the background,
read the link from the newest `transcripts/raw/*-12a-tailscale.log`, and send it to the owner.

## Transcripts
`infra-push.sh` and `check-from-laptop.sh` write `transcripts/raw/<YYYYMMDD-HHMMSS>-<step>.log`.
**Transcripts are never committed** (OD-12: the repository is public, and a transcript holds the
household's LAN addresses and the laptop's home folder). The whole `transcripts/` folder is
git-ignored and stays on the laptop; the orchestrator keeps it. The reviewed copies committed
before OD-12 (Step A, 2026-12-07 and 2026-12-08) are in the private `salon-archive` repository.

After each step, make the reviewed copy and read it once. Quote a transcript in a pull request, an
issue or a report only from that copy, and never a line with a LAN address or a home folder (the
script doesn't replace those):

```sh
infra/bin/review-transcript.sh infra/transcripts/raw/<file>.log    # writes infra/transcripts/<file>.log (git-ignored)
```

## Order (docs/06 §8)
`01-preflight` (done 2026-12-07) → `02-template` → `03-ct-create` → `04-base-system` → `05-users-dirs` →
`06-nftables` → `07-caddy` → `08-deploy-user` → `09-web-probe` → `10-firewall` + `10b-firewall-confirm` →
`11-backups` → owner merges the tailnet policy → `12a-tailscale` (owner approves) → set `SALON_TS_FQDN`,
re-run `07-caddy` → `bin/check-from-laptop.sh` → `12b-finish`.

## Validate locally
```sh
for f in infra/render.sh infra/bin/*.sh infra/runbook/*.sh infra/runbook/v0.2/*.sh \
         infra/ct/salon/usr/local/{bin,sbin}/*; do bash -n "$f"; done
shellcheck -x infra/render.sh infra/bin/*.sh infra/ct/salon/usr/local/{bin,sbin}/*
shellcheck -s bash infra/runbook/*.sh infra/runbook/v0.2/*.sh
infra/render.sh --env infra/local.env.example
```
The Caddyfile is checked by `caddy validate` inside step 7, before it replaces the live one.
