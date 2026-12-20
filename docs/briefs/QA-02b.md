# QA-02b: Mock provider: several accounts, overlapping placeholder catalogues, per-account controls

| | |
|---|---|
| Release / milestone | v0.1, round 13 (ADR-0020 §8, order 1; OD-14 item 4, OD-15) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent; PLT and BE-2 (the first consumers: `PLY-28`, `CORE-19b`, `CORE-19c`) |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-20, from ADR-0020 §7–§8 and the round's task |
| Status | In review (PR #TBD) |

## 1. Goal
The several-accounts work (other sources, grouped Live TV) needs providers to test against: two or three accounts whose catalogues hold the same channels, films and series written differently, and whose state (busy, expired, a dead stream) each test or browser check sets on its own. QA-02's mock serves one account; this item makes it serve several, without changing what it serves by default.

## 2. Acceptance criteria (copied, not linked)
- **ADR-0020 §8 row `QA-02b`:** "Mock provider: several accounts, overlapping placeholder catalogues, busy and expired per account." **§7:** "Two or three mock accounts on their own ports with overlapping catalogues (placeholder names), busy and expired modes."
- **The task:** two or three accounts (placeholder credentials only), one mock per account on its own loopback port with a `--catalogue` option, or one mock with several credentials, whichever is simpler for the browser checks, written in the mock's header and README; overlapping synthetic catalogues: the same channels, films and series under differently written categories and names (prefixes like `FR:`, `FR |`, quality words `HD`, `FHD`, years, accents, Arabic and mixed scripts), some only in one account, one ambiguous pair; per-account controls through `POST /__mock/config` or `/__mock/use`: busy (`ACCOUNT_BUSY`), expired, a stream that fails for one item; placeholder names only (Example …); tests for the new catalogues and controls; QA-04's catalogue and every existing test unchanged; the load-dependent tests seen in round 12 made sturdier if the cause is in L2's files, listed otherwise.

## 3. Contracts and types
- **Frozen, consumed as is:** none at runtime (the mock speaks HTTP). Tests use `xtreamFactory`, `SourceProvider`, `HttpTransport` and `classifyCategory` as they are. **No contract change.**
- **Chosen:** one mock per account, each on its own port: each account is another provider address (its own `sourceKey`, library and connections, as with two real providers), and each mock's control API already sets its own state.
- **New in `@salon/test-fixtures/mock-provider`:** `MockProviderOptions.catalogue: 'standard' | 'a' | 'b' | 'c'` (default `standard`); `MockProvider.catalogue`, `.credentials`; `startMockAccounts(names, options)`; CLI `--catalogue <name>` and `--accounts a,b,c` (ports `--port`, `+1`, `+2`). Accounts: a `USER`/`PASS`, b `USER2`/`PASS2`, c `USER3`/`PASS3`.
- **`MockConfig` gains:** `busy` (false: every stream needing a connection is refused as `secondStream` says, the account check stays Active), `accountState` (`active` | `expired` | `disabled` | `banned`: the account fixture answers every `player_api.php` call, streams get 403), `failStreams` (stream IDs answered with `failStatus`, before and after the 302) and `failStatus` (404). `StreamCounters` gains `failedStreams`. With an account catalogue, a stream ID it doesn't have answers 404.
- **New `@salon/test-fixtures/accounts`** (no Node built-ins): `MOCK_ACCOUNT_CATALOGUES`, `MOCK_CASES`, `copiesOf(work)`, `episodeId()`, `accountAnswer()`, `hasStream()`, `accountFixtureStore()`.
- **Shared with QA-01b:** `classifyPanelPath(path, search, account?)` takes the panel's account (default `USER`/`PASS`); `apiAnswer` asks the store for a short EPG before the empty one (QA-04's store has none, so FixtureTransport answers as before).

## 4. Doc sections that apply
ADR-0020 §1.5, §2 (keys, facts, levels: what the catalogues exercise), §3.2, §3.8 (triggers, busy per account), §7–§8; ADR-0019 §1, §7 (classifier, folding); 03 §6.3 (classifier flow); 04 §6.4 (mock provider); QA-02 brief.

## 5. Files and lane
- **May write:** `packages/test-fixtures/**`, `docs/briefs/QA-02b.md`.
- **New:** `packages/test-fixtures/accounts/{catalogues,xtream,store,index}.ts` and `accounts.test.ts`; `mock-provider/README.md`, `accounts-http.test.ts`, `accounts-source.test.ts`.
- **Changed:** `mock-provider/{server,config,streams,cli,index}.ts`, `src/xtream/responder.ts`, `package.json` (the `./accounts` export), `tsconfig.json`.
- **Must not touch:** anything outside the lane; the round-12 flaky tests in other lanes are listed (§11), not edited.

## 6. Dependencies
QA-02 and QA-04 (done). Consumers: `CORE-19b` (matching on these names), `CORE-19c` (the finder), `PLY-28`, `US-65`–`US-68` browser checks.

## 7. Test plan
- **Unit (Vitest, `tools` project):** the catalogues (credentials, ID ranges, placeholder names, the spellings, overlap of every kind, the cases, CORE-18a's tags for every category name); the answers (categories, lists with `num`, years, containers, details, episodes, short EPG on a fixed clock, `hasStream`); the store (credentials in `user_info`, never the standard catalogue).
- **Over HTTP, ephemeral ports:** three mocks, their credentials, catalogues, 302s and 404s, connections per account, no credential in the log; `busy`, `accountState`, `failStreams`/`failStatus` through the control API on one account only; the new settings' parsing; the CLI options. The app's own Xtream source (`xtreamFactory`) reads each account over HTTP: categories, items, years, details, episodes, now/next, the 302, `ACCOUNT_EXPIRED` and `AUTH_REFUSED`.
- **Manual:** `pnpm mock:provider --accounts a,b,c --port 0` and the README's curl recipe.
- **E2E, device checks:** none (the browser checks of `US-65`–`US-68` use it).

## 8. Budgets
None (never bundled: depcruise `fixtures-in-tests-only`).

## 9. Privacy and safety notes
Loopback only. Placeholders only: `USER`/`PASS`, `USER2`/`PASS2`, `USER3`/`PASS3`, `provider.example`, "Example …" and "مثال"; no images, so no other host. The request log never holds credentials; SEC-08 scans the package.

## 10. Out of scope
The matcher, the finder, the policy and the screens (`CORE-19*`, `PLY-28`, `US-65`–`US-68`); a FixtureTransport per account (the data and the store are ready for one); a vitest global-setup suite with several mocks (added by the first browser test that needs it).

## 11. Open points
1. **UNVERIFIED:** what real panels answer for an expired account's list call, an unknown stream ID, a stream of a busy account (403 here, as `secondStream`). All are settings or documented choices.
2. **UNVERIFIED** until `CORE-19b`: the levels `MOCK_CASES` states come from ADR-0020 §2.3, not from running the matcher.
3. **Round-12 load-dependent tests:** none is in L2's files, and the mock is not their cause; listed in the PR for their lanes.
