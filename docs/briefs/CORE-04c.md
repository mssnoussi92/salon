# CORE-04c: Xtream details, now/next, resolvePlayback and the listAllItems role guard

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 10) |
| Priority, size | M; M |
| Lane, author | L2 Core data; BE-1 |
| Reviewer | A different agent (PLT, whose PlaybackController calls `resolvePlayback`; or BE-2); the TL for the open points |
| Design PR first? | no: `SourceProvider`, `SourceFactory`, `PlayTarget`, `PlaybackSource` and the detail types are frozen (CORE-01) |
| Brief written by, date | BE-1 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #43, merged 2026-12-08) |

## 1. Goal
Completes the Xtream source on the frozen ports: film and series details, now/next, the original stream URL, `capabilities()` and the `listAllItems` role guard, so `xtreamFactory.create()` returns the whole `SourceProvider` (moved here from CORE-04b: `resolvePlayback` is required). Every detail quirk QA-01b's fixtures carry is normalised; bad entries are skipped and counted; failures keep CORE-04b's 03 §6.1 mapping. CORE-07b then caches what this returns, and PLY-01a's controller plays what `resolvePlayback` builds.

## 2. Acceptance criteria (copied)
- **07 §4.2 row 10:** "Details (`get_vod_info`; `get_series_info` with both `episodes` shapes), now/next (base64), `resolvePlayback` (the original URL, never cached), the `listAllItems` role guard" (MOV-02, SER-02, EPG-01, ADR-0004 §5).
- **US-27 AC1:** "adds the details from `get_vod_info` as they arrive: plot, genre, duration, cast, director and backdrop." **AC3:** "Missing fields are left out. "undefined", "null" and a rating of "0" are never shown." (Here: the text `null` or `undefined`, in any case after trimming, is no value in plot/description, genre, cast/actors, director, episode titles and plots, and season names.)
- **US-33 AC1:** "Seasons are built from the keys of `episodes`, which can arrive as an object or as an array, and are sorted by number. The `seasons` array is used only for decoration."
- **US-23 AC2:** "Titles are decoded from base64 as UTF-8, so French accents and Arabic text display correctly." **AC3:** "Given there's no EPG data or the endpoint fails, then the programme part is simply left out (no error, no empty boxes). After 3 failures in a row, EPG requests for that provider stop for 1 hour." **AC5:** "using the `*_timestamp` fields."
- **03 §3.4.2:** "`episodes` is accepted as an object or an array. Seasons are built from the keys of `episodes`." "EPG text is decoded from base64 to bytes and then to UTF-8 with `TextDecoder`. The raw text is kept if decoding fails or produces mostly control characters. Only the `*_timestamp` fields are used for times." "Duplicate fields are merged in a fixed order (`releaseDate`/`release_date`, `plot`/`description`, `cast`/`actors`, …)." "`direct_source` and any field outside the domain model are dropped."
- **ADR-0004 §5:** "`listAllItems()` … throws when `deps.role === 'device'`, and the lint rule `salon/no-list-all-items-on-device` keeps it out of client code."
- **ports/source.ts:** `resolvePlayback` "Builds the ORIGINAL url without any network call. Called again on every play, retry and long pause." `PlaybackSource.url` "lives only in the PlaybackController's memory … never written to storage, logs".
- **US-55 AC6:** "Each quirk has an automated test with sample data. A broken item is skipped and logged; it never breaks a list."
- **Orchestrator:** keep CORE-04b's choices (429 after retries → `PROVIDER_DOWN`, 401/403 → `AUTH_REFUSED`); table-driven tests against `FixtureTransport`, one per quirk.

