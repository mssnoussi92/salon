// VirtualGrid and VirtualList, DESIGN.md §7, §13, §14, §15: the recycled tile pool, the list
// semantics, the element budget on QA-04's synthetic categories (US-56 AC1, US-19 AC4) and the
// CSP rules (UI-04; happy-dom, the real focus engine).
import type { ComponentType, VNode } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveGeometry } from './geometry.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import positionPillSource from './position-pill.tsx?raw';
import {
  ChannelRow,
  diffs,
  films,
  focusedIndex,
  harness,
  indexes,
  installDom,
  mount,
  painting,
  NameTile,
  pageElements,
  PosterTile,
  Screen,
  shift,
  sync,
  tileAt,
  tileRenders,
  tiles,
  twinOf,
  track,
  unmount,
  viewport,
  type Dom,
  type Film,
  type Harness,
} from './test-support.tsx';
import type { TileProps, VirtualGridProps, VirtualListProps } from './types.ts';
import virtualGridSource from './virtual-grid.tsx?raw';
import virtualListSource from './virtual-list.tsx?raw';
import { VirtualGrid } from './virtual-grid.tsx';
import { VirtualList } from './virtual-list.tsx';
import virtualViewSource from './virtual-view.tsx?raw';
import { VirtualView } from './virtual-view.tsx';
import { poolCapacity } from './window.ts';

const key = (film: Film): string => film.id;
const G = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: 1004, rootPx: 16 });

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
        Tile={NameTile}
        {...twinOf(extra.Tile ?? NameTile)}
        label="Channels"
        layout={CHANNEL_LIST.tv}
        {...extra}
      />
    </Screen>
  );
}

const focus = (h: Harness, id: string, index: number): void =>
  sync(() => h.engine.focus(id, { index }));

/** Presses Down until the rendered indexes change; returns them before and after. */
function shiftDown(h: Harness, host: HTMLElement): { before: number[]; after: number[] } {
  for (let step = 0; step < 10; step += 1) {
    const before = indexes(host);
    h.press('down');
    const after = indexes(host);
    if (after.join() !== before.join()) return { before, after };
  }
  throw new Error('no window shift in 10 presses');
}

/** What QA-04's synthetic catalogue gives this test: Node-typed, so loaded at run time only. */
interface SyntheticStream {
  readonly stream_id: number;
  readonly name: string;
}
interface Generator {
  readonly createCatalogue: (spec: unknown) => {
    readonly special: { readonly largeLiveCategoryId: string; readonly largeVodCategoryId: string };
    readonly vodStreams: (categoryId: string) => readonly SyntheticStream[];
    readonly liveStreams: (categoryId: string) => readonly SyntheticStream[];
  };
  readonly FULL_SPEC: unknown;
}

/** The 2,000-channel and the 5,000-film categories of QA-04's provider-sized catalogue. */
async function syntheticCategories(): Promise<{ channels: Film[]; films: Film[] }> {
  const { createCatalogue, FULL_SPEC } = await vi.importActual<Generator>(
    '../../../test-fixtures/generate-catalogue/index.ts',
  );
  const catalogue = createCatalogue(FULL_SPEC);
  const toFilm = (stream: SyntheticStream): Film => ({
    id: String(stream.stream_id),
    name: stream.name,
  });
  return {
    channels: catalogue.liveStreams(catalogue.special.largeLiveCategoryId).map(toFilm),
    films: catalogue.vodStreams(catalogue.special.largeVodCategoryId).map(toFilm),
  };
}

let dom: Dom;
beforeEach(() => {
  dom = installDom();
  tileRenders.count = 0;
});
afterEach(() => {
  unmount();
  dom.restore();
});

