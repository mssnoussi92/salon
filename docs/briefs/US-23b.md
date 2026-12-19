# US-23b: Now and next in the banner, the channel rows and the list over the video

| | |
|---|---|
| Release / milestone | v0.1 M2.2 Watch (07 §4.3 row 51) |
| Priority, size | S (cut 2); M |
| Lane, author | L6 Features (live, player); FE-2, with BE-1's now/next decoding untouched |
| Reviewer | A different agent (FE-1 or FE-3) |
| Design PR first? | no: it fills the seams US-19, US-21 and US-23a left; no contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-12, from 07 §4.3 row 51, PRD US-23 and the round's task; review: PO |
| Status | In review (PR #106) |

## 1. Goal
What is on now and next, wherever a channel is named on the TV: the live info banner (US-23a left the place under the name), Live TV's channel rows and information column (US-19 asks for the rows on screen), and the channel list over the video (US-21). `EPG-01` is in (OD-08: `get_short_epg` answered on 2 of 5 panels); an empty answer shows nothing, so on the other panels the screens look as they do today.

## 2. Acceptance criteria (copied, not linked)
- **US-23 AC2:** "Given `get_short_epg` returns data for the channel, then the banner adds the current programme (title, start and end times, progress bar) and the next programme's title. Titles are decoded from base64 as UTF-8, so French accents and Arabic text display correctly."
- **US-23 AC3:** "Given there's no EPG data or the endpoint fails, then the programme part is simply left out (no error, no empty boxes). After 3 failures in a row, EPG requests for that provider stop for 1 hour."
- **US-23 AC4:** "EPG data is requested only for visible channels and the channel being zapped to, at most 2 requests at a time, and kept for 5 min."
- **US-23 AC5:** "Times are shown in the device's local time, using the `*_timestamp` fields."
- **US-19 AC2:** "Each channel shows its number, logo and name, and the current programme title when `EPG-01` is available."
- **05 §4.6:** the information column shows "now/next with a progress bar (when EPG data exists)"; "EPG requests only for the visible rows and at most 2 at a time (US-23 AC4). When there's no EPG, the programme lines are simply absent (US-23 AC3)."
- **05 §4.11.3:** the passive banner: "number, logo, name, clock, and now/next with a progress bar when EPG data exists"; its wireframe: `Now 20:00–21:00 Studio Show ▓▓▓▓░░ 38 min left` / `Next 21:00 Late Edition`; the list over the video's rows carry the programme on now under the name.
- **The round's task:** requests only for visible rows, at most 2 at a time, cancelled when scrolled away, cached a few minutes; times in the interface language's format (UI-03's `format.time`); keys, mouse and touch in `?ui=tv|desktop|touch`; English and French; looks finished.

## 3. Contracts and types
- **Frozen, consumed as is:** `CatalogueService.nowNext(channels, { signal })` (by `ItemSummary.id`; 5 min, 2 at a time, the 1-h pause, in CORE-07b's loader), `Programme` (`title`, `start`, `end` epoch ms), `ChannelBanner.nowNext`, `PlaybackControllerDeps.nowNext` (`NowNextLookup`, the zapper's seam, core/app/playback DESIGN.md §8). **No contract change.**
- **L6's own:** `createRowProgrammes({ catalogue, clock })` (live/now-next.ts): `programmes` store, `show(channels)`, `refresh()`, `dispose()`; `channelProgrammes({ catalogue, clock })`, the banner's `NowNextLookup`; `ChannelGuide` gains `programmes`, `now` and `visible(range)`.

## 4. Doc sections that apply
05 §4.6 (rows, information column), §4.11.3 (banner wireframe, list over the video), §2.3 (progress recipe), §7.6 (times, provider text); PRD US-23; core/app/playback DESIGN.md §8 (the zapper's now/next); CORE-07b's brief (the loader's limits).

## 5. Files and lane
- **May write:** `packages/ui/src/features/live/**`, `packages/ui/src/features/player/**`, this brief.
- **Listed edits outside the lane:** `apps/web/src/app.ts`, a few lines: the controller's `nowNext` seam bound, once the CatalogueService exists, to `channelProgrammes`. `packages/ui/src/components/rows.module.css` (L5), one rule asked by the review: on TV the focused channel row's number and programme take the inverse colour, as the episode row's words do (the secondary grey on the white focus fill was about 1.85:1).
- **Must not touch:** the frozen contracts, the controller and its zapper (L7), the loader and the decoder (L2), the kit's `ChannelRow` markup (L5), docs/07.

## 6. Dependencies
US-19, US-21, US-23a (merged: the rows, the list over the video, the banner's place), CORE-04c and CORE-07b (merged: base64 titles, `*_timestamp` times, the loader's limits).

## 7. Test plan
- **Unit (row programmes):** only rows that stayed 300 ms are asked, one channel a call; a row that leaves aborts its request alone; known answers (empty ones too) are not asked again for 5 min, then again when on screen; old lines stay until a new answer; failures are no line; nothing after dispose.
- **Unit (banner lookup):** asks after 300 ms, never for an aborted press; no answer is `[]`.
- **Unit (models):** Live TV asks for its rows on screen (Favourites: every channel), refreshes each minute; the guide asks for its rows while open, stops when it closes.
- **Component (real shell):** the banner's Now/Next lines with times and the bar, none without data, French; the rows' programme in Live TV and over the video.
- **Look:** a test build with the mock provider (now/next answered by the screenshot script's stand-in, mock data only); Playwright screenshots in TV 1920×1080, desktop 1366×768, touch 412×915 (and 915×412) and 344×882 (the Fold 4's cover screen), English and French; under 600 px wide each programme title takes a row of its own under its tag and time (05 §4.11.4).

## 8. Budgets
At most 2 EPG requests at a time (the loader's); none while a list moves or a key is held; the player and Live TV chunks within their budgets.

## 9. Privacy and safety notes
No URL is read or logged; programme titles are provider text, shown in `<bdi>` (05 §7.6), never logged. Rules 8, 11: logical longhands, no flexbox gap, no inline style attribute in HTML.

## 10. Out of scope
The info panel on Right (US-23c, proposed by US-23a's brief); a full EPG grid (Later); a progress bar on the rows (05 §4.6 draws the title only).

## 11. Open points
- UNVERIFIED: the look on the TVs and the phone with a real provider's guide (OD-08: the owner's session).
- The banner's programmes are those asked when the channel was tuned: Play/Pause hours later shows what is still on from that answer, or nothing.
- The banner asks for every channel it tunes (a favourite's snapshot holds no EPG ID); the rows ask only for channels with an EPG ID, Favourites for all, as US-19 set it. A provider that answers for a channel without one shows its programmes in the banner only.
