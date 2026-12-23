# CMP-03a: Index builds on the companion

| | |
|---|---|
| Release / milestone | v0.2 V2.2 (07 §5 row 10), built early beside the new look |
| Priority, size | M; L: this design pull request, then four (§6) |
| Lane, author | L4 Companion; BE-1, with listed edits in L3 (`core/search`, `core/schemas`) and L1 (`tools/`) |
| Reviewer | The TL (07 DL-5); BE-2 for `core/search`, as the author of `US-38` |
| Design PR first? | **yes:** this brief, [`DESIGN.md`](../../server/companion/src/modules/search-index/DESIGN.md), the types, the rules that are pure functions, and the tests as `it.todo` |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-23, from 07 §5 row 10, ADR-0011, ADR-0010 and US-37; review: TL |
| Status | In review: the design (PR #91), the file (#93), the guard (#92) and the build (#98) are on `main`; the module, the last one, is PR #100 |

## 1. Goal
A device gives the companion an account's login once; the companion reads the whole catalogue, keeps a file to search in, and forgets the login. `CMP-03b` then searches that file, `CMP-05` pages from it, and `CORE-16` asks for the builds. Nothing shows on a screen: `features.searchIndex` stays `false` until `CMP-03b`.

## 2. Acceptance criteria (copied)
- **07 §5 row 10:** "in a `worker_threads` worker; `indexId` = HMAC of the host plus a catalogue fingerprint if G0-9 passed, otherwise host plus user name; reuse for 6 h; lists fetched one after another with the Xtream adapter (`role: 'server'`); outbound guard; a compact rows file with no credentials in `/var/lib/salon/<instance>/index/`; one build at a time; classifier tags at build time; clean-up after 30 days"
- **US-37 AC3:** "the device asks the companion API to build or refresh it, sending the account's credentials over the private network; the server holds the credentials **in memory only, while the build runs**; a first build for the measured catalogue finishes within **120 s**"
- **US-37 AC4:** "The index contains no credentials. Its ID is computed on the server, as an HMAC […] It's deleted after 30 days without use. It's refreshed at most once every 6 hours per account."
- **ADR-0011 §1, §6:** "If the worker runs out of memory, only that build fails"; the build peak ≤ 300 MB, a resident index ≤ 100 MB, a reload < 1 s (`QA-15` measures them).
- **AGENTS.md rule 4, OD-10 item 3:** a build never takes a connection from someone's film.

## 3. Contracts and types
**Frozen, used as is:** `IndexStatus`, `CompanionClient.index`, `SourceSecrets`, `HttpTransport`, `SourceProvider.listAllItems`. **New, the server's own:** `modules/search-index/types.ts`.

| Request | Answer |
|---|---|
| `POST /api/v1/index/builds`, `{ type: 'xtream', config, secrets }` (what `ensure` is given), 2 KB at most | 202 `building`: started, or joined when this index is being built already. 200 `ready`: built less than 6 h ago, and the provider isn't asked. 200 `failed`: the last build ended badly less than 5 min ago. 503 `build-running` with `Retry-After: 15`: another account's build runs. 400 `invalid-body` |
| `GET /api/v1/index/:indexId` | 200 with the state; 404 `not-found` |
| `POST /api/v1/index/builds/:indexId/cancel`, body `{}` | 204, also when nothing runs |

```json
{ "indexId": "…32 hex…", "state": "building", "step": "movie", "builtAt": 1798000000000, "counts": { "live": 6000, "movie": 71234, "series": 8573 } }
```
**An index can be searched whenever `builtAt` is there,** whatever the state: a refresh or a failure keeps the last good file.

**Contract change,** made by [`CORE-01e`](CORE-01e.md):
```ts
interface IndexStatus { /* … */ readonly step?: 'categories' | 'live' | 'movie' | 'series' | 'saving'; readonly error?: ErrorCode }
interface CompanionClient { readonly index: { /* … */ cancel(indexId: IndexId): Promise<void> } }
```

## 4. Doc sections that apply
ADR-0011 §1, §6, §7; ADR-0010 §3, §4; 03 §4.4, §6.7, §7.2, §7.5; 06 §3.5 (settings); [QA-15](QA-15.md) §3, §8; [US-38](US-38.md) §3, §10.

## 5. Files and lane
- **This PR writes:** `server/companion/src/modules/search-index/**`. Edits that keep documents true: ADR-0011 with its rows in `docs/adr/README.md`; one place each in 03 §4.4, §5.5, §7.2, in 04 §5.1, §5.2, §7.1 and in 06 §3.
- **The implementation also writes:** `src/{config,errors,limits,main,start}.ts`, `src/modules/index.ts`, `rolldown.config.ts`, `build.ts`, `dev/dev.ts`, `bench/**` (the stub goes), `README.md`.
- **Listed edits then:** `core/search` (opens the engine in two halves, L3), `core/schemas` (the body, L3), `core/sources/xtream` (exports `holdsSecret`, L2), `tools/check-companion-build.ts` (the worker's file, the new settings, L1).

## 6. The implementation, one PR each (about 3.5 agent-days)
| # | What | Size | After |
|---|---|---|---|
| 1 | **The file** (PR #93, merged): `core/search` gives its packed rows and opens them again; `index-file.ts` writes and reads format 1 | S–M | this PR |
| 2 | **The guard** (PR #92, merged): `outbound.ts`, a `HttpTransport` on `node:http(s)`, tested on loopback servers and the mock | S–M | the design; beside 1 |
| 3 | **The build** (PR #98, merged): `build.ts`, `index-worker.ts`, `run-build.ts` (limits, stop, time limit), the second bundle, `check-companion-build` | M | 1, 2 |
| 4 | **The module** (PR #100, in review): `builds.ts`, `index-files.ts` (clean-up), `module.ts`, settings, `companion:dev`, health counts, README; the benchmark over the API, `bench/stub/` deleted | M | 3 |

`DESIGN.md` §12 has the order of the files and which specification each PR turns into a test.

## 7. Test plan
- **Every specification is a test:** the file (F1 to F7), the guard (G1 to G12), the build (B1 to B16) and the module (M1 to M20), beside the code. Unit with fakes for the one build at a time, on a real folder for the clean-up, `inject()` and the real worker on a panel for the routes; one test searches the file, the log and the answers for the login and the host.
- **The benchmark** (`pnpm companion:memory`, and `--large-account`) builds over the API and judges the real build.

## 8. Budgets
The ADR-0011 table, measured on the build container with the companion as it ships (`DESIGN.md` §7 has every figure): idle **66 MB** of 100, build peak **216–238 MB** of 300, resident **20–22 MB** of 100, reload **17–22 ms** of 1,000. With the sizes of the largest account measured (docs/09 §2.7, account-5): 66, **244–278**, 31–33 and 20–112. The web app's budgets: not affected.

## 9. Privacy and safety notes
Rules 2, 4, 9, 12, 13. The login lives in the request and in the worker, never in a file, a log line, an answer or an error. The file's name is an HMAC, and the account's own host is taken out of every text in it (panels serve their logos themselves). The build asks for `/player_api.php` only, never a stream. A provider can still end the companion with a list of millions of tiny values (measured; `DESIGN.md` §6): a point for the TL. Staging: the QA account only.

## 10. Out of scope
The search route, the resident index and `features.searchIndex` (`CMP-03b`); paging (`CMP-05`); when a device asks (`CORE-16`); a build at night (needs the vault, Q5); search in every account at once (07 §6.2 row 4, an ADR amendment first: `DESIGN.md` §4 says what this design leaves open for it).

## 11. Open points
1. **PO (07 §14 item 14, before `CORE-16` is Ready):** may a build start by itself while the household may be watching? G0-14 was never run. *Built so that either answer fits;* the proposal: only when a person opens Search, until the owner has tried it once (`DESIGN.md` §8).
2. **TL, before `CORE-16`:** a worker or a child process for the build (`DESIGN.md` §6; AM-33 says what was measured, and has to be accepted too). Settled: the contract change in §3 (`CORE-01e`) and AM-31.
3. **`CMP-03b` replaces `bench/resident.ts`** by its own first search: until then the benchmark opens the file itself.
4. **UNVERIFIED:** everything on CT 110 (`CMP-04`); how a real panel takes a build while a film plays; that the 90 s for one list are enough for the household's provider.
