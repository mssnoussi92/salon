# PLT-03: Capability, user-agent and key-map data v1 (OD-08 starting values)

| | |
|---|---|
| Release / milestone | v0.1 M1.1 walking skeleton (07 §4.2 row 1) |
| Priority, size | E; S |
| Lane, author | L7 Playback and platform; PLT (+ WOS for the LG rows) |
| Reviewer | A different agent (BE-1 or FE-1: `CORE-04d`, `CORE-07c`, `US-11b` and `US-15` consume it) |
| Design PR first? | no: data against the frozen `CORE-01` shapes, plus pure first-match functions |
| Brief written by, date | PLT, 2026-12-08, from 07 §4.2 and the orchestrator's task (no TL brief existed); to be reviewed with the PR |
| Status | Done (PR #26, merged 2026-12-08) |

## 1. Goal
Give every lane the device data the walking skeleton needs: which device this is (user-agent table), what it may load and play (capability table: `maxCategoryBytes`, `dataRuntime`, routes, badges), and how its keys and Back become actions (key-map profiles). G0a never ran (OD-08), so every value is a starting value marked "OD-08 default; revisit after the owner's device test", fixed later as data with a `dataVersion` bump.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 M1.1 row 1, PLT-03:** "Capability table, user-agent table and key-map profiles **v1 as data**, with OD-08's starting values (decisions-log OD-08, 03 §3.7; `docs/09-gate0-results.md` for the provider results), with tests; `dataVersion` 1".
- **07 §13 Ready list, row 9:** "The data type-checks against `CapabilityTable` and `KeyMapProfile`; `dataVersion` 1; tests for the first-match rules".
- **OD-08 settings table** (decisions-log): `dataRuntime` `worker` on every profile; `maxCategoryBytes` TV 4 MB, iPhone 12 MB, desktop 32 MB; `backDelivery` `['popstate', 'keydown']` (the trap plus the keys mapped to `back`: `kc:461` on the LG, Escape on desktop); live route native `<video>` on the LG and the iPhone, hls.js on desktop and where a profile has no native HLS (the CHiQ WebView), copy-link second; badges by container, a codec rule only where `get_vod_info` filled the codecs; `startsMuted` false; cache budget 50 MB.
- **CORE-01 freeze (task):** no contract type changes. The CHiQ launcher's key map lists `['native-event', 'popstate']` (ports/launcher.ts).
- **Check:** one profile per `DeviceFamily` in both tables, so every device finds one; the LG rows match `{ family, minEngine: 79 }`.
- **Check:** key lookup by `key`, then `kc:<keyCode>`; `''` and `'Unidentified'` are never map keys; a key mapped to `back` counts only where `backDelivery` lists `keydown`.
- **Check:** in every profile the live rule is first, codec rules come before container rules, the last rule is a catch-all without a badge (US-28 AC3), and every rule keeps a route (US-28 AC4).
- **Check:** no LG route is `verified` (ADR-0005 §4); in v1 only `copy-link` is (it is the app's own field).
- **Check:** `pnpm verify` is green.

## 3. Contracts and types
- **Frozen, consumed as is:** `CapabilityTable`, `CapabilityProfile`, `CapabilityRule`, `PlaybackRoute`, `BadgeCode`, `START_DATA_RUNTIME`, `START_MAX_CATEGORY_BYTES` (ports/capabilities.ts); `DeviceFamily`, `DeviceInfo`, `EngineName`, `UiMode` (device.ts); `KeyMapTable`, `KeyMapProfile`, `BackDeliveries`, `START_BACK_DELIVERY`, `InputAction` (input.ts); `LAUNCHER_UA_TOKEN` (launcher.ts); `PlaybackSource` (source.ts).
- **New in core/capabilities (L7 data, not a contract):** `UserAgentTable` `{ dataVersion; rules: UserAgentRule[]; fallback }`, a row `{ id, tokens?, patterns?, family, standaloneFamily?, engine, version: RegExp[], uiModeHint }`; `detectDevice({ userAgent, standalone? })` → `Pick<DeviceInfo, 'family' | 'engine' | 'uiModeHint'>`; `selectProfile`, `capabilityProfileFor`, `keyMapFor`, `matchesDevice`, `selectRule`, `ruleMatches`, `actionForKey`.
- `@salon/core/capabilities` subpath export (one line in `packages/core/package.json`).

## 4. Doc sections that apply
- 03 §3.7 (the table and its excerpt), §3.4.6 (key maps, Back), §3.4.7 (`DeviceInfo`), §3.2 (`capabilities/` holds the UA table).
- ADR-0005 §3–§4 (routes, the table as data), ADR-0006 §1, §4 (normalisation, Back), ADR-0009 decision 1 (one build; family from a UA table).
- 05 §6.1 (keys by device), §5.7 (desktop keys); PRD US-15 AC1 (TV mode), US-28 AC1–AC4 (badges), US-43, US-45.
- decisions-log OD-08; docs/09 §2.3 (G0-4 CORS), §2.6 (G0-8 codecs), §2.7 (category sizes), §4.

## 5. Files and lane
- **May write:** `packages/core/src/capabilities/**`, this brief.
- **Outside the lane, needed:** the `./capabilities` line in `packages/core/package.json` exports.
- **Must not touch:** `core/ports` (frozen), `packages/focus` (the normaliser, US-11b), `platform-web` device detection (later PLT item), `RouteSelector` (US-43), docs/07.

## 6. Dependencies
- `CORE-01` (done, frozen). OD-08 (merged). No G0a device result exists; no TV user agent has been seen (docs/09 §4).

## 7. Test plan
- **Unit (node, `core` project), table-driven:** data invariants of each table; `selectRule` on the v1 data per family (live, codec before container, catch-all, engine range on the DTS rule, case-insensitive names, a `PlaybackSource` passed as is); `actionForKey` per family (LG `''`/`'Unidentified'` + codes, launcher, desktop, iPhone); `detectDevice` on real-looking user agents for each device (LG webOS 5/6/22/24, the CHiQ launcher, Android TV and phone, iPhone Safari 16/17/26, Home Screen, Chrome on iOS, desktop Chrome/Edge/Chromium/HeadlessChrome 79/Firefox/Safari, unknown); every sample resolves to a capability profile and key map of its own family; the generic first-match functions on synthetic tables.
- **E2E, device checks:** none here. The owner's first device test (OD-08) checks the TV rows: what the LG sends for Back, the CHiQ key names, MKV and AC-3 per device.

## 8. Budgets
None now: nothing in `apps/web` imports the core yet. The data is a few KB of source (≈ 1–2 KB gzip, estimate) once the root imports it.

## 9. Privacy and safety notes
- No URL, host or credential in the data. `selectRule` takes a `PlaybackSource` but reads only `mode`, `container` and `codecs`, never `url`, and logs nothing.
- User-agent samples are generic published formats; no household device's string.
- At risk: rule 5 (`maxCategoryBytes` per profile feeds the byte guard), rule 8 (the LG floor `minEngine: 79`).

## 10. Out of scope
`RouteSelector` (US-43: `canPlayType`, learned failures, prerequisites, `badge(item, detail)`), the input normaliser and history trap (US-11b), UI-mode overrides (US-15), the platform's `DeviceInfo` (screen, `canPlayType`, `navigator.standalone`), relay routes (Later), PLT-01 / WOS-01 tuning.

## 11. Open points
In the PR body (TL, PO, WOS). UNVERIFIED: every TV row (no TV user agent or key seen), VLC from a Home Screen app (G0-3), hls.js on the CHiQ WebView (GT-3).
