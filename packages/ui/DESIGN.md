# `packages/ui`: design notes

The notes a feature needs about the shell that aren't in a type's comment. Component kit: the
kit's own files. Virtualiser: [`src/virtual/DESIGN.md`](src/virtual/DESIGN.md). Focus engine:
[`packages/focus/DESIGN.md`](../focus/DESIGN.md).

## 1. The frame: one stage, drawn for each device (UI-07, UI-13b)
Every top-level screen shares one line at the top (05 UX-5, §3.2, §4.4, §5.4; 03 §3.6). It is the
shell's, not a feature's. **The TV** and **the laptop** have the stage (`src/shell/stage/`, drawn by
`src/shell/tv/` and `src/shell/desktop/`); **touch** has the title's line and the table (§5). Each is a
chunk of its own, loaded with the first screen's (`src/shell/around.ts`).

**The laptop's stage** (05 §2.12 to §2.14, §3.6; why it is so: [`shell/stage/DESIGN.md`](src/shell/stage/DESIGN.md)):
- **What a screen does:** its route names the kind of screen (`RouteDef.stage`), and the screen says its
  words with `useWall(…)`. A screen that does neither gets the plain stage: the line, then its page on
  the table. Nothing else: a screen draws no background, no title over the table and no light.
- **The screen is the table:** `<main>` has the table's matter, its two round corners and its lit edge,
  and starts at the table's edge. `--screen-block-size` is what is left of the window under it. A page
  that has no header on a TV writes `var(--page-block-size, 100vh)`: the same room, which only this
  stage sets. The document scrolls; the line stays, with the wall behind it.
- **The keys and the page:** the engine never scrolls. A list has its own reveal; a page of controls
  gives its zone `reveal={pageReveal}` (`shell/page-reveal.ts`). The wall's keys and the line bring the
  page back to its top, and a new screen starts there.
- **The line:** the mark, the sections in words, the accounts with their words (the nickname is cut first),
  the clock. One line at every width: under 960 px the accounts are their icon, under 800 the sections
  too. One level down the clock alone.
- **The chunk:** `desktop/entry.ts` asks for it on a laptop only, with the first screen's; the window's
  view is another (`stage/window.tsx`), which nothing waits for.
- **One more choice:** the kit's `SideSheet` (groups, values, a tick), from the inline-end edge, or beside
  its key when it has six lines at most. On touch it is the kit's `Sheet`.

**The TV's stage** (05 §2.12 to §2.14, §3.2, §3.6):
- **What a screen does** is the laptop's: `RouteDef.stage` and `useWall(…)`. A screen that does neither
  stands on the plain stage, 892 TV px of height at least under the table's edge at 134.
- **The screen is on the table:** `<main>` is a box under the table's edge, whose end is the TV's.
  `--table-top` is the edge, `--screen-block-size` (`--page-block-size`) the room under it for a page
  that still pads its own top by `--page-margin-block`. Never `100vh`: it is cut at the foot.
