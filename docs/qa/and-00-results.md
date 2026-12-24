# AND-00: what the TV answered (2026-12-24)

The measure of [`AND-00`](../briefs/AND-00.md) on the household's Android TV, in three parts. What was decided from it: [ADR-0021](../adr/0021-android-app.md) §1.5 and [ADR-0023](../adr/0023-tv-screens-in-compose.md). Major versions and memory only: the full tables stay outside the repository.

**In short**
- **Today's page is too slow on this TV,** and too heavy. With every effect taken off, it still fails.
- **A bare web page is fast enough,** nearly as fast as Compose. So the WebView isn't the obstacle.
- **Compose has the fastest focus and by far the least memory,** and held for two hours. On the wall of films it loses half of the arrows when one is held.
- **Nobody passes every row.** The bare page misses two: a held arrow stops too late over the video, and its memory is above Google's figure for a 1 GB TV.

## What was compared

| | |
|---|---|
| **Salon's page** | The web app as built that week, in its new paint, in the app's WebView |
| **Lighter** | The same page and code; one style sheet takes off gradients, halo, shadows, blur, scale and motion, and pictures come at the size shown |
| **Bare page** | Nothing of Salon, no framework. Rows are recycled, and each is a layer painted once; the focus is one frame above them, so a move shifts two layers and repaints nothing; the rest of the picture comes one frame later; no picture is asked for while an arrow is held. Flat colours |
| **Compose** | The same two screens in Android's own way, in Salon's paint, with Android's font. Nothing of Salon's data behind them |

Two screens: a list of 2,000 channels and a wall of 5,000 films, pictures loading. The video: H.264, 1080p, 50 frames a second.

**The TV:** Android 11, WebView 142 with its renderer in a process of its own, 1,349 MB of memory of which 489 were free, a low-RAM device by Android's word, 1080p at 60 Hz.

## 1. The focus, in ms
From the key to the frame that shows it, 100 moves. **Limit: P50 ≤ 100, P90 ≤ 150.** Bold: fails.

| P50 / P90 | Salon's page | Lighter | Bare page | Compose |
|---|---|---|---|---|
| Channels | **151 / 217** | **94 / 164** | 38 / 46 | 32 / 38 |
| Channels, over the video | **217 / 323** | **126 / 224** | 49 / 63 | 39 / 47 |
| Films | **237 / 284** | **208 / 327** | 42 / 48 | 26 / 36 |
| Films, over the video | **354 / 440** | **269 / 400** | 49 / 70 | 31 / 49 |

Part 3 measured the wall again for two of them: Salon's page 239 / 311 and 353 / 453, Compose 25 / 33 and 32 / 44.

**Where the time goes** (P50, after the key: the focus has changed / the picture is ready to be drawn / it is on the screen)

| | Salon's page | Lighter | Bare page |
|---|---|---|---|
| Channels | not measured | 11 / 70 / 94 | 5 / 15 / 38 |
| Channels, over the video | not measured | 15 / 98 / 126 | 6 / 22 / 49 |
| Films | 16 / 192 / 239 | 10 / 158 / 208 | 5 / 19 / 42 |
| Films, over the video | 36 / 290 / 353 | 19 / 217 / 269 | 6 / 19 / 49 |

In Salon's slow frames the scripts take 9 to 31 ms, and style to paint 1 to 6, by the browser's own clock. Most of the wait is elsewhere, between the focus and the picture; the measure doesn't say in what.

## 2. An arrow held
100 repeats at 50 ms. **Limit: 100 rows each time, and the focus stops within 100 ms of the last repeat.** Each cell: rows moved 100 ms after the last repeat, then the time until the last move is shown (median).

| | Salon's page | Lighter | Bare page | Compose |
|---|---|---|---|---|
| Channels | **96 to 100** ¹ | **95 to 97; 436 ms** | 100; 63 ms | 100; 55 ms |
| Channels, over the video | **79 to 89** ¹ | **77 to 80; 1.7 s** | 99 to 100; **287 ms** | 100; 47 ms |
| Films | **39 to 41; 8.6 s** | **43 to 44; 7.5 s** | 100; 77 ms | **62 to 69; 102 ms** |
| Films, over the video | **32 to 34; 11.7 s** | **32 to 36; 10.9 s** | 100; **174 ms** | **42 to 51; 149 ms** |

¹ Part 1, whose count stopped early: rows only. In that part Compose's wall gave 64 to 68 rows and 116 ms, then 43 to 49 and 211 ms over the video.

The page keeps every press and goes on moving after the key is let go; Compose's wall drops presses.

## 3. Memory, over the video
All processes of the app, highest reading. Google's limit is 280 MB for a TV of **1 GB**; this one has more.

| | Highest | |
|---|---|---|
| Salon's page | **419 MB** | 5 minutes; 220 of it for graphics |
| Lighter | **347 MB** | 5 minutes, with held arrows |
| Bare page | **306 MB** | 5 minutes, with held arrows; readings from 201 to 306 |
| Compose | 151 MB; **158 MB over 2 hours** | One process, no web page |

## 4. The video

| | Decoder: frames dropped | At the screen: lost per 1,000 |
|---|---|---|
| Video alone | 0 of 14,993 | 88 |
| Salon's page over it | **131 of 14,749**; 98.3 % of the film played | 129, so **41 more** |
| Lighter | 2 of 15,012 | not measured |
| Bare page | 7 of 15,005 | not measured |
| Compose | 1 of 15,004 | 111, so **23 more** |

- The limit was 1 per 1,000 more at the screen. Nobody measured there passes it, and the video alone loses 88: that way of counting must be looked at again before it judges anyone.
- The video stays in a layer of its own (`DEVICE`, 10 readings of 10): passes.
- **Two hours, Compose:** 120 minutes, no frame dropped, no failure of the player, 99.9 % of the film played, no heat reported. **A page's two hours have not been measured.**
- 20 zaps of 20 show a picture, P50 442 ms, P90 479, without the network. 3 trips Home, back on the same screen each time. Nothing was killed while in front.

## 5. The rest

| | |
|---|---|
| Cold start of the page | P50 2.54 s, P90 3.14 (limits 2.5 and 4): 40 ms too slow |
| The page's data worker runs from the APK; it reads 12 MB with its headers from `/native/`; a redirect to the app's own host is refused | Yes, three times |
| A message from the page to the app | 1.3 ms |
| Sound the TV says it decodes itself | AC-3 and E-AC-3 yes, DTS no |
| Video in hardware | H.264, HEVC, VP9, MPEG-2, MPEG-4; no AV1, no VC-1 |
| The remote | Channel + and − arrive as the arrows Up and Down; Rewind as Back; Forward as Play; Info as Menu. For Play/Pause and Menu nothing arrived |

## What the owner said
- **Which answers better?** Compose, against today's page. The bare page wasn't shown. With the real remote: page 268 / 433 ms, Compose 39 / 57.
- **A hole, a flash, a shifted picture?** No.

## Limits of what was measured
- One film only. HEVC, 4K and interlaced channels: not measured. Zaps open files of the app: the network comes on top.
- **The bare page is a floor, not a design:** flat colours, no data to read, no second language, no rules. A real page has more to do.
- Compose had none of Salon's work behind it either.
- "Lighter" and "bare" differ in much more than how the rows are drawn. That the drawing of the lists is the main cost is the likely reading, not a proof: the prototype (`UI-21`) tells.
- The panel's own delay is left out, for all. AC-3 and E-AC-3 are what the TV says of itself: nobody has heard them.
- Salon's page held the arrow three times in part 3, not five.
