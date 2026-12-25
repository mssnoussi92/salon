// The TV header's slide (05 §3.2) over the real screens, in a real Chromium with the real stylesheets
// (CHORE-SHELL-15). The header takes 176 TV px from the list under it. With the focus on the grid's
// second row that row was cut, so the list scrolled and the header left; the taller list had nothing
// to scroll, so the header came back, and so on in every frame. A list of nine or ten channels did it
// once on each key. happy-dom lays nothing out: this file counts how often the header comes and
// goes, with each key and while the focus is still. Placeholders only: made-up names, no provider.
import { writable, type InputAction, type InputEvent } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { MOVIES, SERIES } from '../../features/browse/index.ts';
import * as browse from '../../features/browse/test-support.tsx';
import { homeFeature } from '../../features/home/index.ts';
import * as home from '../../features/home/test-support.tsx';
import * as live from '../../features/live/test-support.tsx';
import { manualClock, type ManualClock } from '../../features/player/test-support.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { createShell, type Shell } from '../create-shell.ts';
import { engineFocusKeeper } from '../focus-keeper.ts';
import { settle } from '../test-support.tsx';
import { createUiMode } from '../ui-mode.ts';
import type { HeaderModel } from './header-model.ts';

const { sync } = browse;

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  // Every move at once: the slide is a transform, which changes no box, and this file waits less.
  const still = document.createElement('style');
  still.textContent = ':root[data-ui] { --motion-base: 0ms; }';
  document.head.append(still);
});

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  browse.stopBrowses();
  live.stopLive();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
};
/** The header's slide, the list's new measure in the next frame, and one to spare. */
const SLIDE = 4;
/** With the focus still: the loop made a change in every frame. */
const STILL = 4;

interface Watched {
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** How often the header left or came back since the last call. */
  slides(): number;
  /** The header is out of view, on the page as in its model. */
  away(): boolean;
}

async function watch(shell: Shell): Promise<Watched> {
  const { collapsed } = shell.context.header as HeaderModel;
  let seen = 0;
  stops.push(collapsed.subscribe(() => void (seen += 1)));
  await frames(SLIDE);
  seen = 0;
  return {
    press: (action, phase = 'down') =>
      sync(() => void shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' })),
    slides() {
      const count = seen;
      seen = 0;
      return count;
    },
    away() {
      const header = document.querySelector('header');
      const away = header !== null && header.getBoundingClientRect().top < -1;
      expect(away).toBe(collapsed.get());
      return away;
    },
  };
}

/**
 * One key at a time: the header leaves or comes back with a key once at most, and never while the
 * focus is still. Returns whether it was away after each key.
 */
async function walk(at: Watched, keys: readonly InputAction[]): Promise<boolean[]> {
  const away: boolean[] = [];
  for (const key of keys) {
    at.press(key);
    await frames(SLIDE);
    expect(at.slides()).toBeLessThanOrEqual(1);
    await frames(STILL);
    expect(at.slides()).toBe(0);
    away.push(at.away());
  }
  return away;
}

/** A key held: a repeat in every frame, then its release. */
async function hold(at: Watched, key: InputAction, repeats: number): Promise<void> {
  at.press(key);
  for (let i = 0; i < repeats; i += 1) {
    await frames(1);
    at.press(key, 'repeat');
  }
  at.press(key, 'up');
  await frames(SLIDE);
}

const DOWN: InputAction = 'down';
const UP: InputAction = 'up';

async function tv(width: number, height: number): Promise<void> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'tv');
}

/** Movies or Series on `count` titles (a category's, or the favourites), the focus on the first. */
async function posters(kind: 'movie' | 'series', count: number, from: 'category' | 'favourites') {
  const catalogue = browse.fakeCatalogue();
  const items = kind === 'movie' ? browse.films(count) : browse.seriesList(count);
  catalogue.categories.mockResolvedValue(browse.cached(browse.categories(3, kind)));
  catalogue.items.mockResolvedValue(browse.cached(items));
  const favourites = items.map((item, i) => browse.favouriteOf(item, i + 1));
  const b = await browse.startBrowse({
    uiMode: 'tv',
    catalogue,
    sections: [kind === 'movie' ? MOVIES : SERIES],
    ...(from === 'favourites' ? { library: browse.testLibrary({ favourites }).service } : {}),
  });
  await settle();
  const at = await watch(b.shell);
  at.press('right');
  await frames(SLIDE);
  expect([b.focused()?.startsWith('grid-'), b.index()]).toEqual([true, 0]);
  expect(b.posters().length).toBeGreaterThan(6);
  expect(at.away()).toBe(false);
  return { b, at };
}

