# AND-05a: The page over the Android app's picture

| | |
|---|---|
| Release / milestone | Later → step 1 of ADR-0021's delivery; after `AND-04`, before `AND-05b` |
| Priority, size | M; S |
| Lane, author | L5 and L6 (the shell, the player's screen); FE-1 |
| Reviewer | A different agent |
| Design PR first? | no: ADR-0021 §4, 05 §3.7 and the contract of `AND-01` are the design |
| Brief written by, date | FE-1 for the orchestrator, 2027-01-01 |
| Status | In progress (PR #272) |

## 1. Goal
In the Android app the film is drawn by Android, under the page. So the page becomes clear where the picture is, tells the app where that is, and keeps its controls off the system's bars. Nothing else of the look changes, and the web build stays what it was.

## 2. Acceptance criteria
Each is a check that passes or fails:

| # | Check | Proved by |
|---|---|---|
| 1 | In the app the player's screen makes no `<video>` | unit, browser |
| 2 | While something plays, the page is clear in the picture's rectangle, all of it, and nowhere else: TV, phone upright and on its side, Fold opened upright and turned | browser, to the pixel |
| 3 | In every other state no pixel of the page lets anything through | browser |
| 4 | The rectangle is sent before the first load, then when it changes; never when nothing moved, never twice in a frame | unit, browser |
| 5 | It is in the window's own pixels, whole numbers, and the app's schema takes each message | unit, with the fake app |
| 6 | The app's insets move the margins of every touch screen; the TV's safe area stays its own | unit, browser |
| 7 | The web build: same first download, no new file, nothing of the underlay in it. The wiring changes no byte of its files but the build's own ID | the two builds compared |
| 8 | Salon's own page in the app: the film is seen through it | `SalonTest`, on two emulators |

**What covers the window, state by state:**

| State | What one sees |
|---|---|
| Nothing was opened, or the player was left | The page, whole: the wall, as today |
| Starting, zapping, a new try | The page, whole: its dark ground (`bg-canvas`) and the table, as today |
| Playing, paused, waiting for data, a seek | The picture in its rectangle, `bg-canvas` around it. Before its first picture the app's own black (`AND-04`) |
| Failed, stopped, ended | The page, whole: the wall and the words, as today |

The page closes in the same render as the state that it shows, so it covers the app's picture before the app has let it go. Behind both, the app's window has `bg-canvas` too. So there is no moment with an empty window.

## 3. Contracts and types
**Frozen** (`AND-01`): `player.layout`, `insets`. Nothing of protocol 1 changes. What this item settled inside them:
- **`rect`** is `null` when the picture's place covers the window (TV, phone on its side, full screen), else the box of 05 §4.11.4, each edge rounded to the pixel where Chromium paints it.
- **The first `player.layout`** is said as the page starts (`null`), so there is one before any load, also after a reload.
- **`fit`** is always `contain`. Nothing in the page asks for `cover` yet.
- **`subtitles.lift`:** the table's height over the picture, and a gap (34 TV px on the TV, as 05 §4.11.1 asks; 12 px elsewhere, as on the web). With no table over it, 8 % of the picture. `size` is 100 until `AND-05b`.

New, inside `@salon/ui`:
```ts
interface VideoSlot { readonly element: HTMLVideoElement | null; readonly under?: PictureUnder }
interface PictureUnder { show(screen: HTMLElement | null, stage: HTMLElement | null, plays: boolean): void }
// @salon/ui/underlay, imported by the Android build alone, with its stylesheet:
createUnderlay(place: (layout: PictureLayout) => void): Underlay // { video: VideoSlot, cover(edges), dispose() }
```
**The composition: `createShell`** is one of the pieces of `apps/web/src/platform/`. The web's is `@salon/ui`'s own, passed on, so its files keep their bytes (a function of its own, even of one line, changed them). The app's gives the shell `underlay.video`, says `player.layout` over the bridge and follows `insets`. The `<video>` that `app.ts` makes in both is never in the app's page and never gets an address. `media3` doesn't look at its host.

**Full screen in the app.** A WebView has no Fullscreen API here. On a tablet the key stays, and the picture takes the page's whole window: the page's own state. Back puts a film's controls away, then leaves full screen, then the film. A phone has no such key: its picture grows by turning the phone, and a page can't turn it.

**The system's bars: the app can do it alone, protocol 1 stays frozen.** Agreed; `AND-04`'s author writes it after #274:
1. Hide the bars while a load is open, `rect` is `null` and the device isn't a TV. Show them in every other case. Keep them hidden for 500 ms after a release, so that a zap doesn't make them blink (and on the player's screen until it is left: [AND-04](AND-04.md) §3).
2. A swipe from the edge brings them back for a moment (how: [AND-04](AND-04.md) §3).
3. Send as `insets` what the bars cover **when they are there** (`getInsetsIgnoringVisibility`), with the camera's hole. Else the controls jump each time the bars come or go.

What does need a new field, in a later protocol: turning the phone by a key, and subtitles in the middle of what a side sheet leaves free (05 §4.11.1).

## 4. Doc sections that apply
ADR-0021 §1, §4, §6, §9 · 05 §3.5, §3.7 (rules 1 to 5), §4.11.1, §4.11.4 · `core/ports/native.ts`, "The player".

## 5. Files and lane
- **New:** `ui/src/shell/underlay/` (`underlay.ts`, `underlay.css`), its tests, `player-under*.test.tsx`.
- **Changed:** `player-screen.tsx` (the slot, full screen, Back), `shell/types.ts`, `ui/package.json` (the entry, and the fake app for the tests).
- **Agreed with their owners:** the picture's part in `apps/web` (`app.ts`, `platform/index.ts`, `android/platform.ts`, `android/start.test.ts`), and the look at the screen in `SalonTest.kt`.
- **Must not touch:** the rest of `apps/android`, `platform-android/src/player`, the contract.
- `features/live` needed nothing: no picture plays there.

## 6. Dependencies
`AND-01`, `AND-03`, `AND-04`.

## 7. Test plan
- **Unit:** the messages against the fake app; the states; full screen and Back.
- **Browser** (`player-under.browser.test.tsx`): a colour lies under the page, then another one. The pixels that change are those where the page is clear, were it as a tint.
- **Start test** (`apps/web/src/android/start.test.ts`): the place is said before any film, the insets are followed, nothing is refused.
- **Emulators** (`SalonTest`, Android TV 11 and an Android 16 phone): the film's colours on the screen while Salon's page lies over it.
- **By hand:** the built Android page with the app's CSP, the fake app and an invented provider, on four screens at the densities 2, 2.125 and 2.625.
- **Device checks:** §11.

## 8. Budgets
| | Before | After |
|---|---|---|
| First download, JS | 148.7 KB of 150 | 148.7 KB, the same code |
| CSS, all files | 63.2 KB of 64 | 63.2 KB |
| The player's screen, loaded when it opens | 30.3 KB of 60 | 30.4 KB (+143 B) |

The underlay's own code and stylesheet are in the Android build only.

## 9. Privacy and safety notes
No address, login or name passes here: lengths only. Rule 4 is untouched: this item opens and closes no stream.

## 10. Out of scope
Subtitles' size and files, the seek bar's loaded part, picture-in-picture (`AND-05b` and later); the bars themselves (§3, the app's).

## 11. Open points
- **UNVERIFIED on a real device:** everything here. First of all, on the Fold and the CHiQ: no flash at a start, a zap, a failure and on leaving; the picture's edges against the page's; the frames dropped with the page over it; folding and turning while it plays; what the insets are around the Fold's camera holes.
- **Keys lost on the phone's emulator, the first one or two: the empty check page was the cause.** `BridgeTest.eachKeyOfTheRemoteHasOneWayToThePage` lost them now and then (Android 16, WebView 133). Tried on two emulators, 2027-01-02: an empty page lost its first key or two in 5 openings of 10, a page with a word on it none in 10; Salon's window had the focus each time. WebView 133's source fits: it drops keys after a page opens until that page's first content, or the first frame after a short wait. The check page has a word now, and the test waits until it is painted. Salon's own page shows something before anyone can press a key.
- **Six keys lost at once on the phone's emulator: another app's error window over Salon.** The four arrows, OK and Enter, and no other, three times, the last one after the page had its word (run 53233082290). Made again on purpose, 2027-01-02 (run 53247948299): the home screen is made to crash, Android's "keeps stopping" window takes the focus, it gets exactly those six keys, the last one closes it, and the next keys are Salon's. With that window hidden (`hide_error_dialogs`), 8 openings of 8 lost none. The three first times left no name of the window, so that it was the same then is likely, not seen. The emulators hide these windows now. On a person's device such a window takes the keys too: that is Android's. Touch mode isn't it: 64 openings, none lost six.
- **Salon without the focus for a whole test, on a fresh emulator of the Android 16 phone:** 3 phones of 16 on 2027-01-02. On the one that was looked at (run 53248037045), no window lay over Salon: Android named Salon's as the one in focus, and its input side had no such window (`NO_WINDOW`). The home screen had stopped answering and was starting anew when Salon opened. The 5 phones of that run whose home screen was there first lost nothing. The workflow now waits for it, 2 minutes at most. That this is enough is UNVERIFIED; the test says who has the focus when it fails.
- **The film not seen through the page, once on the phone's emulator: Android's notification panel lay over it.** The swipe test (now in `FilmTest`) ran just before and had left it open. Tried on two emulators, 2027-01-02 (run 53240831497), the film test after the swipe test: panel left open, 13 failures of 13; panel closed in between, 15 of 15 pass; panel not open, 32 of 32 pass; the film test alone, 30 of 30. Under the panel the film played and the page was clear. Since [AND-04](AND-04.md)'s #299 each test starts with the panel closed. When `SalonTest` waits for a film in vain, it says how the page, the app's layers and Android's windows stand, and the run keeps a picture of the screen (`seen-…`, 7 days).
- The seek bar shows no loaded part in the app: the screen reads it from the `<video>`. `AND-05b`.
