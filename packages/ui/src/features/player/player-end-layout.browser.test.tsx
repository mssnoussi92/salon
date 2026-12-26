// The end screen that offers the next episode of another account (CORE-20; 05 §4.11.2), in a real
// Chromium with the real stylesheets: whatever the account's name, in English and in French, on the
// TV, the laptop, the phone and the Fold, the words and the three keys are on screen, whole, and none
// is over another. A nickname has 60 characters at most (core's accounts/rules.ts). happy-dom lays
// nothing out: player-next-elsewhere.test.tsx checks the behaviour. Invented names only.
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import haltStyles from './halt.module.css';
import { ends, foundThere, lastEpisode } from './next-elsewhere.test-support.tsx';
import { stopPlayers, type Player } from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
});

const NAMES = {
  'a short name': 'Attic',
  'a long name': 'The upstairs lounge, the winter garden and the summer house',
  'a long name in Arabic': 'حساب الصالون الكبير في الطابق العلوي مع حديقة الشتاء والبيت',
  'one long word': 'Abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefgh',
} as const;

async function offered(
  mode: UiMode,
  [width, height]: readonly [number, number],
  nickname: string,
  locale?: 'fr-FR',
): Promise<Player> {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const { p, asked, watch } = await lastEpisode({
    uiMode: mode,
    nickname,
    ...(locale === undefined ? {} : { locale }),
  });
  await watch(4);
  await ends(p);
  await asked[0]?.answer(foundThere());
  await atRest();
  return p;
}

/** The words' own boxes, not their blocks': what a word too long for its line would leave. */
function inkOf(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

describe('the offer of another account’s next episode', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1280, 720],
    ['desktop', 1366, 768],
    ['touch', 344, 882],
    ['touch', 412, 915],
    ['touch', 882, 344],
    ['touch', 884, 1104],
  ] as const) {
    for (const [what, nickname] of Object.entries(NAMES)) {
      for (const locale of [undefined, 'fr-FR'] as const) {
        const at = `${mode} ${String(width)}×${String(height)}`;
        it(`${at}, ${what}, ${locale ?? 'en-GB'}: all of it on screen, nothing over another`, async () => {
          const p = await offered(mode, [width, height], nickname, locale);
          // The TV's panel; elsewhere the wall's words, the shell's on the laptop, and the table's keys (UI-18).
          const keys = `.${haltStyles.row ?? 'none'} button`;
          const wanted = {
            tv: 'h2, h2 + p, h2 ~ div button',
            desktop: keys,
            touch: `h1, h1 + p, ${keys}`,
          }[mode];
          const parts = [...p.host.querySelectorAll(wanted)];
          expect(parts).toHaveLength(mode === 'desktop' ? 3 : 5);
          expect(p.focused()).toBe('next');
          const boxes = parts.map(inkOf);
          for (const [i, one] of boxes.entries()) {
            expect(one.left).toBeGreaterThanOrEqual(0);
            expect(one.right).toBeLessThanOrEqual(width);
            expect(one.top).toBeGreaterThanOrEqual(0);
            expect(one.bottom).toBeLessThanOrEqual(height);
            for (const other of boxes.slice(i + 1)) {
              const apart =
                other.top >= one.bottom - 1 ||
                other.left >= one.right - 1 ||
                other.right <= one.left + 1;
              expect(apart).toBe(true);
            }
          }
        });
      }
    }
  }
});
