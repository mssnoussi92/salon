# PLT-03b: An Android phone or tablet gets its own device family; TV category limits to 12 MB (OD-13)

| | |
|---|---|
| Release / milestone | v0.1, after round 10's staging test (OD-13 items 1 and 2); no row in 07 yet: the orchestrator's task of 2026-12-19 |
| Priority, size | M; S |
| Lane, author | Contracts (TL): one new `DEVICE_FAMILIES` member in `core/ports/device.ts`. L7 (PLT): the data in `core/capabilities`. Listed edits wherever a per-family list must learn the family |
| Reviewer | A different agent; the TL's verdict on the contract change; one agent per consuming lane (L2: worker, test fixtures; L5/L6: none, no UI change) |
| Design PR first? | no: one union member and data rows, against the frozen shapes |
| Brief written by, date | TL for the orchestrator, 2026-12-19, from decisions-log OD-13, ADR-0004 §7, ADR-0005 §4, 03 §3.7 and the round's task |
| Status | In review (PR #12) |

## 1. Goal
On the owner's Android phone (Chrome, touch layout) a film category showed `CATEGORY_TOO_LARGE`, because a browser on an Android phone or tablet maps to `android-tv-browser` and takes the TV profile's 4 MB limit. Phones and tablets get a family and a profile of their own with the desktop's limit, and the TV profiles go to 12 MB so the owner can try the large category on the LG and the CHiQ. Nothing else changes for the phone: same engine detection, touch hint, playback rules, keys and subtitle data.

## 2. Acceptance criteria (copied, not linked)
- **OD-13 item 1:** "Android phones and tablets get their own device family and capability profile, with the desktop's limit (32 MB) and the Android browser's playback rules. This changes `DeviceFamily` (a contract PR by the tech lead) and the capability table (`dataVersion` bump; this entry is the evidence). UNVERIFIED on the Fold 4 until the owner tries it."
- **OD-13 item 2:** "TV profiles go to 12 MB, so the owner can try the large category on the LG and the CHiQ. If a TV freezes or reloads the page, the limit comes down again."
- **Task (1)–(7):** a new family (`android-browser`) with a doc comment; the `android-other` user-agent row maps to it, still `uiModeHint: 'touch'` and the same engine detection; the Android TV and launcher rows unchanged; its profile: `maxCategoryBytes` 32 MB, `dataRuntime` as the others, `androidRules('android-intent')`; every TV profile (`lg-webos-browser`, `lg-webos-app`, `android-launcher`, `android-tv-browser`, `android-apk`) 4 → 12 MB, the iPhone 12 MB, the desktop 32 MB; `dataVersion` 1 → 2 with OD-13 as the evidence (07 §8.2); every other per-family table gets the family with the values the phone gets today; docs/03 §3.7 updated, ADR-0004 §7 only through a dated note.
- **Tests:** the user-agent table (an Android phone and an Android tablet in Chrome's reduced form, model `K`, no real device name), an Android TV and the launcher still as before; the limits per family; the new family's routes equal to `android-tv-browser`'s; QA-04's huge category stays above the largest limit (32 MB).

## 3. Contracts and types
- **Proposed in this PR (contract, TL):** `DEVICE_FAMILIES` gains `'android-browser'` (after `'android-apk'`), so `DeviceFamily` gains it. Nothing else in `core/ports` changes.
- **Kept as is:** `START_MAX_CATEGORY_BYTES = { tv: 4 MB, iphone: 12 MB, desktop: 32 MB }` stays OD-08's starting values. OD-13's values are set in the table, as data (the port's header: starting values are "revisited, as data, after the owner's device test"). `.tv` stays the guard's fallback where no profile is known: the worker's `FALLBACK_LIMITS` (malformed boot) and a device provider composed without a limit. 4 MB is below every profile's limit, the careful side (AGENTS.md rule 5).
- **Data (L7):** `CAPABILITY_TABLE`, `USER_AGENT_TABLE`, `KEY_MAP_TABLE` all `dataVersion: 2`. Profile example: `{ id: 'android-browser', match: { family: 'android-browser' }, limits: { maxCategoryBytes: 32 * MB }, dataRuntime: 'worker', rules: androidRules('android-intent') }`. `SUBTITLE_GAP_TABLE['android-browser'] = ['mkv']`, `SUBTITLE_FILE_TABLE['android-browser'] = 'yes'` (the phone had `touch` on `android-tv-browser` with a touch hint: offered, the same answer).

## 4. Doc sections that apply
- decisions-log OD-13 (the decision and the evidence), OD-08 (the starting values), OD-12 (placeholders, no device models).
- ADR-0004 §7 (the byte guard, "the threshold is data"); ADR-0005 §4 (profiles per family); ADR-0009 decision 1 (family from a user-agent table, as data).
- 03 §3.4.7 (`DeviceInfo.family`), §3.7 (the table's shape and limits); 07 §8.2 (`dataVersion` with evidence).

## 5. Files and lane
- **Contract:** `packages/core/src/ports/device.ts`.
- **L7:** `packages/core/src/capabilities/{user-agents,capability-table,key-maps,subtitle-gaps,subtitle-files,index}.ts` and their tests; `core/app/playback/route-selector.test.ts` and `DESIGN.md` §10.2 (the Fold 4 is `android-browser`); `packages/platform-web/src/external/web-external-player.test.ts`.
- **Listed edits:** `apps/web/src/platform/platform.test.ts` (the new family's keys); `packages/test-fixtures/src/xtream/byte-guard.test.ts` (the table's limits); comments only in `core/worker/boot.ts`, `apps/web/src/data-worker.browser.test.ts`, `test-fixtures/{mock-provider/vitest-global-setup.ts, src/xtream/harness.ts, src/xtream/transport.test.ts}` ("the TV's 4 MB" is now OD-08's starting value); `docs/03` §3.4.7, §3.7 and its status line; ADR-0004's amendments table.
- **Must not touch:** UI, `apps/web/src/app.ts`, docs/07. Diagnostics shows the profile ID as it is (no label table), so it needs no change.

## 6. Dependencies
CORE-01 (contracts), PLT-03 (data v1), CORE-04d (the guard), CORE-07c (the boot message), US-43 (route selector), PLY-07a (subtitle files): all merged. OD-13 item 3 (an oversize marker recorded under a smaller limit stops blocking) is another item.

## 7. Test plan
- **Unit:** user-agent rows (phone and tablet → `android-browser`, touch, Chromium 131; Android TV, Google TV, Fire TV, the CHiQ WebView without its token → `android-tv-browser`; the launcher → `android-launcher`); limits per family (TV 12, iPhone 12, phone 32, desktop 32; every family listed; no profile below the 4 MB fallback); `android-browser`'s rules equal `android-tv-browser`'s, with explicit routes for live, MP4, MKV, AVI and DTS; key maps equal; subtitle data; external options (nothing yet, as for the other Android families); the byte guard end to end at 12 and 32 MB; QA-04's 40 MiB huge category above 32 MB.
- **E2E:** none (no P1 journey or TV-only behaviour changes).
- **Device checks (owner):** the large film category opens on the phone (Chrome, touch); on the LG and the CHiQ it opens without a freeze or a reload. A category refused before keeps its 6 h oversize marker until OD-13 item 3 lands, the marker expires, or Settings → Data and privacy → clear the cache.

## 8. Budgets
No CSS. JS: a few bytes of data in the first download (`pnpm build:check` numbers in the PR).

## 9. Privacy and safety notes
No credentials, hosts, URLs or logs touched. Test user agents use Chrome's reduced form (model `K`); the one real device model in `subtitle-files.test.ts` is replaced by `K` (OD-12). Rule 5 at risk: the guard stays on every profile, and its fallback is the smallest value.

## 10. Out of scope
OD-13 item 3 (the oversize marker) and item 4 (a category's first part, or the companion's pages); any playback, key or UI change for the phone; removing the now-unused `touch` offer on `android-tv-browser` (it would change `subtitleFilesFor`'s signature and app.ts).

## 11. Open points
- UNVERIFIED: 32 MB on the owner's phone and 12 MB on the LG and the CHiQ (GA-9, the heap while parsing); the owner's test decides, and a TV that freezes gets its limit lowered as data (OD-13 item 2). Owner.
- `SUBTITLE_FILE_TABLE['android-tv-browser'] = 'touch'` now answers no on every device the table knows; a later data PR may set it to `no` and drop the `touch` kind. TL.
