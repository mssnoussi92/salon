// The focus engine's public types (US-11a design PR; ADR-0006 §2; 03 §3.4.6; 05 §5.3–§5.5).
// FE-1's own API, not a CORE-01 contract: ports/input.ts leaves FocusNodeSpec and FocusEngine to
// this PR. packages/focus/DESIGN.md explains the model and lists what changed from 03 §3.4.6.
// Framework-free: Preact components reach the engine through the hooks in
// packages/ui/src/shell/focus (DESIGN.md §9). Imports core ports only (depcruise `focus-below-ui`).
import type { InputAction, InputEvent, Logger, ReadableStore } from '@salon/core/ports';

/**
 * A node's ID, unique among the registered nodes. Scoped by convention: `<scope>/<local>`, one
 * scope per navigation entry (the hooks' `FocusScope` adds it), so two screens never share an ID
 * and `snapshot(scope)` and `forget(scope)` cover one screen.
 */
export type FocusId = string;

/** The six node types of ADR-0006 §2. `trap` is a modal container: a dialog, a menu, a popover. */
export const FOCUS_NODE_TYPES = ['item', 'row', 'column', 'grid', 'zone', 'trap'] as const;
export type FocusNodeType = (typeof FOCUS_NODE_TYPES)[number];

/** The interface's writing direction (`ui.dir`): 'ltr' in v0.1 and v0.2; 'rtl' with I18N-03. */
export type WritingDirection = 'ltr' | 'rtl';

/** The four arrows as they arrive: physical, the way they point on screen (05 §7.7). */
export type ArrowAction = Extract<InputAction, 'up' | 'down' | 'left' | 'right'>;

/**
 * Up and Down as they are; Left and Right become prev and next by the writing direction, so a
 * mirrored layout needs no code change (ADR-0006 §2, 05 §5.3 rule 10). Index moves and links use
 * these; free zones use the physical arrow on their measured rectangles.
 */
export type LogicalDir = 'up' | 'down' | 'prev' | 'next';

/**
 * What moved the focus. `keys`: an arrow, OK, Back. `pointer`: a hover (US-13): nodes don't scroll
 * for it. `restore`: a snapshot or a count update. `program`: the app (a screen's first focus,
 * OK on the category rail moving into the grid).
 */
export const FOCUS_SOURCES = ['keys', 'pointer', 'restore', 'program'] as const;
export type FocusSource = (typeof FOCUS_SOURCES)[number];

/** A focusable position: an item, or one index of a row, column or grid. Never a container. */
export interface FocusTarget {
  readonly id: FocusId;
  /** Set for rows, columns and grids only. */
  readonly index?: number;
}

/**
 * The element of a node: called with an index for a row, column or grid (the virtualiser's pooled
 * tile for that index, or null when it isn't rendered), and with no argument for an item or a
 * container. It must not read layout: it is called on key presses (04 §7.3).
 */
export type ElementLookup = (index?: number) => HTMLElement | null;

/**
 * An `onAction` handler's answer. `true`: consumed, the engine stops and the platform default is
 * prevented. `'native'`: the engine stops but the platform default happens (a text field being
 * edited keeps its caret keys). `false` or nothing: the next ancestor's handler, then the default.
 */
export type ActionResult = boolean | 'native' | void;

interface NodeBase {
  readonly id: FocusId;
  /**
   * The container this node sits in, a `zone` or a `trap`; omitted: the engine's root (a column).
   * A child may register before its parent: Preact runs layout effects child-first.
   */
  readonly parent?: FocusId;
  /** Position among its siblings in a 'row' or 'column' zone, smaller first. Ties and omitted values keep registration order. */
  readonly order?: number;
  /**
   * Links in logical directions: where the focus goes when it leaves this node that way (05 §5.4).
   * A link wins over the parent's layout. Its target is entered by its entry rule.
   */
  readonly next?: Partial<Readonly<Record<LogicalDir, FocusId>>>;
  /**
   * This node stands beside that sibling, line for line (the stars beside the rows of a list), not
   * after it: where the parent's layout goes from one to the next, neither is the other's.
   */
  readonly beside?: FocusId;
  /**
   * Back reached this node: the focused node first, then each ancestor up to the nearest trap
   * (05 §5.2 rows 3–7: hide the controls, a secondary pane back to the primary one, a grid back to
   * its first item, US-12 AC5). Return true to consume it. `at` is the focused position. Called on
   * the press's `down` only (a Back from `popstate` has no `up`); the engine consumes a Back's
   * `repeat` and `up` without calling it, so one press never does two things.
   */
  readonly onBack?: (at: FocusTarget) => boolean;
  /**
   * OK held for 500 ms on this node or inside it (J13; 05 §6.3): a shortcut, never the only way. The
   * same path as `onBack`. Return true when it is taken: the release then does nothing. Nobody takes
   * it: the release is a press. While a node on the path listens, a plain press acts when OK is let go,
   * not when it goes down (ok-hold.ts).
   */
  readonly onHold?: (at: FocusTarget) => boolean;
  /**
   * Every other action while the focus is on or inside this node, physical and in every phase
   * (down, repeat, up), before the engine's default (05 §7.7: the player reads Left and Right as
   * seek keys). The focused node first, then its ancestors up to the nearest trap.
   */
  readonly onAction?: (event: InputEvent, at: FocusTarget) => ActionResult;
  /**
   * Brings the new focus into view, synchronously, before the DOM focus (US-11 AC6; 05 §5.3 rule
   * 4, anchored scrolling): the virtualiser writes one transform (UI-04). Called on the focused
   * node, then on each ancestor, with every source. Must not read layout. A `pointer` target is
   * already under the pointer, so nodes normally don't scroll for it.
   */
  readonly reveal?: (at: FocusTarget, source: FocusSource) => void;
}