/** Live TV on `count` channels (a category's, or the favourites), the focus on the first. */
async function channels(count: number, from: 'category' | 'favourites') {
  const list = live.channels(count);
  const l = await live.startLive({
    uiMode: 'tv',
    setup: (catalogue) => {
      catalogue.categories.mockResolvedValue(live.cached(live.categories(3)));
      catalogue.items.mockResolvedValue(live.cached(list));
    },
    ...(from === 'favourites'
      ? { library: live.fakeLibraryStore(list.map((each, i) => live.favourite(each, i + 1))) }
      : {}),
  });
  await settle();
  const at = await watch(l.shell);
  expect([l.focused()?.startsWith('channels-'), l.index()]).toEqual([true, 0]);
  expect(at.away()).toBe(false);
  return { l, at };
}

/** Home with its rows of cards, the focus on the first; its own harness stands in for the layout. */
async function rows() {
  const many = (kind: 'live' | 'movie' | 'series') =>
    Array.from({ length: 12 }, (_, i) => home.favourite(kind, String(i + 1)));
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const shell = createShell({
    env: { staging: false },
    clock: manualClock(),
    i18n: await createI18n({ deviceLanguage: 'en-GB' }),
    ui: createUiMode({ detected: 'tv' }),
    features: [
      homeFeature({
        account: writable(home.ACCOUNT),
        player: home.fakePlayer(),
        details: home.fakeDetails(),
      }),
    ],
    root: '/home',
    header: { account: { active: writable(null) } },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: {
      catalogue: home.fakeCatalogue().service,
      library: home.fakeLibrary({
        continueWatching: [home.inProgress('movie', '50')],
        live: many('live'),
        movie: many('movie'),
        series: many('series'),
      }).service,
    },
  });
  const host = document.createElement('div');
  document.body.append(host);
  stops.push(() => {
    sync(() => shell.unmount());
    host.remove();
  });
  sync(() => shell.mount(host));
  await settle();
  const at = await watch(shell);
  expect(engine.focused.get()?.id).toContain('/row.continue');
  expect(at.away()).toBe(false);
  return at;
}

