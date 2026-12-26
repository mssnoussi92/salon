// Receive from my phone (S04, US-05a) in a real Chromium with the real stylesheets: the boxes
// happy-dom can't lay out. The code page shows the code, the QR code and the way to type the details
// at once, on every screen of 05 §3 but a phone held sideways. The list of received accounts
// keeps the focused row on screen by keys, and Keep stays in view below it (05 §4.3.1, §5.4).
// Placeholders only: made-up nicknames, a `pro•••` host, no credential.
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import { addAppLook } from '../../shell/app-look.test-support.ts';
import {
  expectKeysWhole,
  expectNothingSideways,
  SCREENS,
  walk,
  type Words,
} from '../../shell/layout.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  idOf,
  row,
  startReceive,
  stopReceive,
  sync,
  type ReceiveHarness,
} from './receive.test-support.tsx';

beforeAll(addAppLook);
afterEach(() => {
  stopReceive();
  window.scrollTo(0, 0);
});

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

const focusedBox = (): DOMRect => {
  const element = document.activeElement;
  if (element === null || element === document.body) throw new Error('nothing focused');
  return element.getBoundingClientRect();
};

/** lean-qr's first load, on a machine that runs the whole suite. */
const COLD = { timeout: 5_000 };

async function start(
  mode: UiMode,
  width: number,
  height: number,
  locale: Words = 'en-GB',
): Promise<ReceiveHarness> {
  await browser.viewport(width, height);
  const page = await startReceive({ uiMode: mode, locale });
  await vi.waitFor(() => {
    expect(document.querySelector('svg[data-modules]')).not.toBeNull();
  }, COLD);
  await atRest();
  return page;
}

/** The code's groups, on the wall; on touch, on the page. */
const code = (): Element | null =>
  [...document.querySelectorAll('p')].find((p) => /^482\s913$/.test(p.textContent ?? '')) ?? null;
const qr = (): Element | null => document.querySelector('svg[data-modules]');

describe('the code page', () => {
  for (const [mode, width, height] of SCREENS) {
    for (const words of ['fr-FR', 'en-GB', 'pseudo'] as const) {
      it(`${mode} ${words} ${String(width)}×${String(height)}: the code, the QR code and the way out, whole`, async () => {
        await start(mode, width, height, words);
        const square = boxOf(qr());
        expect(Math.abs(square.width - square.height)).toBeLessThan(1);
        // Big enough to scan from the sofa, and from a laptop on a table.
        expect(square.width).toBeGreaterThanOrEqual(mode === 'tv' ? (300 * width) / 1920 : 140);
        expectNothingSideways();
        if (words !== 'pseudo') expectKeysWhole();
        // A phone held sideways and a small window scroll to them; the others show them at once.
        if (height <= 700) return;
        expectOnScreen(boxOf(code()));
        expectOnScreen(square);
        expectOnScreen(boxOf(document.querySelector('[data-focus-id$="/type"]')));
      });
    }
  }
});

/** 05 §4.3.1: in Arabic too, though the interface has no Arabic words yet. */
const ARABIC =
  'على هاتفك، افتح Salon، ثم الحسابات ← الإرسال إلى التلفاز، واكتب هذا الرمز كما يظهر على الشاشة';

/** The wall's instruction shows all its lines, over the code, and the code over the table. */
function expectInstructionWhole(words: string): void {
  const title = [...document.querySelectorAll<HTMLElement>('h1, h2')].find(
    (each) => each.textContent === words,
  );
  if (title === undefined) throw new Error('no instruction');
  expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight + 1);
  const box = boxOf(title);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(boxOf(code()).top).toBeGreaterThanOrEqual(box.bottom - 0.5);
  const awaited = document.querySelector('[data-focus-id$="/type"]')?.closest('main') ?? null;
  expect(boxOf(code()).bottom).toBeLessThanOrEqual(boxOf(awaited).top + 0.5);
}

