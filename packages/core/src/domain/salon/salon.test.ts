// Salon's categories in the domain (US-72; ADR-0024 §2 to §4, §8; PRD US-72 AC4, AC13): what the data
// must keep, the reader over names.test-support.ts (N), and the count (M). Every name is invented. What
// the tool prints and writes, M2 with it, is in tools/measure-categories.test.ts.
import { describe, expect, it } from 'vitest';
import { CATALOGUE_KINDS, type CatalogueKind } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { GENRE_IDS, GENRE_RULES, PRESET_IDS } from '../smart/index.ts';
import { foldWords } from '../text/normalise.ts';
import {
  COUNTRY_IDS,
  DEFAULT_SALON_CHOICES,
  FOLDS_FIRST,
  MAX_ENTRIES_PER_LANGUAGE,
  measureReading,
  PRESETS_NOW,
  readCategory,
  SALON_GROUPS,
  THEME_IDS,
  THEME_RULES,
  THEMES_OF,
  unreadIn,
  type MeasuredList,
  type ThemeId,
  type ThemeRule,
} from './index.ts';
import { NAMES, NAMES_AFTER_CORE_18C, type NameCase } from './names.test-support.ts';

const folded = (phrase: string): string => foldWords(phrase).join(' ');
const rulesOf = (kind: CatalogueKind) =>
  Object.entries(THEME_RULES.themes[kind]) as [ThemeId, ThemeRule][];
/** A theme's own words, then those of its genres. */
const ownWords = (rule: ThemeRule) => [...rule.en, ...rule.fr, ...rule.ar].map(folded);
const genreWords = (rule: ThemeRule) =>
  (rule.genres ?? []).flatMap((genre) => GENRE_RULES.words[genre].map(folded));

/** They come from elsewhere than a word: what is left over, a mark, a date, an index's ratings. */
const WITHOUT_WORDS: readonly ThemeId[] = ['other', 'dubbed', 'top'];
/** `general` has words on Live TV only ("Entertainment"): elsewhere it is a language alone. */
const isReadByWords = (kind: CatalogueKind, id: ThemeId): boolean =>
  !WITHOUT_WORDS.includes(id) && (id !== 'general' || kind === 'live');

describe.each(CATALOGUE_KINDS)('the themes of %s', (kind) => {
  it('have an order each, `other` last, and words when a word can say them', () => {
    const order = THEMES_OF[kind];
    expect(new Set(order).size).toBe(order.length);
    expect(order[order.length - 1]).toBe('other');
    // Of every language together, so in no language's order.
    for (const apart of ['top', 'adult']) expect(order).not.toContain(apart);
    expect(
      rulesOf(kind)
        .map(([id]) => id)
        .sort(),
    ).toEqual(order.filter((id) => isReadByWords(kind, id)).sort());
  });

  it('read a word as one theme, or as nothing: never as two', () => {
    const said = [
      // Two forms of a genre may fold into one word: once a genre is enough.
      ...rulesOf(kind).flatMap(([, rule]) => [...ownWords(rule), ...new Set(genreWords(rule))]),
      ...THEME_RULES.neutral[kind].map(folded),
    ];
    expect(said.filter((word, at) => said.indexOf(word) !== at)).toEqual([]);
    expect(said).not.toContain('');
  });

  it('give every genre one theme', () => {
    const genres = rulesOf(kind).flatMap(([, rule]) => rule.genres ?? []);
    expect([...genres].sort()).toEqual([...GENRE_IDS].sort());
  });
});

