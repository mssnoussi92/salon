// Painted tiles (UI-21; DESIGN.md §18): the TV's channel list and wall of posters, drawn so that a
// move costs as little as the TV can pay. A tile is a few nodes made once, that its painter writes to
// itself, outside Preact's diff. A line of tiles is one layer, drawn when it is filled and only then; the
// focused tile is drawn a second time, as the focus wants it, on a small layer over the others: a move
// writes and places that one, and nothing of the tiles. Everything else is the virtualiser's core,
// unchanged: the geometry, the window, the pool, the focus, the race. In the chunk of the screens' TV
// half, which the phone and the desktop never load.
import type { Clock, Unsubscribe } from '@salon/core/ports';
import {
  FOCUS_ID_ATTRIBUTE,
  FOCUS_INDEX_ATTRIBUTE,
  FOCUS_NUDGE_ATTRIBUTE,
  type FocusEngine,
  type FocusId,
  type WritingDirection,
} from '@salon/focus';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import { PRESSED_ATTRIBUTE } from '../components/press-feedback.ts';
import { lineOf, tilePosition, type Geometry } from './geometry.ts';
import styles from './painted.module.css';
import type { WindowOptions } from './window.ts';

/** The nodes of one tile, for as long as its slot lives: whatever item it shows, the same nodes. */
export interface PaintedTile<T> {
  /** The control, and the second one beside it: they go in the tile's `<li>`. */
  readonly nodes: readonly HTMLElement[];
  /** The focus target (a `button`): named from what it shows (05 §7.3). */
  readonly control: HTMLElement;
  /** With the list's `second` target: its control. */
  readonly second?: HTMLElement;
  /** Writes an item. `passing`: a held key races past, so the words alone (DESIGN.md §17). */
  show(item: T, index: number, passing: boolean): void;
  /** No item any more: what it was loading stops. */
  clear(): void;
}

/**
 * The focused tile as the focus shows it (05 §2.8): on layers of their own over and under the tiles, their
 * corner on its tile's. One for the whole list; the real tile keeps the DOM focus and the name.
 */
interface PaintedFocus<T, Tile> {
  /** Over the tiles: the tile again, with its frame or on its linen. */
  readonly over: HTMLElement;
  /** Under them: a picture's halo. */
  readonly under?: HTMLElement;
  /** In the key's own frame. `second`: the second control has the focus; `tile`: the real one, if drawn. */
  show(item: T, index: number, second: boolean, tile: Tile | undefined): void;
  clear?(): void;
}

export interface Painter<T, Tile extends PaintedTile<T> = PaintedTile<T>> {
  /** `second`: the list has a second target, so the tile has its control. */
  tile(second: boolean): Tile;
  focus(second: boolean): PaintedFocus<T, Tile>;
  /** Says when what the tiles show has changed outside `items` (a programme, a favourite). */
  watch?(changed: () => void): Unsubscribe;
}

/** What a board needs of its list: the virtualiser's core (virtual-view.tsx). */
export interface PaintedList<T> {
  readonly engine: FocusEngine;
  readonly clock: Pick<Clock, 'after'>;
  readonly images: ImagePipeline | undefined;
  readonly items: readonly T[];
  readonly geometry: Geometry | null;
  readonly dir: WritingDirection;
  readonly track: HTMLElement | null;
  readonly secondId: FocusId | undefined;
  readonly refs: Map<number, HTMLElement>;
  /** Index → the key of `refs` and `seconds`. */
  readonly slots: ReadonlyMap<number, number>;
  readonly seconds: Map<number, HTMLElement>;
  /** The window now: the index each slot shows, some slots empty. */
  arrange(count: number, g: Geometry): readonly (number | undefined)[];
  passes(index: number): boolean;
  focusedIndex(): number | undefined;
}

/** The core's hold on its painted tiles. */
export interface Board {
  /** The lines to keep around the ones on screen, when not one screen either side (DESIGN.md §6). */
  readonly window: WindowOptions | undefined;
  /** Draws the window: only the tiles whose item, place or state changed are written. */
  draw(): void;
  leave(): void;
}

/** `VirtualProps.painted`: a painter with the code that draws with it. */
export type PaintedTiles<T> = (list: PaintedList<T>) => Board;

/** The pictures wait until the focus has stood still for so long: they never race with a key's frame. */
export const PICTURES_REST_MS = 200;

