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
  shift,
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

const paint = (under = false): PaintedTiles<Film> =>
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
        show: (item, index, second, tile) =>
          void asked.push(
            `focus ${index} ${item.name}${second ? ' star' : ''}${tile === undefined ? ' alone' : ''}`,
          ),
      };
    },
    watch(tell) {
      changed = tell;
      watching += 1;
      return () => {
        watching -= 1;
      };
    },
  });

const list = paint();
const wall = paint(true);

function show(
  h: Harness,
  items: readonly Film[],
  what: 'list' | 'wall' = 'list',
  id = 'list',
): HTMLElement {
  const props = {
    id,
    items,
    itemKey: (film: Film) => film.id,
    Tile: NameTile,
    label: 'Films',
    next: { prev: 'rail', up: 'toolbar' },
  };
  return mount(
    <Screen h={h} app={{ images }}>
      {what === 'list' ? (
        <VirtualList
          key={id}
          {...props}
          layout={CHANNEL_LIST.tv}
          painted={list}
          second={{ id: id === 'list' ? 'stars' : `stars-${id}` }}
        />
      ) : (
        <VirtualGrid key={id} {...props} layout={POSTER_GRID.tv} painted={wall} />
      )}
    </Screen>,
  );
}

const over = (host: HTMLElement): HTMLElement => {
  const element = host.querySelector<HTMLElement>('[data-over]');
  if (element === null) throw new Error('no focus layer');
  return element;
};
/** Where the tile of `index` stands on the track. */
const place = (host: HTMLElement, index: number): string => {
  const li = tileAt(host, index);
  if (li === undefined) throw new Error(`index ${index} is not rendered`);
  const { x, y } = shift(li);
  return `translate(${x}px, ${y}px)`;
};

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
  it('a painter that asks for fewer lines around the screen has them, in a race too', () => {
    const h = harness();
    const few = paintedTiles<Film>(
      {
        tile: () => {
          const control = document.createElement('button');
          return { nodes: [control], control, show: () => undefined, clear: () => undefined };
        },
        focus: () => ({ over: document.createElement('div'), show: () => undefined }),
      },
      { overscan: 0.25, margin: 0.1 },
    );
    const props = {
      id: 'list',
      items: films(2000),
      itemKey: (film: Film) => film.id,
      Tile: NameTile,
      label: 'Films',
      layout: POSTER_GRID.tv,
    };
    const host = mount(
      <Screen h={h} app={{ images }}>
        <VirtualGrid {...props} painted={few} />
      </Screen>,
    );
    sync(() => h.engine.focus('s/list', { index: 600 }));
    dom.afterMove();
    const lines = new Set(tiles(host).map((li) => li.parentElement));
    expect(tiles(host).length).toBe(lines.size * 6);
    expect(lines.size).toBeLessThanOrEqual(6);
    for (let step = 0; step < 5; step += 1) {
      h.press('down');
      dom.afterMove();
      expect(tileAt(host, 600 + 6 * (step + 2))).toBeDefined();
      expect(tiles(host).length).toBeLessThanOrEqual(36);
    }
  });

  it('the list goes: nothing is held, watched or waiting', () => {
    const h = harness();
    show(h, films(200));
    sync(() => h.engine.focus('s/list', { index: 0 }));
    h.press('down');
    expect([holds, watching]).toEqual([1, 1]);
    unmount();
    expect([holds, watching, h.clock.pending(), dom.queuedFrames()]).toEqual([0, 0, 0, 0]);
  });

  it('a key writes the focused tile’s copy only: no tile, and no node comes, goes or changes place', () => {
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

  it('a line of posters is one layer; the focused one stands over it, its halo under all', () => {
    const h = harness();
    const host = show(h, films(200), 'wall');
    sync(() => h.engine.focus('s/list', { index: 1 }));
    expect(over(host).style.transform).toBe(place(host, 1));
    const line = tileAt(host, 1)?.parentElement;
    expect(line).toBe(tileAt(host, 5)?.parentElement);
    expect(line).not.toBe(tileAt(host, 6)?.parentElement);
    expect(line?.getAttribute('role')).toBe('none');
    const before = line?.innerHTML;
    h.press('right');
    expect(over(host).style.transform).toBe(place(host, 2));
    // What the focus itself writes on the two controls, and no more.
    expect(line?.querySelectorAll('.is-focused')).toHaveLength(1);
    expect(line?.innerHTML.replace(/ class="[^"]*"/g, '')).toBe(
      before?.replace(/ class="[^"]*"/g, ''),
    );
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

  it.each(['list', 'wall'] as const)(
    'the next category’s %s is made of the nodes of the one before, with nothing of it left',
    (what) => {
      const h = harness();
      const host = show(h, films(200), what);
      sync(() => h.engine.focus('s/list', { index: 120 }));
      dom.afterMove();
      h.press('right');
      over(host).setAttribute('data-focus-nudge', 'right');
      const nodes = tiles(host);
      const layer = over(host);
      sync(() => h.engine.focus('s/rail'));
      asked = [];

      const few = films(5).map((film) => ({ ...film, id: `b-${film.id}`, name: `B ${film.id}` }));
      show(h, few, what, 'other');
      // What they were loading has stopped, and each is written once.
      expect(asked.filter((words) => words === 'clear')).toHaveLength(nodes.length);
      expect(asked.filter((words) => words.startsWith('tile'))).toHaveLength(5);
      const now = tiles(host);
      expect(now).toHaveLength(5);
      expect(now.every((li) => nodes.includes(li))).toBe(true);
      expect(track(host).querySelectorAll('li:not([hidden])')).toHaveLength(5);
      now.forEach((li) => {
        const index = Number(li.getAttribute('aria-posinset')) - 1;
        expect(li.getAttribute('aria-setsize')).toBe('5');
        const [control, star] = li.querySelectorAll('button');
        expect(control?.textContent).toBe(few[index]?.name);
        expect(control?.className).toBe('');
        expect(control?.getAttribute('data-focus-index')).toBe(String(index));
        expect(star?.getAttribute('data-focus-index') ?? String(index)).toBe(String(index));
        expect(star?.getAttribute('data-focus-id') ?? 's/stars-other').toBe('s/stars-other');
      });
      expect(over(host)).toBe(layer);
      expect(layer.style.visibility).toBe('hidden');
      expect(layer.hasAttribute('data-focus-nudge')).toBe(false);
      sync(() => h.engine.focus('s/other', { index: 1 }));
      expect(layer.style.visibility).toBe('');
      expect(layer.style.transform).toBe(place(host, 1));
      expect(asked[asked.length - 1]).toBe(`focus 1 ${few[1]?.name ?? ''}`);
      expect(track(host).lastElementChild).toBe(layer);

      // A longer one again: the rest of them come back, and none is made (its first lines are fewer).
      show(h, films(200), what, 'third');
      expect(tiles(host).length).toBeGreaterThan(5);
      expect(tiles(host).every((li) => nodes.includes(li))).toBe(true);
    },
  );

  it('two lists of one painter at once have nodes of their own; so has a list with no star', () => {
    const h = harness();
    const props = {
      items: films(200),
      itemKey: (film: Film) => film.id,
      Tile: NameTile,
      label: 'Films',
      layout: CHANNEL_LIST.tv,
      painted: list,
    };
    const both = (first: boolean, starred: boolean): HTMLElement =>
      mount(
        <Screen h={h} app={{ images }}>
          {first && <VirtualList key="a" id="a" {...props} second={{ id: 'stars-a' }} />}
          <VirtualList key="b" id="b" {...props} second={{ id: 'stars-b' }} />
          {starred || <VirtualList key="c" id="c" {...props} />}
        </Screen>,
      );
    const host = both(true, true);
    const all = [...host.querySelectorAll('li')];
    expect(new Set(all).size).toBe(all.length);
    expect(host.querySelectorAll('[data-focus-id="s/stars-a"]').length).toBe(all.length / 2);
    both(false, false);
    const last = [...host.querySelectorAll('ul')].pop();
    expect(last?.querySelectorAll('li').length).toBeGreaterThan(5);
    expect(last?.querySelectorAll('li button')).toHaveLength(
      last?.querySelectorAll('li').length ?? 0,
    );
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
