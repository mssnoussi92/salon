// Live TV's page laid out in a real Chromium with the real stylesheets (UI-17; 05 §2.16, §3.3, §3.5, §4.6)
// on the phone, the smallest one, a phone held sideways, the Fold and the laptop, in French: nothing wider
// than the screen, a row of one height whatever it says, the star's target, the last row over the table,
// and a thousand categories that a finger and the wheel take from end to end with the open one in view.
// happy-dom lays nothing out: what each says is page.test.tsx's. Placeholders only.
import type { ItemSummary } from '@salon/core/domain';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles, placeOn, swipe, wheelOver } from '../../components/press.test-support.ts';
import { byClass } from '../../components/test-support.tsx';
import { atRest } from '../../shell/test-support.tsx';
import { liveFr } from './messages.fr.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import sheetStyles from './channel-sheet.module.css';
import frame from './frame.module.css';
import styles from './page.module.css';
import {
  cached,
  categories,
  channels,
  programme,
  settle,
  startLive,
  stopLive,
  sync,
  type Live,
} from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(stopLive);

/** "The example's channel, and its long name that never ends in the night". */
const ARABIC = 'قناة المثال واسمها الطويل الذي لا ينتهي أبدا في الليل';
const MINUTE = 60_000;

const SIZES = {
  phone: [412, 915],
  small: [344, 882],
  sideways: [882, 344],
  fold: [884, 1104],
  laptop: [1366, 768],
} as const;
type Size = keyof typeof SIZES;

const frames = async (count = 4): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

/** Twenty channels: an Arabic name, then one without a programme, then the others with theirs. */
async function open(size: Size, count = 5, at = 0, search = false): Promise<Live> {
  const [width, height] = SIZES[size];
  const list = channels(20).map((item, i): ItemSummary => {
    return i === 0 ? { ...item, name: ARABIC, title: ARABIC } : item;
  });
  await page.viewport(width, height);
  const l = await startLive({
    uiMode: size === 'laptop' ? 'desktop' : 'touch',
    viewport: { width, height },
    locale: 'fr-FR',
    search,
    open: `/live/c/${String(100 + at)}`,
    setup: (catalogue) => {
      catalogue.categories.mockResolvedValue(cached(categories(count)));
      catalogue.items.mockResolvedValue(cached(list));
      catalogue.nowNext.mockImplementation((asked) => {
        const id = asked[0]?.id ?? '';
        const title = id === '1' ? ARABIC : `Un programme de la chaîne ${id} qui a un long titre`;
        const on = programme(`epg-${id}`, title, 0, 90 * MINUTE);
        return Promise.resolve(id === '2' ? new Map() : new Map([[id, [on]]]));
      });
    },
  });
  await document.fonts.ready;
  await frames();
  l.clock.advance(EPG_DELAY_MS);
  await settle();
  await frames();
  return l;
}

const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
const rows = (l: Live): HTMLElement[] => [
  ...l.host.querySelectorAll<HTMLElement>(`main section .${styles['row'] ?? 'none'}`),
];
const part = (row: Element | undefined, name: string): HTMLElement | null =>
  row === undefined ? null : byClass(row, styles, name);

describe.each(['phone', 'small', 'sideways', 'fold', 'laptop'] as const)('on the %s', (size) => {
  it('nothing is wider than the screen, and a row’s words keep to their row', async () => {
    const l = await open(size);
    const { scrollWidth, clientWidth } = document.documentElement;
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    expect(rows(l).length).toBeGreaterThan(3 - (size === 'sideways' ? 2 : 0));
    for (const row of rows(l)) {
      const at = box(row);
      for (const word of row.querySelectorAll('span, bdi')) {
        const { left, right, width } = word.getBoundingClientRect();
        if (width === 0 || getComputedStyle(word).position === 'absolute') continue;
        // A name longer than its room is cut by the box around it.
        if (
          word.parentElement !== null &&
          getComputedStyle(word.parentElement).overflowX !== 'visible'
        )
          continue;
        expect(left, word.textContent ?? '').toBeGreaterThanOrEqual(at.left - 1);
        expect(right, word.textContent ?? '').toBeLessThanOrEqual(at.right + 1);
      }
    }
  });

  it('a row has one height, with a programme or without, and its plate one size', async () => {
    const l = await open(size);
    const [high, plate] = size === 'laptop' ? [60, [72, 44]] : [98, [80, 64]];
    const [first, second, third] = rows(l).map(box);
    expect((second?.top ?? 0) - (first?.top ?? 0)).toBe(high);
    expect((third?.top ?? 0) - (second?.top ?? 0)).toBe(high);
    for (const row of rows(l).slice(0, 3)) {
      const { width, height } = box(part(row, 'plate'));
      expect([width, height]).toEqual(plate);
    }
  });
});

