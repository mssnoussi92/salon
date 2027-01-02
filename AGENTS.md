# AGENTS.md: how to work on Salon

Read this file first. Then read your item's brief (`docs/briefs/<ID>.md`). If you need anything that is in neither, the brief is incomplete: ask the orchestrator rather than guess.

## What Salon is
- A **content-free** Xtream-Codes IPTV player for one household. It ships with no channels, servers, logos or playlists. The user logs in with their own provider account.
- **One web app** (TypeScript, Preact 10, a framework-free core) served over **plain HTTP** by Caddy on the home server (Proxmox CT 110 `salon`), on the LAN and over Tailscale, and **one Android app** (phone, tablet, Android TV) made of the same screens with Android's own player under them ([ADR-0021](docs/adr/0021-android-app.md), [OD-22](docs/decisions-log.md)). Devices: the Fold 4 and the CHiQ Android TV (the Android app; the browser until it exists), the iPhone (Safari Home Screen app over Tailscale), laptop browsers and the LG TV browser.
- Devices talk to the provider **directly**. From v0.2 a small Node companion on the same server adds search and phone-to-TV login.
- **Releases:** Step A (server; its G0a device sessions were dropped by [OD-08](docs/decisions-log.md)) → **v0.1 "Watch"** (static app, Caddy only) → **v0.2** (companion: handoff, search, export/import) → **Later**. **Device order since [OD-22](docs/decisions-log.md):** the Fold 4 (Android phone and tablet) first, then the CHiQ, the companion's next items, the iPhone, and the LG last. **The look** is "Le salon", colouring Velours, designed for the TV with its remote first: rules in [05](docs/05-ux-design.md), pictures in [docs/design/](docs/design/README.md). The plan: [docs/07-delivery-plan.md](docs/07-delivery-plan.md).
- **Now:** one feature at a time, in [OD-33](docs/decisions-log.md)'s order: the Android app, films and series sorted with the film database (TMDB), the actors' pages, then "Salon anywhere", then the Ramadan evenings. Of "Salon anywhere" only the first part is accepted ([OD-37](docs/decisions-log.md), [ADR-0025](docs/adr/0025-salon-anywhere.md)): one library, then the accounts, shared at home, nothing open to the internet. Its public address and its streams through home wait for the owner's decision: **build nothing of them**. Every design keeps OD-33's rules for all of it, so that nothing is built twice.

## Precedence: when documents disagree
1. **Owner decisions:** [docs/decisions-log.md](docs/decisions-log.md) (newest first) and [docs/00-context.md](docs/00-context.md) §6.
2. **What** the product does: [docs/02-prd.md](docs/02-prd.md).
3. **How** it is built: the newest accepted ADR ([docs/adr/](docs/adr/README.md)), then by topic [03](docs/03-architecture.md) (contracts, modules), [04](docs/04-tech-stack.md) + [toolchain-lock](docs/toolchain-lock.md) (tools, versions), [06](docs/06-infrastructure.md) (server, operations), [05](docs/05-ux-design.md) (look, interaction; it wins over the pictures in [docs/design/](docs/design/README.md)).
4. [07](docs/07-delivery-plan.md) only orders work.

Never implement the lower version. If two sources at the same level disagree, stop and ask.

