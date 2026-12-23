// The matcher (US-38; PRD US-38 AC1–AC9; ADR-0011 §3): what is found, in which order, and what is
// left out. Every name is invented (ADR-0001).
import { describe, expect, it } from 'vitest';
import type { CatalogueKind, ItemSummary } from '../domain/index.ts';
import { itemTitleOf } from '../domain/index.ts';
import type { SearchRequest } from '../ports/index.ts';
import { createSearchEngine, searchRowOf, type SearchRow } from './index.ts';
import { SEARCH_CASES } from './search.names.ts';

type Given = Partial<Omit<ItemSummary, 'kind'>> & { readonly name: string };

/** An item as the adapter gives it: a clean title and the raw name, but for a channel. */
function item(kind: CatalogueKind, given: string | Given): ItemSummary {
  const { name, year, ...rest } = typeof given === 'string' ? { name: given } : given;
  const titled = kind === 'live' ? { title: name } : itemTitleOf(name, year);
  return { kind, id: name, name, ...titled, categoryIds: ['1'], ...rest };
}

const EVERYTHING: Omit<SearchRequest, 'q'> = {
  kinds: ['live', 'movie', 'series'],
  excludeCategoryIds: {},
  includeAdultItems: true,
  limitPerKind: 50,
};

/** A search among items of one kind: the raw names found, best first. */
function among(kind: CatalogueKind, given: readonly (string | Given)[]) {
  const items = given.map((one) => item(kind, one));
  const search = createSearchEngine(items.map((one) => searchRowOf(kind, one)));
  return (q: string, asked: Partial<SearchRequest> = {}): string[] =>
    (search({ ...EVERYTHING, ...asked, q })[kind] ?? []).map(
      (at) => (items[at] as ItemSummary).name,
    );
}

describe('what a film is found by', () => {
  it('AC1: ignores case, accents and punctuation', () => {
    const find = among('movie', ['Mérédine', 'Quill-Snout', 'L’Été des Cœurs', 'Brass & Bone!']);
    expect(find('meredine')).toEqual(['Mérédine']);
    expect(find('MÉRÉDINE')).toEqual(['Mérédine']);
    expect(find('quill snout')).toEqual(['Quill-Snout']);
    expect(find("l'ete des coeurs")).toEqual(['L’Été des Cœurs']);
    expect(find('ete')).toEqual(['L’Été des Cœurs']);
    expect(find('brass, bone')).toEqual(['Brass & Bone!']);
  });

  it('AC1: ignores the tags of clean titles, in the name and in the query', () => {
    const find = among('movie', ['FR - Larkhollow (2019) 4K', 'Larkhollow VOSTFR', 'Frostgate']);
    expect(find('fr')).toEqual(['Frostgate']);
    expect(find('4k')).toEqual([]);
    expect(find('vostfr')).toEqual([]);
    expect(find('larkhollow 4k')).toHaveLength(2);
    expect(find('larkhollow vostfr')).toHaveLength(2);
  });

  it('AC2: each word typed may be the start of a title word, in any order', () => {
    const find = among('movie', ['Harbour Lantern', 'Harbour Moth']);
    expect(find('harb lan')).toEqual(['Harbour Lantern']);
    expect(find('lan har')).toEqual(['Harbour Lantern']);
    expect(find('harb')).toHaveLength(2);
    // Every word typed must be found, and only at the start of a word.
    expect(find('harbour teapot')).toEqual([]);
    expect(find('tern')).toEqual([]);
  });

  it('AC3: takes one typing mistake in each word of five letters or more', () => {
    const find = among('movie', ['Lanterns of Wick', 'Two Moths']);
    expect(find('lantrns')).toEqual(['Lanterns of Wick']);
    expect(find('lnaterns wick')).toEqual(['Lanterns of Wick']);
    expect(find('lanterns wikc')).toEqual([]);
  });

  it('is found by its year, with its title or alone', () => {
    const find = among('movie', [
      { name: 'Larkhollow (2019)' },
      { name: 'Larkhollow', year: 1998 },
      { name: 'Class of 2019', year: 2003 },
    ]);
    expect(find('larkhollow 2019')).toEqual(['Larkhollow (2019)']);
    expect(find('larkhollow (2019)')).toEqual(['Larkhollow (2019)']);
    expect(find('larkhollow 20')).toEqual(['Larkhollow (2019)']);
    // A title that says it comes before a film of that year.
    expect(find('2019')).toEqual(['Class of 2019', 'Larkhollow (2019)']);
    expect(find('٢٠١٩')).toEqual(['Class of 2019', 'Larkhollow (2019)']);
  });

  it('finds nothing for a query without a word', () => {
    const find = among('movie', ['Larkhollow']);
    expect(find('')).toEqual([]);
    expect(find('  - | …')).toEqual([]);
  });

  it('finds a title of one word that is also a tag', () => {
    expect(among('movie', ['EN | It | 2031'])('it')).toEqual(['EN | It | 2031']);
  });
});

