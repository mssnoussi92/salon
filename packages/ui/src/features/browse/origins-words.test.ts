// What the places and the rows of the rail by language and by year are called (UI-22; 05 §4.7.1's table of
// words), in both languages: among the others, by themselves, and on the wall.
import type { OriginEntry, OriginPlace, OriginRow } from '@salon/core/app';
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