for (const [width, height] of [
  [1920, 1080],
  [1280, 720],
] as const) {
  describe(`the header at ${String(width)} × ${String(height)}: gone with the first line, back with it (05 §3.2)`, () => {
    for (const [kind, from] of [
      ['movie', 'category'],
      ['movie', 'favourites'],
      ['series', 'category'],
      ['series', 'favourites'],
    ] as const) {
      it(`${kind}, a ${from} grid: from the second row on it stays away, also along the row`, async () => {
        await tv(width, height);
        const { b, at } = await posters(kind, 60, from);
        expect(await walk(at, [DOWN, 'right', DOWN, DOWN])).toEqual([true, true, true, true]);
        expect(b.index()).toBe(19);
        expect(await walk(at, [UP, UP, 'left', UP])).toEqual([true, true, true, false]);
        expect(b.index()).toBe(0);
      });
    }

    it('a grid of two rows', async () => {
      await tv(width, height);
      const { at } = await posters('movie', 9, 'category');
      expect(await walk(at, [DOWN, UP, DOWN])).toEqual([true, false, true]);
    });

    it('a held key in a grid', async () => {
      await tv(width, height);
      // A row for each repeat: a longer grid has a rhythm of its own (US-14b).
      const { b, at } = await posters('movie', 100, 'category');
      at.slides();
      await hold(at, DOWN, 15);
      expect([b.index(), at.slides(), at.away()]).toEqual([96, 1, true]);
      // Released on the second row: the header stays away there, and comes back on the first.
      await hold(at, UP, 14);
      expect([b.index(), at.slides(), at.away()]).toEqual([6, 0, true]);
      await hold(at, UP, 0);
      expect([b.index(), at.slides(), at.away()]).toEqual([0, 1, false]);
    });

    // Eight rows fit under the header, ten without it, and a long list.
    for (const count of width === 1920 ? [8, 9, 10, 40] : [9, 40]) {
      it(`Live TV, ${String(count)} channels`, async () => {
        await tv(width, height);
        const { l, at } = await channels(count, 'category');
        const slides = count > 8;
        // The third row is the last that stays where it is (05 §5.3 rule 4).
        const down = [false, false, slides, slides, slides, slides];
        expect(await walk(at, [DOWN, DOWN, DOWN, DOWN, DOWN, DOWN])).toEqual(down);
        const up = [slides, slides, slides, slides, slides, false];
        expect(await walk(at, [UP, UP, UP, UP, UP, UP])).toEqual(up);
        expect(l.index()).toBe(0);
        at.slides();
        await hold(at, DOWN, 5);
        expect([l.index(), at.slides()]).toEqual([6, slides ? 1 : 0]);
        await hold(at, UP, 5);
        expect([l.index(), at.slides(), at.away()]).toEqual([0, slides ? 1 : 0, false]);
      });
    }

    it('Live TV’s Favourites', async () => {
      await tv(width, height);
      const { at } = await channels(10, 'favourites');
      expect(await walk(at, [DOWN, DOWN, DOWN, DOWN])).toEqual([false, false, true, true]);
      expect(await walk(at, [UP, UP, UP, UP])).toEqual([true, true, true, false]);
    });

    it('Home, row by row', async () => {
      await tv(width, height);
      const at = await rows();
      expect(await walk(at, [DOWN, DOWN, DOWN, DOWN])).toEqual([true, true, true, true]);
      expect(await walk(at, [UP, UP, UP, UP])).toEqual([true, true, true, false]);
    });
  });
}

describe('the header and a held key’s race (US-14b): gone with its first step, back with its last', () => {
  /** What is raced through: the grid, or the channels. */
  interface Raced {
    readonly clock: Pick<ManualClock, 'advance'>;
    readonly engine: FocusEngine;
    index(): number | undefined;
  }
  /** A frame, in the list's own time: a step every 125 ms at most (RACE). */
  const FRAME_MS = 100;

  /**
   * The key held, a repeat a frame, until the focus is on `end`, then let go. The focused tile is on
   * screen at every frame. Returns where the focus was each time the header left or came back.
   */
  async function race(list: Raced, at: Watched, key: InputAction, end: number) {
    const slides: (number | undefined)[] = [];
    let steps = 0;
    const look = async (count: number): Promise<void> => {
      const from = list.index();
      for (let i = 0; i < count; i += 1) {
        list.clock.advance(FRAME_MS);
        await frames(1);
        for (let n = at.slides(); n > 0; n -= 1) slides.push(list.index());
        const focused = document.activeElement?.closest('[aria-posinset]');
        expect(Number(focused?.getAttribute('aria-posinset')) - 1).toBe(list.index());
        const box = focused?.getBoundingClientRect() ?? new DOMRect();
        const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
        expect(box.top).toBeGreaterThanOrEqual(Math.max(0, header) - 1);
        expect(box.bottom).toBeLessThanOrEqual(innerHeight + 1);
      }
      if (list.index() !== from) steps += 1;
    };
    at.slides();
    at.press(key);
    await look(1);
    for (let held = 0; held < 100 && list.index() !== end; held += 1) {
      at.press(key, 'repeat');
      await look(1);
    }
    at.press(key, 'up');
    await look(SLIDE + STILL);
    expect(list.index()).toBe(end);
    return { slides, steps };
  }

  /** The focus at once on `index`, far down: the header is away. */
  async function jump(list: Raced, at: Watched, index: number): Promise<void> {
    sync(() => list.engine.focus(list.engine.focused.get()?.id ?? '', { index }));
    await frames(SLIDE);
    expect([list.index(), at.away()]).toEqual([index, true]);
  }

  // Down and up apart: together they ran out of their 15 s on a slow machine.
  it('Movies, 30 rows down', async () => {
    await tv(1280, 720);
    const { b, at } = await posters('movie', 180, 'category');
    const down = await race(b, at, DOWN, 174);
    // By rows, then by screens (after 2 s).
    expect(down.steps).toBeLessThan(25);
    expect([down.slides, at.away()]).toEqual([[6], true]);
  });

  it('Movies, 30 rows up', async () => {
    await tv(1280, 720);
    const { b, at } = await posters('movie', 180, 'category');
    await jump(b, at, 174);
    const up = await race(b, at, UP, 0);
    expect([up.slides, at.away()]).toEqual([[0], false]);
  });

  it('Live TV, 120 channels down', async () => {
    await tv(1280, 720);
    const { l, at } = await channels(120, 'category');
    const down = await race(l, at, DOWN, 119);
    expect(down.steps).toBeLessThan(30);
    expect([down.slides, at.away()]).toEqual([[3], true]);
  });

  it('Live TV, 120 channels up', async () => {
    await tv(1280, 720);
    const { l, at } = await channels(120, 'category');
    await jump(l, at, 119);
    const up = await race(l, at, UP, 0);
    expect([up.slides, at.away()]).toEqual([[0], false]);
  });
});

