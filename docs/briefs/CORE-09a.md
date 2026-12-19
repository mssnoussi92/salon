# CORE-09a: Domain rules (progress and watched state, next episode, TMDB sizes, adult keywords)

| | |
|---|---|
| Release / milestone | v0.1 M1 (07 §4.2 row 31), built in round 7 next to its users (`CORE-11b`, `US-30`) |
| Priority, size | M; M |
| Lane, author | L3 Core domain and services; BE-2 |
| Reviewer | A different agent (FE-1, who builds `US-30` on the image rules; or the `CORE-11b` agent, who builds `LibraryService` on the progress rules); the TL for the open points |
| Design PR first? | no: pure functions over frozen types (`Episode`, `SeriesDetail`, `Progress`) |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-11, from 07 §4.2 row 31; review: TL, PO (rule content) |
| Status | In review (PR #63) |

## 1. Goal
Four small rules every screen of this round reads, written once as pure functions in `core/domain` so the device and, from v0.2, the companion agree: when an item counts as started or watched, which episode a series continues with, which TMDB size an image is fetched at, and whether a category's name marks it as adult. `CORE-11b` (badges, resume, the adult switch) and `US-30` (image pipeline) build on them in this round; `US-33`, `US-34`, `US-35`, `US-36` and `CORE-18b` later or alongside.

## 2. Acceptance criteria (copied)
- **07 §4.2 row 31:** "Domain rules: progress and watched state (60 s / 95 %), the next episode across seasons, TMDB size rewriting, the adult keyword match" (LIB-02, MOV-10, SER-03, PERF-04, PAR-02). 07 Appendix B: "CORE-09a without prefix extraction".
- **US-31 AC1** (`MOV-10`): "A poster shows a progress bar when more than 60 s and less than 95 % has been watched. It shows a **Watched** tick (an icon with an accessible label) at 95 % or more, or when playback reached the end." **AC2:** "The same markers appear on episodes."
- **US-40 AC2** (`LIB-02`): "Opening an item watched for more than 60 s and less than 95 % offers **Resume from 42:10** (focused) and **Start over**." 03 §4.6: "put progress (updatedAt, watched when 95 % or more, …)".
- **US-34 AC1, AC3** (`SER-03`): the main button is "Resume S02E04 at 12:30" when the last episode played is in progress; otherwise "Play S02E05" when a next episode exists; "Watch again from S01E01" when every episode is watched; "Play S01E01" when nothing has been watched. "'Next' means the next episode number, then the next season. It crosses season boundaries." **US-33 AC3:** the season picker "opens on the season of the next episode to watch". **US-36 AC1:** "the next one is worked out from the series details already loaded."
- **US-30 AC1–AC2** (`PERF-04`, `MOV-06`) with **PRD §5.1 Images** and **UX §3.4**: TMDB URLs `image.tmdb.org/t/p/<size>/…` are rewritten: grid and rail posters `w185` (TV at any pixel ratio; ratio below 2 elsewhere), `w342` at ratio 2 or more on phone, tablet and desktop; detail poster `w342`; backdrop `w780`, `w1280` on desktop when the window is 1440 px wide or more or the ratio is 2 or more; episode still `w300`; channel logo as provided. "Other image URLs are used as they are."
- **US-49 AC1** (`PAR-02` lite): hidden by default are "categories whose name contains a whole word from the adult keyword list (for example `xxx`, `adult`, `18+`, `+18`), ignoring case. The list can be changed." Orchestrator: rules as data with a `dataVersion`.
- **Checks:** unit tests with placeholder names only; core coverage floor (90 % lines, 85 % branches for `domain`); `domain` imports nothing outside itself (dependency-cruiser); ES2019 output, nothing newer than Chromium 79 (no `u`-flag ranges, no lookbehind).

## 3. Contracts and types
- **Frozen, consumed as is:** `Episode`, `SeriesDetail` (`domain/catalogue.ts`); `Progress` (`domain/library.ts`, whose `watched` comment names `progressState`). No contract change.
- **New, L3 (not contracts), exported from `@salon/core/domain`:**
  - `progress/progress.ts`: `PROGRESS_RULE` (`startedAfterSec: 60`, `watchedAtPercent: 95`), `PROGRESS_STATES`, `ProgressState = 'none' | 'inProgress' | 'watched'` (03 §3.4.1's names), `progressState(positionSec, durationSec?, ended?)`, `progressStateOf(record)` (the stored `watched` flag wins), `progressShare(positionSec, durationSec?)` (0–1 for the bar, `undefined` when the duration is unknown).
  - `progress/next-episode.ts`: `compareEpisodes`, `episodeAfter(detail, current)` (autoplay, `US-35`, `US-36`), `nextEpisode(detail, progressOf)` → `{ reason: 'resume', episode, positionSec } | { reason: 'next' | 'again' | 'first', episode } | undefined`; `EpisodeProgress` (the fields of `Progress` it reads).
  - `images/tmdb.ts`: `TMDB_SIZES`, `TmdbSize`, `withTmdbSize(url, size)`, `IMAGE_USES` (`poster`, `detail-poster`, `backdrop`, `still`, `logo`), `ImageScreen` (`mode` with `UiMode`'s values, `pixelRatio`, `viewportWidth`), `tmdbSizeFor(use, screen)`, `imageUrlFor(url, use, screen)`.
  - `adult/`: `ADULT_KEYWORD_RULES: AdultKeywordRules` (`dataVersion: 1`, `keywords`), `isAdultCategory(name, keywords)` (03 §3.4.1's signature).
- `core/app/library/library-repository.ts` (L3) drops its stand-in rule (CORE-08: "until CORE-09a's `progressState` lands") and calls `progressState` and `progressStateOf`.

## 4. Doc sections that apply
03 §3.1 rule 1 (`domain` imports nothing), §3.3 (image pipeline), §3.4.1 (the pure rules' list), §4.6 (progress writes); PRD US-30, US-31, US-33, US-34, US-36, US-40, US-49, §5.1 Images; UX §2.11, §3.3, §3.4; ADR-0019 §2 (adult first in the visibility rule).

## 5. Files and lane
- **Writes (L3):** `packages/core/src/domain/{progress,images,adult}/` (new), the export lines and header in `packages/core/src/domain/index.ts`, the rule lines in `packages/core/src/app/library/library-repository.ts`, this brief.
- **Outside the lane:** nothing. `US-30` (FE-1) calls `imageUrlFor` from its pipeline; `CORE-18b` calls `isAdultCategory` from the visibility function.

## 6. Dependencies
`CORE-01` (frozen types) and `CORE-08` (the repository): done. Users this round: `CORE-11b`, `US-30`, `CORE-18b`; later `US-33`, `US-34` (its button words and the Up next row), `US-35`, `US-36`.

## 7. Test plan
- **Unit (Node, `core` project):** progress at and around 60 s and 95 % (integer and fractional), the end, unknown, zero, infinite and invalid durations and positions, the stored flag; next episode across seasons, gaps, duplicates, specials, unsorted input, every row of the US-34 table plus the cases it leaves open, tombstones, ties; TMDB rewriting of every size form, schemes, queries, non-TMDB and look-alike hosts, every cell of the UX §3.4 table; adult keywords as whole words with `+`, case, accents, Arabic diacritics, phrases, custom lists, and no false hits inside longer words or numbers; the rules data well-formed.
- **E2E, device checks:** none here; the screens that show the results are tested with their items.

## 8. Budgets
Pure functions of a few hundred bytes each in the main bundle; no I/O, no timers. ES2019 syntax (es-check).

## 9. Privacy and safety notes
No I/O, logging or storage. Image URLs are rewritten in their size segment only; nothing else of a URL changes, and it is never logged. Keywords describe a rating, never a provider's category names (ADR-0001); tests use placeholder names around "Example". Non-negotiable 8 (Chromium 79): `String.prototype.normalize` through the domain's normaliser, `WeakMap`, regexes without the `u` flag.

## 10. Out of scope
`LibraryService` and the badge index (`CORE-11b`); the visibility function and the adult switch's storage (`CORE-18b`, `CORE-11b`); the image queue, placeholders and retries (`US-30`); the button words, times and the Up next row (`US-34`); autoplay (`US-35`); clean titles and prefix extraction (`US-29b`); the keyword list editor (Settings, `UI-08`).

## 11. Open points
1. **PO:** specials (season 0) come after the numbered seasons for "first" and "next", so a new series starts at S01E01 (US-34 AC1's wording); the season picker still lists seasons by number (US-33 AC1).
2. **PO:** cases US-34's table leaves open: the last episode played was stopped within 60 s → play it again from the start (`next`); the last one played is the final episode and watched, but an earlier one isn't → the first unwatched episode (`next`); a duplicate entry with the same season and number is never "next".
3. **PO:** the adult keywords v1 add `adults`, `adulte`, `adultes` and `للكبار` ("for adults") to US-49's four examples; a keyword matches as a whole word or a run of whole words, after the domain's case, accent and Arabic folding.
4. **TL:** PRD US-30 AC1 says "Backdrop on desktop `w1280`"; PRD §5.1 and UX §3.4 say `w780` below 1440 px at pixel ratio 1. This follows §5.1 and §3.4 (the detailed tables); the AC row reads as their summary.
5. UNVERIFIED: that TMDB serves every size in `TMDB_SIZES` for every image kind (posters, backdrops, stills); the sizes UX §3.4 asks for are TMDB's documented ones.
6. **TL, `CORE-11b`:** when the household has edited its keyword list (a device setting) and the default list's `dataVersion` changes, does the edited list stay as it is or take in the new defaults? This item supplies the default list and the match only.
