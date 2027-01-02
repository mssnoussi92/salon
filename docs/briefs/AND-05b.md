# AND-05b: Sound, subtitles and plain words over the app's player

| | |
|---|---|
| Release / milestone | Later → step 2 of ADR-0021's delivery; after `AND-05a` and `UI-18` |
| Priority, size | M; M |
| Lane, author | L6 and L5 (the player's screen, the underlay); FE-1. The listed files of L7 by the orchestrator's order |
| Reviewer | A different agent |
| Design PR first? | no: 05 §4.11.1 and §4.18, ADR-0021 §4 and the contract of `AND-01` are the design |
| Brief written by, date | FE-1 for the orchestrator, 2027-01-02 |
| Status | In progress |

## 1. Goal
In the Android app the sound and the subtitles are chosen in the same sheet as everywhere else, the subtitles are Salon's to look at and large enough to read, and a film or a channel whose sound this device can't play says so instead of staying silent without a word.

## 2. Acceptance criteria
Each is a check that passes or fails:

| # | Check | Proved by |
|---|---|---|
| 1 | The sheet "Audio and subtitles" lists what the app's player gives, without what can't play; a choice reaches the app at once and the sheet stays | unit, with the real engine and controller over the fake app; by hand |
| 2 | A stream whose every sound can't play says so in words, for a film, an episode and a channel, in English and French: 8 s from its picture, then with the controls. Never with the focus, never in a failure | unit |
| 3 | It is said of that stream alone: the next one, or a sound that comes late, ends it | unit |
| 4 | Subtitles are light words on a band of the night, as on the web | emulators, to the pixel |
| 5 | Their letters are never smaller than the page's own text (16 px), and the app's usual size (5.33 % of the height of a 16:9 picture in the same place) where that is larger; the opened Fold's are the same in full screen | unit, on both sides |
| 6 | The seek bar shows the part of the film that the app holds, and nothing of the film before | unit, and in the app's wiring |
| 7 | The web: no new word and no new file in it; its first download and its CSS stay where they are | the two builds compared |
| 8 | A key's value stands as far from its word in Arabic as in French (found here: it touched the word, on the web too) | browser |

## 3. Contracts and types
**Protocol 1 stays as it is.** What this item settled inside it:
- **`subtitles.size`** is 100 on a TV, a tablet and a phone on its side. Upright, a phone's picture is a third of the screen: the letters would be 11 to 12 px, so `size` makes them 16 (about 130 to 150). Limits: 100 to 300. There is no setting for it (`PLY-08`, Later).
- **The app counts the letters from a 16:9 picture in the place** (`Stage.letters`), not from the place: the whole window of an opened Fold is twice as high as its picture. Not from the film's own shape either, so that a wide film's are as large as another's.
- **The colours** are the app's own (`R.color.words`, `R.color.band`), equal to `--color-text-primary` and `--color-veil-mid`.
- **`player.time.buffered`** goes from the engine, which knows whose it is, to `PictureUnder.buffered`, which has the shape of a `<video>`'s.

**`SoundLost`** (`core/app/playback`, `AND-04`) now stays on the controller's `tracks` for as long as the engine says it. The frozen `PlaybackTracks` has no field for it: the screen looks for it, as the classifier does for `SoundAlone`. Proposed as `PlaybackTracks.soundLost?` in the next contract PR.

**The words are in the app's catalogue only** (`app-messages.en.ts` and `.fr.ts`, as the home server's): no engine of a browser can tell that a sound doesn't play.

**What needs a later protocol** (2 is the paused `player.load`, AM-85), proposed here and not in the code. The page is in the APK, so both sides change together and no version has to understand the other:

| Need | Proposal |
|---|---|
| Subtitles in the middle of what a side sheet leaves free (05 §4.11.1). Today a long line goes under the sheet on a TV and on a phone on its side | Two lengths in `player.layout.subtitles`: `left` and `right`, in the window's pixels, 0 without a sheet |
| A subtitle **file** of one's own (`PLY-07a`) | **The app draws it,** so that there is one look and one clock: the page hears the time only four times a second. The page reads the file as today and sends `player.cues`: `seq`, and a list of `start`, `end`, `text` (at most 2 MB in all), or null. The timing row sends the list again, moved. It needs the app's file picker too (`AND-11`). Until then the app doesn't offer a file |
| A Full screen key on a phone, which turns it | `app.turn`: `side`, `upright`, or null for "as the phone is held"; the app gives it back when the player's screen goes |

## 4. Doc sections that apply
05 §3.7, §4.11.1 (the sheet, the subtitles' place), §4.11.4, §4.18 · ADR-0021 §4, §9 · PRD US-44 · `AND-04` §3.

## 5. Files and lane
- **New:** `features/player/sound-line.tsx`, `app-messages.en.ts`, `app-messages.fr.ts`, their test.
- **Changed, L5 and L6:** `player-screen.tsx` (the line's place), `player-model.ts` (the loaded part), `table-keys.tsx` and its style (the value's gap), `shell/types.ts`, `shell/underlay/`, `i18n/en.ts`, `i18n/fr.ts`.
- **Changed, L7:** `core/app/playback/tracks.ts` (one line), `media3-engine.ts` (it says what is loaded), `Stage.kt`, `WordsTest.kt`, `styles.xml`, `FilmTest.kt`, `apps/web/src/android/platform.ts` (the loaded part).
- **Must not touch:** the contract, the rest of the engine, Diagnostics (`AND-06`, at work).

## 6. Dependencies
`AND-04`, `AND-05a`, `UI-18`: all in `main`.

## 7. Test plan
- **Unit:** the tracks from the fake app to the sheet's lists and back; the words, their time and their place; the letters' size on five heights; the loaded part.
- **Emulators** (`FilmTest`): the colours of the words and of their band, read from the pixels.
- **By hand:** the built Android page with the fake app on a TV, a phone upright and on its side, and a Fold.
- **Device checks:** §11.

## 8. Budgets
| | Before | After |
|---|---|---|
| First download, JS | 148.9 KB of 150 | 148.9 KB: 5 bytes more, which pass the engine’s word on |
| CSS, all files | 59.9 KB of 64 | 59.9 KB |
| The player's screen, loaded when it opens | 31.2 KB of 60 | 31.2 KB |

## 9. Privacy and safety notes
No address, login or name passes here. The log keeps its one line of a lost sound, with a number and no name (`AND-04`). Rule 4 is untouched: a choice of sound or subtitles opens no second stream.

## 10. Out of scope
Everything in §3's table of what needs a later protocol; a setting for the subtitles' size (`PLY-08`); the style that a person chose in Android's own settings for captions; another app for the sound that doesn't play (`AND-11`); picture-in-picture (`AND-09`).

## 11. Open points
- **UNVERIFIED on a real device:** everything here. First on the CHiQ: a film in DTS says its words, and one in AC-3 doesn't; the letters' size from the sofa. On the Fold: the letters upright.
- **The letters are the device's own** (Roboto, Noto), not the page's: Android reads no `woff2`. A `ttf` in the APK would change that; nobody asked.
- **Subtitles don't come on by themselves when the sound is lost:** 05 §4.18 turns them on for another language only. It would help; the owner's to say.
- **The web** still plays a film in AC-3 without a sound and without a word where the browser doesn't tell. The badge says it before, when the provider names the codec.
- **Seen, not changed:** on a phone on its side the line after an automatic choice covers the ⋯ key for its 4 s, on the web too. The words of a lost sound stand in the middle for that reason.
