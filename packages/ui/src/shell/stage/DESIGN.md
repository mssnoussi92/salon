# The stage: design notes (UI-13b)

**Frozen** (the TL's decision, 2026-12-24, at the merge of the design pull request, #84; for the TV since 2026-12-25, when `UI-21`'s lists passed on the household's TV with the whole look and the TV's frame was built on them; [OD-28](../../../../../docs/decisions-log.md)). What a screen may say: [`types.ts`](types.ts). The rules of the look: 05 §2.12 to §2.16, §3.2, §3.6. The brief: [`UI-13b.md`](../../../../../docs/briefs/UI-13b.md).

**Two ways to say the wall on the TV.** `useWall`, as everywhere. And, over a list where every move counts (Live TV, Movies, Series), `WallBoard` of `shell/tv/stage.tsx`: the same words written by hand, outside Preact, so that a move renders nothing. Such a screen doesn't call `useWall` on the TV; it says its table's edge with `useStage` like any other (§3).

## 1. The idea
A screen **says**, the shell **draws**. A screen calls hooks (`useWall`, `useStage`, …), each writes one store, and the frame reads the stores. The screen doesn't render for its own words, and the frame doesn't render the screen: a move of the remote costs the screen's own render as today, and two small leaves of the shell (the words, the window).

## 2. The modules

