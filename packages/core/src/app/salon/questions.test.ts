// What an index is asked for an entry (US-72 PR 6; ADR-0024 §6). What an account adds to it is in
// ./entry-titles.test.ts, by its answers.
import { describe, expect, it } from 'vitest';
import {
  SALON_GROUPS,
  salonCategory,
  salonCategoryOf,
  THEMES_OF,
  type SmartWhere,
} from '../../domain/index.ts';
import { SmartWhereSchema } from '../../schemas/smart.ts';
import * as v from 'valibot';
import { requestOf, whereOfEntry } from './questions.ts';
import { accountOf } from './salon.test-support.ts';

const ask = (id: string, folded: Parameters<typeof whereOfEntry>[2] = []): SmartWhere | null => {
  const category = salonCategoryOf(id);
  if (category === undefined) throw new Error(id);
  return whereOfEntry(category, 2026, folded);
};

describe('the filter of an entry', () => {
  it.each([
    ['movie/ar/action', { languages: ['ar', 'dub-ar'], genres: ['action', 'war', 'western'] }],
    ['series/sub/drama', { languages: ['sub'], genres: ['drama', 'romance', 'history'] }],
    ['movie/all/2025', { yearFrom: 2025, yearTo: 2025 }],
    ['movie/fr/2025', { languages: ['fr'], yearFrom: 2025, yearTo: 2025 }],
    // Two lists, not the same one twice: every title of the language, and those of three years.
    ['movie/fr/general', { languages: ['fr'] }],
    ['movie/fr/new', { languages: ['fr'], yearFrom: 2024 }],
    ['movie/ar/dubbed', { languages: ['dub-ar'] }],
    ['movie/unsaid/comedy', { genres: ['comedy'] }],
    // Only a name says these.
    ['movie/fr/uhd', null],
    ['movie/ar/platform', null],
    ['movie/fr/other', null],
    ['movie/other/action', null],
    ['movie/all/adult', null],
    ['live/ar/sport', null],
  ])('%s', (id, where) => {
    expect(ask(id)).toEqual(where);
  });

  it('“Others” asks for the genres of what stands in it', () => {
    expect(ask('movie/fr/other', ['sport', 'horror', 'music'])).toEqual({
      languages: ['fr'],
      genres: ['horror', 'music'],
    });
    expect(ask('movie/fr/other', ['sport'])).toBeNull();
  });

  it('is one that the companion takes, for every entry there can be', () => {
    const all = (['movie', 'series'] as const).flatMap((kind) =>
      SALON_GROUPS.flatMap((group) =>
        THEMES_OF[kind].flatMap(
          (theme) => whereOfEntry(salonCategory(kind, group, theme), 2026) ?? [],
        ),
      ),
    );
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((where) => !v.is(SmartWhereSchema, where))).toEqual([]);
  });
});

describe('the request', () => {
  it('isn’t made for more lists than the contract takes: they are read', () => {
    const category = salonCategory('movie', 'fr', 'action');
    const lists = Array.from({ length: 1_001 }, (_, at) => String(at));
    const choices = {
      ...{ libraryKey: 'lib' as never, loaded: true, showAdult: false },
      ...{ selection: null, overrides: { live: [], movie: [], series: [] } },
    };
    const library = { categories: [], choices, placed: [] };
    const question = { category, where: whereOfEntry(category, 2026) };
    expect(requestOf(question, { ...library, lists })).toBeNull();
    expect(requestOf(question, { ...library, lists: lists.slice(1) })?.alsoIn).toHaveLength(1_000);
  });

  /** The lists that it leaves out, by name. */
  const leftOut = (id: string, names: readonly string[], shows: { sub?: boolean } = {}) => {
    const { categories, shows: selection } = accountOf('movie', 1, { lists: names, shows });
    const category = salonCategoryOf(id);
    if (category === undefined) throw new Error(id);
    const request = requestOf(
      { category, where: whereOfEntry(category, 2026) },
      {
        categories: categories.map((one) => one.category),
        choices: {
          ...{ libraryKey: 'lib' as never, loaded: true, showAdult: false, selection },
          overrides: { live: [], movie: [], series: [] },
        },
        ...{ lists: [], placed: [] },
      },
    );
    return request?.excludeCategoryIds.map((one) => names[Number(one) - 1]);
  };

  it('leaves out the lists that say its language and stand elsewhere (OD-34)', () => {
    const names = ['AR | EXAMPLE', 'AR | مترجم', 'AR | أفلام أجنبية', 'AR | Turkish مدبلجة'];
    for (const id of ['movie/ar/general', 'movie/ar/new', 'movie/ar/action', 'movie/ar/2026']) {
      expect(leftOut(id, names), id).toEqual(['AR | مترجم', 'AR | أفلام أجنبية']);
    }
    expect(leftOut('movie/sub/general', names)).toEqual([]);
    expect(leftOut('movie/en/general', ['EN-AR | HOLLYWOOD'])).toEqual([]);
    expect(leftOut('movie/ar/general', ['EN-AR | HOLLYWOOD'])).toEqual(['EN-AR | HOLLYWOOD']);
    expect(leftOut('movie/all/2026', names)).toEqual([]);
    expect(leftOut('movie/unsaid/action', ['EXAMPLE+', 'Asian'])).toEqual(['Asian']);
  });

  it('keeps a subtitled list with its language while "Subtitled" is off: it stands there', () => {
    expect(leftOut('movie/ar/new', ['FR | VOSTFR', 'AR | مترجم'], { sub: false })).toEqual([]);
  });
});
