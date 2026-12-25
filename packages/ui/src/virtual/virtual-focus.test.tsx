// VirtualGrid and VirtualList, DESIGN.md §8, §10–§12: the focus node and its second target, the
// position pill, the wheel and the scroll callbacks, right-to-left (UI-04; happy-dom, the real
// focus engine and binding; test-support.tsx stubs the layout and records registrations).
import type { InputEvent } from '@salon/core/ports';
import type { FocusEngine, FocusNodeSpec, FocusTarget, IndexKeys } from '@salon/focus';
import type { VNode } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveGeometry,
  tilePosition,
  trackShift,
  RAIL_ANCHOR,
  type ListLayout,
} from './geometry.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import { PILL_IDLE_MS } from './pill.ts';
import { PositionPill } from './position-pill.tsx';
import {
  ChannelRow,
  diffs,
  films,
  harness,
  indexes,
  installDom,
  mount,
  painting,
  NameTile,
  pass,
  Screen,
  scrollWrites,
  shift,
  sync,
  tileAt,
  tileRenders,
  tiles,
  twinOf,
  track,
  trackWrites,
  unmount,
  viewport,
  type Dom,
  type Film,
  type Harness,
} from './test-support.tsx';
import type { TileProps, VirtualGridProps, VirtualListProps } from './types.ts';
import { VirtualGrid } from './virtual-grid.tsx';
import { VirtualList } from './virtual-list.tsx';
import { loadRace } from './virtual-view.tsx';
import css from './virtual.module.css?raw';
import styles from './virtual.module.css';
import { anchoredOffset, poolCapacity, visibleLines } from './window.ts';

const key = (film: Film): string => film.id;
const G = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: 1004, rootPx: 16 });
const L = resolveGeometry(CHANNEL_LIST.tv, { inline: 1388, block: 1004, rootPx: 16 });
/** A Home rail of posters (176 TV px wide, 24 apart), as in geometry.test.ts. */
const RAIL: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'inline',
  tileSize: 176,
  tileCross: 316,
  gap: 24,
  padding: { start: 0, end: 0, cross: 16 },
  anchor: RAIL_ANCHOR,
};
const R = resolveGeometry(RAIL, { inline: 1388, block: 1004, rootPx: 16 });

const pillText = (position: number, total: number): string => `${position} of ${total}`;

function gridView(
  h: Harness,
  items: readonly Film[],
  extra: Partial<VirtualGridProps<Film>> = {},
): VNode {
  return (
    <Screen h={h}>
      <VirtualGrid
        id="grid"
        items={items}
        itemKey={key}
        Tile={NameTile}
        {...twinOf(extra.Tile ?? NameTile)}
        label="Films"
        layout={POSTER_GRID.tv}
        next={{ prev: 'rail', up: 'toolbar' }}
        {...extra}
      />
    </Screen>
  );
}

function listView(
  h: Harness,
  items: readonly Film[],
  extra: Partial<VirtualListProps<Film>> = {},
): VNode {
  return (
    <Screen h={h}>
      <VirtualList
        id="channels"
        items={items}
        itemKey={key}
        Tile={ChannelRow}
        {...twinOf(extra.Tile ?? ChannelRow)}
        label="Channels"
        layout={CHANNEL_LIST.tv}
        next={{ prev: 'rail' }}
        {...extra}
      />
    </Screen>
  );
}

/** A channel list with its star column (05 §4.6). */
const starred = (
  h: Harness,
  items: readonly Film[],
  extra: Partial<VirtualListProps<Film>> = {},
): VNode => listView(h, items, { second: { id: 'stars' }, ...extra });

const focus = (h: Harness, id: string, index?: number): void =>
  sync(() => h.engine.focus(id, index === undefined ? {} : { index }));

const at = (h: Harness): FocusTarget | null => h.engine.focused.get();

/** The latest spec registered for a node, its fields read live. */
function specOf(h: Harness, id: string): FocusNodeSpec & { count?: number; keys?: IndexKeys } {
  const found = h.registered.filter((spec) => spec.id === id).pop();
  if (found === undefined) throw new Error(`${id} is not registered`);
  return found;
}

const wheel = (host: HTMLElement, deltaY: number): void =>
  sync(() => void viewport(host).dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode: 0 })));

/** The star control of the tile showing `index`. */
function star(host: HTMLElement, index: number): HTMLElement {
  const element = tileAt(host, index)?.querySelector<HTMLElement>('[data-star]');
  if (element === null || element === undefined) throw new Error(`no star at ${index}`);
  return element;
}

