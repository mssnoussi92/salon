// Live TV's stage on the TV in Arabic (UI-21; 05 §7.6, §7.8) and a favourite's star, in a real Chromium with
// the real stylesheets: every row's words start on one side whatever their script, a name too long for its
// room is cut at its own end, no letter's tail is cut, and the star keeps its place on the focus's linen.
// happy-dom lays nothing out, so tv-live.test.tsx checks what is written and this file where it stands.
// Placeholders only: made-up names, no provider.
import { accountIdFromBytes, type ItemSummary } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { mouse, onScreen, placeOn, swipe, wheelOver } from '../../components/press.test-support.ts';
import { EDGE_WAIT_MS } from '../../shell/pointer-scroll.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  BACKUP,
  fakeAccounts,
  group,
  MONDAY,
  note,
  row,
  source,
  SPARE,
  type SavedAccount,
} from './grouped.test-support.ts';
import {
  cached,
  categories,
  channels,
  programme,
  settle,
  startLive,
  stopLive,
} from './test-support.tsx';
import type { Live } from './test-support.tsx';

const LATIN = 'Example channel';
/** "Example channel", with letters that go below the line. */
const ARABIC = 'قناة المثال للجميع';
const LONG = Array.from({ length: 12 }, () => ARABIC).join(' ');

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopLive();
  document.documentElement.removeAttribute('dir');
});

/** Live TV on TV, 1920 × 1080, the focus on the first of these channels. */
async function onTv(names: readonly string[], dir: 'ltr' | 'rtl' = 'ltr'): Promise<Live> {
  await page.viewport(1920, 1080);
  document.documentElement.dir = dir;
  const items = channels(names.length).map((item, i): ItemSummary => {
    const name = names[i] ?? '';
    return { ...item, name, title: name };
  });
  const l = await startLive({
    uiMode: 'tv',
    setup: (catalogue) => {
      catalogue.categories.mockResolvedValue(cached(categories(1)));
      catalogue.items.mockResolvedValue(cached(items));
    },
  });
  await settle();
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  return l;
}

/** The same under All accounts, `count` channels in each of 20 categories. */
async function together(
  count: number,
  dir: 'ltr' | 'rtl' = 'ltr',
  named = (n: number): string => `Channel ${String(n)}`,
  sources = 1,
  leftOut: readonly SavedAccount[] = [],
): Promise<Live> {
  await page.viewport(1920, 1080);
  document.documentElement.dir = dir;
  const accounts = fakeAccounts([MONDAY, BACKUP, SPARE, ...leftOut]);
  accounts.lists.rail.mockResolvedValue({
    groups: Array.from({ length: 20 }, (_, i) =>
      group(`Example ${String(i + 1)}`, i + 1, [MONDAY, BACKUP, SPARE]),
    ),
    notes: [],
  });
  accounts.lists.channels.mockResolvedValue({
    rows: Array.from({ length: count }, (_, i) =>
      row(
        source(i + 1, MONDAY, { title: named(i + 1) }),
        ...Array.from({ length: sources - 1 }, (_other, at) =>
          source((i + 1) * 1000 + at, BACKUP, { title: named(i + 1) }),
        ),
      ),
    ),
    notes: leftOut.map((account) => note(account)),
  });
  const l = await startLive({ uiMode: 'tv', accounts });
  await settle();
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  return l;
}

const px = (value: string): number => Number.parseFloat(value);

