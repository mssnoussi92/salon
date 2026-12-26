// The TV's Home laid out in a real Chromium with the real stylesheets (UI-14; 05 §2.17, §3.2, §3.3, §4.5,
// §7.8), on the 1920 × 1080 canvas and on the household's TV, whose page has half as many px: the cards and
// their heading, the tiles, the evening's rows under their hours and across the line of now, long names in
// Latin and Arabic, nothing drawn of the rows that aren't on the table. What happens is home.test.tsx's.
// Placeholders only.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout tv-home` writes them into the git-ignored out/ui-14/.
import type { Programme } from '@salon/core/domain';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { useNoticeLine } from '../../shell/stage/use-stage.ts';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import {
  episode,
  favourite,
  inProgress,
  lastChannel,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  type HomeHarness,
  type HomeOptions,
} from './test-support.tsx';
import styles from './tv-home.module.css';

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

beforeAll(async () => {
  addGlobalStyles();
  const more = document.createElement('style');
  more.textContent =
    appFontCss() +
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(more);
  await latinFontLoaded();
});
afterEach(stopHome);

/** "The film of the example, and its long title that never ends in the night". */
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const LONG = 'An example film with a long title that goes on and on';
const MINUTE = 60_000;
const onOpen = (): void => undefined;
/** The device's own hour, whatever its zone. */
const EVENING = new Date(2026, 0, 5, 21, 14).getTime();
const film = (id: string, updatedAt: number, title = `Film ${id}`) =>
  inProgress('movie', id, { updatedAt, snapshot: { title } });
const programme = (title: string, from: number, minutes: number): Programme => ({
  channelId: 'guide',
  title,
  start: EVENING + from * MINUTE,
  end: EVENING + (from + minutes) * MINUTE,
});
const FULL: HomeOptions = {
  laidOut: true,
  locale: 'fr-FR',
  at: EVENING,
  continueWatching: [film('1', 9, LONG), film('2', 8, ARABIC), film('3', 7), film('4', 6)],
  records: [played(episode('40', 1, 1), 2990, 5)],
  seriesDetails: [seriesDetail('40')],
  live: Array.from({ length: 7 }, (_, i) => favourite('live', String(i + 1), {}, 9 - i)),
  movie: Array.from({ length: 12 }, (_, i) => favourite('movie', String(i + 10), {}, 20 - i)),
  series: [favourite('series', '20')],
  lastChannel: lastChannel('7'),
  programmes: {
    '1': [programme('Le journal', -14, 30), programme(LONG, 16, 120)],
    '2': [programme(ARABIC, -40, 105)],
    '3': [programme('Le film', -90, 300)],
    // Five minutes left of one, then the next.
    '4': [programme('Court', -50, 55), programme(ARABIC, 5, 60)],
    '7': [programme('Le match', -34, 80)],
  },
};

/** A box on the 1920 × 1080 canvas of docs/05, whatever the page measures. */
const box = (element: Element | null | undefined) => {
  if (element === null || element === undefined) throw new Error('not there');
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const k = 1920 / innerWidth;
  return { left: left * k, top: top * k, right: right * k, bottom: bottom * k };
};
const near = (
  element: Element | null | undefined,
  wanted: Partial<ReturnType<typeof box>>,
): void => {
  const at = box(element);
  for (const [side, value] of Object.entries(wanted)) {
    expect(Math.abs(at[side as keyof typeof at] - value), side).toBeLessThanOrEqual(1);
  }
};
const one = (s: HomeHarness, selector: string): HTMLElement => {
  const found = s.host.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
/** On the TV: the rows that aren't on the table stand far past its edge. */
const drawn = (element: Element): boolean =>
  getComputedStyle(element).visibility === 'visible' && box(element).top < 1080;
const frames = async (count = 4): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};
const SIZES = [
  [1920, 1080],
  [960, 540],
] as const;

async function open(width: number, height: number, options = FULL): Promise<HomeHarness> {
  await page.viewport(width, height);
  const s = await startHome({ ...options, mode: 'tv' });
  await document.fonts.ready;
  await frames();
  return s;
}
/** The rows have rested, the pictures of the wall too. */
async function rest(s: HomeHarness): Promise<void> {
  sync(() => s.clock.advance(EPG_DELAY_MS));
  await frames();
  sync(() => s.clock.advance(1000));
  await frames();
}
const picture = async (name: string): Promise<void> => {
  if (!shots) return;
  await page.screenshot({ path: `../../../../../out/ui-14/tv-${name}.png` });
};