describe('the header and the wheel (05 §5.6): the view moves, the focus stays', () => {
  const FIRST = 'main ul[aria-labelledby]';
  const top = (): number => document.querySelector(FIRST)?.getBoundingClientRect().top ?? 0;
  const notch = async (at: Watched, deltaY: number): Promise<number> => {
    const list = document.querySelector(FIRST);
    sync(() => void list?.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true })));
    await frames(SLIDE);
    const slides = at.slides();
    await frames(STILL);
    expect(at.slides()).toBe(0);
    return slides;
  };

  it('down from the top: the header leaves once and the view stays where the wheel took it', async () => {
    await tv(1920, 1080);
    const { b, at } = await posters('movie', 60, 'category');
    at.slides();
    const start = top();
    expect([await notch(at, 100), at.away()]).toEqual([1, true]);
    // One line up (369), and the screen with the header (176).
    expect(top() - start).toBeCloseTo(-(369 + 176), 0);
    expect(b.index()).toBe(0);
    expect([await notch(at, -100), at.away()]).toEqual([1, false]);
    expect(top()).toBeCloseTo(start, 0);
  });

  for (const screen of ['Movies', 'Live TV'] as const) {
    it(`${screen}: Back then goes to the top with the header, though the focus never left the first line; the next one leaves (US-12 AC5)`, async () => {
      await tv(1920, 1080);
      const { list, at } =
        screen === 'Movies'
          ? await posters('movie', 60, 'category').then(({ b, at }) => ({ list: b, at }))
          : await channels(40, 'category').then(({ l, at }) => ({ list: l, at }));
      at.slides();
      const start = top();
      expect([await notch(at, 100), await notch(at, 100), at.away()]).toEqual([1, 0, true]);
      expect(await walk(at, ['back'])).toEqual([false]);
      expect(list.index()).toBe(0);
      expect(top()).toBeCloseTo(start, 0);
      const back: InputEvent = { action: 'back', phase: 'down', heldMs: 0, at: 0, source: 'keys' };
      sync(() => expect(list.engine.handle(back)).toBe(false));
    });
  }

  it('up, on the second row with the whole grid in view: the header comes back', async () => {
    await tv(1920, 1080);
    const { b, at } = await posters('movie', 9, 'category');
    expect(await walk(at, [DOWN])).toEqual([true]);
    expect([await notch(at, 100), at.away()]).toEqual([0, true]);
    expect([await notch(at, -100), at.away()]).toEqual([1, false]);
    expect(b.index()).toBe(6);
    // The next key follows the focus again.
    expect(await walk(at, ['right', UP])).toEqual([true, false]);
  });
});