/** One focusable element: a button, a field, a tab, a tile outside a virtualised list. */
export interface ItemSpec extends NodeBase {
  readonly type: 'item';
}

/** Stable keys for the positions of an index node (an ItemKey, a category ID). */
export interface IndexKeys {
  /** The key at a position, or undefined if the position has none. */
  at(index: number): string | undefined;
  /** The position of a key now, or -1 if the item is gone. */
  indexOf(key: string): number;
}

interface IndexedBase {
  /**
   * How many positions, rendered or not: focus moves by index and never needs a tile in the DOM
   * (ADR-0006 §2). 0: nothing to focus yet (loading, empty); the node is skipped (05 §5.3 rule 1).
   */
  readonly count: number;
  /**
   * Where the focus lands when it enters from outside. Given: it wins (the category rail returns
   * the selected category, 05 §5.4). Otherwise the remembered position, else 0.
   */
  readonly entryIndex?: () => number;
  /**
   * With keys, memory, snapshots and count updates follow the item, not the position (05 §5.5:
   * "the focused item's ID, never its index"; US-55 AC2). Without keys they keep the position.
   */
  readonly keys?: IndexKeys;
}

/** A rail (`row`: prev and next) or a vertical list (`column`: up and down), by index. */
export interface ListSpec extends NodeBase, IndexedBase {
  readonly type: 'row' | 'column';
}

/** A poster grid by index: `count` positions in lines of `columns` (05 §5.3 rule 2). */
export interface GridSpec extends NodeBase, IndexedBase {
  readonly type: 'grid';
  /** At least 1. Changes with the layout (`FocusRegistration.update`). */
  readonly columns: number;
}

/**
 * How the focus moves between a container's children. 'row': prev and next by order. 'column':
 * up and down by order. Other directions leave the container. 'free': by geometry, from the
 * children's rectangles measured once per layout (`relayout`), for small irregular zones only
 * (forms, dialogs, settings panes; at most FREE_ZONE_MAX focusable children).
 */
export const ZONE_LAYOUTS = ['row', 'column', 'free'] as const;
export type ZoneLayout = (typeof ZONE_LAYOUTS)[number];

/** Above this, a free zone logs a warning: make it a row, column or grid (ADR-0006 §2). */
export const FREE_ZONE_MAX = 30;

interface ContainerBase {
  readonly layout: ZoneLayout;
  /**
   * The child entered the first time, or every time when `rememberLast` is false. Default: the
   * first child by order ('free': the top inline-start one).
   */
  readonly defaultChild?: FocusId;
}

/** A named area of a screen: header, rail, toolbar, a form, a button row (05 §5.3 rule 2). */
export interface ZoneSpec extends NodeBase, ContainerBase {
  readonly type: 'zone';
  /** Entering lands on the last focused child (05 §5.4). Default true. */
  readonly rememberLast?: boolean;
}

/**
 * A modal container (US-11 AC3). Registering it moves the focus inside, to `defaultChild` (the
 * safe default: Stay, Cancel); moves never leave it; Back bubbles no further than it.
 * Unregistering it returns the focus to where it was before (05 §5.2 row 2).
 */
export interface TrapSpec extends NodeBase, ContainerBase {
  readonly type: 'trap';
  /** Nothing leaves a trap. */
  readonly next?: never;
}

export type IndexedSpec = ListSpec | GridSpec;
export type ContainerSpec = ZoneSpec | TrapSpec;
export type FocusNodeSpec = ItemSpec | IndexedSpec | ContainerSpec;

/**
 * `Omit` applied to each member of a union: `Omit<IndexedSpec, 'parent'>` would keep only the keys
 * common to every member and drop `columns` (GridSpec) and `rememberLast` (ZoneSpec). The Preact
 * hooks and the virtualiser (UI-04) use this one.
 */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** What `FocusRegistration.update` may change; handlers and links are read from the spec live. */
export interface IndexedPatch {
  readonly count?: number;
  readonly columns?: number;
}

