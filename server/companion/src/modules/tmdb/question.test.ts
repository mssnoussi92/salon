// What leaves the house about a title, and in which language it is looked for (CMP-06; US-73 AC2).
// Every title is invented.
import type { ItemSummary, LangTag, SmartKind } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import type { Listed } from '../search-index/fill-file.ts';
import { keyOf } from './cache.ts';
import { isNameAlone, questionsOf, type TmdbQuestion } from './question.ts';

const item = (title: string, extra: Partial<ItemSummary> = {}): ItemSummary => ({
  kind: 'movie',
  id: '7001',
  name: title,
  title,
  categoryIds: ['41'],
  ...extra,
});
const allAsked = (title: string, extra?: Partial<ItemSummary>, tags: readonly LangTag[] = []) =>
  questionsOf(item(title, extra), tags);
/** The first one. */
const asked = (...title: Parameters<typeof allAsked>) => allAsked(...title)[0];
const text = (title: string, year?: number) => {
  const by = asked(title, year === undefined ? {} : { year })?.by;
  return by !== undefined && 'text' in by ? by.text : undefined;
};
const languages = (title: string, tags: readonly LangTag[], name = title) => {
  const by = asked(title, { name, year: 2021 }, tags)?.by;
  return by !== undefined && 'text' in by ? by.languages : undefined;
};

describe('what is asked', () => {
  it('is the number, when the provider gives one, with the words and the year to compare', () => {
    expect(asked('Le Phare Gris', { year: 2021, tmdbId: 2_000_000_001 })).toEqual({
      kind: 'movie',
      words: 'le phare gris',
      year: 2021,
      by: { number: 2_000_000_001 },
    });
    expect(asked('Le Phare Gris', { tmdbId: 5 })).not.toHaveProperty('year');
  });

  it('is then the title, in case the number isn’t its own: as for a copy without a number (K5)', () => {
    const [byNumber, byName, ...others] = allAsked('Le Phare Gris', { year: 2021, tmdbId: 5 });
    expect(byNumber?.by).toEqual({ number: 5 });
    expect([byName]).toEqual(allAsked('Le Phare Gris', { year: 2021 }));
    expect(others).toEqual([]);
    // Without a year its name could be that of several films, and its lists say nothing here.
    expect(allAsked('Le Phare Gris', { tmdbId: 5 })).toHaveLength(1);
  });

  it('is the title and the year without a number, and nothing else of the item', () => {
    const film = { year: 2021, genre: 'Drama', image: 'http://images.example/7001.jpg' };
    expect(asked('Le Phare Gris', film, ['fr'])).toEqual({
      kind: 'movie',
      words: 'le phare gris',
      year: 2021,
      by: { text: 'Le Phare Gris', languages: ['fr-FR'] },
    });
  });

  it.each([
    ['L’Été des Parapluies Jaunes', 2014, 'L’Été des Parapluies Jaunes'],
    ['Larkhollow VOSTFR 2021', undefined, 'Larkhollow'],
    ['FR - Larkhollow (2021) 4K', undefined, 'Larkhollow'],
    ['Larkhollow : The Return', 2021, 'Larkhollow The Return'],
    ['FR-Le Notaire et la Mouette', 2017, 'le Notaire et la Mouette'],
    ['أسرار آل زعتر ٢٠٢٤', undefined, 'أسرار آل زعتر'],
    ['منارة الضباب [مترجم]', 2020, 'منارة الضباب'],
  ])('%s is looked for by its own words', (title, year, expected) => {
    expect(text(title, year)).toBe(expected);
  });

  it('keeps the title whole beside its words, when a word of it may be a code or a mark', () => {
    // Italian, in some lists; and a film's own first word.
    expect(asked('It: Larkhollow', { year: 2021 })).toMatchObject({
      words: 'larkhollow',
      alsoWords: 'it larkhollow',
    });
    expect(asked('Larkhollow', { year: 2021 })).not.toHaveProperty('alsoWords');
    expect(asked('Larkhollow 2021', { year: 2021 })).not.toHaveProperty('alsoWords');
    expect(asked('2021', { year: 2021 })).toMatchObject({ words: '2021' });
  });

  it('“backup” is a word of the title, never a mark to pass over', () => {
    const plan = asked('The Backup Larkhollow Plan', { year: 2021 });
    expect(plan).toMatchObject({ words: 'the backup larkhollow plan' });
    expect(plan).not.toHaveProperty('alsoWords');
    expect(text('The Backup Larkhollow Plan', 2021)).toBe('The Backup Larkhollow Plan');
  });

  it('is nothing without a year, without a word, or for what is no title', () => {
    expect(allAsked('Le Phare Gris')).toEqual([]);
    expect(allAsked('FHD', { year: 2021 })).toEqual([]);
    expect(allAsked('Phare '.repeat(60), { year: 2021 })).toEqual([]);
    expect(allAsked('Phare', { kind: 'live', tmdbId: 5 })).toEqual([]);
  });
});

