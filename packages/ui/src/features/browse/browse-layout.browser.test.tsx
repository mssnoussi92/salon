// Movies' and Series' header on touch in a real Chromium with the real stylesheets (US-63b review):
// ⋯ Category options must not take the count's or Sort ▾'s room. Before, ⋯ followed Sort ▾ on the
// count line: at 412 px in French the count was cut to "6 fil…" and "Tri : Ordre du fournisseur"
// wrapped onto two lines; at 840 px (the one-line layout) Category ▾ and Sort ▾ wrapped and the
// count was cut. Now ⋯ ends the Category ▾ line (05 §4.6, §4.7 phone frames), the provider's name
// is the one thing cut when room runs short (05 §3), and the count and Sort ▾ take another line
// rather than be cut (05 UX-18). happy-dom lays nothing out, so category-options.test.tsx checks the
// behaviour and this file the boxes. Under All accounts (US-69c), "From: ‹account› ▾" too, with names
// longer than the line, on touch and in the toolbar beside the rail (TV, desktop). Placeholders only: made-up category and account names, no provider.
import type { GroupedRail } from '@salon/core/app';
import type { Category } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { languagesEn } from '../languages/messages.en.ts';
import { languagesFr } from '../languages/messages.fr.ts';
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
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import { browseFr } from './messages.fr.ts';
import {
  cached,
  deferred,
  fakeCatalogue,
  fakeLanguages,
  films,
  seriesList,
  settle,
  startBrowse,
  stopBrowses,
  sync,
} from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

/** A four-digit count (05 §4.7's "1,240 films"). */
const COUNT = 1240;

type Kind = 'movie' | 'series';
type Locale = 'en-GB' | 'fr-FR';

const words = (locale: Locale): typeof browseEn => (locale === 'fr-FR' ? browseFr : browseEn);

/** A category name as long as the mock provider's: "FR | Example Films". */
const usual = (kind: Kind): string =>
  kind === 'movie' ? 'FR | Example Films' : 'FR | Example Series';

interface Header {
  readonly category: HTMLButtonElement;
  readonly sort: HTMLButtonElement;
  readonly options: HTMLButtonElement;
  /** The count line: "1 240 films". */
  readonly count: HTMLElement;
}

/** Movies (or Series) on a touch screen of `width` × `height`, with one category selected. */
async function header(
  kind: Kind,
  width: number,
  height: number,
  locale: Locale,
  name = usual(kind),
): Promise<Header> {
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'touch');
  const catalogue = fakeCatalogue();
  const category: Category = { kind, id: '100', name, order: 0, adult: false, langTags: [] };
  catalogue.categories.mockResolvedValue(cached([category]));
  catalogue.items.mockResolvedValue(cached(kind === 'movie' ? films(COUNT) : seriesList(COUNT)));
  const b = await startBrowse({
    uiMode: 'touch',
    locale,
    catalogue,
    languages: fakeLanguages(),
    sections: [kind === 'movie' ? MOVIES : SERIES],
  });
  await settle();
  await frames();
  const menus = [...b.host.querySelectorAll<HTMLButtonElement>('main [aria-haspopup="menu"]')];
  const select = (label: string): HTMLButtonElement => {
    const found = menus.find((button) => button.textContent?.startsWith(label) === true);
    if (found === undefined) throw new Error(`no "${label}" select`);
    return found;
  };
  const more = (locale === 'fr-FR' ? languagesFr : languagesEn)['languages.options'];
  const options = menus.find((button) => button.getAttribute('aria-label') === more);
  if (options === undefined) throw new Error('no ⋯');
  const count = [...b.host.querySelectorAll<HTMLElement>('main p')].find(
    (line) => line.textContent?.includes('240') === true,
  );
  if (count === undefined) throw new Error('no count line');
  return {
    category: select(words(locale)['browse.category']),
    sort: select(words(locale)['browse.sort']),
    options,
    count,
  };
}

/** `element`'s words wholly shown: nothing cut by an ellipsis or its box. */
const whole = (element: Element): boolean => element.scrollWidth <= element.clientWidth + 0.5;

/** A select's label ("Tri :") and value ("Ordre du fournisseur"): its first two children. */
function parts(select: HTMLButtonElement): { readonly label: Element; readonly value: Element } {
  const [label, value] = [...select.children];
  if (label === undefined || value === undefined) throw new Error('no label or value');
  return { label, value };
}