- **What stands still is one layer** (the wall, the lamp's light, the table); the words over the wall and
  the window are small layers of their own. A move of the focus repaints neither: put nothing that
  changes with the focus in the still layer.
- **The line stays** while a page or a list moves. The accounts are an icon, with their words while the
  remote is on it; one account chosen of several keeps its name.
- **Back climbs** (05 §5.2 row 7): in Live TV, Movies and Series, from under the line to the line, then
  Home. The shell does it (`stage/back-climbs.ts`): a screen there must not consume Back for its top.
- **A held OK:** `onHold` on a focus node (`packages/focus/DESIGN.md` §6), a shortcut only.

**The line's parts, on both:**

- **The accounts control** opens the switcher: a side sheet on the TV, a popover or a side sheet on the laptop (by its length), a sheet on touch. On every device it closes
  as Back does on a click or tap outside it (its scrim), the focus back on its key; a sheet closes the
  same way, or with ✕ or a drag down. A press on any scrim leaves the focus in the dialog.
- **The tabs:** Home, Live TV, Movies, Series and Settings (`TOP_SECTIONS` in `sections.ts`). A tab is selected **on focus**, 350 ms after the focus lands
  on it, so a fast walk across them loads nothing; the focus stays on the tab, and the next arrow
  still moves across the tabs. OK, Down, a click or a tap selects at once and moves into the
  content.
- **The layouts** (UI-06a; `src/shell/touch-layout.ts`): the mode picks the family, the window's
  size the layout inside it.
  - The TV and the laptop: the stage, above.
  - Touch: the title's line and the table instead, §5.
  - A screen picks its own touch layout with `useTouchLayout(mode)` (`'phone' | 'landscape' |
    'tablet'`, `null` off touch; the header's queries), UI-06b: browse's grid has 3 columns on
    the phone, at least 140 px each on a tablet, 112 on its side; the category Select shows its
    value alone on the phone (`labelHidden`, its name still "Category: …"); Accounts' Add is one
    word. Page tops wrap a long title under ‹ Back under 600 px; ‹ Back (a ghost with the back
    arrow) puts its arrow on the content edge on touch.
- **Where it shows:** above any screen whose route names a `section`. Welcome, detail pages, the
  player and the forms name none: the clock alone on the TV and the laptop.
- **The Staging tag** (FND-07, on the `:8080` origins): a small tab at the top in the middle, inside the band above every screen's
  first control, clicks going through it (CHORE-UI-8: in the top end corner it sat on the
  player's Full screen and crowded ‹ Back). It hangs from the edge on the phone and the desktop,
  16 px high; on TV it sits 16 TV px down, out of the strip a TV that crops its edges would hide,
  24 TV px high (16 to 40 of the safe area's 54). It uses the label tokens, a badge's least
  type (05 §2.4: 13 px semibold, 20 TV px on TV), in sentence case.
- **The nickname** never shows the whole host (05 P8): the root's default nickname
  is the partly hidden host and the date, "pro••• 2026-12-12", and the header's view hides the
  host in an older one (`apps/web/src/session.ts`, CHORE-UI-8).
- **Menus on touch:** every menu and picker is the kit's `Sheet` (✕ at the end of its title, a
  drag down by the title, Back, a tap on its scrim; no handle): `OptionsMenu` with
  `sheet={{ onClose }}`, the account menu, the category sheets. On the Fold and on a phone held
  sideways it comes from the inline-end edge, and a drag doesn't move it. A sheet's first focus is its `defaultChild` (the chosen option),
  never the ✕ above it.
- **A screen's own layout:** `useMediaQuery(query, fallback)` follows a query (a resize, a
  rotation, the Fold opening); `TABLET_QUERY` is the touch tablet's.
- **Two or more saved accounts** (US-69; ADR-0020 §9; `HeaderAccount.several`, null with one): the
  control names the view, "All accounts" or the nickname. Under All accounts its mark is the
  account's that expires soonest, named for a screen reader and in Home's line.
- **Focus:** the header is its own `FocusScope` (`header`, order -1), above the screen's. Up from
  the screen's first line reaches the tabs; Back from a screen never lands on a tab, because the
  navigation saves the leaving screen's own scope.
- The root turns it on with `createShell({ header: { account, welcome } })`. A test's shell
  without `header` has none, and every screen then fills the viewport as before.

## 2. How a feature plugs into a tab
1. **Take the section's path.** Register the section's own route in the feature's `routes`,
   top-level and with its `section`:

   ```ts
   export const liveFeature: FeatureModule = {
     id: 'live',
     routes: [
       { pattern: '/live', topLevel: true, section: 'live', load: () => import('./live-screen.tsx').then((m) => m.liveScreen()) },
       { pattern: '/live/c/:catId', section: 'live', load: () => import('./channels.tsx').then((m) => m.channelsScreen()) },
     ],
   };
   ```

   The section's path is fixed (`sectionDef(id).path`: `/home`, `/live`, `/movies`, `/series`,
   `/settings`). A section whose path no feature registered opens the shell's "coming soon"
   screen (`coming-soon.tsx`, a lazy chunk): the tab always leads somewhere, never a dead end
   (05 P6). Registering the path replaces it; nothing else changes in the shell.
2. **Name the section on the screens inside it that keep the header** (a category's list,
   `/live/c/:catId`, 05 §4.6–§4.7): the header stays, with the tab selected. A detail page or the
   player names none.
3. **Lay out under the line.** Pad the top by `--page-margin-block` as on any screen: the
   shell already puts the screen below the line. A box that fills the viewport (a list's
   scroller) takes `block-size: var(--screen-block-size, 100vh)`, never `100vh`: that is the
   viewport less what stands over the screen.
4. **Don't take the focus from a tab.** A screen opened by a tab's focus shows with
   `navigate(path, { keepFocus: true })`: it gets only its focus memory, and the focus enters it
   on OK, Down or a click. Nothing to do in the feature; its entry rule (`defaultChild`) is used
   when the focus comes down.
5. **Remove what it replaces.** When a feature takes a tab the skeleton holds (`/home`, `/live`,
   `/movies` and their `/c/:catId`), it removes the skeleton's route and screen in the same PR,
   so no path is registered twice (the route table refuses a route defined twice, at start).
   `/series` and `/settings` are the shell's "coming soon" until a feature registers them
   (`/settings` with UI-08): nothing to remove.

The composition root still adds a feature in one line (`apps/web/src/app.ts`, 03 §3.4.9).

## 3. Several saved accounts (US-69; ADR-0020 §9, §12)
- **The view** is All accounts or the account in use alone (CORE-19e's `AccountsView`, wired by
  `apps/web/src/several-accounts.ts`; its setting is read before the shell mounts). The chooser is
  the account switcher (`features/accounts/switcher.tsx`) while two or more accounts are saved.
- **When the view changes** without another account, `navigation.reopen()` opens the current
  section again as on a first visit, and every focus memory goes. A feature that remembers its
  screen between visits (a category, a place in the list) drops it in its route's `forget`.
- **A page of another account:** a film, a series or the player's route may name one with
  `?acc=‹AccountId›`, never a nickname or a host. Write it with `accountPath()` (the openers and
  the play launcher do, from the `account` they are given). Declare the page with
  `accountScreen()`: its model gets that account's catalogue, and `useAccountName()` the nickname
  for its meta line (null with one saved account), and `ctx.services.library` is that account's
  server's: ☆, the resume point and the watched marks read and write there (US-69b).
  `ctx.services.languages` is that server's content-language choices.
- **What a screen shows, in the address:** Movies and Series open at `/movies` and move from one
  category to another, and from one account to another, without navigating. `navigation.locate(path)`
  writes what is shown (`accountPath()` again) in the address bar for the top screen; `null` gives
  its route's own back. The stack, the screen and `navigation.path` stay (US-69c).
- **What the accounts have together** (`ctx.services.across`, US-69b): the library across the
  accounts (Home's rows; `library.of(libraryKey)` for one server's), grouped Live TV's lists, and
  the film and series rails, in one lazy chunk of the root's (`apps/web/src/grouped-live-parts.ts`).
  A screen that shows them wraps its route's `load` in `acrossAccounts()` (`account-routes.ts`):
  the route waits for them beside its chunk, and the model reads `across?.loaded()` at once, with
  `ctx.accounts?.together` for whether to show them. Null with one saved account, where nothing
  loads, and when the chunk didn't load: the screen is then the account in use's. Home is the
  example (`features/home/sources.ts`): one source of rows per view, swapped in place under the
  focus.
- **A card or a row that names its account** takes `from` (the end of its accessible name) and
  `account` (a line under its title, only when another account's card has the same title) from the
  kit's `PosterCard` and `ChannelTile`; the nicknames come from `useNicknames()`
  (`shell/nicknames.ts`).
- **An account that is gone:** the navigation asks `accountRedirect()` before it shows a route, on
  Back too, and opens Home. A category of another account opens its section while one account is
  shown alone.

## 4. The look (UI-13a; 05 §2)
What a screen gets without asking, and the few rules that keep it so:

- **Colours are roles.** A screen names a token by what it paints (`--color-text-secondary`,
  `--color-bg-surface-1`, `--matter-table`), never a value. All values are plain literals in one
  file, `src/styles/tokens.css`; the wall's gradient is on `body`. `--wall-light` and `data-lamp`
  hold the lamp's light, which touch paints (§5) and the laptop and the TV don't yet (`UI-13b`).
- **The focus** is two classes from `FOCUS_RING_CLASSES`: `ring` + `scale` for a picture, `ring` +
  `fill` for a control of words. On TV the fill redefines every mark token to ink on the control, so
  a dot, a thread, a star or a chip inside needs no rule of its own, and one with a colour of its
  own is a bug (`focus-fill.browser.test.tsx` measures it). A container that clips keeps 24 TV px
  around its items; the virtual lists already do (`virtual/DESIGN.md` §3).
- **Each costly effect on TV is behind one token:** the halo `--focus-halo`, the scale
  `--focus-scale`, the matters `--matter-*`. A lighter look (05 §3.7) sets them to `none` or `1` in
  one place.
- **Icons:** `<Icon lit>` for what is on, never to decorate; the sprite holds the icons the app uses
  and no gradient (Chromium 79 paints none from an external file). A new one follows 05 §2.10's
  rules, which `icons.test.tsx` checks; the drawings not used yet are in
  `docs/design/icons/sprite.svg`.
- **The font:** two files in `src/styles/fonts/`, made by `tools/fonts/build-font.py` (its version,
  hash and characters are written in it); nothing else makes or edits them. `apps/web/index.html`
  preloads the Latin one; the browser asks for the Arabic one with the first Arabic letter. A new
  character in a message must be in the script's list (`tools/build-font.test.ts` compares it with
  `fonts.css`), or the system's font draws it.
- **New pieces**, each independent of the wall and the shell: `Thread` (what is begun; it replaced
  `ProgressBar`), `EndsAt` (the hour something ends, new each minute, nothing for an unknown
  length), `Plate` (a channel's logo or initials), `Ornament` (a film or a series without a picture:
  two neighbours that draw the same are told apart by `next`, which their row or grid sets after
  comparing `ornamentOf`; no screen sets it yet). `EndsAt` and `Mark` wait for their screens.

## 5. The touch stage (UI-13c; 05 §2.12 to §2.14, §3.6, §4.4)
What stands around a screen on the phone and the Fold: `src/shell/touch/`, drawn by the shell. The
calls a screen makes, and their types, are `src/shell/stage/`'s, frozen for touch and for the laptop
with `UI-13b`'s design and provisional for the TV (its `DESIGN.md`); on TV and on the desktop they do
nothing yet.

- **What a screen says** (`stage/use-stage.ts`), each as long as it is mounted, the last one said wins:
  `useTitleLine({ title, onMore? })`, the title and ⋯; `useCategoryChoices`, ⋯ that opens a sheet of
  rows; `useNoticeLine`, a line under the title; `useTableSlot({ main?, others? })`, what one does most;
  `useStage`, the player's light when nothing plays. Say nothing and the line has the section's name;
  a page without a `section` has no line until it says a title, and keeps its own ‹ Back.
- **The table's room** is measured and written on the frame (`--nav-block-end-size`, or
  `--nav-inline-start-size` when it stands on its side), so a slot that comes or goes never covers the
  page's end. `--header-block-size` is the title's line's. `--screen-block-size` counts both.
