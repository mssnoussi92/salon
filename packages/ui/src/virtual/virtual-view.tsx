// The core of VirtualGrid and VirtualList (UI-04; DESIGN.md §3–§13). It measures the viewport once
// per layout, registers one index node (two with a list's second target), writes the offset from
// the focus (`transform`) or follows the browser's scroller (`native`), and renders a window of a
// fixed tile pool. A focus move inside the window renders nothing (04 §2.1) and no key press reads
// layout (04 §7.3).
import { writable, type Clock, type InputEvent, type Unsubscribe } from '@salon/core/ports';
import {
  FOCUS_ID_ATTRIBUTE,
  FOCUS_INDEX_ATTRIBUTE,
  KEY_REPEAT_ATTRIBUTE,
  type ActionResult,
  type ArrowAction,
  type FocusEngine,
  type FocusId,
  type FocusSource,
  type FocusTarget,
  type IndexKeys,
  type LogicalDir,
  type WritingDirection,
} from '@salon/focus';
import { Component, type ComponentType, type VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import { useApp, useImagePipeline } from '../shell/context.ts';
import {
  useFocusEngine,
  useFocusIndexed,
  type FocusIndexedHandle,
  type FocusIndexedProps,
} from '../shell/focus/index.ts';
import {
  contentSize,
  lineCount,
  lineOf,
  resolveGeometry,
  tilePosition,
  trackShift,
  type Geometry,
  type VirtualLayout,
} from './geometry.ts';
import { listKeys } from './keys.ts';
import { nextPill, PILL_HIDDEN, PILL_MIN_COUNT, type PillEvent, type PillState } from './pill.ts';
import { assignSlots, keepPool } from './pool.ts';
import { PositionPill } from './position-pill.tsx';
import { Race, RACE, raceLines, type Remote } from './race.ts';
import type {
  SecondTarget,
  SecondTileControl,
  TileControl,
  TileProps,
  VirtualProps,
} from './types.ts';
import styles from './virtual.module.css';
import {
  anchoredOffset,
  clampOffset,
  EMPTY_RANGE,
  holds,
  keepInPlace,
  lineOn,
  linesAround,
  OVERSCAN_SCREENS,
  screenLines,
  settleOffset,
  visibleLines,
  wheelLines,
  windowIndexes,
  windowLines,
  type IndexRange,
  type Placed,
} from './window.ts';

/** What VirtualGrid and VirtualList hand the core. */
export interface ViewProps<T> extends VirtualProps<T> {
  readonly layout: VirtualLayout;
  /** `grid` (VirtualGrid), `column` (a list) or `row` (a rail). */
  readonly type: 'grid' | 'column' | 'row';
  /** Lists on the block axis only. */
  readonly second?: SecondTarget | undefined;
}

/**
 * What a revalidation records in render (DESIGN.md §5 step 1). Transform: the focused item, or
 * null when the focus is elsewhere. Native: the first visible item and the keys of the visible
 * items in order from it.
 */
interface Swap {
  readonly placed: Placed | null;
  readonly keys: readonly string[];
  /** A `restore` reveal came while it was pending (step 2). */
  revealed: boolean;
}

const sameGeometry = (a: Geometry, b: Geometry): boolean =>
  (Object.keys(a) as (keyof Geometry)[]).every((key) => a[key] === b[key]);

/** The visible items: the indexes on the visible lines. */
function visibleIndexes(offset: number, count: number, g: Geometry): IndexRange {
  const lines = visibleLines(offset, count, g);
  return lines.end <= lines.start
    ? EMPTY_RANGE
    : { start: lines.start * g.columns, end: Math.min(count, lines.end * g.columns) };
}

/** What each app's remote has shown, whichever list saw it (§17). */
const remotes = new WeakMap<FocusEngine, Remote>();

function remoteOf(engine: FocusEngine): Remote {
  const known = remotes.get(engine) ?? { repeats: false, ups: false };
  remotes.set(engine, known);
  return known;
}

/** The core's state: one per mount, mutated by reveal, scroll, measure and render, never rendered from a store. */
class Core<T> {
  props!: ViewProps<T>;
  list: FocusId = '';
  secondId: FocusId | undefined;
  viewport: HTMLElement | null = null;
  track: HTMLElement | null = null;
  geometry: Geometry | null = null;
  dir: WritingDirection = 'ltr';
  /** The scroll model of the last measure: a change resets the other model's offset. */
  model: VirtualLayout['scroll'] | undefined;
  /** The scroll offset written or read last, in CSS px. */
  offset = 0;
  /** The window's lines; null after a measure, so the next one is computed afresh. */
  lines: IndexRange | null = null;
  /** Index → pool key: the slot (transform) or the index itself (native), for the rendered indexes. */
  slots: ReadonlyMap<number, number> = new Map();
  /** Pool key → the control each tile spread `control` (refs) and `second` (seconds) on. */
  readonly refs = new Map<number, HTMLElement>();
  readonly seconds = new Map<number, HTMLElement>();
  items: readonly T[] = [];
  keys: IndexKeys = listKeys<T>([], () => '');
  swap: Swap | null = null;
  /** A new items array of the same length: the core calls update({}) itself (§5 step 2). */
  resort = false;
  /** The track shows items at an offset the core wrote: the next write may animate. */
  placed = false;
  /** A reveal that came before the first measure: the first placement takes it. */
  waiting: number | undefined;
  /** The node (list or second) that held the focus last, for the second target's entry. */
  last: FocusId | undefined;
  /** A held key's race through a long list (§17). */
  readonly race: Race;
  /**
   * The lines rendered beyond the visible ones: none while a key races, one more at a time after it.
   * Undefined: the window of §6.
   */
  room: number | undefined;
  images: ImagePipeline | undefined;
  /** From the race's first step until the focus rests. */
  racing = false;
  /** The items first shown while a key raced: their tiles draw their words only. */
  readonly passing = new Set<number>();
  /** While a key races: the pictures wait. */
  private unhold: Unsubscribe | undefined;
  private resting: Unsubscribe | undefined;
  carry = 0;
  /** The frame asked for: native, to read the scroller; transform, to shift the window (§6). */
  frame = 0;
  /** What `onScrolled` said last: the view is past its first line. */
  scrolled = false;
  /** Transform: the wheel moved the view last, so it follows no item until the next key (§11). */
  wheeled = false;
  visible: IndexRange = EMPTY_RANGE;
  /** The instant write's style read lands here, so no minifier drops it (DESIGN.md §5). */
  flushed = '';
  readonly pill = writable<PillState>(PILL_HIDDEN);
  primary: FocusIndexedHandle | null = null;
  second: FocusIndexedHandle | null = null;
  private readonly engine: FocusEngine;
  private readonly render: () => void;

  constructor(engine: FocusEngine, clock: Pick<Clock, 'monotonic' | 'after'>, render: () => void) {
    this.engine = engine;
    this.render = render;
    this.race = new Race(
      {
        clock,
        step: (action, heldMs) => this.step(action, heldMs),
        rest: () => {
          this.resting = clock.after(RACE.restMs, () => this.rested());
        },
      },
      remoteOf(engine),
    );
  }

  native(): boolean {
    return this.props.layout.scroll === 'native';
  }

  /** The focused index when one of this core's nodes holds the focus. */
  focusedIndex(): number | undefined {
    const at = this.engine.focused.get();
    return at !== null && (at.id === this.list || at.id === this.secondId) ? at.index : undefined;
  }

  /** Transform: the index the view follows, the focused one unless the wheel moved the view since. */
  followed(): number | undefined {
    return this.native() || this.wheeled ? undefined : this.focusedIndex();
  }

  /** In render: a new items array is a new list; a swap of two non-empty ones records `swap`. */
  setItems(items: readonly T[], itemKey: (item: T) => string): void {
    const old = this.items;
    const g = this.geometry;
    this.swap = null;
    this.resort = false;
    if (old.length > 0 && items.length > 0 && g !== null && this.placed) {
      this.resort = old.length === items.length;
      if (this.native()) {
        const shown = visibleIndexes(this.offset, old.length, g);
        const keys: string[] = [];
        for (let index = shown.start; index < shown.end; index += 1) {
          const key = this.keys.at(index);
          if (key !== undefined) keys.push(key);
        }
        const placed = { index: shown.start, offset: this.offset, geometry: g };
        this.swap = { placed, keys, revealed: false };
      } else {
        const index = this.focusedIndex();
        const placed = index === undefined ? null : { index, offset: this.offset, geometry: g };
        this.swap = { placed, keys: [], revealed: false };
      }
    }
    this.items = items;
    this.keys = listKeys(items, itemKey);
  }

  /**
   * The one offset writer (DESIGN.md §5). A move animates through the track's transition or the
   * viewport's smooth scroll; a write that keeps the place (`instant`, or the first placement of
   * the items) switches them off around itself. `index`: the item the offset follows, if one;
   * `resized`: only the viewport changed.
   */
  write(offset: number, instant: boolean, index = this.followed(), resized = false): void {
    const g = this.geometry;
    if (g === null) return;
    const count = this.items.length;
    const now = instant || !this.placed;
    this.offset = offset;
    this.placed = count > 0;
    if (this.native()) {
      const viewport = this.viewport;
      if (viewport === null) return;
      this.sizeTrack();
      if (now) viewport.style.scrollBehavior = 'auto';
      if (g.axis === 'block') viewport.scrollTop = offset;
      else viewport.scrollLeft = offset;
      if (now) viewport.style.scrollBehavior = '';
    } else {
      const track = this.track;
      if (track === null) return;
      const shift = trackShift(offset, g, this.dir);
      if (now) track.style.transition = 'none';
      track.style.transform = `translate(${shift.x}px, ${shift.y}px)`;
      if (now) {
        // Commits the transform with no transition: a style read that no layout decides.
        this.flushed = getComputedStyle(track).transitionProperty;
        track.style.transition = '';
      }
    }
    this.checkScrolled(index, resized);
  }

  /**
   * The track is as long as the content. Native: the browser's scroller has its range. Transform, on
   * the block axis: the layer it is drawn on keeps its place when the window shifts, and with it the
   * tiles drawn already (DESIGN.md §4).
   */
  sizeTrack(): void {
    const { geometry: g, track } = this;
    if (g === null || track === null || (!this.native() && g.axis === 'inline')) return;
    const size = `${contentSize(this.items.length, g)}px`;
    if (g.axis === 'block') track.style.blockSize = size;
    else track.style.inlineSize = size;
  }

  /**
   * The window for the offset now; a render only if it changed (DESIGN.md §6). `moved`: a key moved
   * the focus, and what it shows is rendered already: the new line waits until that is on screen.
   */
  refresh(moved = false): void {
    const g = this.geometry;
    if (g === null) return;
    const count = this.items.length;
    const lines = this.window(count, g);
    const old = this.lines;
    if (old === null || old.start !== lines.start || old.end !== lines.end) {
      if (moved && old !== null && holds(old, visibleLines(this.offset, count, g))) {
        this.shiftLater();
      } else {
        this.lines = lines;
        this.render();
      }
    }
    this.checkVisible();
  }

  /** The lines to render now. While a key races, the ones on screen, and none if they are there. */
  window(count: number, g: Geometry): IndexRange {
    const { lines, offset, room } = this;
    if (room === undefined) return windowLines(lines, offset, count, g);
    const around = linesAround(offset, count, g, room);
    return room === 0 && lines !== null && holds(lines, around) ? lines : around;
  }

  /** In the frame after the next, which shows the move: the window one line on. */
  private shiftLater(): void {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const { geometry: g, lines } = this;
        if (g === null || lines === null) return;
        const count = this.items.length;
        const target = this.window(count, g);
        if (target === lines) return;
        // One line, or the whole shift where one isn't enough: keys faster than these frames.
        this.lines = windowLines(lineOn(lines, target), this.offset, count, g);
        this.render();
      });
    });
  }

  /**
   * Tells the screen when the view leaves its first line and when it is back on it (DESIGN.md §11).
   * The TV header slides away then, so this viewport grows, and the offset may be 0 again only
   * because the header left. That must not bring it back, or it comes and goes without end: in the
   * transform model the focus on the first line does (05 §3.2), or a move to the top that follows
   * no item (the wheel), never a new size.
   */
  checkScrolled(index?: number, resized = false): void {
    const g = this.geometry;
    let scrolled = this.offset > 0;
    if (g !== null && !this.native()) {
      if (index !== undefined && lineOf(index, g) === 0) scrolled = false;
      else if (index !== undefined || resized) scrolled = scrolled || this.scrolled;
    }
    if (scrolled === this.scrolled) return;
    this.scrolled = scrolled;
    this.viewport?.toggleAttribute('data-scrolled', scrolled);
    this.props.onScrolled?.(scrolled);
  }

  checkVisible(): void {
    // Nobody reads the rows that race past, and what the screen asks for them can wait too (§17).
    if (this.racing) return;
    const g = this.geometry;
    const range = g === null ? EMPTY_RANGE : visibleIndexes(this.offset, this.items.length, g);
    if (range.start === this.visible.start && range.end === this.visible.end) return;
    this.visible = range;
    this.props.onVisible?.(range);
  }

  /** The remembered index of a node, by key when the key is still in the list. */
  remembered(id: FocusId): number | undefined {
    const saved = this.engine.remembered(id);
    if (saved === undefined || !('index' in saved)) return undefined;
    const found = saved.key === undefined ? -1 : this.keys.indexOf(saved.key);
    return found >= 0 ? found : saved.index;
  }

  /** The first write that places the items: the remembered item at its anchor, instantly (§5). */
  placeFirst(): void {
    const g = this.geometry;
    const count = this.items.length;
    if (g === null || count === 0) return;
    const index = this.waiting ?? this.remembered(this.last ?? this.list) ?? 0;
    this.waiting = undefined;
    this.wheeled = false;
    this.write(anchoredOffset(Math.min(index, count - 1), count, g), true, index);
  }

  /** In a layout effect on mount, after a resize and on a new layout (DESIGN.md §3). */
  measure(): void {
    const viewport = this.viewport;
    if (viewport === null) return;
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    // The content box: the TV's viewport has padding, room for the focus (virtual.module.css).
    const css = getComputedStyle(viewport);
    const room = (...sides: readonly string[]): number =>
      sides.reduce((sum, side) => sum + (parseFloat(side) || 0), 0);
    const g = resolveGeometry(this.props.layout, {
      inline: viewport.clientWidth - room(css.paddingLeft, css.paddingRight),
      block: viewport.clientHeight - room(css.paddingTop, css.paddingBottom),
      rootPx: root > 0 ? root : 16,
    });
    const dir = css.direction === 'rtl' ? 'rtl' : 'ltr';
    const before = this.geometry;
    const model = this.props.layout.scroll;
    if (before !== null && dir === this.dir && model === this.model && sameGeometry(before, g)) {
      return;
    }
    if (this.model !== undefined && model !== this.model) {
      // A UI mode switch: the other model's offset goes, the new one is written below.
      viewport.scrollTop = 0;
      viewport.scrollLeft = 0;
      if (this.track !== null) this.track.style.transform = '';
    }
    this.model = model;
    this.geometry = g;
    this.dir = dir;
    this.lines = null;
    const count = this.items.length;
    if (before === null || !this.placed) {
      this.placeFirst();
    } else if (count > 0) {
      // Keep the followed item, or else the first visible one, where it was, instantly.
      const followed = this.followed();
      const index = followed ?? visibleIndexes(this.offset, count, before).start;
      const target = keepInPlace({ index, offset: this.offset, geometry: before }, index, g);
      this.write(
        followed === undefined
          ? clampOffset(target, count, g)
          : settleOffset(target, index, count, g),
        true,
        followed,
        true,
      );
    }
    this.refresh();
  }

  /** In the layout effect that follows a new items array (DESIGN.md §5 steps 2 and 3). */
  afterItems(): void {
    if (this.resort) {
      this.resort = false;
      this.primary?.update({});
      this.second?.update({});
    }
    const swap = this.swap;
    this.swap = null;
    const g = this.geometry;
    const count = this.items.length;
    if (g !== null) {
      if (count === 0) {
        if (this.offset !== 0 || this.scrolled) this.write(0, true, 0);
      } else if (swap === null) {
        if (!this.placed) this.placeFirst();
      } else if (this.native()) {
        this.keepFirstVisible(swap, g, count);
      } else if (!swap.revealed) {
        const offset = clampOffset(this.offset, count, g);
        if (offset !== this.offset) this.write(offset, true);
      }
    }
    this.refresh();
  }

  /**
   * Native revalidation: the first visible item stays in place by key, focused or not; if its key
   * is gone, the first recorded visible key that survives; else the same index, clamped. An item
   * that kept its index (pages appended during a fling) writes nothing, so iOS momentum goes on.
   */
  private keepFirstVisible(swap: Swap, g: Geometry, count: number): void {
    const before = swap.placed;
    if (before === null) return;
    let from = before;
    let to = -1;
    for (let at = 0; at < swap.keys.length && to < 0; at += 1) {
      const found = this.keys.indexOf(swap.keys[at] ?? '');
      if (found >= 0) {
        from = { ...before, index: before.index + at };
        to = found;
      }
    }
    if (to < 0) to = Math.min(before.index, count - 1);
    if (to === from.index) return;
    this.write(clampOffset(keepInPlace(from, to, g), count, g), true);
  }

  /** The nodes' `reveal` (DESIGN.md §5): the only writer on a key move. */
  readonly reveal = (at: FocusTarget, source: FocusSource): void => {
    const index = at.index;
    if (index === undefined) return;
    this.last = at.id;
    const g = this.geometry;
    const count = this.items.length;
    if (g === null || count === 0) {
      this.waiting = index;
      return;
    }
    if (source === 'keys') this.pillEvent({ type: 'move', index, held: this.racing });
    // The focus went elsewhere by itself: only a refreshed list lets the race go on, on its item.
    else if (this.swap === null) this.race.stop();
    if (source === 'pointer') return;
    this.wheeled = false;
    const swap = this.swap;
    if (swap !== null && source === 'restore') {
      // A revalidation, not a restore: keep the item where it was (step 3).
      swap.revealed = true;
      if (this.native()) return;
      const target =
        swap.placed === null ? anchoredOffset(index, count, g) : keepInPlace(swap.placed, index, g);
      this.write(settleOffset(target, index, count, g), true, index);
    } else {
      this.write(anchoredOffset(index, count, g), false, index);
    }
    this.refresh(source === 'keys' && !this.native());
  };

  /** A list a held key races through: long, on the TV, and able to say where it is. */
  private long(): boolean {
    const { pillText, type } = this.props;
    return (
      pillText !== undefined &&
      type !== 'row' &&
      !this.native() &&
      this.items.length > PILL_MIN_COUNT
    );
  }

  /** The race first (§17), then the feature's handler. */
  readonly action = (event: InputEvent, at: FocusTarget): ActionResult => {
    const along = event.action === 'up' || event.action === 'down';
    if (this.race.see(event, along && this.long())) return true;
    return this.props.onAction?.(event, at);
  };

  /** One step of the race: a line, a screen or more, in the same column; never out of the list. */
  private step(action: ArrowAction, heldMs: number): boolean {
    const { geometry: g, engine } = this;
    const at = engine.focused.get();
    const index = this.focusedIndex();
    if (at === null || index === undefined || g === null || !this.long()) return false;
    const count = this.items.length;
    const lines = lineCount(count, g);
    const by = raceLines(heldMs, lines, Math.floor(g.viewport / g.pitch));
    const line = lineOf(index, g);
    const to = Math.min(lines - 1, Math.max(0, action === 'up' ? line - by : line + by));
    if (to === line) return false;
    this.resting?.();
    if (!this.racing) {
      this.racing = true;
      this.room = 0;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.unhold ??= this.images?.hold();
      // The input source sets it on a repeat, and takes it off after the key-up, ours too (05 §2.9).
      document.documentElement.setAttribute(KEY_REPEAT_ATTRIBUTE, '');
    }
    const next = Math.min(count - 1, index + (to - line) * g.columns);
    engine.focus(at.id, { index: next, source: 'keys' });
    return true;
  }

  /**
   * The focus rests: the pictures may come, and the tiles that raced past are drawn whole, the focused
   * line's first, then the rest of the screen's, then one line more either side a time (§6).
   */
  private rested(): void {
    this.unhold?.();
    this.unhold = undefined;
    this.racing = false;
    this.fill();
    this.grow();
  }

  /** The next tiles to draw whole; false when none is left. */
  private fill(): boolean {
    const { geometry: g, passing } = this;
    if (g === null || passing.size === 0) return false;
    const index = this.focusedIndex();
    const line = index === undefined ? -1 : lineOf(index, g);
    const own = [...passing].filter((at) => lineOf(at, g) === line);
    if (own.length > 0) own.forEach((at) => passing.delete(at));
    else passing.clear();
    this.render();
    return true;
  }

  private grow(): void {
    const g = this.geometry;
    if (this.room === undefined || g === null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (this.room === undefined) return;
        if (!this.fill()) {
          this.room += 1;
          this.refresh();
          if (this.room >= screenLines(OVERSCAN_SCREENS, g)) this.room = undefined;
        }
        this.grow();
      });
    });
  }

  /** The list goes, or changes its scroll model: nothing of it is left to run. */
  leave(): void {
    this.race.stop();
    this.resting?.();
    this.unhold?.();
    this.unhold = undefined;
    this.room = undefined;
    this.racing = false;
    this.passing.clear();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** The feature's Back first, then Back to the start (US-12 AC5). */
  readonly back = (at: FocusTarget): boolean => {
    if (this.props.onBack?.(at) === true) return true;
    if (!this.scrolled) return false;
    const now = this.engine.focused.get();
    this.engine.focus(this.list, { index: 0 });
    // Already there, and the wheel or a finger took the view away: the engine reveals nothing then.
    if (now?.id === this.list && now.index === 0) this.reveal(now, 'program');
    return true;
  };

  /** Entry for a node of a list with a second target (DESIGN.md §8). */
  entry(partner: FocusId | undefined): number {
    const at = this.engine.focused.get();
    if (at !== null && at.id === partner && at.index !== undefined) return at.index;
    const own = this.props.entryIndex;
    if (own !== undefined) return own();
    return this.remembered(this.last ?? this.list) ?? 0;
  }

  readonly entryList = (): number => this.entry(this.secondId);
  readonly entrySecond = (): number => this.entry(this.list);

  readonly element = (index: number): HTMLElement | null => this.lookup(this.refs, index);
  readonly elementSecond = (index: number): HTMLElement | null => this.lookup(this.seconds, index);

  private lookup(map: ReadonlyMap<number, HTMLElement>, index: number): HTMLElement | null {
    const key = this.slots.get(index);
    return key === undefined ? null : (map.get(key) ?? null);
  }

  readonly setViewport = (element: HTMLElement | null): void => {
    this.viewport = element;
  };

  readonly setTrack = (element: HTMLElement | null): void => {
    this.track = element;
    this.primary?.ref(element);
  };

  /** A tap or click focuses its tile first (iOS doesn't focus a button on tap; DESIGN.md §8). */
  readonly click = (event: MouseEvent): void => {
    const target = event.target;
    const control = target instanceof Element ? target.closest(`[${FOCUS_INDEX_ATTRIBUTE}]`) : null;
    if (control === null || this.track === null || !this.track.contains(control)) return;
    const index = Number(control.getAttribute(FOCUS_INDEX_ATTRIBUTE));
    const id = control.getAttribute(FOCUS_ID_ATTRIBUTE) ?? this.list;
    this.engine.focus(id, { index, source: 'pointer' });
  };

  /** Native: the offset follows the browser's scroller, read once per frame. */
  readonly scroll = (): void => {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const { viewport, geometry: g } = this;
      if (viewport === null || g === null) return;
      this.offset = g.axis === 'block' ? viewport.scrollTop : viewport.scrollLeft;
      this.checkScrolled();
      this.refresh();
    });
  };

  /** Transform: one line per wheel notch; the view moves, the focus stays (DESIGN.md §11). */
  readonly wheel = (event: WheelEvent): void => {
    const g = this.geometry;
    const count = this.items.length;
    if (g === null || count === 0) return;
    const step = wheelLines(event.deltaY, event.deltaMode, this.carry);
    this.carry = step.carry;
    if (step.lines === 0) return;
    this.wheeled = true;
    const offset = clampOffset(this.offset + step.lines * g.pitch, count, g);
    if (offset === this.offset) {
      // Up, at the top already: with everything in the taller viewport, this brings the header back.
      if (step.lines < 0) this.checkScrolled();
      return;
    }
    this.write(offset, false);
    this.refresh();
    this.pillEvent({ type: 'wheel', firstVisible: visibleIndexes(offset, count, g).start });
  };

  private pillEvent(event: PillEvent): void {
    if (this.props.pillText === undefined || this.native()) return;
    this.pill.set(nextPill(this.pill.get(), event, this.items.length));
  }
}

