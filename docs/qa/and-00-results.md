# AND-00: what the TV answered (2026-12-24)

The measure of [`AND-00`](../briefs/AND-00.md) on the household's Android TV, in three parts, then two more for the lists drawn again (§6). What was decided from it: [ADR-0021](../adr/0021-android-app.md) §1.5 and [ADR-0023](../adr/0023-tv-screens-in-compose.md). No maker, no model, no exact version: the full tables stay outside the repository.

**In short**
- **Today's page is too slow on this TV,** and too heavy. With every effect taken off, it still fails.
- **A bare web page is fast enough,** nearly as fast as Compose. So the WebView isn't the obstacle.
- **Compose has the fastest focus and by far the least memory,** and held for two hours. It fails two rows: when an arrow is held on the wall of films it loses a third of the presses, about half over the video; and it loses frames at the screen.
- **Nobody passes every row.** Of those it was measured on, the bare page misses one, the stop after a held arrow over the video; and its memory is above Google's figure for a TV of 1 GB.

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

**What the effects cost:** of what separates Salon's page from the bare one (P50), taking them off, with the smaller pictures, wins back about half on the list of channels (57 of 113 ms, 91 of 168 over the video) and little on the wall of films (29 of 195, 85 of 305).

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
All processes of the app, in MB. Google's limit is 280 for a TV of **1 GB**; this one has more, so the figures are recorded, not judged. The limit for this TV is in ADR-0021 §1.5.

| | Highest | |
|---|---|---|
| Salon's page | 419 | 5 minutes, no held arrow: 273, 280, 305, 392, 419. 220 of the last for graphics |
| Lighter | 347 | 5 minutes, with held arrows: 252, 264, 347, 310 |
| Bare page | 306 | 5 minutes, with held arrows: 201, 236, 201, 296, 306. 140 of the last for graphics |
| Compose | 151; 158 over 2 hours | One process, no web page. Two hours: from 112 to 158, going up and down |

**For Salon's page and the bare one the highest reading is the last one:** nobody saw them level off. So 419 and 306 are at least what they need, not at most.

## 4. The video

| | Decoder: frames dropped | At the screen: lost per 1,000 |
|---|---|---|
| Video alone | 0 of 14,993 | 88 |
| Salon's page over it | **131 of 14,749**; 98.3 % of the film played | 129, so **41 more** |
| Lighter | 2 of 15,012 | not measured |
| Bare page | 7 of 15,005 | not measured |
| Compose | 1 of 15,004 | 111, so **23 more** |

- The limit was 1 per 1,000 more at the screen. **Salon's page and Compose both fail it,** and the video alone loses 88: that count isn't understood. Since then the decoder's count is the one that judges (ADR-0021 §1.5).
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
| The remote's keys | **UNVERIFIED,** see below |

**The remote.** The keys that the test noted don't count: they were probably read one question late, and the owner confirmed in chat that the questions for P+ and P− were answered with the arrows by mistake. The key test of `US-52b`, in Diagnostics, will settle what each key sends. The remote has, from the owner's photo: the digits, INFO, EPG, menu, back, P+ and P−, teletext, USB, audio I/II, SUBT, play, pause, stop, rewind, previous, next, forward and the four colours.

## 6. Parts 4 and 5: the rebuilt lists ([`UI-21`](../briefs/UI-21.md), 2026-12-25)
"Rebuilt" is Salon with the lists of `UI-21`; "flat", the same with one style sheet that takes off light, halo and ornament; the others as above, measured again that day. P50 / P90 in ms, limits as in §1; bold: fails.

| | Rebuilt | Flat | Salon's page | Bare page |
|---|---|---|---|---|
| Channels | 66 / 83 | – | – | – |
| Channels, over the video | 90 / 118 | 91 / 107 | – | – |
| Films | 66 / 83 | – | **258 / 319** | 40 / 52 |
| Films, over the video | **129 / 171** | **128 / 167** | **414 / 506** | 55 / 141 |
| 1,800 categories, over the video | **164 / 236** | – | **167 / 242** | – |

| An arrow held for 5 s | Rows, or lines of films | It stops after the last repeat: median (each hold) |
|---|---|---|
| Channels; over the video | 419 to 434; 403 to 415 | 66 ms (63 to 100); 82 (64 to 112) |
| Films; over the video | 187 to 192; 189 to 194 | 27 ms (27 to 57); 40 (40 to 73) |
| Categories | 391 to 402 | 63 ms (52 to 86) |

- **The lists pass, the effects cost nothing** (flat is as slow). The wall is just over the limit over a video, where no wall stands today. The rail's figure is the category that opened under the next press: `UI-21`'s brief, §5d.
- **The video,** five minutes, by the decoder's count: **41 frames dropped, 2.7 per 1,000; alone, none.** Fails (limit: 1 more). Two freezes of the page, 2.2 s and 0.3. Every web page of these measures has some (the bare one 1.3 and 2.3 s, the first page 4.4), Compose and the film alone none. Probably the tool's own readings over a web page: part 5.
- **Memory:** 305 MB at most, under the 350 of ADR-0021 §1.5.
- **The tool's pace:** a press every 400 ms, and a category opened 300 ms after each: just before the next one. Most of its categories were empty; a full one costs more to open.

**Part 5, two hours of the rebuilt page over the video** (the same day; a press every 400 ms, list and wall in turn). It passes every row:

| | | Limit |
|---|---|---|
| Frames dropped by the decoder | 42 of 360,000: 0.1 per 1,000; the film alone, 0 | 1 more |
| In the first five minutes, in the last | 0, 0 | 1 per 1,000 more at the end |
| The film played | 99.9 % | 98 % |
| Memory, 46 readings | 311 MB at most; 298 in the second hour | 350 MB |
| Failures of the player, app stopped by Android, heat | none | none |

- **Nothing grows, and part 4's lost frames don't come back:** at its rate, two hours would have cost about 1,000. This time the tool didn't read the film's layer and the composer, every 2 s and every 30, and the focus never walked among the stars. The likely cause is those readings on top of a web page (Compose and the film alone took them without a loss), UNVERIFIED.
- **Not known:** when the 42 fell, in one freeze or in many (the report has the total, and the first and last five minutes); freezes of the page, which only the readings left out would show.

## What the owner said
- **Which answers better?** Compose, against today's page. The bare page wasn't shown. With the real remote: page 268 / 433 ms, Compose 39 / 57.
- **A hole, a flash, a shifted picture?** No.

## Limits of what was measured
- One film only. HEVC, 4K and interlaced channels: not measured. Zaps open files of the app: the network comes on top.
- **The bare page is a floor, not a design:** flat colours, no data to read, no second language, no rules. A real page has more to do.
- Compose had none of Salon's work behind it either.
- Memory was read once a minute. Salon's page and Compose moved without a held arrow during their five minutes, the other two with some.
- "Lighter" and "bare" differ in much more than how the rows are drawn. That the drawing of the lists is the main cost is the likely reading, not a proof: the prototype (`UI-21`) tells.
- The panel's own delay is left out, for all. AC-3 and E-AC-3 are what the TV says of itself: nobody has heard them.
- Salon's page held the arrow three times in part 3, not five.
