# PLY-07a: A subtitle file from the device

| | |
|---|---|
| Release / milestone | v0.1 M2 (07 §4.3 row 57, added by OD-09) |
| Priority, size | M; M |
| Lane, author | L7 Playback and platform; PLT, with FE-2's player and tracks features as listed edits (07 row 57: PLT + FE-2) |
| Reviewer | A different agent: FE-2 (the menu, the player) or FE-1 (the kit edit); the TL for the contract note in §3 |
| Design PR first? | no: it fills the seam OD-09 §6 names ("the subtitle path accepts tracks from outside the stream") with L7 extensions, as BUG-SEEK-1 did |
| Brief written by, date | PLT for the orchestrator, 2026-12-12, from OD-09, 07 §4.3 row 57, PRD PLY-07, US-44 AC3 (amended); review: TL |
| Status | In review (PR #100) |

## 1. Goal
Chrome (the laptop, the Fold 4) plays a film's picture and sound but shows none of the subtitle tracks inside MP4, MKV or WebM files (OD-09 evidence), so US-44 AC3 hides the Subtitles menu for every film. Now, where the device has a file picker, the player's **Subtitles** menu is always offered on films and episodes, with **Load a subtitle file…**: a `.srt` or `.vtt` from the phone or the laptop shows over the film, with a timing offset, kept while the item plays (a far seek, a recovery, the long-pause reload) and dropped when another item starts. v0.2's online search (`PLY-07b`) gives the same path its text.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.3 row 57:** "**A subtitle file from the device** (OD-09): where there is a file picker (desktop, phone), the Subtitles menu is always offered on films and episodes with **Load a subtitle file…** (`.srt`, `.vtt`; UTF-8, Windows-1256 and Windows-1252 read), shown as a WebVTT track from a `blob:` URL, with a timing offset" (PLY-07, US-44, OD-09).
- **US-44 AC3 (amended by OD-09):** "Given the engine exposes no tracks …, then the menus are hidden, never shown empty. … *Where the device has a file picker, the Subtitles menu is always offered on films and episodes, with **Load a subtitle file…** (`PLY-07a`); the Audio menu keeps this rule.*"
- **OD-09 §2:** "**Load a subtitle file…** (`.srt`, `.vtt`) next to any track the engine reports. US-44 AC3 … now applies only where there is no file picker (the TVs)."
- **Task (orchestrator, 2026-12-12):** (1) decided by device profile or capability data, not UI mode, never on the LG or CHiQ profiles; by keys, mouse and touch; an `<input type=file>` opened from the user's press, no secure-context API. (2) UTF-8 (with or without BOM), else Windows-1256 when the bytes look Arabic, else Windows-1252; SRT to WebVTT (comma decimals, numbering, keep `<i><b><u>`, drop other tags and `{\an8}` codes); refuse files over 2 MB or with no cue. (3) A WebVTT `<track>` from a `blob:` URL, styled through `::cue`; listed by its file name; can be turned off. (4) A timing offset in −/+ 0.5 s steps, shown, reset per item. (5) Kept across every engine reload of the same item, dropped when another item starts; session only, no file text stored, nothing logged. (6) The engine port is frozen: an L7 extension checked at runtime; the contract change written down.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlayerEngine`, `PlaybackController` (`tracks`, `selectText`), `PlaybackTracks`, `PlaybackTrack`, `TrackPolicy`, `DeviceInfo`, `CapabilityProfile`. **No contract changed.**
- **L7's own (`core/app/playback/types.ts`):** `SubtitleCue { start, end, text }`; `OutsideSubtitles { source: 'file' | 'online', label, cues }` (PLY-07b's seam); `OutsideTextState { track, source, offsetSec }`; `OUTSIDE_TEXT_ID`; the engine extension `OutsideTextEngine.setOutsideText({ vtt, label, showing } | null)`; the controller extension `OutsideSubtitlesControl { outsideText, addSubtitles(subtitles), shiftSubtitles(deltaSec) }`, which `PlaybackControllerHandle` implements and `outsideSubtitlesOf(playback)` finds at run time. The outside track joins `tracks.text` (last, by its file name) and is picked through the frozen `selectText(OUTSIDE_TEXT_ID)`; Off is `selectText(null)`.
- **Pure (`subtitles.ts`, `subtitle-file.ts`):** `parseSubtitles(text)`, `toWebVtt(cues, offsetSec)`, `decodeSubtitleBytes(bytes)`, `readSubtitleFile(name, bytes)` → `{ ok: true, subtitles }` or `{ ok: false, problem: 'too-large' | 'no-cues' }`; `SUBTITLE_FILE_MAX_BYTES` (2 MB).
- **Capability data (`core/capabilities/subtitle-files.ts`):** `subtitleFilesFor(profileId, device)` from `SUBTITLE_FILE_TABLE`: yes on desktop and iPhone profiles, no on the LG, the CHiQ launcher and the APK; `android-tv-browser` (which also serves Android phones, the Fold 4) only when the device's own hint isn't `tv`.
- **Contract change needed (not made):** `PlayerEngine.setOutsideText?(text: { vtt; label; showing } | null): void` in `ports/player.ts`, and on `PlaybackController` `outsideText`, `addSubtitles`, `shiftSubtitles`; `CapabilityProfile.subtitleFiles?: boolean`.

