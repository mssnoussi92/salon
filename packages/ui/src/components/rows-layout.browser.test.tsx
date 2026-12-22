// An OrderRow on the Fold 4 folded in a real Chromium with the real stylesheets (UI-06b): "Already
// first" under the dimmed Move up made its column twice a target wide, so the rows were uneven and
// the language's name had a third of a 344 px row. On touch the hint is read with the button, not
// shown. A ChannelRow two accounts have (US-67): "2 sources" keeps the end of the second line, and
// the programme is cut before it. happy-dom lays nothing out, so rows.test.tsx checks the contents
// and this file the boxes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import { ChannelRow, OrderRow } from './rows.tsx';
import { kit, unmountKits } from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

describe('OrderRow on touch at 344 px: two icon buttons, the name keeps the row', () => {
  for (const locale of ['fr', 'en'] as const) {
    it(`${locale}: every row as wide, the buttons a target each, the hint not shown`, async () => {
      await page.viewport(344, 882);
      document.documentElement.setAttribute('data-ui', 'touch');
      const k = kit(locale);
      // The page's 16 px margins (05 §3.1): 312 px of row.
      k.show(
        <div data-list="" style={{ inlineSize: '312px' }}>
          {['Français', 'English', 'العربية'].map((label, i) => (
            <OrderRow
              key={label}
              id={`order.${String(i)}`}
              position={i + 1}
              label={label}
              first={i === 0}
              last={i === 2}
              onMove={() => undefined}
            />
          ))}
        </div>,
      );
      await frames();
      const list = box(k.host.querySelector('[data-list]') ?? k.host);
      const lines = [0, 1, 2].map((i) => box(k.item(`order.${String(i)}.row`)));
      for (const i of [0, 1, 2]) {
        const up = box(k.item(`order.${String(i)}.up`));
        const down = box(k.item(`order.${String(i)}.down`));
        const line = lines[i];
        if (line === undefined) throw new Error('no line');
        // A target each (05 §4.11.4: 44 at the least), on the line's line, inside the row.
        for (const button of [up, down]) {
          expect(button.width).toBeGreaterThanOrEqual(44);
          expect(button.height).toBeGreaterThanOrEqual(44);
          expect(button.right).toBeLessThanOrEqual(list.right + 0.5);
          expect(button.left).toBeGreaterThanOrEqual(line.right - 0.5);
        }
        // The name's line takes more of the row than the two buttons together.
        expect(line.width).toBeGreaterThan(up.width + down.width);
      }
      // Every row's line as wide, the first's and the last's with their hint too.
      for (const line of lines) expect(Math.abs(line.width - (lines[1]?.width ?? 0))).toBe(0);
      // "Already first" and "Already last": read with their button, not shown.
      const hints = [...k.host.querySelectorAll('p')];
      expect(hints).toHaveLength(2);
      for (const hint of hints) expect(box(hint).width).toBeLessThanOrEqual(1);
    });
  }
});

describe('ChannelRow with more than one source (US-67; 05 §4.6)', () => {
  const show = async (programme?: string): Promise<{ words: DOMRect; count: DOMRect }> => {
    await page.viewport(412, 915);
    document.documentElement.setAttribute('data-ui', 'touch');
    const k = kit('en');
    k.show(
      <div style={{ inlineSize: '380px', blockSize: '64px' }}>
        <ChannelRow
          control={{ ref: () => undefined }}
          star={{ ref: () => undefined }}
          number="101"
          name="Example Channel"
          {...(programme === undefined ? {} : { programme })}
          sources={{ count: '2 sources', also: ', also on Backup' }}
          favourite={false}
        />
      </div>,
    );
    await frames();
    const count = [...k.host.querySelectorAll('span')].find((s) => s.textContent === '2 sources');
    const words = count?.parentElement?.parentElement;
    if (count === undefined || !words) throw new Error('no "2 sources"');
    return { words: box(words), count: box(count) };
  };

  it('a long programme is cut before it, a short one leaves it at the row’s end', async () => {
    for (const programme of ['A made-up programme with a very long title indeed', 'News']) {
      const { words, count } = await show(programme);
      expect(Math.abs(count.right - words.right)).toBeLessThanOrEqual(0.5);
      expect(count.width).toBeGreaterThan(40);
      unmountKits();
    }
  });

  it('with no programme it stands under the name', async () => {
    const { words, count } = await show();
    expect(Math.abs(count.left - words.left)).toBeLessThanOrEqual(0.5);
  });
});
