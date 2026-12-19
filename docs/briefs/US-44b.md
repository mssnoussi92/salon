# US-44b: The audio track menu

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 54) |
| Priority, size | S (cut 5); S |
| Lane, author | L6 Features; FE-2, with PLT's tracks model and engine test as listed edits (07 row 54: FE-2) |
| Reviewer | A different agent: PLT (the tracks-model fix, the contract test) or FE-1 (the player's look) |
| Design PR first? | no: it adds `'audio'` to US-44a's shared track menus and consumes PLY-01f as it is |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-11, from 07 §4.3 row 54, PRD US-44 AC1, 05 §4.11.1, §4.11.3, §4.11.4, §4.18; review: PO |
| Status | In review (PR #75) |

## 1. Goal
When the engine offers more than one sound (hls.js renditions on live HLS; a film's `audioTracks` where the browser has them), the player offers an **Audio** menu beside US-44a's **Subtitles**: the tracks by language name, the app's own choice marked "(automatic)", a pick switched on the same stream and remembered for the item. With one sound or none, no menu: no dead end. By keys, mouse and touch in `?ui=tv|desktop|touch`.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 54:** "The audio track menu (shares `US-44a`'s code)" (PLY-04, US-44 AC1).
- **US-44 AC1:** "Given the engine exposes more than one audio track (for example Safari with HLS, or hls.js), then the controls offer an **Audio** menu listing tracks by language name ("Track 2" if there's none). The choice is remembered for that item."
- **AC3:** "Given the engine exposes no tracks …, then the menus are hidden, never shown empty."
- **AC7:** "The choice never reloads the stream. … A choice I made earlier for the same item (AC1, AC2) wins over the orders."
- **05 §4.11.1:** button row "«10 · ▶/❚❚ · 10» · **Audio ▾** (when the engine exposes more than one audio track) and **Subtitles ▾**"; **§4.11.3** live info panel "**Audio ▾** · **Subtitles ▾**"; **§4.11.4** phone "Audio   Subtitles" in the top bar; **§4.18** "In the **Audio** and **Subtitles** menus, the automatic choice carries "(automatic)" until the user picks something"; "Sound: Français · automatic" for 4 s.
- **Task:** tests with the synthetic media's two audio renditions; looks finished in the three modes (Playwright against the mock provider).

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController.tracks` / `selectAudio`, `PlaybackTracks` (`audioBy`), `TrackPolicy`, `chooseTrack`, `ItemPrefs.audioTrack`. **No contract changed.**
- **Shared, US-44a's:** `useTrackMenu`, `TrackSelect`, `hasMenu(now, 'audio')` (two tracks or more), `trackNames`, `watchAutoChoice`. US-44b adds `'audio'` to `MENUS` in `controls.tsx`, first.

## 4. Doc sections that apply
PRD US-44; 05 §4.11.1, §4.11.3, §4.11.4, §4.18, §3.1 (phone portrait < 600 px); PLY-01f's and US-44a's briefs.

## 5. Files and lane
- **May write (L6):** `packages/ui/src/features/player/**` (controls, styles, the new `player-audio.test.tsx`), this brief.
- **Listed edits outside the lane (L7, PLT):** `packages/core/src/app/playback/tracks.ts` (the fix below) and its test in `media.test.ts`; `packages/platform-web/src/engines/controller-hlsjs.test.ts` (the contract test).
- **Bug found and fixed (PLT's tracks model):** `select()` and `apply()` wrote the store from a copy taken *before* `engine.selectAudio`; hls.js reports its tracks from inside that call when it can switch at once, so the copy overwrote the engine's fresh report (`isDefault` stayed on the old track). Each write now starts from the store as it is after the call, and a pick ends the policy before the engine call.

## 6. Dependencies
US-44a (the menus, merged #70), PLY-01f (policy, memory), PLY-01d (hls.js renditions), PLY-01c (html5 `audioTracks`), CORE-11b (`salon-library` item prefs): merged.

## 7. Test plan
- **Component (happy-dom, real shell, focus engine and kit):** `player-audio.test.tsx`: one sound or none hides Audio (film, live, touch; the row's Right on live finds nothing); two show "Audio: Français" before Subtitles; the menu names the renditions in their own language with `lang`, no Off, "(automatic)" only for the app's choice; a click, keys (TV: seek → Down → Right ×2; live: Right) and a tap pick through `selectAudio`; Back closes; the open menu follows the list and closes at one sound; "Track 2" and same-name tracks; the "Sound: … · automatic" line; French.
- **Unit (core):** `media.test.ts`: an engine that reports its tracks inside the switch keeps that report, for a pick and for the policy's own switch (fails before the fix).
- **Browser contract (Chromium, mock provider, synthetic `master.m3u8`):** `controller-hlsjs.test.ts`: French automatic; `chooseTrack(ar)` plays `audio-ar` on the same stream (one 302), credited to the user, stored as `{ index: 1, lang: 'ar', label: 'العربية' }`; a new controller and policy over the same store pick Arabic again over the order.
- **Look:** TV 1920×1080 (live by keys, a film by keys), desktop 1366×768 (live and a film by mouse), touch 412×915 and 915×412 (live by taps), English and French; a film in a default Chrome shows no Audio menu.
- **Device checks** (owner, staging): in the PR.

## 8. Budgets
The player chunk grows by a few bytes (one menu kind, a few CSS rules). No request, no reload on a pick (AC7: the contract test counts the 302s).

## 9. Privacy and safety notes
Track names and languages only: never a stream URL in the menu, the store, the remembered record or the logs. One `<video>`, one stream. No secure-context API. CSS only through the stylesheet.

## 10. Out of scope
Audio preferences in Settings (US-44a: merged), the live info panel's other actions (US-21 to US-23a), the phone's portrait page under the 16:9 video (UI-06, PLT-02), a full-screen icon (the kit's icon set, FE-1).

## 11. Open points
In the PR: which engines list a film's audio tracks on each device (GA-10, UNVERIFIED: a default Chrome lists none, so the Fold 4 and the laptop show Audio on live HLS only); the real provider's renditions (UNVERIFIED).