describe('§7 the recycled tile pool', () => {
  it('transform: a one-line shift adds, removes and moves no DOM node (MutationObserver), and the focused control keeps the DOM focus', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 600);
    const observer = new MutationObserver(() => undefined);
    observer.observe(track(host), { childList: true, subtree: true });
    let shifts = 0;
    for (let step = 0; step < 30; step += 1) {
      const before = indexes(host).join();
      h.press('down');
      dom.afterMove();
      const records = observer.takeRecords();
      if (indexes(host).join() !== before) shifts += 1;
      expect(records).toEqual([]);
      expect(focusedIndex()).toBe(h.engine.focused.get()?.index);
      expect(document.activeElement?.classList.contains('is-focused')).toBe(true);
    }
    observer.disconnect();
    expect(shifts).toBeGreaterThan(10);
  });

  it('transform: tiles are in slot order with key = slot; a recycled tile is patched in place with the new index and item', () => {
    const h = harness();
    const items = films(2000);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 600);
    const before = tiles(host);
    const shown = before.map((li) => li.getAttribute('aria-posinset'));
    const { after } = shiftDown(h, host);
    const now = tiles(host);
    expect(now).toHaveLength(before.length);
    now.forEach((li, slot) => expect(li).toBe(before[slot]));
    const recycled = now.filter((li, slot) => li.getAttribute('aria-posinset') !== shown[slot]);
    expect(recycled.length).toBeGreaterThan(0);
    for (const li of recycled) {
      const index = Number(li.getAttribute('aria-posinset')) - 1;
      expect(after).toContain(index);
      const button = li.querySelector('button');
      expect(button?.getAttribute('data-focus-index')).toBe(String(index));
      expect(button?.textContent).toBe(items[index]?.name);
    }
    const order = now.map((li) => Number(li.getAttribute('aria-posinset')));
    expect(order).not.toEqual([...order].sort((a, b) => a - b));
  });

  it('native: tiles are in index order with key = index; a window shift mounts the lines that enter, unmounts those that leave and moves nothing', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000), { layout: POSTER_GRID.desktop }));
    const columns = resolveGeometry(POSTER_GRID.desktop, {
      inline: 1388,
      block: 1004,
      rootPx: 16,
    }).columns;
    const kept = new Map(tiles(host).map((li) => [li.getAttribute('aria-posinset'), li]));
    const observer = new MutationObserver(() => undefined);
    observer.observe(track(host), { childList: true });
    viewport(host).scrollTop = 2000;
    viewport(host).dispatchEvent(new Event('scroll'));
    dom.frames();
    const records = observer.takeRecords();
    observer.disconnect();
    const added = records.flatMap((record) => Array.from(record.addedNodes));
    const removed = records.flatMap((record) => Array.from(record.removedNodes));
    expect(added.length).toBeGreaterThan(0);
    expect(added.length % columns).toBe(0);
    expect(removed.length % columns).toBe(0);
    expect(added.filter((node) => removed.includes(node))).toEqual([]);
    const order = tiles(host).map((li) => Number(li.getAttribute('aria-posinset')));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const moved = tiles(host).filter((li) => {
      const was = kept.get(li.getAttribute('aria-posinset'));
      return was !== undefined && was !== li;
    });
    expect(moved).toEqual([]);
  });

  it('never holds more tiles than poolCapacity(geometry), however long the list', () => {
    expect(poolCapacity(G)).toBe(61);
    for (const count of [20, 2000, 5000]) {
      const h = harness();
      const host = mount(gridView(h, films(count)));
      for (const index of [0, Math.floor(count / 2), count - 1]) {
        focus(h, 's/grid', index);
        for (let step = 0; step < 8; step += 1) {
          h.press(step < 4 ? 'up' : 'down');
          expect(tiles(host).length).toBeLessThanOrEqual(Math.min(count, poolCapacity(G)));
        }
      }
      unmount();
    }
  });

  it('a slot whose index and item did not change does not re-render on a window shift', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 600);
    for (let round = 0; round < 5; round += 1) {
      tileRenders.count = 0;
      const { before, after } = shiftDown(h, host);
      const entered = after.filter((index) => !before.includes(index));
      expect(tileRenders.count).toBe(entered.length);
    }
  });

  it('the same Tile across a re-render of the screen patches the slots in place and keeps the DOM focus; a new Tile component type remounts them (why Tile keeps its identity, DESIGN.md §9)', () => {
    const h = harness();
    const items = films(200);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 7);
    const buttons = Array.from(track(host).querySelectorAll('button'));
    const focused = document.activeElement;
    mount(gridView(h, items, { label: 'Films again' }));
    expect(Array.from(track(host).querySelectorAll('button'))).toEqual(buttons);
    expect(document.activeElement).toBe(focused);
    const Inline = (props: TileProps<Film>): VNode => <NameTile {...props} />;
    mount(gridView(h, items, { Tile: Inline as ComponentType<TileProps<Film>> }));
    const now = Array.from(track(host).querySelectorAll('button'));
    expect(now.filter((button) => buttons.includes(button))).toEqual([]);
    // The focused element itself was removed: the DOM focus was lost until rendered() gave it
    // to the new element.
    expect(focused?.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(focused);
  });

  it('element(index) answers the control the tile spread TileControl on, or null outside the window; data-focus-index follows the recycled index', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 5);
    expect(document.activeElement).toBe(tileAt(host, 5)?.querySelector('button'));
    let ringed = -1;
    sync(() => {
      h.engine.focus('s/grid', { index: 1500 });
      ringed = document.querySelectorAll('.is-focused').length;
    });
    // Painted tiles are there with the jump; Preact's come with its render.
    expect(ringed).toBe(painting.on ? 1 : 0);
    expect(document.activeElement).toBe(tileAt(host, 1500)?.querySelector('button'));
    for (let step = 0; step < 12; step += 1) h.press('down');
    for (const li of tiles(host)) {
      const index = Number(li.getAttribute('aria-posinset')) - 1;
      expect(li.querySelector('button')?.getAttribute('data-focus-index')).toBe(String(index));
    }
  });

  it.skipIf(painting.on)('calls rendered() after each window render', () => {
    const h = harness();
    mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    let renders = 0;
    const calls = h.renderedCalls.get('s/grid') ?? 0;
    for (let step = 0; step < 60; step += 1) {
      const work = diffs(() => {
        h.press('down');
        dom.afterMove();
      });
      renders += work.get(VirtualView) ?? 0;
    }
    expect(renders).toBeGreaterThan(10);
    expect((h.renderedCalls.get('s/grid') ?? 0) - calls).toBe(renders);
  });
});

