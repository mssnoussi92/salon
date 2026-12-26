# `@salon/focus`: focus engine design (US-11a), the input source (US-11b) and the history trap (US-12)

| | |
|---|---|
| Item | `US-11a` (07 §4.2 row 18; §8.1 rule 5): design PR #22 (approved by the TL), then the implementation PR |
| Lane | L5, FE-1 |
| Sources | ADR-0006 §2 (decision), 03 §3.4.6 (first sketch), 05 §5.2–§5.7 and §7.7 (rules), PRD US-11, US-12 AC5, US-13 |
| Design PR | `src/types.ts` (public API), `src/direction.ts` and `src/index-nav.ts` (two pure helpers, tested), the behaviour as `it.todo`, `src/types.test.ts` (type-level tests and three screens written with the types) |
| Implementation PR | `createFocusEngine` (`engine.ts`, `tree.ts`, `moves.ts`, `free-zone.ts`, `memory.ts`, `dom.ts`); every `it.todo` is a test (`engine.test.ts`, `engine-input.test.ts`, `engine-memory.test.ts`, with `test-harness.ts`); the Preact binding (§9); the TL's review points (§12) |
| Input source | `US-11b` (07 §4.3 row 1): `src/input/` (§13), replacing WSK-01's minimal key input in `apps/web` |
| History trap | `US-12` (07 §4.3 row 2): `src/input/history-trap.ts` (§14), owned by the input source (frozen ports/input.ts); the rest of the Back pipeline is the shell's `handle()` (§6) |

## 1. What the engine is
One framework-free object per app that owns **the** focus (05 §5.3 rule 1). Views register a logical tree of nodes; key events go to `engine.handle()`; the engine moves the focus by index or by cached geometry, puts one class and the DOM focus on one element, and asks nodes to scroll. It never reads layout on a key press (04 §7.3) and never re-renders a component (04 §2.1). It knows nothing of Preact, routes, screens or the catalogue; the Preact binding is a thin layer in `packages/ui/src/shell/focus` (§9).

## 2. Module structure
```
packages/focus/src/
  index.ts          public surface
  types.ts          node specs, FocusEngine, options, snapshot, DistributiveOmit
  direction.ts      isArrow, toLogicalDir: RTL-aware prev/next
  index-nav.ts      stepIndex, lineLength: index arithmetic shared with UI-04
  engine.ts         createFocusEngine: handle(), focus(), traps, pending focus and restore, updates, rescue
  tree.ts           node table: register/unregister, orphans waiting for their parent, order
  moves.ts          one move: index step, bubbling, links, zone layouts, entry rules, the rescue search
  free-zone.ts      measure once, the nearest-child rule and the reading order on cached rectangles
  memory.ts         remembered child/index (by key), scopes, snapshot lists, forget
  dom.ts            the focus class, focus({ preventScroll: true }), the data-focus-* attributes
  test-harness.ts   tests only: a manual defer queue, input events, rectangles, a tile pool
  input/            the input source (US-11b, §13): source.ts (keys → InputEvent, phases, mode),
                    root-attributes.ts (data-input, data-key-repeat), text-entry.ts, hold.ts,
                    types.ts; history-trap.ts (US-12, §14)
```
`focus` imports `@salon/core/ports` only (`InputEvent`, `ReadableStore`, `writable`, `Logger`; depcruise `focus-below-ui`). Size: about 770 lines of code (no comments or blank lines) without the normaliser and the types; ADR-0006 §5 estimated 600; ≥ 90 % lines and 85 % branches (vitest floor).

## 3. The tree
| Type | Holds | Focusable positions | Moves inside |
|---|---|---|---|
| `item` | one element | itself | none: every arrow leaves it |
| `row` | `count` positions | `{ id, index }` | prev/next by index |
| `column` | `count` positions | `{ id, index }` | up/down by index |
| `grid` | `count` positions in lines of `columns` | `{ id, index }` | all four, by index (§4.1) |
| `zone` | child nodes | none of its own | by `layout`: `row`, `column` or `free` |
| `trap` | child nodes | none of its own | as a zone, and nothing leaves it (§4.6) |

