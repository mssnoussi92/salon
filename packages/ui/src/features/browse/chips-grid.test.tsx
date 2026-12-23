// Language chips on the Movies and Series grids (US-29a; PRD US-29 AC2; 05 §4.7, §4.18) in the real
// shell, focus engine, kit and virtualiser: a category's own grid leaves off what the category
// says; Favourites shows every chip, from the saved tags; the TV focus info line shows them all;
// the card says their spoken names; French; touch. Placeholder categories and films only.
import type { Category, ItemSummary, LangTag } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import badgeStyles from '../../components/badges.module.css';
import { cls, spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { SERIES } from './index.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  favouriteOf,
  film,
  settle,
  show,
  startBrowse,
  stopBrowses,
  testLibrary,
  type Browse,
  type FakeCatalogue,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

/** "FR | Example", "Example [subtitled]", an untagged one ("not sure"), as CORE-18a tags them. */
function tagged(kind: Category['kind'] = 'movie'): Category[] {
  const tags: readonly (readonly LangTag[])[] = [['fr'], ['sub'], [], ['ar', 'dub-ar']];
  return categories(4, kind).map((category, i) => ({ ...category, langTags: tags[i] ?? [] }));
}

/** In the French category: Film 1 there only, Film 2 also subtitled, Film 3 also "not sure". */
const FRENCH: readonly ItemSummary[] = [
  film('1', { categoryIds: ['100'] }),
  film('2', { categoryIds: ['100', '101'] }),
  film('3', { categoryIds: ['100', '102'] }),
  film('4', { categoryIds: ['100', '103'] }),
];

function lists(cats: readonly Category[], list: readonly ItemSummary[]): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...cats]));
  catalogue.items.mockResolvedValue(cached([...list]));
  return catalogue;
}

/** The chips drawn on a poster (or in the info line): their short words. */
function drawn(element: Element | null | undefined): string[] {
  const row = element?.querySelector(`.${cls(badgeStyles, 'chipRow')}`);
  return [...(row?.children ?? [])].map((chip) => chip.textContent ?? '');
}

function poster(b: Browse, index: number): HTMLElement {
  const found = b.posters()[index];
  if (found === undefined) throw new Error(`no poster ${String(index)}`);
  return found;
}

const infoLine = (b: Browse): Element | null => b.host.querySelector('main p[aria-hidden="true"]');

