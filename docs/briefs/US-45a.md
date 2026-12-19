# US-45a: Desktop "Copy stream link" in a selectable field, with the first-use link warning

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 45) |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform with L6's movie-detail and player features; PLT + FE-3 |
| Reviewer | A different agent (FE-2 or FE-1); the TL for the security part (SEC-04: a credential-bearing URL on screen) |
| Design PR first? | no: the port and `openExternally` are frozen (`CORE-01`), DESIGN.md §11 says what the controller does |
| Brief written by, date | PLT + FE-3 for the orchestrator, 2026-12-12, from 07 §4.3 row 45, PRD US-45, SEC-04, 05 §4.8, §4.14.2, §4.16; review: PO |
| Status | In review (PR #108) |

## 1. Goal
On a laptop, a film that won't play in the browser (AVI, a format that failed here) can still be watched in a desktop player such as VLC: **Copy stream link** shows the item's link in a read-only field with **Select all**, so Ctrl+C copies it. No Clipboard API (plain HTTP, ADR-0013). Before the link shows, a warning says that it holds the account's password and that playing it elsewhere uses the account's connection, until the user ticks "Don't show this again" on this device.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 45:** "Desktop "Copy stream link" in a selectable field, with the first-use link warning".
- **PRD US-45 AC3:** "Desktop: **Copy stream link**. Because the Clipboard API needs a secure context, the fallback shows the link in a field the user can select and copy."
- **PRD US-45 AC4:** "The first time on each device, a warning says: "This link contains your account password. Only open it in apps you trust." It has **Don't show again**."
- **PRD US-45 AC5:** "Help states the limitation: watching in VLC doesn't update the resume point." (Said in the link dialog until a Help page exists.)
- **PRD SEC-04:** "Warnings before sharing a link". 03 §7: "External player: a credential-bearing URL goes to another app → `SEC-04` warning the first time on each device".
- **05 §4.8:** "⋯ More holds what's rare: Open in another app (CHiQ) or Copy stream link (desktop) …"; "Container won't play here: **Open in VLC** · ☆ Favourite · Try here anyway · ⋯ More" (per device: Copy stream link on desktop).
- **05 §4.14.2 Format not supported:** "Can't play this format here · This video is ‹MKV›, which this device can't play. · Open in VLC / Open in another app / Copy link (per device) · Back".
- **05 §4.16 Stream-link warning:** "This link contains your account password. Only open it in apps you trust. · **Continue** · Cancel · check box "Don't show this again"".
- **Task (orchestrator):** the link comes from `resolvePlayback` at the moment of the action, never cached; never logged (`salon/no-raw-stream-url-log`), stored, put in a route or in Details; keys, mouse and touch in TV, desktop and touch mode; English and French; tests use `provider.example` URLs only.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `ExternalPlayerPort { options(media); open(kind, source, meta) }`, `ExternalKind`, `ExternalOutcome` (`{ result: 'show-link', source }` answers `copy-link`), `PlaybackController.externalOptions(ctx)` and `openExternally(option, ctx?)` (releases the lease first, then resolves the original URL), `PlaybackState.failed.external`, `CapabilityRule`, `selectRule`. **No contract change.**
- **L7, new (platform-web):** `createWebExternalPlayer({ profile, engineMajor }): ExternalPlayerPort`: `options` = the external kinds of the profile's rule for the media that this platform implements (`copy-link` now; VLC and the bridge come with US-45c and US-45b); `open` answers `failed` (never called for `copy-link`).
- **L6, new (`features/stream-link`):** `createLinkWarning(settings?)` (`due()`, `dismiss(now)`; a `Setting` record `externalLink.warningOff` in salon-library, 03 §5.2 "warning dismissals"), `openStreamLink(overlays, { title, warning, now, resolve })`. The player's view carries `failed.external`; its model gains `linkWarning` and `copyLink()` (the failed item's link; the failure panel stays while the controller lets the stream go).