interface SlotProps<T> {
  readonly core: Core<T>;
  /** The pool key: the slot (transform) or the index (native). Fixed for the slot's lifetime. */
  readonly slot: number;
  readonly index: number;
  readonly item: T;
  readonly Tile: ComponentType<TileProps<T>>;
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly secondId: FocusId | undefined;
  readonly passing: boolean;
}

/** One pooled tile: patched in place when it is recycled, untouched when nothing it shows changed. */
class Slot<T> extends Component<SlotProps<T>> {
  private readonly own = (element: HTMLElement | null): void => {
    this.keep(this.props.core.refs, element);
  };

  private readonly star = (element: HTMLElement | null): void => {
    this.keep(this.props.core.seconds, element);
  };

  private keep(map: Map<number, HTMLElement>, element: HTMLElement | null): void {
    if (element === null) map.delete(this.props.slot);
    else map.set(this.props.slot, element);
  }

  override shouldComponentUpdate(next: SlotProps<T>): boolean {
    const now = this.props;
    return (
      next.index !== now.index ||
      next.item !== now.item ||
      next.Tile !== now.Tile ||
      next.x !== now.x ||
      next.y !== now.y ||
      next.count !== now.count ||
      next.secondId !== now.secondId ||
      next.passing !== now.passing
    );
  }

