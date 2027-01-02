// The server's half of the smart categories (US-64; core/app/smart/DESIGN.md §3 to §5) and of Salon's
// own (US-72; ADR-0024 §6): the numbers beside the matcher's rows, and the pass over them, have their
// tests here. How a file holds them, and what a build says of them (N1 to N9), is in index-file,
// index-format, module, rules, build and list-facts. The route (P1 to P8, C1 to C7) is in titles,
// module and the benchmark.
import {
  cleanTitle,
  GENRE_IDS,
  genresOf,
  itemTitleOf,
  LANG_TAGS,
  type CatalogueKind,
  type ItemSummary,
  type SmartWhere,
} from '@salon/core/domain';
import type { TitlesRequest } from '@salon/core/ports';
import { packRows, searchRowOf } from '@salon/core/search';
import { describe, expect, it } from 'vitest';
import {
  bitsOf,
  countFact,
  factOf,
  filledFrom,
  noFactCounts,
  packFacts,
  yearByte,
} from './facts.ts';
import { category } from './index.test-support.ts';
import { langTagsAmong } from './lang-tags.ts';
import { pickTitles } from './pick-titles.ts';
import { railByNames } from './title-origins.ts';

let lastId = 0;
type Listed = ItemSummary & { readonly kind: CatalogueKind };
/** A title of a list, with its clean title, as the source gives it. */
function title(name: string, o: Partial<Listed> = {}): Listed {
  const { kind = 'movie', year, categoryIds = ['1'], ...rest } = o;
  return {
    kind,
    id: String(++lastId),
    name,
    ...itemTitleOf(name, year),
    categoryIds,
    ...rest,
  };
}

const CATEGORIES = [
  category('movie', '1', ['fr']),
  category('movie', '2', ['ar', 'dub-ar']),
  category('movie', '3'),
  category('series', '1', ['en']),
];
const langTagsOf = langTagsAmong(CATEGORIES);
const factFor = (item: Listed) => factOf(item, langTagsOf(item.kind, item));

function indexOf(titles: readonly Listed[]) {
  const packed = packRows(titles.map((item) => searchRowOf(item.kind, item)));
  const facts = packFacts(titles.map(factFor), packed.positions);
  /** The names on a page, with the total, and the genres when they are counted. */
  const pick = (where: SmartWhere | null, more: Partial<TitlesRequest> = {}) => {
    const rail = () => railByNames(CATEGORIES, packed, facts);
    const { positions, ...counted } = pickTitles(
      packed,
      { facts, rail },
      {
        ...{ kind: 'movie', where, offset: 0, limit: 100 },
        ...{ excludeCategoryIds: [], includeAdultItems: false, ...more },
      },
    );
    return { names: positions.map((at) => titles[at]?.name), ...counted };
  };
  return { packed, facts, pick };
}

describe('factOf: 5 bytes a title', () => {
  it('has the year in one byte, from 1900 to past the last that a source gives', () => {
    expect([undefined, 1900, 2026, 2100].map(yearByte)).toEqual([0, 1, 127, 201]);
  });

  it('has the languages of a hit of the search: the categories’, and the name’s own', () => {
    const name = 'Larkhollow (2025) VOSTFR';
    expect(cleanTitle(name).langTags).toEqual(['sub']);
    const { languages } = factFor(title(name, { categoryIds: ['1', '2'] }));
    expect(languages).toBe(bitsOf(LANG_TAGS, ['fr', 'ar', 'sub', 'dub-ar']));
    // A channel's title keeps its codes: it says none of its own, marks or not.
    const channel = title('🔴 FR - Larkhollow News', {
      kind: 'live',
      title: 'FR - Larkhollow News',
    });
    expect(factFor(channel).languages).toBe(0);
    // An ID is a category's of its kind alone.
    const { languages: ofSeries } = factFor(title('Moths', { kind: 'series' }));
    expect(ofSeries).toBe(bitsOf(LANG_TAGS, ['en']));
  });

  it('has the genres that the list gives, and none for a list that gives none', () => {
    const genre = 'Comedy, Family';
    expect(factFor(title('One', { genre })).genres).toBe(bitsOf(GENRE_IDS, genresOf(genre)));
    expect(factFor(title('One')).genres).toBe(0);
    // A text that no list of genres has is read from its start, and not as a million of them.
    const long = `Comedy${','.repeat(1_000_000)}Drama`;
    expect(factFor(title('One', { genre: long })).genres).toBe(bitsOf(GENRE_IDS, ['comedy']));
  });

  it('stands in the matcher’s order, whatever order the titles came in', () => {
    const { facts } = indexOf([
      title('Old', { addedAt: 1, year: 2001 }),
      title('A channel', { kind: 'live', addedAt: 9 }),
      title('New', { addedAt: 5, year: 2025 }),
    ]);
    expect([...facts.years]).toEqual([0, yearByte(2025), yearByte(2001)]);
  });
});

