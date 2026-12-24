// VirtualGrid and VirtualList, DESIGN.md §3–§6: measured once per layout, the two scroll models,
// anchored scrolling with its instant writes and revalidation, and the render window (UI-04).
// happy-dom with the real focus engine and binding; test-support.tsx stubs ResizeObserver and
// requestAnimationFrame, sizes the viewport and logs layout reads and style writes.
import type { FocusRegistration } from '@salon/focus';
import type { VNode } from 'preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  contentSize,
  lineCount,
  lineOf,
  resolveGeometry,
  tilePosition,
  type GridLayout,
} from './geometry.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import {
  diffs,
  films,
  focusedIndex,
  harness,
  indexes,
  installDom,
  logOf,
  mount,
  painting,
  NameTile,
  Screen,
  screenY,
  scrollWrites,
  shift,
  SkeletonTile,
  sync,
  tileAt,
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
import type { VirtualGridProps, VirtualListProps } from './types.ts';
import { VirtualGrid } from './virtual-grid.tsx';
import { VirtualList } from './virtual-list.tsx';
import { VirtualView } from './virtual-view.tsx';
import css from './virtual.module.css?raw';
import styles from './virtual.module.css';
import { anchoredOffset, maxOffset, poolCapacity, visibleLines } from './window.ts';

const key = (film: Film): string => film.id;
/** S11's grid and S10's channel rows on the 1920 canvas, the header slid away (05 §3.2). */
const G = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: 1004, rootPx: 16 });
const L = resolveGeometry(CHANNEL_LIST.tv, { inline: 1388, block: 1004, rootPx: 16 });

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
        next={{ prev: 'rail' }}
        {...extra}
      />
    </Screen>
  );
}

const focus = (h: Harness, id: string, index: number): void =>
  sync(() => h.engine.focus(id, { index }));

const wheel = (host: HTMLElement, deltaY: number): void =>
  sync(() => void viewport(host).dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode: 0 })));

/** Opens a dialog (a trap) over the screen; the function it returns closes it (a `restore` landing). */
function dialog(h: Harness): () => void {
  const button = document.createElement('button');
  document.body.append(button);
  let trap: FocusRegistration | undefined;
  let item: FocusRegistration | undefined;
  sync(() => {
    trap = h.engine.register({ id: 'dlg', type: 'trap', layout: 'column' });
    item = h.engine.register({ id: 'dlg/ok', type: 'item', parent: 'dlg' }, () => button);
  });
  return () =>
    sync(() => {
      trap?.unregister();
      item?.unregister();
      button.remove();
    });
}