function rowButton(host: HTMLElement, index: number): HTMLElement {
  const element = tileAt(host, index)?.querySelector<HTMLElement>('[data-key]');
  if (element === null || element === undefined) throw new Error(`no row at ${index}`);
  return element;
}

const pill = (host: HTMLElement): HTMLElement | null =>
  viewport(host).querySelector<HTMLElement>(`:scope > .${styles.pill}`);

/** The visible indexes at an offset, as onVisible reports them. */
function visible(offset: number, count: number): { start: number; end: number } {
  const lines = visibleLines(offset, count, G);
  return { start: lines.start * G.columns, end: Math.min(count, lines.end * G.columns) };
}

/** The body of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
}

/** Every click a ClickTile's controls saw, with the focus when its onClick ran. */
const clicks: {
  readonly what: 'row' | 'star';
  readonly index: number;
  readonly at: FocusTarget | null;
}[] = [];
let watched: FocusEngine | undefined;

/** A tile whose controls record their clicks: the row, and the star when the list has one. */
function ClickTile(props: TileProps<Film>): VNode {
  const { control, second, item, index } = props;
  const record = (what: 'row' | 'star') => (): void => {
    clicks.push({ what, index, at: watched?.focused.get() ?? null });
  };
  return (
    <>
      <button type="button" {...control} data-key={item.id} onClick={record('row')}>
        {item.name}
      </button>
      {second === undefined ? null : (
        <button type="button" {...second} data-star={item.id} onClick={record('star')} />
      )}
    </>
  );
}

let dom: Dom;
beforeAll(async () => void (await loadRace()));
beforeEach(() => {
  dom = installDom();
  clicks.length = 0;
  watched = undefined;
});
afterEach(() => {
  unmount();
  dom.restore();
});

