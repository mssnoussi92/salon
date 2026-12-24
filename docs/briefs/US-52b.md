# US-52b: the device's capability report

| | |
|---|---|
| Release / milestone | v0.2 V2.3 (07 §5 row 19) |
| Priority, size, lane | S; S; L7 Playback and platform, PLT, with listed edits in L6's `ui/features/diagnostics` |
| Reviewer | A different agent (FE-3 or BE-2); the TL for what is recorded and shown (privacy). No design PR |
| Written, status | PLT for the orchestrator, 2026-12-24. In review (PR #141) |

## 1. Goal
No agent touches a real device (OD-08): the owner is the one who can send what a device says. Diagnostics says, in one picture or one copied text, which formats this browser says it plays, where Salon's own table thinks otherwise, and which keys it receives.

## 2. Acceptance criteria
- **US-52 AC5** (`DIAG-05`, v0.2): "The screen adds the device report: the browser identification (user agent), the screen size and pixel ratio, the formats the browser reports it can play (HLS, H.264 MP4, HEVC, MKV, AC-3, E-AC-3, from `canPlayType` and the media checks) and the remote keys received during this session." **Amended here, 2026-12-24 (orchestrator):** only a key test, started and left on purpose, records keys; a session's keys can hold a password typed on the remote.
- **US-52 AC3, AC4:** no credentials, no stream URLs, nothing uploaded; the text report has all of it.
- **The task's checks:** (1) one line per format in plain words, by the browser's own answers, with nothing played, no request and no second `<video>`; (2) what the table believes stands beside the answer when the two differ; (3) Back always leaves the test, on a remote with four arrows, OK and Back, and nothing is recorded outside it; (4) a missing API says "Not known", never an error, on Chromium 79 too; (5) nothing in the first download beyond a few bytes; (6) no account, host, address, user name or title, and the text goes through Diagnostics' own mask.

## 3. Contracts and types
- **Frozen, used as they are:** `DeviceInfo` (`canPlayType`, `engine`, `screen`), `CapabilityProfile`, `Clock`. **No contract change.**
- **New, `core/capabilities/format-checks.ts`** (data and pure functions, lazy): `FORMAT_CHECKS` (14 lines: live 3, pictures 5, files 3, sound 3), `FormatAnswer`, `formatLines(answers, profile, engineMajor)` → `FormatLine { id, says: 'yes' | 'no' | 'unsure' | 'unknown', stutters?, expects?: 'yes' | 'no', raw }`. A test holds the list to the table: every container and codec that a rule names has a line.
- **New, `platform-web/formats`:** `askFormats(checks, scope)`: `canPlayType`, `isTypeSupported`, and `mediaCapabilities.decodingInfo` for the lines with a picture size; each answer alone can be missing, throw or never come (1 s).
- **Diagnostics' own:** `DiagnosticsPageDeps.report()` (the lines and touch, lazy) and `listenToKeys(listener | null)`: the root hands keys to this listener alone, so nothing listens outside the test (after a Back, Back alone for 2 s more).

## 4. Doc sections that apply
03 §3.7, §5.3, §6.6; 05 §4.13, §5.4; ADR-0005 §4; ADR-0006 §1; `docs/briefs/US-52a.md`.

## 5. Files and lane
- **Writes (L7):** `core/capabilities/format-checks*`, `platform-web/{formats,engines/hlsjs-factory}` (and an entry `./formats` in its `package.json`), this brief.
- **Listed edits:** `ui/features/diagnostics/**` (L6); `apps/web/src/{app,device-report}.ts` (the root); `core/app/diagnostics/{diag-db,key-events}.ts` (L3: one number, §9, and a comment); PRD US-52 AC5, 03, 05 §4.13, ADR-0006 §1 and `focus/DESIGN.md` §13 (what records keys).
- **Must not touch:** contracts, `core/app/{sources,playback}`, `ui/features/player` (#138), 07, the decisions log.

## 6. Dependencies
US-52a, CORE-14, US-11b, PLT-03, US-43: merged. Gate 0: none.

## 7. Test plan
- **Unit:** the verdicts, the table's side on every profile, the asker with each API missing, throwing, silent.
- **Component:** the lines in words, English and French; the test by keys on TV (every key shows, none acts, Back leaves), desktop and touch; its 30 s limit; the report's text; nothing recorded before, after or beside the test. **Root:** keys pressed on Home reach neither the page nor `salon-diag`.
- **By hand, mock data:** TV, desktop, phone 344 and 412, Fold 884 and on its side, French; Chromium 79; plain HTTP.
- **Owner, on each device:** Settings → Diagnostics, a picture of the formats; **Test the keys**, every key of the remote, a picture.

## 8. Budgets
As built, main → this item: first download 145.0 → 145.1 of 150 KB; all CSS 41.9 → 42.0 of 45 KB; Diagnostics' lazy part 17.8 → 19.4 of 60 KB; the report's own lazy part 1.9 KB. The words are in the languages' lazy parts.

## 9. Privacy and safety
Rules 2, 4 and 12. The keys of earlier sessions that `salon-diag` still holds go: its version goes from 1 to 2, which drops and recreates it (03 §5.3), so the timings and the play counters start again once.

## 10. Out of scope
The new look of the screen (`UI-19`); a change of the capability table or the key maps (data, once a device has spoken); sending the report anywhere.

## 11. Open points
What the CHiQ, the LG, the iPhone and the Fold answer: UNVERIFIED until the owner's pictures.
