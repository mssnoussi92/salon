// Movies and Series laid out in a real Chromium with the real stylesheets (UI-15; 05 §3.1, §3.3, §3.5, §4.7),
// in French with names longer than a phone is wide, in a usual font and in a wide one (CI's is wider than
// a phone's): nothing wider than the screen, the posters across, the last row over the table, the keys of
// the wall apart and whole, and a grid that stays where it is when the other accounts answer. The TV's
// lists are tv-browse.browser.test.tsx's; its wall is here. happy-dom lays nothing out: what each screen
// says is browse.test.tsx's and grouped.test.tsx's. Placeholders only: made-up names, no provider.
import type { GroupedRail } from '@salon/core/app';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import {
  addGlobalStyles,
  mouse,
  placeOn,
  swipe,
  wheelOver,
} from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { languagesFr } from '../languages/messages.fr.ts';
import frame from '../live/frame.module.css';
import {
  BACKUP,
  fakeTitles,
  group,
  member,
  MONDAY,
  railSoFar,
  SPARE,
  together,
} from './grouped.test-support.ts';
import { browseFr } from './messages.fr.ts';
import { deferred, films, settle, startBrowse, stopBrowses, sync } from './test-support.tsx';

beforeAll(addGlobalStyles);
// The mouse stays where the test before left it, in another file too, and a poster under it is drawn larger:
// it would no longer stand on its line.
beforeEach(() => mouse('mouseMoved', { x: 0, y: 0 }));

/** A system font wider than this one: every letter 15 % of an em further apart. */
let wideFont: HTMLStyleElement | null = null;
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
  wideFont?.remove();
  wideFont = null;
});

const frames = async (count = 3): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
const apart = (a: DOMRect, b: DOMRect): boolean =>
  a.right <= b.left + 0.5 ||
  b.right <= a.left + 0.5 ||
  a.bottom <= b.top + 0.5 ||
  b.bottom <= a.top + 0.5;