describe('the name alone (K15)', () => {
  const listOf = (said: Partial<Listed['said']>): Listed => ({
    ...{ said: { groups: [], places: [], notIn: [], ...said }, years: 0 },
  });
  const french = listOf({ groups: ['fr'] });
  const all = (title: string, extra: Partial<ItemSummary> = {}, listed = french) =>
    questionsOf(item(title, extra), ['fr'], listed);

  it('is asked with what its lists say, which isn’t sent nor kept', () => {
    const [question, ...others] = all('Le Phare Gris');
    expect(others).toEqual([]);
    expect(question).toEqual({
      ...{ kind: 'movie', words: 'le phare gris', listed: french },
      by: { text: 'Le Phare Gris', languages: ['fr-FR'] },
    });
    const [other] = all('Le Phare Gris', {}, listOf({ notIn: ['ar'] }));
    expect(keyOf(other as TmdbQuestion)).toBe(keyOf(question as TmdbQuestion));
  });

  it('comes after a number, and never beside a year', () => {
    expect(all('Le Phare Gris', { tmdbId: 5 }).map(isNameAlone)).toEqual([false, true]);
    expect(all('Le Phare Gris', { tmdbId: 5, year: 2021 }).map(isNameAlone)).toEqual([
      ...[false, false],
    ]);
  });

  it('has to say enough, and so do its lists', () => {
    expect(all('Phare')).toEqual([]);
    expect(all('Le Phare 2')).toEqual([]);
    expect(all('Le Phare Gris', {}, listOf({}))).toEqual([]);
    expect(all('Le Phare Gris', {}, listOf({ notIn: ['ar'] }))).toHaveLength(1);
  });

  it('is one question for all the seasons of a series, and one for each part of a film', () => {
    const keys = (kind: SmartKind, ...titles: string[]) =>
      new Set(titles.flatMap((title) => all(title, { kind }).map(keyOf))).size;
    const seasons = ['منارة الضباب', 'مسلسل منارة الضباب الموسم الثاني', 'منارة الضباب 3'];
    expect(keys('series', ...seasons)).toBe(1);
    expect(keys('movie', ...['منارة الضباب', 'منارة الضباب ج2', 'منارة الضباب 2'])).toBe(2);
  });
});

it('with a year the words stay as they were, and what is searched is the bare name (K17)', () => {
  const show = { kind: 'series', year: 2021 } as const;
  const [question] = allAsked('مسلسل منارة الضباب الموسم الثاني', show);
  expect(question).toMatchObject({
    words: 'مسلسل مناره الضباب الموسم الثاني',
    by: { text: 'منارة الضباب' },
  });
  expect(asked('Larkhollow S02', show)).toMatchObject({
    ...{ words: 'larkhollow s02', by: { text: 'Larkhollow' } },
  });
});

describe('the language of a title', () => {
  it.each<[string, LangTag[], string[]]>([
    ['منارة الضباب', ['ar'], ['ar-SA']],
    // Its letters say more than its category.
    ['منارة الضباب', [], ['ar-SA']],
    ['منارة الضباب', ['fr'], ['ar-SA']],
    ['Le Phare Gris', ['fr'], ['fr-FR']],
    ['Le Phare Gris', ['fr', 'sub'], ['fr-FR']],
    ['The Grey Lighthouse', ['en'], ['en-US']],
    // Not known: English, then French.
    ['The Grey Lighthouse', [], ['en-US', 'fr-FR']],
    ['The Grey Lighthouse', ['fr', 'en'], ['en-US', 'fr-FR']],
    ['Manarat', ['ar'], ['en-US', 'fr-FR']],
    ['Der Graue Turm', ['other'], ['en-US', 'fr-FR']],
  ])('%s in a category of %j → %j', (title, tags, expected) => {
    expect(languages(title, tags)).toEqual(expected);
  });

  it('is the name’s own before the category’s', () => {
    expect(languages('Le Phare Gris', ['en'], 'FR - Le Phare Gris')).toEqual(['fr-FR']);
    expect(languages('Le Phare Gris', [], 'Le Phare Gris (VF)')).toEqual(['fr-FR']);
  });
});
