# CORE-13: the UpdateService ("Update available", and a failed chunk offers the reload)

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch (07 §4.3 row 9) |
| Priority, size | M; S |
| Lane, author | L3 Core domain and services; BE-2 (`core/app/update`). The banner in the shell is FE-1's: a listed edit, with the composition root's wiring (`apps/web`) |
| Reviewer | A different agent: FE-1 (the shell's banner and failed screen) or PLT (the playback states read); the TL (no service worker, no secure-context API) |
| Design PR first? | no: a service on frozen ports (`Clock`, `Logger`, `Lifecycle`, `PlaybackController.state`) and the kit's `Banner` and `ErrorPanel` |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-13, from 07 §4.3 row 9, PRD US-62 AC4 and `SRV-20`, 03 §3 (UpdateService row), §4 (releases), 05 §4.14, §4.15; review: TL |
| Status | In review (PR #114) |

## 1. Goal
A deploy changes what `/version.json` names while TVs keep the old build open for days. The app
reads `/version.json` when the viewer comes back to Home (at most every 30 min, and on Home every
30 min while it stays open), and when another build is deployed shows **"A new version of Salon is
ready." · Reload now · ✕** at the top of Home: never during playback, never taking the focus. A
screen whose lazy chunk no longer loads asks the same question at once and shows **Salon has been
updated · Reload now** instead of a broken screen. No service worker (ADR-0013).

## 2. Acceptance criteria (copied, not linked)
- **US-62 AC4** (PRD §4): "Given a new version is deployed while the app is open, then the app offers **Update available, reload** the next time the user returns to Home. It never does this during playback."
- **03 §3, UpdateService:** "Polls `/version.json` on returning to Home; shows "Update available"; recovers from a failed chunk load."
- **05 §4.14.1 Banner:** "The active account's state (expiring, expired) or an available update · A full-width row at the top of Home, with actions and ✕ · Focus (TV): Not taken; reachable with Up."
- **05 §4.15 (row Update available):** "banner on Home only, never during playback · A new version of Salon is ready. · **Reload now** · ✕ · US-62 AC4."
- **05 §4.14.1 Panel in place:** "A centred panel inside that area: icon, title, one sentence, actions · The panel's first action."
- **The round's task:** at most every 30 min; never blocking; a failed lazy chunk offers the reload instead of a broken screen; no service worker; keys, mouse and touch in the three UI modes, English and French.

## 3. Contracts and types
Frozen, consumed as is: `Clock` (`now`, `monotonic`, `after`), `Logger`, `Lifecycle.on('visible')`,
`PlaybackController.state`, `ReadableStore`/`writable`/`derived` (`core/ports`). New, in
`core/app/update` (not a port):
```ts
interface UpdateOffer { readonly buildId: string }
interface UpdateServiceDeps {
  clock: Clock; log: Logger; running: string | null;            // this page's build; null in dev
  fetchVersion(signal: AbortSignal): Promise<unknown>;          // `/version.json`, no-store
  playback: Pick<PlaybackController, 'state'>; lifecycle?: Pick<Lifecycle, 'on'>; reload(): void;
}
interface UpdateService {
  available: ReadableStore<UpdateOffer | null>;   // another build is deployed
  banner: ReadableStore<UpdateOffer | null>;      // …and Home shows, nothing plays, not dismissed
  atHome(home: boolean): void; chunkFailed(): Promise<boolean>;
  dismiss(): void; reload(): void; dispose(): void;
}
```
`/version.json` (ADR-0009): `{"version":"0.0.0","buildId":"20261213-0815-0a1b2c3","builtAt":"…","mode":"test"}`.
The running build comes from `import.meta.env.BASE_URL` (`/r/<buildId>/`). A rollback (an older
build) is offered too: any other valid buildId. `ShellUpdates` (`ui/shell/types.ts`) is the shell's
`Pick` of it; `createShell({ updates })` is optional.

## 4. Doc sections that apply
- 03 §4 releases, 06 §3 Caddy: `/r/<buildId>/` kept for 5 releases; `/` and `/version.json` no-cache.
- ADR-0013: no service worker, no Cache Storage; the HTTP cache and `version.json` instead.
- 05 §4.14.1, §4.15 (words), §5.4 (Up from Home's first row reaches the banner), §5.8 (touch sizes).

## 5. Files and lane
- **May write:** `packages/core/src/app/update/**`, `packages/core/src/app/index.ts` (one export).
- **Listed edits (FE-1):** `ui/shell/{types,navigation,create-shell,shell-view}.ts(x)`, `ui/shell/update-banner.tsx` (new), `ui/shell/shell.module.css`, `ui/shell/messages.{en,fr}.ts`, `ui/shell/header/header-model.ts` (the banner keeps the TV header in view), `ui/components/feedback.module.css` (the kit banner wraps its actions below the words on a phone). **apps/web:** `app.ts`, `main.ts`, `updates.ts` (new).
- **Must not touch:** `core/ports`, `core/domain`, `core/data/api.ts`, `core/app/catalogue.ts`, docs/07.
- WSK-01 left no update or chunk-recovery code to remove.

## 6. Dependencies
UI-01 (the shell), PLY-01a (`PlaybackController.state`), CORE-04d (`Clock`), FND-07 (`version.json`
and `/r/<buildId>/`): all Done.

## 7. Test plan
- **Unit (core, fake clock):** no read within 30 min of the load; a read 30 min on, offered on Home only; the timer while Home stays open; nothing read away from Home; `visible`; failed, invalid and hung (5 s abort) reads logged; dev (`running` null); hidden while starting, playing, recovering or releasing; ✕ and a newer build; rollback; `chunkFailed` immediate and shared; `dispose`.
- **Component (happy-dom):** the banner between the header and the screen, focus not taken; the key map (Up/Down through `banner/update.reload`, `banner/update.close`); OK and clicks; TV collapse; hidden under a dialog; French; the failed chunk's panel (Reload now focused) and Try again otherwise; the screen stays loading meanwhile.
- **Root (apps/web):** the service wired to the playback, Home and `location.reload`; Reload now reloads.
- **Look:** `pnpm build:test` behind a stand-in for Caddy whose `/version.json` names another build and which 404s a chunk; mock provider; TV, desktop, touch, en and fr.
- **Device (owner, staging):** deploy while a TV shows Home; wait 30 min or leave and come back.

## 8. Budgets
One `/version.json` (~100 B) per 30 min at most; no request while playing or away from Home. The banner
is one row of the kit (no new chunk), about a dozen elements in TV mode.

## 9. Privacy and safety notes
Same-origin, no new host. Logs carry only build IDs. No secure-context API (lint `salon/no-secure-context-api`), no service worker, no stream URL. `sessionStorage` keeps one key (the build a failed start reloaded for), so a failed start reloads at most once per deployed build.

## 10. Out of scope
A failed hls.js engine chunk (PLT) or i18n chunk on a language switch (UI-09); a static bilingual "can't start" page; release notes; forcing a reload; the companion (v0.2).

## 11. Open points
- UNVERIFIED: the LG browser and the CHiQ WebView honour `no-cache` on `/` and `/version.json` (owner, staging).
- UNVERIFIED: the TV banner is one line in both languages at 1080p (seen in Chromium only).
- The failed-screen panel's icon takes the kit's danger colour (FE-1: an info tone?).
- On touch, a screen without the header (Settings) that fails shows no Back: Reload now is the only way on in a Home Screen app (FE-1, pre-existing for Try again).
