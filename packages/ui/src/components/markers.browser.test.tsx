// The watched and progress markers' boxes in a real Chromium with the real stylesheets (US-31;
// 05 §4.7, §4.18): the tick at a poster's top end with or without chips; a Continue watching card's
// sub-label kept to its two lines (CHORE-UI-9). happy-dom lays nothing out, so cards.test.tsx checks the
// contents and this file the boxes. Placeholders only.
import type { VNode } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { useFocusItem } from '../shell/focus/index.ts';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../styles/test-support.ts';
import tokensCss from '../styles/tokens.css?raw';
import artworkStyles from './artwork.module.css';
import badgeStyles from './badges.module.css';
import cardStyles from './cards.module.css';
import { PosterCard } from './cards.tsx';
import type { ControlBinding } from './control.ts';
import { kit, unmountKits } from './test-support.tsx';

beforeAll(async () => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it, with the app's font.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

function Bound(props: { id: string; tile: (control: ControlBinding) => VNode }) {
  return props.tile({ ref: useFocusItem(props.id) });
}

const frames = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** The element with this CSS Module class under `root`. */
function part(root: ParentNode, module: Readonly<Record<string, string>>, name: string): Element {
  const found = root.querySelector(`.${module[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

describe('a poster’s tick (05 §4.7, §4.18: at the top end)', () => {
  async function poster(chips: boolean): Promise<HTMLElement> {
    await page.viewport(1366, 768);
    document.documentElement.setAttribute('data-ui', 'desktop');
    const k = kit();
    k.show(
      <div style={{ inlineSize: '200px' }}>
        <Bound
          id="card"
          tile={(control) => (
            <PosterCard
              control={control}
              title="Zorvane"
              watched
              {...(chips ? { chips: ['FR', 'SUB'] as const } : {})}
            />
          )}
        />
      </div>,
    );
    await frames();
    return k.item('card');
  }

  it.each([
    { chips: false, name: 'with no chip before it' },
    { chips: true, name: 'after the chips' },
  ])('$name', async ({ chips }) => {
    const card = await poster(chips);
    const art = box(part(card, artworkStyles, 'art'));
    const tick = box(part(card, badgeStyles, 'watched'));
    expect(tick.left).toBeGreaterThan(art.left + art.width / 2);
    expect(art.right - tick.right).toBeLessThanOrEqual(12);
    expect(tick.top - art.top).toBeLessThanOrEqual(12);
  });
});

describe('a Continue watching card’s sub-label (05 §4.5; CHORE-UI-9)', () => {
  /** A TV card in its rail's slot, 176 TV px wide (Home's layouts.ts), focused or not. */
  async function card(subLabel: string, focused: boolean): Promise<HTMLElement> {
    await page.viewport(1920, 1080);
    document.documentElement.setAttribute('data-ui', 'tv');
    const k = kit();
    k.show(
      <div style={{ inlineSize: '11rem' }}>
        <Bound
          id="card"
          tile={(control) => (
            <PosterCard control={control} title="Zorvane" subLabel={subLabel} progress={0.4} />
          )}
        />
      </div>,
    );
    if (focused) k.focus('card');
    await frames();
    return k.item('card');
  }

  // Longer than "S01E04 · il reste 1 h 52 min", so it needs a third line whatever the face's
  // metrics (the owner's TV wrapped that one). Heights are the layout's (`offsetHeight`): the
  // focused card's 1.08 scale doesn't count.
  const LONG = 'S12E104 · il reste 11 h 52 min · S12E104 · il reste 11 h 52 min';

  for (const focused of [false, true]) {
    it(`${focused ? 'focused' : 'not focused'}: at most the two lines its rail keeps, cut, its name whole`, async () => {
      const element = await card(LONG, focused);
      const sub = part(element, cardStyles, 'subLabel') as HTMLElement;
      const line = parseFloat(getComputedStyle(sub).lineHeight);
      expect(sub.offsetHeight).toBeLessThanOrEqual(2 * line + 0.5);
      // It needed more, so it is cut; the card's name still says it all.
      expect(sub.scrollHeight).toBeGreaterThan(sub.clientHeight);
      expect(element.textContent).toContain(LONG);
    });
  }

  it('"S01E04 · il reste 1 h 52 min" and "32 min left" stay whole', async () => {
    for (const label of ['S01E04 · il reste 1 h 52 min', '32 min left']) {
      const element = await card(label, false);
      const sub = part(element, cardStyles, 'subLabel') as HTMLElement;
      expect(sub.scrollHeight, label).toBeLessThanOrEqual(sub.clientHeight);
      unmountKits();
    }
  });
});
