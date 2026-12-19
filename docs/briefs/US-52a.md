# US-52a: the Diagnostics screen (S18)

| | |
|---|---|
| Release / milestone | v0.1 M2.2 Watch (07 §4.3 row 47) |
| Priority, size | S (kept: never cut, 07 §4.5); M |
| Lane, author | L6 Features; FE-3 (`features/diagnostics`; UI-08's Settings row: a listed edit) |
| Reviewer | A different agent: BE-2 (CORE-14's snapshot as read here) or PLT; the TL (privacy: what the screen and its report show) |
| Design PR first? | no: a screen on CORE-14's `snapshot()` and the kit, no port change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-12, from 07 §4.3 row 47, PRD US-52 (`DIAG-10`), 05 §4.13 S18, §4.15.2, §5.4; review: PO |
| Status | In review (PR #107) |

## 1. Goal
TVs have no devtools: the owner reads what the app measured on the device itself. Settings →
**Diagnostics** shows the app's version and build, the UI mode and the interface language (and
whether each was automatic), the rules' versions, the browser and the screen, the performance log's
P50/P90 per event type (CORE-14), the M8 counters, and three long logs in UI-04's virtual list (the
timings, the keys received, the last errors). **Show report as text** puts all of it in a selectable
text area to copy by hand: no Clipboard API, nothing uploaded. Nothing on the screen or in the
report holds a credential, a provider host or a stream URL.

## 2. Acceptance criteria (copied, not linked)
- **US-52 AC1** (v0.1): "Settings → **Diagnostics** shows the app version and build date, the UI mode (and whether it was chosen automatically), the interface language, and the version of the content-language rules (US-63 AC14)."
- **US-52 AC2** (`DIAG-10`, v0.1): "A performance log keeps the last 50 events: app start to usable Home, Play to first frame (live and VOD, with the playback engine used), zap to first frame, opening a category and, from v0.2, search. Each event shows the app's share and the network or provider's share where they can be measured, with a P50/P90 summary."
- **US-52 AC3:** "The log contains **no credentials and no full stream URLs**; items are recorded only by kind and id."
- **US-52 AC4:** "**Show report as text** displays the report for copying. Nothing is uploaded anywhere."
- **05 §4.13:** "app version and build date · UI mode (and whether it was automatic) · interface language (and whether it was automatic) · **content-language rules version** (US-63 AC14) · the **performance log** summary (P50, P90 and the app's share per event type, from the last 50 events) · **Show report as text** (a selectable text block; nothing is uploaded, US-52 AC4)."
- **05 §4.15.2:** "Diagnostics, no performance events: Timings appear here after you play something."
- **05 §5.4:** "Diagnostics … rows · buttons | The main button (Show report …) or the first row | — | Previous screen."
- **The round's task (07 row 47 as given):** version and buildId, UI mode, user agent, screen size, the perf log with P50/P90, the key log, the last errors (redacted, from the Logger ring), the rules `dataVersion`, "Show report as text" in a selectable text area; nothing in it contains credentials, provider hosts or stream URLs (tested); keys, mouse and touch; long logs in a virtual list.

## 3. Contracts and types
- **Frozen, consumed as is:** `DiagnosticsService.snapshot()`, `onChange`, `ready()` and `DiagnosticsSnapshot` (CORE-14: `perf`, `summary`, `counters`, `m8`, `keys`, `errors`, `logs`, `storage`); `PerfEvent`, `PerfSummary`, `KeyEvent`, `ErrorRecord`, `LogEntry`; `DeviceInfo` (`userAgent`, `screen`); `CapabilityTable.dataVersion`, `KeyMapTable.dataVersion`, `CONTENT_LANGUAGE_RULES.dataVersion`, `ADULT_KEYWORD_RULES.dataVersion`; Settings' `SettingsPages.diagnostics` (`/diagnostics`, UI-08). **No contract change.**
- **FE-3's own (`features/diagnostics`):** `diagnosticsPage(deps)` → the lazy page for `SettingsPages.diagnostics`; `DiagnosticsPageDeps { diagnostics, device, viewport, profile, rules, version?, hosts? }`; `createScrubber(hosts)` (every URL, every known provider host with its port, every `host:port` and IP address masked); `factsOf(input, words)` and `buildReport(input, words)` (the facts and the text, pure); the log rows keyed by their place from the newest, so the list's focus keeps its place while rows arrive (on the Keys tab each press adds rows).

## 4. Doc sections that apply
05 §4.13 (S18 rows and wireframe), §4.15.2 (the empty line), §5.2 row 8, §5.4 (focus), §5.7, §5.8, §2 and §3 (tokens, layout families), §8.2; PRD US-52; 03 §6.6; `docs/briefs/CORE-14.md`, `UI-08.md`, `UI-04.md`.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/diagnostics/**`, this brief.
- **Listed edits outside the folder:** `features/settings/messages.{en,fr}.ts` (the row's hint: v0.1 shows no formats); `packages/ui/src/i18n/{en,fr}.ts` (the catalogue's two lines); `packages/ui/src/index.ts` (one export line); `apps/web/src/app.ts` (the page handed to Settings with the device, the rules' versions and the active host; `Browser.window` gains `innerHeight`).
- **Must not touch:** CORE-14's service, the logger and the redactor (L3), the shell and kit (L5), docs/07.

## 6. Dependencies
CORE-14 (#102), CORE-03, UI-08, UI-04, US-11b, US-15, UI-09: merged. Gate 0: none (OD-08).

## 7. Test plan
- **Unit:** the scrubber (URLs, stream paths, hosts with and without a port, IPv4 and IPv6, a known host in prose, `Chrome/120.0.0.0` kept); the report (every section, the empty cases, French words, oldest first).
- **Component (happy-dom, the real shell, focus engine, kit, Settings and CORE-14's real service and logger):** Settings → Diagnostics by keys (TV: Show report focused; Down to the tabs and the list; Back), by the mouse (desktop) and the finger (touch); the facts; the table's P50/P90 and app share; the empty line; each tab's rows and empty line; the list updates live; the report dialog (text area read-only, Close and Back, Select all off TV); French. **Privacy:** an account's user name and password set as the logger's secrets, a stream URL logged, an error whose details hold the host and the credentials, a span whose id is an ItemKey: neither the screen's text nor the report holds `USER`, `PASS`, the host or `/live/`.
- **Layout (ui-layout, a real Chromium with the real stylesheets; review round 1):** on a first visit (nothing played), Down to the tabs, Keys, Down ×3, then back up: the focused row and the whole list box stay on screen, TV 1920×1080 (the page's transform) and desktop 1366×768 by keys (the window's scroll); a log whose empty line turns into its list while the page is open.
- **Look:** a test build against the mock provider (laptop): Playwright screenshots TV 1920×1080, desktop 1366×768, touch 412×915, English and French, the report open.
- **Device checks** (owner, staging): open Diagnostics on the laptop and the phone after a few plays and zaps; Show report as text, select and copy it.

## 8. Budgets
A new lazy chunk (the screen: 9.4 KB as downloaded in the production build, under the 60 KB per-chunk budget); the first download grows by the page's loader only. The view refreshes at most every 250 ms while events arrive. The lists render a window of rows (UI-04), whatever their length (the logger keeps 500 entries).

## 9. Privacy and safety notes
- CORE-14 keeps items by kind and provider id and redacts ids and details; the logger redacts every entry. This screen masks again, on every value it shows or writes into the report: URLs, the active account's host, any `host:port` and IP address. The user agent and the screen are the browser's own.
- Nothing leaves the device: no request, no Clipboard API (rule 6), no upload. The text area is read-only.
- Non-negotiables at risk: 12 (logs; tested end to end), 6 (no Clipboard API: selection only), 11 (no inline style attribute: sizes through the CSSOM).

## 10. Out of scope
The device report (formats and `canPlayType`, the engine used last as its own row: US-52b, v0.2); search timings (v0.2); the `/qa/r` beacon (QA-09); earlier sessions' log entries (`logHistory()`); clearing the logs (US-53).

## 11. Open points
1. **PO:** 05 §4.13 places the browser and the screen in v0.2's device report; the round's task asks for them now, so they show as two facts; the formats wait for US-52b.
2. **PO:** the wireframe's "351 categories classified" needs a count no service gives yet; the row shows the rules' versions only.
3. **PO:** on TV and desktop, **Show report as text** sits at the end of the title's line, not under the table as in the wireframe: with the round's extra facts the table fills the TV screen, and the first focus (05 §5.4: the main button) under it would start the page scrolled past its title. The phone keeps the wireframe's place.
4. UNVERIFIED on the TVs: a read-only text area holding the focus opens no keyboard (the focus stays on its box, as UI-02b's TextField does; the text area takes the DOM focus only on a click or a tap).
5. A log line written while the page is open shows at the next recorded event (a key press, a timing): CORE-14's `onChange` doesn't fire for the logger's entries. On a TV every key press is one.
