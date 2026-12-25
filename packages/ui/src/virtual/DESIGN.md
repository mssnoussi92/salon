# `packages/ui/src/virtual`: VirtualGrid and VirtualList design (UI-04)

| | |
|---|---|
| Item | `UI-04` (07 §4.2 row 19; §8.1 rule 5): the design PR (#37, reviewed by the TL), then the implementation PR |
| Lane | L5, FE-1 |
| Sources | 04 §2.1, §3 (Virtualisation row), ADR-0017, ADR-0006 §2, 03 §3.5, 05 §2.9, §3.1–§3.3, §5.3–§5.6, §5.8, §7.3, §7.6, PRD US-56 AC1, US-19 AC4, US-12 AC5, US-11 AC2 and AC6, US-13 AC1; `packages/focus/DESIGN.md` |
| Design PR | `types.ts` (props, tiles), `geometry.ts`, `window.ts`, `pool.ts`, `pill.ts`, `keys.ts` (the pure maths, tested), `layouts.ts` (05 §3.3 sizes as data), `virtual.test.tsx` (the components' behaviour as `it.todo`), `types.test.tsx` (type-level tests and two screens written with the API) |
| Implementation PR | `virtual-view.tsx` (the shared core), `virtual-grid.tsx`, `virtual-list.tsx`, `position-pill.tsx`, `virtual.module.css`; every `it.todo` a passing test in `virtual.test.tsx` (§3–§6), `virtual-pool.test.tsx` (§7, §13–§15) and `virtual-focus.test.tsx` (§8, §10–§12), with `test-support.tsx`; the TL's review points |

## 1. What the virtualiser is
Two Preact components, `VirtualGrid` and `VirtualList`, over one internal core. Each renders one category's items (never a catalogue, AGENTS.md rule 5) as a fixed pool of tile elements in a clipped or scrolling viewport, registers **one** index node with the focus engine (`useFocusIndexed`: `grid`, `column` or `row`), and scrolls by arithmetic on fixed sizes: it never measures on a key press (04 §7.3) and a focus move inside the window renders no component (04 §2.1). About 300 lines and 3 KB gz (ADR-0017, 04 §3).

## 2. Module structure
```
packages/ui/src/virtual/
  index.ts            public surface (re-exported by @salon/ui)
  types.ts            VirtualGridProps, VirtualListProps, TileProps, TileControl, SecondTarget,
                      SecondTileControl, PlaceholderProps
  geometry.ts         layouts (design px) → Geometry (CSS px); tile and track positions, RTL
  window.ts           anchoredOffset, settleOffset, keepInPlace, visibleLines, windowLines,
                      windowIndexes, poolCapacity, wheelLines; linesAround (§17)
  pool.ts             assignSlots: an index keeps its slot while it stays rendered
  race.ts             a held key's rhythm (`RACE`, all its numbers) and its clock (§17)
  race-list.ts        what a race does to the core (`ListRace`); the lazy chunk, with race.ts and
  race-window.ts      the lines and the tiles it renders: linesAround, keepPool (§17)
  pill.ts             the position pill's rules
  keys.ts             listKeys: the engine's IndexKeys from items and itemKey
  layouts.ts          POSTER_GRID, CHANNEL_LIST, CATEGORY_LIST per UI mode
  --- implementation PR ---
  virtual-view.tsx    the core: measure, track, pool, reveal, scroll and wheel listeners, pill;
                      SecondNode, the second target's node (§8)
  virtual-grid.tsx    VirtualGrid = the core with a GridLayout and a `grid` node
  virtual-list.tsx    VirtualList = the core with a ListLayout and a `column` or `row` node
  position-pill.tsx   the pill leaf, bound to its own store
  virtual.module.css  viewport, track, tile, pill
  painted.ts          the TV's tiles without Preact: TileBoard, paintedTiles (§18); in the chunks of
                      the screens' TV halves, not in index.ts
  painted.module.css  their layers
```
Imports: `@salon/focus` (types, `FOCUS_INDEX_ATTRIBUTE`), `@salon/core/ports` (`UiMode`, `InputEvent`, stores), `../shell` (`useFocusIndexed`, `useFocusEngine`, `useApp` for the Clock, `useImagePipeline`). Nothing from `core/data` or `platform-web` (depcruise `ui-uses-services-only`).

## 3. Layouts: fixed sizes per UI mode, measured once
- A **layout** is data in **design px** (05's numbers: TV px on the 1920 canvas, CSS px elsewhere; 16 = 1 rem in every mode, UX-2 and 05 §7.2): `GridLayout` (columns fixed or auto-fill, tile block = inline × `perInline` + `plus`, gaps, padding, anchor) or `ListLayout` (axis, tile size, optional cross size, gap, padding, anchor). Each has a **scroll model** (§4). `layouts.ts` holds 05 §3.3's poster grid, channel rows and category rows for `tv`, `touch`, `desktop`; a view passes `POSTER_GRID[mode]`. Other tiles (episodes, S20 rows, Home rails) are layouts their features write.
- **Measured once per layout**: the viewport's content box and the root font size, in a layout effect on mount, in a `ResizeObserver` callback (coalesced to one per frame), and when the `layout` prop changes (UI mode). `resolveGeometry` turns them into a `Geometry` in CSS px (columns, tile sizes, pitches, padding, viewport length). Nothing else reads layout; `reveal`, `element()` and key handlers never do. The one other read is an instant write's style read (§5), which reads no geometry and never runs on a key press.
- **Room for the focus (05 §2.8, UI-13a).** On TV a focused tile draws outside its box: 14 TV px of frame and gap, 4 % of a picture for the scale, and a picture's halo further out. So in the transform model the box that clips is larger than the parent's (`--clip-start`, `--clip-end`, `--clip-inline` in `virtual.module.css`: padding, given back by a negative `top` and `left`): 12 TV px around a list beyond its layout's padding, more around a grid and a rail. The measure reads the **content** box, which stays the parent's: no tile moves and no number of `geometry.ts` changes. The room itself is `pointer-events: none`; a `::before` as large as the parent's box takes the wheel between two tiles.
  - A grid has 192 TV px of room above it at its start only, where nothing stands over the first row: the root's `data-scrolled` (the same answer as `onScrolled`, §11) takes it back, or the rows gone by would show over the page's title. Those rules set plain properties on the viewport, its `::before` and the pill. **Never another value of a custom property there:** every tile inherits it, so the browser restyles them all in the frame in which the focus moves (measured in Chromium 79: 460 to 700 elements instead of 11).
  - A focused **picture** goes under its neighbours (`z-index: -1`, so its light doesn't cover their words); a focused **row** goes over them, on desktop too, where the next row would cut its frame.
  - Air between channel rows is inside the row (`.pair` in `rows.module.css`), not in `CHANNEL_LIST.gap`: a row's hover and frame take the whole pitch. `listExtent` (features/live), the box of a list that has something under it, counts the gaps too: the TV's painted rows have one.
- Auto-fill columns: `floor((available + gap) / (min + gap))`, tiles stretched to fill, capped at `maxTileInline` (the rest at the inline end). A resize that changes the columns calls `update({ columns })` through the binding, and keeps the focused (transform) or first visible (native) item in place (`keepInPlace`, §5). The engine moves no focus on a columns change (no index moved, so no `reveal`): the core writes that offset itself, and every offset it writes after a measure (this keep-in-place, or a clamp when the content or the viewport changed size) is **instant**, with no transition or smooth scroll (§5, "Writes that keep the place").

## 4. Two scroll models
| | `transform` (TV) | `native` (touch, desktop) |
|---|---|---|
| Viewport | `overflow: hidden`; the track moves by one `transform` (05 §2.9) | the browser's scroller (`overflow-y: auto`, or `-x` for a rail), momentum, scrollbar, `overscroll-behavior: contain` |
| Offset comes from | the focus: `reveal` → `anchoredOffset`; the Magic Remote wheel (§11) | `scrollTop` read in a passive `scroll` listener, once per animation frame |
| Arrow keys | `reveal` writes the track's transform | `reveal` writes `scrollTop = anchoredOffset` (desktop keyboard, US-11 AC4) |
| Pool | recycled: slots in slot order, key = slot (§7) | key = index, tiles in index order (§7) |
| Pill | yes, there is no scrollbar (§10) | no: the browser's indicator |

The layout carries the model, so `?ui=tv` on a laptop gets the TV behaviour (05 §5.7).

**The track's own layer keeps its place** (transform, CHORE-GRID-16). `will-change: transform` draws the track once, and a move then only slides that picture. It begins where the first thing drawn in it begins, and when that place moves Chromium 79 draws every tile again (173 to 218 pictures, where 3 had changed). Two things moved it: a window shift, since the first line rendered is another one; and the halo of a focused poster in the first column or on the first line, which stands out of its tile. So a track on the block axis is as long as its content (`sizeTrack`, as in the native model), and a grid's has an empty box wider than any halo (`virtual.module.css`). Neither adds a layer.

## 5. Anchored scrolling (05 §5.3 rule 4, UX-4)
- `anchoredOffset(index, count, g)` = the focused line's start − the first line's start − `linesBefore` × pitch − (`peek` × tile + gap), then `settleOffset`: lines below `stillLines` give 0, the focused line is made **fully visible** (US-11 AC6, rule 7; a line taller than the viewport shows its start), and the offset is clamped to `[0, content − viewport]` ("reached without sliding past the end"). Whole pixels.
- Anchors (`geometry.ts`): grids `{ linesBefore: 0, peek: 0.2, stillLines: 2 }` (the focused row first, the previous row's bottom 20 % above, rows 1–2 still); lists `{ 2, 0, 0 }` (third slot); rails `{ 0, 0, 0 }` (first slot). On the S11 grid (369 px rows) row 3 and every later row sit 109 TV px below the viewport's top; channel rows (88) sit at 192.
- **`reveal(at, source)`** (focus DESIGN.md §7) is the only writer on a key move: it computes the offset, writes one transform (or `scrollTop`), computes the window (§6) and schedules a render only if the window changed; for `keys` in the transform model that render waits for the move's frame (§6). `source: 'pointer'` never scrolls (05 §5.6: content under a still pointer doesn't move). `program` scrolls like `keys`; so does `restore`, except during a revalidation (below).
- **Motion:** only a move animates: a `reveal` for `keys` or `program`, or for a `restore` with nothing pending (below), once the track shows items. The track has `transition: transform var(--motion-base)` (150 ms TV), and nothing more; the tiles' own transforms never transition. UI-02a's `:root[data-key-repeat]` (the input source sets it while an arrow is held and removes it 100 ms after the `up`, US-11b) and `prefers-reduced-motion` already make `--motion-base` 0 (05 §2.9, §7.4): no class, timer or render of the core's. Native: the viewport's `scroll-behavior: smooth` (`virtual.module.css`) animates the `scrollTop` that such a `reveal` writes; it is `auto` under the same root attribute and under `prefers-reduced-motion`.
- **Writes that keep the place are instant**, in both models. They promise that an item stays where it was on screen, and a slide would break the promise: the tiles take their new indexes in the commit while the track would slide the compensating offset over 150 ms, so the focused row would show one pitch off, then slide back; a smooth `scrollTop` would scroll the iPhone's Back in from the top. They are: the **first placement** of a list's items (the first offset written once the track shows items: a remount's, or the first after an empty list's items arrive, below), every write of a **revalidation** (step 3: the keep-in-place, or the clamp when no reveal came) and every write **after a measure** (§3: a resize, a layout change). The core writes the offset through one function, with an `instant` flag for these:
  - *Transform:* `track.style.transition = 'none'` (CSSOM), the transform, **one style read** so the change commits with no transition, then `track.style.transition = ''`, back to the stylesheet's. The read is `getComputedStyle(track).transitionProperty`, a property no layout decides: the browser updates the style, where transitions start, and lays nothing out (reading `transform` would force a layout). Without the read the browser would see one style change, the new transform with the transition, and slide. A key move's transition still running stops at the new offset.
  - *Native:* `viewport.style.scrollBehavior = 'auto'` (CSSOM), the `scrollTop` write, then `''` again. The `scrollTop` setter brings style and layout up to date itself, so the override applies to that write only. Not `scrollTo({ top, behavior: 'instant' })`: the inline style is plain CSSOM on the whole floor, and `'instant'` there is UNVERIFIED.

  None of these writes is on a key press, so §3's "no layout read on a key press" holds. A key move never takes the instant path: it animates by the rule above.
- **Revalidation keeps the place** (03 §3.5, "without jumps"). A new non-empty `items` array that replaces a non-empty one (§9) goes through three steps, all before the browser paints:
  1. *Record.* While it renders the new array, the core records `before: Placed` (`window.ts`) in a ref: in the transform model, the focused index when one of its nodes holds the focus (`engine.focused`; otherwise nothing is recorded); in the native model, the first visible index, with the keys of the visible indexes in order; with the offset and the geometry. Written in render, so every layout effect of this commit finds it, the second node's included (§8), which runs before the core's (Preact runs a child's layout effects first).
  2. *Follow the key.* If the length changed, the binding's layout effect calls `update({ count })`. If it didn't (one item replaced, a re-sort: `[A, B, C, D]` → `[A, C, D, E]` with D focused), the binding does nothing, its deps being `[count, columns]`; so the core calls `update({})` on each of its handles, the engine's "re-read the keys" path, in a layout effect declared after `useFocusIndexed`. Either way the engine resolves the focused key (D: 3 → 2) and, if its index moved, calls `land(…, 'restore')`, hence `reveal(at, 'restore')`.
  3. *Keep in place, then clear.* Every write of this step is **instant** (above), in the same commit as the tiles' new indexes. A `restore` reveal while `before` is pending is this update, not a restore: the transform model writes `settleOffset(keepInPlace(before, at.index, g), at.index, count, g)`, so D stays where it was on screen, with no slide. The native model keeps the first visible item in place by key, whether or not the list holds the focus: `clampOffset(keepInPlace(before, i, g), count, g)` to `scrollTop`, where `i` is the new index of the first visible key; if that key is gone, of the first recorded visible key that survives; if none does, `i` is `before.index` (clamped). A pending `restore` reveal doesn't scroll again. The same layout effect then clears `before`. If no reveal came (the focused key kept its index, or the focus is elsewhere), the transform offset stays, clamped to the new content.

  A `restore` reveal with nothing pending is a snapshot restore (a remount, US-11 AC2), a rescue or a closing dialog's return (focus DESIGN.md §8): it scrolls like `keys` (`anchoredOffset`), with motion once the track is placed. A snapshot restore waits only while the list is empty, and an empty array records no `before`, so the two never meet. The next key move re-anchors by the rule.
- **First render after a remount** (Back, US-11 AC2): the window and offset come from `engine.remembered(id)` (index), so the first paint is already in place; `restore()` then lands on the same item by key, at the same offset, so nothing moves. That first offset is **instant**: the mount-time measurement (§3, a layout read in a layout effect) has already computed the track's style with no transform, so a plain write would transition from `none` (native: smooth-scroll from 0), and Back to a deep grid would slide in from the top. The rule is "the first write that places the items", whichever comes first, the measure's or the restore's `reveal`: a list that mounts empty (loading) is placed when its items arrive, and the snapshot restore that waited for them lands instantly too. After that, a `restore` reveal with nothing pending (a rescue, a closing dialog's return) animates.

## 6. The render window (US-56 AC1)
- `visibleLines(offset)` → lines on screen, even in part. `windowLines(previous, offset)` computes a new window as those and **one screen either side** (`OVERSCAN_SCREENS = 1`), and **keeps** the previous window while it still covers half a screen beyond each visible edge (`MARGIN_SCREENS = 0.5`, ≥ 1 line). So the next tile is always rendered, and most moves render nothing.
- **A key's frame renders no tile** (transform model, CHORE-GRID-16). What a key move shows is in the window already, so the shift waits for the frame after the next (`shiftLater`), once the move is on screen, and goes **one line at a time**. It used to come with the key, two lines on every second row of the S11 grid: 12 posters to patch and draw before the frame could move, about four times an ordinary move's work. Keys faster than those frames share one shift, which is then as long as it must be. If the window no longer holds a visible line (`holds`), it shifts with the key, as before: nothing empty is ever shown. Everything that isn't a key move (the wheel, a restore, a measure, the native model) shifts at once. While a held key races, the window is the screen's lines and no more (§17).
- **The invariant**, at every offset, once a key's shift is done: **at least half a screen of lines beyond each visible edge** (fewer only at the list's ends), and **at most a viewport's lines plus 2 screens in total** (`poolCapacity`). A kept window can hold 1.5 screens on one side and 0.5 on the other, so US-56 AC1's "plus one screen either side" holds for the total, not per side (TL review: the hysteresis is accepted). It spares renders where a shift is a whole one, the wheel and the native model: one every second row of the S11 grid. A key's walk on the TV renders one line of tiles for each row all the same, since its shift is one line (CHORE-GRID-16). `window.test.ts` checks this invariant on the walk.
- `windowIndexes(lines, count, focused)` adds the **focused index** when it is outside the window (a wheel or touch scroll took the window away): its element and the DOM focus survive, and the next arrow continues from it (US-13 AC2).
- `poolCapacity(g)` = (visible lines + 2 screens of lines) × columns + 1: 61 tiles on the S11 grid, 38 channel rows, 50 category rows, whatever the count.
- The window is computed from the offset, and the offset from the focused index (transform) or `scrollTop` (native): never from scroll events alone, never from measuring tiles.

## 7. The recycled tile pool
- **Slots** (`assignSlots`): an index keeps its slot while it stays rendered; a new index takes the smallest free slot. The core renders one `<li>` per slot, `key` = slot, positioned by `tilePosition(index)` (one `transform`, CSSOM), sized by `--tile-inline` / `--tile-block` on the track. Positions depend on the index only, so a window shift never moves a tile on screen.
- **DOM order, measured.** With Preact 10 keyed children, index order with key = slot cost **54 node moves out of 60** for a one-line shift down, and the focused tile **lost the DOM focus** (a moved node is removed and re-inserted); slot order cost **no** node added, removed or moved, and kept the focus (happy-dom, 6 columns × 10 lines; the implementation PR turns it into a test). So:
  - `transform` model: **slot order** in the DOM. Nothing is created, removed or moved while scrolling; a recycled `<li>` is patched in place (its tile gets new props). No screen reader is in scope on the TVs.
  - `native` model: **index order**, key = index: each line that enters mounts, each line that leaves unmounts, nothing moves. DOM order is reading order for VoiceOver's swipe (05 §7.3, US-60 AC2) and desktop Tab.
- **Memoised tiles:** each slot is a small class component with `shouldComponentUpdate` on (`index`, `item`, `Tile`, position), so a window shift re-renders only the slots that changed (no `preact/compat`). Recycling needs `Tile` to keep its identity across renders (§9): a new component type remounts every slot.
- **The focus target** is the tile's control: the tile spreads `TileControl` (`ref`, `tabIndex: -1`, `data-focus-index`) on its `button` or `a`. `element(index)` answers from the slot's ref, or null. After each window render the core calls `rendered()`, so the ring follows a recycled tile (focus DESIGN.md §7). A list with a `second` target gives each slot a second ref (§8).
- A recycled tile's poster changes `src`; when it loads, at most 6 at a time, and how off-screen requests are cancelled is US-30's image pipeline (US-56 AC2): the kit's `Artwork` keys its `<img>` by URL, so a recycled tile's old load is cancelled (its `src` dropped) and the new one queued (`components/image-pipeline.ts`).

## 8. The focus engine
`useFocusIndexed({ id, type, count: items.length, columns, keys, entryIndex, order, next, onBack, onAction, reveal }, element)`, from `packages/ui/src/shell/focus` (unchanged):
- `type`: `grid` (VirtualGrid), `column` (list, `axis: 'block'`), `row` (rail, `axis: 'inline'`); `columns` from the geometry.
- `keys`: `listKeys(items, itemKey)`, one per `items` array (memoised on it), so memory, snapshots and revalidation follow the item (05 §5.5, US-55 AC2).
- `reveal`: §5. `element`: §7.
- `onAction`: in a long list on the TV the race looks first, and keeps an arrow's `repeat`s for itself (§17); everything else, each press and each key-up included, goes to the feature's `onAction`, then to the engine.
- `onBack`: the feature's first; then **Back to the start** (US-12 AC5, 05 §5.2 row 7): if the view is past its first line (what `onScrolled` said last, §11), `engine.focus(id, { index: 0 })`, which scrolls to the top, and the press is consumed; at the top it isn't, so the shell pops the screen. With the focus on index 0 already (the wheel or a finger moved the view), the engine reveals nothing, so the core reveals it itself: the first Back always goes to the top, the next one leaves (CHORE-SHELL-15).
- **A tap or click on a tile focuses it first** (`onClickCapture` on the track → `engine.focus(id, { index, source: 'pointer' })`, with the second node's ID when the click is on a second control, below): iOS Safari doesn't focus a button on tap, and the engine's memory must know the tapped item for Back (US-11 AC2).
- Hover-to-focus and the rail paddles are US-13's (WOS), on this core's events.

**A second focus target per tile** (05 §4.6, §4.11.3: "Right on a row focuses its star; OK toggles the favourite", US-25 AC1, on US-19's channel list). A feature can't add it alone: a node of its own would have no `reveal` and no element outside its own tree. So `VirtualList` takes `second: { id }` (block axis only; a rail ignores it) and registers a second `column` node, `<scope>/<second.id>`, from a small child component (`SecondNode`: a hook can't be conditional):
- **It shares everything the list has:** `count`, `keys`, the window, the pool (each slot holds two refs) and `reveal`, so the star scrolls, recycles and revalidates like the row (§5–§7). `update({})` on a same-length revalidation and `rendered()` after a window render go to both handles. Its `order` is the list's + 0.5: Preact registers the child first, and this sorts it right after the list in the parent's layout. The `order` values of the list's siblings are whole numbers, so nothing sorts between the list and its stars.
- **The tile** gets `second: SecondTileControl` beside `control` and spreads it on its second control (the star button), rendered for every item. It also carries `data-focus-id` = the second node's ID, so `followDom` and a tap find that node, not the list (focus `domTarget` takes the nearest `data-focus-id`, the element itself included). `element(index)` of the second node answers from the slot's second ref, or null.
- **Links:** the list's `next.next` is the second node; the second node's `next.prev` is the list, and its `up`, `down` and `next` are the feature's `next` (the feature's `next.next` applies from the star). Up and Down move along the stars.
- **Entry at the row's index:** the core wraps both nodes' `entryIndex`. Entered from its partner, a node takes the partner's focused index (`engine.focused`, read before the move lands): Right on row i focuses star i, Left on star i focuses row i. Entered from elsewhere: the feature's `entryIndex` if it gave one, else the remembered index (`engine.remembered`, which follows keys) of whichever of the two held the focus last (the core sees every landing in `reveal`), else 0.
- `onBack` and `onAction` are the list's: Back to the start focuses the list's index 0 from either node; OK on the star clicks it (the engine's `element.click()`), the tile's `onClick` toggles the favourite, and the focus stays.

## 9. Data: a Cached list from a screen model
The model holds one open category (03 §3.5) as a store; the view reads it with `useStore` and passes its `data`:
```tsx
const list = useStore(model.list);          // ReadableStore<Cached<ItemSummary[]> | null>
const loading = useStore(model.loading);
<VirtualGrid id="grid" items={list?.data ?? NO_ITEMS} itemKey={(item) => item.id}
  Tile={PosterTile} label={{ labelledBy: 'movies-title' }} layout={POSTER_GRID[mode]}
  loading={loading} Placeholder={PosterSkeleton} next={{ prev: 'rail', up: 'toolbar' }}
  pillText={t.positionPill} />
```
- `items` is any array; a **new array is a new list**. On `Revalidated { changed: true }` the model swaps it, and the engine follows the focused key: through the binding's `update({ count })` when the length changed, through the core's own `update({})` when it didn't (the binding's layout effect only follows `count` and `columns`); the core keeps the item in place (§5). `changed: false` swaps nothing. A view passes the model's array as it is: a `filter` or `map` in render is a new list on every render (memoise it on its input).
- `itemKey` must be unique within `items` (an ItemKey, or `item.id` within one category).
- **`Tile` keeps its identity across renders** (and so does `Placeholder`). A slot renders `<Tile …/>`, so a new component type remounts every slot: every tile is recreated, nothing is recycled, and the DOM focus is lost. An inline `Tile={(p) => <PosterCard {...p} onOpen={model.open} />}` in a view is a new type on every render of the screen (loading, a list swap). The rule: a **module-level** tile that reads the model's actions through context (`PosterTile` above, with the screen's model context), or a tile **created once per model**, `useMemo(() => channelRowFor(model), [model])`. `types.test.tsx` writes both and shows what a new type costs.
- `count: 0` registers a node with nothing focusable (skipped, 05 §5.3 rule 1). With `loading`, one screen of `Placeholder` tiles holds the layout (05 §4.14), `aria-hidden`, never focusable; without it nothing renders and the feature shows its empty or error panel in the same area.
- Pages arriving later only grow `items`; `focus(id, { index })` past the count waits for them (focus DESIGN.md §8).

## 10. The position pill
"1,240 of 5,000" at the viewport's top end (05 §4.7), from `pillText(position, total)` (the feature's catalogue, 05 §7.6, its numbers grouped by UI-03's `number` format), `aria-hidden` (screen readers get `aria-posinset`). Rules (`nextPill`): lists of more than `PILL_MIN_COUNT` (100) items, **transform model only**; it appears while a held key races (§17) or the wheel turns, follows single presses while up, and hides `PILL_IDLE_MS` (800, proposed) after the last one (Clock port). The state lives in its own store bound by the pill leaf, so only the pill renders as it counts.

## 11. Pointer, wheel and touch
- **Magic Remote (TV, transform):** one line per wheel notch (`wheelLines`: Chromium's 100 px notch; line and page deltas count one), the view moves and the focus stays (05 §5.6, US-13 AC1); the window follows the view and keeps the focused tile (§6); the pill shows the first visible item. A rail has no wheel: US-13's paddles.
- **iPhone (touch, native):** normal scrolling with momentum (05 §5.8); tap = focus + activate (§8). Rails snap to card edges (05 §3.5): `scroll-snap-type` on a rail's viewport, `scroll-snap-align: start` on tiles (UNVERIFIED with transformed tiles, §16).
- **Desktop (native):** wheel and scrollbar natively; arrows through the engine write `scrollTop`; Escape = Back to the start (§8).
- **The header** slides away when the view leaves its first line, and comes back with the focus on it (05 §3.2): `onScrolled(true/false)`, once per change.
  - *Native:* `offset > 0`.
  - *Transform:* true once `offset > 0`; false again only when the focus gets to the first line, or when a move that follows no item (the wheel, a list that got shorter) ends at 0. **A new size of the viewport never says false** (CHORE-SHELL-15): the TV header gives the list its 176 TV px when it leaves, so row 2 of a poster grid, cut under the header (offset 18), fits without it (offset 0). Read as `offset > 0` alone, that brought the header back, which cut the row again, in every frame. With the focus still, the answer now changes once at most: a first line never says true, another line never goes back to false.
  - After a wheel the view follows no item until the next key: a resize (the header's slide) keeps the first visible line in place instead of scrolling back to the focus. One more notch up at the top brings the header back when the whole list fits without it.
- **`onVisible(range)`** when the visible indexes changed, checked after each render and after each offset write (a scroll inside the window renders nothing but still changes what is on screen), at most once per change: now/next for the rows on screen (US-19), with the row's request aborted when it scrolls away. A move that doesn't scroll never calls it.

## 12. Right-to-left
Logical in the API and the maths: Left/Right become prev/next in the engine (focus DESIGN.md §4.5). Tiles sit at the track's inline-start corner (`left: 0`, and `right: 0` under `[dir='rtl']`, since `inset-inline-start` needs Chromium 87) and `tilePosition` negates x in RTL, so column 0 is at the right; a rail's track slides right. The direction is read with the measure (`getComputedStyle(viewport).direction`), once per layout. Native horizontal scrolling in RTL (`scrollLeft` differs across engines) is Later with the Arabic interface (I18N-03).

## 13. Accessibility (05 §7.3)
The track is `<ul role="list">` (the explicit role survives `list-style: none` in Safari) named by `label`; each tile wrapper is `<li role="listitem" aria-setsize={count} aria-posinset={index + 1}>`; the tile's control carries its name ("The Long Film Title, 2019"). Placeholders and the pill are `aria-hidden`. Native-model DOM order is reading order (§7).

## 14. Element budget (≤ 1,500 in TV mode)
The pool bounds the elements, whatever the count. With 1,004 TV px of content (the header slid away) and generous per-tile counts (`layouts.test.ts`): Movies = 61 posters × 11 + 50 category rows × 3 + 250 for the rest = 1,071; Live = 38 channel rows × 10 + 150 + 250 = 780. `virtual-pool.test.tsx` counts real DOM elements on QA-04's synthetic 5,000-film and 2,000-channel categories at the top, middle and end, and on a 2,000-poster walk to the end and back (US-56 AC1, US-19 AC4).

## 15. CSS, CSP and the engine floor
Styles through the CSSOM only (Preact's `style` objects and direct `element.style` writes; no `style="…"`, 03 §7.3). Only `transform` animates (and, in the native model, the browser's own smooth scroll, §5), and only on a move: the writes that keep the place switch the track's transition or the viewport's smooth scroll off around themselves through the CSSOM (§5); `will-change: transform` on the track only. Logical longhands (`inline-size`, `block-size`, `padding-inline-start`), no flexbox `gap`, no `inset-*`, no `aspect-ratio` (tile sizes are computed). The track's transform is owned by the core, never in its JSX, so a render can't undo a `reveal`. `ResizeObserver` (Chromium 64, iOS 13.4), passive listeners, `requestAnimationFrame`, CSS `scroll-behavior` (Chromium 61, iOS 15.4): within the floor (UNVERIFIED on the devices).

## 16. Open points
- **TL:** slot order in the DOM for the transform model and index keys (no recycling) for the native model (§7). The alternative, one model everywhere, costs either VoiceOver's order or 54 moves per line.
- **TL / UX:** `PILL_IDLE_MS` = 800 is a proposal; no pill in the native model.
- **UX:** 16 TV px of ring room on each side of the S11 grid makes it 1,388 TV px wide where 05 §3.2 draws 1,360: the gaps, the ring's inset or the safe area give.
- **UI-07 (header):** whether the header's slide changes the grid's layout (the `ResizeObserver` re-measures, the focused item keeps its place) or overlays it (the viewport stays 1,004).
- **TL:** Back to the start triggers once the view is past its first line (§11), so while the TV header is away, on row 2 too (CHORE-SHELL-15); a focus on row 2 of a grid that didn't scroll leaves the screen.
- **TL:** in the native model, Back restores the remembered item at its anchor, not the exact pixel offset (05 §5.5 "the grid or list scroll position"): exact pixels would need a per-node memory the engine doesn't have.
- **US-16 (Home rails):** a `VirtualList` with `axis: 'inline'` is the proposed base of `Rail` (paddles, header label around it).
- **Desktop Tab:** every tile has `tabIndex: -1` (focus DESIGN.md §9), so Tab skips a grid; a roving `tabIndex = 0` on the focused tile would let Tab in. Later, with A11Y.
- **UNVERIFIED:** ≤ 100 ms per move and ≥ 30 fps on a 2,000-channel list on both TVs (owner's test of `WSK-01`); the Magic Remote's wheel delta; a `scrollTop` write animated by CSS `scroll-behavior: smooth` on desktop Chromium and iOS Safari 16 (§5); the instant overrides around a write that keeps the place (§5): `transition: none` on the track committed by one style read of `transitionProperty`, with no layout (both TVs) and `scroll-behavior: auto` around a `scrollTop` write (desktop Chromium, iOS Safari 16); VoiceOver with `aria-setsize` on `listitem` and with recycled windows; scroll snapping with transformed tiles on iOS; very long tracks (10,000 items ≈ 615,000 px) on webOS.

## 17. A held key races through a long list (US-14b; US-14 AC2; 05 §5.3 rule 5)
**Where.** The transform model (TV), Up and Down, in a grid or a list of more than `PILL_MIN_COUNT` (100) items that has a `pillText`: nobody races blind. So: channels and their stars, Movies, Series, a season of more than 100 episodes, the player's channel list. With the painted tiles of §18, the rail of categories too: several accounts together have many hundreds, 1,800 take 90 s at one a repeat. Everywhere else a repeat moves one item, as before: 100 items or fewer, a rail or Left and Right along a row (a row is six posters), the native model. On the laptop the keyboard's own repeat (about 30 a second) crosses as fast, and there is a scrollbar.

**Its code is a chunk of its own** (`race-list.ts`, 1.9 KB gzip), because the player's screen, which has a list too, is at 59 of its 60 KB. The first list on a TV asks for it (`loadRace`), the later ones have it at once. Until it is here, or if it never comes, a held key moves one item a repeat. It imports no code of the core's chunk, which hands it `LineTools`: otherwise Vite's list of what to preload with it, 30 names, goes into every screen that has a list (0.45 KB).

**The rhythm** (`RACE` in `race.ts`, every number of it, to be tuned on the real TV). Time decides it, not the remote: remotes repeat 5 to 30 times a second or never, and a slow TV gets their repeats late, in a heap.

| Since the press | A step, one every 125 ms (`RACE.stepMs`) | Why |
|---|---|---|
| 0.4 s | a line | The press itself moved one; this says that it is a hold |
| 2 s | a screen of whole lines (2 of posters, 10 of channels) | AC2 |
| 4 s | what crosses the whole list in 7 s, a screen at least (6 lines of 334, 36 of 2,000) | Screens alone take 22 s for 2,000 films and 27 for 2,000 channels |

**The TV's rebuilt lists have a rhythm of their own** (`brisk`, `BRISK` in `race.ts`; tried from 2026-12-25, the owner judges). Eight steps a second look like jerks however fast they are drawn, and §18's tiles can be drawn more often than §4's. So `RACE`'s step for the first half second (`easeMs`), slow enough to stop on a line, then one every 50 ms (`stepMs`) to the end. The table's distances a second stay: a step takes the share of a screen, or of the list, that goes with the time since the one before (`sinceMs`, 125 ms at most), so a TV that draws only ten a second goes as far, in longer steps, and none is longer than the table's. A list of short lines is as it was: a wall of posters (two lines a screen) goes a line at a time until 4 s.

From end to end: about 10 s for 2,000 films or 2,000 channels, and under 12 for any list. A number of lines ("five rows a step") would be slower than a screen in a list of channels.

**A repeat moves nothing.** It says that the key is still down. The steps are the race's own: a Clock timer, then an animation frame, then `engine.focus()`; so one step a frame at most, and what a late frame missed is not made up for. The key-up therefore finds nothing left to play, and the focus rests where it was last seen.
- *A remote that never repeats* races too, once it has said on any list, a rail of categories for one, when a key is let go (an `up`; `Remote`, one per focus engine). Before that a hold waits for a repeat, so a remote that never says it can't run the list away. A single key-up lost by a remote that says them and has not repeated yet can (UNVERIFIED that one is ever lost): the race then runs until the next key, or to the last line.
- *A remote that repeats, silent for 1 s* (`silenceMs`; half a second in `BRISK`, ten steps): its key-up was lost. The race stops, and goes on at the next repeat.
- *Repeats that aren't flagged*: a second `down` with no `up` before it is one. *Nothing but `down`s*: each is a press, one line, as before. *A `down` and an `up` for each repeat*: not a hold for anyone (UNVERIFIED that a TV does this).

**What ends it.** The key-up. Another key, which then acts as usual. Back (to the first item). The first or the last line: the rest of the hold moves nothing and never leaves the list, a new press does. The focus going elsewhere (a dialog takes it, and the keys with it). What is left of an ended hold does nothing until the key is let go, or the focus leaves the list: the key-up goes to what has the focus by then (`packages/focus` DESIGN.md §6), so the list would never see it. `ListRace` therefore watches `engine.focused` and forgets the press the moment the focus is out. A key held when the focus comes back, Down pressed on the toolbar for one, starts a hold of its own at its first repeat (with no repeats, it is one move). A refresh doesn't end it: the race goes on from its item's new place (§5), unless the list is 100 items or fewer now.

**What it draws.** A step has 125 ms for itself on a slow TV, so:
- the window is the lines on screen (`ListRace.room` = 0), and the pool stays as it was (`keepPool`): nothing is created or removed, and a step patches the tiles it shows and no other;
- a tile first shown during the race has `passing`: it draws its words and leaves the rest (a poster card: the flat slot and the title's line; no `<img>`, no chips, no ornament). A row of words ignores it;
- the image pipeline starts no load (`ImagePipeline.hold`), `onVisible` waits for the rest (now/next isn't asked for either), and motion is off (`data-key-repeat`, which the race sets itself for a remote that repeats nothing).

**After it.** 100 ms after the last step's key-up (`restMs`) the pipeline goes on and the tiles are drawn whole, two frames apart: the focused line's, the rest of the screen's, then one more line either side at a time until the window of §6 is back. A key pressed meanwhile moves at once.

## 18. Painted tiles: the TV's channel list and wall of posters (UI-21)
**Why.** On the owner's TV a move took 217 ms on the list and 353 on the wall, a page with recycled nodes and flat colours 49. The figures and the three causes are in [UI-21's brief](../../../../docs/briefs/UI-21.md): large shared layers drawn again, a costly path from the key to the commit (Preact's diff, styles, layout, paint), too many frames for one key. So the core above is unchanged (geometry, window, pool, focus, race, pill, names) and only the drawing of the tiles is another: `painted.ts`, in the chunk of the screens' TV half, never loaded by a phone or a desktop.

**How a screen asks for it.** `painted={…}` on `VirtualGrid` or `VirtualList`, transform model only; `Tile` stays and is what every other mode renders. The value comes from `paintedTiles(painter, window?)` and keeps its identity, like `Tile` (§9). A painter gives:
- `tile(second)`: one tile's nodes, made once (`nodes`, `control`, `second`), with `show(item, index, passing)` and `clear()`. It writes only what differs: a text node's `data`, an attribute, an `<img>`. No `render()` in the key's frame, except for what most tiles don't have (the ornament, the thread, chips);
- `focus(second)`: the focused tile drawn a second time as the focus wants it (`over`), and what lies under the tiles (`under`, the halo). `show(item, index, second, tile)` runs in the key's own frame;
- `watch(changed)`: something else than `items` changed (a programme, a favourite).

**Who draws when.** `Core.render()` calls the board (`TileBoard.draw`) in place of a render of the component; the component still renders for a new layout, a new list or another state (`stale`), and `core.draw()` runs after it. The window, the slots and the passing tiles come from the same `Core.arrange` as Preact's tiles, so §5 to §7 and §17 hold, and `painted-parity.test.tsx` runs this folder's tests over again with painted tiles.

**Layers.** What the compositor pays for on this TV is drawing, not moving; and the main thread pays for each layer in every frame (56 poster layers: 27 ms of a key's frame at a sixth of a laptop's speed).
- One line of tiles is one layer (`.line`; in a list of one column, the tile's own `<li>`), drawn when it is filled and never again until it is recycled. The `<div role="none">` around six `<li>` keeps the list's roles.
- The focus is two layers at most, in the track, placed on the focused tile. The real tile keeps the DOM focus, the focus attributes and the name; the copy is `aria-hidden` with no `id` or focus attribute, and its buttons are no Tab stop, so a screen reader, the browser's Tab key and the engine know one tile. `data-focus-nudge` and `data-pressed` are mirrored on it by a MutationObserver.
- `will-change: transform` on these and on the track only. Nothing of the page's background is under them: the stage (`shell/tv/stage.tsx`) is one still, opaque layer.

**Fewer lines around the screen.** `TV_WINDOW` keeps a quarter of a screen either side (§6 keeps one): a line of posters is 2.1 MB of the TV's memory at 960 CSS px and ratio 2.

**Pictures.** No load starts during a move or for `PICTURES_REST_MS` (200) after it (`ImagePipeline.hold`), and there is no fade: a fade is ten more frames, each drawing the line. While an arrow is held a tile has no picture at all (§17).

**What it may not do.** Read a style or a size in the key's frame (`Place` remembers what it wrote; the wall's title is measured on a canvas). Create nodes in a move, the first pass through the pool aside. Reach outside its own tile.
