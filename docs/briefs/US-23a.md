# US-23a: Info banner (number, name, logo, clock, 4 s, never the focus)

| | |
|---|---|
| Release / milestone | v0.1 M2.2 Watch (07 §4.3 row 38) |
| Priority, size | M; S |
| Lane, author | L6 Features (player); FE-2 |
| Reviewer | A different agent (FE-1 or FE-3); the TL for the open points |
| Design PR first? | no: it finishes US-20's banner on its seams; no contract change |
| Brief written by, date | FE-2 for the orchestrator, 2026-12-12, from 07 §4.3 row 38, PRD US-23 and the round's task; review: PO |
| Status | In review (PR #91) |

## 1. Goal
The passive banner over a live channel (05 §4.11.3) becomes the whole info banner: number, logo, name and the time of day, shown for 4 s **each time a channel starts or a zap is pressed** (US-20 shows it only on a zap), and when Play/Pause is pressed on live. It never takes the focus. In TV mode, a device's first 10 zaps carry the one-line key hint (05 §0.2 item 2, for P3 and M12). The place for now/next stays empty and ready for US-23b.

## 2. Acceptance criteria (copied, not linked)
- **US-23 AC1:** "Each time a channel starts or I zap, a banner shows for 4 s: number, name, logo and the time of day. It appears within **100 ms** of the key press, before the video starts."
- **US-23 AC3** (the part that applies now): "Given there's no EPG data … then the programme part is simply left out (no error, no empty boxes)."
- **05 §4.11.3:** "The passive banner appears within 100 ms of each zap, before the video starts, for 4 s: number, logo, name, clock, and now/next with a progress bar when EPG data exists (US-23). It never takes the focus, so a second Up zaps again. On each device's first 10 zaps it carries a one-line key hint." The key table: "Play/Pause · No pause on live (`LIVE-20` is Later): shows the banner". 05 §6.2: "Play, Pause, Play/Pause · Live, nothing open · Banner (no pause on live)".
- **05 §4.11.6:** "Starting · Banner (live) or title (VOD) at once; 'Starting…' spinner after 500 ms".
- **05 §8.2:** `InfoBanner` (passive variant, no focus, 4 s); `KeyHint` "One line of key glyphs and words".
- **The task:** keys (TV, desktop), mouse and touch in `?ui=tv|desktop|touch`; looks finished.

## 3. Contracts and types
- **Frozen, consumed as is:** `PlaybackController.banner` (`ChannelBanner`: `num`, `title`, `image`, `nowNext`), `.state`, `.play`, `.zap`; `Db.get/put` and `LIBRARY_STORES.settings` (03 §5.2 `Setting`: `key`, `value`, `updatedAt`). **No contract change.**
- **L6's own:** `PlayerModel` gains `timeOfDay` (epoch ms, read as the banner shows, renewed each minute while it shows) and `keyHint` (the banner shown carries the hint). `PlayerDeps` gains `settings?` (salon-library's `get`/`put`), where the hint count is kept as the `Setting` record `live.keyHintZaps` (a number, at most 10).

## 4. Doc sections that apply
05 §4.11.3 (the banner wireframe, the key table), §4.11.6, §6.2, §2.7 (scrims), §2.11 (logos), §3.1, §7.3 (polite live region), §8.2; 03 §5.2 (`Setting`), §5.3 (localStorage holds only `salon.boot`); PRD US-23.

## 5. Files and lane
- **May write:** `packages/ui/src/features/player/**` (the banner, its count, the shared key hint the channel list over the video uses too, the model, words, tests).
- **Listed edit outside the lane:** `apps/web/src/app.ts`, one line: the player feature gets `stored.db` for the hint count.
- **Must not touch:** the frozen contracts, the controller, the shell, docs/07.

## 6. Dependencies
US-20 (the banner, merged), US-21 (the list over the video, merged), US-30 (the logo through `Artwork`, merged). US-23b fills the now/next place; US-22 adds "◄ previous channel" to the hint.

## 7. Test plan
- **Unit (zapping, model):** the banner at open, before the first frame, and 4 s after it plays; Try again and Play again show it; Play/Pause, Play and Pause on live show it (no controls, no pause), a platform pause still resumes; the clock is read as it shows and moves at each minute only while it shows; no timer left after dispose; the hint on the first 10 zaps in TV mode only, counted once per zap.
- **Unit (count):** reads the stored count once; counts to 10 and stops writing; a failed read or write keeps counting in memory; a zap before the read keeps the larger count.
- **Component (real shell, focus engine, a fake controller):** the banner when a channel opens, with the clock and the logo; it hides after 4 s; it never holds the focus; the hint in TV mode with "▲ ▼" and "OK", not on the desktop or touch; Play/Pause shows it; French.
- **Look:** a test build with the mock provider; Playwright screenshots in TV 1920×1080, desktop 1366×768, touch 412×915.

## 8. Budgets
Banner ≤ 100 ms after a press (set inside the key handler); one minute timer while it shows, none after; the player chunk within 60 KB gzip.

## 9. Privacy and safety notes
No URL is read, stored or logged (rule 12): the banner reads `ChannelBanner` only. The count is a number in salon-library, nothing about the user or the provider. Rules 8, 11: logical longhands, no flexbox gap, no inline style.

## 10. Out of scope
Now/next in the banner (US-23b, its place left in `banner.tsx`); the info panel on Right with ☆ Favourite (not in row 38, and it takes the focus: see §11); previous channel (US-22); "Reconnecting… (2 of 3)" in the banner (US-24; the chip at the top end shows it).

## 11. Open points
- **Owner of the info panel (UX-9, Right):** the US-21 and US-25 briefs name it US-23a's, with the player's ☆ Favourite (US-25 AC1's player half), but 07 row 38 and the round's task don't, and it takes the focus. Proposed: its own row (US-23c), after US-22. For the orchestrator.
- UNVERIFIED: the banner's look on the TVs (OD-08: the owner's session).
