// UI-21: painted tiles (DESIGN.md §18): what a key writes, what waits, and what stands on the focus.
// The rest of the virtualiser's behaviour is painted-parity.test.tsx's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import { PICTURES_REST_MS, paintedTiles, type PaintedTiles } from './painted.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import {
  films,
  focusedIndex,
  harness,
  installDom,
  mount,
  Screen,
  NameTile,
  sync,
  tileAt,
  tiles,
  track,
  unmount,
  type Dom,
  type Film,
  type Harness,
} from './test-support.tsx';
import { VirtualGrid } from './virtual-grid.tsx';
import { VirtualList } from './virtual-list.tsx';

/** What the painter was asked, in order. */
let asked: string[] = [];
let holds = 0;
let changed: (() => void) | undefined;
let watching = 0;

const images = {
  hold: () => {
    holds += 1;
    return () => {
      holds -= 1;
    };
  },
} as unknown as ImagePipeline;

const paint = (scale?: number, under = false): PaintedTiles<Film> =>
  paintedTiles<Film>({
    tile(second) {
      const control = document.createElement('button');
      const star = second ? document.createElement('button') : undefined;
      return {
        nodes: star === undefined ? [control] : [control, star],
        control,
        ...(star === undefined ? {} : { second: star }),
        show(item, index) {
          asked.push(`tile ${index}`);
          control.textContent = item.name;
        },
        clear: () => void asked.push('clear'),
      };
    },
    focus() {
      const over = document.createElement('div');
      over.dataset['over'] = '';
      return {
        over,
        ...(under ? { under: document.createElement('div') } : {}),
        show: (item, index, second) =>
          void asked.push(`focus ${index} ${item.name}${second ? ' star' : ''}`),
      };
    },
    ...(scale === undefined ? {} : { scale }),
    watch(tell) {
      changed = tell;
      watching += 1;
      return () => {
        watching -= 1;
      };
    },
  });

const list = paint();
const wall = paint(1.08, true);

function show(h: Harness, items: readonly Film[], what: 'list' | 'wall' = 'list'): HTMLElement {
  const props = {
    id: 'list',
    items,
    itemKey: (film: Film) => film.id,
    Tile: NameTile,
    label: 'Films',
    next: { prev: 'rail', up: 'toolbar' },
  };
  return mount(
    <Screen h={h} app={{ images }}>
      {what === 'list' ? (
        <VirtualList {...props} layout={CHANNEL_LIST.tv} painted={list} second={{ id: 'stars' }} />
      ) : (
        <VirtualGrid {...props} layout={POSTER_GRID.tv} painted={wall} />
      )}
    </Screen>,
  );
}

const over = (host: HTMLElement): HTMLElement => {
  const element = host.querySelector<HTMLElement>('[data-over]');
  if (element === null) throw new Error('no focus layer');
  return element;
};
const place = (host: HTMLElement, index: number): string =>
  tileAt(host, index)?.style.transform ?? '';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
  asked = [];
  holds = 0;
});
afterEach(() => {
  unmount();
  dom.restore();
});