describe('§13 accessibility', () => {
  it('the track is a ul with role list named by label (aria-label, or aria-labelledby)', () => {
    const h = harness();
    let host = mount(gridView(h, films(10)));
    expect(track(host).tagName).toBe('UL');
    expect(track(host).getAttribute('aria-label')).toBe('Films');
    expect(track(host).hasAttribute('aria-labelledby')).toBe(false);
    unmount();
    host = mount(gridView(harness(), films(10), { label: { labelledBy: 'movies-title' } }));
    expect(track(host).getAttribute('aria-labelledby')).toBe('movies-title');
    expect(track(host).hasAttribute('aria-label')).toBe(false);
  });

  it('each tile wrapper is an li with role listitem, aria-setsize = count and aria-posinset = index + 1', () => {
    const h = harness();
    const items = films(120);
    const host = mount(gridView(h, items));
    for (const li of tiles(host)) {
      expect(li.tagName).toBe('LI');
      expect(li.getAttribute('role')).toBe('listitem');
      expect(li.getAttribute('aria-setsize')).toBe('120');
      const index = Number(li.getAttribute('aria-posinset')) - 1;
      expect(li.querySelector('button')?.getAttribute('data-key')).toBe(items[index]?.id);
    }
    mount(gridView(h, [...items, ...films(30, 'more')]));
    expect(tiles(host).every((li) => li.getAttribute('aria-setsize') === '150')).toBe(true);
  });
});

