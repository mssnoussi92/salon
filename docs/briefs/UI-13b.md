# UI-13b: The TV's stage (top line, wall, table, side sheet)

| | |
|---|---|
| Release / milestone | The new look (07 §6.1), first wave |
| Priority, size | M; L, in two pull requests: the frame (b1 to b6), then the accounts' sheet and the expiry line (b7, b8) |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | FE-2 or FE-3, who builds on it next; the TL also reviews §3 |
| Design PR first? | **yes:** §3's types with tests, no view |
| Brief written by, date | `UI-12` for the orchestrator, 2026-12-22 |
| Status | **Merged: the design pull request (#84)**, which froze the types and stores **for the laptop and for touch**, and the logic that draws nothing (the stores, the window's model, Back in a section, the held OK). **Merged (#160): the laptop's half of the first pull request** (b1, b2, b3, b4 and b5 for the laptop). **Merged (#189): the TV's half of the first pull request** (b1, b2, b3 and b5 for the TV, the held OK, the measure of b6). `UI-21` passes on the owner's TV (2026-12-25, [ADR-0021](../adr/0021-android-app.md) §1.5), so the TV's types are frozen too. **A TV screen says its table's edge itself** (`useStage`), not its route: [`shell/stage/DESIGN.md`](../../packages/ui/src/shell/stage/DESIGN.md) §3. **Merged (#198): the second pull request** (b7, b8). The item is whole. UNVERIFIED on the owner's TV: the frame and the sheet as merged |

## 1. Goal
The TV and the laptop get the frame every screen of the new look stands in (OD-22): one line at the top, a wall that says what the remote is on, a table that holds what one chooses from, and one kind of sheet for the rest. `UI-14`, `UI-17` and `UI-18` start on the first pull request.

## 2. Acceptance criteria (TV and laptop)
- **b1** One top line (05 §3.2, §4.4): mark, five sections, accounts, clock, in French too. A section still opens 350 ms after the focus rests on it. **US-07 AC1** ≤ 4 presses: Up, Up, OK, OK. **The accounts control is an icon alone while All accounts are shown; the name of a chosen account stays beside it at rest;** its words always come while the remote is on it, not whenever the line has the focus (05 §4.4's table); a warning mark sits on it under 6 h. The laptop keeps the words.
- **b2** The wall and its light, the table and the window (05 §2.12 to §2.14, §3.6) from §3's API. Home's light stands at 1060, 340; the words end where 05 §3.6's widths say; a poster stands whole in the window, which keeps its size. The words change in the frame of the focus; the picture 300 ms after it rests; the old one leaves for the ornament 1 s after the words stopped naming its title, **during a long hold too** (so a film's poster stays until its backdrop is there, or for good if that fails); two pictures at most; none asked for while a key repeats. **The light is one layer of its own,** with the levels of `data-lamp` (05 §2.2: below `full` its heart stop takes the hot stop's colour), and can be left out.
- **b3 The plain stage** (`tableTop: 134`) under every screen that no item has redrawn yet: at least 892 TV px of height, nothing cut on any of them.
- **b4** `SideSheet` with groups, values and a **tick** on the option in use (the dot is for an open section only, 05 §2.3); it replaces the popover on TV. Back closes it; the focus comes back to its opener.
- **b5** Back in a section: the top of the page with the top line focused, then Home (J4, 05 §5.2 row 7). A held OK (J13) is one event from `packages/focus` that a screen can listen to; after 500 ms (`onHold`, the design pull request).
- **b6 US-11 AC5** "Focus moves within 100 ms (P50)", on Chromium 79 with the processor slowed 6 times, over 50 moves on Home while the wall changes. If it fails: 05 §3.7 says what gets lighter, in which order.
- **b7 The accounts' side sheet** (05 §4.4): the chooser as today (rows, marks, first focus, US-69 AC1, AC4, AC9), its form changed, with a tick on the view shown; under it (J3) the group a section gives through `useCategoryChoices`, headed by the open category. Nothing given: no group.
- **b8 The expiry line** (05 §4.5 item 4): the banner's words, conditions and actions (US-09 AC4 with its 1 h mark, US-07 AC3) as one line at y 128 on Home's first row, the most urgent only ([picture](../design/tv-home-expiring.webp)); OK or a tap opens its sheet. "Update available" takes the same place after it. It moves nothing under it.

## 3. Contracts and types
Consumed as is: `RouteDef.section`, `HeaderModel`, `FocusScope`, `VirtualList`/`VirtualGrid`, `ImagePipeline`, `I18n`. **Proposed in the design pull request,** frozen at its merge as the status line says, because three agents build on it. The types with their comments are [`shell/stage/types.ts`](../../packages/ui/src/shell/stage/types.ts); why each is so, `DESIGN.md` beside it. **A page one level down (a film, a series, the player) names its light once, in its route's `touchLight`,** for every device: it has no section. In short (every hook takes `null` for "nothing now"):

```ts
/** On RouteDef, so the stage stands before the chunk is there. Absent: the plain stage. */
readonly stage?: StageSpec;
export interface StageSpec {
  readonly tableTop: 134 | 270 | 376 | 658 | 660 | 678 | 716 | 744 | 768; // TV px, 05 §3.2
  readonly light?: 'home' | 'live' | 'films' | 'series' | 'off';           // default: the route's, its touchLight's, its section's
  readonly lamp?: 'full' | 'low' | 'faint';                                // default: full, never inherited
}
/** A screen changes its stage while it is open (Home's evening, a failure). */
export function useStage(spec: StageSpec | null): void;

export type WindowPicture = { readonly veiled?: boolean } & ( // veiled: a failure
  | { readonly kind: 'backdrop' | 'poster'; readonly url: string; readonly seed: string }
  | { readonly kind: 'plate'; readonly url?: string; readonly name: string }
  | { readonly kind: 'ornament'; readonly seed: string }
  | { readonly kind: 'mark'; readonly lit: boolean }
  | { readonly kind: 'icon'; readonly icon: IconName }                                      // no network
  | { readonly kind: 'qr'; readonly code: ComponentChildren; readonly label: string });     // S04
/** What the wall says now, on TV and desktop. Every part of a line that comes from the provider or the user
 *  goes through isolate(); the plot comes as it is (US-61 AC4). The shell draws it and keeps the last picture until the
 *  next is decoded. On touch it does nothing: a screen puts `<Window>` (UI-13c) and its words in its own page. */
export function useWall(says: {
  readonly title: string;
  readonly size: 1 | 2 | 'code';               // type-wall-1, type-wall-2; 'code': the title small, `code` large
  readonly code?: string;                      // with size 'code', always; S04, two groups of three
  readonly sentence?: string;                  // a failure's words, Welcome's first line: they wrap, three lines, never cut
  readonly facts?: string | readonly string[]; // single lines, cut with an ellipsis; two on a series; under a sentence: small print
  readonly chips?: ComponentChildren;          // language chips, then the badge
  readonly plot?: { readonly text: string; readonly lines: 2 | 3; readonly onOpen: () => void }; // one stop
  readonly progress?: { readonly at: number; readonly words?: string }; // the thread over the keys, 0 to 1, on the laptop's Home and film page;
                                               // words beside it: "52 min left, ends at 22:06" on a film, left out on Home
  readonly keys?: ComponentChildren;           // the wall's own keys: a series' Favourite and More; on the laptop
                                               // Resume and ⋯ on Home, a film's, and From, Sort and ⋯ at the end of the line
  readonly window?: WindowPicture;
} | null): void;
/** The wall's focusable parts form one zone between the top line and the table: Up from the table's first
 *  row enters it at the keys, else the plot, else the top line. */

/** The accounts' sheet, second group (J3), and on touch the rows of the title line's ⋯. */
export function useCategoryChoices(group: { readonly heading: string; readonly note?: string; // note: "1,240 films"
  readonly rows: readonly ChoiceRow[] } | null): void;
export interface ChoiceRow { readonly id: string; readonly label: string; readonly value?: string;
  readonly options?: readonly { id: string; label: string; chosen: boolean }[]; readonly onChoose: (id?: string) => void }
/** One line at y 128 (under the title on touch): expiry first, then an update. Filled by b8 only. */
export function useNoticeLine(line: { readonly icon: IconName; readonly text: string; readonly onOpen: () => void } | null): void;

/** Touch, drawn by UI-13c (#96); elsewhere these two do nothing. The shell adds the accounts button to the title's line. */
export function useTitleLine(line: { readonly title: string; readonly onMore?: () => void } | null): void;
export function useTableSlot(slot: { readonly main?: SlotKey; readonly others?: ComponentChildren } | null): void;
export interface SlotKey { readonly id: string; readonly label: string; readonly note?: string;
  readonly progress?: number; readonly icon?: IconName; readonly onPress: () => void }
```

**Proof that the API is large enough:** done in the design pull request (`shell/stage/proof/`, tests only): the walls of [Home](../design/tv-home.webp), [Live TV](../design/tv-live.webp), [a film](../design/tv-film.webp), a series with its plot, [Receive](../design/tv-receive.webp), [Welcome](../design/tv-welcome.webp) and [a failure](../design/tv-failure-film.webp) whose sentence names three accounts in French, at each level of the lamp; and the laptop's Home and film page, begun, which needed `progress`. **Settled there:** a held OK takes **500 ms** and is `onHold` on the focus node; Back reads the top line's focus from the engine at the press; how far a word goes before the lamp's light (§6 there).

## 4. Doc sections that apply
05 §2.12 to §2.16, §3.2, §3.3, §3.6, §3.7 (its order of what gets lighter, its five rules), §4.4 "The look", §4.5 item 4, §5.2 to §5.6, §8.2; rewrite `packages/ui/DESIGN.md` §1.

## 5. Files and lane
- **May write:** `packages/ui/src/{styles,components,virtual,shell}/**`, `packages/focus/**`, `packages/ui/DESIGN.md`, the `e2e/` helpers. **Lent by L6 for b7 and b8, by name:** `features/accounts/{switcher.tsx,chooser.ts,switcher-model.ts,expiry-banner.tsx,expiry-banner-model.ts}`, their tests, and their words and styles in that folder's `messages.{en,fr}.ts` and `accounts.module.css`.
- **Must not touch:** the rest of `features/**`, but for a line that no longer compiles.
- **Deletes in the same pull request:** the two header lines and their slide, the TV popover, the banner's boxes; `useHeaderSlide` does nothing from here on, and `UI-14`, `UI-15` and `UI-17` each drop their call.

## 6. Dependencies
`UI-13a` and `UI-21` (merged; measured on the TV). `CORE-11e` isn't needed: without a backdrop the window shows the poster.

## 7. Test plan
- **Unit:** the stores of `StageSpec`, wall, choices and notice.
- **Component:** b7 by keys (Up, Up, OK, OK; a group given, none, and one that leaves while the sheet is open); b5 on each section; the chooser's and the banner's existing tests, their selectors changed and nothing else.
- **Browser mode** (`ui-layout`): a title that steps down, 112 → 84 → 56 (05 §2.4); the top line in French with a long nickname at 1920, 1366, 1280; the plain stage on each screen not redrawn yet; the wall with two lines of title, two of facts, chips, plot and keys at once.
- **Chromium 79:** b6's timing; the light's layer at its three levels.
- **Device checks** (owner, staging): steps in the light on a TV panel; reading from 3 m.

## 8. Budgets
**On `main` on 2026-12-26 (after #237):** first download 147.7 KB of 150, entry styles 8.2 of 15, all styles 63.1 of 70 (`CHORE-BUDGET-3`), the TV's frame 7.1 and the accounts' sheet 16.4 of 60. What follows is the plan as it was written.

First-download JS is at **145.2 KB** (2026-12-24, limit 150, `US-37` needs part of the rest). The design pull request adds nothing to it. **The laptop's half: 0.5 KB at most,** because its frame and the window are chunks of their own, loaded as touch's is, so a TV and a phone never load them (DESIGN.md §10). Back climbs and the held OK (0.3) come with their first caller. When only the TV draws today's header, it becomes a chunk too and gives back 4.2 KB. Still too much: the item stops and asks; the limit isn't moved. Entry styles ≤ 15 (10.1), all styles ≤ 45 (42.0; ≤ 50 while the TV has its old and new ones at once, `UI-21`). TV: ≤ 1,500 elements; the wall adds 16 at most.

## 9. Privacy and safety notes
No `style` attribute in HTML (values through the CSSOM or classes). The window asks for pictures through the image queue only. One stream (rule 4): no video ever plays in the window.

## 10. Out of scope
Any screen's content or order; what the screens put in b7's group (`UI-15`, `UI-17`); the touch side (`UI-13c`); J1, J2, J5 to J12, J14 to J18; Search.

## 11. Open points
The light, the window, the halo and the slide change no result on the owner's TV (`UI-21`, 2026-12-25: 1 ms at P50 and 4 to 11 at P90, over a video). UNVERIFIED: the same on the LG, and Home's evening grid on either.

## Found since this brief was written (2026-12-23)
- The accounts' sheet on a phone held sideways has two scrolling areas, one inside the other: make it one (seen on staging, 882 x 344): done with b7, one list.
- `UI-13c` was merged first (#96), and its `touchLight` is a step of the default light already. The step above it, the route's own `stage`, comes with the laptop's pull request (`UI-13c` §3; DESIGN.md §3, §9).
- The laptop's places of the light in 05 §2.12 were for a page 1440 wide, not 1280: corrected with the laptop's pull request, which wrote its measures in §3.6.
- **Back in a section on the laptop** (b5) goes Home at once, as 05 §5.2 row 7b and `back-climbs.ts` say: "the top of the page with the top line focused, then Home" is the TV's.
- **The household has 22 accounts** (b7): the list scrolls and the category's group stays under it, one press to the right of any row (05 §4.4).
- **The TV's Home stood on the plain stage until `UI-14`'s TV half** (#204, merged), with its line on the table at y 156; it is at y 128 since the route has its wall.