describe('a category’s own grid (05 §4.18)', () => {
  it('leaves off the chips the whole category shares: a card shows what differs', async () => {
    const b = await startBrowse({ catalogue: lists(tagged(), FRENCH) });
    await settle();
    expect(b.posters()).toHaveLength(4);
    expect(drawn(poster(b, 0))).toEqual([]);
    expect(drawn(poster(b, 1))).toEqual(['Sub']);
    expect(drawn(poster(b, 2))).toEqual([]);
    // FR is left off; Dub AR replaces AR.
    expect(drawn(poster(b, 3))).toEqual(['Dub AR']);
  });

  it('the card says the chips’ spoken names after its title, never the short words', async () => {
    const b = await startBrowse({ catalogue: lists(tagged(), FRENCH) });
    await settle();
    const card = poster(b, 1);
    expect(card.querySelector(`.${cls(badgeStyles, 'chipRow')}`)?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(spokenText(card)).toBe('Film 2 Subtitled');
  });

  it('two at most on a card, the second a count', async () => {
    const cats = categories(3).map((category, i) => ({
      ...category,
      langTags: ([[], ['fr', 'en'], ['ar', 'sub']] as const)[i] ?? [],
    }));
    const list = [film('1', { categoryIds: ['100', '101', '102'] })];
    const b = await startBrowse({ catalogue: lists(cats, list) });
    await settle();
    expect(drawn(poster(b, 0))).toEqual(['FR', '+3']);
  });

  it('the TV focus info line shows every chip of the focused poster, the shared ones too', async () => {
    const b = await startBrowse({ uiMode: 'tv', catalogue: lists(tagged(), FRENCH) });
    await settle();
    b.press('ok');
    await settle();
    expect(b.focused()).toMatch(/^grid-/);
    expect(drawn(infoLine(b))).toEqual(['FR']);
    b.press('right');
    expect(drawn(infoLine(b))).toEqual(['FR', 'Sub']);
    b.press('right');
    expect(drawn(infoLine(b))).toEqual(['FR']);
    b.press('right');
    expect(drawn(infoLine(b))).toEqual(['FR', 'Dub AR']);
  });

  it('in French: VOST and Doublé AR', async () => {
    const b = await startBrowse({ locale: 'fr-FR', catalogue: lists(tagged(), FRENCH) });
    await settle();
    expect(drawn(poster(b, 1))).toEqual(['VOST']);
    expect(drawn(poster(b, 3))).toEqual(['Doublé AR']);
    expect(poster(b, 1).textContent).toContain('Sous-titré');
  });

  it('on the phone too, at the poster’s top-start corner', async () => {
    const b = await startBrowse({ uiMode: 'touch', catalogue: lists(tagged(), FRENCH) });
    await settle();
    expect(drawn(poster(b, 1))).toEqual(['Sub']);
  });

  it('Series works the same way', async () => {
    const list = [show('1', { categoryIds: ['100', '101'] }), show('2', { categoryIds: ['100'] })];
    const b = await startBrowse({ sections: [SERIES], catalogue: lists(tagged('series'), list) });
    await settle();
    expect(drawn(poster(b, 0))).toEqual(['Sub']);
    expect(drawn(poster(b, 1))).toEqual([]);
  });

  it('a film subtitled by its own name says so, on its card and in the info line (US-29b)', async () => {
    const list = [
      film('1', { name: 'FR - Film 1 [مترجم]', categoryIds: ['100'] }),
      film('2', { name: 'Film 2 4K', categoryIds: ['100'] }),
    ];
    const b = await startBrowse({ uiMode: 'tv', catalogue: lists(tagged(), list) });
    await settle();
    expect(drawn(poster(b, 0))).toEqual(['Sub']);
    expect(spokenText(poster(b, 0))).toBe('Film 1 Subtitled');
    // A quality tag is no chip: it is on the film's page.
    expect(drawn(poster(b, 1))).toEqual([]);
    expect(poster(b, 1).textContent).not.toContain('4K');
    b.press('ok');
    await settle();
    expect(drawn(infoLine(b))).toEqual(['FR', 'Sub']);
  });

  it('a revalidation that re-tags the categories redraws the chips', async () => {
    const catalogue = lists(tagged(), FRENCH);
    const b = await startBrowse({ catalogue });
    await settle();
    const retagged = tagged().map((category) =>
      category.id === '101' ? { ...category, langTags: ['en'] as const } : category,
    );
    catalogue.categories.mockResolvedValue(cached(retagged));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'movie' }, changed: true });
    await settle();
    expect(drawn(poster(b, 1))).toEqual(['EN']);
  });
});

describe('Favourites mixes categories (05 §4.18)', () => {
  it('shows every chip, from the tags each record saved, else from its categories', async () => {
    const library = testLibrary({
      favourites: [
        favouriteOf(film('7', { categoryIds: ['100'] }), 10, { langTags: ['fr', 'ar', 'sub'] }),
        favouriteOf(film('8', { categoryIds: ['101'] }), 20),
        favouriteOf(film('9', { categoryIds: ['102'] }), 30),
      ],
    });
    const b = await startBrowse({
      uiMode: 'tv',
      catalogue: lists(tagged(), FRENCH),
      library: library.service,
    });
    await settle();
    expect(drawn(poster(b, 0))).toEqual(['FR', '+2']);
    expect(drawn(poster(b, 1))).toEqual(['Sub']);
    expect(drawn(poster(b, 2))).toEqual([]);
    expect(poster(b, 0).textContent).toContain('French, Arabic, Subtitled');
    // The info line: all of them.
    b.press('ok');
    await settle();
    expect(drawn(infoLine(b))).toEqual(['FR', 'AR', 'Sub']);
  });
});
