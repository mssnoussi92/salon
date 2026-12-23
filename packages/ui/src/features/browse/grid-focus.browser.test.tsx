// What a move of the focus costs in the TV's poster grid (CHORE-GRID-16; US-11 AC5: 100 ms on a modest
// TV; 05 §2.8 "moving the focus changes two elements … never the layout"), in a real Chromium with
// the real stylesheets. It counts work, not milliseconds: each test is a cause found with a trace of
// Chromium 79, the processor slowed six times, where one key drew every poster three times. This
// Chromium draws otherwise, so the tests hold the causes and not that engine's count of pictures.
// Placeholders only: made-up names, no provider.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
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
/** The slide, the header's too, and what waits for a move's frame. */
const rest = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 400));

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
  await settle();
  b.press('right');
  for (let at = 0; at < index; at += at + COLUMNS <= index ? COLUMNS : 1) {
    b.press(at + COLUMNS <= index ? 'down' : 'right');
    await frame();
  }
  await rest();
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

const focusedCard = (track: Element): HTMLElement => {
  const card = track.querySelector<HTMLElement>('.is-focused');
  if (card === null) throw new Error('no focused poster');
  return card;
};

describe('a move of the focus in the poster grid on TV (CHORE-GRID-16)', () => {
  it('along a row: two tiles change, and no frame fades in or out', async () => {
    const { b, track, changed } = await grid(4 * COLUMNS + 2);
    for (const key of ['right', 'right', 'left'] as const) {
      changed();
      b.press(key);
      expect(changed()).toBe(2);
      // A fade is a picture of its own per card: the grid is split around both and drawn again.
      expect(moving(track)).toEqual([]);
      await rest();
      expect(changed()).toBe(0);
    }
  });

  it('from row to row: only the grid slides; the window shifts after the move is on screen, one line at a time', async () => {
    const { b, track, changed } = await grid(4 * COLUMNS + 2);
    let shifted = 0;
    for (const key of ['down', 'down', 'down', 'down', 'up', 'up'] as const) {
      changed();
      b.press(key);
      expect(changed()).toBe(2);
      await frame();
      expect(moving(track)).toEqual(['transform']);
      expect(changed()).toBe(0);
      await rest();
      const tiles = changed();
      expect(tiles).toBeLessThanOrEqual(COLUMNS);
      shifted += tiles;
    }
    expect(shifted).toBeGreaterThan(0);
  });

  it('the layer the grid is drawn on begins at one place, wherever the focus and the window are', async () => {
    const { b, track } = await grid(0);
    const px = (value: string): number => Number.parseFloat(value);
    // The first poster's light, scaled with it: the furthest that anything reaches.
    const card = focusedCard(track);
    const light = getComputedStyle(card, '::before');
    const box = card.getBoundingClientRect();
    const start = track.getBoundingClientRect();
    const scale = box.width / card.offsetWidth;
    expect(scale).toBeCloseTo(1.08, 2);
    const left = box.left - start.left + scale * px(light.left);
    const top = box.top - start.top + scale * (px(light.top) + px(light.marginTop));
    expect(left).toBeLessThan(0);
    const holder = getComputedStyle(track, '::before');
    expect(holder.content).toBe('""');
    expect(px(holder.left)).toBeLessThan(left);
    expect(px(holder.top)).toBeLessThan(top);
    // The window's first line leaves the track's start: the track keeps its length.
    const { height } = start;
    for (let row = 0; row < 8; row += 1) {
      b.press('down');
      await rest();
      expect(track.getBoundingClientRect().height).toBe(height);
    }
    expect(height).toBeGreaterThan(40 * 300);
  });

  it('a film with language chips and one without: the grid stays as tall', async () => {
    const { b, track } = await grid(4 * COLUMNS);
    const tall = (): number | undefined => track.parentElement?.getBoundingClientRect().height;
    const before = tall();
    const words = (): string => document.querySelector('main p[aria-hidden]')?.textContent ?? '';
    expect(words()).not.toContain('FR');
    b.press('right');
    await rest();
    expect(words()).toContain('FR');
    expect(tall()).toBe(before);
  });

  it('the header slides: the screen’s new height isn’t handed to the cards, which it would restyle', async () => {
    const { b, track } = await grid(0);
    const handed = (): string =>
      getComputedStyle(focusedCard(track)).getPropertyValue('--screen-block-size');
    expect(handed()).toBe('');
    b.press('down');
    await rest();
    expect(handed()).toBe('');
  });
});
