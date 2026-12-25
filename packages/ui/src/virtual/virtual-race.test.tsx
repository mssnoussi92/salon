// A held key in a long list on the TV (US-14b; DESIGN.md §17): what the race does to the components.
// Its rhythm is in race.test.ts, its cost and its pictures in features/browse/grid-race.browser.test.tsx.
import type { Unsubscribe } from '@salon/core/ports';
import { KEY_REPEAT_ATTRIBUTE, type FocusTarget } from '@salon/focus';
import type { VNode } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import { lineCount, lineOf, RAIL_ANCHOR, resolveGeometry, type ListLayout } from './geometry.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import { PICTURES_REST_MS } from './painted.ts';
import { RACE } from './race.ts';
import {
  ChannelRow,
  diffs,
  films,
  harness,
  indexes,
  installDom,
  mount,
  painting,
  pass,
  Screen,
  shift,
  sync,
  tileAt,
  tiles,
  twinOf,
  track,
  unmount,
  viewport,
  type Dom,
  type Film,
  type Harness,
  type PaintedProps,
} from './test-support.tsx';
import type { VirtualGridProps, VirtualListProps } from './types.ts';
import { VirtualGrid } from './virtual-grid.tsx';
import { VirtualList } from './virtual-list.tsx';
import { loadRace } from './virtual-view.tsx';
import styles from './virtual.module.css';
import { visibleLines } from './window.ts';

const key = (film: Film): string => film.id;
const G = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: 1004, rootPx: 16 });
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
const pillText = (position: number, total: number): string => `${position} of ${total}`;

/** Holds asked of the image pipeline and not given back. */
let holds = 0;
/** One key's hold on the pictures is the board's own: painted tiles only, until the focus rests. */
const OWN = painting.on ? 1 : 0;
const images = {
  hold: (): Unsubscribe => {
    holds += 1;
    return () => {
      holds -= 1;
    };
  },
} as unknown as ImagePipeline;

function PassingTile({ item, control, passing }: PaintedProps): VNode {
  return (
    <button type="button" {...control} data-passing={passing === true ? '' : undefined}>
      {item.name}
    </button>
  );
}

function gridView(
  h: Harness,
  items: readonly Film[],
  extra: Partial<VirtualGridProps<Film>> = {},
): VNode {
  return (
    <Screen h={h} app={{ images }}>
      <VirtualGrid
        id="grid"
        items={items}
        itemKey={key}
        Tile={PassingTile}
        {...twinOf(extra.Tile ?? PassingTile)}
        label="Films"
        layout={POSTER_GRID.tv}
        next={{ prev: 'rail', up: 'toolbar' }}
        pillText={pillText}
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
    <Screen h={h} app={{ images }}>
      <VirtualList
        id="channels"
        items={items}
        itemKey={key}
        Tile={ChannelRow}
        {...twinOf(extra.Tile ?? ChannelRow)}
        label="Channels"
        layout={CHANNEL_LIST.tv}
        next={{ prev: 'rail' }}
        pillText={pillText}
        {...extra}
      />
    </Screen>
  );
}

const focus = (h: Harness, id: string, index?: number): void =>
  sync(() => h.engine.focus(id, index === undefined ? {} : { index }));
const at = (h: Harness): FocusTarget | null => h.engine.focused.get();
const pill = (host: HTMLElement): string | undefined =>
  viewport(host).querySelector(`:scope > .${String(styles.pill)}`)?.textContent ?? undefined;
const passing = (host: HTMLElement): number[] =>
  indexes(host).filter((index) => tileAt(host, index)?.querySelector('[data-passing]') !== null);
/** Those of them that are told a key races past: painted tiles, never Preact's (DESIGN.md §18). */
const told = (these: readonly number[]): readonly number[] => (painting.on ? these : []);
/** The indexes on screen. */
function onScreen(host: HTMLElement, count: number): number[] {
  const { start, end } = visibleLines(-shift(track(host)).y, count, G);
  return Array.from({ length: count }, (_, index) => index).filter(
    (index) => lineOf(index, G) >= start && lineOf(index, G) < end,
  );
}

let dom: Dom;
beforeAll(async () => void (await loadRace()));
beforeEach(() => {
  dom = installDom();
  holds = 0;
});
afterEach(() => {
  unmount();
  dom.restore();
  document.documentElement.removeAttribute(KEY_REPEAT_ATTRIBUTE);
});

/** A press held for `ms`. */
function hold(h: Harness, ms: number, action: 'down' | 'up' = 'down'): void {
  h.press(action);
  pass(h, dom, ms, action);
}

