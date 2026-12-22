// Receive from my phone (S04, US-05a) in a real Chromium with the real stylesheets: the boxes
// happy-dom can't lay out. The code page shows the code, the QR code and Type the details instead
// at once on the TV and the desktop; on touch nothing goes sideways. The list of received accounts
// keeps the focused row on screen by keys, and Keep stays in view below it (05 §4.3.1, §5.4).
// Placeholders only: made-up nicknames, a `pro•••` host, no credential.
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import {
  idOf,
  row,
  settle,
  startReceive,
  stopReceive,
  sync,
  type ReceiveHarness,
} from './receive.test-support.tsx';

beforeAll(() => {
  // The global stylesheet, its four parts in its order, ahead of the CSS Modules (as the root has).
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopReceive();
  window.scrollTo(0, 0);
});

/** Lets the renders, the lazy QR code and the page's slide (05 §2.9) finish. */
async function still(): Promise<void> {
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle();
}

function boxOf(element: Element | null): DOMRect {
  if (element === null) throw new Error('not there');
  return element.getBoundingClientRect();
}

/** The whole box shows, inside the window. */
function expectOnScreen(box: DOMRect): void {
  expect(box.top).toBeGreaterThanOrEqual(-0.5);
  expect(box.left).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
}

/** Nothing wider than the window: no sideways scrolling (05 §3). */
function expectNoSideways(): void {
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
}

const focusedBox = (): DOMRect => {
  const element = document.activeElement;
  if (element === null || element === document.body) throw new Error('nothing focused');
  return element.getBoundingClientRect();
};

async function start(
  mode: UiMode,
  width: number,
  height: number,
  locale: 'en-GB' | 'fr-FR' = 'en-GB',
): Promise<ReceiveHarness> {
  await browser.viewport(width, height);
  const page = await startReceive({ uiMode: mode, locale });
  await vi.waitFor(() => {
    expect(document.querySelector('svg[data-modules]')).not.toBeNull();
  });
  await still();
  return page;
}

const code = (): Element | null => document.querySelector('main [aria-hidden="true"][dir="ltr"]');
const qr = (): Element | null => document.querySelector('main svg[data-modules]');

describe('the code page', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: the code, the QR code and the way out, at once`, async () => {
      const page = await start(mode, width, height);
      expectOnScreen(boxOf(code()));
      const square = boxOf(qr());
      expectOnScreen(square);
      expect(Math.abs(square.width - square.height)).toBeLessThan(1);
      // Big enough to scan from the sofa: 22.5rem on the TV (360 px at 16 px), 15rem elsewhere.
      expect(square.width).toBeGreaterThanOrEqual(mode === 'tv' ? 320 : 200);
      expectOnScreen(boxOf(page.button('Type the details instead')));
      expectOnScreen(focusedBox());
      expectNoSideways();
    });
  }

  for (const [width, height, locale] of [
    [884, 1104, 'fr-FR'],
    [412, 915, 'en-GB'],
  ] as const) {
    it(`touch ${String(width)}×${String(height)} (${locale}): the code and the QR code, nothing sideways`, async () => {
      await start('touch', width, height, locale);
      expectOnScreen(boxOf(code()));
      expectOnScreen(boxOf(qr()));
      expectNoSideways();
    });
  }
});

/** Six accounts, two of them with an offer to replace an account that is out. */
function sixAccounts(page: ReceiveHarness): void {
  const offer = (n: number) => ({
    id: idOf(20 + n),
    nickname: `Trial ${String(n)}`,
    why: 'expired' as const,
    countdown: { band: 'expired' as const, minutesLeft: 0 },
    ticked: false,
  });
  sync(() =>
    page.receiver.receive([
      row(1),
      row(2, { updates: idOf(9), nickname: 'Living room backup with a long name' }),
      row(3, { offer: offer(3) }),
      row(4, { result: 'no-answer' }),
      row(5),
      row(6, { offer: offer(6) }),
    ]),
  );
}

describe('the list of received accounts by keys: the focus stays on screen', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: Keep first, Up to All and Down again`, async () => {
      const page = await start(mode, width, height);
      sixAccounts(page);
      await still();
      expect(page.focused()).toBe('keep');
      expectOnScreen(focusedBox());
      expectNoSideways();
      // Keep, then the six rows and two offers, then All at the top.
      const stops: string[] = [];
      for (let i = 0; i < 9; i += 1) {
        page.press('up');
        await still();
        stops.push(page.focused() ?? '');
        expectOnScreen(focusedBox());
        expectOnScreen(boxOf(page.button('Keep')));
      }
      expect(stops[stops.length - 1]).toBe('all');
      for (let i = 0; i < 9; i += 1) {
        page.press('down');
        await still();
        expectOnScreen(focusedBox());
      }
      expect(page.focused()).toBe('keep');
    });
  }

  it('touch 412×915: the rows stack, Keep shows, nothing sideways', async () => {
    const page = await start('touch', 412, 915);
    sixAccounts(page);
    await still();
    expectNoSideways();
    expectOnScreen(boxOf(page.button('Keep')));
    for (const box of page.boxes()) {
      const { left, right } = box.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(-0.5);
      expect(right).toBeLessThanOrEqual(window.innerWidth + 0.5);
    }
  });
});