describe.each(SIZES)('at %i × %i', (width, height) => {
  it('"Continue": cards of 400 × 225 from the safe area, 44 apart, whole on the TV', async () => {
    const s = await open(width, height);
    const [first, channel, second] = s.painted('continue');
    near(first?.button, { left: 96, right: 496, top: 776, bottom: 1001 });
    near(channel?.button, { left: 540, right: 940 });
    near(second?.button, { left: 984 });
    // The thread stands 12 from the picture's edges (05 §2.15).
    const thread = second?.button.querySelector('[data-part="ornament"] [dir="ltr"]');
    near(thread, { left: 996, right: 1372 });
    s.press('right');
    await rest(s);
    // The card it goes to comes to the first place.
    near(s.painted('continue')[1]?.button, { left: 96, right: 496 });
    await picture(`channel-${String(width)}`);
    // Its letters in the middle of the plate over the foot, 63 high.
    const letters = box(s.painted('continue')[1]?.button.querySelector('bdi'));
    expect(Math.abs((letters.top + letters.bottom) / 2 - 857)).toBeLessThanOrEqual(2);
    const ends = one(s, `.${String(styles.footEnds)}`);
    expect(ends.scrollWidth).toBeLessThanOrEqual(ends.clientWidth);
    s.press('left');
    await rest(s);
    await picture(`home-${String(width)}`);
    // Nothing of the other rows.
    const rows = [...s.host.querySelectorAll('[data-row-id]')];
    expect(rows.map(drawn)).toEqual([true, false, false, false]);
  });

  it('the evening: rows of 96 under their hours, 20 apart, the line of now across them', async () => {
    const s = await open(width, height);
    s.press('down');
    await rest(s);
    const rows = [...s.host.querySelectorAll('[data-row]')];
    expect(rows.filter(drawn)).toHaveLength(5);
    near(rows[0], { top: 472, bottom: 568 });
    near(rows[4], { top: 936, bottom: 1032 });
    near(rows[0]?.querySelector('[data-focus-id$=".plate"]'), { left: 96, right: 236 });
    // 21:00 is at 266, and a half hour is 445 wide: the news from 21:00 to 21:30.
    const news = rows[0]?.querySelector('[data-focus-id$=".now"]');
    near(news, { left: 266, right: 711 });
    near(one(s, `.${String(styles.nowLine)}`), { left: 266 + (14 * 1558) / 105 - 1.5 });
    // One that ends after the line runs to the TV's edge.
    near(rows[2]?.querySelector('[data-focus-id$=".now"]'), { left: 266, right: 1920 });
    // What comes next stays before the safe area, however long.
    for (const next of s.host.querySelectorAll('[data-focus-id$=".next"]')) {
      expect(box(next).right).toBeLessThanOrEqual(1825);
    }
    // The hours clear of one another.
    const hours = [...s.host.querySelectorAll(`.${String(styles.hour)}`)]
      .map(box)
      .sort((a, b) => a.left - b.left);
    hours.reduce((before, hour) => {
      expect(hour.left).toBeGreaterThan(before.right);
      return hour;
    });
    await picture(`evening-${String(width)}`);
    s.press('left');
    await rest(s);
    await picture(`evening-plate-${String(width)}`);
    for (let i = 0; i < 6; i += 1) s.press('down');
    await rest(s);
    expect(rows.map(drawn)).toEqual([false, false, true, true, true, true, true]);
    near(rows[6], { top: 936, bottom: 1032 });
    await picture(`evening-end-${String(width)}`);
  });

  it('the favourite films: posters of 206 × 309, 30 apart', async () => {
    const s = await open(width, height);
    for (let i = 0; i < 8; i += 1) s.press('down');
    await rest(s);
    expect(s.onTable()).toBe('movies');
    const [first, second] = s.painted('movies');
    near(first?.button, { left: 96, right: 302, top: 474, bottom: 783 });
    near(second?.button, { left: 332 });
    await picture(`films-${String(width)}`);
  });

  it('the line of an account that ends: between the top line and the words', async () => {
    const expiry = {
      view: () => () => {
        useNoticeLine({ icon: 'warning', text: 'Ce compte se termine dans 5 h 12 min', onOpen });
        return null;
      },
    };
    const s = await open(width, height, { ...FULL, expiry });
    await rest(s);
    near(one(s, '[data-focus-id="banner/notice"]'), { left: 96, top: 128, bottom: 192 });
    await picture(`notice-${String(width)}`);
    expect(box(one(s, 'h1')).top).toBeGreaterThanOrEqual(192);
  });

  it('nothing yet: five tiles of 400 × 225, the fifth whole when the remote is on it', async () => {
    const s = await open(width, height, { laidOut: true, locale: 'fr-FR', at: EVENING });
    await rest(s);
    const tile = (id: string): Element => one(s, `[data-focus-id$="/tile.${id}"]`);
    near(tile('live'), { left: 96, right: 496, top: 768, bottom: 993 });
    near(tile('movies'), { left: 540 });
    expect(s.tiles()).toHaveLength(5);
    await picture(`empty-${String(width)}`);
    for (let i = 0; i < 4; i += 1) s.press('right');
    await frames();
    near(tile('settings'), { right: 1824 });
    s.press('left');
    await frames();
    near(tile('accounts'), { left: 1428 });
  });
});