| File | What it is | In the build |
|---|---|---|
| `types.ts` | The public types | types only |
| `claims.ts` | One part of the stage and who speaks: the innermost call is heard, the one around it when it stops | yes, since `UI-13c` (#96): touch uses them |
| `stage-store.ts` | `createStage`: the six parts, and `now` (table top, light, lamp) with every default filled in | yes, the same |
| `use-stage.ts` | The six hooks | the four that touch draws; `useWall` and `useStage` with their first caller |
| `top-line.tsx`, `wall.tsx`, `use-light.ts` | The line's parts; the words with their zone; the root's `data-light` and `data-lamp` | shared by the TV's chunk and the laptop's |
| `arch-window.tsx` | Where the window stands in a frame, and when its view is asked for | the same |
| `window.tsx`, `window-model.ts` | The window's view; which picture stands in it, which one is coming (§4) | the window's own chunk (§10) |
| `back-climbs.ts` | Is Back the top line's, here (§5) | the first download, with the shell's Back |
| `packages/focus/src/ok-hold.ts` | The rule of a held OK (§8), beside the engine that owns it | the first download |
| `walls.test-support.tsx` | Tests only: the brief's walls and more, some with Arabic names, that the layout tests of both frames draw and measure in Chromium | never |

Only the hooks know Preact.

**Why claims and not one value per store.** Two parts of one screen may speak: Home, and its evening inside it. "The last one wins" is wrong on the way back: when Back restores Home on its evening both mount in one commit, layout effects run **child first**, and Home would speak over its evening. So a call takes its place during the first render, where the parent comes first, and says its words in a layout effect, before the paint. A call that says null, or is gone, gives the word back to the one around it. No scope, no screen key: a covered screen is unmounted in this shell, so it has no words left.

## 3. The stage before its chunk
`RouteDef.stage` holds what the route asks for. The navigation sets it in `commit()`, on the line that sets `section`: the table is at its place in the frame of the press, with the light of the section, and the screen arrives in it. From the strongest: **what the screen says while it is open** (`useStage`: an evening, a failure), **its route's `stage`**, **the plain stage** (134).
- **Why not a method on the screen's module:** it is in the chunk, so the table would move once the chunk is there, on the first visit only.
- **A page one level down names its light, once for every device.** A film's page, a series' and the player have no section in the shell (`navigation.section` is null there: the top line shows the clock alone), so nothing says which one they belong to and they would be lit as Home. Their route's `touchLight` says it (`films`, `series`, `player`), and its `stage` leaves `light` out: `{ tableTop: 768 }`, `{ tableTop: 660 }`. The section's own screen and those that keep its tab (`/live/c/:catId`) need nothing.
- **The light** falls back from the screen to the route's `stage`, to the colour its `touchLight` names (`player`: `off`), to the section, to Home's. The shell gives the stage one value as its `route`: the route's `stage`, on the TV and the laptop, over `stageOfTouch(touchLight)` (`create-shell.ts`, `touch/entry.ts`).
- **716 and 744 are the player's on the TV:** they have no edge on the laptop, where they stand as the plain stage does (80 px). A failure in the player therefore says 658 with `useStage`, as 05 §3.6 has it.
- **The lamp doesn't fall back.** It is `full` unless the one who speaks says less, so a lamp turned low by a failure can't stay low by accident. The player's route is `off`; its failure therefore names its light.
- **Which device reads a route's `stage`:** the laptop, all of it; **the TV, its light and its lamp only.** The table's edge a TV screen says itself (`useStage`, as Live TV, Movies and Series do): `/home` names 678 for the laptop while the TV's Home is still today's, and at 678 it would have 402 TV px of height. When every TV screen is redrawn (`UI-20`), the edge can come from the route there too, and is then at its place before the chunk is.

## 4. The window keeps its picture, and asks once
**One `<img>` loads and is the one shown.** `window-model.ts` holds at most three places: `on`, `coming` (in the page, invisible) and `under` (leaving, for the 150 ms of the fade), and never all three: two pictures at most (05 §2.14). The view draws them keyed by the picture, so the element that loaded as `coming` **becomes** `on`; it isn't drawn a second time, so nothing is asked for a second time, whatever the cache headers say.
1. The words change at once. The picture is asked for when the focus has rested 300 ms and no key repeats; the first picture of a screen that has just opened, or after a wall without a window, is asked for at once, unless a key repeats.
2. The view gives the `<img>` to the image queue (`ImagePipeline.load`), hears that element's own `load`, calls its `decode()`, then tells the model `arrived`. Until then the last picture stands.
3. **1 s after the words have stopped naming what stands, it leaves** for the ornament (a plate: the initials) of what they name now, asked for or not, so **in a long hold too** (05 §2.14). The window never keeps a film the words don't name. A hold that goes on changes the stand-in once a second at most, without a request. The picture may still come and takes its place.
   - **The same title is the same film** (`seed`; 05 §2.14 counts from when the words stop naming the picture's *title*). A film's page says its poster from the list, then its backdrop once the details are there: the words still name the film, so no second is counted. **The poster stands until the backdrop is decoded, and for good when the backdrop fails** (05 §4.8). The ornament comes only where no picture of that title stands. Two films of one name count as one here.
4. The focus moves on: the coming `<img>` leaves the page, which cancels its request. An error, or a URL that failed earlier in the session: no request, and the stand-in, unless a picture of the same title stands (3). An empty URL is no picture: the stand-in too.
5. A picture that is still in the page is never asked for: when the next wall names the one that is leaving (Back within the fade), it stands again at once. It is decoded, and its element, which is kept, would never say `load` a second time.

**Why not `new Image()` first, then a CSS or `src` swap:** the second use is a second request where the provider's answer may not be cached, and a second decode on a TV in any case.
**The window keeps its size whatever stands in it** (05 §2.14): without a backdrop the poster stands whole in it, on the table. Only a code's window is narrower (05 §3.2); the lamp is painted once per table top and **moved** (a transform) behind it. The words keep their width in every case, so they don't wrap again when a picture comes.
**Below `full` the lamp's heart takes the hot stop's colour** (05 §2.2; tokens.css does it): orange thinned over violet turns olive.
UNVERIFIED: `decode()` on the LG's and the CHiQ's Chromium for a `w780` picture under 100 ms.

## 5. The wall in the path of the keys, and Back (J4)
The zone is the same on the laptop's keyboard. Back that climbs is the TV's alone.
- **One zone,** `<screen's scope>/wall`, in the engine's root column at order −0.25: after the top line (−1) and the notice (−0.5), before the screen (0). Plot, then keys. It forgets its last place, and is entered at the keys, else at the plot (docs/briefs/UI-13b.md §3); with neither, the engine passes over it and Up goes straight to the top line.
- **Inside the screen's scope,** so the snapshot, the memory and the forgetting of a screen cover its wall: Back gives the focus back to More. The zone is the shell's: a screen doesn't aim at it with its own local IDs.
- **Back.** `backClimbs()` is asked after the dialogs and before the navigation: on the TV, in Live TV, Movies or Series, with the focus below the top line, Back goes to the top line; there, it goes on to Home. **Whether the top line has the focus is read at the press from `engine.focused`** (its ID starts with the top line's scope). Nothing is remembered: a flag "Back was pressed once" would need clearing on every arrow, click and screen change, and each one forgotten is a Back that leaves by surprise.
- **Two consequences for the author.** (1) A virtual list consumes Back today when it has scrolled (05 §5.2 row 7b). In those three sections it scrolls its **view** to the top, keeps its place (Down returns there) and does **not** consume. (2) The focus reaches the tab from the program, not from the keys, so the tab isn't "selected on focus" again after 350 ms.
- Nothing focused yet (a screen loading) isn't below the top line: Back goes Home at once.

## 6. How far a word goes
The light begins before the window, so the words stop before it: 05 §3.6 has the two widths of each table top on the TV, settled with the design pull request's drawings (4.5:1 on the worst light that can stand there, 05 §7.1; under the lamp's heart it falls to 1.9). They stand in the stylesheet beside the lamp's place, and `tv-layout.browser.test.tsx` reads them from the pixels, on every wall. **The laptop's** are shares of the lamp's own radius, because its window and its lamp follow the page's width (`desktop.module.css`, `--title-w` and `--line-w`); 05 §3.6 has them in px, and `desktop-layout.browser.test.tsx` reads them from the pixels at 1024, 1280, 1366, 1440 and 1920 on every wall.

The plot keeps 05 §4.8's 720: it stands lower than the lamp's heart. The thread and the words beside it, under the plot, share the same 720: the thread gives way, never its words. The small print under a sentence (Welcome) goes as far as the sentence.

## 7. The words: whose direction, and a title that doesn't fit
**Direction (US-61 AC4; 05 §7.6, §7.8).** `dir="auto"` looks inside an isolate. On our own sentences it is wrong: "‹an Arabic name› ne répond pas" and "2019, ‹an Arabic genre›, noté 7,4" would run from the right. So:

| The line | The screen says | The shell draws |
|---|---|---|
| A sentence of ours, a line of facts, the thread's words, the notice | each part from the provider or the user through `isolate()` | the interface's direction, no `dir` |
| One name and nothing else (a film's title, a category's) | `isolate(name)`, the same rule | the name's own direction (`lineDir`, i18n/bidi.ts), its box at the row's start |
| The plot | the text as it is | `dir="auto"` on the box that cuts it |

The second row isn't a second rule for the screens: the shell sees that the isolate is the whole line. Without it an Arabic title of two lines is set on the wrong side, and a cut one has its ellipsis before its first word (seen in Chromium). The tests' walls have a film and a failure with Arabic names, and checks the directions and where the names stand.

**A title that doesn't fit** steps down, `type-wall-1` → `type-wall-2` → `type-display` (05 §2.4), the first that holds in two lines, then the ellipsis. In a section and on a series' page the title is one line (display: two on a series, 05 §4.9). The shell measures it by **whole lines**: a glyph's box in Rubik is 1.185 em, taller than these line heights, so `scrollHeight > clientHeight` is true for every title.

**Nor does it push the wall's keys onto the table** (05 §3.6). A size counts as held only when the column of words ends 8 px over the table's edge. That is the one exception to "two lines at the first size": on the laptop, a film's page that has been begun (chips, three lines of plot, the thread, the keys) is 12 px too full for two lines at 64: a title that doesn't hold there on one line takes 44. Every other wall has the room for two Latin lines. It is measured, not a rule for one table top, because the same page before the film is begun does hold them, and because Arabic lines are higher. **So the size follows the words:** it is measured again, before the paint, when anything on the wall changes. A film's screen that says its plot late would therefore see its title step down once, so `UI-16` has to keep the plot's three lines until the details are there, as 05 §4.8 asks.

## 8. A held OK (J13)
**500 ms, in `packages/focus`.**
- **Why 500:** it is the finger's long press (05 §5.8), so the household learns one gesture. A press lasts 80 to 250 ms; Android's first repeat of a held key comes at 400 or 500 ms, then one every 50, so the shortcut answers on a repeat.
- **Why the engine:** it alone knows the focused node and those around it. `NodeBase` gains `onHold?: OnHold`, beside `onBack` and with the same path (the focused node, then outward, up to the nearest trap), and `LIVE_FIELDS` of `ui/shell/focus` its name. `InputEvent` is a frozen contract and needs nothing: each event already says `heldMs`.
- **Nobody listens: nothing changes,** OK acts on its `down`. Somebody listens: the `down` waits for its release, then both are given, so a click still sees a press, about a tenth of a second later. The pressed look comes at once: it hears the key before the engine does.
- **No timer.** A remote that repeats is heard on a repeat, one that doesn't at its release. Nobody took the hold: `untaken()` says what that same phase does instead, `keep` on a repeat (the release will be a press), `press` at the release, so no OK is lost on a remote that never repeats. The focus moved under the key: nothing happens.
- UNVERIFIED: a WebView on the CHiQ passes a held OK as `down`, repeats and one `up`. A remote that sends pairs of `down` and `up` presses several times, as today.

## 9. What comes next, and what waits
One step, one commit, green each time.

**Done, the laptop's pull request** (nothing changed on a TV, a phone or the Fold):

| # | Step | Where |
|---|---|---|
| 1 | **The route's stage** in the navigation: a store beside `section`, set in `commit()`; the shell gives it to the stage on the laptop only, before what `touchLight` names (§3) | `navigation.ts`, `create-shell.ts` |
| 2 | **The laptop's frame as a chunk of its own** (§10): `around.ts` picks the frame's chunk by the mode, the screen waits for it, a mode switched keeps the screen | `shell/around.ts`, `shell/lazy-part.ts`, `shell/desktop/entry.ts` |
| 3 | **The window:** the view of §4 with its model, one chunk for both. What it draws without a URL is touch's `window-picture.tsx`, shared | `stage/window.tsx` |
| 4 | **The words** at the desktop's sizes, and their zone in the path of the keys (§5); `useWall` and `useStage` exported from `shell/index.ts` | `stage/wall.tsx` |
| 5 | **The laptop's top line** (05 §4.4) | `shell/desktop/top-line.tsx` |
| 6 | **The laptop's frame:** lamp, table, the page scrolling, the plain stage; the old header's desktop half is gone | `shell/desktop/desktop-stage.tsx` |
| 7 | **`SideSheet`** (b4): groups, values, tick; 420 px, or a popover up to six lines. It places itself, as the kit's `Sheet` does, so the shell has no new placement | `components/side-sheet.tsx` |

**Done, the TV's half of the first pull request** (after `UI-21`'s result; a phone, the Fold and a laptop as they were):

| Step | Where |
|---|---|
| **The TV's frame and its line** (b1, b2, b3), for every TV, the rebuilt lists or not. The still layer is `UI-21`'s; the wall's words and the window are the laptop's, with the TV's places | `shell/tv/tv-frame.tsx`, `frame.module.css`; shared: `stage/top-line.tsx`, `arch-window.tsx`, `wall.tsx` |
| **Today's header is gone,** with its slide, and nothing of it is in the first download (§10) | `shell/header/controls.ts` keeps what touch uses |
| **Back climbs** (b5): `BackOutcome` has `top-line`; the lists scroll their view and let Back through in the three sections | `create-shell.ts`, `virtual/virtual-view.tsx` |
| **`onHold` in the engine** (b5) | `packages/focus` |
| The end of `proof/`: its walls are `walls.test-support.tsx`, which both frames' layout tests draw | `tv-layout.browser.test.tsx` |

**At 270 and at 376 without a window** (Settings, the accounts received) the lamp has a place of its own over the end of the wall, and the words go as far as 1,078.

**Done, the second pull request** (b7, b8):

| Step | Where |
|---|---|
| **The accounts' sheet** is a `SideSheet` on the TV and the laptop. A group with `foot` stays under the list, which alone scrolls; Right reaches it from any row | `features/accounts/switcher.tsx`, `components/side-sheet.tsx` |
| **The category's group** is what `useCategoryChoices` says, read while the sheet is open; a row with options opens a second sheet over the first | the same |
| **The notice's line** (`useNoticeLine`'s claim, else the update): `WallNotice` on the TV and the laptop, `TouchNotice` on touch. Out of the flow, so it moves nothing. **On the plain stage** (the TV's Home until its wall comes) there is no wall to hold it: it stands on the table, which gives it its room (`--notice-room`) | `stage/notice.tsx`, `shell-view.tsx` |
| **Gone:** the kit's `Banner`, the shell's two banner slots, the dialog's popover placement | |

## 10. Which chunk each part is in
The estimates are of 2026-12-24, with each group built into the entry in turn (gzip); what the laptop's half weighs is `pnpm build:check`'s, before and after it: first-download JS 145.2 → 144.8 KB (limit 150), entry CSS 10.1 → 9.8 (15), all CSS 42.0 → 44.5 (45).

| Part | KB | Where it goes |
|---|---|---|
| Claims, stage store, four hooks | counted | In the first download since #96, because touch uses them |
| Back climbs, held OK | 0.3 | The first download, each with the step that first calls it, not before |
| The window: its model, its view | 3.3, of which the kit's pictures 1.5 | **The window's own chunk.** The laptop's frame asks for it when it loads itself; the wall, the words, the light and the table never wait for it: the picture is the last thing to come anyway |
| The laptop's frame: top line, words, lamp, table | 6.0, of which 2.2 are CSS | **A chunk of its own, loaded as touch's is** (`desktop/entry.ts`, `lazy-part.ts`): the entry has its store and its import. A TV and a phone never load it. The page is empty until a screen is there, so waiting for both together moves nothing |
| The TV's frame: line, still layer, words, places | see the pull request | **A chunk of its own, loaded as the laptop's is** (`tv/entry.ts`), with its own style sheet: in the lists' (`tv.module.css`) it was counted again in Movies, which went over 60 KB. Today's header (4.2, and 1.7 of entry CSS) is gone. What touch takes of it (`useTabKeys`, `useSwitcher`) stays |

So the laptop's half costs the first download nothing: what only the laptop used of the header went with it, and gave back 0.4 KB. The rest of the header went with the TV's half. **A store that nothing calls doesn't enter the build:** each step brings its own. Also never in the first download: what a `SideSheet` holds (a chunk opened with it, as `switcher.tsx` today), the QR code.
**All CSS is the tighter limit now:** a stylesheet counts there wherever it is loaded. With the TV's new styles beside its old ones (`UI-21`, #158) it is 46.5 of 50 KB, and the limit goes back to 45 when the old ones are deleted; `SideSheet` takes 0.5 with the first screen that calls it, so each redrawn screen deletes its old layout's rules in its own pull request. What was done here: the header's desktop rules are gone, the phone's window and the laptop's share one stylesheet, and `apps/web/vite.config.ts` (`codeSplitting`) keeps two parts of the kit in one chunk each: its pictures (artwork, ornament, plate, thread), and its buttons with their icons, as they were. The frame uses the thread and the window the plate and an icon, so the build cut them in five, 1 KB dearer: each file restarts gzip's dictionary, and one under 1 KB isn't compressed at all.

## 11. What differs from the brief's first text
- Every hook takes **null** ("nothing now"): a hook can't stand behind an `if`.
- `code` is required with `size: 'code'` and impossible without it.
- **`sentence` is also Welcome's first line** (about 75 letters in French: a single line would cut it), and `facts` under a sentence is its small print.
- `veiled` is the wall's: the veil lies over whatever stands, at once, not when the veiled picture arrives.
- `lamp` never falls back (§3); the shell places the chips by the table top; `notice` and `onMore` are as in the brief.
- **`progress`, added before the freeze:** the laptop's Home and its film page have a thread on the wall, over their keys (05 §4.5, §4.8), and no field could say it. It is `{ at, words? }`, because the thread itself is hidden from a screen reader and the words beside it carry its value: "52 min left, ends at 22:06" on a film's page, whose one line of facts has no room for it. Home leaves `words` out: its facts already say when it ends. "Resume from 42:10" is the accessible name of the Resume key, which is the screen's, so it needs no field.
- A route names its light in `touchLight`, not in `stage` (§3; `UI-13c`'s brief §3).
- `UI-13c` was built first (#96). It took `claims.ts`, the stores, `useTitleLine`, `useTableSlot`, `useCategoryChoices`, `useNoticeLine` and their types, and `WindowPicture`, as they are; `touchLight` and `<Window>` are its own. On touch the ⋯ of the title's line opens the page's `onMore`, else the category's choices.

## 12. Open
- **A film whose poster never got to stand.** The rule of §4 keeps a poster that is there. If the details answer before the poster has arrived, the poster's request is dropped (one at a time), and a backdrop that then fails leaves the ornament, though the film has a poster. The same on Home, where 05 §4.5 wants the poster rather than the ornament and the screen isn't told of the failure. One optional field on a backdrop, its poster, would answer both without breaking a type: for the designer and the TL (the laptop's pull request left the frozen type as it is).
- UNVERIFIED on every TV: the lamp's repaint when the table goes from 678 to 376; the fade; `decode()`; a held OK; isolates and `dir="auto"` on Chromium 79.