describe('N8 countFact: what a kind’s titles say of themselves, in numbers', () => {
  it('counts a title for each thing it says, and nothing twice', () => {
    const counts = noFactCounts();
    for (const more of [
      {},
      { rating: 10 },
      { rating: 9.6, year: 2020 },
      { rating: 9.5, year: 1899 + 1 },
      { rating: 8, genre: 'Comedy, Drama' },
      { rating: 7.9, genre: 'Talk' },
      { rating: 7, genre: 'Talk, Western' },
      { rating: 6.9, tmdbId: 2_000_000_001 },
    ]) {
      const one = title('One', more);
      const own = factFor(one);
      countFact(counts, one, { own, kept: own });
    }
    expect(counts).toEqual({
      titles: 8,
      ...{ rating: 7, ratingNotBelieved: 2, rating7: 4, rating8: 2 },
      ...{ year: 2, genre: 2, genreUnknown: 1, yearOfList: 0, genreOfList: 0, tmdbId: 1 },
    });
  });

  it('counts apart what only the names of its lists say', () => {
    const counts = noFactCounts();
    const comedy = { genres: bitsOf(GENRE_IDS, ['comedy']) };
    for (const [more, list] of [
      [{}, comedy],
      [{ genre: 'Talk' }, { ...comedy, years: yearByte(2026) }],
      [
        { genre: 'Drama', year: 2020 },
        { ...comedy, years: yearByte(2026) },
      ],
    ] as const) {
      const one = title('One', more);
      const own = factFor(one);
      countFact(counts, one, { own, kept: filledFrom(own, list) });
    }
    expect(counts).toMatchObject({
      ...{ titles: 3, year: 1, genre: 1, genreUnknown: 1, yearOfList: 1, genreOfList: 2 },
    });
  });
});

