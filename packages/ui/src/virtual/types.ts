// The public API of VirtualGrid and VirtualList (UI-04; DESIGN.md). FE-1's own, not a CORE-01
// contract: their props, how a tile is rendered, and how a screen model's Cached list reaches them
// (DESIGN.md §9).
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult, FocusTarget, LogicalDir } from '@salon/focus';
import type { ComponentType, VNode } from 'preact';
import type { GridLayout, ListLayout } from './geometry.ts';
import type { PaintedTiles } from './painted.ts';
import type { IndexRange } from './window.ts';

/**
 * What a tile spreads on its control (a `button` or an `a`): that element becomes the focus target
 * the engine rings, focuses and clicks on OK (focus DESIGN.md §6–§7).
 */
export interface TileControl {
  /** The pool's ref for the slot: `element(index)` answers with this element. */
  readonly ref: (element: HTMLElement | null) => void;
  /** Off the Tab order: the engine moves the focus (focus DESIGN.md §9). */
  readonly tabIndex: -1;
  /** The index the tile shows now, read by `followDom` (FOCUS_INDEX_ATTRIBUTE). */
  readonly 'data-focus-index': number;
}

/**
 * What a tile spreads on its second control (the star of a channel row) when the list has a
 * `second` target. `data-focus-id` names the second node, so `followDom` and a tap find that node
 * and not the list's (focus `domTarget` takes the nearest `data-focus-id`, the element included).
 */
export interface SecondTileControl extends TileControl {
  readonly 'data-focus-id': string;
}

/**
 * A tile: one control (two with a list's `second` target), named from its visible content
 * (05 §7.3), provider text through UI-03's `ProviderText` (a `<bdi dir="auto">`). It renders the
 * same element types whatever the item, so a recycled slot is patched in place (DESIGN.md §7). It
 * never measures and holds no timer. The component itself keeps its identity across renders (see
 * `VirtualProps.Tile`).
 */
export interface TileProps<T> {
  readonly item: T;
  /** Its position in `items`, from 0. */
  readonly index: number;
  readonly control: TileControl;
  /**
   * Present when the list has a `second` target: the tile spreads it on its second control, after
   * `control` on the inline axis, and renders that control for every item (DESIGN.md §8).
   */
  readonly second?: SecondTileControl;
}

/**
 * A second focus target on every tile of a vertical list (05 §4.6, §4.11.3: "Right on a row
 * focuses its star; OK toggles the favourite", US-25 AC1). The list registers a second `column`
 * node that shares its count, keys, window, pool and reveal, linked prev/next with the list's and
 * entered at the row's index (DESIGN.md §8).
 */
export interface SecondTarget {
  /** The second node's local ID; the binding scopes it like `id`. */
  readonly id: string;
}

/** A skeleton tile while the first data loads (05 §4.14): never focusable, `aria-hidden`. */
export interface PlaceholderProps {
  readonly index: number;
}

/** The list's accessible name: catalogue text, or the ID of a visible heading (the toolbar title). */
export type ListName = string | { readonly labelledBy: string };