const apart = (a: DOMRect, b: DOMRect): boolean =>
  a.right <= b.left + 0.5 ||
  b.right <= a.left + 0.5 ||
  a.bottom <= b.top + 0.5 ||
  b.bottom <= a.top + 0.5;

/** Every control whole and on one line, side by side or on another line, never over another. */
async function expectHeaderHolds(
  kind: Kind,
  width: number,
  height: number,
  locale: Locale,
): Promise<void> {
  const h = await header(kind, width, height, locale);
  // One line of a control is the touch control height (3rem): a wrapped label grows it.
  const one = 3 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize) + 0.5;
  const at = {
    category: box(h.category),
    options: box(h.options),
    count: box(h.count),
    sort: box(h.sort),
  };
  // The count in full: "1 240 films", "1,240 series".
  expect(h.count.textContent).toContain('240');
  expect(whole(h.count)).toBe(true);
  // Sort ▾ on one line and whole: an interface label is never cut (05 §3).
  expect(at.sort.height).toBeLessThanOrEqual(one);
  expect(whole(parts(h.sort).label)).toBe(true);
  expect(whole(parts(h.sort).value)).toBe(true);
  // Category ▾ on one line. The phone held upright shows the category alone, "[ Action ▾ ]" (05
  // §4.7's phone frame; UI-06b), its label read with it; wider, the label whole. Only the
  // provider's name may be cut.
  expect(at.category.height).toBeLessThanOrEqual(one);
  if (width < 600) {
    expect(box(parts(h.category).label).width).toBeLessThanOrEqual(1);
    expect(h.category.textContent).toContain(words(locale)['browse.category']);
  } else {
    expect(whole(parts(h.category).label)).toBe(true);
  }
  // ⋯ a square control at the end of the Category ▾ line.
  expect(at.options.height).toBeLessThanOrEqual(one);
  expect(Math.abs(at.options.top - at.category.top)).toBeLessThanOrEqual(0.5);
  expect(at.options.left).toBeGreaterThanOrEqual(at.category.right - 0.5);
  // Everything on screen, nothing over anything else.
  for (const each of Object.values(at)) {
    expect(each.left).toBeGreaterThanOrEqual(-0.5);
    expect(each.right).toBeLessThanOrEqual(width + 0.5);
  }
  const all = Object.values(at);
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) expect(apart(a, b)).toBe(true);
  }
  // The count before Sort ▾, on its line or the one above.
  expect(at.count.top).toBeLessThan(at.sort.bottom);
  if (width < 600) {
    // The phone held upright: the count and Sort ▾ under the Category ▾ line (UI-06a).
    expect(at.count.top).toBeGreaterThanOrEqual(at.category.bottom - 0.5);
    expect(at.sort.top).toBeGreaterThanOrEqual(at.category.bottom - 0.5);
  }
}

describe('the touch header: the count whole, Category ▾ and Sort ▾ on one line each (US-63b review)', () => {
  for (const [kind, width, height, locale] of [
    // The Fold 4 folded (UNVERIFIED: its size), in French (the owner's) and in English.
    ['movie', 412, 915, 'fr-FR'],
    ['movie', 412, 915, 'en-GB'],
    ['series', 412, 915, 'fr-FR'],
    ['series', 412, 915, 'en-GB'],
    ['movie', 360, 640, 'fr-FR'],
    // The Fold 4's cover screen at its narrowest (UI-06b; UNVERIFIED: its size), upright and on
    // its side.
    ['movie', 344, 882, 'fr-FR'],
    ['series', 344, 882, 'fr-FR'],
    ['movie', 344, 882, 'en-GB'],
    ['movie', 882, 344, 'fr-FR'],
    // The Fold opened: the one-line layout (touch, 600 wide or more; UI-06a), and on its side.
    ['movie', 840, 1000, 'fr-FR'],
    ['movie', 840, 1000, 'en-GB'],
    ['series', 840, 1000, 'fr-FR'],
    ['movie', 915, 412, 'fr-FR'],
    ['movie', 640, 360, 'fr-FR'],
  ] as const) {
    it(`${kind} ${String(width)} × ${String(height)} ${locale}`, async () => {
      await expectHeaderHolds(kind, width, height, locale);
    });
  }

  // The system font differs by device (CI's Linux font is wider than a phone's): the same with
  // every letter 15 % of an em further apart.
  for (const [width, height] of [
    [412, 915],
    [840, 1000],
  ] as const) {
    it(`movie ${String(width)} × ${String(height)} fr-FR in a wide font: the same`, async () => {
      const wide = document.createElement('style');
      wide.textContent = 'main { letter-spacing: 0.15em; }';
      document.head.append(wide);
      try {
        await expectHeaderHolds('movie', width, height, 'fr-FR');
      } finally {
        wide.remove();
      }
    });
  }

  it('912 × 412 in English, a short name: one line, Category ▾ and ⋯, the count, Sort ▾ at the end', async () => {
    const h = await header('movie', 912, 412, 'en-GB', 'Action');
    const at = { category: box(h.category), count: box(h.count), sort: box(h.sort) };
    expect(at.count.top).toBeLessThan(at.category.bottom);
    expect(at.sort.top).toBeLessThan(at.category.bottom);
    expect(box(h.options).right).toBeLessThanOrEqual(at.count.left);
  });
});