/** Nothing cut by an ellipsis or its box. */
const whole = (element: Element): boolean => element.scrollWidth <= element.clientWidth + 0.5;
const inside = (element: Element, width: number): void => {
  expect(box(element).left, element.textContent ?? '').toBeGreaterThanOrEqual(-0.5);
  expect(box(element).right, element.textContent ?? '').toBeLessThanOrEqual(width + 0.5);
};
const nothingWider = (): void => {
  const { scrollWidth, clientWidth } = document.documentElement;
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

/** A four-digit count (05 §4.7's "1 240 films"). */
const COUNT = 1240;
const NAME = 'FR | Example Films';
const LONG_NAME = 'FR | FILMS FRANÇAIS DES ANNÉES QUATRE-VINGT ET QUATRE-VINGT-DIX';
const LONG = [
  { ...MONDAY, nickname: 'Abonnement principal du salon, essai de décembre' },
  { ...BACKUP, nickname: 'Abonnement de secours de la chambre du fond' },
  { ...SPARE, nickname: 'Troisième abonnement' },
];

interface Opened {
  readonly font?: string;
  readonly accounts?: typeof LONG;
  readonly name?: string;
  /** How many categories the account in use has beside that one. */
  readonly categories?: number;
  /** The other accounts have no film here: all are together, and nothing is said under the grid. */
  readonly joined?: boolean;
}

/**
 * Movies with the first account's films, the others still to answer: `answer` gives them all. They are
 * too many to be shown with those, so each is a row of From (US-71 AC11), the longest there is.
 */
async function open(
  ui: 'tv' | 'desktop' | 'touch',
  width: number,
  height: number,
  { font = '', accounts = LONG, name = NAME, categories = 1, joined = false }: Opened = {},
) {
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', ui);
  if (font !== '') {
    wideFont = document.createElement('style');
    // A button doesn't take its spacing from the page.
    wideFont.textContent = 'body, body button { letter-spacing: 0.15em; }';
    document.head.append(wideFont);
  }
  const others = Array.from({ length: categories }, (_, i) =>
    group(`Example Drama ${String(i + 1)}`, { n: i + 2, in: [MONDAY] }),
  );
  const titles = fakeTitles('movie', accounts);
  const whenAll = deferred<GroupedRail>();
  titles.rail.mockReturnValue(whenAll.promise);
  titles.items.mockImplementation(({ accountId }) =>
    Promise.resolve(films(joined && accountId !== MONDAY.id ? 0 : COUNT)),
  );
  const b = await startBrowse({
    uiMode: ui,
    viewport: { width, height },
    locale: 'fr-FR',
    accounts: together({ accounts, titles, maxCopies: joined ? 2 * COUNT : COUNT }),
  });
  railSoFar(titles, { groups: [group(name, { n: 1, in: [MONDAY] }), ...others], notes: [] });
  await settle();
  await document.fonts.ready;
  await frames();
  const main = b.host.querySelector('main');
  const [poster] = b.posters();
  if (main === null || poster === undefined) throw new Error('no poster');
  return {
    b,
    main,
    poster,
    answer: async (): Promise<void> => {
      whenAll.resolve({
        groups: [
          // The third account has the category twice: its rows say which.
          group(name, [
            member(MONDAY, 1, name),
            member(BACKUP, 1, name),
            member(SPARE, 1, name),
            member(SPARE, 9, 'FR: EXAMPLE FILMS'),
          ]),
          ...others,
        ],
        notes: [],
      });
      await settle();
      await frames();
    },
  };
}
type Screen = Awaited<ReturnType<typeof open>>;

/** The posters on the grid's first line. */
function firstLine({ b }: Screen): readonly DOMRect[] {
  const all = b.posters().map(box);
  return all.filter((each) => Math.abs(each.top - (all[0]?.top ?? 0)) <= 0.5);
}

/** As many as the width takes, once the grid has measured it. */
const across = (screen: Screen, columns: number): Promise<void> =>
  vi.waitFor(() => expect(firstLine(screen)).toHaveLength(columns));

const sheet = (): Element => {
  const found = [...document.querySelectorAll('[role="dialog"]')].slice(-1)[0];
  if (found === undefined) throw new Error('no sheet');
  return found;
};

describe('touch: three posters across a phone, more on its side or on the Fold opened', () => {
  for (const [width, height, columns] of [
    // The Fold's cover screen at its narrowest (UNVERIFIED: its size), then its usual size.
    [344, 882, 3],
    [412, 915, 3],
    [360, 640, 3],
    [882, 344, 6],
    [640, 360, 4],
    [884, 1104, 6],
  ] as const) {
    for (const font of ['', ' in a wide font']) {
      it(`${String(width)} × ${String(height)}${font}: long names, and nothing moves when the others answer`, async () => {
        const screen = await open('touch', width, height, { font, name: LONG_NAME });
        nothingWider();
        await across(screen, columns);
        for (const each of firstLine(screen)) {
          expect(each.left).toBeGreaterThanOrEqual(0);
          expect(each.right).toBeLessThanOrEqual(width + 0.5);
          // A poster is a touch target (05 §3.1).
          expect(each.width).toBeGreaterThanOrEqual(90);
        }
        const { top } = box(screen.poster);
        await screen.answer();
        expect(screen.b.posters()[0]).toBe(screen.poster);
        expect(Math.abs(box(screen.poster).top - top)).toBeLessThanOrEqual(0.5);

        // ⋯: the number of films whole, each row on the screen, then the sources.
        await screen.b.more();
        await atRest();
        expect(sheet().textContent).toContain('240');
        for (const row of sheet().querySelectorAll('button')) inside(row, width);
        expect(sheet().scrollWidth - sheet().clientWidth).toBeLessThanOrEqual(0);
        const from = [...sheet().querySelectorAll('button')].find(
          (row) => row.textContent?.startsWith(browseFr['browse.source']) === true,
        );
        sync(() => from?.click());
        await settle();
        await atRest();
        const sources = [...sheet().querySelectorAll('button')].filter(
          (row) => row.textContent?.includes('bonnement') === true,
        );
        expect(sources).toHaveLength(4);
        for (const row of sources) inside(row, width);
        expect(sources[3]?.textContent).toContain('FR: EXAMPLE FILMS');

        // Another account's: one line under the title says so.
        sync(() => sources[1]?.click());
        await settle();
        await atRest();
        nothingWider();
        const said = [...screen.main.querySelectorAll('p')].find(
          (each) => each.textContent?.startsWith(browseFr['browse.source']) === true,
        );
        if (said === undefined) throw new Error('not said whose it is');
        inside(said, width);
        expect(box(said).height).toBeLessThan(30);
        expect(box(said).bottom).toBeLessThanOrEqual(box(screen.b.posters()[0]).top + 0.5);
      });
    }
  }

  it.each([
    [412, 915],
    [344, 882],
    [884, 1104],
  ] as const)('%i × %i: the last films stop over the table', async (width, height) => {
    const screen = await open('touch', width, height, { joined: true });
    await screen.answer();
    const scroller = screen.main.querySelector<HTMLElement>(`.${frame['scroller'] ?? 'none'}`);
    if (scroller === null) throw new Error('no grid');
    const table = box(screen.b.host.querySelector('[data-focus-id$="/table"]')?.parentElement);
    expect(box(scroller).bottom).toBeGreaterThan(table.top + 20);
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
    await frames(6);
    const last = screen.b.posters().slice(-1)[0];
    expect(last?.textContent).toContain(`Film ${String(COUNT)}`);
    expect(box(last).bottom).toBeLessThanOrEqual(table.top + 1);
    expect(box(last).bottom).toBeGreaterThan(table.top - 60);
  });
});

// BUG-SHOW-1: a list keeps a gesture to itself, so a page that scrolls around it can't be brought back up.
// Here nothing scrolls but the list under the hand: the page is as high as the screen, whatever its size.
describe('a finger or a wheel that starts on the posters or the categories', () => {
  it.each([
    ['touch', 412, 915],
    ['touch', 344, 640],
    ['touch', 882, 344],
    ['touch', 884, 1104],
    ['desktop', 1366, 768],
    ['desktop', 1280, 560],
    ['desktop', 700, 500],
  ] as const)('%s %i × %i: goes down, and all the way back up', async (ui, width, height) => {
    const screen = await open(ui, width, height, { categories: 60 });
    await screen.answer();
    const page = document.scrollingElement as HTMLElement;
    const lists = [...screen.main.querySelectorAll<HTMLElement>(`.${frame['scroller'] ?? 'none'}`)];
    expect(lists).toHaveLength(ui === 'desktop' && width >= 800 ? 2 : 1);
    const move = async (list: HTMLElement, by: number): Promise<void> => {
      const at = placeOn(list, 0.3);
      if (ui === 'touch') await swipe(at, { x: at.x, y: at.y - by });
      else await wheelOver(at, by * 3);
      await atRest();
      await frames();
    };
    for (const list of lists) {
      await move(list, 60);
      expect(list.scrollTop).toBeGreaterThan(20);
      // More than it takes: what is left over has no page to move.
      for (let i = 0; i < 4 && list.scrollTop > 0; i++) await move(list, -60);
      await move(list, -60);
      expect(list.scrollTop).toBe(0);
      expect(page.scrollTop).toBe(0);
    }
    expect(page.scrollHeight).toBeLessThanOrEqual(page.clientHeight);
    // The first films whole on the screen, under the title or the wall.
    expect(box(screen.b.posters()[0]).top).toBeGreaterThan(0);
  });
});

/** A select's label ("Tri :") and value ("Ordre du fournisseur"): its first two children. */
function parts(select: HTMLButtonElement): { readonly label: Element; readonly value: Element } {
  const [label, value] = [...select.children];
  if (label === undefined || value === undefined) throw new Error('no label or value');
  return { label, value };
}

/** The wall's name and count, and its keys. */
function wallOf({ b }: Screen) {
  const wall = b.wall() ?? b.host.querySelector('h1')?.parentElement;
  const title = wall?.querySelector('h1') ?? wall;
  const options = b.host.querySelector(`[aria-label="${languagesFr['languages.options']}"]`);
  const count = [...(wall?.querySelectorAll('p, span, bdi') ?? [])]
    .filter((each) => each.textContent?.includes('240') === true)
    .slice(-1)[0];
  if (!title || options === null || count === undefined) throw new Error('no wall');
  const from = b.select(browseFr['browse.source']);
  const sort = b.select(browseFr['browse.sort']);
  return { title, count, from, sort, options, account: parts(from).value };
}
/** Its own font size: how many letters fit in a width. */
const em = (element: Element): number => Number.parseFloat(getComputedStyle(element).fontSize);

describe('the wall on the TV and the laptop: only names are cut', () => {
  // The TV is one page scaled by its width (UX-2). The laptop's keys end the title's line from 1,280.
  for (const [ui, width, height, columns] of [
    ['tv', 1920, 1080, 6],
    ['tv', 1280, 720, 6],
    ['desktop', 1920, 1080, 7],
    ['desktop', 1440, 900, 5],
    ['desktop', 1366, 768, 5],
    ['desktop', 1280, 720, 4],
    ['desktop', 1279, 720, 4],
    ['desktop', 1024, 768, 3],
    ['desktop', 900, 700, 2],
    ['desktop', 700, 700, 3],
  ] as const) {
    for (const font of ['', ' in a wide font']) {
      it(`${ui} ${String(width)} × ${String(height)}${font}: long names, and nothing moves when the others answer`, async () => {
        const screen = await open(ui, width, height, { font });
        await across(screen, columns);
        const { top } = box(screen.poster);
        await screen.answer();
        nothingWider();
        expect(screen.b.posters()[0]).toBe(screen.poster);
        expect(Math.abs(box(screen.poster).top - top)).toBeLessThanOrEqual(0.5);

        const at = wallOf(screen);
        expect(whole(at.count)).toBe(true);
        for (const label of [parts(at.from).label, ...Object.values(parts(at.sort))]) {
          expect(whole(label), label.textContent ?? '').toBe(true);
          // Buttons may wrap outside TV: these don't.
          const line = Number.parseFloat(getComputedStyle(label).lineHeight);
          expect(box(label).height).toBeLessThan(2 * line);
        }
        // Enough of the account's name to tell it: about ten letters in a usual font.
        expect(box(at.account).width).toBeGreaterThanOrEqual(
          (font === '' ? 5 : 2) * em(at.account),
        );

        const keys = [at.from, at.sort, at.options];
        const all = [at.count, ...keys];
        for (const each of [at.title, ...all]) inside(each, width);
        for (const [i, a] of all.entries()) {
          for (const other of all.slice(i + 1)) expect(apart(box(a), box(other))).toBe(true);
        }
        // Over the posters, and nothing runs out of a key's own box.
        for (const key of keys) {
          expect(box(key).bottom).toBeLessThanOrEqual(box(screen.poster).top + 0.5);
        }
        for (const key of [at.from, at.sort]) {
          expect(box(key.lastElementChild).right).toBeLessThanOrEqual(box(key).right);
        }
        const beside = box(at.from).top < box(at.count).bottom - 1;
        expect(beside).toBe(ui === 'tv' || width >= 1280);
      });
    }
  }

  for (const [ui, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
    ['desktop', 1024, 768],
  ] as const) {
    it(`${ui} ${String(width)} × ${String(height)}: a short nickname is whole`, async () => {
      const short = [MONDAY, { ...BACKUP, nickname: 'Trial Friday' }, SPARE];
      const screen = await open(ui, width, height, { accounts: short });
      await screen.answer();
      sync(() => wallOf(screen).from.click());
      sync(() => document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1]?.click());
      await settle();
      await frames();
      const { count, account } = wallOf(screen);
      expect(account.textContent).toContain('Trial Friday');
      for (const each of [count, account]) expect(whole(each)).toBe(true);
    });
  }
});