## 3. Contracts and types
- **Frozen, consumed as is:** `SourceProvider`, `SourceFactory`, `SourceCapabilities`, `PlayTarget`, `PlaybackPrefs`, `PlaybackSource`, `SourceCallOpts` (`ports/source.ts`); `MovieDetail`, `SeriesDetail`, `Episode`, `Codecs`, `Programme`, `ItemSummary` (`domain/catalogue.ts`); the error codes and ops. No contract change.
- **Changed in `core/sources/xtream` (L2):** `xtreamFactory: SourceFactory<XtreamConfig>` (with `create`); `createXtreamProvider` returns `SourceProvider`; the partial types `XtreamProvider` and `XtreamFactory` are removed (nothing else used them).
- **Requests:** `get_vod_info&vod_id=` and `get_series_info&series_id=`: op `load-detail`, 10 s; `get_short_epg&stream_id=`: op `load-epg`, 5 s. An ID that isn't a provider ID sends nothing (`UNKNOWN`, `details: 'invalid-id'`).
- **Stream URL:** `<baseUrl>/live|movie|series/<user>/<pass>/<id>.<ext>`, credentials `encodeURIComponent`-ed (forms already in `secretsForRedaction`); live takes `prefs.liveFormat`, films and episodes `target.container`. No container → `UNKNOWN` for `play`, `details: 'no-container'` (no extension guessed).
- **Capabilities:** kinds all three; details yes; `nowNext: 'yes'`; `fullEpg: 'none'`; `catchup: false`; `accountStatus: true`; `liveFormats: ['m3u8','ts']`; `transport: 'browser'`; `serverIndexable: true`.

## 4. Doc sections that apply
03 §3.3 (stream URLs in the worker), §3.4.1–§3.4.2 (types, adapter rules), §6.1, §6.2 (rows); ADR-0004 §2, §3, §5; ADR-0005; research §2.3, §2.4, §2.7; PRD US-23, US-27, US-33; docs/09 §2.4 (G0-6), §2.6 (G0-8); QA-01b's manifest.

## 5. Files and lane
- **May write:** `packages/core/src/sources/xtream/**`, `packages/test-fixtures/src/xtream/*.test.ts` and a test harness beside them (L2 since OD-08), this brief.
- **Must not touch:** frozen contracts, `core/data`, `core/app`, docs/07.

## 6. Dependencies
CORE-04b, CORE-06, QA-01b, QA-04 (all merged). `@salon/core` can't depend on `@salon/test-fixtures`, so the fixture tests live in the fixtures package.

## 7. Test plan
- **Unit (`core`):** codecs, durations, release dates, both detail normalisers, the base64/UTF-8 decoder, EPG shapes and server-time filtering, stream URLs (table-driven); the provider over a fake transport: request fields and opts, invalid IDs, status mapping, the now/next pause, `resolvePlayback`, `capabilities()`, the role guard on both roles.
- **Fixtures (`tools`):** every `movie`, `series` and `epg` fixture against its expectation, one check per quirk they carry, QA-04's generated details, the scheduler rows (details retried twice, now/next never), the pause and its end, stream URLs answered by the panel's stream routes (302 to a fresh token each time), the role guard (device: no request; server: one unfiltered request in pages), no credential in any output, error or log.
- Coverage ≥ the `core/sources` floor (90 % lines, 85 % branches). **E2E, device checks:** none (the owner's staging test covers it through the features).

## 8. Budgets
Worker code: a few KB more. No new request beyond one per detail and one per channel's now/next.

## 9. Privacy and safety notes
Rules 2, 4, 5, 12: the stream URL exists only in the returned `PlaybackSource`, built on each call, never logged; no request while resolving. Images holding a credential are dropped. Logs: `DATA_PARTIAL` (op, endpoint, kind, ID, counts) and one line when now/next pauses (op, endpoint, code, counts). `listAllItems` throws on a device before any request.

## 10. Out of scope
Caching and the "at most 2 at a time" of now/next (CORE-07b); codecs in `PlaybackSource` (the data runtime has the cached detail; see 11.2); clean titles and `tags` (US-29b); catch-up URLs (Later); `maxBytes` (CORE-04d).

## 11. Open points
1. **Now/next pause (TL):** per provider instance (one account session); while paused `getNowNext` answers `[]` without a request; aborts and `DEVICE_OFFLINE` don't count; a success resets the count.
2. **Codecs in `PlaybackSource` (TL, CORE-07b/CORE-10):** `resolvePlayback` takes no network and `PlayTarget` carries no codecs, so the source leaves `codecs` out; the data runtime can add them from the cached detail.
3. **Server time (TL):** now/next drops programmes that ended by device time plus the offset of this session's last account check (0 before one).
4. UNVERIFIED: a film or episode without `container_extension` (refused, not guessed); an episode without `episode_num` (its place in the season); a season key that isn't a number (the episode's own `season`); a season with no kept episode is not listed; the control-character threshold (more than 10 % of the decoded text keeps the raw text; 03 says "mostly"); a plain EPG title that happens to be valid base64 of printable UTF-8 is decoded into other text (`Kids` → `*'l`; review of #43), which `get_short_epg` shouldn't send because it always base64-encodes its titles.