/** The posters on the grid's first line, and the first one's width. */
function firstLine(): { readonly count: number; readonly width: number } {
  const tiles = [...document.querySelectorAll<HTMLElement>('main [role="listitem"]')];
  const first = tiles[0];
  if (first === undefined) throw new Error('no poster');
  const top = box(first).top;
  return {
    count: tiles.filter((tile) => Math.abs(box(tile).top - top) <= 0.5).length,
    width: box(first).width,
  };
}

describe('the touch poster grid: 3 columns upright on a phone, more on its side or opened (UI-06b)', () => {
  for (const [width, height, columns] of [
    // At 344 the grid's own rule (at least 112 each) made 2 columns of 160: 3 now (05 §4.7).
    [344, 882, 3],
    [412, 915, 3],
    [360, 640, 3],
    // On its side: at least 112 each.
    [882, 344, 6],
    // Opened: at least 140 each, over the whole width since the rail went (UI-13c).
    [884, 1104, 5],
    [1104, 884, 7],
  ] as const) {
    it(`${String(width)} × ${String(height)}: ${String(columns)} across, none under a target wide`, async () => {
      await header('movie', width, height, 'fr-FR');
      const line = firstLine();
      expect(line.count).toBe(columns);
      // A poster is a touch target: 48 px at the least (05 §3.1).
      expect(line.width).toBeGreaterThanOrEqual(48);
    });
  }
});

