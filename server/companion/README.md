# The companion

The small Node server behind Caddy that answers `/api/*` ([ADR-0010](../../docs/adr/0010-home-server-services.md), [ADR-0016](../../docs/adr/0016-companion-server-stack.md)). Today it says that it runs and what it can do; the phone-to-TV login (`CMP-02`) and the search index (`CMP-03a`) are modules added to it. The web app works without it: `/api/*` answering 404 means "no companion".

| Route | Answer |
|---|---|
| `GET /api/v1/health` | `status`, `instance`, `version`, `buildId`, `uptimeSeconds`, `memory` |
| `GET /api/v1/capabilities` | `ServerCapabilities` ([03 §3.4.8](../../docs/03-architecture.md)): every feature `false` until its module runs; `appOrigins` from the settings |

A refusal or an error is `{ "error": "<code>" }` (`src/errors.ts`), never a message.

## On the laptop: the screens that need `/api/*`

```sh
pnpm build:test && pnpm companion:dev
```

It serves the test build as Caddy does (same CSP) and passes `/api/*` to the companion, run from source in the same process. Loopback only. Restart it after a change to the companion; rebuild after a change to the web app.

- **Two devices in one browser:** `http://127.0.0.1:4180` and `http://localhost:4180` are two origins with separate storage. Use one as the TV and the other as the phone. In `capabilities`, the first is the `lan` origin and the second the `tailnet` one.
- **An account:** `pnpm mock:provider --accounts a,b,c` in another terminal prints addresses and logins to type in. Never a real account.
- **Without a companion:** `pnpm companion:dev --no-companion` answers 404 to `/api/*`, as staging does before `INF-7`.
- `--port <n>` takes another port, `--dir <folder>` another web build. Stop it with Ctrl+C, or `kill` the PID it prints.

## Settings

Environment variables, from `/etc/salon/<instance>.env` on the server ([06 §3.5](../../docs/06-infrastructure.md); templates in `infra/ct/salon/etc/salon/`). None is a secret. The companion refuses to start on a missing or wrong one, and names the variable, not its value.

| Variable | Meaning |
|---|---|
| `SALON_INSTANCE` | `prod`, `staging` or `dev` |
| `SALON_LISTEN_HOST`, `SALON_LISTEN_PORT` | Where it listens. Loopback only: Caddy is in front. Port 0 takes any free one |
| `SALON_TRUSTED_PROXY` | Whose `X-Forwarded-For` it believes. Loopback only |
| `SALON_LAN_CIDRS`, `SALON_TAILNET_CIDRS` | The client networks it answers, separated by commas; no prefix shorter than 8 |
| `SALON_ALLOWED_HOSTS` | The `Host` values of this channel, separated by commas |
| `SALON_APP_ORIGINS` | This channel's origins, the LAN one first, then the tailnet ones |

Set on the server and not read here yet: `SALON_ENTRY` (read by the systemd unit), `SALON_STATE_DIR` and `SALON_INDEX_*` (`CMP-03a`), `SALON_QA_SINK` (`GZ-02`).

## What every request passes

1. **Client address:** the LAN, the tailnet, or the server itself (`salon-activate` and the health check ask through Caddy from loopback). Otherwise 403.
2. **`Host`:** one of the channel's own. Otherwise 421.
3. **`Origin`,** when the request has one: one of the channel's own. Otherwise 403.
4. **JSON:** any method but `GET`, `HEAD` and `OPTIONS` needs `Content-Type: application/json`. Otherwise 415.
5. **Limits** (`src/limits.ts`): a body of 1 KB, 300 requests a minute per address, 10 s to send a request. A route sets its own with `bodyLimit` and `config.rateLimit`. Keep `ipv6Subnet: 128` there: all tailnet devices share one IPv6 /64.

**Logs:** one line per request, with the route's template, never the URL, a body, a header or an address. `src/log.ts` masks what a module logs by mistake; a module still logs no body and no credential.

## Adding a module

Write `src/modules/<name>.ts` as a `CompanionModule` and add it to `MODULES` in `src/modules/index.ts`. Its routes are under `/api/v1/<name>`, behind everything above. Its `feature` turns `true` in `capabilities`, which is what shows its screens. Give each body a Valibot schema from `@salon/core/schemas` in the route's `schema.body`: a body that fails answers 400 with the names of the fields.

## Build and deploy

- `pnpm build` writes `dist/companion/`: `server.mjs` (our code and `@salon/core`), `node_modules` (Fastify and its packages) and `version.json`, the web build's own, so one release has one `buildId`.
- `pnpm build:check` starts that build, reads its `buildId` from `health` and stops it. SEC-08 scans `server.mjs`.
- `scripts/deploy.sh` uploads it with the web app when staging has the companion installed, and deploys web only otherwise or with `--web-only`.
- `node server/companion/src/main.ts` runs it alone from source, with the variables above set.