describe.each(['phone', 'small', 'fold'] as const)('touch, the %s', (size) => {
  it('the star is a target of its own, 48 px and more, beside the row’s key', async () => {
    const l = await open(size);
    const [row] = rows(l);
    const star = box(part(row, 'star'));
    expect(star.width).toBeGreaterThanOrEqual(48);
    expect(star.height).toBeGreaterThanOrEqual(70);
    expect(star.left).toBeGreaterThanOrEqual(box(part(row, 'rowKey')).right - 1);
    expect(star.right).toBeLessThanOrEqual(SIZES[size][0]);
  });

  it('the last channel stops over the table, whose corners show the rows under it', async () => {
    const l = await open(size);
    const scroller = byClass(l.host, frame, 'main')?.querySelector<HTMLElement>(
      `.${frame['scroller'] ?? 'none'}`,
    );
    if (scroller === null || scroller === undefined) throw new Error('no list');
    const table = box(l.host.querySelector('[data-focus-id$="/table"]')?.parentElement);
    expect(box(scroller).bottom).toBeGreaterThan(table.top + 20);
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
    await frames();
    const last = rows(l).find((row) => row.textContent?.includes('Channel 20') === true);
    expect(box(last).bottom).toBeLessThanOrEqual(table.top + 1);
    expect(box(last).bottom).toBeGreaterThan(table.top - 98);
  });
});

describe('a phone held sideways', () => {
  it('the key to the categories is whole on the screen as Live TV opens, under the five tabs', async () => {
    const l = await open('sideways', 5, 0, true);
    const tabs = [...l.host.querySelectorAll('nav [role="tab"], nav button')].map(box);
    expect(tabs).toHaveLength(5);
    const key = box(l.button(liveFr['live.category.all']));
    expect(key.height).toBe(56);
    expect(key.top).toBeGreaterThanOrEqual(tabs[4]?.bottom ?? Infinity);
    expect(key.bottom).toBeLessThanOrEqual(SIZES.sideways[1]);
    for (const tab of tabs) {
      expect(tab.top).toBeGreaterThanOrEqual(0);
      expect(tab.height).toBeGreaterThanOrEqual(48);
    }
  });
});

