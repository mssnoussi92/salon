# The stage: design notes (UI-13b)

**PROPOSED** (2026-12-23). The types and the stores are written and tested; no screen uses them and nothing here is in the bundle. The API is frozen when `UI-13b`'s design pull request is merged, which waits for `AND-00`'s measure on the TV ([05 §3.7](../../../../../docs/05-ux-design.md)). What a screen may say: [`types.ts`](types.ts). The rules of the look: 05 §2.12 to §2.16, §3.2, §3.6. The brief: [`UI-13b.md`](../../../../../docs/briefs/UI-13b.md).

## 1. The idea
A screen **says**, the shell **draws**. A screen calls hooks (`useWall`, `useStage`, …), each writes one store, and the frame reads the stores. The screen doesn't render for its own words, and the frame doesn't render the screen: a move of the remote costs the screen's own render as today, and two small leaves of the shell (the words, the window).

## 2. The modules

| File | What it is | Framework |
|---|---|---|
| `types.ts` | The public types | none |
| `claims.ts` | One part of the stage and who speaks: the innermost call is heard, the one around it when it stops | none |
| `stage-store.ts` | `createStage`: the six parts, and `now` (table top, light, lamp) with every default filled in | none |
| `window-model.ts` | Which picture stands in the window, which one is coming (§4) | none |
| `back-climbs.ts` | Is Back the top line's, here (§5) | none |
| `use-stage.ts` | The six hooks | Preact |
| `packages/focus/src/ok-hold.ts` | The rule of a held OK (§8), beside the engine that will own it | none |
| `proof/` | Test only, deleted by the first pull request (§9): the brief's seven walls (the failure at the lamp's three levels) and eight more, two of them with Arabic names, drawn from the types alone and measured in Chromium | Preact |

**Why claims and not one value per store.** Two parts of one screen may speak: Home, and its evening inside it. "The last one wins" is wrong on the way back: when Back restores Home on its evening both mount in one commit, layout effects run **child first**, and Home would speak over its evening. So a call takes its place during the first render, where the parent comes first, and says its words in a layout effect, before the paint. A call that says null, or is gone, gives the word back to the one around it. No scope, no screen key: a covered screen is unmounted in this shell, so it has no words left.

## 3. The stage before its chunk
`RouteDef.stage` holds what the route asks for. The navigation sets it in `commit()`, on the line that sets `section`: the table is at its place in the frame of the press, with the light of the section, and the screen arrives in it. From the strongest: **what the screen says while it is open** (`useStage`: an evening, a failure), **its route's `stage`**, **the plain stage** (134).
- **Why not a method on the screen's module:** it is in the chunk, so the table would move once the chunk is there, on the first visit only.
- **A page one level down names its light.** A film's page, a series' and the player have no section in the shell (`navigation.section` is null there: the top line shows the clock alone), so nothing says which one they belong to and they would be lit as Home. Their routes say it: `{ tableTop: 768, light: 'films' }`, `{ tableTop: 660, light: 'series' }`, the player's `light: 'off'`. The section's own screen and those that keep its tab (`/live/c/:catId`) need nothing.
- **The light** falls back from the screen to the route, then to the section; **the lamp doesn't fall back.** It is `full` unless the one who speaks says less, so a lamp turned low by a failure can't stay low by accident. The player's route says `light: 'off'`; its failure therefore names its light.

## 4. The window keeps its picture, and asks once
**One `<img>` loads and is the one shown.** `window-model.ts` holds at most three places: `on`, `coming` (in the page, invisible) and `under` (leaving, for the 150 ms of the fade), and never all three: two pictures at most (05 §2.14). The view draws them keyed by the picture, so the element that loaded as `coming` **becomes** `on`; it isn't drawn a second time, so nothing is asked for a second time, whatever the cache headers say.
1. The words change at once. The picture is asked for when the focus has rested 300 ms and no key repeats; the first picture of a screen that has just opened, or after a wall without a window, is asked for at once, unless a key repeats.
2. The view gives the `<img>` to the image queue (`ImagePipeline.load`), hears that element's own `load`, calls its `decode()`, then tells the model `arrived`. Until then the last picture stands.
3. After 1 s the last picture leaves for the ornament (a plate: the initials), so that the window never shows what the words don't name. The picture may still come and takes its place.
4. The focus moves on: the coming `<img>` leaves the page, which cancels its request. An error, or a URL that failed earlier in the session: the stand-in, no request. An empty URL is no picture: the stand-in too.
5. A picture that is still in the page is never asked for: when the next wall names the one that is leaving (Back within the fade), it stands again at once. It is decoded, and its element, which is kept, would never say `load` a second time.