- **Index nodes have no child nodes.** A 5,000-poster grid is one node; a position needs no element. The virtualiser (UI-04) renders the window around the focused index and answers `element(index)` from its tile pool, or `null`.
- **Containers hold nodes.** `parent` names the container; without it the node sits in the root, an implicit `column`. Siblings are ordered by `order`, then by registration order.
- **Registration order is free.** Preact runs layout effects child-first, so a child may register before its parent; it waits as an orphan and joins when the parent arrives.
- **IDs are scoped strings**, `<scope>/<local>`, one scope per navigation entry (the hooks add it). `snapshot(scope)` and `forget(scope)` work on that prefix, so memory survives a node's unmount and two screens never collide.
- **Hidden means unregistered** (05 §5.3 rule 6). Disabled controls stay registered and focusable on TV.
- `count: 0` (loading, empty) and a container with nothing focusable are skipped by every move and entry (05 §5.3 rule 1).

## 4. Moves
### 4.1 Index nodes
`stepIndex()` is the whole rule and ships in this PR: prev/next stay on the line, Up/Down keep the column, Down onto a shorter last line lands on its last item, nothing wraps (05 §5.3 rules 2–3). `null` means the edge: the move leaves the node (§4.3). One step per `down` or `repeat` event. A held key's faster steps through a long list are the virtualiser's (US-14b, `packages/ui/src/virtual/DESIGN.md` §17): it consumes the repeats in the node's `onAction` and calls `focus()` at its own rhythm, so this rule needs no option.

