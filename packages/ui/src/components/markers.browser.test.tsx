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