describe('what a channel is found by', () => {
  const find = among('live', [
    'FR: Brivo Tena HD',
    'FR: Brivo Tena FHD',
    'AR: Nova Brivo',
    'Brivo 4K',
  ]);

  it('is found by the words of its raw name: they tell two copies apart', () => {
    expect(find('brivo tena hd')).toEqual(['FR: Brivo Tena HD']);
    expect(find('fr brivo')).toEqual(['FR: Brivo Tena HD', 'FR: Brivo Tena FHD']);
    expect(find('4k')).toEqual(['Brivo 4K']);
  });

  it('ranks by the name without them', () => {
    expect(find('brivo')).toEqual([
      'Brivo 4K',
      'FR: Brivo Tena HD',
      'FR: Brivo Tena FHD',
      'AR: Nova Brivo',
    ]);
    expect(among('live', ['Freya', 'FR: Brivo'])('fr')).toEqual(['Freya', 'FR: Brivo']);
  });
});

describe('the ranking (AC4)', () => {
  it('puts the exact title first, then its start, then a word of it, then near matches', () => {
    const find = among('movie', [
      { name: 'Lanterm', addedAt: 9 },
      { name: 'The Lantern', addedAt: 8 },
      { name: 'Lanterns', addedAt: 7 },
      { name: 'Lantern Bay', addedAt: 6 },
      { name: 'Lantern', addedAt: 1 },
    ]);
    expect(find('lantern')).toEqual([
      'Lantern',
      'Lanterns',
      'Lantern Bay',
      'The Lantern',
      'Lanterm',
    ]);
  });

  it('reads a query of several words as the start of a title only when it is', () => {
    const find = among('movie', [
      { name: 'Starry Warsum', addedAt: 9 },
      { name: 'Wars of the Star', addedAt: 8 },
      { name: 'Star Wardrobe', addedAt: 1 },
      { name: 'Star War', addedAt: 0 },
    ]);
    expect(find('star war')).toEqual([
      'Star War',
      'Star Wardrobe',
      'Starry Warsum',
      'Wars of the Star',
    ]);
  });

  it('gives ties to the most recently added, then to the order of the provider', () => {
    const find = among('movie', [
      { name: 'Moth One' },
      { name: 'Moth Two', addedAt: 1_000 },
      { name: 'Moth Three', addedAt: 3_000 },
      { name: 'Moth Four', addedAt: 1_000 },
    ]);
    expect(find('moth')).toEqual(['Moth Three', 'Moth Two', 'Moth Four', 'Moth One']);
  });

  it('reads the article ال as no part of a title', () => {
    const find = among('movie', [
      { name: 'سكان مدينة', addedAt: 9 },
      { name: 'المدينة القديمة', addedAt: 8 },
      { name: 'المدينة', addedAt: 1 },
    ]);
    expect(find('مدينة')).toEqual(['المدينة', 'المدينة القديمة', 'سكان مدينة']);
    // The article typed: the titles that have it, then the one that has not.
    expect(find('المدينة')).toEqual(['المدينة', 'المدينة القديمة', 'سكان مدينة']);
  });

  it('ranks as the words of the criterion say, on 2,000 made-up titles', () => {
    const LETTERS = ['ba', 'be', 'bi', 'ra', 're'];
    let seed = 38;
    const pick = (size: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * size);
    };
    const word = (): string =>
      Array.from({ length: 1 + pick(2) }, () => LETTERS[pick(LETTERS.length)]).join('');
    const title = (): string => Array.from({ length: 1 + pick(3) }, word).join(' ');
    const names = Array.from({ length: 2_000 }, title);
    const rankOf = (name: string, q: string): number => {
      if (name === q) return 0;
      if (name.startsWith(q)) return 1;
      const starts = (typed: string): boolean => name.split(' ').some((w) => w.startsWith(typed));
      return q.split(' ').every(starts) ? 2 : 3;
    };
    const rows = names.map((name) => searchRowOf('movie', item('movie', { name })));
    const search = createSearchEngine(rows);
    for (const q of Array.from({ length: 40 }, title)) {
      const found = search({ ...EVERYTHING, q, limitPerKind: 2_000 }).movie ?? [];
      // No typed word has five letters: a title is found when every word starts one of its words.
      const expected = names
        .map((name, at) => ({ at, rank: rankOf(name, q) }))
        .filter(({ rank }) => rank < 3)
        .sort((a, b) => a.rank - b.rank || a.at - b.at);
      expect(found, q).toEqual(expected.map(({ at }) => at));
    }
  });
});