**Why not `new Image()` first, then a CSS or `src` swap:** the second use is a second request where the provider's answer may not be cached, and a second decode on a TV in any case.
**The shape follows the picture that stands, not the one the words name.** A poster's window is two thirds as wide; it narrows when the poster arrives. The words keep their width whatever the window's shape, so they don't wrap again when a picture comes. The lamp is painted once per table top and **moved** (a transform) behind a narrower window.
UNVERIFIED: `decode()` on the LG's and the CHiQ's Chromium for a `w780` picture under 100 ms.

## 5. The wall in the path of the keys, and Back (J4)
- **One zone,** `<screen's scope>/wall`, in the engine's root column at order −0.25: after the top line (−1) and the notice (−0.5), before the screen (0). Plot, then keys. It forgets its last place, and is entered at the keys, else at the plot (docs/briefs/UI-13b.md §3); with neither, the engine passes over it and Up goes straight to the top line.
- **Inside the screen's scope,** so the snapshot, the memory and the forgetting of a screen cover its wall: Back gives the focus back to More. The zone is the shell's: a screen doesn't aim at it with its own local IDs.
- **Back.** `backClimbs()` is asked after the dialogs and before the navigation: on the TV, in Live TV, Movies or Series, with the focus below the top line, Back goes to the top line; there, it goes on to Home. **Whether the top line has the focus is read at the press from `engine.focused`** (its ID starts with the top line's scope). Nothing is remembered: a flag "Back was pressed once" would need clearing on every arrow, click and screen change, and each one forgotten is a Back that leaves by surprise.
- **Two consequences for the author.** (1) A virtual list consumes Back today when it has scrolled (05 §5.2 row 7b). In those three sections it scrolls its **view** to the top, keeps its place (Down returns there) and does **not** consume. (2) The focus reaches the tab from the program, not from the keys, so the tab isn't "selected on focus" again after 350 ms.
- Nothing focused yet (a screen loading) isn't below the top line: Back goes Home at once.

## 6. How far a word goes
05 §3.6 ends the words at the window; the light begins before it. Under the lamp's heart the measured contrast falls to 1.9, and 05 §7.1 asks for 4.5 on every variant. So each table top has two widths, in the stylesheet beside its lamp, for the worst light that can stand there. The proof measures them from the pixels, in Rubik and in a wider font.

| `--table-top` | Title and sentence (`text-primary`), TV px | Facts (`text-secondary`) |
|---|---|---|
| 270 (one line: title, facts, chips) | 1,078 together | in it |
| 376 | 1,024 | 952 |
| 658 (a failure: its lamp is low or faint) | 1,024 | 928 |
| 660 | 834 | 696 |
| 678, 768 | 664 | 592 |

The plot keeps 05 §4.8's 720: it stands lower than the lamp's heart. The small print under a sentence (Welcome) goes as far as the sentence.
**For the designer:** 05 §2.12's sentence ("never brighter than its third stop") is stricter than the table of §2.2 it refers to: it would leave Home's title 561 px, one short word per line at 112. These widths follow the table's 4.5.

## 7. The words: whose direction, and a title that doesn't fit
**Direction (US-61 AC4; 05 §7.6, §7.8).** `dir="auto"` looks inside an isolate. On our own sentences it is wrong: "‹an Arabic name› ne répond pas" and "2019, ‹an Arabic genre›, noté 7,4" would run from the right. So:

| The line | The screen says | The shell draws |
|---|---|---|
| A sentence of ours, a line of facts, the notice | each part from the provider or the user through `isolate()` | the interface's direction, no `dir` |
| One name and nothing else (a film's title, a category's) | `isolate(name)`, the same rule | the name's own direction (`lineDir`, i18n/bidi.ts), its box at the row's start |
| The plot | the text as it is | `dir="auto"` on the box that cuts it |

The second row isn't a second rule for the screens: the shell sees that the isolate is the whole line. Without it an Arabic title of two lines is set on the wrong side, and a cut one has its ellipsis before its first word (seen in Chromium). The proof has a film and a failure with Arabic names, and checks the directions and where the names stand.

**A title that doesn't fit.** 05 §2.4 goes from `type-wall-1` straight to `type-display`, half its size. "Le Phare de Brumeval ne démarre pas" needs a third line at 112 on the failure's wall, and 56 is half of it, the size of the player's title. Proposed: **wall-1 → wall-2 → display**, the first that holds, then the ellipsis. In a section and on a series' page the title is one line (display: two on a series, 05 §4.9). The shell measures it once, after the words change, by **whole lines**: a glyph's box in Rubik is 1.185 em, taller than these line heights, so `scrollHeight > clientHeight` is true for every title.

## 8. A held OK (J13)
**500 ms, in `packages/focus`.**
- **Why 500:** it is the finger's long press (05 §5.8), so the household learns one gesture. A press lasts 80 to 250 ms; Android's first repeat of a held key comes at 400 or 500 ms, then one every 50, so the shortcut answers on a repeat.
- **Why the engine:** it alone knows the focused node and those around it. `NodeBase` gains `onHold?: OnHold`, beside `onBack` and with the same path (the focused node, then outward, up to the nearest trap), and `LIVE_FIELDS` of `ui/shell/focus` its name. `InputEvent` is a frozen contract and needs nothing: each event already says `heldMs`.
- **Nobody listens: nothing changes,** OK acts on its `down`. Somebody listens: the `down` waits for its release, then both are given, so a click still sees a press, about a tenth of a second later. The pressed look comes at once: it hears the key before the engine does.
- **No timer.** A remote that repeats is heard on a repeat, one that doesn't at its release. Nobody took the hold: `untaken()` says what that same phase does instead, `keep` on a repeat (the release will be a press), `press` at the release, so no OK is lost on a remote that never repeats. The focus moved under the key: nothing happens.
- UNVERIFIED: a WebView on the CHiQ passes a held OK as `down`, repeats and one `up`. A remote that sends pairs of `down` and `up` presses several times, as today.

## 9. UI-13b's first pull request, step by step
One step, one commit, green each time. **A** doesn't depend on the measure: it is logic, or the laptop needs it too, so it can be written now, on a branch on top of this one: what was reviewed here stays what is merged after the measure. **B** is the TV's own drawing: it waits.

| # | Step | Files | Tests | |
|---|---|---|---|---|
| 1 | The route's stage in the navigation: a store beside `section`, set in `commit()` | `shell/navigation.ts` | `navigation.test.ts`: set before the chunk, on Back, on a redirect, on a reload | A |
| 2 | `createStage` in the shell, in the context; the hooks in `shell/index.ts` | `create-shell.ts`, `types.ts` (drop PROPOSED), `index.ts` | `shell.test.tsx`: a screen's words come and go with it; a failed chunk leaves none | A |
| 3 | `onHold` in the engine; `LIVE_FIELDS` | `focus/src/{types,engine,index}.ts`, `shell/focus/focus.tsx`, `packages/focus/DESIGN.md` §6 | `engine.test.ts`: with and without a listener, a trap, a moved focus, no repeats, a hold nobody takes (on a repeat, and at the release); the press feedback stays at once | A |
| 4 | Back climbs: `BackOutcome` gains `top-line`; the lists scroll their view and let Back through in the three sections | `create-shell.ts`, `virtual/virtual-view.tsx` (after `UI-13a`) | `back.test.tsx` per section: deep in a grid, on the wall, in the top line, loading; Down returns; the laptop as today | A |
| 5 | The window: the view of §4 (`stage/window.tsx`), without a frame around it | `stage/window.tsx`, `stage/stage.module.css` | the proof's picture tests, moved: one request, two pictures at most, no gap, Back within the fade; the stand-ins | A |
| 6 | The words: title fitting, sentence, facts, chips, plot, keys, code (`stage/wall.tsx`) | the same two | the proof's boxes, contrasts and Arabic names, moved to the real tokens; an Arabic title of two lines with 05 §7.8's line height and no tracking; a poster grid's facts at the desktop's sizes (at the TV's, beside the laptop's keys, only "201…" is left of them); the wall's keys | A for the laptop; sizes on the TV: B |
| 7 | `SideSheet`: groups, values, tick (b4) | `components/overlays.tsx`, `shell-view.tsx` (a placement `side-end`), their styles | `overlays.test.ts`: Back, the scrim, the focus back on the opener; a list longer than the sheet | A |
| 8 | The top line (b1): one line, the accounts icon and its words, Up and Down; the two lines and their slide go; `useHeaderSlide` does nothing | `header/{header.tsx,header-model.ts,header.module.css,expiry.ts}`, `shell.module.css` | `header.test.tsx`; `header-layout.browser.test.tsx` in French with a long nickname at 1920, 1366, 1280; the sections' names on each light | A for the laptop; B |
| 9 | The frame (b2): wall, lamp's layer, table, `data-top`, `data-light`, `data-lamp`; the plain stage under every screen (b3); `HeaderFrame` ends | `stage/stage-view.tsx`, `shell-view.tsx`, `shell.module.css` | `ui-layout`: 892 TV px under the edge and nothing cut on each screen not redrawn; the lamp left out; `failed` and `loading` on the plain stage | B |
| 10 | The measure (b6): 50 moves on Home while the wall changes, Chromium 79, processor slowed 6 times | `tools/` or `e2e/` helper | P50 ≤ 100 ms; else 05 §3.7's order | B |
| 11 | `proof/` goes; `packages/ui/DESIGN.md` §1 is rewritten; this file loses §9 and PROPOSED | those | `pnpm knip`; the budget lines | A |

Order: 1, 2 → 5, 6 → 8 → 9 → 10 → 11; 3, 4 and 7 stand alone. If the TV's screens go to the system, 6, 8 and 9 keep the laptop's half, 10 goes, and 3 and 4 serve the LG only (its browser stays a TV): they can wait for it. **The second pull request** (b7, b8) takes the accounts' sheet (`useCategoryChoices` under it) and the notice's line.
**The notice's line** stands at y 128 to 192, where a section's title begins: it is drawn on Home's first row (678) only, which is also the only place from which Up reaches it.

## 10. What is in the first download
Everything of §2 but the proof: a stage must stand before the first screen's chunk. Weighed on 2026-12-23 by building each group into the entry (first-download JS 147.0 KB without it, gzip):

| Group | KB |
|---|---|
| Claims, stage store, the six hooks | 0.5 |
| The window's model | 0.7 |
| Back climbs, held OK | 0.3 |
| All together | 1.4 (148.4 in all) |

**That is tight.** The target after `UI-13c` is 148.5 and no view is written yet; the prototype of `UI-12` had stores and views in 1.1 KB, without plot, keys, notice, claims and the window's rules. So, before what docs/briefs/UI-13b.md §8 gives up, in this order:
1. Count what step 8 removes (the two header lines, their slide and their measuring) before adding: weigh after each step.
2. **The window becomes a chunk of its own** (its model and its view, about half of the above), asked for beside the first screen's: the wall, the words, the light and the table stand without it, and the picture is the last thing to come anyway. Nothing in the API changes.
Never in the first download: what a `SideSheet` holds (a chunk opened with it, as `switcher.tsx` today), the QR code.

## 11. What differs from the brief's first text
- Every hook takes **null** ("nothing now"): a hook can't stand behind an `if`.
- `code` is required with `size: 'code'` and impossible without it.
- **`sentence` is also Welcome's first line** (about 75 letters in French: a single line would cut it), and `facts` under a sentence is its small print.
- `veiled` is the wall's: the veil lies over whatever stands, at once, not when the veiled picture arrives.
- `lamp` never falls back (§3); the shell places the chips by the table top; `notice` and `onMore` are as in the brief.
- `UI-13c` doesn't wait for the measure. If it is built first it takes, as they are, `claims.ts`, the hooks `useTitleLine`, `useTableSlot`, `useCategoryChoices`, `useNoticeLine` and their types, and `WindowPicture`; `touchLight` and `<Window>` are its own. On touch the ⋯ of the title's line opens the page's `onMore`, else the category's choices.

## 12. Open
- The widths of §6, the step of §7 and the notice on Home alone (§9) are proposals for the designer: 05 changes with the merge, not before.
- **A page that can't show** (05 §4.14, "Login refused") has no row in 05 §3.2's table. Proposed: 658 with `lamp: 'low'`, as the player's failure; on a full lamp its words would have to stop at 904 TV px.
- On a series' page the chips, the year, the genre and the rating leave no room for the account's name before the lamp (696 TV px). The wall has about 100 TV px of height to spare, with its fullest words: the chips could have a line of their own there too.
- In a long hold the last picture stays beside other titles for as long as the key is held: the 1 s of §4 (point 3) counts from the request, and there is none while a key repeats. 05 §2.14 can be read both ways: a question for the designer.
- UNVERIFIED on every TV: the lamp's repaint when the table goes from 678 to 376; the fade; `decode()`; a held OK.