describe('under All accounts: whose films these are (US-69c)', () => {
  /** Nicknames longer than a phone is wide. */
  const LONG = [
    { ...MONDAY, nickname: 'Abonnement principal du salon, essai de décembre' },
    { ...BACKUP, nickname: 'Abonnement de secours de la chambre du fond' },
    { ...SPARE, nickname: 'Troisième abonnement' },
  ];
  const NAME = usual('movie');
  const ALONE: GroupedRail = { groups: [group(NAME, { n: 1, in: [MONDAY] })], notes: [] };
  /** The third account has the category twice: its rows say which. */
  const ALL: GroupedRail = {
    groups: [
      group(NAME, [
        member(MONDAY, 1, NAME),
        member(BACKUP, 1, NAME),
        member(SPARE, 1, NAME),
        member(SPARE, 9, 'FR: EXAMPLE FILMS'),
      ]),
    ],
    notes: [],
  };
  const one = (): number =>
    3 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize) + 0.5;
  const inside = (element: Element, width: number): void => {
    expect(box(element).left).toBeGreaterThanOrEqual(-0.5);
    expect(box(element).right).toBeLessThanOrEqual(width + 0.5);
  };

  // `wide`: a system font wider than this one (CI's is), as above.
  let wideFont: HTMLStyleElement | null = null;
  afterEach(() => {
    wideFont?.remove();
    wideFont = null;
  });

  /** Movies with the first account's films, the others still to answer: `answer` gives them all. */
  async function open(
    ui: 'tv' | 'desktop' | 'touch',
    width: number,
    height: number,
    o: { readonly font?: string; readonly accounts?: typeof LONG } = {},
  ) {
    const { font = '', accounts = LONG } = o;
    await browser.viewport(width, height);
    document.documentElement.setAttribute('data-ui', ui);
    if (font !== '') {
      wideFont = document.createElement('style');
      // A button doesn't take its spacing from the page.
      wideFont.textContent = 'main, main button { letter-spacing: 0.15em; }';
      document.head.append(wideFont);
    }
    const titles = fakeTitles('movie', accounts);
    const whenAll = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whenAll.promise);
    titles.items.mockResolvedValue(films(COUNT));
    const b = await startBrowse({
      uiMode: ui,
      locale: 'fr-FR',
      accounts: together({ accounts, titles }),
    });
    railSoFar(titles, ALONE);
    await settle();
    await frames();
    const main = b.host.querySelector('main');
    if (main === null) throw new Error('no screen');
    const poster = b.posters()[0];
    if (poster === undefined) throw new Error('no poster');
    return {
      b,
      main,
      poster,
      answer: async (): Promise<void> => {
        whenAll.resolve(ALL);
        await settle();
        await frames();
      },
      menu: (label: string): HTMLButtonElement => {
        const menus = [...main.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]')];
        const found = menus.find((each) => each.textContent?.startsWith(label) === true);
        if (found === undefined) throw new Error(`no "${label}"`);
        return found;
      },
    };
  }

  for (const [width, height, font] of [
    [344, 882, ''],
    [344, 882, ' in a wide font'],
    [412, 915, ''],
    [412, 915, ' in a wide font'],
    [640, 360, ''],
    [640, 360, ' in a wide font'],
    [800, 360, ''],
    [800, 360, ' in a wide font'],
    [884, 1104, ''],
    [884, 1104, ' in a wide font'],
    [882, 344, ''],
    [882, 344, ' in a wide font'],
  ] as const) {
    it(`${String(width)} × ${String(height)} fr-FR${font}, long names: whole on its line, and nothing moves when the others answer`, async () => {
      const { b, main, poster, answer, menu } = await open('touch', width, height, { font });
      const alone = [...main.querySelectorAll('p')].find((line) =>
        line.textContent?.startsWith(browseFr['browse.source']),
      );
      if (alone === undefined) throw new Error('no "Depuis : …"');
      const { top } = box(poster);
      inside(alone, width);
      expect(box(alone).height).toBeLessThanOrEqual(one());

      await answer();
      const from = menu(browseFr['browse.source']);
      expect(b.posters()[0]).toBe(poster);
      expect(Math.abs(box(poster).top - top)).toBeLessThanOrEqual(0.5);
      // One line, its label whole: only the account's name is cut.
      expect(box(from).height).toBeLessThanOrEqual(one());
      expect(whole(parts(from).label)).toBe(true);
      // And enough of it to tell the accounts apart: a dozen letters, in a usual font.
      expect(box(parts(from).value).width).toBeGreaterThanOrEqual(font === '' ? 96 : 0);
      const count = [...main.querySelectorAll('p')].find((line) =>
        line.textContent?.includes('240'),
      );
      if (count === undefined) throw new Error('no count line');
      expect(whole(count)).toBe(true);
      const all = [menu(browseFr['browse.category']), from, count, menu(browseFr['browse.sort'])];
      for (const each of all) inside(each, width);
      for (const [i, a] of all.entries()) {
        for (const other of all.slice(i + 1)) expect(apart(box(a), box(other))).toBe(true);
      }

      // The sheet: each row on screen, and the account's own category beside its name.
      sync(() => from.click());
      await settle();
      await frames();
      const sheet = document.querySelector('[role="dialog"]');
      // On the Fold and on a phone held sideways it slides in from the side (UI-13c): in its place.
      for (const each of sheet?.getAnimations({ subtree: true }) ?? []) each.finish();
      const rows = [...document.querySelectorAll('[role="menuitemradio"]')];
      expect(rows).toHaveLength(4);
      for (const row of rows) inside(row, width);
      expect(rows[3]?.textContent).toContain('FR: EXAMPLE FILMS');
      expect(sheet === null ? 1 : sheet.scrollWidth - sheet.clientWidth).toBeLessThanOrEqual(0);
    });
  }

  /** The title's name and count, then the controls: a toolbar beside the rail; on the TV, the wall. */
  function toolbar({ b, main, menu }: Awaited<ReturnType<typeof open>>) {
    const wall = b.wall();
    const title = wall ?? main.querySelector('h1');
    const [first, count] = title?.children ?? [];
    const name = wall === null ? first : first?.firstElementChild;
    const options = main.querySelector(`[aria-label="${languagesFr['languages.options']}"]`);
    if (title === null || !name || count === undefined || options === null) {
      throw new Error('no title');
    }
    const from = menu(browseFr['browse.source']);
    const sort = menu(browseFr['browse.sort']);
    return { title, name, count, from, sort, options, account: parts(from).value };
  }
  /** Its own font size: how many letters fit in a width. */
  const em = (element: Element): number => Number.parseFloat(getComputedStyle(element).fontSize);

  // TV is one page scaled by its width (UX-2); its wall is over the rail too (05 §3.2). A desktop window has the rail from 900 wide, and the
  // source on the title's line from 1,280.
  for (const [ui, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1280, 720],
    ['desktop', 1920, 1080],
    ['desktop', 1366, 768],
    ['desktop', 1280, 720],
    ['desktop', 1279, 720],
    ['desktop', 1024, 768],
    ['desktop', 900, 700],
  ] as const) {
    for (const font of ['', ' in a wide font']) {
      it(`${ui} ${String(width)} × ${String(height)} fr-FR${font}, long names: only the names are cut, and nothing moves when the others answer`, async () => {
        const screen = await open(ui, width, height, { font });
        const { top } = box(screen.poster);
        await screen.answer();
        expect(screen.b.posters()[0]).toBe(screen.poster);
        expect(Math.abs(box(screen.poster).top - top)).toBeLessThanOrEqual(0.5);

        const at = toolbar(screen);
        expect(at.count.textContent).toContain('240');
        expect(whole(at.count)).toBe(true);
        expect(box(at.count).right).toBeLessThanOrEqual(box(at.title).right + 0.5);
        for (const label of [parts(at.from).label, ...Object.values(parts(at.sort))]) {
          expect(whole(label)).toBe(true);
          // Buttons may wrap outside TV: these don't.
          const line = Number.parseFloat(getComputedStyle(label).lineHeight);
          expect(box(label).height).toBeLessThan(2 * line);
        }
        // Enough of each name to tell it, in a usual font: about ten letters.
        const letters = font === '' ? 5 : 2;
        expect(box(at.name).width).toBeGreaterThanOrEqual(letters * em(at.name));
        expect(box(at.account).width).toBeGreaterThanOrEqual(letters * em(at.account));

        const all = [at.name, at.count, at.from, at.sort, at.options];
        const [rail] = screen.main.querySelectorAll('nav');
        for (const each of all) {
          inside(each, width);
          if (ui === 'tv') continue;
          expect(rail === undefined ? 1 : box(rail).right - box(each).left).toBeLessThanOrEqual(0);
        }
        for (const [i, a] of all.entries()) {
          for (const other of all.slice(i + 1)) expect(apart(box(a), box(other))).toBe(true);
        }
        // Each control within its own box: nothing runs out of it.
        for (const control of [at.from, at.sort]) {
          const last = control.lastElementChild;
          expect(last === null ? 1 : box(last).right - box(control).right).toBeLessThanOrEqual(0);
        }
        const beside = box(at.from).top < box(at.count).bottom - 1;
        expect(beside).toBe(ui === 'tv' || width >= 1280);
      });
    }
  }

  for (const [ui, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1280, 720],
    ['desktop', 1024, 768],
    ['desktop', 900, 700],
  ] as const) {
    it(`${ui} ${String(width)} × ${String(height)} fr-FR, a short nickname: whole, its room left to the category’s name`, async () => {
      const short = [{ ...MONDAY, nickname: 'Trial Friday' }, BACKUP, SPARE];
      const screen = await open(ui, width, height, { accounts: short });
      await screen.answer();
      const { title, name, count, from, account } = toolbar(screen);
      for (const each of [count, account]) expect(whole(each)).toBe(true);
      expect(box(count).right).toBeLessThanOrEqual(box(title).right + 0.5);
      // On a line of its own, whole; beside the source, cut only once there is no room between them:
      // a wide font (CI's) fills the line.
      const gap = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) * 2;
      const beside = box(from).top < box(count).bottom - 1;
      expect(whole(name) || (beside && box(from).left - box(count).right <= gap)).toBe(true);
    });
  }
});