/** The handle `register` returns. */
export interface FocusRegistration {
  /**
   * Removes the node. Its memory stays, by ID, until `forget`. If it held the focus, the focus
   * moves on (DESIGN.md §8, rescue). Calling it twice, or after a newer registration of the same
   * ID replaced this one, does nothing.
   */
  unregister(): void;
  /**
   * The node's elements changed (a window render, a recycled tile, a remount): the engine moves
   * its class and the DOM focus to the element that now shows the focused position.
   */
  rendered(): void;
  /**
   * The count or the columns changed (a page arrived, a revalidation, a resize). With keys, the
   * focus and memory follow their item; without, they keep their position, clamped to the last
   * (05 §5.3 rule 8). A key that is gone keeps its position, clamped. A focused node that becomes
   * empty hands the focus on. `update({})` re-reads the keys only: call it after a re-sort with the
   * same count. Rows, columns and grids only.
   */
  update(patch: IndexedPatch): void;
}

/** The focused position in a snapshot, with its key when the node has keys. */
export interface SnapshotTarget extends FocusTarget {
  readonly key?: string;
}

/** What a container or an index node remembers. */
export type RememberedPosition =
  | { readonly id: FocusId; readonly child: FocusId }
  | { readonly id: FocusId; readonly index: number; readonly key?: string };

/**
 * The focus state of one scope, stored with its navigation entry (03 §3.6; US-11 AC2). Plain data;
 * treat it as opaque outside packages/focus.
 */
export interface FocusSnapshot {
  /** The scope it was taken for; '' is everything. */
  readonly scope: FocusId;
  readonly focused: SnapshotTarget | null;
  readonly memory: readonly RememberedPosition[];
}

export interface FocusOptions {
  /**
   * A position of a row, column or grid. Below 0, fractional or not a number: clamped down into
   * range. At or past `count`: the focus waits until `count` is above it (a page still loading).
   * Default: the node's entry position. Ignored for other nodes.
   */
  readonly index?: number;
  /** Default 'program'. */
  readonly source?: FocusSource;
}

/** The engine: one per app, created by the composition root (UI-01). */
export interface FocusEngine {
  /**
   * Adds a node. `element` gives its DOM: an item's element, a container's element (needed to
   * measure a free zone and its children), a row, column or grid's tile for an index and its
   * container for none. Without it the node moves the focus but nothing gets the DOM focus.
   */
  register(spec: FocusNodeSpec, element?: ElementLookup): FocusRegistration;
  /**
   * Moves the focus: to an item; to a position of a row, column or grid; or into a container by
   * its entry rule. A node that isn't registered yet, or has nothing focusable yet, is waited for
   * until a later `focus`, `restore` or key move. Ignored outside the topmost open trap.
   */
  focus(id: FocusId, options?: FocusOptions): void;
  /**
   * One event from the input source. Returns true if consumed (the input source then prevents the
   * platform default and later subscribers don't see it). DESIGN.md §6 lists what each action does.
   */
  handle(event: InputEvent): boolean;
  /**
   * Measures a free zone now, or every free zone with no ID: on a resize and on a change of UI
   * mode, locale or writing direction (ADR-0006 §2). Never called from a key press.
   */
  relayout(zoneId?: FocusId): void;
  /**
   * The DOM focus moved without the engine (desktop Tab, a click, a screen reader): adopt the node
   * owning `element`, found through the `data-focus-id` and `data-focus-index` attributes the hooks
   * set. No reveal, no re-focus.
   */
  followDom(element: Element): void;
  /** The focused position; null before the first focus. A move notifies once. */
  readonly focused: ReadableStore<FocusTarget | null>;
  /** What a node remembers, registered or not: the virtualiser's first window after a remount. */
  remembered(id: FocusId): RememberedPosition | undefined;
  /** The focused position and the memory under `scope` (an ID prefix); default everything. */
  snapshot(scope?: FocusId): FocusSnapshot;
  /**
   * Puts the memory back at once, and focuses the saved position when its node registers (by key
   * when the node has keys). A key move or another `focus` cancels the wait.
   */
  restore(snapshot: FocusSnapshot): void;
  /** Drops the memory under `scope`; with no scope, everything (an account switch, 05 §5.5). */
  forget(scope?: FocusId): void;
}

/** The class the engine puts on the focused element unless `focusClass` says otherwise (UI-02a draws the ring from it). */
export const FOCUS_CLASS = 'is-focused';

export interface FocusEngineOptions {
  /** Read on every arrow, so a change applies at the next key press. */
  readonly dir: ReadableStore<WritingDirection>;
  /** Default FOCUS_CLASS. */
  readonly focusClass?: string;
  /**
   * Development warnings: a duplicate ID, a link to a missing node, a free zone over
   * FREE_ZONE_MAX. IDs and counts only; never an element's text.
   */
  readonly logger?: Logger;
  /**
   * Runs `fn` after the current batch of registrations: one re-measure per free zone whose
   * children changed. Default `queueMicrotask` (Chromium 71+); tests pass a manual queue.
   */
  readonly defer?: (fn: () => void) => void;
}

/** `createFocusEngine` (engine.ts) has this type. */
export type CreateFocusEngine = (options: FocusEngineOptions) => FocusEngine;