describe('§8 the focus engine', () => {
  it('VirtualGrid registers a grid with columns from the geometry; VirtualList a column (axis block) or a row (axis inline); under the nearest FocusZone, scoped', () => {
    const h = harness();
    mount(gridView(h, films(100)));
    expect(specOf(h, 's/grid')).toMatchObject({
      type: 'grid',
      columns: G.columns,
      count: 100,
      parent: 's/main',
    });
    unmount();

    mount(listView(h, films(100)));
    expect(specOf(h, 's/channels')).toMatchObject({ type: 'column', count: 100, parent: 's/main' });
    unmount();

    mount(listView(h, films(100), { id: 'shelf', layout: RAIL }));
    expect(specOf(h, 's/shelf')).toMatchObject({ type: 'row', count: 100, parent: 's/main' });
    expect(track(document).getAttribute('data-focus-id')).toBe('s/shelf');
  });

  it('count follows items.length through update({ count }); keys come from listKeys(items, itemKey), one per items array', () => {
    const h = harness();
    const items = films(100);
    mount(gridView(h, items));
    const spec = specOf(h, 's/grid');
    const keys = spec.keys;
    expect(keys?.at(5)).toBe('f5');
    expect(keys?.indexOf('f42')).toBe(42);

    h.updates.length = 0;
    mount(gridView(h, items, { class: 'other' }));
    expect(spec.keys).toBe(keys);
    expect(h.updates).toEqual([]);

    mount(gridView(h, films(150, 'g')));
    expect(spec.count).toBe(150);
    expect(spec.keys).not.toBe(keys);
    expect(spec.keys?.at(149)).toBe('g149');
    expect(spec.keys?.indexOf('f5')).toBe(-1);
    expect(h.updates).toEqual([{ id: 's/grid', patch: { count: 150, columns: G.columns } }]);
    expect(h.registered.filter((s) => s.id === 's/grid')).toHaveLength(1);
  });

  it('order, next, entryIndex, onBack and onAction are read live: a re-render never re-registers', () => {
    const h = harness();
    const items = films(500);
    const first = { onBack: vi.fn(() => false), onAction: vi.fn() };
    mount(gridView(h, items, { order: 1, entryIndex: () => 3, ...first }));
    const spec = specOf(h, 's/grid');
    const registrations = h.registered.length;

    const second = { onBack: vi.fn(() => true), onAction: vi.fn() };
    mount(
      gridView(h, items, { order: 2, next: { prev: 'toolbar' }, entryIndex: () => 9, ...second }),
    );
    expect(h.registered).toHaveLength(registrations);
    expect(spec.order).toBe(2);
    expect(spec.next).toEqual({ prev: 's/toolbar' });

    focus(h, 's/grid');
    expect(at(h)).toEqual({ id: 's/grid', index: 9 });
    h.press('down');
    expect(h.press('back')).toBe(true);
    expect(second.onAction).toHaveBeenCalledTimes(1);
    expect(second.onBack).toHaveBeenCalledTimes(1);
    expect(first.onAction).not.toHaveBeenCalled();
    expect(first.onBack).not.toHaveBeenCalled();
  });

  it('an arrow’s repeat and up phases pass through the core to the feature’s onAction, then the engine; a long list keeps the repeats for its race (§17)', () => {
    const h = harness();
    const seen: string[] = [];
    const onAction = (event: InputEvent): undefined => {
      seen.push(`${event.action}:${event.phase}`);
      return undefined;
    };
    mount(gridView(h, films(100), { onAction, pillText }));
    focus(h, 's/grid', 0);
    expect(h.press('down')).toBe(true);
    expect(h.press('down', 'repeat')).toBe(true);
    expect(at(h)).toEqual({ id: 's/grid', index: 12 });
    expect(h.press('down', 'up')).toBe(false);
    expect(seen).toEqual(['down:down', 'down:repeat', 'down:up']);

    // Without a feature handler the phases still pass through.
    const bare = harness();
    unmount();
    mount(gridView(bare, films(500)));
    focus(bare, 's/grid', 0);
    expect(bare.press('down', 'repeat')).toBe(true);
    expect(at(bare)).toEqual({ id: 's/grid', index: 6 });
    expect(bare.press('down', 'up')).toBe(false);
  });

  it('Back with the view scrolled focuses index 0, scrolls to the top and is consumed (US-12 AC5); at the top it is not consumed', () => {
    const h = harness();
    const host = mount(gridView(h, films(500)));
    focus(h, 's/grid', 60);
    expect(shift(track(host)).y).toBeLessThan(0);
    expect(h.press('back')).toBe(true);
    expect(at(h)).toEqual({ id: 's/grid', index: 0 });
    expect(shift(track(host)).y).toBe(0);
    expect(document.activeElement).toBe(rowButton(host, 0));

    expect(h.press('back')).toBe(false);
    focus(h, 's/grid', 7);
    expect(shift(track(host)).y).toBe(0);
    expect(h.press('back')).toBe(false);
    expect(at(h)).toEqual({ id: 's/grid', index: 7 });
  });

  it('native: Back with the focus on index 0 and the view scrolled by a finger or the wheel writes 0; a second Back is not consumed', () => {
    const h = harness();
    const onScrolled = vi.fn();
    const host = mount(gridView(h, films(500), { layout: POSTER_GRID.touch, onScrolled }));
    focus(h, 's/grid', 0);
    viewport(host).scrollTop = 1200;
    viewport(host).dispatchEvent(new Event('scroll'));
    dom.frames();
    expect(onScrolled.mock.calls).toEqual([[true]]);
    dom.reset();
    expect(h.press('back')).toBe(true);
    expect(viewport(host).scrollTop).toBe(0);
    expect(scrollWrites(dom, viewport(host))).toEqual(['animated']);
    expect(at(h)).toEqual({ id: 's/grid', index: 0 });
    expect(onScrolled.mock.calls).toEqual([[true], [false]]);
    expect(h.press('back')).toBe(false);
  });

  it('the feature’s onBack runs before Back to the start and wins when it consumes', () => {
    const h = harness();
    let consume = true;
    const onBack = vi.fn((): boolean => consume);
    const host = mount(gridView(h, films(500), { onBack }));
    focus(h, 's/grid', 60);
    expect(h.press('back')).toBe(true);
    expect(onBack).toHaveBeenCalledWith({ id: 's/grid', index: 60 });
    expect(at(h)).toEqual({ id: 's/grid', index: 60 });

    consume = false;
    expect(h.press('back')).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(at(h)).toEqual({ id: 's/grid', index: 0 });
    expect(shift(track(host)).y).toBe(0);
  });

  it('a click or tap on a tile focuses it first (source pointer, no scroll), before the tile’s own onClick runs', () => {
    const h = harness();
    watched = h.engine;
    const host = mount(gridView(h, films(500), { Tile: ClickTile }));
    focus(h, 's/grid', 0);
    // Line 5 is in the window; a key reveal would scroll to it (anchoredOffset > 0).
    expect(anchoredOffset(31, 500, G)).toBeGreaterThan(0);
    const button = rowButton(host, 31);
    dom.reset();
    sync(() => button.click());
    expect(clicks).toEqual([{ what: 'row', index: 31, at: { id: 's/grid', index: 31 } }]);
    expect(document.activeElement).toBe(button);
    expect(trackWrites(dom, track(host))).toEqual([]);
    expect(shift(track(host)).y).toBe(0);
  });

  it('OK on the focused tile clicks its control once (the engine’s element.click())', () => {
    const h = harness();
    watched = h.engine;
    mount(gridView(h, films(500), { Tile: ClickTile }));
    focus(h, 's/grid', 3);
    expect(h.press('ok')).toBe(true);
    expect(clicks).toEqual([{ what: 'row', index: 3, at: { id: 's/grid', index: 3 } }]);
    expect(at(h)).toEqual({ id: 's/grid', index: 3 });
  });

  it('Left from column 1 leaves the grid through next.prev (the category rail), Up from row 1 through next.up', () => {
    const h = harness();
    mount(gridView(h, films(500)));
    focus(h, 's/grid', 6);
    h.press('left');
    expect(at(h)?.id).toBe('s/rail');
    focus(h, 's/grid', 2);
    h.press('up');
    expect(at(h)?.id).toBe('s/toolbar');
  });
});