describe('§17 a held key races through a long list', () => {
  it('rows, then screens after 2 s, in the same column, and the pill counts them (US-14 AC2)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 4);
    hold(h, 1_900);
    const rows = lineOf(at(h)?.index ?? 0, G);
    expect(rows).toBeGreaterThanOrEqual(12);
    expect(rows).toBeLessThanOrEqual(14);
    pass(h, dom, 1_000, 'down');
    const further = lineOf(at(h)?.index ?? 0, G);
    expect(further - rows).toBeGreaterThanOrEqual(14);
    expect((at(h)?.index ?? 0) % G.columns).toBe(4);
    expect(pill(host)).toBe(`${String((at(h)?.index ?? 0) + 1)} of 2000`);
    expect(document.activeElement).toBe(
      tileAt(host, at(h)?.index ?? 0)?.querySelector('button') ?? null,
    );
  });

  it('stops where it is when the key is let go, and one press moves one row again', () => {
    const h = harness();
    mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    hold(h, 5_000);
    h.press('down', 'up');
    const rest = at(h)?.index ?? 0;
    pass(h, dom, 2_000);
    expect(at(h)?.index).toBe(rest);
    h.press('down');
    h.press('down', 'up');
    pass(h, dom, 2_000);
    expect(at(h)?.index).toBe(rest + G.columns);
  });

  it('what is on screen is rendered at each step, and a step renders no more than that', () => {
    const h = harness();
    const items = films(2_000);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 0);
    hold(h, 1_000);
    const pool = tiles(host);
    let last = at(h)?.index;
    for (let gone = 0; gone < 5_000; gone += 25) {
      h.clock.advance(25);
      if (gone % 50 === 0) h.press('down', 'repeat');
      const before = new Set(indexes(host));
      const seen = diffs(dom.frames);
      if (at(h)?.index === last) continue;
      last = at(h)?.index;
      const shown = onScreen(host, items.length);
      expect(shown.filter((index) => !indexes(host).includes(index))).toEqual([]);
      const fresh = shown.filter((index) => !before.has(index));
      expect(seen.get(PassingTile) ?? 0).toBe(fresh.length);
      expect(passing(host)).toEqual(expect.arrayContaining(told(fresh)));
      for (const index of shown) {
        expect(tileAt(host, index)?.textContent).toBe(`Film ${String(index)}`);
      }
    }
    expect(tiles(host)).toEqual(pool);
  });

  it('no picture is asked for until the focus has rested 100 ms; then the tiles are drawn whole, its line first', () => {
    const h = harness();
    const host = mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    h.press('down');
    expect(holds).toBe(OWN);
    pass(h, dom, 3_000, 'down');
    expect(holds).toBe(1 + OWN);
    const shown = onScreen(host, 2_000);
    expect(passing(host)).toEqual(expect.arrayContaining(told(shown)));
    h.press('down', 'up');
    pass(h, dom, RACE.restMs - 25);
    expect(holds).toBeGreaterThan(0);
    h.clock.advance(25);
    expect(holds).toBe(0);
    const line = lineOf(at(h)?.index ?? 0, G);
    const whole = shown.filter((index) => !passing(host).includes(index));
    expect(whole).toEqual(painting.on ? shown.filter((index) => lineOf(index, G) === line) : shown);
    dom.afterMove();
    expect(passing(host)).toEqual([]);

    // Then the lines beyond the screen, one more either side at a time.
    const lines = (): number => new Set(indexes(host).map((index) => lineOf(index, G))).size;
    for (let step = 0; step < 8; step += 1) dom.afterMove();
    expect(dom.queuedFrames()).toBe(0);
    const { start, end } = visibleLines(-shift(track(host)).y, 2_000, G);
    const screen = Math.ceil(G.viewport / G.pitch);
    expect(lines()).toBe(end - start + 2 * screen);
    expect(indexes(host)).toContain((start - screen) * G.columns);
    expect(indexes(host)).toContain((end + screen) * G.columns - 1);
  });

  it('onVisible waits for the rest too: no programme is asked for the channels that race past', () => {
    const h = harness();
    const seen = vi.fn();
    mount(listView(h, films(2_000), { onVisible: seen }));
    focus(h, 's/channels', 0);
    h.press('down');
    seen.mockClear();
    pass(h, dom, 3_000, 'down');
    expect(seen).not.toHaveBeenCalled();
    h.press('down', 'up');
    pass(h, dom, 500);
    expect(seen).toHaveBeenCalledTimes(1);
    const { start, end } = seen.mock.calls[0]?.[0] as { start: number; end: number };
    expect(at(h)?.index).toBeGreaterThanOrEqual(start);
    expect(at(h)?.index).toBeLessThan(end);
  });

  it('Down to the last film of a short last row, Up to the first row; the rest of the hold stays there', () => {
    const h = harness();
    const count = 603; // 100 rows of six, and three films.
    mount(gridView(h, films(count)));
    focus(h, 's/grid', 5);
    hold(h, 12_000);
    expect(at(h)).toEqual({ id: 's/grid', index: count - 1 });
    expect(lineCount(count, G)).toBe(101);
    h.press('down', 'up');
    hold(h, 12_000, 'up');
    expect(at(h)?.id).toBe('s/grid');
    expect(lineOf(at(h)?.index ?? -1, G)).toBe(0);
    h.press('up', 'up');
    // A press of its own leaves the grid, as ever.
    h.press('up');
    expect(at(h)?.id).toBe('s/toolbar');
  });

  it('a list of channels, and its stars: the column the focus is in', () => {
    const h = harness();
    mount(listView(h, films(2_000), { second: { id: 'stars' } }));
    focus(h, 's/stars', 0);
    hold(h, 3_000);
    expect(at(h)?.id).toBe('s/stars');
    expect(at(h)?.index).toBeGreaterThan(60);
  });

  it('a remote that repeats nothing, in the first list it is held in: known from any list before it, short ones too', () => {
    const h = harness();
    mount(gridView(h, films(30)));
    focus(h, 's/grid', 0);
    h.press('right');
    h.press('right', 'up');
    unmount();
    mount(listView(h, films(2_000)));
    focus(h, 's/channels', 0);
    h.press('down');
    pass(h, dom, 3_000);
    expect(at(h)?.index).toBeGreaterThan(60);
  });

  it('a remote that repeats nothing: as fast, with the motion off while it lasts', () => {
    const h = harness();
    mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    h.press('right');
    h.press('right', 'up');
    h.press('down');
    pass(h, dom, 3_000);
    expect(lineOf(at(h)?.index ?? 0, G)).toBeGreaterThan(20);
    expect(document.documentElement.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(true);
  });
});