/** The body of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
}

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  unmount();
  dom.restore();
});

describe('§3 layouts, measured once', () => {
  it('measures the viewport and the root font size once on mount, in a layout effect, before the first tiles render', () => {
    const tilesAtRead: number[] = [];
    dom.onRead = (name) => {
      if (name === 'clientHeight') tilesAtRead.push(document.querySelectorAll('li').length);
    };
    const host = mount(gridView(harness(), films(100)));
    expect(tilesAtRead).toEqual([0]);
    expect(dom.reads.get('clientWidth')).toBe(1);
    expect(dom.log.filter((entry) => entry.what === 'root')).toHaveLength(1);
    expect(indexes(host)).toHaveLength(36);
  });

  it('re-measures on a ResizeObserver callback (one per frame) and when the layout prop changes, never in a key move’s reveal, element() or a key handler (getBoundingClientRect, client*, offset*, scroll* and getComputedStyle spied); the only other read is an instant write’s style read (§5), never on a key press', () => {
    const h = harness();
    const items = films(2000);
    mount(gridView(h, items));
    focus(h, 's/grid', 0);
    dom.reset();
    for (let step = 0; step < 40; step += 1) h.press('down');
    h.press('right');
    h.press('up');
    h.press('ok');
    expect(h.engine.focused.get()).toEqual({ id: 's/grid', index: 235 });
    dom.afterMove();
    expect(dom.total()).toBe(0);

    dom.resize();
    dom.resize();
    dom.resize();
    expect(dom.total()).toBe(0);
    expect(dom.queuedFrames()).toBe(1);
    dom.frames();
    expect(dom.reads.get('clientHeight')).toBe(1);

    dom.reset();
    mount(gridView(h, items, { layout: { ...POSTER_GRID.tv } }));
    expect(dom.reads.get('clientHeight')).toBe(1);
  });

  it('a resize that changes a grid’s columns calls update({ columns }) and keeps the focused item where it was on screen, written instantly (no reveal comes: the core writes it)', () => {
    const auto: GridLayout = { ...POSTER_GRID.desktop, scroll: 'transform' };
    dom.size.inline = 1280;
    const h = harness();
    const host = mount(gridView(h, films(2000), { layout: auto }));
    focus(h, 's/grid', 70);
    const before = screenY(host, 70);
    const focused = h.engine.focused.get();
    dom.reset();
    dom.size.inline = 900;
    dom.resize();
    dom.frames();
    expect(h.engine.focused.get()).toBe(focused);
    expect(screenY(host, 70)).toBe(before);
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    expect(focusedIndex()).toBe(70);
    h.press('down');
    expect(h.engine.focused.get()?.index).toBe(75);
  });

  it('renders the same tiles at a 1280 × 720 and a 1920 × 1080 TV root size, scaled (UX-2)', () => {
    const host = mount(gridView(harness(), films(500)));
    const full = tiles(host).map((li) => [li.getAttribute('aria-posinset'), shift(li)] as const);
    unmount();
    dom.size.inline = Math.round((1388 * 2) / 3);
    dom.size.block = Math.round((1004 * 2) / 3);
    document.documentElement.style.fontSize = `${(16 * 2) / 3}px`;
    const small = mount(gridView(harness(), films(500)));
    const scaled = tiles(small).map((li) => [li.getAttribute('aria-posinset'), shift(li)] as const);
    expect(scaled.map(([index]) => index)).toEqual(full.map(([index]) => index));
    scaled.forEach(([, at], n) => {
      const big = full[n]?.[1] ?? { x: NaN, y: NaN };
      expect(Math.abs(at.x - (big.x * 2) / 3)).toBeLessThanOrEqual(1);
      expect(Math.abs(at.y - (big.y * 2) / 3)).toBeLessThanOrEqual(1);
    });
  });
});

describe('§3 room for the focus on TV (05 §2.8, UI-13a a5)', () => {
  it('the viewport clips further out than its parent’s box, and measures the parent’s', () => {
    const h = harness();
    const items = films(200);
    const host = mount(gridView(h, items));
    const before = track(host).getAttribute('style');
    dom.size.inline = 1388 + 160;
    dom.size.block = 1004 + 256;
    const box = viewport(host).style;
    box.paddingTop = '192px';
    box.paddingBottom = '64px';
    box.paddingLeft = '80px';
    box.paddingRight = '80px';
    dom.resize();
    dom.frames();
    expect(track(host).getAttribute('style')).toBe(before);
  });

  it('marks a grid that has moved: at its start only, the light may reach above it', () => {
    const h = harness();
    const host = mount(gridView(h, films(200)));
    focus(h, 's/grid', 0);
    expect(viewport(host).hasAttribute('data-scrolled')).toBe(false);
    for (let line = 0; line < 4; line += 1) h.press('down');
    expect(viewport(host).hasAttribute('data-scrolled')).toBe(true);
    focus(h, 's/grid', 0);
    expect(viewport(host).hasAttribute('data-scrolled')).toBe(false);
  });
});

describe('§4 scroll models', () => {
  it('transform: the viewport clips (overflow hidden) and the track moves by one translate written by the core, never by a render', () => {
    const h = harness();
    const items = films(2000);
    const host = mount(gridView(h, items));
    const own = `${styles.viewport} ${styles.transform} ${styles.grid}`;
    expect(viewport(host).className).toBe(own);
    expect(rule('.viewport')).toContain('overflow: hidden');
    focus(h, 's/grid', 600);
    const moved = track(host).style.transform;
    expect(moved).toBe(`translate(0px, -${anchoredOffset(600, 2000, G)}px)`);
    mount(gridView(h, items, { onAction: () => undefined, class: 'extra' }));
    expect(track(host).style.transform).toBe(moved);
    expect(viewport(host).className).toBe(`${own} extra`);
  });

  it('native: the viewport scrolls itself; the track’s size is contentSize(count) and tiles sit at their positions in it', () => {
    const host = mount(listView(harness(), films(300), { layout: CHANNEL_LIST.desktop }));
    const g = resolveGeometry(CHANNEL_LIST.desktop, { inline: 1388, block: 1004, rootPx: 16 });
    expect(viewport(host).className).toBe(`${styles.viewport} ${styles.native}`);
    expect(rule('.native')).toContain('overflow-y: auto');
    expect(track(host).style.blockSize).toBe(`${contentSize(300, g)}px`);
    expect(track(host).style.transform).toBe('');
    for (const index of indexes(host)) {
      const at = tilePosition(index, g, 'ltr');
      expect(tileAt(host, index)?.style.transform).toBe(`translate(${at.x}px, ${at.y}px)`);
    }
  });

  it('native: a scroll event is read once per animation frame from a passive listener and updates the window', () => {
    const host = mount(listView(harness(), films(2000), { layout: CHANNEL_LIST.desktop }));
    expect(dom.listeners.filter((l) => l.type === 'scroll')).toEqual([
      { type: 'scroll', options: { passive: true } },
    ]);
    dom.reset();
    const element = viewport(host);
    element.scrollTop = 56 * 1000;
    for (let n = 0; n < 3; n += 1) element.dispatchEvent(new Event('scroll'));
    expect(dom.reads.get('scrollTop')).toBeUndefined();
    expect(dom.queuedFrames()).toBe(1);
    dom.frames();
    expect(dom.reads.get('scrollTop')).toBe(1);
    expect(indexes(host)).toContain(1000);
    expect(indexes(host)).not.toContain(0);
  });
});

describe('§5 anchored scrolling', () => {
  it('a key move writes the track’s transform synchronously in reveal, before the engine moves the ring and the DOM focus', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 6);
    const atFocus: string[] = [];
    track(host).addEventListener(
      'focus',
      (event) => {
        const target = event.target as HTMLElement;
        atFocus.push(`${target.className}|${track(host).style.transform}`);
      },
      true,
    );
    let synchronous = '';
    sync(() => {
      h.engine.handle({ action: 'down', phase: 'down', heldMs: 0, at: 0, source: 'keys' });
      synchronous = track(host).style.transform;
    });
    expect(synchronous).toBe('translate(0px, -645px)');
    expect(atFocus).toEqual(['is-focused|translate(0px, -645px)']);
  });

  it('a move inside the window renders no component: only the track’s transform and the ring change (04 §2.1)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    expect(diffs(() => h.press('down')).size).toBe(0);
    expect(diffs(() => h.press('right')).size).toBe(0);
    focus(h, 's/grid', 12);
    const shown = indexes(host);
    expect(diffs(() => h.press('down')).size).toBe(0);
    expect(track(host).style.transform).toBe('translate(0px, -1014px)');
    expect(indexes(host)).toEqual(shown);
    expect(focusedIndex()).toBe(18);
  });

  it('TV poster grid: Down through rows 1–2 leaves the track still; from row 3 the focused row sits 109 TV px from the top', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 2);
    h.press('down');
    expect(shift(track(host)).y).toBe(0);
    for (let row = 3; row <= 12; row += 1) {
      h.press('down');
      expect(screenY(host, 2 + (row - 1) * 6)).toBe(109);
    }
  });

  it('TV channel list: from row 4 the focused row stays in the third slot', () => {
    const h = harness();
    const host = mount(listView(h, films(2000)));
    focus(h, 's/channels', 0);
    h.press('down');
    h.press('down');
    expect(shift(track(host)).y).toBe(0);
    for (let index = 3; index < 40; index += 1) {
      h.press('down');
      expect(screenY(host, index)).toBe(L.padStart + 2 * L.pitch);
    }
  });

  it('the last row is reached without sliding past the content’s end', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 1993);
    h.press('down');
    expect(h.engine.focused.get()?.index).toBe(1999);
    expect(-shift(track(host)).y).toBe(maxOffset(2000, G));
    expect(screenY(host, 1999) + G.tileSize + G.padEnd).toBe(G.viewport);
  });

  it('a focused row cut by a short viewport is scrolled fully into view, even in rows 1–2 (US-11 AC6)', () => {
    dom.size.block = 500;
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    h.press('down');
    expect(-shift(track(host)).y).toBe(16 + 369 + 345 - 500);
    expect(screenY(host, 6) + G.tileSize).toBe(500);
  });

  it('reveal with source pointer does not scroll (05 §5.6)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    sync(() => h.engine.focus('s/grid', { index: 30, source: 'pointer' }));
    expect(h.engine.focused.get()?.index).toBe(30);
    expect(focusedIndex()).toBe(30);
    expect(shift(track(host)).y).toBe(0);
  });

  it('native: a key move on desktop writes scrollTop = anchoredOffset; the viewport’s scroll-behavior is smooth, and auto under :root[data-key-repeat] and prefers-reduced-motion', () => {
    const h = harness();
    const host = mount(listView(h, films(300), { layout: CHANNEL_LIST.desktop }));
    const g = resolveGeometry(CHANNEL_LIST.desktop, { inline: 1388, block: 1004, rootPx: 16 });
    focus(h, 's/channels', 9);
    dom.reset();
    h.press('down');
    expect(viewport(host).scrollTop).toBe(anchoredOffset(10, 300, g));
    expect(scrollWrites(dom, viewport(host))).toEqual(['animated']);
    expect(rule('.native')).toContain('scroll-behavior: smooth');
    expect(rule(':root[data-key-repeat] .native')).toContain('scroll-behavior: auto');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.native \{\s*scroll-behavior: auto;/,
    );
  });

  it('motion is the track’s transition: transform var(--motion-base) only, instant under :root[data-key-repeat] (UI-02a, set by the input source) and prefers-reduced-motion; the core adds no class, timer or render for held arrows', () => {
    expect(rule('.track')).toContain('transition: transform var(--motion-base) var(--ease-out);');
    expect(rule('.tile')).not.toContain('transition');
    const runs = (phase: 'down' | 'repeat'): number => {
      const h = harness();
      const host = mount(gridView(h, films(2000)));
      focus(h, 's/grid', 0);
      const classes = `${viewport(host).className}|${track(host).className}`;
      let renders = 0;
      for (let step = 0; step < 30; step += 1) {
        renders += diffs(() => h.press('down', phase)).get(VirtualView) ?? 0;
      }
      expect(`${viewport(host).className}|${track(host).className}`).toBe(classes);
      // Painted tiles keep the pictures back until the focus rests (painted.test.tsx).
      expect(h.clock.pending()).toBe(painting.on ? 1 : 0);
      unmount();
      return renders;
    };
    expect(runs('repeat')).toBe(runs('down'));
  });

  it('a remount, a revalidation and a resize place the track with no transition or smooth scroll; key moves still animate', () => {
    const h = harness();
    let items = films(2000);
    let host = mount(gridView(h, items));
    focus(h, 's/grid', 600);
    h.press('down');
    unmount();
    dom.reset();
    host = mount(gridView(h, items));
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    sync(() => h.engine.focus('s/grid', { index: 606 }));
    dom.reset();
    items = [...items.slice(0, 600), ...films(3, 'new'), ...items.slice(600)];
    mount(gridView(h, items));
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    dom.reset();
    dom.size.block = 900;
    dom.resize();
    dom.frames();
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    dom.reset();
    h.press('down');
    h.press('up');
    expect(trackWrites(dom, track(host))).toEqual(['animated', 'animated']);
  });

  it('an instant write: transform, transition none on the track through the CSSOM, the transform, one style read (getComputedStyle(track).transitionProperty, no geometry), then the stylesheet’s transition again; native, scroll-behavior auto on the viewport around the scrollTop write, then removed; never on a key press (the §3 spy holds)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 300);
    dom.reset();
    dom.size.block = 800;
    dom.resize();
    dom.frames();
    const element = track(host);
    const writes = logOf(dom, element).map((entry) => `${entry.what}:${entry.value}`);
    expect(writes).toEqual([
      'transition:none',
      `transform:${element.style.transform}`,
      'read:',
      'transition:',
      // The render that follows keeps the track as long as its content.
      `block-size:${element.style.blockSize}`,
    ]);
    expect(dom.reads.get('getBoundingClientRect')).toBeUndefined();
    dom.reset();
    h.press('down');
    expect(dom.total()).toBe(0);
    unmount();

    const native = harness();
    const list = mount(listView(native, films(300), { layout: CHANNEL_LIST.desktop }));
    focus(native, 's/channels', 100);
    dom.reset();
    dom.size.block = 600;
    dom.resize();
    dom.frames();
    const scroller = viewport(list);
    const scrolls = logOf(dom, scroller)
      .filter((entry) => entry.what !== 'read')
      .map((entry) => `${entry.what}:${entry.value}`);
    expect(scrolls).toEqual([
      'scroll-behavior:auto',
      `scrollTop@auto:${scroller.scrollTop}`,
      'scroll-behavior:',
    ]);
    dom.reset();
    native.press('down');
    expect(dom.total()).toBe(0);
  });

  it('a list that mounts empty (loading) places its items instantly when they arrive, the waiting snapshot restore’s reveal included; after that a restore reveal with nothing pending (a rescue, a closing dialog’s return) animates', () => {
    const h = harness();
    const host = mount(gridView(h, [], { loading: true }));
    sync(() =>
      h.engine.restore({
        scope: 's',
        focused: { id: 's/grid', index: 600, key: 'f600' },
        memory: [],
      }),
    );
    dom.reset();
    mount(gridView(h, films(2000)));
    expect(h.engine.focused.get()).toEqual({ id: 's/grid', index: 600 });
    expect(-shift(track(host)).y).toBe(anchoredOffset(600, 2000, G));
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    const close = dialog(h);
    wheel(host, 300);
    dom.reset();
    close();
    expect(h.engine.focused.get()).toEqual({ id: 's/grid', index: 600 });
    expect(trackWrites(dom, track(host))).toEqual(['animated']);
    expect(-shift(track(host)).y).toBe(anchoredOffset(600, 2000, G));
  });

  it('revalidation records before (focused index, offset, geometry) while rendering a new non-empty array that replaces a non-empty one, in render, so the second node’s layout effect, which runs first, finds it; an empty array on either side records nothing', () => {
    const h = harness();
    const items = films(200);
    const view = (list: readonly Film[]): VNode =>
      listView(h, list, { second: { id: 'stars' }, Tile: NameTile });
    const host = mount(view(items));
    focus(h, 's/stars', 1);
    const placed = screenY(host, 1);
    expect(placed).toBe(L.padStart + L.pitch);
    // The second node's update({ count }) lands first: it finds `before` and keeps the star still.
    mount(view([...films(5, 'new'), ...items]));
    expect(h.engine.focused.get()).toEqual({ id: 's/stars', index: 6 });
    expect(screenY(host, 6)).toBe(placed);
    // Empty, then items again: nothing recorded, so the item lands at its anchor.
    mount(view([]));
    mount(view(items));
    focus(h, 's/channels', 1);
    expect(screenY(host, 1)).toBe(placed);
  });

  it('revalidation, length changed: the binding’s update({ count }) moves the focus to its key, and the restore reveal keeps the item where it was on screen (keepInPlace while before is pending)', () => {
    const h = harness();
    const items = films(200);
    const host = mount(listView(h, items));
    focus(h, 's/channels', 1);
    expect(screenY(host, 1)).toBe(104);
    dom.reset();
    mount(listView(h, [...films(5, 'new'), ...items]));
    expect(h.engine.focused.get()).toEqual({ id: 's/channels', index: 6 });
    expect(screenY(host, 6)).toBe(104);
    expect(anchoredOffset(6, 205, L)).not.toBe(-shift(track(host)).y);
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    expect(focusedIndex()).toBe(6);
  });

  it('revalidation, same length ([A, B, C, D] → [A, C, D, E], D focused): the core calls update({}) on each handle, the focus follows D to index 2, and D stays where it was on screen, with no slide (the tiles and the offset change in one commit)', () => {
    const h = harness();
    const small = films(4);
    const host = mount(listView(h, small));
    focus(h, 's/channels', 3);
    const [a, , c, d] = small;
    mount(listView(h, [a, c, d, { id: 'E', name: 'E' }] as Film[]));
    expect(h.engine.focused.get()).toEqual({ id: 's/channels', index: 2 });
    expect(document.activeElement?.getAttribute('data-key')).toBe('f3');

    const items = films(100);
    mount(listView(h, items));
    focus(h, 's/channels', 30);
    wheel(host, 200);
    expect(screenY(host, 30)).toBe(16);
    dom.reset();
    const commits = diffs(() =>
      mount(listView(h, [...items.slice(0, 5), ...items.slice(6), { id: 'x', name: 'x' }])),
    );
    expect(h.engine.focused.get()).toEqual({ id: 's/channels', index: 29 });
    expect(screenY(host, 29)).toBe(16);
    expect(document.activeElement?.getAttribute('data-key')).toBe('f30');
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    expect(commits.get(VirtualView)).toBe(1);
  });

  it('revalidation where the focused key keeps its index, or the list does not hold the focus: no reveal, the offset stays, clamped to the new content; before is cleared in the same layout effect', () => {
    const h = harness();
    const items = films(100);
    const host = mount(listView(h, items));
    focus(h, 's/channels', 30);
    wheel(host, 200);
    const offset = shift(track(host)).y;
    dom.reset();
    mount(listView(h, [...items, ...films(50, 'more')]));
    expect(h.engine.focused.get()).toEqual({ id: 's/channels', index: 30 });
    expect(shift(track(host)).y).toBe(offset);
    expect(trackWrites(dom, track(host))).toEqual([]);
    // Cleared: a later restore reveal (a dialog closing) anchors the item, it doesn't keep it.
    const close = dialog(h);
    close();
    expect(screenY(host, 30)).toBe(L.padStart + 2 * L.pitch);

    focus(h, 's/channels', 149);
    focus(h, 's/rail', 0);
    dom.reset();
    mount(listView(h, items.slice(0, 40)));
    expect(-shift(track(host)).y).toBe(maxOffset(40, L));
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
  });

  it('revalidation that moves the focused item into rows 1–2 of a grid: settleOffset’s still rows win, and the grid jumps to the top instantly', () => {
    const h = harness();
    const items = films(2000);
    const host = mount(gridView(h, items));
    focus(h, 's/grid', 12);
    expect(screenY(host, 12)).toBe(109);
    dom.reset();
    mount(gridView(h, items.slice(6)));
    expect(h.engine.focused.get()).toEqual({ id: 's/grid', index: 6 });
    expect(shift(track(host)).y).toBe(0);
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
  });

  it('a restore reveal with nothing pending (a snapshot restore after a remount, a rescue, a closing dialog’s return) scrolls like keys: the item at its anchor (anchoredOffset), not keepInPlace', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 300);
    wheel(host, 500);
    expect(screenY(host, 300)).not.toBe(109);
    const close = dialog(h);
    close();
    expect(screenY(host, 300)).toBe(109);
  });

  it('native: a new items array keeps the first visible item in place, by key, focused or not; if its key is gone, the first recorded visible key that survives, else before.index clamped; a restore reveal while before is pending does not scroll again', () => {
    const g = resolveGeometry(CHANNEL_LIST.desktop, { inline: 1388, block: 1004, rootPx: 16 });
    const desktop = { layout: CHANNEL_LIST.desktop };
    const items = films(200);
    const scrolledTo = (host: HTMLElement, top: number): void => {
      viewport(host).scrollTop = top;
      viewport(host).dispatchEvent(new Event('scroll'));
      dom.frames();
    };
    // 2,000 px down, the first visible row is 35 (8 + 35 × 56 = 1,968).
    expect(visibleLines(2000, 200, g).start).toBe(35);

    let h = harness();
    let host = mount(listView(h, items, desktop));
    scrolledTo(host, 2000);
    dom.reset();
    mount(listView(h, [...films(3, 'new'), ...items], desktop));
    expect(viewport(host).scrollTop).toBe(2000 + 3 * 56);
    expect(scrollWrites(dom, viewport(host))).toEqual(['instant']);

    dom.reset();
    mount(listView(h, [...films(3, 'new'), ...items, ...films(50, 'more')], desktop));
    expect(scrollWrites(dom, viewport(host))).toEqual([]);
    unmount();

    h = harness();
    host = mount(listView(h, items, desktop));
    scrolledTo(host, 2000);
    mount(listView(h, [...items.slice(0, 35), ...items.slice(36)], desktop));
    // f35 is gone: f36, which was one row below it, keeps its place.
    expect(viewport(host).scrollTop).toBe(2000 - 56);
    unmount();

    h = harness();
    host = mount(listView(h, items, desktop));
    scrolledTo(host, 2000);
    mount(listView(h, films(10, 'other'), desktop));
    expect(viewport(host).scrollTop).toBe(0);
    unmount();

    h = harness();
    host = mount(listView(h, items, desktop));
    focus(h, 's/channels', 40);
    const top = viewport(host).scrollTop;
    dom.reset();
    mount(listView(h, [...films(3, 'new'), ...items], desktop));
    expect(h.engine.focused.get()).toEqual({ id: 's/channels', index: 43 });
    expect(scrollWrites(dom, viewport(host))).toEqual(['instant']);
    expect(viewport(host).scrollTop).toBe(top + 3 * 56);
  });

  it('after a remount the first window and offset come from engine.remembered(id), so the first paint is already in place, with no transition from none (transform) or smooth scroll from 0 (native)', () => {
    const h = harness();
    const items = films(2000);
    mount(gridView(h, items));
    focus(h, 's/grid', 600);
    const snapshot = h.engine.snapshot('s');
    unmount();
    dom.reset();
    let host = mount(gridView(h, items));
    expect(-shift(track(host)).y).toBe(anchoredOffset(600, 2000, G));
    expect(indexes(host)).toContain(600);
    expect(trackWrites(dom, track(host))).toEqual(['instant']);
    sync(() => h.engine.restore(snapshot));
    expect(focusedIndex()).toBe(600);
    expect(-shift(track(host)).y).toBe(anchoredOffset(600, 2000, G));
    unmount();

    const native = harness();
    const g = resolveGeometry(POSTER_GRID.desktop, { inline: 1388, block: 1004, rootPx: 16 });
    mount(gridView(native, items, { layout: POSTER_GRID.desktop }));
    focus(native, 's/grid', 600);
    unmount();
    dom.reset();
    host = mount(gridView(native, items, { layout: POSTER_GRID.desktop }));
    expect(viewport(host).scrollTop).toBe(anchoredOffset(600, 2000, g));
    expect(scrollWrites(dom, viewport(host))).toEqual(['instant']);
    expect(indexes(host)).toContain(600);
  });
});

describe('§4 the track', () => {
  it('is as long as its content wherever the window is, on the block axis: its layer keeps its place (CHORE-GRID-16)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    const long = `${String(contentSize(2000, G))}px`;
    expect(track(host).style.blockSize).toBe(long);
    focus(h, 's/grid', 1500);
    expect(track(host).style.blockSize).toBe(long);
    mount(gridView(h, films(12)));
    expect(track(host).style.blockSize).toBe(`${String(contentSize(12, G))}px`);
  });
});

describe('§6 the render window', () => {
  // The three walks below have 30 s. 300 or 333 presses, each a render of the window in happy-dom
  // and a check of the tiles: about 1 s on an idle laptop under coverage, up to 4.9 s with the
  // laptop loaded (load average 9 to 12 on 4 cores), past Vitest's 5 s in a busier run
  // (CHORE-FLAKE-9). The work is the test, so it gets the time virtual-pool.test.tsx's 2,000-poster
  // walk has (CHORE-FLAKE-8).

  /** Walks Down from index 0 to the end of a 2,000-poster grid, calling `check` once each move has settled. */
  function walk(check: (host: HTMLElement, h: Harness) => void): void {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    for (let step = 0; step < lineCount(2000, G) - 1; step += 1) {
      h.press('down');
      dom.afterMove();
      check(host, h);
    }
    expect(h.engine.focused.get()?.index).toBe(1998);
  }

  it('renders at least half a screen of lines beyond each visible edge (fewer only at the list’s ends) and at most a viewport’s lines plus 2 screens in total; a kept window may hold 1.5 screens on one side and 0.5 on the other (US-56 AC1, read as a total)', () => {
    const half = Math.ceil((0.5 * G.viewport) / G.pitch);
    const lines = lineCount(2000, G);
    walk((host) => {
      const offset = -shift(track(host)).y;
      const visible = visibleLines(offset, 2000, G);
      const rendered = new Set(indexes(host).map((index) => lineOf(index, G)));
      const first = Math.min(...rendered);
      const last = Math.max(...rendered);
      expect(first).toBeLessThanOrEqual(Math.max(0, visible.start - half));
      expect(last + 1).toBeGreaterThanOrEqual(Math.min(lines, visible.end + half));
      expect(rendered.size * G.columns).toBeLessThanOrEqual(poolCapacity(G) - 1);
    });
  }, 30_000);

  it('keeps the window while it covers half a screen beyond each visible edge; past that, renders one line of tiles once the move is on screen, never with the key (CHORE-GRID-16)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    let shifts = 0;
    for (let step = 0; step < 100; step += 1) {
      const before = new Set(indexes(host));
      const withKey = diffs(() => h.press('down'));
      expect([withKey.get(VirtualView) ?? 0, withKey.get(NameTile) ?? 0]).toEqual([0, 0]);
      // The frame that shows the move renders nothing either; the next one shifts the window.
      expect(diffs(dom.frames).get(VirtualView) ?? 0).toBe(0);
      const after = diffs(dom.frames);
      const fresh = indexes(host).filter((index) => !before.has(index)).length;
      expect(fresh).toBeLessThanOrEqual(G.columns);
      expect(after.get(VirtualView) ?? 0).toBe(fresh > 0 && !painting.on ? 1 : 0);
      // A painted twin renders once more when it is made (test-support.tsx).
      const made = painting.on ? tiles(host).length - before.size : 0;
      expect(after.get(NameTile) ?? 0).toBe(fresh + made);
      if (fresh > 0) shifts += 1;
      expect(dom.queuedFrames()).toBe(0);
    }
    // One line for each line the focus goes down, but for the first ones (DESIGN.md §6).
    expect(shifts).toBeGreaterThan(90);
  });

  it('keys faster than the frames: what is on screen is always rendered, and the window catches up', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    for (let step = 1; step <= 40; step += 1) {
      h.press('down', step === 1 ? 'down' : 'repeat');
      const rendered = new Set(indexes(host).map((index) => lineOf(index, G)));
      const visible = visibleLines(-shift(track(host)).y, 2000, G);
      for (let line = visible.start; line < visible.end; line += 1) {
        expect(rendered.has(line)).toBe(true);
      }
      if (step % 5 === 0) dom.frames();
    }
    dom.afterMove();
    const visible = visibleLines(-shift(track(host)).y, 2000, G);
    const half = Math.ceil((0.5 * G.viewport) / G.pitch);
    expect(indexes(host)).toContain((visible.end + half) * G.columns - 1);
  });

  it('a list that goes before the frame of its last move shifts nothing', () => {
    const h = harness();
    mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    for (let step = 0; step < 6; step += 1) h.press('down');
    expect(dom.queuedFrames()).toBe(1);
    unmount();
    expect(dom.queuedFrames()).toBe(0);
  });

  it('a list or a size that changes while a shift waits: the shift is for what is there now, and the next key has its tiles (CHORE-GRID-16)', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    /** The window is whole around what shows, in a list of `count` films at the measured size. */
    const whole = (count: number, viewportBlock: number): void => {
      expect(dom.queuedFrames()).toBe(0);
      const g = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: viewportBlock, rootPx: 16 });
      const visible = visibleLines(-shift(track(host)).y, count, g);
      const half = Math.ceil((0.5 * g.viewport) / g.pitch);
      const rendered = new Set(indexes(host).map((index) => lineOf(index, g)));
      const last = Math.min(lineCount(count, g), visible.end + half);
      for (let line = Math.max(0, visible.start - half); line < last; line += 1) {
        expect(rendered.has(line)).toBe(true);
      }
      expect(Math.max(...indexes(host))).toBeLessThan(count);
      expect(focusedIndex()).toBe(h.engine.focused.get()?.index);
    };
    /** Down until a shift of the window waits. */
    const wait = (): void => {
      for (let step = 0; step < 20 && dom.queuedFrames() === 0; step += 1) h.press('down');
      expect(dom.queuedFrames()).toBe(1);
    };

    focus(h, 's/grid', 600);
    dom.afterMove();
    // A refresh with new films before the focused one, then one that leaves few.
    wait();
    mount(gridView(h, [...films(60, 'new'), ...films(2000)]));
    dom.afterMove();
    whole(2060, 1004);
    wait();
    mount(gridView(h, films(45)));
    dom.afterMove();
    whole(45, 1004);

    // The header slides away, or comes back: the list is measured again before the shift.
    mount(gridView(h, films(2000, 'g')));
    focus(h, 's/grid', 600);
    dom.afterMove();
    for (const block of [1180, 828]) {
      wait();
      dom.size.block = block;
      dom.resize();
      dom.afterMove();
      whole(2000, block);
    }
  });

  it('a move one line past the visible edge finds its tile rendered already: element(index) is never null on a one-step move', () => {
    const h = harness();
    mount(gridView(h, films(2000)));
    focus(h, 's/grid', 0);
    for (let step = 0; step < 300; step += 1) {
      let seen: number | undefined;
      sync(() => {
        h.engine.handle({ action: 'down', phase: 'down', heldMs: 0, at: 0, source: 'keys' });
        seen = focusedIndex();
      });
      expect(seen).toBe(h.engine.focused.get()?.index);
    }
  }, 30_000);

  it('a jump (Back to the start, a restore far away) renders the new window and calls rendered(), and the engine then rings the tile', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 1500);
    const calls = h.renderedCalls.get('s/grid') ?? 0;
    let during: number | undefined;
    sync(() => {
      h.engine.handle({ action: 'back', phase: 'down', heldMs: 0, at: 0, source: 'keys' });
      during = focusedIndex();
    });
    // Painted tiles are there with the key; Preact's come with its render.
    expect(during === 0).toBe(painting.on);
    expect(focusedIndex()).toBe(0);
    expect(tileAt(host, 0)?.querySelector('button')?.classList.contains('is-focused')).toBe(true);
    expect(h.renderedCalls.get('s/grid')).toBeGreaterThan(calls);
  });

  it('keeps the focused tile rendered when the wheel or a touch scroll takes the window away from it', () => {
    const h = harness();
    const host = mount(gridView(h, films(2000)));
    focus(h, 's/grid', 30);
    for (let notch = 0; notch < 40; notch += 1) wheel(host, 100);
    const shown = visibleLines(-shift(track(host)).y, 2000, G);
    expect(indexes(host)).toContain(30);
    expect(indexes(host)).toContain(shown.start * G.columns);
    expect(indexes(host)).not.toContain(36);
    expect(focusedIndex()).toBe(30);
    unmount();

    const touch = harness();
    const list = mount(listView(touch, films(2000), { layout: CHANNEL_LIST.touch }));
    focus(touch, 's/channels', 10);
    viewport(list).scrollTop = 64 * 1500;
    viewport(list).dispatchEvent(new Event('scroll'));
    dom.frames();
    expect(indexes(list)).toContain(10);
    expect(indexes(list)).toContain(1500);
    expect(focusedIndex()).toBe(10);
  });

  it('a window shift never moves a tile that stays on screen', () => {
    let before = new Map<string, string>();
    walk((host) => {
      const now = new Map(
        tiles(host).map((li) => [li.getAttribute('aria-posinset') ?? '', li.style.transform]),
      );
      const moved = Array.from(now).filter(([index, transform]) => {
        const was = before.get(index);
        return was !== undefined && was !== transform;
      });
      expect(moved).toEqual([]);
      before = now;
    });
  }, 30_000);

  it('loading with no items: one screen of Placeholder tiles, aria-hidden, not focusable; the node has count 0 and is skipped', () => {
    const h = harness();
    const host = mount(gridView(h, [], { loading: true, Placeholder: SkeletonTile }));
    const placeholders = Array.from(track(host).querySelectorAll('li'));
    expect(placeholders).toHaveLength(Math.ceil(G.viewport / G.pitch) * G.columns);
    for (const li of placeholders) {
      expect(li.getAttribute('aria-hidden')).toBe('true');
      expect(li.querySelector('[data-focus-index], button')).toBeNull();
    }
    sync(() => h.engine.focus('s/toolbar'));
    h.press('down');
    expect(h.engine.focused.get()).toEqual({ id: 's/toolbar' });
  });

  it('no items and not loading: no tile, count 0', () => {
    const h = harness();
    const host = mount(gridView(h, [], { Placeholder: SkeletonTile }));
    expect(track(host).children).toHaveLength(0);
    sync(() => h.engine.focus('s/grid'));
    expect(h.engine.focused.get()).toBeNull();
  });
});
