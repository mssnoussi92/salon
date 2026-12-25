// The setting of the smart categories, as a device and a backup file give it (US-64;
// core/app/smart/DESIGN.md §2, §8).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type * as v from 'valibot';
import { GENRE_IDS, type SmartCategories, type SmartFilter } from '../domain/index.ts';
import { parseWith, SMART_LIMITS, SmartCategoriesSchema, SmartFilterSchema } from './index.ts';

const reads = (filter: unknown): boolean => parseWith(SmartFilterSchema, filter).ok;
const own = (id: string, filter: object = { v: 1, kind: 'movie', ratingMin: 7 }): object => ({
  id: `own-${id}`,
  name: 'Evenings',
  filter,
});
const settingOf = (value: unknown): SmartCategories | undefined => {
  const read = parseWith(SmartCategoriesSchema, value);
  return read.ok ? read.value : undefined;
};

describe('SmartFilterSchema', () => {
  it('gives the domain’s type, neither more nor less', () => {
    expectTypeOf<v.InferOutput<typeof SmartFilterSchema>>().toExtend<SmartFilter>();
    expectTypeOf<SmartFilter>().toExtend<
      Omit<v.InferOutput<typeof SmartFilterSchema>, 'languages' | 'genres' | 'leaveOut'>
    >();
  });

  it('reads the three that the owner named (ideas-beyond-the-provider.md)', () => {
    const french = {
      v: 1,
      kind: 'movie',
      languages: ['fr'],
      ratingMin: 7,
      years: { last: 3 },
      leaveOut: ['FR | Concerts'],
    };
    expect(parseWith(SmartFilterSchema, french)).toEqual({ ok: true, value: french });
    expect(reads({ v: 1, kind: 'series', languages: ['dub-ar'] })).toBe(true);
    expect(reads({ v: 1, kind: 'movie', ratingMin: 8 })).toBe(true);
  });

  it('reads all the languages and all the genres at once', () => {
    const languages = ['fr', 'ar', 'en', 'sub', 'dub-ar'];
    expect(reads({ v: 1, kind: 'movie', languages, genres: [...GENRE_IDS] })).toBe(true);
  });

  it.each([
    ['a condition of a newer Salon: without it, it would be another filter', { quality: '4k' }],
    ['another version', { v: 2 }],
    ['channels', { kind: 'live' }],
    ['a rating between two whole ones', { ratingMin: 7.5 }],
    ['a rating that no title is believed to have', { ratingMin: 10 }],
    ['an empty list, which no title meets', { languages: [] }],
    ['more languages than there are', { languages: Array(6).fill('fr') }],
    ['more genres than there are', { genres: [...GENRE_IDS, 'war'] }],
    ['a language that is none', { languages: ['other'] }],
    ['a genre that nobody knows', { genres: ['talk'] }],
    ['years without an end', { years: {} }],
    ['years the wrong way round', { years: { from: 2020, to: 2010 } }],
    ['both kinds of years', { years: { last: 3, from: 2010 } }],
  ])('refuses %s', (_, wrong) => {
    expect(reads({ v: 1, kind: 'movie', ...wrong })).toBe(false);
  });
});

describe('SmartCategoriesSchema', () => {
  it('drops the one it can’t read, and keeps the others', () => {
    const value = {
      own: [own('a'), own('b', { v: 1, kind: 'movie', quality: '4k' }), 'nothing', own('c')],
      hidden: ['movies-top', 'movies-of-tomorrow'],
      home: ['own-b', 'own-c', 'series-top', 'own-a'],
    };
    const read = settingOf(value);
    expect(read?.own.map(({ id }) => id)).toEqual(['own-a', 'own-c']);
    expect(read?.hidden).toEqual(['movies-top']);
    expect(read?.home).toEqual(['own-c', 'series-top']);
  });

  it('knows a household that chose no row of Home from one that wants none', () => {
    expect(settingOf({ own: [], hidden: [] })).toEqual({ own: [], hidden: [] });
    expect(settingOf({ own: [], hidden: [], home: [] })).toEqual({ own: [], hidden: [], home: [] });
  });

  it('keeps each ID once, and 20 at most', () => {
    const many = Array.from({ length: 30 }, (_, n) => own(String(n)));
    const read = settingOf({ own: [own('0'), ...many], hidden: [] });
    expect(read?.own).toHaveLength(SMART_LIMITS.own);
    expect(new Set(read?.own.map(({ id }) => id)).size).toBe(SMART_LIMITS.own);
  });

  it('reads what the household chose about Salon’s own list (US-72)', () => {
    const value: SmartCategories = {
      own: [],
      hidden: ['series-top', 'live/ar/sport', 'movie/all/2026', 'movie/fr/2025', 'live/all/adult'],
      view: 'provider',
      languages: ['fr', 'ar', 'en'],
    };
    expect(settingOf(value)).toEqual(value);
  });

  it('leaves out of it what this build can’t read, and nothing else', () => {
    const nobody = { own: [], hidden: [] };
    expect(settingOf({ ...nobody, view: 'mosaic', languages: 'ar' })).toEqual(nobody);
    expect(settingOf({ ...nobody, languages: ['de'] })).toEqual(nobody);
    // Each language once, and none lost: its lists would have no place.
    expect(settingOf({ ...nobody, languages: ['en', 'de', 'en'] })?.languages).toEqual([
      'en',
      'fr',
      'ar',
    ]);
    const hidden = ['live/ar/sport', 'live/de/sport', 'movie/ar/plants', 'series/all/2026', 'a/b'];
    expect(settingOf({ own: [], hidden })?.hidden).toEqual(['live/ar/sport']);
  });

  it('refuses what isn’t the setting at all: the device keeps its own', () => {
    expect(settingOf('movies-top')).toBeUndefined();
    expect(settingOf({ own: 'a' })).toBeUndefined();
  });
});
