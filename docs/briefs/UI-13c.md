# UI-13c: The touch stage (the table at the foot, the title's line)

| | |
|---|---|
| Release / milestone | The new look (07 §6.1), first wave |
| Priority, size | M; M |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | FE-2, who puts Home's slot in it next |
| Design PR first? | no: the calls (`useTitleLine`, `useTableSlot`, `SlotKey`) are in `UI-13b`'s design pull request |
| Brief written by, date | `UI-12` for the orchestrator, 2026-12-22 |
| Status | In review (PR #96). It draws nothing on a TV, so it didn't wait for the TV's measure; it freezes only the touch side of four calls, `WindowPicture` and `touchLight` (§3) |

## 1. Goal
The phone and the Fold get their half of the new look: a table fixed under the thumb with the tabs and what one does most, and one line at the top with the title and the accounts. The Fold is the first device the owner tests.

## 2. Acceptance criteria
- **c1** Phone and Fold: the table fixed at the foot, its slot and its four tabs (words 13/16, 400 at rest and 600 when open; the page's margins 16 under 400 px wide and 20 from there, 05 §2.4, §2.5); phone sideways: the table on its side (05 §2.13, §3.1, §3.5). An empty slot takes no height. The page's last item can always be scrolled clear of it.
- **c2** The insets hold (status bar, camera hole, gesture bar), in both orientations and while folding; no raw `100vh` left in `shell` and `components`.
- **c3 The title's line** (05 §4.4): on Home, Live TV, Movies and Series the round accounts button at its end, before ⋯ where the screen gives one; a pill with the name, 148 px at most, when one account is chosen, and the title gives way; its mark under 7 days, and its accessible name that says how long. Its sheet ends with **Settings**, and ⚙ is gone from the header (J16). Until a screen calls `useTitleLine`, the line shows the section's name, or the page's title where today's header has one.
- **c4** `Sheet` has the table's matter; **every bottom sheet has ✕ in sight at the end of its title,** and a drag down, Back and a tap outside still close it; no handle is drawn. A **dialog** on the phone stands at the foot like one and has no ✕: its keys are its answers (05 §2.16), so both stay on the screen whatever its words, held sideways too. **All targets ≥ 48 px,** 8 apart: ⋯, chips and the star too, which keep their look (05 §3.3).
- **c5** Every screen not redrawn yet works as before between the title's line and the table, in both languages: nothing cut, nothing under the table.
- **c6 The light and the window on touch** (05 §2.12, §2.14). The shell paints the lamp's light on the phone and the Fold: one layer of its own, at the place 05 §2.12's table gives for the route's `touchLight` (§3), in its colours, its heart stop in the hot stop's colour below `full` (05 §2.2). **A route that names no `touchLight` has no light:** its screen isn't redrawn yet, no table covers today's lists, and their words would stand in it; the ground is the wall's gradient alone. Each of `UI-14` to `UI-19` names it with its own screen. **In the player there is no light while something plays; when nothing plays (a failure, the end of a film, playback stopped) the wall is back and so is the light, `low` or `faint`:** `UI-18` turns it on. `<Window>` is built here, in 05 §2.14's sizes, with every kind of `WindowPicture` (`UI-13b` §3); no screen uses it yet.

## 3. Contracts and types
From `UI-13b`'s design pull request, whose view this item writes: `useTitleLine({ title, onMore? })`, `useTableSlot({ main?, others? } | null)`, `SlotKey { id, label, note?, progress?, icon?, onPress }`, and on touch `useCategoryChoices` (the rows of ⋯, its `note` at the sheet's head) and `useNoticeLine` (under the title). On TV and desktop the first two do nothing. If that pull request isn't merged yet (it waits for `AND-00`), this item brings these four calls and the types `WindowPicture`, `StageLight` and `StageLamp` itself, as they were reviewed there; of `touchLight`'s words, `player` then waits for `useStage`, which `UI-18` needs anyway.

This item's own:
```ts
/** On RouteDef, beside `stage` and apart from it, so that it freezes nothing of the TV's: which line of
 *  05 §2.12's table the screen stands on. Absent: not redrawn on touch yet, no light. */
readonly touchLight?: TouchLight;

/** `home`, `section`: the place; the colours are the section's, Home's without one.
 *  `films`, `series`: a page one level down, its place and its colours in one word, `StageLight`'s.
 *  `player`: no light, until the screen says that nothing plays (`useStage`: its `light` and `lamp`). */
export type TouchLight = 'home' | 'section' | 'player' | Extract<StageLight, 'films' | 'series'>;

/** The arch window on touch, in the screen's own page: the picture, the veil, the words at its foot.
 *  It gives itself the size of 05 §2.14's table. `failure` is the Fold's only (05 §4.14). On a phone
 *  held sideways it draws nothing, its words included. `WindowPicture` is `UI-13b`'s. */
export function Window(props: { readonly picture: WindowPicture;
  readonly size: 'home' | 'film' | 'series' | 'failure';
  readonly children?: ComponentChildren }): JSX.Element | null;
```
- **A route names its light once.** The words are `StageLight`'s, so a film's route says `touchLight: 'films'` and its `stage` no `light`: the stage's default (`UI-13b` §3) becomes, from the strongest, the screen's, the route's `stage.light` (the player's `off`), its `touchLight` when that is a colour, its section's, Home's. Whichever of #84 and this item is merged second adds that step.
- **The window's height is a `calc` of its width** (05 §2.14's proportion between 344 and 480 px); `aspect-ratio` is younger than our engine floor.

