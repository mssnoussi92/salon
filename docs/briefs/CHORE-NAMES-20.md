# CHORE-NAMES-20: Marks, dates and headings in the names

| | |
|---|---|
| Release / milestone | v0.2, round 20 |
| Priority, size | S; S |
| Lane, author | L3 `core/domain/text`, BE-2; listed edits in L2 (`sources/xtream/lists.ts`, `data/`), L4 (`search-index/lang-tags.ts`) and L7 (`app/playback/zap.ts`) |
| Reviewer | A different agent; PO for §11 |
| Design PR first? | no: pure functions, no contract |
| Brief written by, date | BE-2 for the orchestrator, 2026-12-25 |
| Status | In review (PR #173) |

## 1. Goal
The names on screen are the names a person would say. Providers put marks around them (`🔴 Larkhollow Sport`), the date they added a film (`Larkhollow 12/2025`), and headings among the channels (`##### SPORT #####`). `US-29b` left all three.

## 2. Acceptance criteria (the orchestrator's, as checks)
1. **Marks:** `↺ Larkhollow News`, `Quillsnout ✅✅`, `🔴 Larkhollow Sport`, `◉`, `▶` and the variation selectors after them go from the clean name; the raw name stays where it is shown.
2. **Dates:** `Larkhollow 12/2025` and `Quillsnout [18-12]` lose the date. A title that is a date or has one inside (`1917`, `9/11: …`, `2012`, `The 15:17 to …`) stays whole. Tests for both sides, more of the second.
3. **Headings:** a function says surely that a channel is one (the same ornament at both ends, two signs or more); its clean name is what is between. CH+ and CH− pass over it, OK still tries to play it, and it is offered as the first channel, or counted, by nobody.
4. **Numbers that jump when copies are joined:** said in §11, nothing changed.
5. Names stored before are cleaned with no request. US-38's benchmark before and after.

## 3. Contracts and types
None changes. `ItemSummary.name` stays the raw name of every kind; a channel's `title` was its name and is now that name without marks. From `@salon/core/domain`:
- `channelTitleOf(name): string`, a channel's clean name; `isHeading(name): boolean`. **Both read the raw name** (`item.name`), never a title.
- `TITLE_RULES.dataVersion`: 5. New data: `beforeDate` (words that call for a date), `addedFrom` (2015) and `addedUntil` (2035).

## 4. Doc sections that apply
ADR-0019 §7; ADR-0020 §2.2, §4.6, §4.8; ADR-0024 §5; US-29b §5; 03 §3.4.2, §4.3. Those that say how it was are updated here.

## 5. The rules as built
**Marks** (`marks.ts`; films, series, channels). A sign, an arrow, a star, a ball, a tick or an emoji goes **at an end of the name or beside a separator**, with its variation selectors. Inside, it stays: `Quill ★ Snout`. Always kept, because they say something: flags, `🔞`, hearts of every colour with what is joined to them (`❤️‍🔥`), `♭ ♮ #`, letters and digits in circles, `+`, infinity (`∞`, `♾`) and the signs of mathematics that are read as a word (`√ ∑ ∆ ≠`). A name of nothing but marks stays as it is. `↺` adds nothing: `archiveDays` says catch-up.

**A star beside a number stays, with the number** (films and series; one to three digits, `8.2` and `8/10` too, with no more than a space between): `Quill 5★ (2019)` gives `Quill 5★`. Without its star the 5 would be the title's, and `Quill 5` is another film. Taking both off was the other choice: it is wrong when the film is the fifth and the star an ornament, and nothing in the name says which. The price is a star too many: `★ 12 Umbrellas` keeps it. The other marks go still (`Quill 5 ✅`). A channel isn't rated and its number is its own: `★ Larkhollow Sport 1 ★` loses both stars.

**Added dates** (films and series, rule 5 of `US-29b` §5). What goes:

| Written | Goes | Stays |
|---|---|---|
| In `[ ]` or `{ }` | `[18-12]`, `[25/11]`, `[18-12-2025]`, `[2025-12-18]`, `[18.12.25]`, `[12-2025]` | `[05-12]` (which is the month?), `[24/7]`, `[9/11]`, `[02/10]` |
| In `( )` | `(18/12/2025)`, `(12/2025)` | `(18-12)`: may be the title's |
| With no brackets | `… 12/2025` at the end or before the tags | `… 18/12`, `… 14/07/2016`, `12-2025`, `12/2025` alone or before the title, `Since 12/2025` |

**Years from 2015 to 2035 only,** in every shape, of two digits too (tech lead, 2026-12-25): a list can't have added a film in a year to come, and a title may name one, so `Quill 10/2077` and `Quill [11.22.63]` stay whole. Ten years or so ahead, because another last year is another version of the rules. I read "a number of days" as day and month: a count (`[30 days]`) isn't in the examples, and stays.

**Headings** (`channel-name.ts`). The same ornament, two signs or more, at both ends of the whole name: in the same order (`★☆★ X ★☆★`), or from the outside in, turned signs with their pair (`◄◄ X ►►`). Or a name of ornaments alone, four signs or more (`##########`), which keeps its raw name. Ornaments: marks, `# = * ~ _ : < > « » ‹ › ·` and dashes. **Not sure, so a channel:** one sign (`- NEWS -`), one side only, two different ones, the same one again in between (`**FR** X **HD**`), pipes, brackets, `+ . !`, and a code before the ornament (`FR | #### X ####`).

**What reads it.** The adapter and the cache (a list of channels stored before is cleaned as it is read). `zapTarget`: CH+ and CH−, the arrows and the swipe pass over headings, wrap past one at either end, and walk a list of nothing else. Grouped Live TV: a heading's key starts with `#`, so it is no copy of the channel of that name (CH+ would have lost that channel), while two accounts' same heading is one row. A favourite saved before is cleaned as it is read; a record has no raw name, so a starred heading is a channel for CH+.

## 6. Dependencies
`US-29b`, `CORE-18c`, `CORE-19b`, `PLY-28`: merged. **`UI-21`** has the Live TV screens: §10.

## 7. Test plan and result
- **Names:** 69 more in `clean-title.names.ts`, 334 in all, every title invented: marks 12 of 14 clean, added dates 15 of 17, titles that are or hold a date **38 of 38 whole**. All: 324, 97.0 %. The four untidy ones keep too much.
- **Both sides of the years:** eight shapes of a date, in 2015 and 2035 (gone), in 2014 and 2036 (whole).
- **`channel-name.test.ts`:** 130: marks, headings, and the names that look like one.
- **Callers:** the adapter; a cached list cleaned with no request and no event; search and the companion's index give a channel no language from its marks; grouping; zapping both ways; a favourite saved before.
- **Device checks:** the owner's own lists, on staging. How often each shape comes is UNVERIFIED.

## 8. Budgets
US-38's benchmark, 85,807 titles, two runs each in turn on the build container, which other checks were using:

| ms | Before | After |
|---|---|---|
| Search, P50 / P95, as generated | 2.7 / 12.7, 2.5 / 12.3 | 2.4 / 3.6, 2.4 / 3.3 |
| Search, P50 / P95, more words and tags | 9.5 / 36.1, 9.8 / 65.7 | 8.2 / 28.8, 8.8 / 22.7 |
| `itemTitleOf` of 79,807 films and series, least of 11 | 475, 484 | 514, 499 |

**The search is as it was, not faster:** its code isn't touched and its 85,807 rows are the same, byte for byte; the difference is the container's load. Cleaning costs 3 to 8 % more for a name with nothing new to take off. The catalogue has no marks and no added dates: the same names with marks take 1.4 times as long, with a date 1.8 times, with both 2.6 times. 6,000 channels: 1 ms; all with marks, 85 ms on the laptop. Measured before the last year and the rule of the stars, which cost nothing that can be measured for the names of the test set (5,000 of them, least of 40 runs on the laptop: 379 ms before, 371 after) and 1.3 times as long when every name has a star beside a number.

**First download: 2.8 KB more,** 145.8 to 148.6 of 150 (`main` at f0faf604, and this merged with b84b5caf, which changes only the tools); first load 189.2 to 192.1 of 400; the TV's lists 58.2 to 58.8 of 60; the styles unchanged. The tech lead accepted 2.6 KB; the last year, the stars and the infinity sign added some 0.3. Of the first 2.4 KB measured, some 1.4 were in the data worker, which cleans the names, and 1 in the page, where CH+ knows a heading and a channel saved before is cleaned. Tried, on an older `main` where this was at 147.4: the signs, the marks and the headings in files of their own, so that the page takes only the headings. It came out larger, 147.9 KB, and the TV's lists at 59.7 of 60: files of 1 KB or less go out uncompressed. So they stay in one chunk.

## 9. Privacy and safety notes
Pure functions; no host, log or request. Names in the tests are invented (`Larkhollow`, `Quillsnout`): the owner's lists were not read, asked for or quoted.

**Stored data:** version 5. A device cleans each cached list once, from the raw names, when it opens it. The companion's index made by version 4 or before keeps answering; it is built again when a device next asks, as `CORE-18c`'s change needs already.

## 10. Out of scope: what the screens need (`UI-21`, `features/live`; the player's list)
Core has no place that offers a first channel, nor one that shows a number of channels (the count of an account's channels in the companion's index, `counts.live`, has the headings in it, and no screen shows it). With `isHeading(item.name)` (a row of grouped Live TV: its first source's item):
1. **A row that is one is drawn as one:** its words, no number, no plate or initials, no "now / next", no star. Until then it looks like a channel called `SPORT`, where it showed `##### SPORT #####` before.
2. **The first focus of a category, and the first channel a section offers to start, is the first row that isn't one** (`useMainEntry` and the list's `initial`); the remote may still stop on a heading, and OK plays it.
3. **Counts leave them out:** `live.count` in `live-screen.tsx`, `tv-live.tsx`, `player/guide.tsx`. A category of headings alone counts 0 and still shows them.
4. No now/next request for one (`now-next.ts`), and none in Search's channels (`US-37`).

**ADR-0024 §5** says that in Salon's own categories a heading is not shown at all; here, in the provider's, it stays and plays. Both can stand: `US-72` uses the same `isHeading`.

## 11. Open points
1. **Numbers that jump (1, 2, 4, 6). Owner.**
   - **Today** the number is the provider's own (`item.num`), of the row's first source. Seen in the channel list, the TV's information, the player's banner, its keys and its list. With several accounts joined it jumps where a copy (HD, FHD, another account's) is behind a row, and starts over at the rows that only another account has: two rows can both say 12.
   - **Who uses it: nobody.** Typing a number is `LIVE-03`, Later; the digit keys do nothing. It is only read.
   - **Recommendation:** with several accounts joined, show the row's **place in the list** (1, 2, 3 …), headings without one, and let `LIVE-03` type that. With one account, keep the provider's number: it is what its own papers say (US-69 AC8). The cost: a channel's number then depends on the category open, and moves when the provider adds one; "Our channels" (`LIVE-10`, 1 to 20) is the lasting answer.
2. **`[05-12]`, `18/12` with no brackets** stay: it can't be said which is the month, or whether it is the title's. One line of rule each, if the owner sees many.
3. **Headings with a code before the ornament** (`FR | #### X ####`) are channels. UNVERIFIED whether providers write them.