/** What the engine and the press feedback write on the focused control: the focus layer shows it. */
const MIRRORED = [FOCUS_NUDGE_ATTRIBUTE, PRESSED_ATTRIBUTE] as const;

interface Cell<T, Tile> {
  readonly li: HTMLLIElement;
  readonly place: Place;
  readonly tile: Tile;
  index: number | undefined;
  item: T | undefined;
  passing: boolean;
}

/** One line of tiles: a layer. In a list of one column, its tile's own `<li>`. */
interface Line<T, Tile> {
  readonly node: HTMLElement;
  readonly cells: Cell<T, Tile>[];
  readonly place: Place;
  line: number | undefined;
}

/**
 * The nodes of a list that has gone, for the next one of the same painter: the categories of a rail are
 * one list each, and making the rows of the next one was a third of what opening it costs (DESIGN.md
 * §18). They show nothing and load nothing meanwhile. As many as one list had at its longest.
 */
interface Kept<T, Tile extends PaintedTile<T>> {
  /** Whether they have the second control: nodes with it are no use to a list without. */
  second: boolean;
  readonly lines: Line<T, Tile>[];
  focus: PaintedFocus<T, Tile> | undefined;
}

/** Where a layer or a tile stands, as last written: reading a style back costs more than writing it. */
class Place {
  private readonly node: HTMLElement;
  private at = '';

  constructor(node: HTMLElement) {
    this.node = node;
  }

  go(x: number, y: number): void {
    const place = `translate(${x}px, ${y}px)`;
    if (this.at === place) return;
    this.at = place;
    this.node.style.transform = place;
  }
}

/** A painter with the code that draws with it, and the lines it keeps around the ones on screen. */
export function paintedTiles<T, Tile extends PaintedTile<T> = PaintedTile<T>>(
  painter: Painter<T, Tile>,
  window?: WindowOptions,
): PaintedTiles<T> {
  const kept: Kept<T, Tile> = { second: false, lines: [], focus: undefined };
  return (list) => new TileBoard(list, painter, window, kept);
}

class TileBoard<T, Tile extends PaintedTile<T>> implements Board {
  readonly window: WindowOptions | undefined;
  private readonly list: PaintedList<T>;
  private readonly painter: Painter<T, Tile>;
  private readonly lines: Line<T, Tile>[] = [];
  private readonly kept: Kept<T, Tile>;
  /** By index: the tile that shows it. */
  private readonly shown = new Map<number, Cell<T, Tile>>();
  private readonly focus: PaintedFocus<T, Tile>;
  private readonly layers: readonly HTMLElement[];
  private readonly places: readonly Place[];
  /** What the focus shows now. */
  private lit: { index: number; item: T; second: boolean } | undefined;
  private unhold: Unsubscribe | undefined;
  private resting: Unsubscribe | undefined;
  private readonly unfollow: Unsubscribe;
  private readonly unwatch: Unsubscribe | undefined;
  private readonly mirror: MutationObserver | undefined;

  constructor(
    list: PaintedList<T>,
    painter: Painter<T, Tile>,
    window: WindowOptions | undefined,
    kept: Kept<T, Tile>,
  ) {
    this.list = list;
    this.painter = painter;
    this.window = window;
    this.kept = kept;
    const second = list.secondId !== undefined;
    if (kept.second !== second) {
      kept.second = second;
      kept.lines.length = 0;
      kept.focus = undefined;
    }
    this.focus = kept.focus ?? painter.focus(second);
    kept.focus = undefined;
    const { over, under } = this.focus;
    this.layers = under === undefined ? [over] : [under, over];
    this.places = this.layers.map((node) => new Place(node));
    for (const node of this.layers) {
      node.classList.add(styles.focus ?? '');
      node.setAttribute('aria-hidden', 'true');
      node.style.visibility = 'hidden';
      // A picture of the tile: the keyboard's Tab stops at the tile itself.
      node.querySelectorAll('button').forEach((copy) => (copy.tabIndex = -1));
    }
    this.unfollow = list.engine.focused.subscribe(() => this.follow());
    this.unwatch = painter.watch?.(() => this.redraw());
    if (typeof MutationObserver === 'function')
      this.mirror = new MutationObserver(() => this.reflect());
  }

