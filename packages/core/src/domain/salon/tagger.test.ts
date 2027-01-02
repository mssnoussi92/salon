// What the data worker gives each category (US-72 PR 2a): the tags as CORE-18c's tagger, and what the
// name says, without a word of it. And the one version of both. Invented names only.
import { describe, expect, it } from 'vitest';
import { contentHash } from '../../data/content-hash.ts';
import { ADULT_KEYWORD_RULES } from '../adult/index.ts';
import { CATALOGUE_KINDS, type CatalogueKind, type Category } from '../catalogue.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { createCategoryTagger } from '../language/tagger.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { GENRE_RULES } from '../smart/genre-rules.ts';
import { NAMES, NAMES_AFTER_CORE_18C } from './names.test-support.ts';
import { readCategory } from './read.ts';
import { createCategoryReader } from './tagger.ts';
import { THEME_RULES } from './themes.ts';
import { CATEGORY_RULES_VERSION, THEME_RULES_VERSION } from './version.ts';

const listsOf = (names: readonly Pick<Category, 'kind' | 'name'>[]): readonly Category[] =>
  names.map(({ name, kind }, order) => ({
    kind,
    id: String(order),
    name,
    parentId: 'p',
    order,
    adult: false,
    langTags: [],
  }));
const LISTS = listsOf([
  ...NAMES,
  ...NAMES_AFTER_CORE_18C,
  ...['', '   ', '|||', '★☆★', '\uD83D', 'constructor', '__proto__'].map(
    (name) => ({ name, kind: 'movie' }) as const,
  ),
]);

describe('the categories as the data worker reads them', () => {
  it('have the language tags they had, and nothing else of theirs changes', async () => {
    const [tag, read] = await Promise.all([
      createCategoryTagger().load(),
      createCategoryReader().load(),
    ]);
    expect(read(LISTS).map((category) => ({ ...category, about: undefined }))).toEqual(tag(LISTS));
  });

  it('have no tag for a list that isn’t subtitled: the chip says what Salon’s group does', async () => {
    const read = await createCategoryReader().load();
    const names = ['FR | غير مترجم', 'أفلام أجنبية غير مترجمة', 'FR | غير مترجم XXX'];
    const lists = read(listsOf(names.map((name) => ({ kind: 'movie', name }))));
    expect(lists.map(({ langTags, about }) => [langTags, about?.groups])).toEqual([
      [['fr'], ['fr']],
      [[], ['unsaid']],
      [['fr'], ['fr']],
    ]);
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

/** Every word of the table, alone and beside words that change what it says. */
function namesOfTheTable(): readonly Pick<Category, 'kind' | 'name'>[] {
  const { themes, neutral, links, neutralBeside, platforms, countries } = THEME_RULES;
  const shared = [
    ...[...links, ...neutralBeside, ...Object.values(platforms).flat()],
    ...Object.values(countries).flatMap(({ codes, words }) => [...codes, ...words]),
  ];
  return CATALOGUE_KINDS.flatMap((kind) => {
    const own = Object.values(themes[kind]).flatMap(({ en, fr, ar }) => [...en, ...fr, ...ar]);
    return [...new Set([...own, ...neutral[kind], ...shared])].flatMap((word) =>
      [word, `${word} Example`, `Netflix | beIN | ${word} مترجم 2026`].map((name) => ({
        kind,
        name,
      })),
    );
  });
}

/**
 * A hash of what is stored for those names, by the version that is stored with it. **Never change the
 * line of a version that is on `main`: raise the version, and add a line.** One of the languages' own
 * versions needs a line too.
 */
const STORED_BY: Readonly<Record<number, string>> = {
  2002: '67956f5a7f5eb275',
  3003: '6e6a3dc5d3b3c6d2',
  // The words that version 4 of the languages reads anew aren't in the table: the same hash.
  4003: '6e6a3dc5d3b3c6d2',
  // `foreign`.
  4004: '3608ee8a2242d42d',
};

describe('the version of a stored list', () => {
  it('is raised when anything is read differently: else stored lists keep the old reading', async () => {
    const read = await createCategoryReader().load();
    const stored = read(listsOf(namesOfTheTable())).map(({ kind, name, langTags, about }) =>
      JSON.stringify([kind, name, langTags, about]),
    );
    expect(
      // Sorted: the order of the words in the table changes nothing.
      contentHash(stored.sort().join('\n')),
      'names are read differently: raise THEME_RULES_VERSION, and add its line to STORED_BY',
    ).toBe(STORED_BY[CATEGORY_RULES_VERSION]);
    // Some 4,000 names: 1 s, and 7 on a busy laptop.
  }, 30_000);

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
      // Version 3 added the words of a channel's name, which the reader doesn't read.
    }).toEqual({ adult: 1, genres: 1, marks: 3 });
  });
});