describe('a household’s 1,400 categories', () => {
  const openOne = (l: Live, within: string): DOMRect =>
    box(l.host.querySelector(`${within} [aria-current="true"]`));

  it('the phone’s chips: the open one in the middle; a fling moves them, a tap opens one', async () => {
    const l = await open('phone', 1400, 900);
    const strip = byClass(l.host, frame, 'strip');
    const view = box(strip);
    const chip = openOne(l, '[data-focus-id$="/slot"]');
    expect(chip.left).toBeGreaterThan(view.left);
    expect(chip.right).toBeLessThan(view.right);
    expect(strip?.querySelectorAll('button').length ?? 0).toBeLessThan(20);

    const from = placeOn(strip as Element);
    const before = strip?.scrollLeft ?? 0;
    await swipe(from, { x: from.x - 160, y: from.y });
    await atRest();
    await frames();
    expect(strip?.scrollLeft ?? 0).toBeGreaterThan(before + 100);
    // Wherever the finger takes them the line is full of chips.
    sync(() => strip?.scrollTo(0, 0));
    await frames();
    expect(strip?.querySelector('button')?.textContent).toBe('Category 1');
    sync(() => l.button('Category 2').click());
    await settle();
    expect(l.heading()).toContain('Category 2');
  });

  it('the Fold’s list and the laptop’s: the open one in view, and they move by hand', async () => {
    for (const size of ['fold', 'laptop'] as const) {
      const l = await open(size, 1400, 900);
      const rail = l.host.querySelector('main nav');
      const scroller = rail?.querySelector<HTMLElement>(`.${frame['scroller'] ?? 'none'}`);
      if (rail === null || scroller === null || scroller === undefined) throw new Error('no rail');
      const row = openOne(l, 'main nav');
      expect(row.top, size).toBeGreaterThanOrEqual(box(rail).top);
      expect(row.bottom, size).toBeLessThan(SIZES[size][1]);
      const before = scroller.scrollTop;
      const at = placeOn(rail);
      if (size === 'fold') await swipe(at, { x: at.x, y: at.y - 200 });
      else await wheelOver(at, 300);
      await atRest();
      expect(scroller.scrollTop, size).toBeGreaterThan(before + 100);
      stopLive();
    }
  });

  it('the whole list in its sheet: the open one in view under the filter; Back closes it at once', async () => {
    for (const size of ['phone', 'sideways'] as const) {
      const l = await open(size, 1400, 900);
      sync(() => l.button(liveFr['live.category.all']).click());
      await atRest();
      const dialog = document.querySelector('[role="dialog"]');
      const row = box(dialog?.querySelector('[aria-current="true"]'));
      expect(row.top, size).toBeGreaterThan(box(dialog?.querySelector('input')).bottom);
      expect(row.bottom, size).toBeLessThanOrEqual(SIZES[size][1]);
      // However far down the list: a sheet closes first (05 §5.2 rule 2).
      l.press('back');
      await atRest();
      await settle();
      expect(document.querySelector('[role="dialog"]'), size).toBeNull();
      stopLive();
    }
  });
});

describe('the categories’ sheet', () => {
  it.each(['phone', 'small', 'sideways'] as const)(
    'on the %s: as high as the screen lets it, the first categories over an open one near the top',
    async (size) => {
      const l = await open(size, 40, 1);
      sync(() => l.button(liveFr['live.category.all']).click());
      await atRest();
      const dialog = document.querySelector('[role="dialog"]');
      const list = box(byClass(dialog ?? document, frame, 'sheetList'));
      const all = [...(dialog?.querySelectorAll('[role="listitem"], li') ?? [])];
      expect(all[0]?.textContent).toBe('Category 1');
      expect(box(all[0]).top).toBeGreaterThanOrEqual(list.top);
      // Down to the foot of the screen, and nothing over it.
      expect(list.bottom).toBeLessThanOrEqual(SIZES[size][1]);
      expect(list.bottom).toBeGreaterThan(SIZES[size][1] - 40);
    },
  );
});

describe('a channel’s sheet', () => {
  it.each(['phone', 'small', 'sideways', 'fold', 'laptop'] as const)(
    'on the %s: its plate, a long Arabic name and the close key side by side',
    async (size) => {
      const l = await open(size);
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      sync(() => l.row(ARABIC).dispatchEvent(menu));
      await atRest();
      const dialog = document.querySelector('[role="dialog"]');
      const plate = box(byClass(dialog ?? document, sheetStyles, 'art'));
      const name = box(dialog?.querySelector('h2'));
      const close = box(dialog?.querySelector('[data-focus-id$="live-channel.close"]'));
      expect([plate.width, plate.height]).toEqual([80, 64]);
      expect(name.left).toBeGreaterThanOrEqual(plate.right);
      expect(close.left).toBeGreaterThanOrEqual(name.right - 1);
      expect(close.right).toBeLessThanOrEqual(SIZES[size][0]);
      // Its evening: the hours whole, the title beside them.
      const line = dialog?.querySelector('li');
      expect(box(line?.lastElementChild).left).toBeGreaterThanOrEqual(
        box(line?.firstElementChild).right,
      );
    },
  );
});
