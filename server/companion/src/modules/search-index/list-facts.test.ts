// What the names of its lists say of a title (US-72 PR 5; ADR-0024 §6): the genre and the year that a
// file gets when the title says none. Invented names, plain words put together (ADR-0001).
import {
  GENRE_IDS,
  THEME_IDS,
  THEME_RULES,
  THEMES_OF,
  type Category,
  type GenreId,
  type SmartKind,
} from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { yearByte } from './facts.ts';
import { category } from './index.test-support.ts';
import { listFactsAmong } from './list-facts.ts';

const list = (kind: SmartKind | 'live', name: string, id = '1'): Category => ({
  ...category(kind, id),
  name,
});
const genresFrom = (bits: number): GenreId[] => GENRE_IDS.filter((_, at) => (bits >> at) & 1);

/** What a title of all these lists gets. */
function saidBy(kind: SmartKind | 'live', ...names: string[]) {
  const lists = names.map((name, at) => list(kind, name, String(at)));
  const { genres, years } = listFactsAmong(lists)(kind, { categoryIds: lists.map(({ id }) => id) });
  return { genres: genresFrom(genres), year: years === 0 ? undefined : 1899 + years };
}

describe('the genre', () => {
  it.each<[SmartKind, string, GenreId[]]>([
    // A genre's own word, in the languages of the lists.
    ['movie', 'FR | ACTION', ['action']],
    ['movie', '|EN| HORROR', ['horror']],
    ['movie', 'أفلام كوميديا', ['comedy']],
    ['movie', 'EN | Drama, Romance', ['drama', 'romance']],
    ['movie', 'EN | Sci-Fi & Fantasy', ['fantasy', 'science-fiction']],
    // Of a theme that gathers several, the one that is said.
    ['movie', 'EN | War', ['war']],
    ['movie', 'FR | Animation', ['animation']],
    // A theme in words that no genre has: the genre that the theme is by itself.
    ['series', 'FR | COMÉDIES', ['comedy']],
    ['movie', 'FR | Polars', ['crime']],
    ['series', 'Cartoons', ['family']],
    ['series', 'Documentaries', ['documentary']],
    // Two themes: both.
    ['movie', 'FR | Action & Horreur', ['action', 'horror']],
    // Beside what says no genre.
    ['movie', 'FR | Action 4K 2026', ['action']],
    // No genre: a language alone, words that say when or how, unknown words, a theme of our own.
    ['movie', 'FR | FILMS', []],
    ['movie', 'EN | NEW RELEASES', []],
    ['movie', 'EN | Collections', []],
    ['movie', 'EXAMPLE+', []],
    ['movie', 'EN | Football', []],
    ['series', 'FR | Émissions', []],
    ['series', 'Egyptian Ramadan', []],
    // An adult list is read no further.
    ['movie', 'FR | ADULT ACTION 2026', []],
  ])('of a list of %s called %j: %j', (kind, name, genres) => {
    expect(saidBy(kind, name).genres).toEqual(genres);
  });

  it('is of all the lists that a title is in', () => {
    expect(saidBy('movie', 'FR | FILMS', 'FR | ACTION', 'EN | Comedies').genres).toEqual([
      ...['action', 'comedy'],
    ]);
  });

  it('is one that the theme’s own entry asks for, whatever version of the words is here', () => {
    for (const kind of ['movie', 'series'] as const) {
      for (const theme of THEMES_OF[kind]) {
        const rule = THEME_RULES.themes[kind][theme];
        for (const word of [...(rule?.en ?? []), ...(rule?.fr ?? []), ...(rule?.ar ?? [])]) {
          const { genres } = saidBy(kind, word);
          const asked: readonly GenreId[] = THEMES_OF[kind].flatMap(
            (id) => THEME_RULES.themes[kind][id]?.genres ?? [],
          );
          expect(asked, `${kind}, ${theme}, ${word}`).toEqual(expect.arrayContaining(genres));
        }
      }
    }
    // A theme that is a genre by its name, but for the children's, is found by it.
    expect(THEME_IDS.filter((id) => GENRE_IDS.some((genre) => genre === id))).toEqual([
      ...['action', 'comedy', 'drama', 'crime', 'horror', 'science-fiction', 'documentary'],
      'music',
    ]);
  });
});

describe('the year', () => {
  it('is that of a film’s list, when the name has one year', () => {
    expect(saidBy('movie', 'FR | FILMS 2026').year).toBe(2026);
    expect(saidBy('movie', 'EN | Action 2019 4K').year).toBe(2019);
  });

  it('is none when the name has two, or when two lists don’t agree', () => {
    expect(saidBy('movie', 'EN | NEW RELEASES 2025-2026').year).toBeUndefined();
    expect(saidBy('movie', 'FR | FILMS 2025', 'FR | FILMS 2026').year).toBeUndefined();
    expect(saidBy('movie', 'FR | FILMS 2026', 'EN | MOVIES 2026').year).toBe(2026);
    expect(saidBy('movie', 'FR | FILMS 2025-2026', 'FR | FILMS 2026').year).toBe(2026);
  });

  it('is none for a series: a list of 2026 has the new seasons of old ones', () => {
    expect(saidBy('series', 'FR | SERIES 2026').year).toBeUndefined();
  });
});

it('reads the start of a name alone, however long a broken panel makes it', () => {
  // Whole, this one takes the reader minutes.
  const name = `FR | ACTION ${'ab '.repeat(500_000)}2026`;
  expect(saidBy('movie', name)).toEqual({ genres: ['action'], year: undefined });
});

it('reads a category of its own kind alone, and no list of channels', () => {
  const factsOf = listFactsAmong([
    list('live', 'FR | COMEDY'),
    list('movie', 'FR | ACTION 2026'),
    list('series', 'FR | DRAMA'),
  ]);
  const inOne = { categoryIds: ['1'] };
  expect(factsOf('live', inOne)).toEqual({ years: 0, genres: 0 });
  expect(genresFrom(factsOf('movie', inOne).genres)).toEqual(['action']);
  expect(factsOf('movie', inOne).years).toBe(yearByte(2026));
  expect(genresFrom(factsOf('series', inOne).genres)).toEqual(['drama']);
  // In no list, or in one that the account's lists of categories don't have.
  expect(factsOf('movie', { categoryIds: [] })).toEqual({ years: 0, genres: 0 });
  expect(factsOf('movie', { categoryIds: ['99'] })).toEqual({ years: 0, genres: 0 });
});