describe('what a search leaves out', () => {
  const items = [
    item('live', { name: 'Moth News', categoryIds: ['1'] }),
    item('movie', { name: 'Moth', categoryIds: ['1'], addedAt: 5 }),
    item('movie', { name: 'Moth Two', categoryIds: ['1', '2'], addedAt: 4 }),
    item('movie', { name: 'Moth Three', categoryIds: [], addedAt: 3 }),
    item('movie', { name: 'Moth Four', categoryIds: ['3'], adult: true, addedAt: 2 }),
    item('series', { name: 'Moth Tales', categoryIds: ['1'] }),
  ];
  const search = createSearchEngine(
    items.map((one) => searchRowOf(one.kind as CatalogueKind, one)),
  );
  const find = (asked: Partial<SearchRequest>) => search({ ...EVERYTHING, q: 'moth', ...asked });

  it('answers each kind asked for, and only those, with positions among the rows', () => {
    expect(find({})).toEqual({ live: [0], movie: [1, 2, 3, 4], series: [5] });
    expect(find({ kinds: ['series'] })).toEqual({ series: [5] });
    expect(find({ kinds: ['live', 'series'], q: 'tales' })).toEqual({ live: [], series: [5] });
  });

  it('leaves out an item whose categories are all excluded, within its kind', () => {
    expect(find({ excludeCategoryIds: { movie: ['1'] } })).toEqual({
      live: [0],
      movie: [2, 3, 4],
      series: [5],
    });
    expect(find({ excludeCategoryIds: { movie: ['1', '2', '3'] } }).movie).toEqual([3]);
  });

  it('leaves out the items the panel marks as adult, unless asked', () => {
    expect(find({ includeAdultItems: false }).movie).toEqual([1, 2, 3]);
  });

  it('gives at most the limit of each kind, and counts only what it may show', () => {
    expect(find({ limitPerKind: 2 })).toEqual({ live: [0], movie: [1, 2], series: [5] });
    expect(find({ limitPerKind: 2, excludeCategoryIds: { movie: ['1'] } }).movie).toEqual([2, 3]);
    // Over the ranks together: the exact title, then one of the three that start with it.
    expect(find({ limitPerKind: 2, q: 'moth two' }).movie).toEqual([2]);
  });

  it('answers an empty catalogue', () => {
    expect(createSearchEngine([])({ ...EVERYTHING, q: 'moth' })).toEqual({
      live: [],
      movie: [],
      series: [],
    });
  });
});

describe('a prepared row', () => {
  it('is the title and the year of a film, the name and the tags of a channel', () => {
    const film = item('movie', { name: 'FR - Le Phare Gris (2019) 4K', addedAt: 7, adult: false });
    expect(searchRowOf('movie', film)).toEqual({
      kind: 'movie',
      titleWords: 'le phare gris',
      otherWords: '2019',
      categoryIds: ['1'],
      addedAt: 7,
      adult: false,
    });
    expect(searchRowOf('live', item('live', '|FR| Brivo Tena HD'))).toEqual({
      kind: 'live',
      titleWords: 'brivo tena',
      otherWords: 'fr hd',
      categoryIds: ['1'],
    });
    expect(searchRowOf('series', item('series', 'Moth'))).toMatchObject({ otherWords: '' });
  });

  it('comes back from a rows file as it was', () => {
    const rows = SEARCH_CASES.map(({ raw }) => searchRowOf('movie', item('movie', raw)));
    const reloaded = JSON.parse(JSON.stringify(rows)) as SearchRow[];
    expect(reloaded).toEqual(rows);
  });

  it('is not needed any more once the engine is made', () => {
    const rows = [searchRowOf('movie', item('movie', 'Moth'))];
    const search = createSearchEngine(rows);
    rows.length = 0;
    expect(search({ ...EVERYTHING, q: 'moth' }).movie).toEqual([0]);
  });
});

describe('Arabic and mixed-script names (AC5–AC9)', () => {
  const find = among(
    'movie',
    SEARCH_CASES.map(({ raw }) => raw),
  );

  it('has at least 50 of them, each once', () => {
    expect(new Set(SEARCH_CASES.map(({ raw }) => raw)).size).toBe(SEARCH_CASES.length);
    expect(SEARCH_CASES.length).toBeGreaterThanOrEqual(50);
  });

  it.each(SEARCH_CASES)('$raw', ({ raw, found, notFound = [] }) => {
    for (const q of found) expect(find(q), q).toContain(raw);
    for (const q of notFound) expect(find(q), q).not.toContain(raw);
  });
});
