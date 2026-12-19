// The content-language cases are complete, consistent and placeholder-only (QA-01b; US-63 AC4,
// ADR-0019). CORE-18a runs the classifier and the normaliser over them.
import { CATALOGUE_KINDS, LANG_TAGS, type LangTag } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  CLASSIFIER_RULE_KINDS,
  CONTENT_LANGUAGE_SETS,
  NORMALISER_MAPPINGS,
  REVIEW_GROUPS,
  contentLanguageCases,
  normaliserCases,
  type ContentLanguageCase,
} from './content-languages.ts';

/** US-63 AC4, word for word: the name, its kind, its tags. */
const AC4: readonly (readonly [string, ContentLanguageCase['kind'], readonly LangTag[]])[] = [
  ['FR | Action', 'movie', ['fr']],
  ['French Movies | أفلام فرنسية', 'movie', ['fr']],
  ['Tunisia تونس', 'live', ['ar']],
  ['Turkish Series [مترجم]', 'series', ['sub', 'other']],
  ['English Sub', 'series', ['sub']],
  ['Cartoons [مدبلج]', 'series', ['dub-ar']],
  ['Kids [AR-DUB]', 'series', ['dub-ar']],
  ['Series MODBLJ', 'series', ['dub-ar']],
  ['DE | Filme', 'movie', ['other']],
  ['Germany', 'live', ['other']],
  ['Kids', 'live', []],
  ['Kids', 'movie', []],
  ['Anime', 'movie', []],
  ['Anime', 'series', []],
];

/** 04 §6.3's examples, word for word. */
const FIXTURE_PLAN_NAMES = [
  'FR | Example Films',
  'EN | Example Series',
  'Example Movies | أفلام مثال',
  'Example Series [مترجم]',
  'Example Drama English Sub',
  'Example Cartoons [مدبلج]',
  'Example Country تونس',
  'Example Kids',
];

/**
 * Every word a case may use: language, country, genre and marker words, and "Example" (ADR-0001).
 * A new word is a reviewed change here, so no real category name slips in.
 */
const VOCABULARY = new Set([
  '4k',
  'action',
  'animation',
  'anime',
  'ar',
  'arabic',
  'cartoons',
  'channels',
  'cinema',
  'country',
  'de',
  'documentary',
  'drama',
  'dub',
  'en',
  'english',
  'entertainment',
  'example',
  'film',
  'filme',
  'films',
  'fr',
  'france',
  'français',
  'french',
  'german',
  'germany',
  'it',
  'kids',
  'modblj',
  'movies',
  'multi',
  'series',
  'sports',
  'sub',
  'subtitled',
  'séries',
  'tunisia',
  'turkish',
  'vip',
  'vostfr',
  'أطفال',
  'أفلام',
  'ألمانية',
  'إنجليزية',
  'تونس',
  'عربية',
  'فرنسية',
  'قنوات',
  'كرتون',
  'مترجم',
  'مثال',
  'مدبلج',
  'مسلسلات',
  'مُترجَم',
]);

const LANGUAGE_TAGS: readonly LangTag[] = ['fr', 'ar', 'en', 'sub', 'dub-ar'];

const inOrder = <T>(order: readonly T[], values: readonly T[]): boolean =>
  values.every((value, i) => i === 0 || order.indexOf(values[i - 1] as T) < order.indexOf(value));