  draw(): void {
    const { list, lines, shown } = this;
    const { geometry: g, track, items } = list;
    if (g === null || track === null) return;
    if (items.length === 0) {
      this.empty();
      return;
    }
    if (lines.length === 0) this.enter(track);
    const wanted = new Map<number, number[]>();
    for (const index of list.arrange(items.length, g)) {
      if (index === undefined) continue;
      const line = lineOf(index, g);
      const own = wanted.get(line);
      if (own === undefined) wanted.set(line, [index]);
      else own.push(index);
    }
    shown.clear();
    const free: Line<T, Tile>[] = [];
    const kept = new Map<number, Line<T, Tile>>();
    for (const line of lines) {
      if (line.line !== undefined && wanted.has(line.line)) kept.set(line.line, line);
      else free.push(line);
    }
    wanted.forEach((indexes, at) => {
      this.fill(kept.get(at) ?? free.pop() ?? this.add(track), at, indexes, g);
    });
    free.forEach((line) => this.vacate(line));
    list.refs.clear();
    list.seconds.clear();
    list.slots.forEach((slot, index) => {
      const tile = shown.get(index)?.tile;
      if (tile === undefined) return;
      list.refs.set(slot, tile.control);
      if (tile.second !== undefined) list.seconds.set(slot, tile.second);
    });
    this.follow(true);
  }

  leave(): void {
    this.unfollow();
    this.unwatch?.();
    this.mirror?.disconnect();
    this.resting?.();
    this.unhold?.();
    this.empty();
    // What the control under it had is no longer followed: an arrow's nudge would stay on it.
    for (const name of MIRRORED) this.focus.over.removeAttribute(name);
    this.kept.focus = this.focus;
  }

  private enter(track: HTMLElement): void {
    const { over, under } = this.focus;
    if (under !== undefined) track.appendChild(under);
    track.appendChild(over);
    this.mirror?.observe(track, {
      subtree: true,
      attributes: true,
      attributeFilter: [...MIRRORED],
    });
  }

  /** The list has no item: its tiles go, and with them every picture. Their nodes stay for the next. */
  private empty(): void {
    const { focus, kept, list, lines } = this;
    for (const line of lines) {
      this.vacate(line);
      line.node.remove();
      kept.lines.push(line);
    }
    lines.length = 0;
    this.shown.clear();
    list.refs.clear();
    list.seconds.clear();
    this.lit = undefined;
    focus.clear?.();
    for (const node of this.layers) {
      node.style.visibility = 'hidden';
      node.remove();
    }
    this.mirror?.disconnect();
  }

  private add(track: HTMLElement): Line<T, Tile> {
    const { focus, kept, lines, list } = this;
    const alone = list.geometry?.columns === 1;
    const old = kept.lines.pop();
    if (old !== undefined && (old.node === old.cells[0]?.li) === alone) {
      old.cells.forEach(({ tile }) => this.own(tile));
      track.insertBefore(old.node, focus.over);
      lines.push(old);
      return old;
    }
    const cells: Cell<T, Tile>[] = [];
    let node: HTMLElement;
    let place: Place;
    if (alone) {
      const cell = this.cell();
      cells.push(cell);
      ({ li: node, place } = cell);
      node.classList.add(styles.alone ?? '');
    } else {
      node = document.createElement('div');
      node.setAttribute('role', 'none');
      node.className = styles.line ?? '';
      place = new Place(node);
    }
    track.insertBefore(node, focus.over);
    const line: Line<T, Tile> = { node, cells, place, line: undefined };
    lines.push(line);
    return line;
  }

  private cell(): Cell<T, Tile> {
    const tile = this.painter.tile(this.list.secondId !== undefined);
    const li = document.createElement('li');
    li.setAttribute('role', 'listitem');
    li.className = styles.tile ?? '';
    li.append(...tile.nodes);
    tile.control.tabIndex = -1;
    if (tile.second !== undefined) tile.second.tabIndex = -1;
    this.own(tile);
    return {
      li,
      place: new Place(li),
      tile,
      index: undefined,
      item: undefined,
      passing: false,
    };
  }

  /** The second control is a target of this list's own node: a tap finds it by that. */
  private own({ second }: Tile): void {
    const { secondId } = this.list;
    if (secondId !== undefined) second?.setAttribute(FOCUS_ID_ATTRIBUTE, secondId);
  }

