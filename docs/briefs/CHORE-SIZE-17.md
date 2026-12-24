# CHORE-SIZE-17: A lighter first download

| | |
|---|---|
| Release / milestone | v0.2, round 17 (room for `UI-13b`, `US-37`, `CORE-20`) |
| Priority, size | M; M (an orchestrator chore, no row in 07 §4) |
| Lane, author | L6 Features; FE-3, with listed edits in L3's `core/app`, L7's `core/app/playback`, L5's shell and the root |
| Reviewer | A different agent; also for L7 (`outside-text.ts`) and L5 (the shell's banner) |
| Design PR first? | no |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-24 |
| Status | In review (PR #122) |

## 1. Goal
The first download is 148.5 KB of 150, and the next screens need the room. The table "What else could leave the first download" of #114 names four parts that no first screen uses. Each one loads with what uses it. Nothing changes for the household.

## 2. Acceptance criteria (the orchestrator's list, each a pass/fail check)
1. **The reader of pasted logins** (`core/sources/xtream/paste.ts`, 3.3 KB expected) loads with the login form and with the phone's sending screen, not before. The form shows without waiting for it, and a paste made right after the form opens works.
2. **The expiry banner and its model** (0.9 KB) come with Home's chunk, and the page doesn't jump.
3. **`core/app/playback/subtitles.ts`** (1.1 KB) loads when a subtitle file is chosen, in a part of its own (the player's chunk is at 59.7 of 60 KB). No playback waits for it.
4. **`data-privacy.ts` and `settings/version.ts`** (0.5 KB) come with Settings.
5. One commit each, with the figure before and after from the build's report. A part that gains less than half of what is expected, or makes a screen slower or jump, is left out and named in the PR.
6. A part that doesn't load says so in plain words and can be tried again. No new library, no change of behaviour, no budget raised.
7. The build's gate fails when one of these parts is in the first download again.

## 3. Contracts and types
No frozen type changes. The features' own:
- `AccountSession.pasteReader(): Promise<PasteReader>` in place of `parsePaste`; `SendForm` the same. A text pasted before the reader is there waits for it (`features/onboarding/paste-reading.ts`); a field typed in meanwhile keeps what was typed.
- L7: `OutsideSubtitles.vtt(offsetSec)` in place of `cues`: the subtitles bring their own WebVTT writer, so the controller never loads anything. `loadSubtitleReader()` in place of `readSubtitleFile` in the public entry.
- L5: `ShellOptions.banner` is a store, null until Home first opens (`expiryBanner(deps)` gives it, and `show` for Home). `SettingsDeps.data` is a function that loads.

## 4. Doc sections that apply
04 §1.5 B6 (first download) and B7 (lazy chunks); 05 §4.2, §4.3.2, §4.5, §4.14.1; `core/app/playback/DESIGN.md` §10.2.

## 5. Files and lane
- **Writes:** `ui/features/{onboarding,handoff,accounts,home,settings,tracks}`, this brief.
- **Listed edits:** `apps/web/src/{app,session,handoff}.ts` and a small lazy file for each part; `core/app/playback/{outside-text,subtitle-file,types,index}.ts`; the shell's banner line; `tools/check-budgets.ts`; 04 B6 and B7, 05 §4.2.
- **Must not touch:** the contracts; `core/app/{search,sources}`, `core/app/playback/resume.ts`, `core/{sources,data}`, `server/`; 07; the decisions log.

## 6. Dependencies
#112 (the worker's part of the paste reader) and #114: merged.

## 7. Test plan
- **Unit and component:** a paste before the reader is there, after it, and when it doesn't load (Try again); typing meanwhile; the same on the sending screen; a subtitle file whose part doesn't load, or comes after the player was left or moved to another film or episode; Settings and Home with their parts.
- **Gate:** `check-budgets` finds each part by a text of its own: in a lazy file, never in the first download.
- **Real browser** (the test build, a mock account): the requests in order, a part refused then given, Home with an account about to expire, in French at 344 px and on a laptop.

## 8. Budgets
First download 150 KB: 148.5 before, 143.1 after (143.4 with #120, merged since). By part, in bytes: 148,487 → 145,420 (paste) → 144,661 (subtitles) → 143,516 (banner) → 143,066 (Settings). A lazy chunk 60 KB: `player-screen` 59.7 → 59.6, `home-screen` 31.0 → 32.1, `settings-screen` 21.3 → 21.9, `account-form-screen` 12.8 → 13.7. No limit changes.

## 9. Privacy and safety notes
Pasted text stays in the form's memory while it waits and is never logged; what the reader finds goes to the redactor as before.

## 10. Out of scope
The data worker's part (done in #112), the update service, any other module of the first download.

## 11. Open points
- When Home's chunk doesn't load, its error panel shows without the expiry banner above it (the header's chip still says the time left).
