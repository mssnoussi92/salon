# US-11a: Focus engine

| | |
|---|---|
| Release / milestone | v0.1 M1.1 (07 §4.2 row 18) |
| Priority, size | M; L |
| Lane, author | L5 Shell, focus, design system; FE-1 |
| Reviewer | A different agent for the implementation PR; the TL reviewed the design (PR #22, approved) |
| Design PR first? | yes: PR #22 (interfaces, `it.todo` specification), merged. This brief now covers the implementation PR. |
| Brief written by, date | FE-1 for the orchestrator, 2026-12-08; review: TL |
| Status | Done (PR #29, merged 2026-12-08) |

## 1. Goal
Build the focus engine the TL approved in PR #22, so `UI-04` (virtual grids focused by index), `US-12` (Back), `US-13` (pointer) and every TV screen can register nodes with it: `createFocusEngine` in `packages/focus`, each `it.todo` turned into a passing test, and the Preact binding of DESIGN.md §9 in `packages/ui/src/shell/focus`.

## 2. Acceptance criteria (copied, not linked)
- **07 §4.2 row 18:** "**Focus engine** (`packages/focus`), **design PR first:** the tree (item, row, column, grid, zone, trap), index-based rows, lists and grids, `layout: 'free'` zones measured once per layout (`relayout`), zone memory, RTL-aware prev/next, ≥ 90 % coverage"
- **ADR-0006 §2:** node types `item`, `row`, `column`, `grid`, `zone`, `trap`; "Rows, lists and grids always move by index (`count`, `columns`)… no layout is measured on a key press"; "Zones remember their last focused child and support explicit links between zones"; free zones "measured once per layout… a key press reads only the cache… at most about 30 focusable elements"; "Left and Right are mapped to logical prev/next using the writing direction"; "Real DOM focus is used (`focus({ preventScroll: true })`)… The engine controls scrolling."
- **PRD US-11** (what the engine makes possible; screens prove them):
  - AC1 "Given TV mode, then exactly one element has the focus at any time, the focus ring meets §5.7, and the arrow keys move the focus to the next item in that direction: by position along rows, grids, lists and menus, and to the nearest control in forms and dialogs (C-8)."
  - AC2 "Given I leave a screen and come back to it with Back, then the focus returns to the item I left and the scroll position is restored."
  - AC3 "Given a dialog is open, then the focus stays inside it until it closes."
  - AC5 "Focus moves within **100 ms (P50)** on the reference TV." OD-08: no G0b session; checked at the owner's test of `WSK-01`.
  - AC6 "The focus never lands on an element that's hidden or off screen; the element scrolls into view first."
- **PRD US-12 AC5** (the hook; `US-12` and `UI-04` implement it): "Given a grid or a long list scrolled past its first row, when I press Back, then the focus jumps to the first item and the view scrolls to the top."
- **The task's checks:** every `it.todo` of PR #22 is a real, passing test; coverage of `packages/focus/src/**` ≥ 90 % lines (vitest floor 90/85); no DOM measurement in a hot path except the once-per-layout measure of free zones; a move in a 2,000-item index grid touches no more than the visible window (`element()` is asked for the new position only).
- **The TL's review of PR #22** (eight points, DESIGN.md §12): `onBack` on `down` only; a distributive omit for the hooks; scope matching `id === scope || id.startsWith(scope + '/')`; `update({ count })` with a gone key keeps the index, clamped; `followDom` ignores the engine's own focus; `focus(containerId)` tested; Back while editing stays UNVERIFIED (US-11b); `update({})` after a re-sort.
- **CORE-01 freeze:** no contract file changes; `pnpm verify`, `pnpm build`, `pnpm build:check` green.

## 3. Contracts and types
- **Frozen, consumed** (`@salon/core/ports`): `InputAction`, `InputEvent`, `ReadableStore`, `writable`, `derived`, `Logger`, `LogFields`. Unchanged.
- **FE-1's own** (approved in PR #22): `FocusEngine`, `FocusNodeSpec` and the rest of `packages/focus/src/types.ts`. Added here: `DistributiveOmit` (TL point 2), `FOCUS_ID_ATTRIBUTE`, `FOCUS_INDEX_ATTRIBUTE`, `createFocusEngine`; doc comments on `onBack` phases, `focus({ index })` and `update({})`. Binding: `FocusProvider`, `FocusScope`, `FocusZone`, `useFocusItem`, `useFocusIndexed`, `useFocusEngine`, `useIsFocused`, `useRelayout`.

## 4. Doc sections that apply
ADR-0006 §2, §4; 03 §3.4.6, §3.6; 05 §5.2–§5.5, §7.7; 04 §2.1 ("A focus move re-renders no components"), §7.3 (no layout reads in key handlers); `packages/focus/DESIGN.md`.

## 5. Files and lane
- **Wrote (L5):** `packages/focus/{DESIGN.md,src/**}`, `packages/ui/src/shell/focus/**`, one export line in `packages/ui/src/shell/index.ts`, `docs/briefs/US-11a.md`.
- **Small edits outside the lane:** `packages/ui/package.json` (workspace dependency `@salon/focus`) and its `link:../focus` line in `pnpm-lock.yaml` (written by `pnpm install`).
- **Not touched:** `packages/core` (frozen), `docs/07` (orchestrator), the shell's navigation stack and overlays (wiring: §11).

## 6. Dependencies
`CORE-01` (frozen), `FND-06` (Vitest `focus-ui` project, floor 90/85), PR #22 (design). No Gate 0 value: the engine doesn't read `backDelivery` or key maps (`US-11b`).

## 7. Test plan
- **Unit (happy-dom, `focus-ui`):** `engine.test.ts` (tree, index moves, zones, links, memory, RTL, traps), `engine-input.test.ts` (`handle()`, DOM focus, ring, reveal, `followDom`, free zones with spied layout reads), `engine-memory.test.ts` (pending focus, snapshots, restore, count updates, rescue); a manual `defer` queue; fake tile pools of 100, 2,000 and 5,000 items. `focus.test.tsx`: the binding with the real engine (scoped IDs, child-first registration, no re-registration on render, traps, the index hook, `useIsFocused`, `useRelayout`).
- **E2E:** none yet (the harness comes with `WSK-01`, L5 since OD-08).
- **Device checks** (owner, on staging, after `WSK-01`): moves feel immediate in a 2,000-item grid on both TVs; the ring is on exactly one element; Back from a details page restores the poster.

## 8. Budgets
≤ 100 ms per move (P50, US-11 AC5), UNVERIFIED on the TVs until `WSK-01`; no layout read and no component render on a key press; free zones ≤ 30 elements; the engine and the binding count toward the ≈ 20 KB gz app shell (04 §2.2).

## 9. Privacy and safety notes
No network, storage or URLs. Warnings go through the `Logger` port with IDs and counts only, never an element's text. Non-negotiables at risk: 8 (`queueMicrotask` and `focus({ preventScroll })` exist in Chromium 79; ES2019 output), 11 (the engine writes a class and `data-focus-*` attributes, never a `style` attribute).

## 10. Out of scope
The input normaliser and key maps (`US-11b`), the Back pipeline and history trap (`US-12`), the pointer (`US-13`), hold acceleration (`US-14b`), the virtualiser (`UI-04`), wiring the engine into the shell and `main.ts` (`WSK-01`, `US-12`).

## 11. Open points
- Wiring: the shell still uses `domFocusKeeper`; the engine, `FocusProvider`, a `FocusScope` per navigation entry with `snapshot`/`restore`/`forget`, dialogs as traps and the input subscription come with `WSK-01`, `US-11b` and `US-12` (DESIGN.md §11).
- `focus(id, { index })` at or past `count` waits instead of clamping to the last item (DESIGN.md §8): the TL may prefer a clamp.
- Back while editing, the Live star as a grid, `followDom` with VoiceOver: DESIGN.md §11, UNVERIFIED.
- The 03 §3.4.6 changes (DESIGN.md §10) still wait for the TL's docs PR.