describe('pickTitles: one pass, newest first', () => {
  const titles = [
    title('Third', { addedAt: 3, rating: 7, year: 2023 }),
    title('First', { addedAt: 9, rating: 8.2, year: 2026 }),
    title('A 10 of nobody', { addedAt: 8, rating: 10, year: 2025 }),
    title('No year', { addedAt: 7, rating: 7.5 }),
    title('No rating', { addedAt: 6, year: 2024 }),
    title('Arabic', { addedAt: 5, rating: 9, year: 1994, categoryIds: ['2'], genre: 'Drama' }),
    title('In two', { addedAt: 4, rating: 6.9, year: 2022, categoryIds: ['1', '2'] }),
    title('A series', { kind: 'series', addedAt: 10, rating: 9, year: 2026 }),
    title('A channel', { kind: 'live', addedAt: 11 }),
  ];
  const { pick } = indexOf(titles);

  it('gives every title of the kind when nothing is asked, the newest first', () => {
    expect(pick({})).toEqual({
      names: ['First', 'A 10 of nobody', 'No year', 'No rating', 'Arabic', 'In two', 'Third'],
      total: 7,
    });
  });

  it.each<[string, SmartWhere, readonly string[]]>([
    [
      'a rating: not one that isn’t there, or isn’t believed',
      { ratingMin: 7 },
      ['First', 'No year', 'Arabic', 'Third'],
    ],
    [
      'years: not a title without one',
      { yearFrom: 2023 },
      ['First', 'A 10 of nobody', 'No rating', 'Third'],
    ],
    ['an end alone', { yearTo: 2000 }, ['Arabic']],
    ['one of several languages', { languages: ['ar', 'en'] }, ['Arabic', 'In two']],
    ['a genre', { genres: ['drama', 'war'] }, ['Arabic']],
    ['all of it together', { ratingMin: 7, yearFrom: 2023, languages: ['fr'] }, ['First', 'Third']],
    ['what nothing has', { ratingMin: 9, languages: ['en'] }, []],
  ])('%s', (_, where, names) => {
    expect(pick(where)).toEqual({ names, total: names.length });
  });

  it('gives a page, and the total of them all', () => {
    expect(pick({ ratingMin: 7 }, { offset: 1, limit: 2 })).toEqual({
      names: ['No year', 'Arabic'],
      total: 4,
    });
    expect(pick({ ratingMin: 7 }, { offset: 4 })).toEqual({ names: [], total: 4 });
  });

  it('leaves out a hidden category, not a title that a shown one has too (US-63)', () => {
    expect(pick({ languages: ['ar'] }, { excludeCategoryIds: ['2'] }).names).toEqual(['In two']);
  });

  it('finds what a plain filter finds, page after page, in a longer list', () => {
    const many = Array.from({ length: 1_000 }, (_, n) =>
      title(`Film ${String(n)}`, {
        addedAt: (n * 7_919) % 1_009,
        rating: ((n * 37) % 101) / 10,
        ...(n % 9 === 0 ? {} : { year: 1960 + ((n * 13) % 67) }),
        categoryIds: [String(1 + (n % 3))],
      }),
    );
    const { pick: pickMany } = indexOf(many);
    const expected = many
      .filter(({ rating = 0, year = 0, categoryIds: [id = ''] }) => {
        const isRated = rating >= 6 && rating <= 9.5;
        return isRated && year >= 1990 && year <= 2010 && id === '1';
      })
      .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
      .map(({ name }) => name);
    expect(expected.length).toBeGreaterThan(20);
    const where: SmartWhere = { ratingMin: 6, yearFrom: 1990, yearTo: 2010, languages: ['fr'] };
    const got: (string | undefined)[] = [];
    for (let offset = 0; offset < expected.length; offset += 7) {
      const { names, total } = pickMany(where, { offset, limit: 7 });
      expect(total).toBe(expected.length);
      got.push(...names);
    }
    expect(got).toEqual(expected);
  });
});

describe('filledFrom: a fact from elsewhere', () => {
  const none = { ratings: 0, years: 0, languages: 0b1, genres: 0 };

  it('fills what the title doesn’t say, and changes nothing that it does', () => {
    const given = { ratings: 80, years: 127, genres: 0b100 };
    expect(filledFrom(none, given)).toEqual({ ...none, ...given });
    const full = { ratings: 65, years: 120, languages: 0b10, genres: 0b1 };
    expect(filledFrom(full, given)).toEqual(full);
    expect(filledFrom({ ...full, years: 0 }, given)).toEqual({ ...full, years: 127 });
    expect(filledFrom(none, {})).toEqual(none);
  });
});