describe('the words', () => {
  it('are there in the three languages, but for a mark that is written in one way', () => {
    const missing = CATALOGUE_KINDS.flatMap((kind) =>
      rulesOf(kind).flatMap(([id, rule]) =>
        (['en', 'fr', 'ar'] as const)
          // The genres' words are in the three languages (GENRE_RULES).
          .filter((language) => rule[language].length === 0 && rule.genres === undefined)
          .map((language) => `${kind}/${id}/${language}`),
      ),
    );
    expect(missing).toEqual(['movie/uhd/fr', 'movie/uhd/ar']);
  });

  it('know every Arab country that the language rules know', () => {
    const { prefixes, categories } = CONTENT_LANGUAGE_RULES;
    // A line is `codes; names; words` (`CategoryNameRules.places`).
    const said = (categories.places.ar ?? [])
      .flatMap((line) => line.split(';').slice(1).join(',').split(','))
      .map((text) => text.trim())
      .filter((text) => text !== '');
    const known = Object.values(THEME_RULES.countries);
    const codes = known.flatMap((country) => country.codes);
    const names = known.flatMap((country) => country.words).map(folded);
    const language = ['AR', 'ARA', 'ARB'];
    expect((prefixes.ar ?? []).filter((code) => !codes.includes(code))).toEqual(language);
    expect(said.filter((word) => !names.includes(folded(word)))).toEqual([
      ...['Arabic', 'Arab', 'Arabe', 'Arabes', 'عربي'],
      // Several countries; and Saudi Arabia, known by a word of its own.
      ...['Maghreb', 'Saudi Arabia', 'Arabie Saoudite'],
    ]);
    expect(Object.keys(THEME_RULES.countries).sort()).toEqual([...COUNTRY_IDS].sort());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('the order', () => {
  it('is Arabic, French, English to start with, before what no name says', () => {
    expect(DEFAULT_SALON_CHOICES.languages).toEqual(['ar', 'fr', 'en']);
    expect(SALON_GROUPS).toEqual(['all', 'ar', 'fr', 'en', 'sub', 'unsaid', 'other']);
  });

  it.each(CATALOGUE_KINDS)(
    'folds just enough themes of %s to show twelve, always the same',
    (kind) => {
      const folds = FOLDS_FIRST[kind];
      expect(new Set(folds).size).toBe(folds.length);
      expect(folds.length).toBe(Math.max(0, THEMES_OF[kind].length - MAX_ENTRIES_PER_LANGUAGE));
      const kept = THEMES_OF[kind].filter((id) => !folds.includes(id));
      expect(kept).toHaveLength(THEMES_OF[kind].length - folds.length);
      for (const never of ['new', 'general', 'dubbed', 'other']) expect(folds).not.toContain(never);
    },
  );

  it('answers for each of US-64’s presets: one list of ready-made entries, not two', () => {
    expect(Object.keys(PRESETS_NOW).sort()).toEqual([...PRESET_IDS].sort());
    const entries = Object.values(PRESETS_NOW);
    expect(new Set(entries).size).toBe(entries.length);
  });
});

describe('the invented names', () => {
  it('say each theme and each group once at least, and no name twice', () => {
    const all = [...NAMES, ...NAMES_AFTER_CORE_18C];
    expect(new Set(all.map(({ kind, name }) => `${kind} ${name}`)).size).toBe(all.length);
    const themes = new Set(all.flatMap((one) => one.themes));
    expect(THEME_IDS.filter((id) => !themes.has(id))).toEqual(['top']);
    const groups = new Set(all.flatMap((one) => one.groups));
    expect(SALON_GROUPS.filter((group) => !groups.has(group))).toEqual(['all']);
  });

  it('expect themes that their kind has, in its order', () => {
    for (const { kind, name, themes } of NAMES) {
      expect(
        [...THEMES_OF[kind], 'adult' as const].filter((id) => themes.includes(id)),
        name,
      ).toEqual(themes);
    }
  });
});

/** What the table says of a name, and what the reader does. */
const expected = ({ groups, themes, years = [], countries = [] }: NameCase) => ({
  groups,
  themes,
  years,
  countries,
});
const readAs = ({ name, kind }: NameCase) => expected({ name, kind, ...readCategory(name, kind) });

describe('the reader (ADR-0024 §3)', () => {
  it('N1 it reads each name of the table: groups, themes, years, countries', () => {
    // CORE-18c is version 2 of the language rules: the second table starts with it.
    const isAfter18c = CONTENT_LANGUAGE_RULES.dataVersion >= 2;
    for (const one of [...NAMES, ...(isAfter18c ? NAMES_AFTER_CORE_18C : [])]) {
      expect(readAs(one), one.name).toEqual(expected(one));
    }
  });

  it('N2 a name always has a group and a theme: an unknown one is `unsaid` and `other`', () => {
    for (const kind of CATALOGUE_KINDS) {
      for (const name of [
        '',
        '   ',
        '####',
        '★☆★',
        '24/7',
        'EXAMPLE',
        'Example +',
        'مثال',
        '|||',
      ]) {
        const { groups, themes } = readCategory(name, kind);
        expect({ groups, themes }, `${kind} "${name}"`).toEqual({
          groups: name === 'مثال' ? groups : ['unsaid'],
          themes: ['other'],
        });
        expect(groups).toHaveLength(1);
      }
      // A word that says nothing here, or a year, is known all the same: no pile of "others".
      for (const name of ['HD', '2026', 'Multi HEVC', 'All']) {
        expect(readCategory(name, kind), `${kind} "${name}"`).toMatchObject({
          groups: ['unsaid'],
          themes: ['general'],
        });
      }
    }
  });

  it('N3 the words are what `classifyCategory` leaves, each part of a name on its own', () => {
    for (const { name, kind } of NAMES) {
      const { unclaimed } = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
      expect(unclaimed, name).toEqual(expect.arrayContaining([...readCategory(name, kind).unread]));
    }
    // "Science Fiction" in one part, and not over two.
    expect(readCategory('FR | Science Fiction', 'movie').themes).toEqual(['science-fiction']);
    expect(readCategory('Example Science | Fiction', 'movie')).toMatchObject({
      themes: ['other'],
      unread: ['example', 'science', 'fiction'],
    });
    // A word of the marker is the marker's, and one that is there twice stays in its own part.
    expect(readCategory('English Sub', 'movie')).toMatchObject({ groups: ['sub'], unread: [] });
    expect(readCategory('Arabic Science | Arabic Fiction', 'movie').unread).toEqual([
      'science',
      'fiction',
    ]);
  });

  it('N4 it says the languages by the category’s own tags, never by another rule of its own', () => {
    for (const { name, kind } of NAMES) {
      const { tags } = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
      const { groups } = readCategory(name, kind);
      expect(groups.includes('unsaid'), name).toBe(tags.length === 0);
      for (const tag of ['ar', 'fr', 'en', 'sub'] as const) {
        const isSaid = tags.includes(tag) || (tag === 'ar' && tags.includes('dub-ar'));
        expect(groups.includes(tag), `${name}, ${tag}`).toBe(isSaid);
      }
    }
    // A film's country is no language (ADR-0019 §1 rule 4), nor is an English word.
    expect(readCategory('Films d’Algérie', 'movie')).toMatchObject({
      groups: ['unsaid'],
      themes: ['general'],
      countries: ['dz'],
      unread: [],
    });
    expect(readCategory('Best of Comedy', 'movie').groups).toEqual(['unsaid']);
  });

  it('N5 an adult name (`isAdultCategory`) is `adult` alone, without a year or a country', () => {
    expect(readCategory('AR | Egyptian Action XXX 2026', 'movie')).toEqual({
      groups: ['ar'],
      themes: ['adult'],
      years: [],
      countries: [],
      matched: [],
      unread: [],
    });
  });

  it('reads what Arabic joins to a word, and no letter alone', () => {
    const themes = (name: string, kind: CatalogueKind) => readCategory(name, kind).themes;
    expect(themes('AR | أخبار ورياضة', 'live')).toEqual(['news', 'sport']);
    expect(themes('AR | قنوات للأطفال والأخبار', 'live')).toEqual(['news', 'kids']);
    expect(themes('AR | رعب وإثارة', 'movie')).toEqual(['crime', 'horror']);
    expect(themes('AR | الأفلام الوثائقية', 'movie')).toEqual(['documentary']);
    expect(readCategory('Films d’action', 'movie').unread).toEqual([]);
    expect(readCategory('Example d’action', 'movie').unread).toEqual(['example']);
  });

  it('keeps a country out of a list that another language has', () => {
    expect(readCategory('FR | Algérie Infos', 'live')).toMatchObject({
      groups: ['fr'],
      themes: ['news'],
      countries: [],
      unread: [],
    });
  });
});

/** Every leaf of a report, with the names of the fields that lead to it. */
const leaves = (value: unknown, path = ''): (readonly [path: string, leaf: unknown])[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, one]) => leaves(one, `${path}/${key}`))
    : [[path, value]];

const some = (count: number, one: MeasuredList): MeasuredList[] =>
  Array.from({ length: count }, (_, at) => ({ ...one, name: `${one.name} ${String(at)}` }));

describe('the count (ADR-0024 §8)', () => {
  it('M1 no word of an input name is in the report', () => {
    const report = measureReading(
      NAMES.map(({ kind, name }) => ({
        kind,
        name: `${name} Zorblax`,
        id: 'Vantor',
        account: 'Quexill',
        server: 'Murnow',
        items: ['FR - Plimsey'],
      })),
      2026,
    );
    expect(report.entries.length).toBeGreaterThan(20);
    expect(JSON.stringify(report)).not.toMatch(/zorblax|vantor|quexill|murnow|plimsey|example/i);
    // And whatever it says is a number, an entry's ID or a phrase of the rules.
    const rules = JSON.stringify([THEME_RULES, GENRE_RULES, MATCH_RULES, CONTENT_LANGUAGE_RULES]);
    for (const phrase of Object.keys(report.phrases)) expect(rules).toContain(phrase);
    const id = new RegExp(
      `^(${CATALOGUE_KINDS.join('|')})/(${SALON_GROUPS.join('|')})/(${THEME_IDS.join('|')}|20\\d\\d)$`,
    );
    const isId = (path: string): boolean => /^\/entries\/\d+\/id$/.test(path);
    const all = leaves(report);
    for (const [, leaf] of all.filter(([path]) => isId(path))) expect(leaf).toMatch(id);
    const others = all.filter(([path]) => !isId(path));
    expect(others.filter(([, leaf]) => typeof leaf !== 'number')).toEqual([]);
  });

  it('M3 the four outcomes of a kind and its adult lists add up to its lists', () => {
    const { kinds } = measureReading(NAMES, 2026);
    for (const kind of CATALOGUE_KINDS) {
      const { lists, adult, both, language, theme, neither, nothing } = kinds[kind];
      expect(lists).toBe(NAMES.filter((one) => one.kind === kind).length);
      expect(adult + both + language + theme + neither).toBe(lists);
      expect(nothing).toBeLessThanOrEqual(neither);
    }
    const lists: MeasuredList[] = [
      { kind: 'live', name: 'FR | SPORT' },
      { kind: 'live', name: 'Tunisia تونس' },
      // A word may say "general" itself: that is a theme, and no left-over.
      { kind: 'live', name: 'Entertainment' },
      { kind: 'live', name: 'EXAMPLE 2026' },
      { kind: 'live', name: 'EXAMPLE' },
      { kind: 'live', name: 'FR | ADULT' },
    ];
    expect(measureReading(lists, 2026).kinds.live).toMatchObject({
      lists: 6,
      adult: 1,
      both: 1,
      language: 1,
      theme: 1,
      neither: 2,
      year: 1,
      country: 1,
      nothing: 1,
    });
  });

  it('M4 each signal of §4 is tried on the lists whose name says a language', () => {
    const items = (french: number, others: number, silent: number): string[] => [
      ...Array.from({ length: french }, () => 'FR - Example'),
      ...Array.from({ length: others }, () => 'EN - Example'),
      ...Array.from({ length: silent }, () => 'Example'),
    ];
    const signal = (lists: readonly MeasuredList[], which: 'items' | 'account') =>
      measureReading(lists, 2026).kinds.movie.signals[which];
    const list = (name: string, titles?: string[]): MeasuredList =>
      titles === undefined ? { kind: 'movie', name } : { kind: 'movie', name, items: titles };

    expect(
      signal(
        [
          list('FR | Action', items(8, 2, 10)), // right
          list('EN | Action', items(10, 0, 0)), // wrong
          list('FR | Drama', items(9, 0, 0)), // nine say one: too few
          list('FR | Horror', items(10, 0, 11)), // not half of the list
          list('FR | Comedy', items(7, 3, 0)), // seven in ten agree
          list('Action', items(10, 0, 0)), // it says none itself: placed
          list('Drama', items(0, 0, 40)), // and here nothing says one
          list('Horror'), // the file has no titles for it
        ],
        'items',
      ),
    ).toEqual({ given: 7, tried: 2, right: 1, wouldPlace: 1 });
    // Another language is no place on the rail.
    const german = Array.from({ length: 20 }, () => 'DE - Example');
    expect(signal([list('Action', german)], 'items')).toMatchObject({ given: 1, wouldPlace: 0 });

    const of = (account: string, lists: readonly MeasuredList[]) =>
      lists.map((one) => ({ ...one, account }));
    expect(
      signal(
        [
          // Eleven say French, one English, one nothing: of the others of a French one, ten in
          // eleven do; of the English one's, all eleven.
          ...of('a', [...some(11, list('FR | Action')), list('EN | Action'), list('Drama')]),
          // Ten say it, so a list has nine others: too few for itself, enough for the silent one.
          ...of('b', [...some(10, list('FR | Comedy')), list('Horror')]),
          // Half and half.
          ...of('c', [...some(10, list('FR | Crime')), ...some(10, list('EN | Crime'))]),
          list('Example'),
        ],
        'account',
      ),
    ).toEqual({ given: 44, tried: 12, right: 11, wouldPlace: 2 });
    expect(signal([list('FR | Action')], 'account')).toEqual({
      given: 0,
      tried: 0,
      right: 0,
      wouldPlace: 0,
    });
  });

  it('M5 the lists and the servers of each entry are counted, a list of two accounts once', () => {
    const on = (server: string, account: string, name: string, id = name): MeasuredList => ({
      kind: 'movie',
      name,
      id,
      account,
      server,
    });
    const { kinds, entries } = measureReading(
      [
        on('one', 'a', 'FR | Action 2026'),
        on('one', 'b', 'FR | Action 2026'),
        on('one', 'b', 'FR | Action 2026', 'another ID'),
        on('two', 'c', 'FR | Action 2026'),
        on('two', 'c', 'Action & Comedy 2023'),
        // Without a server, an account stands for one.
        { kind: 'movie', name: 'FR | Comédies', account: 'd' },
        { kind: 'movie', name: 'FR | Adult', account: 'd' },
        { kind: 'series', name: 'FR | Action 2026' },
      ],
      2026,
    );
    expect(kinds.movie.lists).toBe(6);
    expect(entries).toEqual([
      { id: 'movie/all/2026', lists: 3, servers: 2 },
      { id: 'movie/fr/action', lists: 3, servers: 2 },
      { id: 'movie/fr/comedy', lists: 1, servers: 1 },
      { id: 'movie/unsaid/action', lists: 1, servers: 1 },
      { id: 'movie/unsaid/comedy', lists: 1, servers: 1 },
      { id: 'series/fr/action', lists: 1, servers: 0 },
    ]);
  });

  it('gives what no rule knew apart: the lists from which nothing was read, and the words', () => {
    const lists: MeasuredList[] = [
      { kind: 'series', name: 'EXAMPLE+' },
      { kind: 'live', name: 'Example Channels' },
      { kind: 'live', name: 'FR | Example Plus' },
      { kind: 'live', name: 'Example 2026' },
      { kind: 'live', name: 'Example XXX' },
    ];
    expect(unreadIn(lists)).toEqual({
      lists: [
        { kind: 'live', name: 'Example Channels' },
        { kind: 'series', name: 'EXAMPLE+' },
      ],
      words: [
        { word: 'example', lists: 4 },
        { word: 'plus', lists: 1 },
      ],
    });
  });
});