### 4.2 Containers
- `row`: prev/next go to the previous or next focusable sibling by order. `column`: Up/Down. Any other direction leaves the container.
- `free`: by geometry, §5.
- **`beside`** names a sibling that this node stands next to, line for line: the stars of a list, beside its rows (`packages/ui/src/virtual/DESIGN.md` §8). The layout never goes from one of the two to the other, in either direction: Down on the last row isn't a way to the first star. Links and `focus()` still do.
- A sibling is **entered** by its entry rule: an index node on `entryIndex()` if given (the category rail's selected category, 05 §5.4), else its remembered position, else 0; a container on its remembered child (`rememberLast`, default true), else `defaultChild`, else its first child by order (`free`: the top inline-start one); recursively down to a position.

### 4.3 Bubbling and links
A move that can't happen inside the focused node goes up, one level at a time:
1. the node's own link `next[dir]`, if it names a registered node with something focusable (otherwise a warning, and on to 2);
2. the parent's layout: the adjacent focusable sibling in that direction;
3. then the same two steps for the parent, and so on to the root, or to the topmost trap, which nothing leaves.

At the root edge the arrow does nothing but is still consumed, so the page never scrolls natively. Links are logical (`prev`, `next`) so 05 §7.7's "Left from column 1 → rail" mirrors itself. Example, Movies (S11): `content` (row: `rail`, `main`), `main` (column: `toolbar`, `grid`). Left from grid column 1: grid edge → `content` row → `rail`, entered on the selected category. Up from grid line 1: `main` column → `toolbar`. Up from the toolbar: `main` edge → `content` (row, no Up) → root column → header.

### 4.4 Memory
Every container on the path of a move remembers the child it went through; every index node remembers its position and, with `keys`, the key there. Memory is keyed by node ID and outlives the node (a remount, a Back), until `forget`. "Down from a tab returns to the content's remembered zone" (05 §5.4) falls out of it.

### 4.5 Right-to-left
`toLogicalDir()` turns Left/Right into prev/next by `options.dir`, read at each key press (05 §5.3 rule 10). Index moves, zone layouts and links use logical directions; free zones use the physical arrow on rectangles that CSS has already mirrored. `onAction` always gets the physical event: the player's seek and zap keys stay physical (05 §7.7).

### 4.6 Traps
Registering a trap moves the focus to its `defaultChild` (the safe default: Stay, Cancel) and records the previous focus. Moves never leave it, `focus()` outside the topmost trap is ignored, and Back bubbles no further than it (§6). Unregistering it (the overlay layer unmounts it) returns the focus to the recorded position if it still exists, else the rescue rule (§8). Traps stack, last in first out. Preact unmounts parent first and registers child first, so nesting decides, not the order of the calls: unregistering a node closes every open trap at or below it (a dialog with its menu still open, a screen with a popover) and the focus goes back to where it was before the outermost of them opened; a trap that registers around a trap already open goes below it, so the innermost stays on top.

## 5. Free zones (`layout: 'free'`)
- **Measured once per layout** (ADR-0006 §2): `relayout(zoneId)` reads the zone's rectangle and each child's (`element()`), and caches the children **relative to the zone**, so a transform or a page scroll that moves the whole zone keeps the cache valid. A zone that scrolls its own content must be a `column` instead.
- **When:** automatically, once per batch (`options.defer`, default `queueMicrotask`), after children register or unregister; by the shell with `relayout()` (all) after a resize or a change of UI mode, locale or direction, in the frame after the re-render; by a view with `useRelayout` when its layout changes for a reason the engine can't see (an error line appears under a field). **Never in `handle()`.**
- **The nearest-child rule:** candidates lie entirely beyond the current child's edge in the arrow's direction; those that overlap it on the cross axis come first; then the smallest edge-to-edge distance plus the cross-axis distance between centres; ties by order. One that stands `beside` the current child (§4.2) is no candidate. No candidate: the edge, so the move bubbles (§4.3).
- A child without an element at measure time is unreachable by geometry until the next measure. A stale cache gives a wrong move, never a slow one (ADR-0006 consequences). More than `FREE_ZONE_MAX` (30) children logs a warning.

## 6. Input: from the input source to the engine
```ts
// apps/web/src/app.ts (WSK-01, US-11b, US-12): the controller subscribes first (03 §3.4.10), then this
const engine = createFocusEngine({ dir: i18n.dir, logger });
const shell = createShell({ engine, exit: () => input.exit(), … });
input.subscribe((event) => { press(event); return shell.handle(event); });
// shell.handle: engine.handle(event); a `back` it didn't consume goes on (03 §3.6 steps 2–4: the top
// dialog, the screen below with its snapshot and focus, "Leave Salon?"); every phase of a `back` is
// consumed, and after its `down` the shell writes the address again (§14).
```
`handle()` returns true when it consumed the event (the input source then prevents the platform default, ports/input.ts). Per action:

| Action | What `handle()` does |
|---|---|
| any but `back` | First `onAction(event, at)` on the focused node, then each ancestor up to the nearest trap or the root. `true` → consumed. `'native'` → stop, return false (the platform default happens: a text field being edited). None is called while the focus is outside the topmost trap (a trap open with nothing focusable yet): nothing behind an overlay acts on a key. |
| arrows, `down`/`repeat` | One move (§4). Consumed even at an edge, where a `down` (not a `repeat`) puts `data-focus-nudge` (`left`, `right`, `up`, `down`) on the focused element for 150 ms: `focus-ring.css` moves its frame that way and back (05 §2.9). With nothing focused: the root's entry. A key move cancels a pending `focus` or `restore`. |
| arrows, `up` | Not a move: false. |
| `ok` | `down`: `element.click()` on the focused position, consumed; one activation path for keys, pointer and touch, buttons keep `onClick`. `repeat` and `up`: consumed, so a native Enter or Space activation never doubles it. Not rendered: consumed, nothing. |
| `ok`, held (J13; 05 §6.3) | Only while the focused node or an ancestor, up to the nearest trap, has `onHold(at)`. The `down` then waits. Let go before 500 ms (`OK_HOLD_MS`): it is a press, and the nodes get the `down` and the `up` together. Held longer: `onHold` on the focused node, then outward, until one returns true, once, on the first `repeat` past 500 ms, or at the release of a remote that never repeats; the release then does nothing. Nobody takes it: the release is the press. The focus moved under the key: neither. No timer (`src/ok-hold.ts`). The pressed look doesn't wait: it hears the key before the engine does. |
| `back` | `down`: `onBack(at)` on the focused node, then each ancestor up to the nearest trap (05 §5.2 rows 3–7: hide controls, back to the primary pane, a grid to its first item); none while the focus is outside the topmost trap. Unconsumed → false, and the shell closes the overlay, pops the screen or asks "Leave Salon?" (03 §3.6). `repeat` and `up`: consumed, nothing called, so one press never does two things (a grid jumps to its top on `down`, and its `up` doesn't reach the shell) and holding Back never pops several screens. A Back from `popstate` or the launcher has no `up` (ports/input.ts). |
| media, colour, digits, `menu`, channels | No default: false unless an `onAction` consumed it (the player, US-14a). |

The engine runs on desktop too (US-11 AC4); the key map (US-11b) decides which keys become actions, and the ring is drawn by CSS per UI mode (05 §2.8). Pointer hover (US-13) calls `engine.focus(id, { index, source: 'pointer' })`; a following arrow continues from there.

## 7. DOM focus, the ring and scrolling
One move, synchronously: `reveal(at, source)` on the focused node, then each ancestor (UI-04 writes one transform for anchored scrolling, 05 §5.3 rule 4; US-11 AC6) → the class moves from the previous element to `element(index)` → `element.focus({ preventScroll: true })` (Chromium 64+, iOS 15+) → the `focused` store notifies once. If the position isn't rendered yet, the store changes now and the class and DOM focus follow at that node's `rendered()`, which the virtualiser calls after each window render (and which also moves the class when a recycled tile now shows another index). `followDom(el)` adopts the node of an element the browser focused by itself (desktop Tab, a screen reader), through the nearest `data-focus-id` (an item's element, a list's container) and, inside it, the nearest `data-focus-index` (a tile), with no reveal and no re-focus (05 §5.3 rule 9, §5.7). The `focusin` of the engine's own `focus()` call names the position that is focused already: `followDom` then does nothing and the store doesn't notify. Containers, unknown IDs and indexes outside `0..count-1` are ignored.

## 8. Pending focus, snapshots, count updates, rescue
- **Pending:** `focus(id)` on a node that isn't registered or has nothing focusable yet waits; the current focus stays until the target can take it (OK on the rail while the grid loads). A later `focus`, `restore` or key move cancels it. `focus(id, { index })`: an index below 0, fractional or not a number is clamped down into range; an index at or past `count` waits until `count` is above it (the page with it may still be loading). `focus(containerId)` enters the container by its entry rule.
- **Snapshots** (03 §3.6; US-11 AC2; 05 §5.5): before a push, the navigation stack stores `engine.snapshot(scope)`; on Back it remounts the screen and calls `engine.restore(snapshot)`, which puts the memory back at once (so `remembered(id)` gives the virtualiser its first window) and focuses the saved position when its node registers, **by key** when the node has keys, else the same index, clamped. While it waits, the focus sits on the scope's entry if it has one (05 §5.3 rule 1). A menu's opener that goes while the menu closes (its choice took it away) is not waited for: the focus stays on the scope's entry, also when the opener comes back later. `forget(scope)` when an entry is dropped; `forget()` on an account switch (05 §5.5).
- **Count updates** (`registration.update`): with keys, the focus and every memory follow their key (US-55 AC2); a key that is gone keeps its index, clamped, and takes the key now there (05 §5.3 rule 8, as `restore()`); without keys, the same position, clamped to the last. `columns` changes keep the index. `update({})` re-reads the keys only: the Movies sort (same count, new order) calls it and the focus follows its item; whether a sort should rather start on the first item is the feature's choice (US-26), which then calls `focus(id, { index: 0 })`. Nothing else moves the focus in the background.
- **Rescue:** when the focused node unregisters or becomes empty, the focus goes to the sibling now at its place, else the previous one, else up the tree. A pending `focus` or `restore` takes over as soon as its target can take the focus.

## 9. Preact binding (`packages/ui/src/shell/focus/`, L5)
```tsx
/** Under AppContext (UI-01): makes the engine and the current parent available. */
export function FocusProvider(props: { engine: FocusEngine; children: ComponentChildren }): VNode;
/** One per navigation entry: registers a column zone whose ID is the scope; IDs below become `<scope>/<id>`. */
export function FocusScope(props: { scope: string; children?: ComponentChildren }): VNode;
/** A zone or a trap (`type`, default 'zone'): renders its element (data-focus-id), registers it, is the parent of what's inside. */
export function FocusZone(props: FocusZoneProps): VNode;   // the zone or trap spec without parent, plus as, class, children
/** An item: the ref callback for its element (a button, a field, a tab, a tile outside a virtual list). */
export function useFocusItem(id: string, spec?: Omit<ItemSpec, 'id' | 'type' | 'parent'>): (el: HTMLElement | null) => void;
/**
 * A row, column or grid for VirtualList and VirtualGrid (UI-04). `ref` goes on the list's container;
 * `element(index)` answers from the tile pool. The handle is stable across renders; its calls do
 * nothing before the layout effect has registered the node.
 */
export function useFocusIndexed(spec: DistributiveOmit<IndexedSpec, 'parent'>, element: (index: number) => HTMLElement | null): {
  ref: (el: HTMLElement | null) => void;
  rendered(): void;                       // after each window render
  update(patch: IndexedPatch): void;      // count or columns changed
};
/** The engine and the view's scope: `engine.focus(scoped('grid'))` (OK on the rail). */
export function useFocusEngine(): { engine: FocusEngine; scoped(id: string): FocusId };
/** Rare: a component that must re-render on focus (a tab that selects after 350 ms, UX-5). */
export function useIsFocused(id: string): boolean;
/** A free zone whose layout changed for a reason the engine can't see; not on mount (the engine measures a new zone). */
export function useRelayout(zoneId: string, deps: readonly unknown[]): void;
```
Rules: the hooks scope every ID they pass on (`id`, `parent`, `defaultChild`, `next` targets), so views write local IDs; a `FocusZone` doesn't add a scope, only `FocusScope` does, and a scope is a whole ID (not added to an outer one); `useFocusIndexed` and `FocusZone` use `DistributiveOmit` (types.ts), because `Omit` over a union keeps only the common keys and drops `columns` and `rememberLast` (TL review); the parent comes from the nearest `FocusZone`; register in `useLayoutEffect` (before paint), unregister in its cleanup; an index node's `ElementLookup` answers its container for no index and the pooled tile for an index; the spec passed to the engine is one stable object whose getters read the latest props from a ref, so a re-render never re-registers and handlers are always current; `count` and `columns` changes go through `registration.update()` in a layout effect; elements carry `data-focus-id` (tiles: `data-focus-index`) for `followDom`, and tiles get `tabIndex={-1}`. A focus move re-renders nothing: only `useIsFocused` subscribers re-render.

```tsx
// Movies (S11), 05 §5.4: Left from grid column 1 → rail on the selected category; Up from line 1 → toolbar.
<FocusZone id="content" layout="row" defaultChild="rail">
  <CategoryRail id="rail" order={0} />            {/* VirtualList: column, entryIndex = selected category */}
  <FocusZone id="main" layout="column" order={1}>
    <FocusZone id="toolbar" layout="row"><SortButton /></FocusZone>
    <PosterGrid id="grid" />                       {/* VirtualGrid: grid, keys = ItemKeys, onBack = US-12 AC5 */}
  </FocusZone>
</FocusZone>
```

## 10. Changes from the 03 §3.4.6 sketch (for the TL, to fold into 03)
1. `register` returns a `FocusRegistration` (`unregister`, `rendered`, `update`) instead of an `Unregister` function: the virtualiser needs `rendered()` and `update()` on the same node.
2. Specs are a discriminated union per type: `count` only on rows, columns and grids; `columns` required on grids; `layout` required on containers, now `'row' | 'column' | 'free'` (the sketch's `'index'` is what rows, columns and grids always are); `next` impossible on a trap.
3. Added: `order`, `entryIndex`, `keys` (memory by ID, 05 §5.5), `defaultChild`, `onAction` (with `'native'`), `reveal`; `onBack` receives the focused position.
4. `focused` is `ReadableStore<FocusTarget | null>` (null before the first focus).
5. Added `followDom`, `remembered` and `forget`; `snapshot(scope)` takes a scope; `relayout()` without an ID measures every free zone.
6. `FocusSource` adds `'program'` (a focus the app asks for).

## 11. Open points
- **The Live channel list's star** (05 §5.4: "Right on a row → its star") as a two-column `grid` (Up/Down then stay on the stars) or a `column` with a per-row second part? Proposed: the grid, no new concept. US-19 decides. FE-2.
- **Text fields:** "Editing: owned by the keyboard" (05 §6.2). Proposed: the field's `onAction` returns `'native'` while editing; how the system keyboard's open/closed state is known on the TVs is UNVERIFIED (the owner's device test). FE-1 with US-02.
- **Back while a text field is being edited** (05 §5.2 row 1): `onBack` can't answer `'native'` and `handle()` answers true or false only, so "keep the platform default and the shell does nothing" can't be said for Back. On the TVs the system keyboard probably takes Back itself: UNVERIFIED, with US-02. US-11b: Escape and 461 are not typing keys, so Back acts from a focused field (§13); if a TV delivers Back to the page while its keyboard is open, the input source is where to hold it back; the types don't change (TL review point 7).
- **Wiring into the shell:** done. The engine, `FocusProvider`, a `FocusScope` per navigation entry with `snapshot(scope)` / `restore()` / `forget(scope)`, and dialogs as traps came with WSK-01; the input source with US-11b; the Back pipeline (`shell.handle`) and the history trap with US-12 (§6, §14).
- **A trap that opens while a `restore()` waits** takes its place as the pending focus: once the trap closes, the restored node's later registration no longer takes the focus (PLT review of #29). An edge case; US-12 decides whether the navigation stack restores after the overlay closes or the engine keeps both.
- **`focus(id, { index })` past the final count** waits silently until the next key move (§8): right for a page still loading. A debug log, or a clamp once the node says it has loaded everything, may help later (PLT review of #29; UI-04 or US-12).
- **Grid `columns` per UI mode** come from UI-04's tile sizes; `update({ columns })` on resize is UI-04's job.
- **`followDom` with VoiceOver** on the iPhone (touch mode) is UNVERIFIED; it may only matter on desktop.
- **Performance:** ≤ 100 ms per move (US-11 AC5) on the TVs is UNVERIFIED until the owner's test of `WSK-01` (OD-08: no G0b session); the nightly Chromium 79 self-test (04 §6.6) times 20 moves.

## 12. The TL's review of the design (PR #22) and where each point went
1. **Which key phases call `onBack`:** `down` only; a Back's `repeat` and `up` are consumed without calling it (§6). Test: "back acts on down only".
2. **The §9 sketch dropped fields:** `DistributiveOmit` in `types.ts`, used by the hooks (§9).
3. **Scope matching:** `id === scope || id.startsWith(scope + '/')` in `snapshot`, `forget` and the restore wait (`memory.ts`). Test: `s1` never takes `s10/…` or `s1x`.
4. **`update({ count })` when the focused key is gone:** the same index, clamped (§8). Test.
5. **`followDom` ignores the engine's own focus** (§7). Test with a real `focusin` listener.
6. **`focus(containerId)`** enters by the entry rule (§8). Test.
7. **Back while editing:** UNVERIFIED, US-11b (§11). No type change.
8. **A re-sort with the same count:** `update({})` re-reads the keys (§8). Test.

## 13. The input source (US-11b, `src/input/`)
`createInputSource(options)` implements the `InputSource` port for the web (ADR-0006 §1; 03 §3.4.6). The composition root builds it in step 5, before the PlaybackController and the focus engine subscribe (03 §3.4.10): subscribers are called in subscription order, so the controller's idle count sees every key, even one the engine consumes (core/app/playback/DESIGN.md §15).

```ts
const keyMap = keyMapFor(device);                          // PLT-03 data, core/capabilities
const input = createInputSource({
  document, window,
  keys: (key) => actionForKey(keyMap, key),                // focus imports ports only (03 §3.1)
  clock,                                                   // monotonic() for at and heldMs; after() for timers
  mode: INITIAL_INPUT_MODE[uiMode],                        // tv: keys, touch: touch, desktop: pointer
  keyLog: (entry) => keyTest?.(entry),                     // Diagnostics' key test, while it is open (US-52b)
});
```

| Concern | Rule |
|---|---|
| Keys | `keydown` and `keyup` on the document (bubble phase, so a field's own handler runs first). The key map's lookup: by `key`, then `kc:<keyCode>`; a key mapped to `back` counts only where the profile takes Back from `keydown` (PLT-03). |
| Phases | `down`, then `repeat` for each event the browser flags `repeat`, then `up`. **Chromium on Android flags none** (its web view neither, read in its source): each repeat is one more `keydown`. So a `keydown` whose key has had no key-up is a `repeat` too, from a key that says its key-ups (the arrows and OK count as one, any other by its own code, so a Back that says none stays one press each) and for as long as it isn't silent for more than 1 s (`HELD_SILENCE_MS`; then its key-up was lost), by the browser's own time for the events: a page that was busy reads them late. A key is told apart by its code (by its name when the code is 0), because webOS may name the same key `'Unidentified'` on its down and `''` on its up. A `repeat` whose down came before the page listened starts the press; a `down` (in a text field too) replaces a press whose key-up never came, without an `up` for the lost one (US-42: a seek that commits on release sees that press end only through the next press, so it must not wait on the lost one); an `up` without its press is no event. A remote whose arrows say their key-ups and whose OK doesn't would lose quick presses of OK, less than 1 s apart, all but the first: no such remote is known. A press belongs where its `down` came: a press of the app's keeps its repeats and its `up` even when its own action moved focus into a text field before they came (a Back that returns to the search field), and a key of the field's stays the field's (below). What each TV sends is UNVERIFIED; the key log notes an unflagged repeat as a `repeat`. |
| When | `at` is when the key came, by the browser's own time for the event (`timeStamp`), not when the page read it: the rail of categories waits by the remote's pace (`packages/ui/src/shell/tv/rail.ts`), and to a page that was busy a press read late looks close to the next one. A stamp after now, or more than 5 s before it (`LATE_MS`; an event made by an app can carry 0), isn't the clock's: then it is now. |
| Hold | Every event carries `heldMs`, from the press's first event. `holdStage(heldMs, thresholds)` turns it into a step: the VOD seek's 10, 30 and 60 s (US-42, `[1000, 3000]`), the paces of a race through a long list (US-14b, `RACE` in the virtualiser). |
| Consumption | The first subscriber that returns true consumes; later ones don't see the event; its default is prevented. A press consumed on its `down` keeps its repeats and `up` prevented too, so a Space that toggled play/pause never clicks the button under it on key-up. A listener unsubscribed by an earlier one isn't called for that event. |
| Text fields | In an element that takes typed text (`isTextEntry`), a key that edits text (one character, Backspace, Delete, a `Dead` accent, an IME's `Process`) or an IME composition (`isComposing`, keyCode 229) stays with the field: no action, no key-log entry, no mode change. Arrows, Enter, Escape and 461 still act. Any other key pressed there with no action (Tab, a modifier, a shortcut) is not logged either; Tab still makes the mode `keys`. Each key pressed in a field is the field's until its key-up: its repeats and key-up are dropped wherever they land (no event, no log), because focus may leave the field while it is still held (Enter commits the field, Tab moves on). A window `blur` keeps that set (a typed key still held when the window comes back stays the field's); a key leaves it on its key-up or on its next `down`. |
| Shortcuts | A key with Ctrl, Alt or Meta is the browser's: no action, default kept (Alt+← is the browser's Back, which US-12's trap catches). |
| Blur | The window's `blur` ends each held key with an `up` (a seek commits on release; the `data-key-repeat` tail starts). |
| Mode | `mode` (ReadableStore) and `data-input` on `<html>`: `keys` on a keydown (not a bare modifier, a shortcut or typing); `pointer` on a mouse press, a real mouse move (Chromium sends a `pointermove` when content scrolls under a still pointer: same position, no change) or a wheel; `touch` on a touch or a pen. focus-ring.css hides the ring for `data-input='touch'` in any UI mode and for the mouse on the desktop (05 §2.8); the LG pointer keeps it. |
| Repeat cue | `data-key-repeat` on `<html>` from an arrow's first `repeat`, set before the subscribers see it, until 100 ms after its `up`; tokens.css makes motion instant meanwhile (05 §2.9). With no repeat and no `up` for 1 s it goes anyway (a lost key-up). Only arrows. |
| Key log | Each key received, mapped or not: every `down` and `up` and the first `repeat` of a press, with its action and whether it was consumed (`KeyLogEntry`). Nothing pressed in a text field unless it is an action, nor the repeats and key-up of a key pressed there, wherever they land; no orphan key-up in a field; not the `up` a blur makes. The root hands it to Diagnostics' key test and to nothing else: no key is recorded while the test isn't open (US-52 AC5, US-52b); CORE-14 keeps the test's last 50. |
| Not here | The launcher's `salonhost` Back (US-18d; it joins §14's pairing), media keys' meaning in the player (US-14a), pointer hover focus (US-13). |

## 14. The history trap (US-12, `src/input/history-trap.ts`)
The frozen port gives the trap to the input source (ports/input.ts): the router only calls `replaceState`, and nothing else in the app touches the history. ADR-0006 §4: Salon keeps its own screen stack and adds **at most one** entry to the tab's history (US-12 AC4).

| Concern | Rule |
|---|---|
| Entries | At start the current entry becomes the **base**: `replaceState({ salon: 'base', depth }, '')`, the address kept. At the first input the **trap** goes on top: `pushState({ salon: 'trap', depth: depth + 1 }, '')`, the address kept; the router then writes the screens into it. `depth` counts Salon's own entries in the tab (Leave steps past them). States hold a kind and a number, never a URL, ID or credential. |
| When it goes in | At the first input that Chrome counts as one: a `keydown`, the end of a tap (`pointerup`), a `click`. Chrome skips on Back an entry a page pushed before any input (the history manipulation intervention); once the page has had one, a push in `popstate` is fine (UNVERIFIED on the TVs and the launcher WebView, GA-3). It stays in until a Back takes it off; an input never pushes a second one. |
| A Back off it | The browser's Back button, Alt+← (a shortcut: the key is the browser's, its history step the app's), the Android back gesture and a TV browser's history Back step from the trap to the base: a `popstate` whose state is the base. The trap is pushed again **before** the subscribers run, then one `back` goes out: phase `down`, no `up`, `heldMs` 0, `source` the input mode of the moment (the phone's `touch`), no `raw`. A profile without `popstate` in `backDelivery` only pushes it again. |
| One press, one `back` | A key that delivers `back` (Escape, 461) starts a wait: the next `popstate` is that press's second delivery (a TV browser may add one): it pushes the trap again and gives no `back`. The wait ends at the next key press, at that `popstate`, or after `BACK_PAIR_MS` (2 s, generous for a slow TV); a browser Back that soon after Escape is lost (rare). |
| The address | A pushed-again trap carries the base's address (the browser went back to it): the shell writes the top screen into it after every `back`'s `down`, consumed or not (`shell.handle`), so a reload reopens the right screen. |
| A reload | The browser keeps the entry and its state. On the trap, it becomes the base (`depth` kept): the base below belongs to the page before the reload, and going back to it would load the app again. The next input pushes a trap above it. |
| Leave | `exit()` (`Platform.exit` on the web, from "Leave Salon?"): the trap is the last entry, so `history.length > depth + 1` means a page came before Salon: `go(-(depth + 1))` and the page goes (true). Otherwise Salon opened the tab (a home-screen shortcut on the phone): `go(-depth)` back to Salon's first entry, and the trap is **let go**: the device's next Back key is the browser's (no action, default kept), and its next history Back leaves (Chrome on Android closes the tab or returns to the launcher); false, and the shell's toast says "Press Back again to leave Salon." Any other input means the user stayed: the trap goes back in. The LG's Leave is WOS-03 (UNVERIFIED). |
| Other entries | A `popstate` onto the trap (Forward after Leave let go) puts it back in force, no `back`. One onto an entry that isn't Salon's (a fragment typed into the address bar) gives no `back`; the next input pushes a trap above it. `pageshow` (the back-forward cache) reads the entry again and ends a Leave under way. A `pushState` the browser refuses (Safari's rate limit) is caught: that Back still counts, the next one is the browser's until an input pushes again. |
| Key log | A `popstate` that reached the trap is logged with `delivery: 'popstate'`, no key, with `action: 'back'` when it became one, so the owner's test shows how each device delivers Back (GA-3). |
| Tests | `history-trap.test.ts` (a stand-in tab: documents, `popstate` on `window`); `packages/ui/src/shell/back.test.tsx` (the chain, AC5 on a real grid, the browser's Back in the player); `apps/web/src/app.test.ts` (the root); `app.browser.test.ts` (Chromium, the mock provider: a `popstate` releases a live stream). |