## 4. Doc sections that apply
OD-09; PRD US-44, PLY-07; 05 §4.11.1, §4.11.4 (the menus' place, the phone's sheet), §4.18 (the menus' names), §4.14.1 (toasts), §2 tokens; `core/app/playback/DESIGN.md` §5.3, §7.3, §10, §10.1; BUG-SEEK-1's brief (the extension pattern).

## 5. Files and lane
- **L7:** `packages/core/src/app/playback/` (types, controller, tracks model, the new `outside-text.ts`, `subtitles.ts`, `subtitle-file.ts`, DESIGN.md, specs, the fake engine), `packages/core/src/capabilities/subtitle-files*.ts` and its index line, `packages/platform-web/src/engines/` (the html5 engine, `outside-track.ts`, `html5-tracks.ts`, its browser tests in `html5-engine.test.ts`, `controller-html5.test.ts` and `subtitle-files.test.ts`, the self-written files in `subtitle-fixtures/`).
- **Listed edits outside L7:** `packages/ui/src/features/tracks/**` and `packages/ui/src/features/player/**` (FE-2: the menu's rows, the picker, the words, `::cue` and the cues' rise above the controls, tests); `packages/ui/src/components/choice.tsx` and `choice.module.css` (FE-1: `OptionsMenu` takes rows after its options; `Select`'s `truncate` cuts an outside value to one line, an option's name wraps anywhere; their boxes in `choice-layout.browser.test.tsx`); `packages/ui/src/shell/shell.module.css` (FE-1: a toast wraps a long name); `apps/web/src/app.ts` (one line: `subtitleFiles` for the player).
- **Not touched:** `core/ports`, `core/domain`, `docs/07`.

## 6. Dependencies
US-44a (the menu, merged), PLY-01f (the policy), PLY-01b and BUG-SEEK-1 (the reloads it survives), US-42 (the player), UI-06a (the phone's sheet). US-51a's error table is in review: until it merges, the file's errors have their own words (en, fr).

## 7. Test plan
- **Node (core):** the three encodings (UTF-8 with and without BOM, Windows-1256 Arabic, Windows-1252 French), SRT→VTT (comma decimals, numbering, kept and dropped tags, `{\an8}`, escapes), the offset, the 2 MB and no-cue refusals; the controller (fake engine): attached at the first frame, re-attached with its offset after a far seek's reopen, a recovery and the long-pause reload, dropped when another item starts or on Back and an account switch, never seen or changed by the track policy, picked and turned off through `selectText`; the capability data.
- **Browser (platform-web, Chromium, the mock's film):** a blob VTT track gives active cues at the right time, and at the shifted time after the offset; turned off and back on; gone after `release()`; the fixture files decoded in Chromium; no CSP violation under the app's `media-src`.
- **happy-dom (ui):** the Load row on desktop and touch profiles, not on TV profiles nor live; the picker opened from the press; a file read, named in the menu and turned off; errors in words (en, fr); the timing row by keys, mouse and touch.
- **Look:** Playwright against the mock provider, TV 1920×1080, desktop 1366×768, touch 412×915, English and French. A long release-style file name with no space (review round 1): the "Subtitles: …" trigger on one line with an ellipsis inside its row (TV 1920 and desktop 1024, by keys), the name wrapped inside the popover, the sheet and the toast; the name without its `.srt` or `.vtt`.
- **Owner (staging):** in the PR.

## 8. Budgets
The player's lazy chunk grows by the parser and the menu rows (measured in the PR); no request (the file is read on the device), no reload on a pick or an offset.

## 9. Privacy and safety notes
The file's text lives in memory for the item only: never stored, never logged, never sent; its name shows in the menu, the trigger and the toast only. One `<video>`, no second stream (AGENTS.md rule 4); `<input type=file>` and `URL.createObjectURL` need no secure context (rule 6); CSP: `media-src` already allows `blob:` (Caddyfile, read-only), cue style through `::cue`, no style attribute (rule 11).

## 10. Out of scope
Online search (`PLY-07b`), cue position and font size settings (`PLY-08`), subtitles on live channels, a file picker on the TVs, ASS/SSA styling beyond dropping its codes.

## 11. Open points
- **UNVERIFIED (owner):** on the Fold 4, the file picker hides the page, which releases the stream (US-47 AC1); the player plays on from where it was once the file is read or the picker is cancelled.
- **UNVERIFIED:** whether Android's and iOS's pickers grey out `.srt` files for the `accept` list (`.srt,.vtt,text/vtt,application/x-subrip`).
- **UNVERIFIED (owner):** the cues' look (`::cue`) and their rise above the controls on the Fold 4 and in Safari; on a phone held upright the browser draws them at the foot of the screen, under the picture (as for any text track).
- **TL:** the contract changes in §3.