  /** Writes a line: the tiles whose item or state changed, and its place. */
  private fill(line: Line<T, Tile>, at: number, indexes: readonly number[], g: Geometry): void {
    const { cells, node } = line;
    if (line.line === undefined) node.hidden = false;
    line.line = at;
    indexes.forEach((index, column) => {
      let cell = cells[column];
      if (cell === undefined) {
        cell = this.cell();
        cells.push(cell);
        node.appendChild(cell.li);
      }
      this.write(cell, index);
      const { x, y } = tilePosition(index, g, this.list.dir);
      if (node === cell.li) line.place.go(x, y);
      else {
        // Across: the tile's own, the same for good. Along: the line's.
        cell.place.go(x, 0);
        if (column === 0) line.place.go(0, y);
      }
    });
    for (let rest = indexes.length; rest < cells.length; rest += 1) this.hide(cells[rest]);
  }

  private vacate(line: Line<T, Tile>): void {
    if (line.line === undefined) return;
    line.line = undefined;
    line.cells.forEach((cell) => this.hide(cell));
    line.node.hidden = true;
  }

  private hide(cell: Cell<T, Tile> | undefined): void {
    if (cell === undefined || cell.index === undefined) return;
    cell.tile.clear();
    cell.index = undefined;
    cell.item = undefined;
    cell.li.hidden = true;
    cell.li.removeAttribute('aria-posinset');
  }

  private write(cell: Cell<T, Tile>, index: number): void {
    const { list } = this;
    const { li, tile } = cell;
    const item = list.items[index] as T;
    const passing = list.passes(index);
    this.shown.set(index, cell);
    if (cell.index !== index) {
      if (cell.index === undefined) li.hidden = false;
      li.setAttribute('aria-posinset', String(index + 1));
      const shown = String(index);
      tile.control.setAttribute(FOCUS_INDEX_ATTRIBUTE, shown);
      tile.second?.setAttribute(FOCUS_INDEX_ATTRIBUTE, shown);
    }
    const count = String(list.items.length);
    if (li.getAttribute('aria-setsize') !== count) li.setAttribute('aria-setsize', count);
    if (cell.index === index && cell.item === item && cell.passing === passing) return;
    cell.index = index;
    cell.item = item;
    cell.passing = passing;
    tile.show(item, index, passing);
  }

  /**
   * The focus moved, or what it stands on changed: its layers go there and show it, at once. `drawn`:
   * after the tiles were, one of which it may not have found before.
   */
  private follow(drawn = false): void {
    const { focus, list } = this;
    const { geometry: g } = list;
    const index = list.focusedIndex();
    const item = index === undefined ? undefined : list.items[index];
    const before = this.lit;
    if (g === null || index === undefined || item === undefined) {
      if (before === undefined) return;
      this.lit = undefined;
      for (const node of this.layers) node.style.visibility = 'hidden';
      return;
    }
    const second = list.secondId !== undefined && list.engine.focused.get()?.id === list.secondId;
    const moved = before?.index !== index;
    if (moved && before !== undefined) this.pause();
    this.lit = { index, item, second };
    const { x, y } = tilePosition(index, g, list.dir);
    this.places.forEach((place) => place.go(x, y));
    if (before === undefined) this.layers.forEach((node) => (node.style.visibility = ''));
    const tile = this.shown.get(index)?.tile;
    // In a race the tiles are drawn before the focus is there: nothing of the former one's is left.
    const again = drawn && tile !== undefined;
    if (again || moved || before.item !== item || before.second !== second)
      focus.show(item, index, second, tile);
  }

  /** No new picture while keys come; the focus rests, and they may (05 §2.9). */
  private pause(): void {
    this.unhold ??= this.list.images?.hold();
    this.resting?.();
    this.resting = this.list.clock.after(PICTURES_REST_MS, () => {
      this.resting = undefined;
      this.unhold?.();
      this.unhold = undefined;
    });
  }

  /** A programme or a favourite changed: every tile writes what it shows again. */
  private redraw(): void {
    this.shown.forEach(({ tile, item, passing }, index) => tile.show(item as T, index, passing));
    const { lit } = this;
    if (lit !== undefined)
      this.focus.show(lit.item, lit.index, lit.second, this.shown.get(lit.index)?.tile);
  }

  /** An arrow at an edge, OK held down: written on the control, shown by the layer on it. */
  private reflect(): void {
    const { focus, lit } = this;
    const tile = lit === undefined ? undefined : this.shown.get(lit.index)?.tile;
    const control = lit?.second === true ? tile?.second : tile?.control;
    for (const name of MIRRORED) {
      const value = control?.getAttribute(name) ?? null;
      // The layer is in the track that is watched: the same value again would call this without end.
      if (focus.over.getAttribute(name) === value) continue;
      if (value === null) focus.over.removeAttribute(name);
      else focus.over.setAttribute(name, value);
    }
  }
}
