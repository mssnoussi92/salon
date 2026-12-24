// Painted tiles (UI-21; DESIGN.md §18): the TV's channel list and wall of posters, drawn so that a
// move costs as little as the TV can pay. A tile is a few nodes made once, that its painter writes to
// itself, outside Preact's diff; each one is a small layer that moves by its transform, and what says
// where the focus is (a linen row, a frame and its halo) is a layer too, so a move draws nothing of the
// tiles again. Everything else is the virtualiser's core, unchanged: the geometry, the window, the pool,
// the focus, the race. In the chunk of the screens' TV half, which the phone and the desktop never load.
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
import { tilePosition, type Geometry } from './geometry.ts';
import styles from './painted.module.css';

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
  /** The focus is on it, on its control or the second one, or has left it (null): its words' colours. */
  light?(on: 'control' | 'second' | null): void;
  /** No item any more: what it was loading stops. */
  clear(): void;
}

/** What stands on the focused tile, on layers of its own. One for the whole list; it moves with the focus. */
export interface PaintedFocus<T> {
  /** Under the tiles: a row's linen, a picture's halo. Its corner is put on the tile's. */
  readonly under?: HTMLElement;
  /** Over the tiles: a picture's frame. */
  readonly over?: HTMLElement;
  /** In the key's own frame: as little as the focus needs. `second`: the second control has it. */
  show?(item: T, index: number, second: boolean): void;
}

export interface Painter<T> {
  /** `second`: the list has a second target, so the tile has its control. */
  tile(second: boolean): PaintedTile<T>;
  focus(): PaintedFocus<T>;
  /** How much the focused tile grows (05 §2.8 sign 2), by its layer's transform: nothing is drawn. */
  readonly scale?: number;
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
  readonly seconds: Map<number, HTMLElement>;
  /** The window now: the index each slot shows, some slots empty. */
  arrange(count: number, g: Geometry): readonly (number | undefined)[];
  passes(index: number): boolean;
  focusedIndex(): number | undefined;
}

/** The core's hold on its painted tiles. */
export interface Board {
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

interface Cell<T> {
  readonly li: HTMLLIElement;
  readonly tile: PaintedTile<T>;
  index: number | undefined;
  item: T | undefined;
  passing: boolean;
  place: string;
}

function at(node: HTMLElement, x: number, y: number, scale = 1): string {
  const place = `translate(${x}px, ${y}px)${scale === 1 ? '' : ` scale(${scale})`}`;
  node.style.transform = place;
  return place;
}

export function paintedTiles<T>(painter: Painter<T>): PaintedTiles<T> {
  return (list) => new TileBoard(list, painter);
}

class TileBoard<T> implements Board {
  private readonly list: PaintedList<T>;
  private readonly painter: Painter<T>;
  /** By slot. */
  private readonly cells: Cell<T>[] = [];
  private readonly light: PaintedFocus<T>;
  /** Its layers, the ones there are. */
  private readonly layers: readonly HTMLElement[];
  /** What the focus layer shows now. */
  private lit: { index: number; item: T; second: boolean } | undefined;
  /** The focused cell: larger than the rest, its words in the focus's colours. */
  private chosen: Cell<T> | undefined;
  private unhold: Unsubscribe | undefined;
  private resting: Unsubscribe | undefined;
  private readonly unfollow: Unsubscribe;
  private readonly unwatch: Unsubscribe | undefined;
  private readonly mirror: MutationObserver | undefined;

  constructor(list: PaintedList<T>, painter: Painter<T>) {
    this.list = list;
    this.painter = painter;
    this.light = painter.focus();
    this.layers = [this.light.under, this.light.over].filter((node) => node !== undefined);
    for (const node of this.layers) {
      node.classList.add(styles.focus ?? '');
      node.setAttribute('aria-hidden', 'true');
      node.style.visibility = 'hidden';
    }
    this.unfollow = list.engine.focused.subscribe(() => this.follow());
    this.unwatch = painter.watch?.(() => this.redraw());
    if (typeof MutationObserver === 'function')
      this.mirror = new MutationObserver(() => this.reflect());
  }

  draw(): void {
    const { list, cells } = this;
    const { geometry: g, track, items } = list;
    if (g === null || track === null) return;
    if (items.length === 0) {
      this.empty();
      return;
    }
    if (cells.length === 0) this.enter(track);
    const order = list.arrange(items.length, g);
    for (let slot = 0; slot < Math.max(order.length, cells.length); slot += 1) {
      const index = order[slot];
      if (index === undefined) this.vacate(cells[slot]);
      else this.write(cells[slot] ?? this.add(slot, track), index, g);
    }
    this.follow();
  }

  leave(): void {
    this.unfollow();
    this.unwatch?.();
    this.mirror?.disconnect();
    this.resting?.();
    this.unhold?.();
    this.empty();
  }

  private enter(track: HTMLElement): void {
    const { over, under } = this.light;
    if (under !== undefined) track.appendChild(under);
    if (over !== undefined) track.appendChild(over);
    this.mirror?.observe(track, {
      subtree: true,
      attributes: true,
      attributeFilter: [...MIRRORED],
    });
  }