describe('§8 a second focus target per tile', () => {
  it('VirtualList with second registers a second column node (second.id, scoped) with the list’s count and keys, sorted right after the list (order + 0.5); without second, none; a rail ignores it', () => {
    const h = harness();
    const items = films(200);
    mount(starred(h, items));
    const list = specOf(h, 's/channels');
    const stars = specOf(h, 's/stars');
    expect(stars).toMatchObject({
      type: 'column',
      count: 200,
      order: 0.5,
      beside: 's/channels',
      parent: list.parent,
    });
    expect(stars.keys).toBe(list.keys);
    expect(list.next).toEqual({ prev: 's/rail', next: 's/stars' });
    expect(stars.next).toEqual({ prev: 's/channels' });

    mount(starred(h, items, { order: 3 }));
    expect(list.order).toBe(3);
    expect(stars.order).toBe(3.5);
    unmount();

    const plain = harness();
    const host = mount(listView(plain, items));
    expect(plain.registered.map((spec) => spec.id)).not.toContain('s/stars');
    expect(host.querySelector('[data-star]')).toBeNull();
    unmount();

    const shelf = harness();
    const rail = mount(starred(shelf, items, { id: 'shelf', layout: RAIL }));
    expect(shelf.registered.map((spec) => spec.id)).not.toContain('s/stars');
    expect(rail.querySelector('[data-star]')).toBeNull();
  });

  it('every tile gets a SecondTileControl with the second node’s data-focus-id; the second node’s element(index) answers the slot’s second ref, or null outside the window', () => {
    const h = harness();
    const host = mount(starred(h, films(200)));
    const lookup = h.elements.get('s/stars');
    expect(tiles(host).length).toBeGreaterThan(10);
    for (const li of tiles(host)) {
      const index = Number(li.getAttribute('aria-posinset')) - 1;
      const control = star(host, index);
      expect(control.getAttribute('data-focus-id')).toBe('s/stars');
      expect(control.getAttribute('data-focus-index')).toBe(String(index));
      expect(control.getAttribute('tabindex')).toBe('-1');
      expect(lookup?.(index)).toBe(control);
      expect(h.elements.get('s/channels')?.(index)).toBe(rowButton(host, index));
    }
    expect(lookup?.(199)).toBeNull();
    expect(track(host).getAttribute('data-focus-id')).toBe('s/channels');
  });

  it('Right on row i focuses star i, Left on star i focuses row i, Up and Down move along the stars; the list scrolls for both through one reveal, one window and one pool', () => {
    const h = harness();
    const host = mount(starred(h, films(200)));
    focus(h, 's/channels', 3);
    h.press('right');
    expect(at(h)).toEqual({ id: 's/stars', index: 3 });
    expect(document.activeElement).toBe(star(host, 3));

    for (let step = 0; step < 10; step += 1) {
      dom.reset();
      h.press('down');
      expect(trackWrites(dom, track(host)).length).toBeLessThanOrEqual(1);
      expect(tiles(host).length).toBeLessThanOrEqual(poolCapacity(L));
    }
    expect(at(h)).toEqual({ id: 's/stars', index: 13 });
    expect(document.activeElement).toBe(star(host, 13));
    expect(shift(track(host)).y).toBe(-anchoredOffset(13, 200, L));
    // One pool: every tile holds its row and its star.
    expect(tiles(host).every((li) => li.querySelectorAll('button').length === 2)).toBe(true);

    h.press('left');
    expect(at(h)).toEqual({ id: 's/channels', index: 13 });
    expect(document.activeElement).toBe(rowButton(host, 13));
    h.press('up');
    h.press('right');
    h.press('up');
    expect(at(h)).toEqual({ id: 's/stars', index: 11 });
    expect(shift(track(host)).y).toBe(-anchoredOffset(11, 200, L));
  });

  it('beside the rows, not under them: Down on the last row stays there, Up from the first star goes where its row’s does', () => {
    const h = harness();
    mount(starred(h, films(20)));
    focus(h, 's/channels', 19);
    h.press('down');
    expect(at(h)).toEqual({ id: 's/channels', index: 19 });
    h.press('right');
    h.press('down');
    expect(at(h)).toEqual({ id: 's/stars', index: 19 });
    focus(h, 's/channels', 0);
    h.press('up');
    const above = at(h)?.id;
    expect(['s/channels', 's/stars']).not.toContain(above);
    focus(h, 's/channels', 0);
    h.press('right');
    h.press('up');
    expect(at(h)?.id).toBe(above);
  });

  it('entry at the row’s index: row 10, Right, Down, Down, Left lands on row 12; then Down, Right lands on star 13, never the second node’s stale memory', () => {
    const h = harness();
    mount(starred(h, films(200)));
    focus(h, 's/channels', 10);
    h.press('right');
    h.press('down');
    h.press('down');
    h.press('left');
    expect(at(h)).toEqual({ id: 's/channels', index: 12 });
    h.press('down');
    h.press('right');
    expect(at(h)).toEqual({ id: 's/stars', index: 13 });
  });

  it('entered from elsewhere, a node takes the feature’s entryIndex, else the remembered index of whichever of the two held the focus last', () => {
    const h = harness();
    mount(starred(h, films(200)));
    focus(h, 's/channels', 4);
    h.press('right');
    h.press('down');
    h.press('down');
    focus(h, 's/toolbar');
    focus(h, 's/channels');
    expect(at(h)).toEqual({ id: 's/channels', index: 6 });
    h.press('down');
    focus(h, 's/toolbar');
    focus(h, 's/stars');
    expect(at(h)).toEqual({ id: 's/stars', index: 7 });
    unmount();

    const fed = harness();
    mount(starred(fed, films(200), { entryIndex: () => 20 }));
    focus(fed, 's/channels');
    expect(at(fed)).toEqual({ id: 's/channels', index: 20 });
    focus(fed, 's/toolbar');
    focus(fed, 's/stars');
    expect(at(fed)).toEqual({ id: 's/stars', index: 20 });
    // From the partner, the row's index still wins.
    focus(fed, 's/channels', 5);
    fed.press('right');
    expect(at(fed)).toEqual({ id: 's/stars', index: 5 });
  });

  it('OK on a star clicks it once and the focus stays; a tap on a star focuses the second node at that index (source pointer) before its onClick; followDom on a star finds the second node', () => {
    const h = harness();
    watched = h.engine;
    const host = mount(starred(h, films(200), { Tile: ClickTile }));
    focus(h, 's/channels', 4);
    h.press('right');
    expect(h.press('ok')).toBe(true);
    expect(clicks).toEqual([{ what: 'star', index: 4, at: { id: 's/stars', index: 4 } }]);
    expect(at(h)).toEqual({ id: 's/stars', index: 4 });

    clicks.length = 0;
    focus(h, 's/channels', 0);
    expect(anchoredOffset(9, 200, L)).toBeGreaterThan(0);
    const tapped = star(host, 9);
    dom.reset();
    sync(() => tapped.click());
    expect(clicks).toEqual([{ what: 'star', index: 9, at: { id: 's/stars', index: 9 } }]);
    expect(trackWrites(dom, track(host))).toEqual([]);
    expect(document.activeElement).toBe(tapped);

    focus(h, 's/channels', 2);
    sync(() => h.engine.followDom(star(host, 8)));
    expect(at(h)).toEqual({ id: 's/stars', index: 8 });
  });

  it('Back with the view scrolled focuses the list’s index 0 from either node; a same-length revalidation calls update({}) and a window render calls rendered() on both handles', () => {
    const h = harness();
    const items = films(200);
    const host = mount(starred(h, items));
    focus(h, 's/channels', 30);
    expect(h.press('back')).toBe(true);
    expect(at(h)).toEqual({ id: 's/channels', index: 0 });
    expect(shift(track(host)).y).toBe(0);

    focus(h, 's/channels', 30);
    h.press('right');
    expect(at(h)).toEqual({ id: 's/stars', index: 30 });
    expect(h.press('back')).toBe(true);
    expect(at(h)).toEqual({ id: 's/channels', index: 0 });
    expect(shift(track(host)).y).toBe(0);

    h.updates.length = 0;
    mount(starred(h, [...items].reverse()));
    expect(h.updates).toEqual([
      { id: 's/channels', patch: {} },
      { id: 's/stars', patch: {} },
    ]);

    h.renderedCalls.clear();
    const before = indexes(host).join();
    for (let step = 0; step < 20 && indexes(host).join() === before; step += 1) {
      h.press('up');
      dom.afterMove();
    }
    expect(indexes(host).join()).not.toBe(before);
    expect(h.renderedCalls.get('s/channels')).toBeGreaterThan(0);
    expect(h.renderedCalls.get('s/stars')).toBe(h.renderedCalls.get('s/channels'));
  });
});