## 4. Doc sections that apply
05 §2.8, §4.8, §4.11.6, §4.14.2, §4.16, §5.4, §5.8, §7.3, §7.6; PRD US-45, SEC-04; ADR-0013; `core/app/playback/DESIGN.md` §11, §13, §17.2.

## 5. Files and lane
- **Write (L7 + FE-3):** `packages/platform-web/src/external/**` and its export line, `packages/ui/src/features/stream-link/**`, `features/movie-detail/**` (⋯ More's entry; the external action leading the row when the route puts it first), `features/player/**` (the failure panel's "Copy stream link"; the fake controller's two mocks), this brief.
- **Outside the lanes, small (listed in the PR):** `packages/ui/src/i18n/{en,fr}.ts` (the feature's catalogue, one line each), `packages/ui/src/index.ts` (the export line), `apps/web/src/app.ts` (the web port in place of `NO_EXTERNAL_PLAYER`; one warning shared by the film page and the player).
- **Not touched:** `core/ports`, `core/domain`, the capability data, the controller, docs/07.

## 6. Dependencies
US-43 (`AppServices.playability`, `Playability.externalFirst`), US-28 (`Playable.external`, the badge), US-51a (`AppErrorPanel`'s `open-external` action and its `labels`), PLY-01a (`openExternally`): merged. US-45b/US-45c add their kinds to the same port and the same dialog's warning. US-51b (in parallel) words the format failure; this item only adds its action.

## 7. Test plan
- **Unit:** the port's options per profile (desktop: `copy-link` for live, MP4, AVI, a codec rule; the iPhone, the CHiQ and the LG: none yet), `open` never resolving a link; the warning's record (read once, dismissed for good, a library that refuses), the film page's `lead`.
- **Component (happy-dom, the real shell, kit and focus engine):** the warning then the link (Continue, Cancel, Back, the box ticked once = no warning next time), the field read-only with the `provider.example` link, Select all selects it all and puts the focus in it, the resolve called once per open and again on Try again, a failed resolve, nothing in the page after Close, French words; the film page's ⋯ More (desktop only, with and without a resume point), AVI's row **Copy stream link** · ☆ Favourite · Try here anyway; the player's format panel with "Copy stream link" that keeps the panel.
- **Look:** Playwright screenshots against the mock provider, TV 1920×1080, desktop 1366×768, touch 412×915.
- **Device checks** (owner, staging, laptop): an AVI film's page leads with Copy stream link; the warning once, then the link; Select all then Ctrl+C pastes into VLC's "Open network stream" and plays; Salon's Play still works after VLC stops.

## 8. Budgets
No new request: one `resolvePlayback` per Continue (the worker builds the URL). The film page and player chunks grow by about 2 KB gzip together; the first download by the port (a few hundred bytes).

## 9. Privacy and safety notes
The link is a `PlaybackSource` held in the dialog's state while it is open, then dropped: never logged (the lint rule), stored, put in a route, a toast, Details or the key log (keys in a text field aren't logged, US-11b). Rule 4: `openExternally` releases the lease before resolving (PLY-13), so Salon holds no stream while another app plays. The warning record is a boolean.

## 10. Out of scope
VLC on the iPhone (US-45c), the CHiQ's "Open in another app" (US-45b), the player's ⋯ More in the button row and the live info panel (05 §4.11; with US-23b's info panel), the series page's ⋯ More, a Help page (AC5 is said in the dialog), the Clipboard API or `execCommand` (ADR-0013: a selectable field).

## 11. Open points
- **PO:** the French words (draft); on desktop, the AVI film's first action is Copy stream link (05 §4.8's "won't play here" row, per device) rather than ⋯ More only.
- **BE-2 (error table, with US-51b):** the table offers another app for `FORMAT_UNSUPPORTED` only; a live channel whose hls.js route failed ends as `STREAM_FAILED` (Try again · Next channel · Back), so its panel has no Copy stream link although `failed.external` holds `copy-link`. Adding `open-external` there is the table's change; the player shows it as soon as the table lists it.
- **UNVERIFIED:** that VLC desktop plays the provider's URL as copied (the owner's laptop); `select()` in Firefox and desktop Safari (only Chromium tested here).
