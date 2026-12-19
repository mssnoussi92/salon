# QA-01b: Hand-written provider fixtures and `FixtureTransport`

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 2, replaces `QA-01`) |
| Priority, size | E; M |
| Lane, author | L2 Core data (OD-08 moved the fixtures from L9); BE-1 |
| Reviewer | A different agent; the TL reviews the workspace dependency (`@salon/core` in `@salon/test-fixtures`) |
| Design PR first? | no |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08, from 07 §4.2 row 2 with the OD-08 and `CORE-01` freeze changes; review: TL |
| Status | Done (PR #25, merged 2026-12-08) |

## 1. Goal
Give the source, scheduler and repository items (`CORE-04a/b/c/d`, `CORE-06`, `CORE-07b`) and the classifier (`CORE-18a`) the provider data they test against, without a real provider: hand-written Xtream answers that carry every quirk, content-language name sets, and a `FixtureTransport` that serves them (and QA-04's generated big categories) through the frozen `HttpTransport` port. OD-08 dropped the recording, so there is no recorder and no anonymiser.

## 2. Acceptance criteria (copied, then amended)
- **07 §4.2 row 2:** "Hand-written quirk fixtures, content-language fixtures with placeholder names, `FixtureTransport`; SEC-08 scans them. **No recording** (OD-08: no agent or tool uses the QA accounts; the recorder and the anonymiser are not written)" (US-55 AC6, 04 §6.3).
- **07 §13 row 5 (Done):** "Every quirk of 04 §6.3 has a placeholder fixture; SEC-08 passes on them; `FixtureTransport` serves them through the `HttpTransport` port."
- **OD-08:** "The recording part of `QA-01` … dropped"; "Fixtures are hand-written placeholders (04 §6.3's quirk and content-language fixtures; `QA-01b`)". So: no `tools/record-fixtures`, no `tools/anonymise-fixtures`.
- **US-55 AC6:** "The Xtream adapter absorbs every quirk listed in the research (§2.7): numbers sent as strings, `[]` sent instead of `{}`, base64 EPG text, missing fields, and so on. Each quirk has an automated test with sample data. A broken item is skipped and logged; it never breaks a list." (This item supplies the sample data; the tests that use it belong to `CORE-04b/c`.)
- **04 §6.3 hand-written quirk fixtures:** "numbers sent as strings, `[]` sent instead of `{}`, base64 EPG text, duplicate fields; an HTML page instead of JSON; `episodes` as an array and as an object; a broken item in the middle of a list."
- **04 §6.3 content-language fixtures:** "a hand-written category list with placeholder names that exercise every rule kind … Each has its expected tags. Arabic normaliser fixtures cover every mapping in ADR-0019 §7."
- **04 §6.3:** "`FixtureTransport` implements the `HttpTransport` port, so source and repository tests need no network interception."
- **Checks (orchestrator's task):**
  1. JSON fixtures for every action the app uses: the account check (`user_info` + `server_info`), live/VOD/series categories, items per category for each kind, `get_vod_info`, `get_series_info` in both `episodes` shapes, `get_short_epg` with base64 titles; covering numbers as strings, null vs missing, `[]` vs `{}`, unknown extra fields, malformed items to skip and count, refused login, expired and disabled accounts, an HTML error page, an empty body, an oversize category. Hosts `http://provider.example:8080`, credentials `USER`/`PASS`, placeholder names only.
  2. Content-language name sets for the US-63 AC4 / ADR-0019 classifier: FR, AR and EN signals, markers, mixed, ambiguous, not sure.
  3. `FixtureTransport` over these fixtures and QA-04's generator (the 2,000-channel category; the huge category above every profile's `maxCategoryBytes`), with switchable scenarios: latency, 429 with `Retry-After` (`HttpResponse.retryAfterMs`), 5xx, timeout, abort, refused login, a 302 to a stream URL with a fresh token. Exported from `@salon/test-fixtures`.
  4. `pnpm sec08:fixtures` passes; unit tests for `FixtureTransport` and the fixture shapes; `pnpm verify` green.
- **Not applicable:** the PRD's "95 % on the anonymised fixture made from the captured catalogue" (US-63 AC4): there is no capture under OD-08 (open point 1).

## 3. Contracts and types
- **Frozen, consumed as is:** `HttpTransport`, `HttpRequest`, `HttpResponse`, `Clock` (`@salon/core/ports`); `AppFailure`, `fail`, `OperationId`, `AccountState`, `LangTag`, `CatalogueKind`, `Codecs` (`@salon/core/domain`). No contract changes.
- **New in `@salon/test-fixtures` (test code only):** `createFixtureTransport(options)` → `FixtureTransport` (`use(scenario, { route, params, times, latencyMs, bodyLatencyMs, status, retryAfterMs })`, `requests()`, `stats()`, `reset()`); `XTREAM_FIXTURES` (path, call, quirks, expected result per file); `contentLanguageCases()`, `normaliserCases()`; the IDs and URL helpers in `FIXTURE_IDS`, `fixtureApiUrl`, `fixtureRequest`.
- Transport behaviour: any HTTP status resolves; `PROVIDER_UNREACHABLE` for an unknown host, a refused connection, the timeout (headers or body); `DEVICE_OFFLINE`; `CATEGORY_TOO_LARGE` with `approxBytes` from the streamed counter (`text()`) or, when chosen, from `Content-Length` (`send()`); an abort rejects with `AppFailure(UNKNOWN, op)`, as the Data API does (no `ABORTED` code).

## 4. Doc sections that apply
04 §6.3–§6.4; 03 §3.4.2 (adapter rules, transport), §6.1–§6.2 (error table, request policies); ADR-0004 §3, §7; ADR-0019 §1, §2, §7; PRD US-55 AC6, US-63 AC4, US-49 AC1; research §2.2–§2.7; docs/09 §2 (shapes only).

## 5. Files and lane
- **May write:** `packages/test-fixtures/**` (L2 since OD-08), `docs/briefs/QA-01b.md`.
- **Outside the lane, needed:** `@salon/core: workspace:*` in `packages/test-fixtures/package.json` and its lockfile lines (the transport throws the core's `AppFailure`).
- **New:** `packages/test-fixtures/xtream/**` (fixtures), `content-languages/*.json`, `src/xtream/*`, `src/content-languages.ts`, tests.

## 6. Dependencies
`FND-08` (SEC-08), `CORE-01` (frozen), `QA-04` (generator): all done. Consumers: `CORE-04a–d`, `CORE-06`, `CORE-07b`, `CORE-18a`, `QA-02` (the mock provider can serve the same files).

## 7. Test plan
- **Unit (Vitest, Node, `tools` project):** every fixture file is listed in the manifest and every listed file exists; JSON files parse, non-JSON ones don't; list counts and kept IDs match the skip rule; every quirk is covered; both `episodes` shapes; base64 titles decode to the expected text; placeholders only (hosts `.example`, `USER`/`PASS`). Transport: routing for every action, refused credentials, scenarios (latency, 429 + `retryAfterMs`, 5xx, HTML, empty body, timeout on headers and on the body, abort before, during and after, unreachable, offline, reset), the byte guard both ways, the 2,000-item and the huge category, stream 302 with a fresh token each time, request log and in-flight counts. Content languages: every set, group and rule kind present; groups agree with tags; all US-63 AC4 and 04 §6.3 names present; every ADR-0019 §7 mapping has a normaliser case.
- **E2E, device checks:** none.

## 8. Budgets
None for the app (test code, never bundled; depcruise `fixtures-in-tests-only`).

## 9. Privacy and safety notes
Rules 1, 2 and 12: invented names around "Example", `provider.example` / `images.example` / `edge.provider.example` hosts, `USER`/`PASS` only; no real channel, title, provider or person. `pnpm sec08:fixtures` scans the whole package. The request log keeps no URL and no credentials.

## 10. Out of scope
The recorder and anonymiser (dropped by OD-08); the mock provider server (`QA-02`); the Xtream adapter and its quirk tests (`CORE-04*`); the classifier and normaliser (`CORE-18a`); wiring `FixtureTransport` into a test-mode build.

## 11. Open points
1. US-63 AC4's 95 % criterion needs "the anonymised fixture made from the captured catalogue"; OD-08 removed the capture. PO: drop it, or measure on the owner's review list on a device.
2. Expected classifier results follow ADR-0019's rule order literally (for example `Turkish Series [مترجم]` → `sub` + `other`; the Arabic feminine `فرنسية` must match `فرنسي`). PO and `CORE-18a` confirm; the data is the place to change it.
3. Panel answers nobody has seen (UNVERIFIED): an unknown category, `vod_id`, `series_id` or action answers `[]`; wrong credentials on any action answer `{"user_info":{"auth":0}}`; a stream with wrong credentials answers 401.
4. A test-mode build can't use the Node file store or QA-04's generator (`node:buffer`); `FixtureTransport` itself takes an injected store, and depcruise forbids `apps/web` from importing the package today. TL decides if a test-mode build needs it (WSK-01 or `QA-02`).
