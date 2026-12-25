// What the data worker gives each category (US-72 PR 2a): the tags as CORE-18c's tagger, and what the
// name says, without a word of it. And the one version of both. Invented names only.
import { describe, expect, it } from 'vitest';
import { ADULT_KEYWORD_RULES } from '../adult/index.ts';
import type { CatalogueKind, Category } from '../catalogue.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { createCategoryTagger } from '../language/tagger.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { GENRE_RULES } from '../smart/genre-rules.ts';
import { NAMES, NAMES_AFTER_CORE_18C } from './names.test-support.ts';
import { readCategory } from './read.ts';
import { createCategoryReader } from './tagger.ts';
import { THEME_RULES } from './themes.ts';
import { CATEGORY_RULES_VERSION, THEME_RULES_VERSION } from './version.ts';

const LISTS: readonly Category[] = [
  ...NAMES,
  ...NAMES_AFTER_CORE_18C,
  ...['', '   ', '|||', '★☆★', '\uD83D', 'constructor', '__proto__'].map(
    (name) => ({ name, kind: 'movie' }) as const,
  ),
].map(({ name, kind }, order) => ({
  kind,
  id: String(order),
  name,
  parentId: 'p',
  order,
  adult: false,
  langTags: [],
}));

describe('the categories as the data worker reads them', () => {
  it('have the language tags they had, and nothing else of theirs changes', async () => {
    const [tag, read] = await Promise.all([
      createCategoryTagger().load(),
      createCategoryReader().load(),
    ]);
    expect(read(LISTS).map((category) => ({ ...category, about: undefined }))).toEqual(tag(LISTS));
  });

  it('say all that the reader reads, but the words', async () => {
    const read = await createCategoryReader().load();
    for (const { name, kind, about } of read(LISTS)) {
      const { matched, unread, ...said } = readCategory(name, kind);
      expect({ ...about, matched, unread }, name).toEqual({ ...said, matched, unread });
      expect(Object.keys(about ?? {}).sort(), name).toEqual(Object.keys(said).sort());
    }
  });

  it('are read again whole: what an older version read goes', async () => {
    const read = await createCategoryReader().load();
    const old = { groups: ['fr'], themes: ['news'], years: [1999], countries: ['eg'] } as const;
    expect(read(LISTS.map((category) => ({ ...category, langTags: ['fr'], about: old })))).toEqual(
      read(LISTS),
    );
  });

  it('are read once for all the accounts that have them, each kind on its own', async () => {
    const read = await createCategoryReader().load();
    const one = (kind: CatalogueKind, id: string): Category => ({
      kind,
      id,
      name: 'Films',
      order: 0,
      adult: false,
      langTags: [],
    });
    const [first, films] = read([one('live', '1'), one('movie', '1')]);
    const [again] = read([one('live', '2')]);
    expect(first?.about?.themes).toEqual(['cinema']);
    expect(films?.about?.themes).toEqual(['general']);
    expect(again).toEqual({ ...first, id: '2' });
    expect(again?.about).toBe(first?.about);
  });
});

describe('the version of a stored list', () => {
  it('is both: the languages in the thousands, the themes in the rest', () => {
    expect(createCategoryReader().version).toBe(CATEGORY_RULES_VERSION);
    expect(Math.floor(CATEGORY_RULES_VERSION / 1000)).toBe(CONTENT_LANGUAGE_RULES.dataVersion);
    expect(CATEGORY_RULES_VERSION % 1000).toBe(THEME_RULES.dataVersion);
    expect(THEME_RULES_VERSION).toBeLessThan(1000);
  });

  it('is raised with the rules that the reader borrows', () => {
    // One of these has changed? Then names read differently: raise THEME_RULES_VERSION, and write the
    // new number here.
    expect({
      adult: ADULT_KEYWORD_RULES.dataVersion,
      genres: GENRE_RULES.dataVersion,
      marks: MATCH_RULES.dataVersion,
    }).toEqual({ adult: 1, genres: 1, marks: 2 });
  });
});
