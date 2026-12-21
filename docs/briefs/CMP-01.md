# CMP-01: the companion skeleton

| | |
|---|---|
| Release / milestone | v0.2 V2.0, built in round 14 (OD-16) |
| Priority, size | M; M |
| Lane, author | L4 Companion; BE-1, with OPS's `scripts/deploy.sh`, `tools/`, the root config and the lockfile as listed edits |
| Reviewer | A different agent; the TL also reviews (security: the guards; the first server dependencies) |
| Design PR first? | no: ADR-0010 and ADR-0016 fix the design |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-21, from 07 §5 row 2, ADR-0010, ADR-0011 §6, ADR-0016, 06 §3.5, §3.9, §5.2, §8.5 and OD-16; review: TL |
| Status | In review (PR #TBD) |

## 1. Goal
The Node server that the phone-to-TV login (`CMP-02`) and later the search index are added to: every
guard, limit and log rule in place, two routes, its bundle and its deploy. It is built and tested
without the home server; `INF-7` installs it there. Until then `/api/*` stays 404 and the web app
works as before.

## 2. Acceptance criteria (copied, then the round's checks)
- **07 §5 row 2:** "Companion skeleton: Fastify 5; guards (address allowlist, a `Host` allowlist of the instance's own two origins, `Origin` + JSON, body and rate limits); redacting logger; `health` (reports the running `buildId`) and `capabilities`; Rolldown bundle; `inject()` tests; `deploy.sh` uploads the companion part"
- **07, round 14, row 31:** "without the server: `capabilities` answers `handoff: false` until row 32"
- **US-58 AC3** (`SEC-03`): "From v0.2, the companion API refuses any request that doesn't come from the home LAN range or the tailnet range (`100.64.0.0/10`)."
- **US-62 AC5:** "(v0.2) The companion runs as two instances, production and staging, deployed, promoted and rolled back the same way. Staging never receives household credentials, only the QA account (OD-02 D-8)." Here: the settings, the build and the deploy; the instances themselves are `INF-7`'s.
- **04 §6.7:** "Guards: 100 % of the rules have a test"; `server/companion` coverage 85 % lines, 80 % branches.
- **The round's task:** `deploy.sh` still deploys web only when the channel has no companion, and `--dry-run` keeps working; `pnpm build` and `build:check` build and check the companion too, SEC-08 included; one command for the screen checks of `US-05a` and `US-05b`; the web app keeps working with `/api/*` at 404.

## 3. Contracts and types
Frozen, consumed as is: `ServerCapabilities` (`core/ports/companion.ts`), `ServerCapabilitiesSchema`
and `parseWith` (`core/schemas`), `createRedactor` (`core`). New, inside `server/companion`:
```ts
interface CompanionModule {
  readonly name: string;                    // the path under /api/v1, and `module` in the logs
  readonly feature?: keyof ServerCapabilities['features'];   // true in /capabilities while it runs
  readonly routes: (app: FastifyInstance, context: ModuleContext) => void;
}
```
- `GET /api/v1/health` → `{ status: 'ok', instance, version, buildId, uptimeSeconds, memory: { rssBytes, heapUsedBytes } }`
- `GET /api/v1/capabilities` → `{ apiVersion: 1, buildId, serverTime, features: { handoff: false, … }, appOrigins: { lan, tailnet? } }`
- Every refusal and error → `{ error: '<code>', fields?: string[] }`: 400 `bad-request` or `invalid-body`, 403 `address-not-allowed` or `origin-not-allowed`, 404 `not-found`, 413 `body-too-large`, 415 `json-required`, 421 `unknown-host`, 429 `rate-limited`, 500 `internal`.
- Settings: the names of `infra/ct/salon/etc/salon/{prod,staging}.env`, unchanged (list: `server/companion/README.md`).
- The artefact: `dist/companion/{server.mjs,node_modules,version.json}`, as `salon-activate` expects.

## 4. Doc sections that apply
- ADR-0010 §1–4, ADR-0016 §1–3: modules, guards, bundle, unit. ADR-0011 §6: idle memory.
- 03 §3.4.8 (capabilities), §6.7 (log fields), §7.2–7.5 (guards, limits).
- 06 §3.5 (unit and settings), §3.9 (channels), §5.2 (deploy), §8.5 (E1, E2).

## 5. Files and lane
- **May write:** `server/companion/**`.
- **Listed edits (L1):** `scripts/deploy.sh`; `tools/check-companion-build.ts` (new), `tools/sec08-scan.ts`, their tests and `tools/deploy.test.ts`; root `package.json`, `tsconfig.json`, `vitest.config.ts`; `pnpm-lock.yaml`. Docs: 04 §5.2, 06 §5.2, the toolchain lock's status.
- **Must not touch:** `core/ports`, `core/schemas`, `infra/**`, `apps/web`, docs/07, ADR text, `AGENTS.md`.

## 6. Dependencies
`CORE-01` (ports and schemas), `CORE-12` (the client that reads `capabilities`), `INF-2` (`deploy.sh`, `salon-activate`): Done. Not `INF-7`.

## 7. Test plan
- **`inject()`:** each guard alone and in order, from the LAN, the tailnet (IPv4 and IPv6), loopback and outside; a forged `X-Forwarded-For`; each limit; both routes; `CORE-12`'s own client reads `capabilities`.
- **Logs:** a module that logs its body, a token and a URL in every way it can: none reaches a line.
- **Start:** a missing or wrong setting names the variable, never its value; SIGTERM ends with 0.
- **Build:** `check-companion-build` starts the real bundle on loopback and reads its `buildId`.
- **Deploy:** the plan of each mode; a run against stand-ins with and without the companion, `--web-only`, a promote.
- **On the server (with `INF-7`):** the unit's sandboxing (GI-3), a real deploy with the companion part, a broken build put back.

## 8. Budgets
Idle at most 100 MB resident (ADR-0011 §6): 82 MB measured on the laptop, 3 s after the start; `QA-15` gates it. Web budgets: not affected.

## 9. Privacy and safety notes
Rules 2, 7, 12 and 14 are at risk. The settings hold the household's addresses and tailnet name: an
error names the variable only. Logs hold route templates, never a URL, body, header or address. It
listens on loopback only and refuses any other address at the start.

## 10. Out of scope
The handoff (`CMP-02`), the index and its outbound guard (`CMP-03a`), the QA sink (`GZ-02`), the memory benchmark (`QA-15`), installing anything on the server (`INF-7`).

## 11. Open points
- **Loopback clients are allowed (TL):** US-58 AC3 names the LAN and the tailnet; `salon-activate` and the health check ask through Caddy from the server itself.
- **A URL the router can't read** gets one fixed 400 before the guards run, from any address (TL).
- **UNVERIFIED** until `INF-7`: the bundle under the unit's sandboxing on CT 110, and behind the real Caddy.