  /** The list has no item: its tiles go, and with them every picture. */
  private empty(): void {
    const { list, cells } = this;
    cells.forEach((cell, slot) => {
      cell.tile.clear();
      cell.li.remove();
      list.refs.delete(slot);
      list.seconds.delete(slot);
    });
    cells.length = 0;
    this.chosen = undefined;
    this.lit = undefined;
    for (const node of this.layers) {
      node.style.visibility = 'hidden';
      node.remove();
    }
    this.mirror?.disconnect();
  }

  private add(slot: number, track: HTMLElement): Cell<T> {
    const { list, light } = this;
    const tile = this.painter.tile(list.secondId !== undefined);
    const li = document.createElement('li');
    li.setAttribute('role', 'listitem');
    li.className = styles.tile ?? '';
    li.append(...tile.nodes);
    tile.control.tabIndex = -1;
    list.refs.set(slot, tile.control);
    if (tile.second !== undefined && list.secondId !== undefined) {
      tile.second.tabIndex = -1;
      tile.second.setAttribute(FOCUS_ID_ATTRIBUTE, list.secondId);
      list.seconds.set(slot, tile.second);
    }
    const cell: Cell<T> = {
      li,
      tile,
      index: undefined,
      item: undefined,
      passing: false,
      place: '',
    };
    this.cells[slot] = cell;
    track.insertBefore(li, light.over ?? null);
    return cell;
  }

  private vacate(cell: Cell<T> | undefined): void {
    if (cell === undefined || cell.index === undefined) return;
    cell.tile.clear();
    cell.index = undefined;
    cell.item = undefined;
    cell.li.hidden = true;
    cell.li.removeAttribute('aria-posinset');
  }

  private write(cell: Cell<T>, index: number, g: Geometry): void {
    const { list } = this;
    const { li, tile } = cell;
    const item = list.items[index] as T;
    const passing = list.passes(index);
    if (cell.index !== index) {
      if (cell.index === undefined) li.hidden = false;
      li.setAttribute('aria-posinset', String(index + 1));
      const shown = String(index);
      tile.control.setAttribute(FOCUS_INDEX_ATTRIBUTE, shown);
      tile.second?.setAttribute(FOCUS_INDEX_ATTRIBUTE, shown);
    }
    const count = String(list.items.length);
    if (li.getAttribute('aria-setsize') !== count) li.setAttribute('aria-setsize', count);
    if (cell.index !== index || cell.item !== item || cell.passing !== passing) {
      cell.index = index;
      cell.item = item;
      cell.passing = passing;
      tile.show(item, index, passing);
    }
    this.place(cell, g);
  }

  private place(cell: Cell<T>, g: Geometry): void {
    if (cell.index === undefined) return;
    const { x, y } = tilePosition(cell.index, g, this.list.dir);
    const scale = this.lit?.index === cell.index ? (this.painter.scale ?? 1) : 1;
    const place = `${x} ${y} ${scale}`;
    if (cell.place === place) return;
    cell.place = place;
    at(cell.li, x, y, scale);
  }

  /** The focus moved, or what it stands on changed: its layers go there, at once. */
  private follow(): void {
    const { list, light, cells } = this;
    const { geometry: g } = list;
    const index = list.focusedIndex();
    const item = index === undefined ? undefined : list.items[index];
    const before = this.lit;
    if (g === null || index === undefined || item === undefined) {
      if (before === undefined) return;
      this.lit = undefined;
      for (const node of this.layers) node.style.visibility = 'hidden';
    } else {
      const second = list.secondId !== undefined && list.engine.focused.get()?.id === list.secondId;
      const moved = before?.index !== index;
      if (moved && before !== undefined) this.pause();
      this.lit = { index, item, second };
      const { x, y } = tilePosition(index, g, list.dir);
      for (const node of this.layers) {
        at(node, x, y);
        if (before === undefined) node.style.visibility = '';
      }
      if (moved || before.item !== item || before.second !== second) {
        light.show?.(item, index, second);
      }
    }
    this.choose(g);
  }

  /** The tile under the focus takes its colours and its size; the one before gives them back. */
  private choose(g: Geometry | null): void {
    const { lit, chosen } = this;
    const now = lit === undefined ? undefined : this.cells.find((cell) => cell.index === lit.index);
    if (chosen !== undefined && chosen !== now) {
      chosen.tile.light?.(null);
      if (g !== null) this.place(chosen, g);
    }
    this.chosen = now;
    if (now === undefined || g === null) return;
    now.tile.light?.(lit?.second === true ? 'second' : 'control');
    this.place(now, g);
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
    for (const { tile, index, item, passing } of this.cells) {
      if (index !== undefined) tile.show(item as T, index, passing);
    }
    const { lit } = this;
    if (lit !== undefined) this.light.show?.(lit.item, lit.index, lit.second);
  }

  /** An arrow at an edge, OK held down: written on the control, shown by the layer on it. */
  private reflect(): void {
    const { list, lit, cells } = this;
    const cell = lit === undefined ? undefined : cells.find((c) => c.index === lit.index);
    const control = lit?.second === true ? cell?.tile.second : cell?.tile.control;
    if (list.track === null) return;
    for (const name of MIRRORED) {
      const value = control?.getAttribute(name) ?? null;
      for (const node of this.layers) {
        // The layers are in the track that is watched: the same value again would call this without end.
        if (node.getAttribute(name) === value) continue;
        if (value === null) node.removeAttribute(name);
        else node.setAttribute(name, value);
      }
    }
  }
}