describe('pickTitles for Salon’s own categories (US-72)', () => {
  // Category 1 says French, 2 Arabic and dubbed, 3 nothing.
  const { pick } = indexOf([
    title('In the list', { addedAt: 9, categoryIds: ['3'] }),
    title('FR - Marked, in the list', { addedAt: 8, categoryIds: ['3'] }),
    title('A French action film', { addedAt: 7, genre: 'Action' }),
    title('A French drama', { addedAt: 6, genre: 'Drama, War', year: 2026 }),
    title('In both', { addedAt: 5, categoryIds: ['1', '3'], genre: 'Action' }),
    title('Nothing said', { addedAt: 4, categoryIds: ['4'], genre: 'Action' }),
    title('AR - Marked', { addedAt: 3, categoryIds: ['4'], genre: 'Action' }),
    title('Adult, in the list', { addedAt: 2, categoryIds: ['3'], genre: 'Action', adult: true }),
    title('A series', { kind: 'series', addedAt: 10, categoryIds: ['3'], genre: 'Action' }),
  ]);
  const action: SmartWhere = { genres: ['action'] };
  const frenchAction: SmartWhere = { ...action, languages: ['fr'] };

  it('gives the lists alone when there is no filter, whatever their titles say', () => {
    expect(pick(null, { alsoIn: ['3'] })).toEqual({
      names: ['In the list', 'FR - Marked, in the list', 'In both'],
      total: 3,
    });
    // Two lists of a name, and one that this index doesn't have.
    expect(pick(null, { alsoIn: ['4', '3', '99'] }).total).toBe(5);
  });

  it('gives an empty page when nothing can be, and not the whole catalogue', () => {
    expect(pick(null)).toEqual({ names: [], total: 0 });
    expect(pick(null, { alsoIn: [] })).toEqual({ names: [], total: 0 });
    expect(pick(null, { unsaid: true, countGenres: true })).toEqual({
      ...{ names: [], total: 0, genres: {} },
    });
    expect(pick({ languages: ['fr'] }, { unsaid: true }).total).toBe(0);
  });

  it('gives the titles of the filter and those of the lists, each once, the newest first', () => {
    expect(pick(frenchAction, { alsoIn: ['3'] }).names).toEqual([
      ...['In the list', 'FR - Marked, in the list', 'A French action film', 'In both'],
    ]);
  });

  it('gives nothing through a hidden list, also when it is asked for by its name', () => {
    // "In both" is shown by its other list, so the filter may still find it, and only the filter.
    expect(pick(null, { alsoIn: ['3'], excludeCategoryIds: ['3'] }).names).toEqual([]);
    expect(pick(frenchAction, { alsoIn: ['3'], excludeCategoryIds: ['3'] }).names).toEqual([
      'A French action film',
      'In both',
    ]);
  });

  it('gives a title marked adult only when that is asked, by the filter and by its list', () => {
    const all = { alsoIn: ['3'], includeAdultItems: true };
    expect(pick(null, all).names).toContain('Adult, in the list');
    expect(pick(action, { includeAdultItems: true }).names).toContain('Adult, in the list');
    for (const where of [null, action, {}]) {
      expect(pick(where, { alsoIn: ['3'] }).names).not.toContain('Adult, in the list');
    }
  });

  it('`alsoMarkedAdult`: the titles marked adult one by one, in whatever list', () => {
    const adult = { alsoMarkedAdult: true, includeAdultItems: true } as const;
    expect(pick(null, adult).names).toEqual(['Adult, in the list']);
    // Beside the adult lists, whose titles may be marked or not.
    expect(pick(null, { ...adult, alsoIn: ['4'] }).names).toEqual([
      ...['Nothing said', 'AR - Marked', 'Adult, in the list'],
    ]);
    // What the household hides goes first: the list it is in, and adult titles as a whole.
    expect(pick(null, { ...adult, excludeCategoryIds: ['3'] }).names).toEqual([]);
    expect(pick(null, { ...adult, includeAdultItems: false }).names).toEqual([]);
    // It is no way for a title of another kind.
    expect(pick(null, { ...adult, kind: 'series' }).names).toEqual([]);
  });

  it('`unsaid`: of the filter, the titles that neither a list nor a mark gives a language', () => {
    expect(pick(action, { unsaid: true }).names).toEqual(['Nothing said']);
  });

  it('`unsaid` takes nothing from the lists: a marked title stays with its own', () => {
    expect(pick(action, { unsaid: true, alsoIn: ['3'] }).names).toEqual([
      ...['In the list', 'FR - Marked, in the list', 'In both', 'Nothing said'],
    ]);
  });

  it('counts the genres of all its titles, whatever the page', () => {
    const genres = { action: 1, drama: 1, war: 1 };
    const asked = { alsoIn: ['3'], countGenres: true };
    expect(pick({ yearFrom: 2026 }, asked)).toMatchObject({ total: 4, genres });
    expect(pick({ yearFrom: 2026 }, { ...asked, offset: 3, limit: 1 })).toEqual({
      ...{ names: ['In both'], total: 4, genres },
    });
    expect(pick({ yearFrom: 2026 }, { ...asked, countGenres: false })).not.toHaveProperty('genres');
  });

  it('counts the first genre and the last', () => {
    const { pick: pickOne } = indexOf([title('One', { genre: 'Action, Western' })]);
    expect(pickOne({}, { countGenres: true }).genres).toEqual({ action: 1, western: 1 });
  });
});