describe('§14 element budget', () => {
  // Made once for the two tests that read it: most of their time, and more than their 5 s with the
  // laptop loaded.
  let synthetic: Awaited<ReturnType<typeof syntheticCategories>>;
  beforeAll(async () => {
    synthetic = await syntheticCategories();
  }, 30_000);

  it('a 5,000-poster TV grid with an 11-element tile keeps the page at or under 1,500 elements at the top, the middle and the end (QA-04’s 5,000-film category)', () => {
    const { films: category } = synthetic;
    expect(category).toHaveLength(5000);
    const h = harness();
    const host = mount(gridView(h, category, { Tile: PosterTile }));
    const counts: number[] = [];
    for (const index of [0, 2500, 4999]) {
      focus(h, 's/grid', index);
      expect(focusedIndex()).toBe(index);
      expect(tileAt(host, index)?.querySelectorAll('*').length).toBe(10);
      counts.push(pageElements());
    }
    for (const count of counts) expect(count).toBeLessThanOrEqual(1500);
    expect(Math.max(...counts)).toBeGreaterThan(61 * 11 * 0.9);
  });

  it('a 2,000-channel TV list with a 10-element row keeps the page at or under 1,500 elements (US-19 AC4; QA-04’s 2,000-channel category)', () => {
    const { channels } = synthetic;
    expect(channels).toHaveLength(2000);
    const h = harness();
    const host = mount(listView(h, channels, { Tile: ChannelRow, second: { id: 'stars' } }));
    for (const index of [0, 1000, 1999]) {
      focus(h, 's/channels', index);
      expect(focusedIndex()).toBe(index);
      expect(tileAt(host, index)?.querySelectorAll('*').length).toBe(9);
      expect(pageElements()).toBeLessThanOrEqual(1500);
    }
  });

  // 666 key presses, each a render of the window in happy-dom, and a count of the page's elements
  // after each: about 2 s on an idle laptop, 3 s under coverage, and up to 9 s with the laptop
  // loaded (load average 12 to 18 on 4 cores; CHORE-FLAKE-8). The work is the test, so it gets
  // 30 s, as the `tools` project's slow tests do. One count per step instead of two saves about a
  // tenth.
  it('a 2,000-poster grid: the focus walks to the end and back with never more than 1,500 elements on the page', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000), { Tile: PosterTile }));
    focus(h, 's/grid', 3);
    let most = 0;
    const step = (action: 'down' | 'up'): void => {
      h.press(action);
      const count = pageElements();
      most = Math.max(most, count);
      expect(count).toBeLessThanOrEqual(1500);
    };
    // 333 lines below the first: the last line holds 1998 and 1999 (a short line).
    for (let line = 0; line < 333; line += 1) step('down');
    expect(focusedIndex()).toBe(1999);
    for (let line = 0; line < 333; line += 1) step('up');
    expect(focusedIndex()).toBe(1);
    expect(shift(track(host)).y).toBe(0);
    expect(most).toBeGreaterThan(500);
  }, 30_000);
});

describe('§15 CSS and CSP', () => {
  it('writes styles through the CSSOM only: no style attribute in any markup string, no inline script', () => {
    for (const source of [
      virtualViewSource,
      virtualGridSource,
      virtualListSource,
      positionPillSource,
    ]) {
      expect(source).not.toMatch(/style="/);
      expect(source).not.toMatch(/<script|innerHTML|dangerouslySetInnerHTML|\beval\(|new Function/);
    }
    // Styles are objects (Preact writes them through the CSSOM) or direct element.style writes.
    expect(virtualViewSource).toMatch(/style=\{\{ transform:/);
    const host = mount(gridView(harness(), films(100)));
    expect(host.querySelectorAll('script')).toHaveLength(0);
  });

  it('the track’s transform survives a re-render of the component', () => {
    const h = harness();
    const items = films(2000);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 900);
    const written = track(host).style.transform;
    expect(written).not.toBe('');
    mount(gridView(h, items, { onBack: () => false, order: 2, class: 'again' }));
    mount(gridView(h, [...items]));
    expect(track(host).style.transform).toBe(written);
  });
});
