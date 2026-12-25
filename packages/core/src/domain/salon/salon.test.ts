// The shape of Salon's categories (US-72's DESIGN pull request; ADR-0024 §2 to §4; PRD US-72). What
// the data must keep is checked now. The reader is the next pull request: each `it.todo` becomes a test
// of the same name in it, over names.test-support.ts. Every name is invented.
import { describe, expect, it } from 'vitest';
import { CATALOGUE_KINDS, type CatalogueKind } from '../catalogue.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { GENRE_IDS, GENRE_RULES, PRESET_IDS } from '../smart/index.ts';
import { foldWords } from '../text/normalise.ts';
import {
  COUNTRY_IDS,
  DEFAULT_SALON_CHOICES,
  FOLDS_FIRST,
  MAX_ENTRIES_PER_LANGUAGE,
  PRESETS_NOW,
  SALON_GROUPS,
  THEME_IDS,
  THEME_RULES,
  THEMES_OF,
  type ThemeId,
  type ThemeRule,
} from './index.ts';
import { NAMES, NAMES_AFTER_CORE_18C } from './names.test-support.ts';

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

describe('PR 1, the reader (ADR-0024 §3)', () => {
  it.todo('N1 it reads each name of the table: groups, themes, years, countries');
  it.todo('N2 a name always has a group and a theme: an unknown one is `unsaid` and `other`');
  it.todo('N3 the words are what `classifyCategory` leaves, each part of a name on its own');
  it.todo('N4 it says the languages by the category’s own tags, never by another rule of its own');
  it.todo('N5 an adult name (`isAdultCategory`) is `adult` alone, without a year or a country');
});

describe('PR 1, the count (ADR-0024 §8)', () => {
  it.todo('M1 no word of an input name is in the report, nor in what the tool prints');
  it.todo('M2 the unread words go to a file, refused inside a git repository');
  it.todo('M3 the four outcomes of a kind and its adult lists add up to its lists');
  it.todo('M4 each signal of §4 is tried on the lists whose name says a language');
  it.todo('M5 the lists and the servers of each entry are counted, a list of two accounts once');
});