## Non-negotiables
1. **Content-free.** No content, channel lists, default servers, logos or playlists in the repo or a build; `SEC-08` scans builds and fixtures. ([ADR-0001](docs/adr/0001-content-free-household-only-player.md))
2. **No real secrets or identities anywhere.** No real credentials, provider hosts, user names, tailnet names, LAN addresses, home-folder paths or personal data in code, fixtures, docs, PRs, issues, logs, screenshots or chat. Use `http://provider.example:8080`, `USER`, `PASS`, `<lan-address>`, `<tailnet>`. The repository is public: everything pushed can be read by anyone. ([ADR-0001](docs/adr/0001-content-free-household-only-player.md), [OD-12](docs/decisions-log.md))
3. **Private folders stay closed.** Never open, print, copy or upload anything in `~/.config/salon/` or `~/tools/capture/`. Since [OD-08](docs/decisions-log.md) no agent or tool reads `~/.config/salon/qa-account.env` (the owner uses the QA accounts on staging); the one script that did (`GZ-03`) is no longer run. ([OD-02 D-8](docs/decisions-log.md))
4. **One stream per screen by default.** Every playback goes through the `PlaybackController` lease; release before the next start; no preview, prefetch or second `<video>` unless a feature is designed for more than one stream. Such a feature **tries** (the account's `maxConnections` is a hint, not a gate: some providers accept more than they report), falls back to one stream on a refusal, a hang or a cut with plain words ("your provider allows only one screen at a time"), and gives way to the household's other screens. `ACCOUNT_BUSY` is always handled. ([ADR-0005](docs/adr/0005-player-abstraction-and-capability-table.md), [OD-10](docs/decisions-log.md))
5. **Never a full catalogue list on a device.** Lists load one category at a time; `listAllItems` exists only under `server/`; the per-profile byte guard (`CATEGORY_TOO_LARGE`) stays on. ([ADR-0004](docs/adr/0004-source-provider-plugin-interface.md) §5, §7)
6. **No secure-context APIs:** no service worker, Cache Storage, `crypto.subtle`, `crypto.randomUUID`, Clipboard API, `navigator.storage.persist/estimate`, Wake Lock. Lint rule `salon/no-secure-context-api`. ([ADR-0013](docs/adr/0013-no-secure-context-baseline.md))
7. **Plain HTTP is the baseline.** Every origin is `http://`, and the provider is HTTP-only. Add no HTTPS-only assumption; HTTPS mode is deferred. ([ADR-0013](docs/adr/0013-no-secure-context-baseline.md), [ADR-0018](docs/adr/0018-https-mode-deferred.md))
8. **Engine floor: Chromium 79** (and iOS Safari 16) until the owner's device test says otherwise: ES2019 output, TS `lib` ES2020, compat lint, es-check, no flexbox `gap`, logical longhands only. ([03 §1.3](docs/03-architecture.md), [04 §1.6](docs/04-tech-stack.md))
9. **QA account on staging only.** Staging is the `:8080` origins; household accounts live on production only. The single exception was the G0a probe at `/probe/` in Step A, no longer used (OD-08). ([OD-02 D-8](docs/decisions-log.md), [06 §3.9](docs/06-infrastructure.md))
10. **gzip only:** precompressed `.gz`, never `.br` (browsers don't offer Brotli over plain HTTP). ([ADR-0015](docs/adr/0015-toolchain-and-build-floor.md), [04 B5](docs/04-tech-stack.md))
11. **CSP:** no inline scripts, no `style="…"` attributes in HTML, no `eval` or `new Function`; `worker-src 'self'` (no `blob:` workers, the hls.js worker is self-hosted); `media-src` keeps `blob:` for MSE. Any CSP violation fails tests. The probe has its own stricter CSP. ([03 §7.3](docs/03-architecture.md))
12. **Credentials never in logs.** Log only through the `Logger` port (it redacts). Never log or store a stream URL (`PlaybackSource.url`). No credentials in routes, library records, fixtures or reports. Lint rule `salon/no-raw-stream-url-log`. ([03 §6.6, §7](docs/03-architecture.md))
13. **No real provider in automated tests.** CI and E2E use the mock provider and anonymised fixtures only. ([07 DL-7](docs/07-delivery-plan.md))
14. **The server belongs to the owner.** Nothing runs on `pve1` or as root in a container except through `infra/bin/infra-push.sh`, in an owner-approved window, with a transcript. App deploys by the unprivileged `deploy` user are pre-approved. ([OD-02 D-6, D-16](docs/decisions-log.md), [06 §8.1](docs/06-infrastructure.md))
15. **No new dependency without the tech lead**, and every version at least 14 days old ([toolchain-lock](docs/toolchain-lock.md)). Ports change only through an ADR, contracts only through a contract PR.
16. **Say UNVERIFIED** for anything nobody has tested. Never guess silently.

**The Android app** keeps all these rules ([ADR-0021](docs/adr/0021-android-app.md)) and adds:
- **to 4:** a second lock, in the app. One player; a new `load` closes the old stream before it opens; the app stops by itself 2 s after it is hidden (not in picture-in-picture or sound only), when the page reloads and when its renderer is lost.
- **to 8:** the app's own page needs WebView 83. Shared code keeps Chromium 79.
- **to 11:** the app sends the CSP itself, with `connect-src 'self'`: the page and its worker call the provider only through `/native/` and the bridge. Posters still load directly.
- **to 12:** nothing from the page reaches Logcat. A bridge message is logged by its type and number only; `NATIVE_SECRET_TYPES` lists those that carry a secret. A stream's address is only in the two messages that play it (`player.load`, `app.openExternal`).
- **to 15:** Gradle's versions follow the same 14 days (ADR-0021 §10). The bridge's messages are a contract: `core/ports/native.ts`, contract PR only.

## Repository layout
```
docs/               planning set 00–08, adr/, decisions-log.md, toolchain-lock.md, briefs/,
                    09-gate0-results.md (written after Step A),
                    design/ (the look's pictures, icons and ornaments; everything in them is invented, never in a build)
infra/              the server as code: render.sh, bin/infra-push.sh, runbook/ (steps 1–12, v0.2/E1–E2),
                    ct/salon/ (Caddyfile, nftables, units, salon-activate), proxmox/, tailscale/
tools/gate0-probe/  hand-written G0a probe page (no build step, ES5, imports nothing from the workspace); unused since OD-08
--- created from v0.1 M0 on (FND-03; full tree in docs/04 §7.1) ---
packages/           @salon/core (framework-free, no DOM), focus, ui, platform-web, test-fixtures;
                    platform-android (the app's side of the page) arrives with AND-03
apps/               web (composition root, data worker), android (the Android app, ADR-0021; arrives with AND-02)
server/             companion (v0.2)
e2e/                Playwright projects and helpers
tools/              gates, lint rules, fixture tools, git-hooks/pre-push, smoke tests, provider-probe/
```

## Lanes (who writes where; details in docs/07 §7, path lookup in [docs/lanes.md](docs/lanes.md))
| Lane | Agent | Writes |
|---|---|---|
| L1 Toolchain and infra | OPS | root config, `.github/`, `tools/` gates and lint rules, `tools/smoke-*`, `infra/`, `scripts/`, the catalog and lockfile |
| L2 Core data | BE-1 | `core/sources`, `core/data`, `core/rpc`, `core/worker`, `platform-web/db`, the platform-web fetch transport and web `Clock` (`CORE-04d`), `apps/web/src/data-worker.ts`, `packages/test-fixtures` (with the mock provider), `tools/make-test-media` |
| L3 Core domain and services | BE-2 | `core/domain` (not `ids`), `core/search`, `core/schemas`, `core/app` (not `playback`) |
| L4 Companion (v0.2) | BE-1, BE-2 | `server/companion` |
| L5 Shell, focus, design system | FE-1 | `packages/focus`, `ui/shell`, `ui/components`, `ui/virtual`, `ui/styles`, `ui/icons`, the i18n aggregator, `apps/web/src/main.ts`, `index.html`, the `e2e/` harness |
| L6 Features | FE-2, FE-3 | `ui/features/<id>/**` (with `messages.en.ts` and `messages.fr.ts`) and their E2E specs |
| L7 Playback and platform | PLT | `core/app/playback`, `core/capabilities` (data), `platform-web` (not `db`, the fetch transport or the web `Clock`), `apps/android`, `packages/platform-android` (ADR-0021) |
| L8 LG | WOS | nothing alone: LG data through PLT, pointer mode through FE-1 |
| L9 QA | **no agent** ([OD-08](docs/decisions-log.md): the owner tests the real app) | Its paths are written by the lane that needs them: `packages/test-fixtures` (with the mock provider) and `tools/make-test-media` by L2, the `e2e/` harness by L5, `tools/smoke-*` by L1, `docs/qa/` and `docs/09-gate0-results.md` by the orchestrator. `tools/{record-fixtures,anonymise-fixtures,gate0-probe,provider-probe}` are not run or built. |
| Contracts | TL | `core/ports`, `core/domain/ids`, Data API types (`core/data/api.ts`), `core/app/catalogue.ts`, error codes (contract PR only) |

## Commands
Available now:
- `pnpm install` (Node 26.13.1 comes through `devEngines`; use `pnpm dlx`/`pnpm view`, not `npx`/`npm`, inside the repo: npm refuses the exact Node pin with `EBADDEVENGINES`).
- `pnpm setup:hooks` once per clone, then the pre-push hook runs `pnpm verify:fast` (format, lint, types, dependency rules, `SEC-08` on fixtures and on every tracked file, affected unit tests) and refuses pushes to `main`. `FND-06`.
- `pnpm verify` before every PR (all of the above plus every unit test with coverage). `FND-06`.
- `pnpm build` then `pnpm build:check` (es-check, `SEC-08` on `dist/`, gzip budgets, `.gz` only). `pnpm build:test` for test-mode builds. `FND-07`, `FND-08`.
- `pnpm knip` (unused code; runs nightly in CI). `FND-09`.
- `pnpm build:test && pnpm companion:dev` (`CMP-01`): serves the test build with the server's CSP and passes `/api/*` to the companion, on loopback only. `127.0.0.1` and `localhost` are two origins, so one browser can play the TV and the phone ([server/companion/README.md](server/companion/README.md)).
- CI (GitHub Actions, `FND-09`): `ci.yml` runs `pnpm verify`, `pnpm build` and `pnpm build:check` on every PR and push to `main`; `pr-title.yml` checks the PR title; `nightly.yml` adds knip, `pnpm audit` and the Chromium 79 / key 461 checks; `release.yml` (by hand) uploads `dist/web` and `dist/companion` as artifacts. CI holds no secret and deploys nothing.
- `scripts/deploy.sh --channel staging|prod [--dry-run]` (`INF-2`): **orchestrator only**. Staging deploys by the `deploy` user are pre-approved; production only after the G0a probe is removed (`GZ-09`), with a `buildId` staging has shown.
- `pnpm smoke:old-chromium` (GT-1: Chromium 79 headless takes CDP keys) and `pnpm smoke:key-461` (GT-4); also nightly in CI. `GZ-04`.
- `infra/bin/build-box.sh -- <command>` runs a heavy command (`pnpm verify`, coverage, a build) on the build container instead of the laptop, and `SALON_BUILD_BOX=1 git push` runs the pre-push checks there, or, when it is busy, only `SEC-08` and Prettier on the changed files, on the laptop: CI runs the rest ([OD-18](docs/decisions-log.md), [06 §1.8](docs/06-infrastructure.md)). Exit 75: it isn't available, use the laptop.
- `./infra/bin/infra-push.sh [--dry-run] <step> <script>`: **orchestrator only**, in an approved window.
- `node tools/gate0-probe/dev-serve.mjs` and `node tools/gate0-probe/decode-reports.mjs <logs>` (unused since OD-08).

Not yet: `pnpm e2e` (`QA-03`), `pnpm release` (`REL-05`).

## Git and pull-request workflow
1. The orchestrator gives you **one Ready item**: its brief, lane and reviewer.
2. Branch from `main` as `<type>/<id>-<slug>` (for example `feat/us-20-zapping`), in your own git worktree. One item per branch.
3. An L item with design judgment starts with a **design PR** (interfaces and tests, no implementation) that the tech lead reviews.
4. Implement with tests, stay inside your lane's folders, run `pnpm verify` until it's green.
5. Open a PR to `main` on GitHub (public repo `salon`, [OD-12](docs/decisions-log.md); the private `salon-archive` holds the history before it). Title in Conventional Commits form (`feat(ui): …`), body with `Refs: <ID>` and the template checklist ([.github/pull_request_template.md](.github/pull_request_template.md)). Screenshots use mock data only. Defects use the Bug issue form; the owner's device tests use the checklists in [docs/qa/](docs/qa/).
6. CI must be green (while GitHub refuses the jobs before the switch to the public repository, the reviewer's local gates stand in: [OD-12](docs/decisions-log.md) item 3). **A different agent reviews** and ends a `gh pr review --comment` with `Verdict: approve` or `Verdict: changes`.
7. **Only the orchestrator merges** (squash). Never push to `main`, never force-push another agent's branch, never merge your own PR.
8. After the merge, the orchestrator deploys `main` to staging (`:8080`). The owner tests it there: the web app first, the TVs when the owner chooses (OD-08).

## Briefs, Ready and Done
- Every item has a brief, `docs/briefs/<ID>.md`, at most two pages; the template is [docs/briefs/README.md](docs/briefs/README.md).
- Definition of Ready and Definition of Done: [docs/07 §8](docs/07-delivery-plan.md). Done includes "live on the staging origin". Staging runs the companion since `INF-7` (2026-12-21). Production has none until its first promote: its `/api/*` answers 502.

## When unsure
Stop and ask the orchestrator. Mark it UNVERIFIED. Don't widen scope: a new idea goes to the backlog as v0.2 or Later, never into the current PR.
