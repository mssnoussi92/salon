// What a move of the focus costs in the TV's wall of posters (CHORE-GRID-16, UI-21; US-11 AC5: 100 ms on
// a modest TV; 05 §2.8 "moving the focus changes two elements … never the layout"), in a real Chromium
// with the real stylesheets. It counts work, not milliseconds: what is written, and what moves by itself.
// Placeholders only: made-up names, no provider.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import {
  cached,
  categories,
  fakeCatalogue,
  film,
  settle,
  startBrowse,
  stopBrowses,
  type Browse,
} from './test-support.tsx';

const COLUMNS = 6;
/** What a machine busy with the whole suite may take. */
const LOADED = { timeout: 15_000 };
const TEST_MS = 40_000;

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
});

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

interface Grid {
  readonly b: Browse;
  readonly track: HTMLElement;
  /** The tiles changed since the last call: a class, a place, a word, a child. */
  readonly changed: () => number;
}

/**
 * Movies on TV, 1920 × 1080: 240 films, every second one in a French category too, so with a chip;
 * the focus on `index`.
 */
async function grid(index: number): Promise<Grid> {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(
    cached(
      categories(3).map((each, i) => (i === 1 ? { ...each, langTags: ['fr' as const] } : each)),
    ),
  );
  catalogue.items.mockResolvedValue(
    cached(
      Array.from({ length: 240 }, (_, i) =>
        film(String(i + 1), { categoryIds: i % 2 === 0 ? ['100'] : ['100', '101'] }),
      ),
    ),
  );
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await vi.waitFor(() => expect(b.posters().length).toBeGreaterThan(0), LOADED);
  await settle();
  b.press('right');
  await vi.waitFor(() => expect(b.index()).toBe(0), LOADED);
  for (let at = 0; at < index; at += at + COLUMNS <= index ? COLUMNS : 1) {
    b.press(at + COLUMNS <= index ? 'down' : 'right');
    // Each move is over, its shifted window too, before the next.
    await atRest();
  }
  await atRest();
  expect(b.index()).toBe(index);
  const track = b.posters()[0]?.closest('ul');
  if (track === null || track === undefined) throw new Error('no grid');
  const seen = new Set<Element>();
  const note = (records: readonly MutationRecord[]): void => {
    for (const { target, type, attributeName, oldValue } of records) {
      const element = target instanceof Element ? target : target.parentElement;
      // The same class set again (the frame that follows a shifted window) changes nothing.
      if (type === 'attributes' && element?.getAttribute(attributeName ?? '') === oldValue)
        continue;
      const tile = element?.closest('li');
      if (tile !== null && tile !== undefined) seen.add(tile);
    }
  };
  const observer = new MutationObserver(note);
  observer.observe(track, {
    attributes: true,
    attributeOldValue: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  return {
    b,
    track,
    changed: () => {
      note(observer.takeRecords());
      const count = seen.size;
      seen.clear();
      return count;
    },
  };
}

/** What moves by itself now: a transition or an animation, by its property. */
const moving = (within: Element): string[] =>
  // eslint-disable-next-line compat/compat -- this test's own Chromium has it; the app never calls it
  document
    .getAnimations()
    .filter(({ effect }) => effect instanceof KeyframeEffect && within.contains(effect.target))
    .map((each) => (each instanceof CSSTransition ? each.transitionProperty : 'animation'));

describe('a move of the focus in the poster grid on TV (CHORE-GRID-16)', () => {
  it(
    'along a row: two tiles change, and no frame fades in or out',
    async () => {
      const { b, track, changed } = await grid(4 * COLUMNS + 2);
      for (const key of ['right', 'right', 'left'] as const) {
        changed();
        b.press(key);
        expect(changed()).toBe(2);
        // A fade is a picture of its own per card: the grid is split around both and drawn again.
        expect(moving(track)).toEqual([]);
        await atRest();
        expect(changed()).toBe(0);
      }
    },
    TEST_MS,
  );

  it(
    'from row to row: only the grid slides; the window shifts after the move is on screen, one line at a time',
    async () => {
      const { b, track, changed } = await grid(4 * COLUMNS + 2);
      let shifted = 0;
      for (const key of ['down', 'down', 'down', 'down', 'up', 'up'] as const) {
        changed();
        b.press(key);
        expect(changed()).toBe(2);
        await frame();
        expect(moving(track)).toEqual(['transform']);
        expect(changed()).toBe(0);
        await atRest();
        const tiles = changed();
        expect(tiles).toBeLessThanOrEqual(COLUMNS);
        shifted += tiles;
      }
      expect(shifted).toBeGreaterThan(0);
    },
    TEST_MS,
  );
});