  override render(): VNode {
    const { index, item, Tile, x, y, count, secondId, passing } = this.props;
    const control: TileControl = { ref: this.own, tabIndex: -1, 'data-focus-index': index };
    const second: SecondTileControl | undefined =
      secondId === undefined
        ? undefined
        : { ref: this.star, tabIndex: -1, 'data-focus-index': index, 'data-focus-id': secondId };
    return (
      <li
        role="listitem"
        aria-setsize={count}
        aria-posinset={index + 1}
        class={styles.tile}
        style={{ transform: `translate(${x}px, ${y}px)` }}
      >
        {second === undefined ? (
          <Tile item={item} index={index} control={control} passing={passing} />
        ) : (
          <Tile item={item} index={index} control={control} second={second} passing={passing} />
        )}
      </li>
    );
  }
}

/** The second target's node (DESIGN.md §8): a child, because a hook can't be conditional. */
function SecondNode<T>(props: {
  readonly core: Core<T>;
  readonly id: string;
  readonly count: number;
  readonly keys: IndexKeys;
}): null {
  const { core } = props;
  const { next, order, id } = core.props;
  const links: Partial<Record<LogicalDir, string>> = { ...next, prev: id };
  core.second = useFocusIndexed(
    {
      id: props.id,
      type: 'column',
      count: props.count,
      keys: props.keys,
      order: (order ?? 0) + 0.5,
      next: links,
      entryIndex: core.entrySecond,
      onBack: core.back,
      onAction: core.action,
      reveal: core.reveal,
    },
    core.elementSecond,
  );
  return null;
}