describe('content-language cases (US-63 AC4, ADR-0019 §1, §2)', () => {
  const cases = contentLanguageCases();

  it('loads once and uses every set, group, rule kind, kind and tag', () => {
    expect(contentLanguageCases()).toBe(cases);
    expect(new Set(cases.map((c) => c.set))).toEqual(new Set(CONTENT_LANGUAGE_SETS));
    expect(new Set(cases.map((c) => c.group))).toEqual(new Set(REVIEW_GROUPS));
    expect(new Set(cases.flatMap((c) => c.rules))).toEqual(new Set(CLASSIFIER_RULE_KINDS));
    expect(new Set(cases.map((c) => c.kind))).toEqual(new Set(CATALOGUE_KINDS));
    expect(new Set(cases.flatMap((c) => c.tags))).toEqual(new Set(LANG_TAGS));
  });

  it('has every US-63 AC4 name with its tags, and every 04 §6.3 name', () => {
    for (const [name, kind, tags] of AC4) {
      const found = cases.find((c) => c.name === name && c.kind === kind);
      expect(found, `${name} (${kind})`).toMatchObject({ tags, source: 'US-63 AC4' });
    }
    expect(cases.filter((c) => c.source === 'US-63 AC4')).toHaveLength(AC4.length);
    for (const name of FIXTURE_PLAN_NAMES) {
      expect(
        cases.some((c) => c.name === name && c.source === '04 §6.3'),
        name,
      ).toBe(true);
    }
  });

  it('names each case once per kind', () => {
    const keys = cases.map((c) => `${c.kind}:${c.name}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(cases)('$kind "$name": consistent tags, rules and group', (c) => {
    expect(inOrder(LANG_TAGS, c.tags)).toBe(true);
    expect(new Set(c.tags).size).toBe(c.tags.length);
    expect(inOrder(CLASSIFIER_RULE_KINDS, c.rules)).toBe(true);
    expect(new Set(c.rules).size).toBe(c.rules.length);
    expect(c.rules.length === 0).toBe(c.tags.length === 0);
    const group = c.tags.some((t) => LANGUAGE_TAGS.includes(t))
      ? 'yours'
      : c.tags.length > 0
        ? 'other'
        : 'not-sure';
    expect(c.group).toBe(group);
  });

  it('applies a country name to live only, and only when no prefix or word matched', () => {
    const country = cases.filter((c) => c.rules.includes('country'));
    expect(country.length).toBeGreaterThan(0);
    expect(
      country.filter(
        (c) => c.kind !== 'live' || c.rules.some((r) => r === 'prefix' || r === 'word'),
      ),
    ).toEqual([]);
  });

  it('takes sub and dub-ar from markers only', () => {
    expect(
      cases.filter(
        (c) => (c.tags.includes('sub') || c.tags.includes('dub-ar')) && !c.rules.includes('marker'),
      ),
    ).toEqual([]);
  });

  it('files each one-signal case under its tag, and not-sure cases without tags', () => {
    const mixedSets: readonly string[] = ['mixed', 'ambiguous', 'not-sure'];
    const single = cases.filter((c) => !mixedSets.includes(c.set));
    expect(single.filter((c) => !(c.tags as readonly string[]).includes(c.set))).toEqual([]);
    expect(cases.filter((c) => c.set === 'not-sure' && c.tags.length > 0)).toEqual([]);
  });

  it('uses only placeholder words', () => {
    const words = cases.flatMap((c) =>
      c.name
        .toLowerCase()
        .split(/[^\p{L}\p{N}\p{M}]+/u)
        .filter((w) => w !== ''),
    );
    expect(words.filter((w) => !VOCABULARY.has(w))).toEqual([]);
    expect(cases.some((c) => /https?:|\.example/.test(c.name))).toBe(false);
  });
});

describe('normaliser cases (ADR-0019 §7)', () => {
  const cases = normaliserCases();

  it('covers every mapping, and loads once', () => {
    expect(normaliserCases()).toBe(cases);
    expect(new Set(cases.map((c) => c.mapping))).toEqual(new Set(NORMALISER_MAPPINGS));
  });

  it.each(cases)('$mapping: tokens are already normalised', ({ tokens }) => {
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const token of tokens) {
      // Lower-case Latin without accents, digits, and Arabic letters in their folded form.
      expect(token).toMatch(/^(?:[a-z0-9]|[\u0621-\u063a\u0641-\u064a])+$/u);
      expect(token).not.toMatch(/[\u0622\u0623\u0625\u0629\u0649]/u);
    }
  });
});
