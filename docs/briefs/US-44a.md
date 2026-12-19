# US-44a: Subtitles and automatic tracks

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 48) |
| Priority, size | M (never cut); M |
| Lane, author | L7 Playback and platform; PLT, with the player and Settings UI as listed edits (07 row 48: PLT + FE-2) |
| Reviewer | A different agent: FE-2 (the player menus, the Settings page) or FE-1 (the kit and shell edits); the TL for the contract note in §3 |
| Design PR first? | no: it consumes PLY-01f's TrackPolicy, the controller's tracks store, UI-08's page seam and the kit as they are |
| Brief written by, date | PLT for the orchestrator, 2026-12-11, from 07 §4.3 row 48, PRD US-44, 05 §4.11, §4.12.2, §4.18; review: PO |
| Status | In review (PR #70) |

## 1. Goal
The household's subtitles and sound choose themselves, and can be changed: a **Subtitles** menu in the player (films and live) with Off and the engine's tracks, the app's own choice marked "(automatic)" and said for 4 s, a choice remembered for the item; **Settings → Playback → Audio and subtitles** with both orders, Move up / Move down and the switch, read by the track policy at each play; and the AC9 rule and notice "Subtitles may not show on this device", as capability data. By keys, mouse and touch in `?ui=tv|desktop|touch`.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 48:** "the subtitle menu, the automatic choice from `PLY-01f`, Settings → Playback → Audio and subtitles (both orders, Move up/down), the AC9 notice 'Subtitles may not show on this device'" (PLY-05, PLY-06, US-44 AC2–AC9, UX §4.12.2, §4.18).
- **US-44 AC2:** "Given the engine exposes text subtitles (HLS WebVTT, or the browser's own text tracks), then a **Subtitles** menu offers Off plus each track by language name. The choice is remembered for that item."
- **AC3:** "Given the engine exposes no tracks (for example MKV files in most browsers), then the menus are hidden, never shown empty."
- **AC4–AC7** (PLY-01f's policy, merged): audio order Français → العربية → English; subtitles on for another language, العربية → Français → English; category tags when tracks carry no language; "The choice never reloads the stream. It's applied again if the track list changes … unless I picked a track during this playback. A choice I made earlier for the same item … wins over the orders."
- **AC8:** "Settings → Playback → Audio and subtitles shows both orders and a switch, Subtitles for other languages (on). Each order lists Français, العربية and English and can be rearranged with the remote (move up, move down) or by touch. Changes apply from the next play. The settings belong to the device; the v0.2 export carries them."
- **AC9:** "… on that device the detail page of an item with a **Sub** chip and that container says 'Subtitles may not show on this device', and offers the external player where there is one (`PLY-13`). The rule is capability data, not code."
- **05 §4.18:** the chosen track carries "(automatic)" until the user picks; "a passive line shows for 4 s" ("Subtitles: العربية · automatic"); names in their own language with `lang`, else the built-in list, else the stream's label, else "Track N".
- **Task:** looks finished in the three modes (Playwright screenshots against the mock provider); tests on the mock's synthetic media.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController.tracks` / `selectText` / `selectAudio`, `PlaybackTracks` (`audioBy`/`textBy`: `auto` · `user` · `engine`), `TrackPolicy`, `chooseTrack`, `TrackPreferences`, `DEFAULT_TRACK_PREFERENCES`, `Db` and `LIBRARY_STORES.settings` (`Setting { key, value, updatedAt }`), `CapabilityProfile`. **No contract changed.**
- **New, PLT's own (`core/app/playback/track-settings.ts`):** `createTrackService({ db?, clock, log, subtitleGaps? }): TrackService & { load() }` with `prefs: ReadableStore<TrackPreferences>`, `setPrefs(next): Promise<void>` (applies at once, then stores `{ key: 'playback.trackPrefs', value }`; failure → `AppFailure` `save-settings`), `subtitlesMayNotShow(item, tags)`; `moveLanguage(order, lang, by)`. The policy's `prefs()` reads `TrackService.prefs`.
- **New capability data (`core/capabilities/subtitle-gaps.ts`):** `subtitleGapsFor(profileId): readonly string[]`, containers whose subtitle tracks the engine can't show; `['mkv']` for every profile (OD-08 default, G0-18 UNVERIFIED).
- **Contract change needed (not made):** the gaps belong in `CapabilityProfile` (for example `subtitleGaps?: readonly string[]`); until a contract PR, they sit beside it, keyed by profile ID.
- **UI:** `AppServices.tracks?: TrackService` (shell types, one optional field).

## 4. Doc sections that apply
PRD US-44; 05 §4.11.1, §4.11.3, §4.11.4, §4.12.2, §4.18, §5.2, §5.3 rule 4, §7.6, §8.2 (Select, OptionsMenu, OrderRow, Notice); ADR-0019 §6; PLY-01f's brief.

## 5. Files and lane
- **May write (L7):** `packages/core/src/app/playback/track-settings*.ts`, `packages/core/src/capabilities/subtitle-gaps*.ts` and both index files.
- **Listed edits outside the lane:** `packages/ui/src/features/tracks/**` (new: menus, names, the automatic line, the page, the notice), `packages/ui/src/features/player/**` (controls, keys, model, screen, styles, tests), `packages/ui/src/shell/types.ts` (one field), `packages/ui/src/i18n/{en,fr}.ts`, `packages/ui/src/index.ts`, `apps/web/src/app.ts` (+ its test), this brief.
- **Kit fixes the screenshots showed (L5, CSS only):** `components/rows.module.css` (OrderRow: the name at the row's start, buttons on one line, one column width on the phone, the TV focus fill's number), `components/choice.module.css` (the Select's label and an option's note on the TV focus fill).

## 6. Dependencies
PLY-01f (TrackPolicy, the tracks store), UI-08 (`SettingsPages.tracks`), US-42 (the player), CORE-11b (`salon-library`): merged. US-27/US-33 (detail pages) use `SubtitleNotice` and `subtitlesMayNotShow`; US-44b adds the Audio menu (`MENUS` in `controls.tsx`).

## 7. Test plan
- **Unit:** `track-settings.test.ts` (parse, move, store, read back, ordered writes, failures, AC9), `subtitle-gaps.test.ts`, `names.test.ts`, `auto-line.test.ts`, `page-scroll.test.ts`.
- **Component (happy-dom, real shell, focus engine and kit):** `page-screen.test.tsx` (from Settings' row; keys, focus kept on the moved row's button, announced; mouse and touch; the switch; a write not kept; Back; French), `player-tracks.test.tsx` (hidden when empty; the Select and its menu; "(automatic)"; TV keys; live's Right; touch's sheet; the 4-s line), `notice.test.tsx`, `app.test.ts` (stored, used by the policy, read after a reload).
- **Look:** Playwright against the mock provider (live HLS carries an Arabic WebVTT track), TV 1920×1080, desktop 1366×768, touch 412×915 and 915×412, English and French.
- **Device checks** (owner, staging): in the PR.

## 8. Budgets
The page is a lazy chunk (≈ 3 KB gzip); the player chunk grows by the menus. No request, no reload on a choice (AC7).

## 9. Privacy and safety notes
Track names and languages only: never a stream URL in the menus, the line, the store or the logs (Logger only, codes). One `<video>`, no second stream. No secure-context API. CSS: no inline style attribute (the TV page scroll writes `style.transform` through the CSSOM, as the virtualiser does).

## 10. Out of scope
The Audio menu (US-44b), the detail pages that show the notice (US-27/US-33), the external player (PLY-13), the v0.2 export, downloaded subtitles (PLY-07), cue position and style.

## 11. Open points
In the PR: the contract note (§3), G0-18 (which containers each device can't show: UNVERIFIED), cue placement on TV overscan (UNVERIFIED).