function className(...names: readonly (string | false | undefined)[]): string {
  return names.filter((name) => typeof name === 'string' && name !== '').join(' ');
}

/** The index node's spec for the list (or grid) itself; optional fields only when given. */
function listSpec<T>(core: Core<T>, columns: number): FocusIndexedProps {
  const { props } = core;
  const base = {
    id: props.id,
    count: core.items.length,
    keys: core.keys,
    onBack: core.back,
    onAction: core.action,
    reveal: core.reveal,
    ...(props.order === undefined ? {} : { order: props.order }),
    ...(core.secondId === undefined
      ? props.entryIndex === undefined
        ? {}
        : { entryIndex: props.entryIndex }
      : { entryIndex: core.entryList }),
  };
  const second = props.second;
  const next =
    second === undefined || core.secondId === undefined
      ? props.next
      : { ...props.next, next: second.id };
  const linked = next === undefined ? base : { ...base, next };
  return props.type === 'grid'
    ? { ...linked, type: 'grid', columns }
    : { ...linked, type: props.type };
}

/** VirtualGrid and VirtualList render this (virtual-grid.tsx, virtual-list.tsx). */
export function VirtualView<T>(props: ViewProps<T>): VNode {
  const { engine, scoped } = useFocusEngine();
  const [, setVersion] = useState(0);
  const ref = useRef<Core<T> | null>(null);
  const { clock } = useApp();
  if (ref.current === null) {
    ref.current = new Core<T>(engine, clock, () => setVersion((n) => n + 1));
  }
  const core = ref.current;
  core.images = useImagePipeline();
  core.props = props;
  core.list = scoped(props.id);
  const second = props.type === 'column' ? props.second : undefined;
  core.secondId = second === undefined ? undefined : scoped(second.id);
  if (second === undefined) core.second = null;
  if (props.items !== core.items) core.setItems(props.items, props.itemKey);

  // Before the node registers: a restore that lands at registration finds the geometry.
  useLayoutEffect(() => {
    core.measure();
    const viewport = core.viewport;
    if (viewport === null || typeof ResizeObserver !== 'function') return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          core.measure();
        });
      }
    });
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [core, props.layout]);

  const g = core.geometry;
  core.primary = useFocusIndexed(listSpec(core, g?.columns ?? 1), core.element);

  // Declared after useFocusIndexed: its update({ count }) has run when this one does (§5 step 2).
  useLayoutEffect(() => core.afterItems(), [core, props.items]);

  useLayoutEffect(() => {
    core.sizeTrack();
    core.primary?.rendered();
    core.second?.rendered();
    core.checkVisible();
  });

  const native = props.layout.scroll === 'native';
  const blockAxis = props.layout.kind === 'grid' || props.layout.axis === 'block';
  useLayoutEffect(() => {
    const viewport = core.viewport;
    if (viewport === null) return undefined;
    if (native) {
      viewport.addEventListener('scroll', core.scroll, { passive: true });
      return () => {
        viewport.removeEventListener('scroll', core.scroll);
      };
    }
    if (!blockAxis) return undefined;
    viewport.addEventListener('wheel', core.wheel, { passive: true });
    return () => viewport.removeEventListener('wheel', core.wheel);
  }, [core, native, blockAxis]);

  useLayoutEffect(() => () => core.leave(), [core, native]);

  const { items, Tile, label } = props;
  const count = items.length;
  const tiles: VNode[] = [];
  let sizes: Record<string, string> | undefined;
  if (g !== null) {
    const inline = blockAxis ? g.tileCross : g.tileSize;
    const block = blockAxis ? g.tileSize : g.tileCross;
    sizes = { '--tile-inline': `${inline}px`, '--tile-block': `${block}px` };
    if (count > 0) {
      const lines = core.window(count, g);
      core.lines = lines;
      const shown = windowIndexes(lines, count, g, core.focusedIndex());
      const indexes = core.room === undefined ? shown : keepPool(core.slots, shown, count);
      if (core.racing) shown.forEach((index) => core.slots.has(index) || core.passing.add(index));
      core.slots = native
        ? new Map(indexes.map((index) => [index, index]))
        : assignSlots(core.slots, indexes);
      // Transform: slot order, so a window shift moves no node; native: index order (§7).
      const order: number[] = [];
      for (const [index, slot] of core.slots) order[native ? order.length : slot] = index;
      order.forEach((index, at) => {
        const slot = native ? index : at;
        const item = items[index] as T;
        const { x, y } = tilePosition(index, g, core.dir);
        tiles.push(
          <Slot<T>
            key={slot}
            core={core}
            slot={slot}
            index={index}
            item={item}
            Tile={Tile}
            x={x}
            y={y}
            count={count}
            secondId={core.secondId}
            passing={core.passing.has(index)}
          />,
        );
      });
    } else {
      core.slots = new Map();
      const { Placeholder } = props;
      if (props.loading === true && Placeholder !== undefined) {
        const shown = Math.max(1, Math.ceil(g.viewport / g.pitch)) * g.columns;
        for (let index = 0; index < shown; index += 1) {
          const { x, y } = tilePosition(index, g, core.dir);
          tiles.push(
            <li
              key={index}
              aria-hidden="true"
              class={styles.tile}
              style={{ transform: `translate(${x}px, ${y}px)` }}
            >
              <Placeholder index={index} />
            </li>,
          );
        }
      }
    }
  }

  const name =
    typeof label === 'string' ? { 'aria-label': label } : { 'aria-labelledby': label.labelledBy };
  return (
    <div
      ref={core.setViewport}
      class={className(
        styles.viewport,
        native ? styles.native : styles.transform,
        !blockAxis && styles.rail,
        props.type === 'grid' && styles.grid,
        props.class,
      )}
      onClickCapture={core.click}
    >
      {second === undefined ? null : (
        <SecondNode core={core} id={second.id} count={count} keys={core.keys} />
      )}
      <ul ref={core.setTrack} role="list" class={styles.track} style={sizes} {...name}>
        {tiles}
      </ul>
      {props.pillText === undefined || native ? null : (
        <PositionPill store={core.pill} total={count} text={props.pillText} />
      )}
    </div>
  );
}