- **In the slot** the shell draws the main key; `others` is the screen's own, and isn't drawn when the
  table stands on its side, where 72 px hold the one key. Everything in it is on the page too.
- **The light** needs a place: `touchLight` on the route. A route without one has none, and its words
  can stand anywhere; a route with one keeps 05 §2.12's limits for words on the wall. The title's line
  keeps them itself, and repeats the wall and the light as its ground, so that what scrolls under it
  disappears without a box showing.
- **`Window`** gives itself its size (05 §2.14) and draws its words at once; its picture is a chunk. It
  draws nothing on a phone held sideways, its words included: the screen says them another way there.
- **Keys and the focus:** the order is the top line, the notice's line, the screen, the table. Up from the line
  goes round to the tabs, which stand at the other end of a long page.
- **Weight:** the first download has `entry.ts` and `tabs.ts` alone. The views come in one chunk, which
  a screen's loading waits for on touch (`navigation.ts`, `around`), so the first paint has them;
  `Window`'s picture and the choices' sheet are chunks of their own. Import nothing else of `touch/`
  from a file the first download holds, and nothing of `entry.ts` from the chunk it loads.

## 6. Open points
- The selected tab's bold label widens it by a few pixels, so its neighbours move slightly.
- The TV's frame is UNVERIFIED on the LG (owner's test, OD-08); its still layer, its light and its window
  were measured on the CHiQ under the lists (`docs/qa/and-00-results.md` §6).
- The touch layouts are checked in Chromium from 344 × 882 to 1104 × 884 and on their side
  (`touch-layout.browser.test.tsx`): UNVERIFIED on the Fold 4 (its insets on both screens, while
  folding), the iPhone (its insets, US-17) and the S20.
- On the Fold's Home the English greetings are long enough to pass over the lamp: 3.8:1 at the lowest,
  under 05 §2.12's 4.5 (the French ones stop before it). `UI-14` lights that page and settles it.
- Long press has nothing to open yet: the ⋯ menus it would open come with US-40 and US-48.
