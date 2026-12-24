// The rules of smart categories (US-64; core/app/smart/DESIGN.md §2 to §4, §7; PRD US-64). Every
// category name is invented.
import { describe, expect, it } from 'vitest';
import type { Category } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import {
  categoriesLeftOut,
  GENRE_IDS,
  GENRE_RULES,
  genresOf,
  PRESET_IDS,
  presetsFor,
  ratingTenths,
  whereOf,
  type SmartFilter,
} from './index.ts';

const filter = (conditions: Partial<SmartFilter>): SmartFilter => ({
  v: 1,
  kind: 'movie',
  ...conditions,
});

describe('whereOf: what one index is asked', () => {
  it('fixes the last years: this one and those before it, with no end', () => {
    const lastThree = filter({ years: { last: 3 } });
    expect(whereOf(lastThree, 2026)).toEqual({ yearFrom: 2023 });
    // The same filter, a week later: 2023 has gone, and nothing else.
    expect(whereOf(lastThree, 2027)).toEqual({ yearFrom: 2024 });
    expect(whereOf(filter({ years: { last: 0 } }), 2026)).toEqual({ yearFrom: 2026 });
  });

  it('leaves a fixed range as it is, open at either end', () => {
    expect(whereOf(filter({ years: { from: 1990, to: 1999 } }), 2026)).toEqual({
      yearFrom: 1990,
      yearTo: 1999,
    });
    expect(whereOf(filter({ years: { to: 1979 } }), 2026)).toEqual({ yearTo: 1979 });
  });

  it('says no condition that the filter doesn’t, and never the names left out', () => {
    expect(whereOf(filter({ leaveOut: ['FR | Concerts'] }), 2026)).toEqual({});
    expect(
      whereOf(filter({ ratingMin: 7, languages: ['fr'], genres: ['comedy', 'family'] }), 2026),
    ).toEqual({ ratingMin: 7, languages: ['fr'], genres: ['comedy', 'family'] });
  });
});

describe('ratingTenths: which ratings a filter believes', () => {
  it.each([
    ['none', undefined, 0],
    ['a rating of nobody', 0, 0],
    ['one that rounds to nothing', 0.04, 0],
    ['the lowest', 0.1, 1],
    ['a plain one', 7.4, 74],
    ['one that a card shows as 7.0', 6.96, 70],
    ['the highest believed', 9.5, 95],
    ['one vote', 10, 0],
    ['nearly one vote', 9.6, 0],
  ])('%s', (_, rating, tenths) => {
    expect(ratingTenths(rating)).toBe(tenths);
  });
});

describe('genresOf: the genres that a provider’s text names', () => {
  it.each([
    ['Action, Drama', ['action', 'drama']],
    ['Drama / Action', ['action', 'drama']],
    ['Action & Adventure', ['action']],
    ['Sci-Fi & Fantasy', ['fantasy', 'science-fiction']],
    ['Science-Fiction, Mystère', ['science-fiction', 'thriller']],
    ['COMÉDIE', ['comedy']],
    ['Comedie | Familial', ['comedy', 'family']],
    ['Comédie musicale', ['music']],
    ['Drame et Romance', ['drama', 'romance']],
    ['Crime - Thriller', ['crime', 'thriller']],
    ['كوميديا، دراما', ['comedy', 'drama']],
    ['خيال علمي', ['science-fiction']],
    ['Talk, News', []],
    ['A Dramatic Affair', []],
    ['', []],
    [undefined, []],
  ])('%s', (text, genres) => {
    expect(genresOf(text)).toEqual(genres);
  });

  it('fit two bytes, a bit each', () => {
    expect(GENRE_IDS.length).toBeLessThanOrEqual(16);
  });

  it('are named by words that mean one genre only, and are found as they are written', () => {
    const words = GENRE_IDS.flatMap((id) => GENRE_RULES.words[id].map((word) => ({ id, word })));
    for (const { id, word } of words) expect([word, genresOf(word)]).toEqual([word, [id]]);
  });
});

describe('categoriesLeftOut: names in the filter, IDs in an account', () => {
  const category = (id: string, name: string, adult = false): Category => ({
    kind: 'movie',
    id,
    name,
    adult,
    order: Number(id),
    langTags: classifyCategory(name, 'movie', CONTENT_LANGUAGE_RULES).tags,
  });
  const categories = [
    category('1', 'FR | Concerts'),
    category('2', 'French Concerts'),
    category('3', 'EN | Concerts'),
    category('4', 'FR | Comedy'),
    category('5', '***'),
    category('6', '---'),
  ];

  it('leaves out the category of that name, and the same one as another account writes it', () => {
    expect(categoriesLeftOut(categories, ['FR | Concerts'])).toEqual(['1', '2']);
    expect(categoriesLeftOut(categories, ['English Concerts', 'FR | Comedy'])).toEqual(['3', '4']);
  });

  it('takes a name without a word of its own as it is written, and only there', () => {
    expect(categoriesLeftOut(categories, ['***'])).toEqual(['5']);
  });

  it('leaves out one that its provider marks as adult too', () => {
    const marked = [...categories, category('7', 'FR: Concerts', true)];
    expect(categoriesLeftOut(marked, ['FR | Concerts'])).toEqual(['1', '2', '7']);
  });

  it('leaves out nothing for a name that no category has, or for no name', () => {
    expect(categoriesLeftOut(categories, ['FR | Opera'])).toEqual([]);
    expect(categoriesLeftOut(categories)).toEqual([]);
    expect(categoriesLeftOut([], ['FR | Concerts'])).toEqual([]);
  });
});

describe('presetsFor: there without any setting', () => {
  const idsFor = (...household: Parameters<typeof presetsFor>): string[] =>
    presetsFor(...household).map(({ id }) => id);

  it('gives this household five: three for films and two for series', () => {
    expect(idsFor({ audio: ['fr', 'ar', 'en'], shown: ['fr', 'ar', 'en'] })).toEqual([
      'movies-top',
      'movies-recent-fr',
      'movies-dub-ar',
      'series-top',
      'series-dub-ar',
    ]);
  });

  it('takes the first language of the household that an account shows', () => {
    expect(idsFor({ audio: ['fr', 'ar', 'en'], shown: ['en'] })).toEqual([
      'movies-top',
      'movies-recent-en',
      'series-top',
    ]);
    expect(idsFor({ audio: ['ar', 'fr'], shown: ['fr', 'ar'] })[1]).toBe('movies-recent-ar');
  });

  it('keeps what needs no language when no account shows one of the three', () => {
    expect(idsFor({ audio: ['fr', 'ar', 'en'], shown: [] })).toEqual(['movies-top', 'series-top']);
  });

  it('never gives an ID twice, nor one that a stored setting couldn’t name', () => {
    for (const first of ['fr', 'ar', 'en'] as const) {
      const ids = idsFor({ audio: [first], shown: ['fr', 'ar', 'en'] });
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBeLessThanOrEqual(5);
      expect(PRESET_IDS).toEqual(expect.arrayContaining(ids));
    }
  });
});
