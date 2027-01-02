# US-34b: The seasons and the episodes while one plays

| | |
|---|---|
| Release / milestone | v0.2, ahead of everything else: the owner's only remark after testing the real app (2027-01-01) |
| Priority, size | M; S |
| Lane, author | L6 Features; FE-2 |
| Reviewer | A different agent (PLT knows the player) |
| Design PR first? | No: the sheet is 05 §2.16's, the list is J17's |
| Brief written by, date | FE-2 for the TL, 2027-01-01 |
| Status | Merged (PR #279), then its follow-ups (§10). UNVERIFIED on the owner's TV, phone and Fold |

## 1. Goal
The owner, in short: "I leave an episode, I find it again on Home and go on with it, but then I can't show the seasons and the episodes and change easily; I only see the sources." Home's card goes straight to the player, and the player had no way to the list but on the upright open Fold. Now the list is one key away, and the card leads to the series' page too.

## 2. Acceptance criteria
- **US-34 AC4** (PRD §4): "The seasons and the episodes are one key away while an episode plays. A key in sight, **Episodes**, right after Next episode and also on the last episode, opens the list of the seasons and the episodes on the one that plays; choosing another plays it at once from where it was left, through the same lease (one stream). The list is that of the account that plays; when no list can be read, the key isn't there. In Home's row "Continue", the sheet of a begun episode's card has **See the series**, as a next episode's has; on the TV that sheet opens by holding OK, a shortcut only."

## 3. How it is built
No port, no contract and no error code changes.
- **The list** (`features/player/season-now.ts`): `createSeasonFollower(servicesOf)` reads the saved details of the series of the episode on screen, and of the copy that stands in for it (`origin`), with `seasonIndexOf` of the series' page. The copy's list wins once read. It stays while another episode of the same series starts, and follows a revalidation. `playEpisode` goes through the model's `moveTo`, as Next episode: one lease.
- **The rows** (`episode-list.tsx`): one component for the sheet and for the Fold's second page, which so has every season. The virtual list of `UI-04`, one a season.
- **The sheet** (`episodes-sheet.tsx`): a side sheet on the TV and the laptop, the kit's `Sheet` on touch. A chunk of its own, asked for with the player's other sheets, 2 s after the picture (`sheets.ts`).
- **Home** (`card-actions.ts`, `tv-card-sheet.tsx`): one list of actions for the card's ⋯ and for OK held (`onHold`, listened to on the row Continue alone).

## 4. Doc sections that apply
05 §4.5, §4.11.1, §4.11.4, §5.9 (path 6b), §6.3; PRD US-34; ADR-0020 §3.9 (a copy's origin).

## 5. Presses on the TV, from the bare picture
| To | Keys | Presses |
|---|---|---|
| The next episode | Down, OK | 2, as before |
| Another one of the season, `n` rows away | Down, Right, OK, Up or Down × `n`, OK | 4 + `n` |
| The first one of the season after or before | Down, Right, OK, Right or Left, OK | 5 |
| Another one, while the last episode plays | Down, OK, Up × `n`, OK | 3 + `n` |
| The subtitles of an episode | one Right more than before | 7 |

## 6. Test plan
`season-now.test.ts` (whose list, when there is none), `player-episodes.test.tsx` (the key, its order, the sheet, another season, the last episode, one play and no stop, 10 s, 400 episodes, a copy, the part that comes late), `episodes-sheet.browser.test.tsx` (the layout on seven screens in French, the Fold's page), `film-table.browser.test.tsx` (the keys whole on nine screens, in both languages), `home/continue.test.tsx` (the card's menu, OK held and short).

## 7. Budgets (KB, gzip)
| | Before | After | Limit |
|---|---|---|---|
| First download, JS | 148.7 | 148.8 | 150 |
| All the CSS | 63.2 | 63.7 | 64 |
| `sheets-part` | 49.5 | 50.7 | 60 |
| `episodes-sheet` (new) | – | 18.6 | 60 |

## 8. Privacy and safety
No new request but the series' details, from the cache first; no address of a stream; nothing logged.

## 9. Out of scope, and open
- On the row Continue a short OK now acts as the key comes up, as `onHold` works everywhere (J13). That a WebView delivers the held key is UNVERIFIED.
- After a key of the player's row was used, Down comes back to it, not to the first one: the row's memory, as before.

## 10. Follow-ups of the review (2027-01-02)
- **An episode chosen while Next episode still reads** (details older than 6 h are read again first): it was dropped without a word, and the next one played. The later choice now wins, and the next one never plays. `player-next.test.tsx`.
- **The line of seasons on the TV** ends where the safe area does (1824), as on the series' page: with 16 seasons the open one went to 1888. `episodes-sheet.browser.test.tsx`.
- **All the CSS, 63.7 to 59.9 KB**, and nothing looks different but that line:
  - `base.css` has three more shared classes (`UTILITY_CLASSES`): `strip` (a line that goes on past its edge: the seasons of the two pages and of the player), `cover` (a list's box) and `secondary` (second words). About 0.6 KB.
  - Small stylesheets of kin screens are one: each file restarts gzip, and one under 1 KB isn't compressed at all. `live/live.module.css` has the lines and panels of the lists, `movie-detail/tv-page.module.css` the TV's two pages, `movie-detail/page-parts.module.css` the laptop's table, `movie-detail/more-menu.module.css` About and the star, `player/episode-list.module.css` the Fold's second page, `player/sources.module.css` the options sheet. About 3.2 KB.
