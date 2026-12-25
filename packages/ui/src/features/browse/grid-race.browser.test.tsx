// A held key in the TV's poster grid (US-14b; virtual DESIGN.md §17), in a real Chromium with the real
// stylesheets: what a step costs, counted in tiles and not in milliseconds, what is on screen at each
// frame, and when the posters are asked for. Placeholders only: made-up names, a one-pixel picture.
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { PICTURES_REST_MS } from '../../virtual/painted.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  film,
  settle,
  startBrowse,
  stopBrowses,
} from './test-support.tsx';

const COLUMNS = 6;
const COUNT = 2_000;
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// The one test's work is 200 drawn frames: 4 s in CI, 9 s on the build container, and 17 to 19 s
// measured with three pages and a busy process on one core, above the project's 15 s.
vi.setConfig({ testTimeout: 45_000 });

beforeAll(() => {
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
  document.documentElement.removeAttribute('data-key-repeat');
});

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

it('Down held through 2,000 films: whole rows at each frame, a step’s tiles and no more, no poster until it rests', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(
    cached(
      Array.from({ length: COUNT }, (_, i) =>
        // Every seventh has no poster: its title stands on the ornament at rest.
        film(String(i + 1), i % 7 === 0 ? {} : { image: `${PIXEL}#${String(i)}` }),
      ),
    ),
  );
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await settle();
  b.press('right');
  const track = b.posters()[0]?.closest('ul');
  const viewport = track?.parentElement;
  if (track === null || track === undefined || viewport === null || viewport === undefined) {
    throw new Error('no grid');
  }
  const changed = new Set<Element>();
  const observer = new MutationObserver((records) => {
    for (const { target } of records) {
      const tile = (target instanceof Element ? target : target.parentElement)?.closest('li');
      if (tile !== null && tile !== undefined) changed.add(tile);
    }
  });
  observer.observe(track, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  /** Pictures asked for: an `src` came. */
  const asked = (): number => track.querySelectorAll('img[src]').length;
  /** The tiles on screen, by index: what its control is called, and whether its plate is there. */
  const shown = (): Map<number, { readonly name: string; readonly seen: boolean }> => {
    const css = getComputedStyle(viewport);
    const box = viewport.getBoundingClientRect();
    const top = box.top + Number.parseFloat(css.paddingTop);
    const bottom = box.bottom - Number.parseFloat(css.paddingBottom);
    const found = new Map<number, { name: string; seen: boolean }>();
    for (const li of track.querySelectorAll('li[aria-posinset]')) {
      const at = li.getBoundingClientRect();
      if (at.bottom <= top + 1 || at.top >= bottom - 1) continue;
      const control = li.querySelector('button');
      found.set(Number(li.getAttribute('aria-posinset')) - 1, {
        name: (control?.getAttribute('aria-label') ?? '').replace(/[\u2066-\u2069]/g, ''),
        seen: (control?.getBoundingClientRect().width ?? 0) > 20,
      });
    }
    return found;
  };

  b.press('down');
  await frame();
  let steps = 0;
  let last = b.index();
  let before = new Set<number>();
  for (let gone = 0; gone < 5_000; gone += 25) {
    b.clock.advance(25);
    if (gone % 50 === 0) b.press('down', 'repeat');
    await frame();
    if (b.index() === last) continue;
    last = b.index() ?? 0;
    steps += 1;
    const now = shown();
    const first = Math.min(...now.keys());
    // Whole lines, from the first tile on screen to the last: no hole, no tile without its name.
    expect([...now.keys()].sort((x, y) => x - y)).toEqual(
      Array.from({ length: now.size }, (_, i) => first + i),
    );
    expect(first % COLUMNS).toBe(0);
    expect(now.size).toBeGreaterThanOrEqual(3 * COLUMNS);
    expect(now.has(last)).toBe(true);
    for (const [index, { name, seen }] of now) {
      expect([name, seen]).toEqual([`Film ${String(index + 1)}`, true]);
    }
    // The first step ends what the press began (a poster under way, the window's shift).
    const fresh = [...now.keys()].filter((index) => !before.has(index)).length;
    // By single lines the two tiles the focus leaves and takes are the only others. By more, the line it
    // leaves is drawn until it has: its other tiles go.
    const others = fresh > COLUMNS ? COLUMNS : 2;
    expect(changed.size).toBeLessThanOrEqual(steps > 1 ? fresh + others : Infinity);
    changed.clear();
    before = new Set(now.keys());
  }
  expect(steps).toBeGreaterThan(30);
  expect(last).toBeGreaterThan(60 * COLUMNS);
  expect(asked()).toBe(0);

  b.press('down', 'up');
  b.clock.advance(PICTURES_REST_MS);
  await expect.poll(asked).toBeGreaterThan(2 * COLUMNS);
  expect(b.index()).toBe(last);
});