/** What VirtualGrid and VirtualList share. */
export interface VirtualProps<T> {
  /** The focus node's local ID; the binding scopes it (`<scope>/<id>`). */
  readonly id: string;
  /**
   * One open category's items, as the screen model holds them (`Cached<ItemSummary[]>.data`,
   * 03 §3.5). A new array is a new list: a revalidation swaps it and the focus follows its key.
   */
  readonly items: readonly T[];
  /** Unique within `items`: an ItemKey, a category ID. Focus memory and anchoring follow it. */
  readonly itemKey: (item: T) => string;
  /**
   * Rendered once per slot in the window; see TileProps. It must keep its identity across
   * renders: a module-level component that reads the model through context, or one created once
   * per model (`useMemo`). An inline arrow is a new component type on every render of the screen,
   * so Preact remounts every slot and the DOM focus is lost (DESIGN.md §9).
   */
  readonly Tile: ComponentType<TileProps<T>>;
  /**
   * The TV (transform model): tiles drawn without Preact, one layer for each line of them, and a focus
   * that is a layer of its own (DESIGN.md §18; painted.ts). `Tile` is not rendered then. It keeps its identity
   * across renders, like `Tile`; the other modes ignore it.
   */
  readonly painted?: PaintedTiles<T>;
  /** The list's accessible name, on its `role="list"` element (05 §7.3). */
  readonly label: ListName;
  /** True while `items` is empty because the first load is running: placeholders fill a screen. */
  readonly loading?: boolean;
  /** Keeps its identity across renders, like `Tile`. */
  readonly Placeholder?: ComponentType<PlaceholderProps>;
  /**
   * The position pill's text, from the feature's catalogue, its numbers grouped by UI-03's
   * `number` format: (1240, 5000) → "1,240 of 5,000", "1 240 sur 5 000" (05 §7.6). Omitted: no
   * pill, and a held key goes one item a repeat however long the list is (DESIGN.md §17).
   */
  readonly pillText?: (position: number, total: number) => string;
  /** On the TV's rebuilt screens (UI-21): a held arrow steps 20 times a second, not 8 (`BRISK`, §17). */
  readonly brisk?: boolean;
  /**
   * On the TV's rebuilt screens (UI-21): a finger moves the view to the px, and a cursor held at the
   * screen's edge glides it, in this list's own column (shell/pointer-scroll.ts; DESIGN.md §11).
   */
  readonly byHand?: boolean;
  /** Focus node fields, passed to `useFocusIndexed` and read live (focus DESIGN.md §9). */
  readonly order?: number;
  readonly next?: Partial<Readonly<Record<LogicalDir, string>>>;
  readonly entryIndex?: () => number;
  /** Runs before the built-in Back to the start (US-12 AC5); true consumes the press. */
  readonly onBack?: (at: FocusTarget) => boolean;
  /** OK held on an item (J13); with it, a plain OK acts when the key is let go (focus/src/ok-hold.ts). */
  readonly onHold?: (at: FocusTarget) => boolean;
  /** Runs after the virtualiser, which keeps the repeats of an arrow that races (DESIGN.md §17). */
  readonly onAction?: (event: InputEvent, at: FocusTarget) => ActionResult;
  /**
   * The view left its first line (true) or is back on it (false): the TV header slides (05 §3.2).
   * The height the header gives back never says false by itself (DESIGN.md §11).
   */
  readonly onScrolled?: (scrolled: boolean) => void;
  /** The visible indexes changed, after the render: now/next for the rows on screen (US-19). */
  readonly onVisible?: (range: IndexRange) => void;
  /**
   * New items above the first line show at once while the view is at its top; else the first visible
   * item keeps its place (DESIGN.md §5), and they are out of sight above it (US-71).
   */
  readonly topStays?: boolean;
  readonly class?: string;
}

/** A poster grid: focus node type `grid`, columns from the layout. */
export interface VirtualGridProps<T> extends VirtualProps<T> {
  /** Fixed sizes for the current UI mode (`POSTER_GRID[mode]`); a new object re-measures. */
  readonly layout: GridLayout;
}

/** A vertical list (`axis: 'block'`, focus type `column`) or a rail (`axis: 'inline'`, type `row`). */
export interface VirtualListProps<T> extends VirtualProps<T> {
  /** Fixed sizes for the current UI mode (`CHANNEL_LIST[mode]`); a new object re-measures. */
  readonly layout: ListLayout;
  /** A second control on every tile, on its own `column` node after the list's. Block axis only. */
  readonly second?: SecondTarget;
}

/** `VirtualGrid` (virtual-grid.tsx) has this type. */
export type VirtualGridComponent = <T>(props: VirtualGridProps<T>) => VNode;
/** `VirtualList` (virtual-list.tsx) has this type. */
export type VirtualListComponent = <T>(props: VirtualListProps<T>) => VNode;