describe('without an address, so without a QR code: the whole instruction', () => {
  for (const [mode, width, height] of [
    ...SCREENS.filter(([each]) => each !== 'touch'),
    ['tv', 960, 540],
  ] as const) {
    for (const words of ['fr-FR', 'en-GB', 'pseudo'] as const) {
      it(`${mode} ${words} ${String(width)}×${String(height)}`, async () => {
        await browser.viewport(width, height);
        const page = await startReceive({ uiMode: mode, locale: words, tailnet: null });
        await atRest();
        expect(qr()).toBeNull();
        expectInstructionWhole(page.heading() ?? '');
        expectNothingSideways();
      });
    }

    it(`${mode} Arabic ${String(width)}×${String(height)}`, async () => {
      await browser.viewport(width, height);
      const page = await startReceive({ uiMode: mode, tailnet: null });
      const title = [...document.querySelectorAll('h1')].find(
        (each) => each.textContent === page.heading(),
      );
      if (title === undefined) throw new Error('no instruction');
      title.dir = 'rtl';
      title.textContent = ARABIC;
      await document.fonts.ready;
      await atRest();
      expectInstructionWhole(ARABIC);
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
      await atRest();
      expect(page.focused()).toBe('keep');
      expectOnScreen(focusedBox());
      expectNothingSideways();
      // Keep, then the six rows and two offers, then All at the top.
      const stops: string[] = [];
      for (let i = 0; i < 9; i += 1) {
        page.press('up');
        await atRest();
        stops.push(page.focused() ?? '');
        expectOnScreen(focusedBox());
        expectOnScreen(boxOf(page.button('Keep')));
      }
      expect(stops[stops.length - 1]).toBe('all');
      for (let i = 0; i < 9; i += 1) {
        page.press('down');
        await atRest();
        expectOnScreen(focusedBox());
      }
      expect(page.focused()).toBe('keep');
    });
  }

  it('tv 1920×1080: twenty accounts, one slow and one refused: every stop on screen, Keep always in sight', async () => {
    const page = await start('tv', 1920, 1080, 'fr-FR');
    sync(() =>
      page.receiver.receive(
        Array.from({ length: 20 }, (_, i) => {
          if (i === 4) return row(5, { result: 'checking' });
          if (i === 9) return row(10, { result: 'refused', ticked: false, canKeep: false });
          return row(i + 1);
        }),
      ),
    );
    await atRest();
    expect(page.focused()).toBe('keep');
    const keep = focusedBox();
    // Checking: Keep waits for the slow one, and keeps the focus.
    expect(document.activeElement?.textContent).toMatch(/19 sur 20/);
    const stops = await walk(page, 'up', 'tv');
    expect(stops).toHaveLength(22);
    expect(stops[stops.length - 1]).toBe('all');
    expect(boxOf(document.querySelector('[data-focus-id$="/keep"]')).top).toBeCloseTo(keep.top, 0);
    // The refused one is a stop, so that its reason is read; it can't be ticked.
    expect(page.boxes()[10]?.getAttribute('aria-disabled')).toBe('true');
    expectNothingSideways();
  });

  for (const [width, height] of [
    [1920, 1080],
    [960, 540],
  ] as const) {
    for (const words of ['fr-FR', 'en-GB', 'pseudo'] as const) {
      it(`tv ${words} ${String(width)}×${String(height)}, no account yet: what is said, then the notice over Home, whole`, async () => {
        const page = await start('tv', width, height, words);
        const long = (n: number) =>
          row(n, { nickname: `Living room backup with a long name ${String(n)}` });
        const slow = row(40, { result: 'checking', status: null, countdown: null });
        const some = Array.from({ length: 39 }, (_, i) => long(i + 1));
        sync(() => page.receiver.receiveFirst([...some, slow]));
        await atRest();
        expect(page.focused()).toBe('keep');
        expectOnScreen(focusedBox());
        expectNothingSideways();
        sync(() => page.receiver.receiveFirst([...some, long(40)]));
        await atRest();
        expect(page.path()).toBe('/home');
        const notice = [...document.querySelectorAll('[role="status"] p')].find((each) =>
          each.textContent?.includes('backup'),
        );
        expectOnScreen(boxOf(notice ?? null));
        expect(notice?.scrollWidth).toBeLessThanOrEqual((notice?.clientWidth ?? 0) + 1);
      });
    }
  }

  it('touch 412×915: the rows stack, Keep shows, nothing sideways', async () => {
    const page = await start('touch', 412, 915);
    sixAccounts(page);
    await atRest();
    expectNothingSideways();
    expectOnScreen(boxOf(page.button('Keep')));
    for (const box of page.boxes()) {
      const { left, right } = box.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(-0.5);
      expect(right).toBeLessThanOrEqual(window.innerWidth + 0.5);
    }
  });
});