describe('§17 what ends the race', () => {
  it('another arrow: it moves from where the focus is, and what is left of the hold moves nothing', () => {
    const h = harness();
    mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    hold(h, 3_000);
    const from = at(h)?.index ?? 0;
    h.press('right');
    expect(at(h)?.index).toBe(from + 1);
    pass(h, dom, 1_000, 'down');
    expect(at(h)?.index).toBe(from + 1);
    expect(holds).toBe(0);
  });

  it('Back: the first film', () => {
    const h = harness();
    const host = mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    hold(h, 3_000);
    expect(h.press('back')).toBe(true);
    pass(h, dom, 1_000, 'down');
    expect(at(h)).toEqual({ id: 's/grid', index: 0 });
    expect(shift(track(host)).y).toBe(0);
    expect(passing(host)).toEqual([]);
  });

  it('the focus goes elsewhere, to a dialog or a message: the list stays where it was', () => {
    const h = harness();
    const host = mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    hold(h, 3_000);
    const { y } = shift(track(host));
    focus(h, 's/toolbar');
    pass(h, dom, 2_000);
    expect(at(h)?.id).toBe('s/toolbar');
    expect(shift(track(host)).y).toBe(y);
    expect(holds).toBe(0);
    expect(passing(host)).toEqual([]);
  });

  it('the list goes: no timer, no frame, nobody watches the focus, and the pictures are free', () => {
    const h = harness();
    let watching = 0;
    const { focused } = h.engine;
    const subscribe = focused.subscribe.bind(focused);
    vi.spyOn(focused, 'subscribe').mockImplementation((listener) => {
      watching += 1;
      const stop = subscribe(listener);
      return () => {
        watching -= 1;
        stop();
      };
    });
    mount(gridView(h, films(2_000)));
    // The board of painted tiles follows the focus too, and holds the pictures for itself.
    expect(watching).toBe(painting.on ? 2 : 1);
    focus(h, 's/grid', 0);
    hold(h, 3_000);
    expect(holds).toBe(1 + OWN);
    unmount();
    expect(watching).toBe(0);
    expect(holds).toBe(0);
    expect(h.clock.pending()).toBe(0);
    expect(dom.queuedFrames()).toBe(0);
  });
});

