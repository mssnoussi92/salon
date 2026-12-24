// The server's half of the smart categories (US-64; core/app/smart/DESIGN.md §3 to §5): the numbers
// beside the matcher's rows, and the pass over them, have their tests here. How a file holds them, and
// what a build says of them (N1 to N8), is in index-file, index-format, module, rules and build. What
// PR 2 of DESIGN.md §12 adds to the routes is `it.todo`.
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
import { packRows, searchRowOf } from '@salon/core/search';
import { describe, expect, it } from 'vitest';
import { bitsOf, countFact, factOf, noFactCounts, packFacts, yearByte } from './facts.ts';
import { category } from './index.test-support.ts';
import { langTagsAmong } from './lang-tags.ts';
import { pickTitles } from './pick-titles.ts';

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

const langTagsOf = langTagsAmong([
  category('movie', '1', ['fr']),
  category('movie', '2', ['ar', 'dub-ar']),
  category('movie', '3'),
  category('series', '1', ['en']),
]);
const factFor = (item: Listed) => factOf(item, langTagsOf(item.kind, item));

function indexOf(titles: readonly Listed[]) {
  const packed = packRows(titles.map((item) => searchRowOf(item.kind, item)));
  const facts = packFacts(titles.map(factFor), packed.positions);
  /** The names on a page, with the total. */
  const pick = (
    where: SmartWhere,
    { offset = 0, limit = 100, hidden = [] as readonly string[] } = {},
  ) => {
    const shown = Uint8Array.from(packed.places, ({ categoryIds }) =>
      categoryIds.every((id) => hidden.includes(id)) ? 0 : 1,
    );
    const request = { kind: 'movie', where, offset, limit } as const;
    const { positions, total } = pickTitles(packed, facts, shown, request);
    return { names: positions.map((at) => titles[at]?.name), total };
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
      { rating: 6.9 },
    ]) {
      const one = title('One', more);
      countFact(counts, one, factFor(one));
    }
    expect(counts).toEqual({
      titles: 8,
      ...{ rating: 7, ratingNotBelieved: 2, rating7: 4, rating8: 2 },
      ...{ year: 2, genre: 2, genreUnknown: 1 },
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
    expect(pick({ languages: ['ar'] }, { hidden: ['2'] }).names).toEqual(['In two']);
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

describe('PR 2, POST /api/v1/index/<indexId>/titles (DESIGN.md §5)', () => {
  it.todo('P1 answers a page with its total and builtAt, language tags as a hit of the search has');
  it.todo('P2 stays under 50 KB: the last titles go, and the next page starts with them');
  it.todo('P3 the same category hidden gives the same titles as a search and a list (US-63)');
  it.todo('P4 adult titles only when asked for');
  it.todo(
    'P5 404 when there is no index or one without the facts (format 1), 400 for another shape, a filter’s name or value included',
  );
  it.todo('P6 the account’s host is `source.invalid` in what it answers');
  it.todo('P7 no filter, no title and no index ID in a log line');
  it.todo('P8 the benchmark: a page in under 100 ms on the container, the residents under 100 MB');
});
