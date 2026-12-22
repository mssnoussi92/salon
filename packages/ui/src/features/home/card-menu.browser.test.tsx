// The ⋯ over a Continue watching card on touch (US-40), in a real Chromium with the real
// stylesheets: the language chips at the art's other corner never run under it, at the phone's and
// the tablet's poster widths (US-69b: "FR" and "VOST" did on the Fold's inside screen). happy-dom
// lays nothing out. Placeholders only.
import type { VNode } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import badgeStyles from '../../components/badges.module.css';
import { PosterCard } from '../../components/cards.tsx';
import type { ControlBinding } from '../../components/control.ts';
import { kit, unmountKits } from '../../components/test-support.tsx';
import { useFocusItem } from '../../shell/focus/index.ts';
import baseCss from '../../styles/base.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import styles from './home.module.css';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

function Bound(props: { tile: (control: ControlBinding) => VNode }) {
  return props.tile({ ref: useFocusItem('card') });
}

describe('the chips and the ⋯ of a Continue watching card', () => {
  for (const [width, screen] of [
    [112, [412, 915]],
    [140, [884, 1104]],
  ] as const) {
    it(`a ${String(width)} px poster: no chip under the ⋯, both on the art`, async () => {
      await page.viewport(screen[0], screen[1]);
      document.documentElement.setAttribute('data-ui', 'touch');
      const k = kit('fr'); // "VOST", the widest chip
      k.show(
        <div style={{ inlineSize: `${String(width)}px` }}>
          <span class={styles.continueTile}>
            <Bound
              tile={(control) => (
                <PosterCard
                  control={control}
                  title="Film"
                  chips={['FR', 'SUB']}
                  progress={0.4}
                  menuRoom
                />
              )}
            />
            <span class={styles.cardMoreRow}>
              <span class={styles.cardMore}>
                <span class={styles.cardMoreDisc} data-testid="disc" />
              </span>
            </span>
          </span>
        </div>,
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const card = k.item('card').getBoundingClientRect();
      const disc = document.querySelector('[data-testid=disc]')?.getBoundingClientRect();
      const chips = [...document.querySelectorAll(`.${badgeStyles.chip ?? 'none'}`)].map((chip) =>
        chip.getBoundingClientRect(),
      );
      expect(chips).toHaveLength(2);
      for (const chip of chips) {
        expect(chip.left).toBeGreaterThanOrEqual(card.left);
        expect(chip.right).toBeLessThanOrEqual(disc?.left ?? 0);
      }
    });
  }
});