describe('§17 out of the list and back into it by keys: its key-ups went to what had the focus', () => {
  /** One press of a remote that says when its key is let go. */
  const tap = (h: Harness, action: 'down' | 'up' | 'right'): void => {
    h.press(action);
    pass(h, dom, 75);
    h.press(action, 'up');
    pass(h, dom, 50);
  };

  for (const known of [false, true]) {
    const remote = known ? 'has shown the list a key-up' : 'has shown the list no key-up yet';
    it(`Up to the toolbar, then Down held from there: the race, on a remote that ${remote}`, () => {
      const h = harness();
      mount(gridView(h, films(2_000)));
      focus(h, 's/grid', 0);
      if (known) tap(h, 'right');
      tap(h, 'up');
      expect(at(h)).toEqual({ id: 's/toolbar' });
      hold(h, 3_000);
      expect(at(h)?.id).toBe('s/grid');
      expect(lineOf(at(h)?.index ?? 0, G)).toBeGreaterThan(20);
      h.press('down', 'up');
      const rest = at(h);
      pass(h, dom, 2_000);
      expect(at(h)).toEqual(rest);
      expect(holds).toBe(0);
    });
  }

  it('a quick Up, Down, Up on the first row: each is a press, and the last one leaves again', () => {
    const h = harness();
    mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    tap(h, 'right');
    const places = (['up', 'down', 'up'] as const).map((action) => {
      tap(h, action);
      return at(h);
    });
    expect(places).toEqual([{ id: 's/toolbar' }, { id: 's/grid', index: 1 }, { id: 's/toolbar' }]);
  });

  it('a race that a dialog ended, its key let go there: the next hold races', () => {
    const h = harness();
    mount(gridView(h, films(2_000)));
    focus(h, 's/grid', 0);
    hold(h, 1_000);
    focus(h, 's/toolbar');
    expect(holds).toBe(1 + OWN);
    pass(h, dom, painting.on ? PICTURES_REST_MS : RACE.restMs);
    expect(holds).toBe(0);
    h.press('down', 'up');
    const from = lineOf(at(h)?.index ?? 0, G);
    hold(h, 3_000);
    expect(lineOf(at(h)?.index ?? 0, G)).toBeGreaterThan(from + 20);
  });
});

describe('§17 a refresh in the middle', () => {
  it('the race goes on from the film it had reached, wherever that is now', () => {
    const h = harness();
    const items = films(2_000);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 0);
    hold(h, 1_000);
    const was = at(h)?.index ?? 0;
    mount(gridView(h, [...films(60, 'new'), ...items]));
    expect(at(h)?.index).toBe(was + 60);
    expect(holds).toBe(1 + OWN);
    pass(h, dom, 500, 'down');
    expect(at(h)?.index).toBeGreaterThanOrEqual(was + 60 + 3 * G.columns);
    expect(onScreen(host, 2_060).filter((index) => !indexes(host).includes(index))).toEqual([]);
  });

  it('a list that is short now, or empty, ends it; nothing is missing on screen', () => {
    for (const count of [30, 0]) {
      const h = harness();
      const host = mount(gridView(h, films(2_000)));
      focus(h, 's/grid', 0);
      hold(h, 3_000);
      mount(gridView(h, films(count)));
      pass(h, dom, 1_000);
      expect(holds).toBe(0);
      expect(at(h)?.index ?? 0).toBeLessThan(Math.max(1, count));
      const shown = onScreen(host, count);
      expect(shown.filter((index) => !indexes(host).includes(index))).toEqual([]);
      unmount();
    }
  });
});

describe('§17 where nothing changes: one item a repeat', () => {
  const repeats = (h: Harness, action: 'down' | 'right'): void => {
    h.press(action);
    for (let n = 0; n < 9; n += 1) {
      h.clock.advance(50);
      h.press(action, 'repeat');
      dom.frames();
    }
  };

  it('100 items or fewer', () => {
    const h = harness();
    mount(gridView(h, films(100)));
    focus(h, 's/grid', 0);
    repeats(h, 'down');
    expect(at(h)?.index).toBe(10 * G.columns);
    expect(holds).toBe(OWN);
  });

  it('touch and desktop, whose browser scrolls', () => {
    for (const layout of [POSTER_GRID.touch, POSTER_GRID.desktop]) {
      const h = harness();
      mount(gridView(h, films(2_000), { layout }));
      focus(h, 's/grid', 0);
      const { columns } = resolveGeometry(layout, { inline: 1388, block: 1004, rootPx: 16 });
      repeats(h, 'down');
      expect(at(h)?.index).toBe(10 * columns);
      unmount();
    }
  });

  it('Right along a row or a rail, and a list with no pill', () => {
    const h = harness();
    mount(listView(h, films(2_000), { layout: RAIL }));
    focus(h, 's/channels', 0);
    repeats(h, 'right');
    expect(at(h)?.index).toBe(10);
    unmount();

    const plain = harness();
    mount(
      <Screen h={plain}>
        <VirtualList
          id="channels"
          items={films(2_000)}
          itemKey={key}
          Tile={ChannelRow}
          label="Channels"
          layout={CHANNEL_LIST.tv}
        />
      </Screen>,
    );
    focus(plain, 's/channels', 0);
    repeats(plain, 'down');
    expect(at(plain)?.index).toBe(10);
  });

  it('the feature still sees each press and each key-up, and none of the repeats the race took', () => {
    const h = harness();
    const onAction = vi.fn();
    mount(gridView(h, films(2_000), { onAction }));
    focus(h, 's/grid', 0);
    hold(h, 1_000);
    h.press('down', 'up');
    expect(onAction.mock.calls.map(([event]) => (event as { phase: string }).phase)).toEqual([
      'down',
      'up',
    ]);
  });
});