describe('painted tiles', () => {
  it('the list goes: nothing is held, watched or waiting', () => {
    const h = harness();
    show(h, films(200));
    sync(() => h.engine.focus('s/list', { index: 0 }));
    h.press('down');
    expect([holds, watching]).toEqual([1, 1]);
    unmount();
    expect([holds, watching, h.clock.pending(), dom.queuedFrames()]).toEqual([0, 0, 0, 0]);
  });

  it('a key writes the focus layer only: no tile, and no node comes, goes or changes place', () => {
    const h = harness();
    const host = show(h, films(2000));
    sync(() => h.engine.focus('s/list', { index: 0 }));
    h.press('down');
    dom.afterMove();
    asked = [];
    const nodes = Array.from(track(host).children);
    h.press('down');
    expect(asked).toEqual(['focus 2 Film 2']);
    expect(over(host).style.transform).toBe(place(host, 2));
    expect(focusedIndex()).toBe(2);
    expect(Array.from(track(host).children)).toEqual(nodes);
  });

  it('the line that comes in is written once the move is on screen, each of its tiles once', () => {
    const h = harness();
    const host = show(h, films(2000), 'wall');
    sync(() => h.engine.focus('s/list', { index: 600 }));
    dom.afterMove();
    let lines = 0;
    for (let step = 0; step < 10; step += 1) {
      asked = [];
      h.press('down');
      expect(asked).toHaveLength(1);
      dom.frames();
      expect(asked).toHaveLength(1);
      const before = new Set(tiles(host).map((li) => li.getAttribute('aria-posinset')));
      dom.frames();
      const fresh = tiles(host).filter((li) => !before.has(li.getAttribute('aria-posinset')));
      expect(asked.filter((what) => what.startsWith('tile'))).toHaveLength(fresh.length);
      if (fresh.length > 0) lines += 1;
    }
    expect(lines).toBeGreaterThan(5);
  });

  it('the focused poster grows by its own transform, the frame over it and the halo under', () => {
    const h = harness();
    const host = show(h, films(200), 'wall');
    sync(() => h.engine.focus('s/list', { index: 1 }));
    expect(place(host, 1)).toBe(`${over(host).style.transform} scale(1.08)`);
    h.press('right');
    expect(place(host, 1)).not.toContain('scale');
    expect(place(host, 2)).toContain('scale(1.08)');
    const [first] = track(host).children;
    expect(first?.getAttribute('aria-hidden')).toBe('true');
    expect((first as HTMLElement).style.transform).toBe(over(host).style.transform);
    expect(track(host).lastElementChild).toBe(over(host));
  });

  it('the focus leaves: its layer hides, and comes back where the focus does; the star is its own', () => {
    const h = harness();
    const host = show(h, films(200));
    sync(() => h.engine.focus('s/list', { index: 4 }));
    expect(over(host).style.visibility).toBe('');
    h.press('right');
    expect(asked[asked.length - 1]).toBe('focus 4 Film 4 star');
    h.press('left');
    h.press('left');
    expect(h.engine.focused.get()?.id).toBe('s/rail');
    expect(over(host).style.visibility).toBe('hidden');
    h.press('right');
    expect(over(host).style.visibility).toBe('');
  });

  it('the pictures wait until the focus rests', () => {
    const h = harness();
    show(h, films(200), 'wall');
    sync(() => h.engine.focus('s/list', { index: 0 }));
    expect(holds).toBe(0);
    h.press('down');
    h.clock.advance(PICTURES_REST_MS - 1);
    h.press('down');
    h.clock.advance(PICTURES_REST_MS - 1);
    expect(holds).toBe(1);
    h.clock.advance(1);
    expect(holds).toBe(0);
  });

  it('what tiles show changed: each is written again, and the focus layer; an empty list has none', () => {
    const h = harness();
    const host = show(h, films(8));
    sync(() => h.engine.focus('s/list', { index: 3 }));
    asked = [];
    changed?.();
    expect(asked.filter((what) => what.startsWith('tile'))).toHaveLength(8);
    expect(asked[asked.length - 1]).toBe('focus 3 Film 3');
    show(h, []);
    expect(track(host).children).toHaveLength(0);
    show(h, films(3));
    expect(tiles(host)).toHaveLength(3);
  });

  it('a list that shrinks hides the tiles it has no item for, and takes them back', () => {
    const h = harness();
    const host = show(h, films(200));
    const full = tiles(host).length;
    show(h, films(3));
    expect(tiles(host)).toHaveLength(3);
    expect(track(host).querySelectorAll('li:not([hidden])')).toHaveLength(3);
    show(h, films(200));
    expect(track(host).querySelectorAll('li:not([hidden])')).toHaveLength(full);
    expect(tiles(host).every((li) => li.getAttribute('aria-setsize') === '200')).toBe(true);
  });

  it('an arrow at an edge shows on the layer that stands on the focus', async () => {
    const h = harness();
    const host = show(h, films(3), 'wall');
    sync(() => h.engine.focus('s/list', { index: 2 }));
    h.press('down');
    await vi.waitFor(() => expect(over(host).getAttribute('data-focus-nudge')).toBe('down'));
  });
});
