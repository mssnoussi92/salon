# PLY-01f: Track preferences in the PlaybackController

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch (07 §4.3 row 34) |
| Priority, size | M (never cut); M |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for the seam refinements in `core/app/playback/types.ts` (not a contract) |
| Design PR first? | no: the `TrackPolicy` seam and the tracks store are PLY-01a's (design PR #30, DESIGN.md §10); this item fills the seam |
| Brief written by, date | PLT for the orchestrator, 2026-12-10; review: TL |
| Status | In review (PR #61) |

## 1. Goal
The household hears French, Arabic or English without opening a menu, and gets subtitles when the sound is in another language (OD-01). The provider sends no track information, so the controller decides after the stream loads, from what the engine reports, and again when hls.js adds tracks late. The player screen gets what its audio and subtitle menus need (US-44a, US-44b).

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 34:** "**Track preferences** in the `PlaybackController`: after load, audio FR → AR → EN, subtitles AR → FR → EN when the audio is another language, the category hint when tracks carry no language, a per-item choice wins, re-applied when tracks change".
- **US-44 AC4:** "The app picks the first audio track whose language is in the audio order, **Français → العربية → English** by default. If no track has a recognised language, the engine's default track stays."
- **US-44 AC5:** "When the audio is in another language, the app turns on the first subtitle track in the subtitle order, **العربية → Français → English** by default. When the audio is in a preferred language, subtitles stay off. When no subtitle track matches, or the audio language can't be told, subtitles stay off."
- **US-44 AC6:** "**When tracks carry no language** (the common case), the category's tags decide (ADR-0019 §6): a **Sub** tag means "another language", so subtitles turn on if a track exists; an FR, AR, EN or Dub AR tag means "a preferred language", so they stay off."
- **US-44 AC7:** "The choice never reloads the stream. It's applied again if the track list changes (live HLS can add tracks late), unless I picked a track during this playback. A choice I made earlier for the same item (AC1, AC2) wins over the orders."
- **Checks:** an engine contract test on the synthetic HLS (French audio picked; Arabic subtitles on in the other-language case) plus unit tests; `pnpm verify`, `pnpm build && pnpm build:check` green; `pnpm knip` no worse than `main`.

## 3. Contracts and types
- **Frozen, consumed, unchanged:** `PlaybackController.tracks`, `selectAudio`, `selectText`; `PlaybackTracks`, `PlaybackTrack.trackLang`, `TrackChooser`; `Track`, `EngineTracks`; `PlayContext.langHint`, `ZapEntry.langHint`; `TrackLang`, `TrackPreferences`, `DEFAULT_TRACK_PREFERENCES`; `ItemPrefs` and the domain's `TrackChoice` (`{ lang?, label?, index }`); `LibraryRepository.itemPrefs`, `setItemPrefs`. **No contract change.**
- **New (L7, `@salon/core/app`):** `createTrackPolicy({ log, clock, prefs?, memory? }): TrackPolicy`; `ItemTrackMemory = Pick<LibraryRepository, 'itemPrefs' | 'setItemPrefs'>`; `chooseTrack(playback, track | null)` (a track by its kind; `null` = subtitles off).
- **Seam refinements (L7's `types.ts`, PLY-01a's seam, not a contract):** `TrackLists.audioId` (the audio playing now), `TrackChoice.audioBy`/`textBy` (`'user'` for the item's remembered choice, as `TrackChooser` documents), `TrackPolicy.remember(ctx, kind, track, index)` (the track's place, for "matched by language, label and position").

## 4. Doc sections that apply
- ADR-0019 §6 (the rules, the language table); ADR-0005 §7; PRD US-44 AC1–AC8; DESIGN.md §10 and the new §10.1.

## 5. Files and lane
- **Wrote (L7):** `packages/core/src/app/playback/` (`track-policy.ts`, `track-langs.ts`, `tracks.ts`, `types.ts`, `index.ts`, `DESIGN.md`, `track-policy.test.ts`, `track-langs.test.ts`, `media.test.ts`), `packages/platform-web/src/engines/controller-hlsjs.test.ts`, this brief.
- **Outside the lane, needed:** `apps/web/src/app.ts` (one dep: `tracks: createTrackPolicy({ log, clock })`, without it nothing changes on staging) and one assertion in `apps/web/src/app.test.ts`.
- **Not touched:** `core/ports`, `core/domain`, the mock provider and its media, the UI, `docs/07`.

## 6. Dependencies
PLY-01a (the seam, the tracks store), PLY-01d (hls.js tracks), CORE-18a (the category tags). Feeds US-44a and US-44b (menus, Settings → Playback → Audio and subtitles).

## 7. Test plan
- **Node (core):** `track-langs.test.ts`: codes, regions, names in both scripts, labels, what counts as "no language". `track-policy.test.ts`: the audio order and the setting; subtitles for another language, the switch, no match; every category-hint case; the remembered choice (matched by language, label and place; subtitles off counts; written in one record per item; read once per item; a failed read or write logged); `chooseTrack`; inside the controller on the fake engines: tracks arriving late, a pick remembered and applied as `'user'` on the next play, no reload. `media.test.ts`: the seam refinements.
- **Browser mode (platform-web, real Chromium, QA-02 mock):** in `controller-hlsjs.test.ts`, master playlists written over the synthetic media: French audio picked over a default Arabic rendition, on the same stream (one 302); Arabic subtitles shown for Turkish audio, before French ones; no LANGUAGE in the playlist: Sub turns subtitles on, FR keeps them off.
- **Device checks** (owner, staging): on the laptop's Chrome and the Fold 4, play a live channel with several audio renditions: French is heard if the channel has it. The OD-01 items (a `[مترجم]` film, an "English Sub" episode, an `.mkv` film) wait for the screens that pass the category hint (§11).

## 8. Budgets
First download: 82.4 → 84.3 KB gzip of 150 KB (+1.9 KB: the policy, its table and the shared `normaliseText`, which the main chunk didn't carry before; the data worker already did). No new chunk, no request.

## 9. Privacy and safety notes
No URL, account or host: the policy logs two fixed warnings with no fields; it stores only a track's `lang`, `label` and place, per `ItemKey`, in salon-library. Rules at risk: 4 (a switch is the engine's own, on the same stream: the contract test counts one 302), 12.

## 10. Out of scope
The menus and the AC9 notice (US-44a, US-44b), Settings → Playback → Audio and subtitles and its storage (US-44a), opening salon-library in the root (the saved-accounts wiring; then pass `memory`), passing `langHint` from the screens (the real screens), downloaded subtitles (PLY-07, Later).

## 11. Open points
- **Follow-up (screens, FE):** the skeleton passes no `langHint`; the real screens must pass the category's `langTags` in `PlayContext.langHint` and `ZapEntry.langHint`, or the category hint never applies.
- **Follow-up (root):** pass `memory` (the LibraryRepository) once the root opens salon-library, so a pick is remembered across plays.
- **Interpretation (TL):** ADR-0019 §6 step 4 says "off when nothing matches"; US-44 AC6 and ADR-0005 §7 say "on if a text track exists". Applied as: when no text track carries any language, the shown or first one; when they name languages and none is in the order, off.
- **UNVERIFIED:** what each engine reports as the selected track (GA-10); whether subtitled content has separate tracks (G0-18); a FORCED rendition is turned off like any other when the audio is preferred.