## 4. Doc sections that apply
05 §2.11 to §2.14, §2.16, §3.1, §3.3, §3.5, §3.6 (the touch columns), §3.7 rule 4, §4.4 "The look", §5.8. Pictures: [`phone-home`](../design/phone-home.webp), [`phone-films`](../design/phone-films.webp), [`phone-film`](../design/phone-film.webp), [`fold-home`](../design/fold-home.webp), [`phone-series`](../design/phone-series.webp), [`fold-series`](../design/fold-series.webp), [`phone-channel-sheet`](../design/phone-channel-sheet.webp) (a sheet), [`phone-home-expiry-days`](../design/phone-home-expiry-days.webp) (the button's mark), [`phone-home-expiry-hours`](../design/phone-home-expiry-hours.webp) (the line).

## 5. Files and lane
- **May write:** `packages/ui/src/{styles,components,shell}/**`, `packages/ui/DESIGN.md`, `apps/web/index.html` (`viewport-fit`, if it lacks), the `e2e/` helpers.
- **Must not touch:** `features/**`, but for a line that no longer compiles; `features/accounts/switcher.tsx` for the Settings row, agreed with `UI-13b`'s second pull request.
- **Deletes in the same pull request:** the tab bar and the side rails, the touch header with the time left and ⚙.

## 6. Dependencies
`UI-13a` merged, `UI-13b`'s design pull request. `UI-14` puts Home's **Resume** in the slot; until then it is empty.

## 7. Test plan
- **Component:** the slot appears, changes and goes without the page jumping; the accounts' sheet and its Settings row; Back closes a sheet before it leaves the screen.
- **Browser mode:** the title's line with a long title and a long nickname at 360; the table at 360, 412, 884 and 915 × 412; the last item of a long page clear of the table; a change of size while a sheet is open (folding).
- **c6,** at 412, 884 and 915 × 412: with every route as it is, no light layer; with a test's route for each word of `touchLight`, the light at its place and in its colours, gone again on a route without it; with `player`, none while something plays, and at its place, `low` then `faint`, once the screen says that nothing does. In each of the four colours the title and the first row keep 4.5:1 up to 05 §2.12's limits, and the icons 3:1. `<Window>` at 344, 360, 412, 480 and 884 has 05 §2.14's box, and none at 915 × 412; with each kind of picture and with two lines of title (one that has no room beside its ⋯ goes to `type-display`, 28/34) the words keep 4.5:1 over a white picture.
- **Device checks** (owner, staging): the Fold folded, open and turned; the phone's gesture bar; one-handed reach.

## 8. Budgets
The first download is at **147.7 KB** gzip today, and its limit of 150 doesn't move (07 §6.1). The stage's stores (#84) make it **149.1** before any view is drawn. So, in this order:
1. what §5 deletes comes out first: the tab bar, the side rails, the old touch header;
2. **`<Window>` is a chunk of its own from the start:** what the entry has of it is its place, at its size, and the import; a screen draws its words without waiting for it;
3. then the table, the title's line and the light.

After this item: scripts ≤ 148.5 KB, all styles ≤ 40 KB (45 is the limit). Still over: the item stops and asks, as `UI-13b` §8 says. ≤ 1,500 elements.

## 9. Privacy and safety notes
None beyond the rules: no `style` attribute in HTML, no account's name in a route.

## 10. Out of scope
What the screens put in the slot; the player's touch layout (`UI-18`); the gestures of 05 §5.8.

## 11. Open points
UNVERIFIED: the insets in Chrome on the Fold with the cover screen and the inner one; the Android app's (05 §3.7) come with it.
