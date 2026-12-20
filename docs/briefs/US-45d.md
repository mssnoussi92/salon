# US-45d: "Open in another app" from a browser on an Android phone or tablet (`intent:` URL)

| | |
|---|---|
| Release / milestone | v0.1, round 12 (OD-14: the Fold 4 first) |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform (`platform-web/external`, `core/app/playback` tests); PLT, with the player's ⋯ More (FE-2), the film page's action (FE-3) and the stream-link dialogs (FE-3) as listed edits |
| Reviewer | A different agent (FE-2 or FE-1); the TL for the security part (SEC-04: a credential-bearing URL handed to another app) |
| Design PR first? | no: the port, `openExternally` and `ExternalOpenResult` are frozen (`CORE-01`); DESIGN.md §11 says what the controller does |
| Brief written by, date | PLT for the orchestrator, 2026-12-19, from PRD US-45, PLY-13, SEC-04, OD-14, PLT-03b, 05 §4.8, §4.11, §4.14.2, §4.16 |
| Status | In review (PR #18) |

## 1. Goal
On the Fold 4 (Chrome on an Android phone that unfolds to a tablet; device family `android-browser` since PLT-03b), a film Chrome can't play (AVI, raw TS, DTS sound) can still be watched: **Open in another app** hands the stream to a video player such as VLC through Chrome's `intent:` URL. It is also the way out for any film, episode or channel that fails here. The `android-intent` route has been in the capability table since PLT-03 (`androidRules('android-intent')`); the web port did not implement it yet.

## 2. Acceptance criteria (copied, not linked)
- **PRD US-45 AC2:** "CHiQ: **Open in another app** asks Android to open the stream in another app, through the `DIST-07` launcher's bridge (or an `intent:` URL if a browser is used instead). It's hidden if G0a shows it doesn't work on that route."
- **PRD US-45 AC1 (the hint):** "If VLC hasn't opened after 2 s, a hint suggests installing it."
- **PRD US-45 AC4:** "The first time on each device, a warning says: "This link contains your account password. Only open it in apps you trust." It has **Don't show again**." (the warning US-45a shows, one per app.)
- **PRD US-45 AC5:** "Help states the limitation: watching in VLC doesn't update the resume point."
- **PRD SEC-04, 03 §7:** "External player: a credential-bearing URL goes to another app → `SEC-04` warning the first time on each device".
- **05 §4.8:** "Container won't play here: **Open in VLC** · ☆ Favourite · Try here anyway · ⋯ More" (per device); "⋯ More holds what's rare: Open in another app (CHiQ) or Copy stream link (desktop), Remove from Continue watching".
- **05 §4.11.1, §4.11.4:** the player's "⋯ More (Open in another app, Copy link, where offered)"; on the phone "⌄ … Audio ⋯" in the top bar.
- **05 §4.14.2 Format not supported:** "Open in VLC / Open in another app / Copy link (per device) · Back".
- **Task (orchestrator):** an `intent:` URL with a video MIME type and a browser fallback that comes back to Salon, never to the stream URL; opened from the user's tap only; offered where the table puts external first or second for `android-browser` (AVI, raw TS, DTS, and the fallback for the rest); the hint after about 2 s ("If nothing opened, install a video player such as VLC"); the stream URL never logged nor put in a route; the lease released first. Keys, mouse and touch in TV, desktop and touch mode; English and French.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `ExternalPlayerPort { options(media); open(kind, source, meta) }`, `ExternalKind`, `ExternalOpenResult` (`opened` · `unknown` · `failed`), `ExternalOutcome`, `PlaybackController.externalOptions(ctx)`, `openExternally(option, ctx?)` (stop with `external` first, resolve, an `external` lease holder, then `open`), `PlaybackState.failed.external`, `Clock`, `Lifecycle`. **No contract change.**
- **L7, new (platform-web):** `intentUrlOf(source, { title, fallback }): string | null`; `videoTypeOf(container)`; `createWebExternalPlayer({ profile, engineMajor, clock, lifecycle, page? })`: `android-intent` where the profile lists it on a Chrome-based Android browser (`android-browser`, `android-tv-browser`); `open` goes to the `intent:` URL and answers `opened` if the page is hidden within 2 s (the other app in front), else `unknown`; `failed` when the page has lost the tap's activation (Chrome would block it) or the URL isn't http(s).
- **L6, new:** `openInApp(overlays, spec)` (stream-link: the shared warning, then "Opening in another app…", then the hint or the failure, with Try again); the film page's model `openApp(kind)`; the player model's `external` store and `openExternal(kind)` (Copy stream link's `copyLink()` becomes `openExternal('copy-link')`).

## 4. Doc sections that apply
05 §2.8, §4.8, §4.11.1, §4.11.4, §4.14.2, §4.16, §5.4, §5.8, §7.3; PRD US-45, SEC-04; 03 §7; ADR-0013; `core/app/playback/DESIGN.md` §11, §13; OD-14.

## 5. Files and lane
- **Write (L7):** `packages/platform-web/src/external/**`, `packages/core/src/app/playback/external.test.ts`, this brief.
- **Listed edits outside L7:** `features/stream-link/**` (the second dialog), `features/player/**` (⋯ More, the failure panel's label), `features/movie-detail/**` (the leading action and ⋯ More's entry), `apps/web/src/app.ts` (the port gets the clock and the lifecycle: one line).
- **Not touched:** `core/ports`, `core/domain`, the capability data, the controller's code, docs/07.

## 6. Dependencies
PLT-03b (`android-browser` and its rules), US-45a (the warning, the port, the panel's `open-external` action), US-43 (`externalOptions`, `Playability.externalFirst`), US-28 (the badge "Plays in another app"): merged.

## 7. Test plan
- **Unit (platform-web, real Chromium):** the `intent:` URL (http and https, the port kept, the fragment dropped, `;` `#` `=` and non-Latin titles escaped, the MIME per container, the fallback encoded and http only); the options per family and container (AVI, TS, DTS first; MP4, MKV, live second; desktop still `copy-link`; the iPhone, the CHiQ launcher, the APK and the LG none); `open`: the URL handed to the page once, `opened` when hidden within 2 s, `unknown` after 2 s, `failed` without activation, for `copy-link` and for a non-http source.
- **Controller (core):** `android-intent` with a channel playing: the stream released and the lease free before the port opens the other app; no log line with the URL.
- **Component (happy-dom, the real shell, kit and focus engine):** the film page on `android-browser`: AVI leads with Open in another app, MP4 has it in ⋯ More; the warning once, then "Opening…", the hint after the port's `unknown`, Try again asks again, `opened` closes it, `failed` says so; the player's ⋯ More (TV row, live row, touch top bar) with Open in another app, the stream stopped first and the panel focused after Close; by keys ⋯ stays last in its row (an explicit focus `order`) when the track menus arrive after it, on a live channel and a film; the failure panel's "Open in another app"; French; nothing of the URL in the page.
- **Look:** Playwright screenshots against the mock provider with an Android phone's user agent: touch 412×915 (the film page, ⋯ More, the warning, the hint) and TV 1920×1080, desktop 1366×768.
- **Device checks (owner, the Fold 4):** an AVI film leads with Ouvrir dans une autre app; the warning once; VLC (or the chooser) opens and plays; back in Salon, Play again works; with no video player the hint shows.

## 8. Budgets
No new request: one `resolvePlayback` per open (the worker builds the URL). First download: the port grows by under 1 KB gzip; the film page, player and stream-link chunks by about 2 KB together. CSS: a few rules in the lazy stream-link chunk.

## 9. Privacy and safety notes
The URL goes from the controller to the port's `intent:` URL and to the other app only: never logged (the lint rule; the tests read the log), stored, put in a route, history or the fallback (the fallback is Salon's page). Rule 4: `openExternally` releases the lease before resolving; the player shows "Playback stopped" after. Rule 6: no secure-context API (`navigator.userActivation` is read by feature check, it is not one).

## 10. Out of scope
The CHiQ's launcher bridge (US-45b), VLC on the iPhone (US-45c), the series page's ⋯ More, a Help page, OD-14's "controls stay on failure" (its own item), autoplaying another app.

## 11. Open points
- **UNVERIFIED on the Fold 4** until the owner tries it: that Chrome opens the chooser or VLC from the `intent:` URL after the async resolve (Chrome keeps a tap's activation 5 s); that the fallback comes back without a reload; the `video/*` type for live HLS.
- **PO:** the French words (draft).
- **Plan correction:** 07 has no US-45d row; US-45b (CHiQ) keeps the launcher bridge.