describe('§10 the position pill', () => {
  it('shows pillText(position, total) at the viewport’s top end while Down repeats on a grid of more than 100 items', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { pillText }));
    focus(h, 's/grid', 0);
    h.press('down');
    expect(pill(host)).toBeNull();
    pass(h, dom, 800, 'down');
    const index = at(h)?.index ?? 0;
    expect(index).toBeGreaterThan(G.columns);
    expect(pill(host)?.textContent).toBe(`${index + 1} of 500`);
    expect(pill(host)?.parentElement).toBe(viewport(host));
    expect(rule('.pill')).toContain('position: absolute;');
    expect(rule('.pill')).toContain('top: calc(var(--clip-start, 0px) + var(--space-3));');
    expect(rule('.pill')).toContain('right: calc(var(--clip-inline, 0px) + var(--space-3));');
    expect(rule("[dir='rtl'] .pill")).toContain(
      'left: calc(var(--clip-inline, 0px) + var(--space-3));',
    );
  });

  it('hides PILL_IDLE_MS after the last move (Clock), and on a list of 100 items or fewer never shows', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { pillText }));
    focus(h, 's/grid', 0);
    h.press('down');
    pass(h, dom, 800, 'down');
    const shown = pill(host)?.textContent;
    h.press('down', 'up');
    pass(h, dom, PILL_IDLE_MS - 150);
    expect(pill(host)?.textContent).toBe(shown);
    pass(h, dom, 150);
    expect(pill(host)).toBeNull();
    expect(h.clock.pending()).toBe(0);
    unmount();

    const few = harness();
    const small = mount(gridView(few, films(100), { pillText }));
    focus(few, 's/grid', 0);
    for (let step = 0; step < 10; step += 1) few.press('down', 'repeat');
    expect(at(few)?.index).toBe(60);
    expect(pill(small)).toBeNull();
    expect(few.clock.pending()).toBe(painting.on ? 1 : 0);
  });

  it('while it counts, only the pill and the tiles that come on screen render', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { pillText }));
    focus(h, 's/grid', 0);
    h.press('down');
    pass(h, dom, 600, 'down');
    let moves = 0;
    for (let gone = 0; gone < 1_200; gone += 25) {
      const from = at(h)?.index;
      const shown = indexes(host);
      h.clock.advance(25);
      h.press('down', 'repeat');
      tileRenders.count = 0;
      const seen = diffs(dom.frames);
      const moved = at(h)?.index !== from;
      if (moved) moves += 1;
      expect(seen.has(PositionPill)).toBe(moved);
      expect(tileRenders.count).toBe(indexes(host).filter((i) => !shown.includes(i)).length);
    }
    expect(moves).toBeGreaterThan(8);
    expect(pill(host)?.textContent).toBe(`${(at(h)?.index ?? 0) + 1} of 500`);
  });

  it('is aria-hidden; the native model and a list without pillText show none', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { pillText }));
    focus(h, 's/grid', 0);
    h.press('down');
    pass(h, dom, 800, 'down');
    expect(pill(host)?.getAttribute('aria-hidden')).toBe('true');
    unmount();

    const touch = harness();
    const native = mount(gridView(touch, films(500), { pillText, layout: POSTER_GRID.touch }));
    focus(touch, 's/grid', 0);
    for (let step = 0; step < 5; step += 1) touch.press('down', 'repeat');
    expect(viewport(native).children).toHaveLength(1);
    unmount();

    const bare = harness();
    const plain = mount(gridView(bare, films(500)));
    focus(bare, 's/grid', 0);
    for (let step = 0; step < 5; step += 1) bare.press('down', 'repeat');
    wheel(plain, 100);
    expect(viewport(plain).children).toHaveLength(1);
  });
});

