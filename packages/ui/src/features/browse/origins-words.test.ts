// What the places and the rows of the rail by language and by year are called (UI-22; 05 §4.7.1's table of
// words), in both languages: among the others, by themselves, and on the wall.
import type { OriginEntry, OriginFilters, OriginPlace, OriginRow } from '@salon/core/app';
import { salonCategoryOf } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { PLACES, ROWS } from './origins.test-support.ts';
import { createOriginNames } from './origins-words.ts';
import type { BrowseKind } from './types.ts';

const inLanguage = async (deviceLanguage: string, kind: BrowseKind = 'movie') => {
  const i18n = await createI18n({ deviceLanguage });
  return { names: createOriginNames(i18n, kind), t: i18n.translator.get().t };
};

const entry = (place: OriginPlace, row: OriginRow): OriginEntry => {
  const category = salonCategoryOf(`movie/ar/${row.by === 'theme' ? row.theme : 'general'}`);
  return { id: 'movie/from/x', place, row, opens: { category } } as unknown as OriginEntry;
};

describe('the places', () => {
  it.each([
    [
      'en-GB',
      'movie',
      'All languages, Arabic, Egypt, Tunisia, Gulf (Khaliji), Syria and Lebanon, French, English, Turkish, Asia, India, Spanish, Other languages, Subtitled, Dubbed into Arabic, Language not said',
    ],
    [
      'fr-FR',
      'movie',
      'Toutes les langues, Arabe, Égypte, Tunisie, Golfe (khaliji), Syrie et Liban, Français, Anglais, Turc, Asie, Inde, Espagnol, Autres langues, Sous-titré, Doublés en arabe, Langue non indiquée',
    ],
  ] as const)('%s', async (language, kind, said) => {
    const { names, t } = await inLanguage(language, kind);
    expect(PLACES.map((place) => names.place(place, t)).join(', ')).toBe(said);
  });

  it('a country by itself is said with its language', async () => {
    const { names, t } = await inLanguage('fr-FR');
    expect(names.whole('ar/levant', t)).toBe('Arabe · Syrie et Liban');
  });
});

describe('the rows', () => {
  it.each([
    [
      'en-GB',
      'movie',
      'All years, Best rated, 2027, 2010–2019, Before 1950, Year not known, Ramadan',
    ],
    [
      'fr-FR',
      'movie',
      'Toutes les années, Les mieux notés, 2027, 2010–2019, Avant 1950, Année inconnue, Ramadan',
    ],
    [
      'fr-FR',
      'series',
      'Toutes les années, Les mieux notées, 2027, 2010–2019, Avant 1950, Année inconnue, Ramadan',
    ],
  ] as const)('%s, %s', async (language, kind, said) => {
    const { names, t } = await inLanguage(language, kind);
    const some = [0, 1, 2, 10, 17, 18, 19].map((at) => ROWS[at]);
    expect(some.flatMap((row) => (row ? names.row(entry('ar', row), t) : [])).join(', ')).toBe(
      said,
    );
  });

  it('by itself, without what says “all”', async () => {
    const { names, t } = await inLanguage('en-GB');
    const nineties: OriginRow = { by: 'years', from: 1990, to: 1999 };
    expect(names.entry(entry('ar', { by: 'all' }), t)).toBe('Arabic');
    expect(names.entry(entry('ar/egypt', nineties), t)).toBe('Arabic · Egypt · 1990–1999');
    expect(names.entry(entry('all', nineties), t)).toBe('1990–1999');
    expect(names.entry(entry('all', { by: 'all' }), t)).toBe('All languages');
    expect(names.entry(entry('all', { by: 'best' }), t)).toBe('Top 500');
  });
});

describe('the filters that are on', () => {
  const on = (
    genres: OriginFilters['genres'],
    ratingMin: OriginFilters['ratingMin'] = null,
    availableIn: OriginFilters['availableIn'] = null,
  ): OriginFilters => ({ genres, ratingMin, availableIn });

  it.each([
    ['en-GB', on(['comedy']), 'Comedy', 'Comedy', '1 filter'],
    ['en-GB', on(['comedy'], 7), 'Comedy +1', 'Comedy, rated 7+', '2 filters'],
    ['en-GB', on([], 8), 'Rated 8+', 'Rated 8+', '1 filter'],
    ['en-GB', on([], 7, 'fr'), '2 filters', 'Rated 7+, in French', '2 filters'],
    ['fr-FR', on(['comedy'], 7, 'ar'), 'Comédie +2', 'Comédie, note 7+, en arabe', '3 filtres'],
    ['fr-FR', on([], 7), 'Note 7+', 'Note 7+', '1 filtre'],
    ['fr-FR', on([], 7, 'ar'), '2 filtres', 'Note 7+, en arabe', '2 filtres'],
    ['fr-FR', on(['comedy', 'drama']), 'Comédie +1', 'Comédie, drame', '2 filtres'],
  ] as const)('%s, %o', async (language, filters, short, whole, count) => {
    const { names, t } = await inLanguage(language);
    expect(names.filters(filters, 'ar', t)).toEqual({ short, whole, count });
  });

  it.each([
    ['en-GB', 'All languages, Arabic, Egypt, Tunisia, Gulf, Syria, Lebanon'],
    ['fr-FR', 'Toutes les langues, Arabe, Égypte, Tunisie, Golfe, Syrie, Liban'],
  ])('%s: a country beside them is said without its language', async (language, said) => {
    const { names, t } = await inLanguage(language);
    expect(
      PLACES.slice(0, 6)
        .map((place) => names.beside(place, t))
        .join(', '),
    ).toBe(said);
  });
});
