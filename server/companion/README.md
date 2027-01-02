# The companion

The small Node server behind Caddy that answers `/api/*` ([ADR-0010](../../docs/adr/0010-home-server-services.md), [ADR-0016](../../docs/adr/0016-companion-server-stack.md)). It says that it runs and what it can do, carries accounts from a phone to a TV, builds and searches the index of an account, and answers its smart categories ([its design](src/modules/search-index/DESIGN.md)). The web app works without it: `/api/*` answering 404 means "no companion".

| Route | Answer |
|---|---|
| `GET /api/v1/health` | `status`, `instance`, `version`, `buildId`, `uptimeSeconds`, `memory`, `counts` (`handoffCodes`: the open codes; `indexes`: the finished files; `indexBuilds`: 1 while one runs; `residentIndexes`, `residentIndexMb`: those in memory; `peopleKb`: what the actors' pages have asked for). With `SALON_TMDB=1` also `tmdbKey`: `present`, `missing` or `refused` (by TMDB) |
| `GET /api/v1/capabilities` | `ServerCapabilities` ([03 §3.4.8](../../docs/03-architecture.md)): a feature is `true` while its module runs; `appOrigins` from the settings |
| `POST /api/v1/handoff/sessions` | The TV: `{ code, pollToken, expiresAt }`; 503 while 16 codes are open. The body is `{}` |
| `PUT /api/v1/handoff/sessions/:code` | The phone, with the envelope: 204; 404 unknown, ended or read; 410 already sent to, not read yet; 429 after 5 wrong codes in a minute |
| `GET /api/v1/handoff/sessions/:code` | The TV, with `X-Poll-Token`: 204 while nothing has come, then 200 with the envelope, once; 404 otherwise |
| `POST /api/v1/index/builds` | An account's `{ type, config, secrets }`: 202 a build runs, 200 `ready` or `failed`; 503 while another account's build runs. With `onceADay: true`, when nobody asked for it (`US-72`): 409 with `Retry-After` when the provider's server had its build of the day |
| `GET /api/v1/index/:indexId` | How that index is: `state`, `step`, `builtAt`, `counts`, `error`; 404 when there is none |
| `POST /api/v1/index/builds/:indexId/cancel` | 204, once no build of it runs. The body is `{}` |
| `POST /api/v1/index/:indexId/search` | A `SearchRequest`: 200 with `SearchResults`; 404 when there is no index |
| `POST /api/v1/index/:indexId/titles` | A `TitlesRequest`, a smart category's filter or what one of Salon's own categories asks (`salonTitles`, `US-72`): 200 with a `TitlesPage`, the newest first, 100 at most; 404 when there is no index, or one from before the filters (format 1). Also by where the titles were made, and the best first (`titleOrigins`, `US-74`); with an actor, and the newest year first (`people`, `US-75`): then 503 while the film database is silent |
| `POST /api/v1/index/:indexId/shelves` | A `ShelvesRequest`: 200 with `Shelves`, how many films, or series, are in each group of origin, region and year (`US-74`); 404 as for the titles |
| `POST /api/v1/index/:indexId/cast` | `{ kind, itemId }`: 200 with a `Cast`, who plays in that title (`people`, `US-75`), asked of the film database at that moment; 404 as for the titles; 503 while it is silent, with `Retry-After` when it says how long |
| `GET /api/v1/people/:person` | Who that is, by the ID that a cast gave: 200 with `{ name, hasPhoto }`; 404 for nobody; 503 as above |
| `GET /api/v1/people/:person/photo` | `?size=row` or `window`: 200 with `{ type, data }`, a JPEG in base64 from the film database's image server, 500 KB at most; 404 for nobody and for no photo; 503 as above. 600 a minute from one address, counted apart |
| `GET /api/v1/index/:indexId/categories/:kind/:categoryId/items?offset=0&limit=500` | A page of a category: 200 with a `CategoryItemsPage`; 404 when there is no index |

A refusal or an error is `{ "error": "<code>" }` (`src/errors.ts`), never a message.

## On the laptop: the screens that need `/api/*`

```sh
pnpm build:test && pnpm companion:dev
```

It serves the test build as Caddy does (same CSP) and passes `/api/*` to the companion, run from source in the same process. Loopback only. Restart it after a change to the companion; rebuild after a change to the web app.

- **Two devices in one browser:** `http://127.0.0.1:4180` and `http://localhost:4180` are two origins with separate storage. Use one as the TV and the other as the phone. In `capabilities`, the first is the `lan` origin and the second the `tailnet` one.
- **An account:** `pnpm mock:provider --accounts a,b,c` in another terminal prints addresses and logins to type in. Never a real account.
- **Search, before it has a screen:** `pnpm build:test && pnpm companion:search` starts its own mock provider, companion and browser, searches in French and in Arabic, stops the companion, and prints how long each text took. It ends with 1 when the cards aren't the right ones. `--slower 6` slows the page six times.
- **Without a companion:** `pnpm companion:dev --no-companion` answers 404 to `/api/*`, as staging did before `INF-7`.
- `--port <n>` takes another port, `--dir <folder>` another web build. Stop it with Ctrl+C, or `kill` the PID it prints.

## Its memory

```sh
pnpm build && pnpm companion:memory
```

It starts the built companion with the production unit's Node flags, and compares its memory with the budget in [ADR-0011 §6](../../docs/adr/0011-whole-catalogue-search-index.md): idle, during an index build of a generated catalogue, with as many indexes in memory as it keeps, and during a build beside searches. It also judges the time to reload an index, a hundred searches in five accounts (French, English, Arabic), the first and the last pages of five smart categories there, the rails of films and series, and the size of the answers. All of it goes over the API. Two to three minutes, Linux only; it ends with 1 above any limit. The times are wall-clock times: on a busy laptop they can be ten times longer. `pnpm companion:memory --large-account` takes invented names with the sizes of the largest account measured. CI runs it on pull requests that touch the companion, the sources or the text rules, and every night. It isn't a required check.

`pnpm build && pnpm companion:films` does the same for a pass of the film database (`CMP-06`): 133,647 invented titles in five accounts, a stand-in for TMDB on this machine, and a person who searches and opens rails meanwhile. The memory of the actors' pages is full when it starts. Two minutes; by hand, not in CI. `--household`: 600,000 titles in twenty accounts, all written again; five minutes.

`pnpm build && pnpm companion:household` types a few words, letter by letter, in an invented household of twenty accounts, and says how long each letter takes until the last account has answered. It judges nothing. Two minutes at most; Linux only, by hand.

## The handoff

[ADR-0012](../../docs/adr/0012-phone-to-tv-account-handoff.md); `src/modules/handoff.ts`. The envelope is `{ v: 2, enc: 'none', accounts: [{ sourceType, nickname?, config, secrets }] }`, 1 to 40 accounts, 64 KB at most. It stays in memory until the TV reads it, 10 minutes after the code was given at most, and a restart loses it. It is never logged and never on disk.

One side can be tried without the other. With `pnpm companion:dev` running:

```sh
api=http://127.0.0.1:4180/api/v1/handoff/sessions
json='Content-Type: application/json'
curl -X POST -H "$json" -d '{}' $api                        # the TV: a code and its token
curl -X PUT -H "$json" -d @envelope.json $api/CODE          # the phone
curl -i -H 'X-Poll-Token: TOKEN' $api/CODE                  # the TV: 204, or the accounts
```

On the laptop both sides have one address, so 5 wrong codes make both wait a minute.

## The search index

[ADR-0011](../../docs/adr/0011-whole-catalogue-search-index.md) §1; `src/modules/search-index/`, whose [DESIGN.md](src/modules/search-index/DESIGN.md) has the states, the limits and the reasons. A worker reads the whole catalogue and writes `<indexId>.rows`; the login ends with it, and neither the file, the log nor an answer holds it. One build at a time. A search reads the file into memory, where the last ones used stay.

With `pnpm companion:dev` running, and `pnpm mock:provider` in another terminal for an address and a login:

```sh
api=http://127.0.0.1:4180/api/v1/index
json='Content-Type: application/json'
curl -X POST -H "$json" -d '{"type":"xtream","config":{"baseUrl":"http://127.0.0.1:PORT"},"secrets":{"username":"USER","password":"PASS"}}' $api/builds
curl $api/INDEX_ID                                          # building, then ready
curl -X POST -H "$json" -d '{}' $api/builds/INDEX_ID/cancel
curl -X POST -H "$json" -d '{"q":"a","kinds":["movie"],"excludeCategoryIds":{},"includeAdultItems":false,"limitPerKind":5}' $api/INDEX_ID/search
curl -X POST -H "$json" -d '{"kind":"movie","where":{"ratingMin":7},"excludeCategoryIds":[],"includeAdultItems":false,"offset":0,"limit":5}' $api/INDEX_ID/titles
curl -X POST -H "$json" -d '{"kind":"movie","where":{},"excludeCategoryIds":[],"includeAdultItems":false}' $api/INDEX_ID/shelves
```

Loopback is for `companion:dev` alone: on the server the build asks public addresses only.

## Settings

Environment variables, from `/etc/salon/<instance>.env` on the server ([06 §3.5](../../docs/06-infrastructure.md); templates in `infra/ct/salon/etc/salon/`). None is a secret; two name the file that holds one. The companion refuses to start on a missing or wrong one, and names the variable, not its value.

| Variable | Meaning |
|---|---|
| `SALON_INSTANCE` | `prod`, `staging` or `dev` |
| `SALON_LISTEN_HOST`, `SALON_LISTEN_PORT` | Where it listens. Loopback only: Caddy is in front. Port 0 takes any free one |
| `SALON_TRUSTED_PROXY` | Whose `X-Forwarded-For` it believes. Loopback only |
| `SALON_LAN_CIDRS`, `SALON_TAILNET_CIDRS` | The client networks it answers, separated by commas; no prefix shorter than 8 |
| `SALON_ALLOWED_HOSTS` | The `Host` values of this channel, separated by commas |
| `SALON_APP_ORIGINS` | This channel's origins, the LAN one first, then the tailnet ones |
| `SALON_INDEX_DIR` | The folder of the search indexes. Made at the first start, 0700, when the folder around it is there |
| `SALON_INDEX_DISK_BUDGET_MB` | The room they may take: above it the longest unused goes first |
| `SALON_INDEX_HMAC_KEY_FILE` | The file with the key that signs their IDs, 32 bytes or more. With a new key every index is built again |
| `SALON_TMDB` | 1: the film database TMDB is used (`CMP-06`), by a release whose About has its notice and logo. Absent, empty or 0: off, and what came from it is deleted at the start |
| `SALON_TMDB_TOKEN_FILE` | Read with 1 only: the file with its key, which the owner types with `salon-tmdb-key`. Missing: a warning at each start and in `health`, and the companion runs |

Set on the server and not read here yet: `SALON_ENTRY` (read by the systemd unit), `SALON_STATE_DIR`, `SALON_QA_SINK` (`GZ-02`).

## What every request passes

1. **Client address:** the LAN, the tailnet, or the server itself (`salon-activate` and the health check ask through Caddy from loopback). Otherwise 403.
2. **`Host`:** one of the channel's own. Otherwise 421.
3. **`Origin`,** when the request has one: one of the channel's own. Otherwise 403.
4. **JSON:** any method but `GET`, `HEAD` and `OPTIONS` needs `Content-Type: application/json`. Otherwise 415.
5. **Limits** (`src/limits.ts`): a body of 1 KB, 300 requests a minute per address, 10 s to send a request. A route sets its own with `bodyLimit` and `config.rateLimit`. Keep `ipv6Subnet: 128` there: all tailnet devices share one IPv6 /64.

**Logs:** one line per request, with the route's template, never the URL, a body, a header or an address. `src/log.ts` masks what a module logs by mistake; a module still logs no body and no credential.

## Adding a module

Write `src/modules/<name>.ts` as a `CompanionModule` and add it to `MODULES` in `src/modules/index.ts`. Its routes are under `/api/v1/<name>`, behind everything above. Its `features` turn `true` in `capabilities`, which is what shows their screens. A number it adds to `counts` shows in `health`. Give each body a Valibot schema from `@salon/core/schemas` in the route's `schema.body`: a body that fails answers 400 with the names of the fields.

## Build and deploy

- `pnpm build` writes `dist/companion/`: `server.mjs` (our code and `@salon/core`), `index-worker.mjs` (the same for the worker of an index build, `CMP-03a`), `tmdb-worker.mjs` (for the one that asks the film database, `CMP-06`), `node_modules` (Fastify and its packages) and `version.json`, the web build's own, so one release has one `buildId`.
- `pnpm build:check` runs the two workers alone, then starts that build, reads its `buildId` from `health` and stops it. SEC-08 scans the three bundles.
- `scripts/deploy.sh` uploads it with the web app when staging has the companion installed, and deploys web only otherwise or with `--web-only`.
- `node server/companion/src/main.ts` runs it alone from source, with the variables above set.