/** Where the letters are, the ones that are cut away included. */
function letters(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

/** The names of the rows, by what they say; the focused row is there twice. */
function names(l: Live, text: string): Element[] {
  const found = [...l.host.querySelectorAll("main [data-part='name']")].filter(
    (name) => name.textContent === text,
  );
  if (found.length === 0) throw new Error(`no row says ${text}`);
  return found;
}

function title(l: Live): { readonly line: HTMLElement; readonly name: Element } {
  const line = l.host.querySelector<HTMLElement>("[data-stage='words'] > p");
  const name = line?.firstElementChild ?? undefined;
  if (line === null || name === undefined) throw new Error('no title on the wall');
  return { line, name };
}

describe('names of two scripts in one list (05 §7.6)', () => {
  it.each(['ltr', 'rtl'] as const)('%s: they all start at the same place', async (dir) => {
    const l = await onTv([ARABIC, LATIN, ARABIC, LATIN], dir);
    const starts = [...names(l, ARABIC), ...names(l, LATIN)].map((name) =>
      Math.round(dir === 'ltr' ? letters(name).left : letters(name).right),
    );
    // Two rows of each, and the focused one drawn again.
    expect(starts).toHaveLength(5);
    expect(new Set(starts).size).toBe(1);
  });

  it('a name longer than its room keeps its beginning, which is on the right in Arabic', async () => {
    const l = await onTv([LONG, LATIN]);
    for (const name of names(l, LONG)) {
      const box = name.getBoundingClientRect();
      const all = letters(name);
      expect(all.width).toBeGreaterThan(box.width);
      expect(Math.abs(all.right - box.right)).toBeLessThanOrEqual(1);
    }
    // On the wall it has two lines.
    const { name } = title(l);
    expect(Math.abs(letters(name).right - name.getBoundingClientRect().right)).toBeLessThan(1);
  });
});

it('a channel with as many sources as 22 accounts give says so on one line', async () => {
  const l = await together(3, 'ltr', undefined, 129);
  const said = [...l.host.querySelectorAll('main button span')].filter(
    (each) => each.childElementCount === 0 && each.textContent === '129 sources',
  );
  expect(said.length).toBeGreaterThanOrEqual(3);
  for (const each of said) {
    const { lineHeight } = getComputedStyle(each);
    expect(letters(each).height).toBeLessThan(1.5 * px(lineHeight));
    expect(letters(each).width).toBeLessThanOrEqual(each.getBoundingClientRect().width);
  }
});

describe("the wall's words in Arabic (05 §7.8)", () => {
  it('its title has a line of 1.4 or more, inside its layer, and no letters drawn closer', async () => {
    const l = await onTv([ARABIC, LATIN]);
    const { line, name } = title(l);
    expect(name.textContent).toBe(ARABIC);
    const look = getComputedStyle(name);
    expect(px(look.lineHeight) / px(look.fontSize)).toBeGreaterThanOrEqual(1.4);
    expect(px(look.letterSpacing) || 0).toBe(0);

    const facts = line.nextElementSibling;
    const layer = line.parentElement?.getBoundingClientRect();
    if (facts === null || layer === undefined) throw new Error('no facts under the title');
    const small = getComputedStyle(facts);
    expect(px(small.lineHeight) / px(small.fontSize)).toBeGreaterThanOrEqual(1.4);
    expect(name.getBoundingClientRect().top).toBeGreaterThanOrEqual(layer.top);
    expect(facts.getBoundingClientRect().bottom).toBeLessThanOrEqual(layer.bottom);
  });

  it("a Latin title keeps the look's tracking", async () => {
    const l = await onTv([LATIN]);
    expect(px(getComputedStyle(title(l).name).letterSpacing)).toBeLessThan(0);
  });
});

describe("the wall's words and the window (05 §3.6)", () => {
  it.each(['ltr', 'rtl'] as const)('%s: they end before it, a long name cut', async (dir) => {
    for (const long of [LONG, Array.from({ length: 9 }, () => LATIN).join(' ')]) {
      const l = await together(5, dir, () => long);
      const { line, name } = title(l);
      expect(name.textContent).toBe(long);
      // Its two lines, and there was a third (05 §2.4).
      expect(name.getBoundingClientRect().height).toBe(96);
      expect(name.scrollHeight).toBeGreaterThan(96 + 40);
      const arch = l.host.querySelector('main [data-stage="window"]');
      if (arch === null || line.parentElement === null) throw new Error('no window or no words');
      const [words, plate] = [line.parentElement, arch].map((each) => each.getBoundingClientRect());
      if (words === undefined || plate === undefined) throw new Error('no boxes');
      const between = dir === 'ltr' ? plate.left - words.right : words.left - plate.right;
      expect(between).toBeGreaterThan(0);
      stopLive();
    }
  });
});

describe('the star of a favourite (05 §2.16, §3.2)', () => {
  it.each(['ltr', 'rtl'] as const)(
    '%s: between what is on and the hour, on the linen at the same place',
    async (dir) => {
      const l = await together(5, dir);
      l.press('right');
      await atRest();
      l.press('ok');
      l.press('ok', 'up');
      await atRest();
      await settle();
      await atRest();
      const marks = [...l.host.querySelectorAll('main [data-favourite] [data-part="star"]')];
      // The row, and the row drawn again on the focus's linen.
      expect(marks).toHaveLength(2);
      const [mark, copy] = marks.map((each) => each.getBoundingClientRect());
      expect(mark?.width).toBe(64);
      expect([copy?.left, copy?.top]).toEqual([mark?.left, mark?.top]);
      const row = l.row('Channel 1').getBoundingClientRect();
      const from = dir === 'ltr' ? (mark?.left ?? 0) - row.left : row.right - (mark?.right ?? 0);
      expect(Math.round(from)).toBe(1078);
    },
  );
});

describe('the channel’s sheet (05 §2.16, §2.17)', () => {
  it('760 wide on the inline end; six long programmes stand whole over its foot', async () => {
    const accounts = fakeAccounts([MONDAY, BACKUP, SPARE]);
    accounts.lists.rail.mockResolvedValue({ groups: [group('Example', 1, [MONDAY])], notes: [] });
    accounts.lists.channels.mockResolvedValue({ rows: [row(source(1, MONDAY))], notes: [] });
    const long = Array.from({ length: 9 }, () => LATIN).join(' ');
    accounts.lists.nowNext.mockImplementation((_id, asked) =>
      Promise.resolve(
        new Map(
          asked.map(({ id }) => [
            id,
            Array.from({ length: 9 }, (_, n) =>
              programme('x', long, n * 1_800_000, (n + 1) * 1_800_000),
            ),
          ]),
        ),
      ),
    );
    await page.viewport(1920, 1080);
    const l = await startLive({ uiMode: 'tv', accounts });
    await settle();
    l.clock.advance(1_000);
    await settle();
    l.press('right');
    await atRest();
    const sheet = document.querySelector('[role="dialog"]');
    const box = sheet?.querySelector('[data-focus-id="live-channel"]')?.getBoundingClientRect();
    expect([box?.left, box?.width, box?.height]).toEqual([1160, 760, 1080]);
    const lines = [...(sheet?.querySelectorAll('li') ?? [])];
    expect(lines).toHaveLength(6);
    expect(lines[5]?.getBoundingClientRect().bottom).toBeLessThanOrEqual(1080 - 54);
  });
});

describe('a list under All accounts, its foot under it (05 §4.6)', () => {
  const box = (l: Live, name: string): DOMRect => l.row(name).getBoundingClientRect();
  /** Down, `times` times, and the slide's time after each: where the first row is then. */
  async function down(l: Live, times: number): Promise<number[]> {
    const tops: number[] = [];
    for (let i = 0; i < times; i++) {
      l.press('down');
      await atRest();
      tops.push(Math.round(box(l, 'Channel 1').top));
    }
    return tops;
  }

  it('five channels: the list is as tall as they are, and stands still under the focus', async () => {
    const l = await together(5);
    const start = Math.round(box(l, 'Channel 1').top);
    const list = l.host.querySelector("main [style*='max-block-size']");
    if (list === null) throw new Error('no list with a foot');
    expect(box(l, 'Channel 5').bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom);
    expect(await down(l, 4)).toEqual([start, start, start, start]);
  });

  it('twenty: from the third slot on they move, a row a press', async () => {
    const l = await together(20);
    const start = Math.round(box(l, 'Channel 1').top);
    expect(await down(l, 4)).toEqual([start, start, start - 92, start - 184]);
  });
});

describe('by hand: the list under the finger alone moves (CHORE-SCREEN-20)', () => {
  afterEach(() => mouse('mouseMoved', onScreen(0.5, 0.2)));
  const tops = (l: Live): number[] =>
    [...l.host.querySelectorAll('main ul')].map((list) =>
      Math.round(list.getBoundingClientRect().top),
    );

  it('a finger to the px, the wheel a row a notch; no channel is played', async () => {
    const l = await together(20);
    const [rail = 0, list = 0] = tops(l);
    const { length } = l.writes;
    // The categories, then the channels: 200 px of a finger, less the slop it begins with or none.
    await swipe(onScreen(0.1, 0.8), { ...onScreen(0.1, 0.8), y: onScreen(0.1, 0.8).y - 200 });
    expect(tops(l)).toEqual([rail - 200, list]);
    await swipe(onScreen(0.5, 0.8), { ...onScreen(0.5, 0.8), y: onScreen(0.5, 0.8).y - 200 });
    expect(tops(l)).toEqual([rail - 200, list - 200]);
    await wheelOver(onScreen(0.5, 0.8), 100);
    await atRest();
    expect(tops(l)).toEqual([rail - 200, list - 292]);
    expect(l.writes).toHaveLength(length);
    // The next arrow is the focus's again.
    l.press('down');
    await atRest();
    expect(tops(l)).toEqual([rail - 200, list]);
  });

  it('a cursor held at the lower edge glides the list it is under', async () => {
    const l = await together(20);
    const [rail = 0, list = 0] = tops(l);
    await mouse('mouseMoved', onScreen(0.1, 0.5));
    await mouse('mouseMoved', onScreen(0.1, 0.99));
    l.clock.advance(EDGE_WAIT_MS);
    await atRest();
    expect(tops(l)).toEqual([rail - 81, list]);
    await mouse('mouseMoved', onScreen(0.5, 0.5));
    await mouse('mouseMoved', onScreen(0.5, 0.99));
    l.clock.advance(EDGE_WAIT_MS);
    await atRest();
    expect(tops(l)).toEqual([rail - 81, list - 81]);
  });

  it('the foot, with more accounts left out than it shows: a finger on it scrolls it, then the list', async () => {
    const left = Array.from({ length: 9 }, (_, i) => ({
      ...BACKUP,
      id: accountIdFromBytes(new Array<number>(16).fill(20 + i)),
      nickname: `Example ${String(i + 1)}`,
    }));
    const l = await together(20, 'ltr', undefined, 1, left);
    const foot = l.host.querySelector('main [role="status"]')?.parentElement;
    if (foot === null || foot === undefined) throw new Error('no foot');
    const more = foot.scrollHeight - foot.clientHeight;
    expect(more).toBeGreaterThan(20);
    const before = tops(l);
    const from = placeOn(foot);
    const { length } = l.writes;
    await swipe(from, { ...from, y: from.y - 160 });
    expect(foot.scrollTop).toBeCloseTo(more, 0);
    expect(tops(l)).toEqual(before);
    // It has no more to show that way: the list moves; the other way it is the foot's again.
    await swipe(from, { ...from, y: from.y - 160 });
    expect(tops(l)).toEqual([before[0], (before[1] ?? 0) - 160]);
    await swipe(from, { ...from, y: from.y + 160 });
    expect(foot.scrollTop).toBeCloseTo(0, 0);
    expect(tops(l)).toEqual([before[0], (before[1] ?? 0) - 160]);
    expect(l.writes).toHaveLength(length);
  });

  it('five channels fit: a finger and the wheel move nothing', async () => {
    const l = await together(5);
    const before = tops(l);
    await swipe(onScreen(0.5, 0.7), onScreen(0.5, 0.5));
    await wheelOver(onScreen(0.5, 0.6), 100);
    await atRest();
    expect(tops(l)).toEqual(before);
  });
});