describe('§11 pointer, wheel and touch', () => {
  it('transform: one wheel notch scrolls one line, the focus stays, the window follows the view, the pill shows the first visible item', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { pillText }));
    focus(h, 's/grid', 0);
    const focused = document.activeElement;
    dom.reset();
    wheel(host, 60);
    expect(trackWrites(dom, track(host))).toEqual([]);
    wheel(host, 40);
    expect(trackWrites(dom, track(host))).toEqual(['animated']);
    expect(shift(track(host)).y).toBe(-G.pitch);
    expect(at(h)).toEqual({ id: 's/grid', index: 0 });
    expect(document.activeElement).toBe(focused);
    expect(pill(host)?.textContent).toBe(`${visible(G.pitch, 500).start + 1} of 500`);

    for (let notch = 0; notch < 20; notch += 1) wheel(host, 100);
    const offset = 21 * G.pitch;
    expect(shift(track(host)).y).toBe(-offset);
    const shown = visible(offset, 500);
    const rendered = indexes(host);
    for (let index = shown.start; index < shown.end; index += 1) expect(rendered).toContain(index);
    expect(rendered).toContain(0);
    expect(document.activeElement).toBe(focused);
    expect(pill(host)?.textContent).toBe(`${shown.start + 1} of 500`);
  });

  it('native: no wheel handling of its own, the browser scrolls', () => {
    const h = harness();
    const host = mount(gridView(h, films(500), { layout: POSTER_GRID.touch }));
    expect(dom.listeners.filter((entry) => entry.type === 'wheel')).toEqual([]);
    expect(dom.listeners).toContainEqual({ type: 'scroll', options: { passive: true } });
    dom.reset();
    wheel(host, 100);
    expect(scrollWrites(dom, viewport(host))).toEqual([]);
    expect(trackWrites(dom, track(host))).toEqual([]);
    unmount();

    const tv = harness();
    dom.listeners.length = 0;
    mount(gridView(tv, films(500)));
    expect(dom.listeners).toContainEqual({ type: 'wheel', options: { passive: true } });
    expect(dom.listeners.filter((entry) => entry.type === 'scroll')).toEqual([]);
  });

  it('onScrolled(true) when the view leaves its first line, onScrolled(false) when it comes back, once each', () => {
    const h = harness();
    const onScrolled = vi.fn();
    const host = mount(gridView(h, films(500), { onScrolled }));
    focus(h, 's/grid', 0);
    for (let step = 0; step < 10; step += 1) h.press('down');
    expect(shift(track(host)).y).toBeLessThan(0);
    for (let step = 0; step < 10; step += 1) h.press('up');
    expect(shift(track(host)).y).toBe(0);
    expect(onScrolled.mock.calls).toEqual([[true], [false]]);

    wheel(host, 100);
    wheel(host, 100);
    wheel(host, -100);
    wheel(host, -100);
    expect(onScrolled.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  describe('the TV header gives the list its height when it leaves (CHORE-SHELL-15)', () => {
    /** The shell's part: under the header the viewport is 176 px shorter, and row 2 is cut. */
    const UNDER = 712;
    function underHeader(items: readonly Film[]) {
      const h = harness();
      dom.size.block = UNDER;
      const slides: boolean[] = [];
      const onScrolled = (away: boolean): void => {
        slides.push(away);
        dom.size.block = away ? UNDER + 176 : UNDER;
      };
      const host = mount(gridView(h, items, { onScrolled }));
      /** Frames with the focus still: the list measures its box in each. */
      const still = (): void => {
        for (let frame = 0; frame < 6; frame += 1) {
          dom.resize();
          dom.frames();
        }
      };
      const press = (key: 'up' | 'down' | 'right'): void => {
        h.press(key);
        still();
      };
      focus(h, 's/grid', 0);
      still();
      return { h, host, slides, still, press, y: () => shift(track(host)).y };
    }

    it('row 2, cut under it and whole without it: it leaves once, and comes back on row 1', () => {
      const { h, slides, press, y } = underHeader(films(60));
      press('down');
      expect([at(h)?.index, slides, y()]).toEqual([6, [true], 0]);
      press('right');
      press('down');
      press('up');
      expect([at(h)?.index, slides, y()]).toEqual([7, [true], 0]);
      press('up');
      expect([at(h)?.index, slides, y()]).toEqual([1, [true, false], 0]);
    });

    it('Back on row 2 goes to the first poster and brings it back; a second Back isn’t consumed', () => {
      const { h, slides, still, press } = underHeader(films(9));
      press('down');
      expect(h.press('back')).toBe(true);
      still();
      expect([at(h)?.index, slides]).toEqual([0, [true, false]]);
      expect(h.press('back')).toBe(false);
    });

    it('Back after the wheel, the focus still on the first poster, goes to the top and brings it back; a second Back isn’t consumed', () => {
      const { h, host, slides, still, y } = underHeader(films(60));
      wheel(host, 100);
      wheel(host, 100);
      still();
      expect([at(h)?.index, slides, y()]).toEqual([0, [true], -2 * G.pitch]);
      expect(h.press('back')).toBe(true);
      still();
      expect([at(h)?.index, slides, y()]).toEqual([0, [true, false], 0]);
      expect(document.activeElement).toBe(rowButton(host, 0));
      expect(h.press('back')).toBe(false);
    });

    it('a list that gets shorter while the focus is elsewhere brings it back', () => {
      const { h, slides, still, press, y } = underHeader(films(60));
      press('down');
      press('down');
      focus(h, 's/rail', 0);
      still();
      expect([slides, y() < 0]).toEqual([[true], true]);
      mount(
        gridView(h, films(3), {
          onScrolled: (away) => void slides.push(away),
        }),
      );
      still();
      expect(slides).toEqual([true, false]);
    });

    it('the wheel moves the view and nothing moves it back to the focus; at the top it is back', () => {
      const { h, host, slides, still, press, y } = underHeader(films(60));
      wheel(host, 100);
      still();
      expect([at(h)?.index, slides, y()]).toEqual([0, [true], -G.pitch]);
      wheel(host, -100);
      still();
      expect([slides, y()]).toEqual([[true, false], 0]);

      // On row 2 with nothing more to scroll: the next notch up brings it back, and it stays.
      press('down');
      expect(slides).toEqual([true, false, true]);
      wheel(host, -100);
      still();
      expect([at(h)?.index, slides, y()]).toEqual([6, [true, false, true, false], 0]);
      // The next key follows the focus again: row 2 is whole, so the header leaves.
      press('right');
      expect([at(h)?.index, slides, y()]).toEqual([7, [true, false, true, false, true], 0]);
    });
  });

  it('onVisible(range) after a render that changed the visible indexes, not on every key press', () => {
    const h = harness();
    const onVisible = vi.fn();
    const host = mount(gridView(h, films(500), { onVisible }));
    expect(onVisible.mock.calls).toEqual([[visible(0, 500)]]);
    focus(h, 's/grid', 0);
    onVisible.mockClear();
    for (let step = 0; step < 5; step += 1) h.press('right');
    h.press('down');
    expect(onVisible).not.toHaveBeenCalled();

    let last = visible(0, 500);
    const changes: { start: number; end: number }[] = [];
    for (let step = 0; step < 12; step += 1) {
      h.press('down');
      const now = visible(-shift(track(host)).y, 500);
      if (now.start !== last.start || now.end !== last.end) changes.push(now);
      last = now;
    }
    expect(changes.length).toBeGreaterThan(0);
    expect(onVisible.mock.calls).toEqual(changes.map((range) => [range]));
  });
});

describe('§12 right-to-left', () => {
  it('with dir="rtl" column 0 is at the right edge, Left moves to the next item, and next.prev is still the rail on the inline-start side', () => {
    document.body.style.direction = 'rtl';
    const h = harness();
    sync(() => h.dir.set('rtl'));
    const host = mount(gridView(h, films(100)));
    const first = tileAt(host, 0);
    if (first === undefined) throw new Error('no tile 0');
    expect(shift(first).x).toBe(tilePosition(0, G, 'rtl').x);
    expect(shift(first).x).toBe(-tilePosition(0, G, 'ltr').x);
    expect(shift(first).x).toBeLessThan(0);
    expect(rule("[dir='rtl'] .tile")).toContain('right: 0;');

    focus(h, 's/grid', 0);
    h.press('left');
    expect(at(h)).toEqual({ id: 's/grid', index: 1 });
    h.press('right');
    h.press('right');
    expect(at(h)?.id).toBe('s/rail');
  });

  it('a rail’s track slides toward the right in RTL', () => {
    document.body.style.direction = 'rtl';
    const h = harness();
    sync(() => h.dir.set('rtl'));
    const host = mount(listView(h, films(50), { id: 'shelf', layout: RAIL, Tile: NameTile }));
    focus(h, 's/shelf', 0);
    for (let step = 0; step < 10; step += 1) h.press('left');
    expect(at(h)).toEqual({ id: 's/shelf', index: 10 });
    expect(shift(track(host))).toEqual(trackShift(anchoredOffset(10, 50, R), R, 'rtl'));
    expect(shift(track(host)).x).toBeGreaterThan(0);
  });
});
