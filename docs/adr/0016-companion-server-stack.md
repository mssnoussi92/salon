# ADR-0016: Companion server stack

- **Status:** Accepted (2026-12-07), §2 amended 2026-12-22 (the bundle's name). The companion arrives in **v0.2**; v0.1 runs Caddy only (OD-03).
- **Related:** ADR-0002 (TypeScript everywhere), ADR-0003, ADR-0010 (home server services), ADR-0011 (memory budget), ADR-0012; architecture §2.4, §6.7, §7; PRD §5.10, `SRV-*`; tech stack §5; [`toolchain-lock.md`](../toolchain-lock.md); CTO C-1, C-6, M-2, M-4

## Context
- ADR-0010 left the choice of the Node HTTP framework to the tech lead.
- The companion is small: about 12 routes across `health`, `capabilities`, `handoff`, `index` (search and paged categories) and the staging-only `qa` sink in v0.2, plus `sync` and relay control Later.
- It needs:
  - **schema validation** with per-route body limits
  - **per-address rate limits**
  - a **redacting JSON logger** to journald
  - short request/response handling only: handoff uses 2-second polling (ADR-0012), so no long-poll; SSE only Later for sync presence
  - a client address that's trustworthy behind Caddy (the address allowlist)
  - two instances (production and staging) in one CT, each under its own `MemoryMax` (ADR-0011 budget table)
  - CPU-heavy index builds that don't block the API
- It must reuse `@salon/core` (the Xtream adapter, the search matcher, the language classifier, the schemas).

## Decision
1. **Node.js 26 LTS + Fastify 5** (exact pins in `toolchain-lock.md`) with:
   - `@fastify/rate-limit`
   - pino (built into Fastify) with `redact`
   - `trustProxy` limited to `127.0.0.1`
   - one Fastify plugin per companion module (`/api/v1/<module>`)
   - Valibot schemas from `@salon/core/schemas`, through `setValidatorCompiler`
   - index builds in a **`worker_threads`** worker with `resourceLimits` (ADR-0011 §1)
2. **Packaging and runtime:**
   - **Rolldown** bundles the server code **with the workspace packages** into `dist/companion/server.mjs`.
   - Third-party runtime dependencies stay external, installed with `pnpm deploy --prod`.
   - **Node comes from NodeSource's apt repository, one major (26.x)**, installed on CT 110 only when the companion arrives in v0.2 (CTO C-6). Security updates within the major follow the CT's update routine (infrastructure §6.2). The companion's `engines` field rejects any other major.
3. **Operations:** a **templated systemd unit `salon-companion@.service`** with the instances `prod` (port 8787) and `staging` (port 8788) (ADR-0010 §1), hardened, with `MemoryMax` and the V8 heap flag **taken from the ADR-0011 budget table**, `LimitCORE=0`, `Restart=on-failure`. Behind **Caddy 2.11** from Caddy's official apt repository (installed in Step A). Caddy:
   - lists the exact host names as site addresses (the `Host` allowlist)
   - serves `precompressed gzip`
   - proxies `/api/*` with default buffering settings (no `flush_interval -1`, since there is no long-poll)
4. **Later:**
   - Sync uses **`node:sqlite`** (built in, release candidate in Node 26), with better-sqlite3 as the fallback.
   - The relay uses **jellyfin-ffmpeg** with **VAAPI** on the UHD 630, controlled by a small Node + Fastify service in CT 111 `salon-media` and run by systemd.
5. **Not used:** Docker, PM2, nginx, PostgreSQL, Redis, an ORM, a DI container, circuit-breaker libraries.

## Consequences
- **Positive:**
  - Guards, limits and redaction mostly come from configuration rather than our own code.
  - `fastify.inject()` gives fast route tests with no socket.
  - Client and server validate with the same schemas.
  - Deploying is one file plus a small `node_modules`.
  - Node updates arrive through apt with the rest of the CT, with no tarball handling.
  - v0.1 carries no Node at all on the server.
- **Negative:**
  - Fastify (about 15 dependencies) is heavier than Hono.
  - A Fastify 6 upgrade will come eventually.
  - `node:sqlite` is not yet marked stable (Later).
  - apt can move Node within the major without our 14-day rule; accepted for an LTS line, and the deploy log records the installed version.
- **Follow-up:** infrastructure §3.5 and §3.9 write the templated unit, the env files and the deploy and rollback scripts.

## Alternatives considered
- **The official Node tarball under `/opt`, pinned by SHA-256** (the original plan): rejected (CTO C-6). It needs its own upgrade script; NodeSource apt fits the CT's update routine.
- **Debian's own `nodejs` package:** too old for Node 26 (UNVERIFIED exact version).
- **Hono 4:** smaller and built on Web standards, but rate limiting, redacting logs and body limits would be third-party or our own code.
- **Go:** rejected by ADR-0002; it would duplicate the normaliser and the matcher.
- **Running TypeScript source in production through Node type stripping:** possible, but workspace packages under `node_modules` would need an experimental flag. A bundle is simpler.

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-07 | Status set to Accepted; the companion arrives in v0.2. Node from NodeSource apt, one major, installed only in v0.2 (was a tarball under `/opt`). Templated `salon-companion@.service` with `prod`/`staging` instances; memory values come from the ADR-0011 table (was `MemoryMax=600M`). Index builds in `worker_threads`. No long-poll, so no `flush_interval -1`. Package scope `@salon/`; relay in `salon-media` (Later). | CTO C-1, C-6, M-2, M-4; OD-03; OD-04 |
| 2026-12-22 | §2 names the bundle `dist/companion/server.mjs` (was `dist/companion.mjs`): what `pnpm build` writes since `CMP-01`, and what `salon-activate` and the systemd unit expect. The decision doesn't change. | AM-25; PR #43 (`CMP-01`), question 3; `CHORE-INF7-DOCS` |
