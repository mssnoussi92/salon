// Specifications of matching across saved accounts (ADR-0020 §2). The design PR ADR-0020-SOURCES
// wrote the case tables and the titles; CORE-19b turned every `it.todo` into a test with the same
// title, and added French, Arabic and mixed-script cases. Placeholder names only: generic topic
// words, "Channel A", "The Long Film", "Example …" and "مثال" (ADR-0001, AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { LANG_TAGS, type CatalogueKind, type ItemKind, type LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import type { LanguageRuleKind } from '../language/types.ts';
import { processorTime } from '../processor-time.test-support.ts';
import { foldWords } from '../text/normalise.ts';
import { categoryKeyOf } from './category-key.ts';
import { compareEpisodeCopies, compareItems, rankCandidates } from './compare.ts';
import { itemFactsOf } from './item-facts.ts';
import { MATCHING_RULES } from './all-rules.ts';
import { ITEM_MATCHING_RULES, MATCH_RULES } from './rules.ts';
import {
  MATCH_LEVELS,
  type CategoryKeyInput,
  type CategoryKeyOf,
  type CategoryMatchKey,
  type CompareEpisodeCopies,
  type CompareItems,
  type EpisodeMatchFacts,
  type ItemFactsInput,
  type ItemFactsOf,
  type ItemMatchFacts,
  type MatchingRules,
  type MatchLevel,
  type RankCandidates,
} from './types.ts';

describe('MATCH_RULES v2: data (ADR-0020 §2.2)', () => {
  it('is version 2, with years from 1900 to 2099', () => {
    expect(MATCH_RULES.dataVersion).toBe(2);
    expect(MATCH_RULES.yearMin).toBe(1900);
    expect(MATCH_RULES.yearMax).toBe(2099);
  });

  it('writes every word already folded, once across both lists', () => {
    const words = [...MATCH_RULES.qualityWords, ...MATCH_RULES.versionWords];
    for (const word of words) expect(foldWords(word), word).toEqual([word]);
    expect(new Set(words).size).toBe(words.length);
  });

  it('drops no language word and no classifier marker: those are language facts or title words', () => {
    const words = new Set([...MATCH_RULES.qualityWords, ...MATCH_RULES.versionWords]);
    for (const word of ['french', 'francais', 'english', 'arabic', 'vostfr', 'sub', 'fr', 'en']) {
      expect(words.has(word), word).toBe(false);
    }
  });

  it('orders the levels best first', () => {
    expect(MATCH_LEVELS).toEqual(['exact', 'likely', 'differs']);
  });
});

describe('the functions CORE-19b writes (ADR-0020 §2.1–§2.3)', () => {
  it('a category key reads the kind, the name, the adult flag and the tags only', () => {
    expectTypeOf<keyof CategoryKeyInput>().toEqualTypeOf<'kind' | 'name' | 'adult' | 'langTags'>();
    expectTypeOf<CategoryKeyOf>().parameter(0).toEqualTypeOf<CategoryKeyInput>();
    expectTypeOf<CategoryKeyOf>().returns.toEqualTypeOf<CategoryMatchKey | null>();
    expect(true).toBe(true);
  });

  it("item facts read the kind, the name, the year and the category's tags: no id, no URL", () => {
    expectTypeOf<keyof ItemFactsInput>().toEqualTypeOf<'kind' | 'name' | 'year'>();
    expectTypeOf<ItemFactsOf>().parameter(0).toEqualTypeOf<ItemFactsInput>();
    expectTypeOf<ItemFactsOf>().parameter(1).toEqualTypeOf<readonly LangTag[]>();
    expectTypeOf<ItemFactsOf>().returns.toEqualTypeOf<ItemMatchFacts | null>();
    expectTypeOf<keyof ItemMatchFacts>().toEqualTypeOf<'kind' | 'key' | 'year' | 'langFacts'>();
    expect(true).toBe(true);
  });

  it('a comparison gives a level, or null when the titles are not the same', () => {
    expectTypeOf<CompareItems>().parameters.toEqualTypeOf<[ItemMatchFacts, ItemMatchFacts]>();
    expectTypeOf<CompareItems>().returns.toEqualTypeOf<MatchLevel | null>();
    expect(true).toBe(true);
  });

  it('the functions have those shapes, and read the shipped rules by default', () => {
    const shapes: readonly [
      CategoryKeyOf,
      ItemFactsOf,
      CompareItems,
      CompareEpisodeCopies,
      RankCandidates,
    ] = [categoryKeyOf, itemFactsOf, compareItems, compareEpisodeCopies, rankCandidates];
    expect(shapes).toHaveLength(5);
    expect(MATCHING_RULES).toEqual({ language: CONTENT_LANGUAGE_RULES, match: MATCH_RULES });
    // An item is read by the shared half of the same rules.
    expect(CONTENT_LANGUAGE_RULES).toMatchObject(ITEM_MATCHING_RULES.language);
    expect(ITEM_MATCHING_RULES.match).toBe(MATCH_RULES);
    expectTypeOf<keyof EpisodeMatchFacts>().toEqualTypeOf<'series' | 'season' | 'number'>();
  });
});

interface CategorySide {
  readonly name: string;
  /** What CORE-18a's classifier gives today: checked below, so the table can't drift. */
  readonly tags: readonly LangTag[];
  readonly adult?: boolean;
}

interface CategoryCase {
  readonly kind: CatalogueKind;
  readonly a: CategorySide;
  readonly b: CategorySide;
  readonly same: boolean;
  readonly why: string;
}

const CATEGORY_CASES: readonly CategoryCase[] = [
  {
    kind: 'live',
    a: { name: 'FR | Sports', tags: ['fr'] },
    b: { name: 'fr - SPORTS', tags: ['fr'] },
    same: true,
    why: 'the prefix spelling, the separator and the case fold away',
  },
  {
    kind: 'live',
    a: { name: 'FR | Sports', tags: ['fr'] },
    b: { name: 'French Sports', tags: ['fr'] },
    same: true,
    why: 'a prefix and a language word give the same tag and both are consumed',
  },
  {
    kind: 'live',
    a: { name: 'FR | Sports', tags: ['fr'] },
    b: { name: 'France Sports', tags: ['fr'] },
    same: true,
    why: 'a country name counts on live categories',
  },
  {
    kind: 'movie',
    a: { name: 'FR | Action', tags: ['fr'] },
    b: { name: 'France Action', tags: [] },
    same: false,
    why: 'country names count on live only, so "france" stays a topic word and the tags differ',
  },
  {
    kind: 'live',
    a: { name: 'Sports | رياضة', tags: [] },
    b: { name: 'Sports', tags: [] },
    same: true,
    why: 'with Latin and Arabic topic words, only the Latin ones count',
  },
  {
    kind: 'movie',
    a: { name: 'أفلام عربية', tags: ['ar'] },
    b: { name: 'افلام عربيه', tags: ['ar'] },
    same: true,
    why: 'the Arabic letter forms fold the same (ADR-0019 §7)',
  },
  {
    kind: 'live',
    a: { name: 'Sports', tags: [] },
    b: { name: 'Sports HD', tags: [] },
    same: false,
    why: 'topic words must be equal: no partial match, and no quality word is dropped from a category',
  },
  {
    kind: 'live',
    a: { name: 'FR | Sports', tags: ['fr'] },
    b: { name: 'DE | Sports', tags: ['other'] },
    same: false,
    why: 'the tags differ',
  },
  {
    kind: 'live',
    a: { name: 'Sports', tags: [] },
    b: { name: 'FR | Sports', tags: ['fr'] },
    same: false,
    why: 'an untagged category matches only an untagged one',
  },
  {
    kind: 'movie',
    a: { name: 'Action', tags: [] },
    b: { name: 'Action [مترجم]', tags: ['sub'] },
    same: false,
    why: 'a marker is a tag',
  },
  {
    kind: 'live',
    a: { name: 'Sports News', tags: [] },
    b: { name: 'News - Sports', tags: [] },
    same: true,
    why: 'topic words are a sorted set',
  },
  {
    kind: 'movie',
    a: { name: 'Kids', tags: [], adult: false },
    b: { name: 'Kids', tags: [], adult: true },
    same: false,
    why: 'an adult category matches only an adult one',
  },
  {
    kind: 'movie',
    a: { name: 'EN | Kids', tags: ['en'] },
    b: { name: 'English Kids', tags: ['en'] },
    same: true,
    why: 'the same as the first two, in another language',
  },
  {
    kind: 'live',
    a: { name: 'TR | Sports', tags: ['other'] },
    b: { name: 'DE | Sports', tags: ['other'] },
    same: false,
    why: '"other" doesn’t say which language: the code does (AM-48)',
  },
  {
    kind: 'live',
    a: { name: 'Tunisia', tags: ['ar'] },
    b: { name: 'Egypt', tags: ['ar'] },
    same: false,
    why: '"ar" doesn’t say which country (AM-48)',
  },
  {
    kind: 'live',
    a: { name: 'TR | Sports', tags: ['other'] },
    b: { name: 'TR • Sports', tags: ['other'] },
    same: true,
    why: 'the same code, however it is written',
  },
  {
    kind: 'live',
    a: { name: 'TR | Sports', tags: ['other'] },
    b: { name: 'Turkish Sports', tags: ['other'] },
    same: true,
    why: 'a code, a language word and a country’s name say the same place',
  },
  {
    kind: 'live',
    a: { name: 'Tunisia تونس', tags: ['ar'] },
    b: { name: 'تونس', tags: ['ar'] },
    same: true,
    why: 'a country in either script, once or twice',
  },
];

const sideLabel = (side: CategorySide): string =>
  side.adult === true ? `"${side.name}" (adult)` : `"${side.name}"`;

/** The key of one side, with the tags the table states (what the worker stores). */
const keyOf = (
  kind: CatalogueKind,
  side: CategorySide,
  rules?: MatchingRules,
): CategoryMatchKey | null =>
  categoryKeyOf({ kind, name: side.name, adult: side.adult === true, langTags: side.tags }, rules);

/** Checks one case both ways round: a key never depends on which side asks. */
function expectCategoryCase(kind: CatalogueKind, a: CategorySide, b: CategorySide, same: boolean) {
  const keyA = keyOf(kind, a);
  const keyB = keyOf(kind, b);
  expect(keyA, a.name).not.toBeNull();
  expect(keyB, b.name).not.toBeNull();
  expect(keyA === keyB, `${String(keyA)} / ${String(keyB)}`).toBe(same);
}

describe('category keys (ADR-0020 §2.1; CORE-19b `categoryKeyOf`)', () => {
  it('names in the table classify as the table says (CORE-18a, today)', () => {
    for (const c of CATEGORY_CASES) {
      for (const side of [c.a, c.b]) {
        expect(classifyCategory(side.name, c.kind, CONTENT_LANGUAGE_RULES).tags, side.name).toEqual(
          side.tags,
        );
      }
    }
  });

  for (const c of CATEGORY_CASES) {
    it(`${c.kind}: ${sideLabel(c.a)} and ${sideLabel(c.b)} ${c.same ? 'share a key' : 'stay apart'}: ${c.why}`, () => {
      expectCategoryCase(c.kind, c.a, c.b, c.same);
    });
  }
  it('a live and a film category of the same name stay apart: same kind only', () => {
    const side: CategorySide = { name: 'FR | Sports', tags: ['fr'] };
    expect(keyOf('live', side)).not.toBe(keyOf('movie', side));
    expect(keyOf('movie', side)).not.toBe(keyOf('series', side));
    expect(keyOf('live', { name: 'Sports', tags: [] })).not.toBe(
      keyOf('series', { name: 'Sports', tags: [] }),
    );
  });
  it('a name with no topic word and no tag ("|||", "- -") has no key: null, never grouped', () => {
    for (const name of ['|||', '- -', '', '  ', '★ ★']) {
      expect(keyOf('live', { name, tags: [] }), name).toBeNull();
    }
    // A tag alone is a key: "French" groups with "FR |".
    expect(keyOf('live', { name: 'French', tags: ['fr'] })).not.toBeNull();
    expect(keyOf('live', { name: 'French', tags: ['fr'] })).toBe(
      keyOf('live', { name: 'FR |', tags: ['fr'] }),
    );
  });
  it('the classifier returns its unclaimed words (CategoryClassification.unclaimed, folded, in name order); its tags, matches and notSure are unchanged', () => {
    const live = classifyCategory('FR | Sports News', 'live', CONTENT_LANGUAGE_RULES);
    expect(live).toEqual({
      tags: ['fr'],
      matched: [{ rule: 'prefix', tag: 'fr', phrase: 'FR' }],
      notSure: false,
      unclaimed: ['sports', 'news'],
      places: [],
    });
    expect(classifyCategory('Sports | رياضة', 'live', CONTENT_LANGUAGE_RULES)).toEqual({
      tags: [],
      matched: [],
      notSure: true,
      unclaimed: ['sports', 'رياضه'],
      places: [],
    });
    expect(classifyCategory('Action [مترجم]', 'movie', CONTENT_LANGUAGE_RULES)).toEqual({
      tags: ['sub'],
      matched: [{ rule: 'marker', tag: 'sub', phrase: '[مترجم]' }],
      notSure: false,
      unclaimed: ['action'],
      places: [],
    });
    // Each table name: its tags as before, and unclaimed words only from the name's own words.
    for (const c of CATEGORY_CASES) {
      for (const side of [c.a, c.b]) {
        const result = classifyCategory(side.name, c.kind, CONTENT_LANGUAGE_RULES);
        expect(result.tags, side.name).toEqual(side.tags);
        expect(result.notSure, side.name).toBe(side.tags.length === 0);
        const words = foldWords(side.name);
        expect(result.unclaimed.every((word) => words.includes(word))).toBe(true);
      }
    }
  });
  it('the key depends on MatchingRules: other content-language rules give other keys', () => {
    const side: CategorySide = { name: 'French Sports', tags: ['fr'] };
    const noWords: MatchingRules = {
      language: {
        ...CONTENT_LANGUAGE_RULES,
        words: {},
        categories: { ...CONTENT_LANGUAGE_RULES.categories, places: {} },
      },
      match: MATCH_RULES,
    };
    expect(keyOf('live', side, noWords)).not.toBe(keyOf('live', side));
    // Without the word rule, "french" is a topic word: the name no longer groups with "FR | Sports".
    expect(keyOf('live', side, noWords)).not.toBe(
      keyOf('live', { name: 'FR | Sports', tags: ['fr'] }, noWords),
    );
    // The default is the shipped rules.
    expect(keyOf('live', side, MATCHING_RULES)).toBe(keyOf('live', side));
  });
});

/** French, Arabic and mixed-script category names (CORE-19b), in the fixtures' style. */
const SCRIPT_CATEGORY_CASES: readonly CategoryCase[] = [
  {
    kind: 'live',
    a: { name: 'FR | Example Chaînes', tags: ['fr'] },
    b: { name: 'Français Example Chaines', tags: ['fr'] },
    same: true,
    why: 'a French language word and a prefix give one tag; the accent folds',
  },
  {
    kind: 'movie',
    a: { name: 'أفلام فرنسية', tags: ['fr'] },
    b: { name: 'FR | أفلام', tags: ['fr'] },
    same: true,
    why: 'an Arabic language word (with its feminine ending) and a prefix give one tag',
  },
  {
    kind: 'live',
    a: { name: 'رياضة | Example Sports', tags: [] },
    b: { name: 'Example Sports', tags: [] },
    same: true,
    why: 'the Arabic half of a bilingual name goes, whichever side it is written on',
  },
  {
    kind: 'live',
    a: { name: 'رياضة', tags: ['ar'] },
    b: { name: 'رياضه', tags: ['ar'] },
    same: true,
    why: 'ة and ه fold the same',
  },
  {
    kind: 'live',
    a: { name: 'رياضة', tags: ['ar'] },
    b: { name: 'Sports', tags: [] },
    same: false,
    why: 'a name in Arabic alone keeps its Arabic words: no translation is guessed',
  },
  {
    kind: 'live',
    a: { name: 'Example Sports 2 | رياضة 2', tags: [] },
    b: { name: 'Example Sports 2', tags: [] },
    same: true,
    why: 'digits are in no script and stay',
  },
  {
    kind: 'live',
    a: { name: 'Example Sports 2 | رياضة 2', tags: [] },
    b: { name: 'Example Sports', tags: [] },
    same: false,
    why: 'the digit is a topic word',
  },
  {
    kind: 'live',
    a: { name: 'الرياضة', tags: ['ar'] },
    b: { name: 'رياضة', tags: ['ar'] },
    same: false,
    why: 'the article ال stays in a topic word: exact keys only',
  },
  {
    kind: 'series',
    a: { name: 'مسلسلات تركية [مترجم]', tags: ['ar', 'sub', 'other'] },
    b: { name: 'Turkish Series [مترجم]', tags: ['sub', 'other'] },
    same: false,
    why: 'a list named in Arabic is Arabic too, and its topic words are others: two keys',
  },
  {
    kind: 'live',
    a: { name: 'AR | قنوات مثال', tags: ['ar'] },
    b: { name: 'قنوات مثال عربية', tags: ['ar'] },
    same: true,
    why: 'an Arabic prefix and an Arabic language word give one tag',
  },
  {
    kind: 'movie',
    a: { name: 'أفـلام مُثال', tags: ['ar'] },
    b: { name: 'افلام مثال', tags: ['ar'] },
    same: true,
    why: 'tatweel, diacritics and the alef forms fold away',
  },
  {
    kind: 'live',
    a: { name: '‏Example News‎', tags: [] },
    b: { name: 'Example News', tags: [] },
    same: true,
    why: 'direction marks are removed',
  },
];

describe('category keys in French, Arabic and mixed scripts (CORE-19b)', () => {
  it('names in the table classify as the table says (CORE-18a, today)', () => {
    for (const c of SCRIPT_CATEGORY_CASES) {
      for (const side of [c.a, c.b]) {
        expect(classifyCategory(side.name, c.kind, CONTENT_LANGUAGE_RULES).tags, side.name).toEqual(
          side.tags,
        );
      }
    }
  });

  for (const c of SCRIPT_CATEGORY_CASES) {
    it(`${c.kind}: ${sideLabel(c.a)} and ${sideLabel(c.b)} ${c.same ? 'share a key' : 'stay apart'}: ${c.why}`, () => {
      expectCategoryCase(c.kind, c.a, c.b, c.same);
    });
  }
});

interface ItemSide {
  readonly name: string;
  readonly year?: number;
  /** The tags of the category it was read from. */
  readonly categoryTags: readonly LangTag[];
}

interface ItemCase {
  readonly kind: ItemKind;
  readonly origin: ItemSide;
  readonly candidate: ItemSide;
  readonly level: MatchLevel | null;
  readonly why: string;
}

const ITEM_CASES: readonly ItemCase[] = [
  {
    kind: 'live',
    origin: { name: 'FR: Channel A HD', categoryTags: ['fr'] },
    candidate: { name: 'Channel A FHD', categoryTags: ['fr'] },
    level: 'exact',
    why: 'the prefix and the quality words drop; the category says fr where no prefix does',
  },
  {
    kind: 'live',
    origin: { name: '|FR| Channel A', categoryTags: [] },
    candidate: { name: 'Channel A', categoryTags: ['fr'] },
    level: 'exact',
    why: "the prefix's tag stands for an untagged category",
  },
  {
    kind: 'live',
    origin: { name: 'FR: Channel A', categoryTags: ['fr'] },
    candidate: { name: 'DE: Channel A', categoryTags: ['other'] },
    level: 'differs',
    why: 'fr against other: another language version',
  },
  {
    kind: 'live',
    origin: { name: 'Channel A', categoryTags: [] },
    candidate: { name: 'Channel A', categoryTags: [] },
    level: 'exact',
    why: 'both sides know no language: no conflict',
  },
  {
    kind: 'live',
    origin: { name: 'Channel A', categoryTags: [] },
    candidate: { name: 'Channel A', categoryTags: ['fr'] },
    level: 'likely',
    why: "one side's language facts are empty",
  },
  {
    kind: 'live',
    origin: { name: 'Channel A', categoryTags: [] },
    candidate: { name: 'Channel A +1', categoryTags: [] },
    level: null,
    why: '"+1" leaves the word "1": another feed',
  },
  {
    kind: 'live',
    origin: { name: 'Channel 1', categoryTags: [] },
    candidate: { name: 'Channel 2', categoryTags: [] },
    level: null,
    why: 'digits are words',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film (2019)', categoryTags: ['fr'] },
    candidate: { name: 'FR - The Long Film [MULTI] 2019', categoryTags: [] },
    level: 'exact',
    why: 'the year comes from the name, "multi" is a version word, the prefix says fr',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film (2019)', categoryTags: [] },
    candidate: { name: 'The Long Film (1984)', categoryTags: [] },
    level: null,
    why: 'two known years that differ: a remake is another film',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film (2019)', categoryTags: ['fr'] },
    candidate: { name: 'The Long Film', categoryTags: ['fr'] },
    level: 'likely',
    why: 'one year unknown',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film VOSTFR', categoryTags: [] },
    candidate: { name: 'The Long Film', categoryTags: ['fr'] },
    level: 'differs',
    why: 'sub against fr',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film [مترجم]', categoryTags: [] },
    candidate: { name: 'The Long Film VOSTFR', categoryTags: [] },
    level: 'exact',
    why: 'two markers of one tag (sub)',
  },
  {
    kind: 'movie',
    origin: { name: '1917 (2019)', categoryTags: [] },
    candidate: { name: '1917', year: 2019, categoryTags: [] },
    level: 'exact',
    why: 'a year word that is the whole title stays the title; item.year gives the year',
  },
  {
    kind: 'movie',
    origin: { name: '1917', categoryTags: [] },
    candidate: { name: '1917 (2019)', categoryTags: [] },
    level: 'likely',
    why: 'the first has no year: its only word is its title',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film', categoryTags: [] },
    candidate: { name: 'The Long Film 2', categoryTags: [] },
    level: null,
    why: "a sequel's number is a word",
  },
  {
    kind: 'movie',
    origin: { name: 'Le Film Étrange', categoryTags: ['fr'] },
    candidate: { name: 'LE FILM ETRANGE', categoryTags: ['fr'] },
    level: 'exact',
    why: 'case and accents fold',
  },
  {
    kind: 'movie',
    origin: { name: 'The Long Film 4K', categoryTags: ['fr'] },
    candidate: { name: 'The Long Film HDR', categoryTags: ['fr'] },
    level: 'exact',
    why: 'quality words drop',
  },
  {
    kind: 'series',
    origin: { name: 'A Series (2020)', categoryTags: ['en'] },
    candidate: { name: 'EN | A Series', categoryTags: [] },
    level: 'likely',
    why: 'the prefix says en; one year unknown',
  },
];

/** The prefixes and markers the item cases rely on, as CORE-18a finds them today. */
const ITEM_SIGNALS: readonly (readonly [string, LanguageRuleKind, LangTag])[] = [
  ['FR: Channel A HD', 'prefix', 'fr'],
  ['|FR| Channel A', 'prefix', 'fr'],
  ['DE: Channel A', 'prefix', 'other'],
  ['FR - The Long Film [MULTI] 2019', 'prefix', 'fr'],
  ['The Long Film VOSTFR', 'marker', 'sub'],
  ['The Long Film [مترجم]', 'marker', 'sub'],
  ['EN | A Series', 'prefix', 'en'],
];

const itemLabel = (side: ItemSide): string =>
  `"${side.name}"${side.year === undefined ? '' : ` (year ${String(side.year)})`} in [${side.categoryTags.join(', ')}]`;

const factsOf = (kind: ItemKind, side: ItemSide): ItemMatchFacts | null =>
  itemFactsOf(
    { kind, name: side.name, ...(side.year === undefined ? {} : { year: side.year }) },
    side.categoryTags,
  );

/** Checks one case both ways round: a level never depends on which side is the origin. */
function expectItemCase(c: ItemCase): void {
  const origin = factsOf(c.kind, c.origin);
  const candidate = factsOf(c.kind, c.candidate);
  expect(origin, c.origin.name).not.toBeNull();
  expect(candidate, c.candidate.name).not.toBeNull();
  if (origin === null || candidate === null) return;
  expect(compareItems(origin, candidate), `${origin.key} / ${candidate.key}`).toBe(c.level);
  expect(compareItems(candidate, origin)).toBe(c.level);
}

describe('item facts and levels (ADR-0020 §2.2, §2.3; CORE-19b `itemFactsOf`, `compareItems`)', () => {
  it('the prefixes and markers of the item cases are found by CORE-18a (today)', () => {
    for (const [name, rule, tag] of ITEM_SIGNALS) {
      const found = classifyCategory(name, 'movie', CONTENT_LANGUAGE_RULES).matched;
      expect(
        found.some((match) => match.rule === rule && match.tag === tag),
        name,
      ).toBe(true);
    }
  });

  for (const c of ITEM_CASES) {
    it(`${c.kind}: ${itemLabel(c.origin)} against ${itemLabel(c.candidate)}: ${c.level ?? 'no candidate'} (${c.why})`, () => {
      expectItemCase(c);
    });
  }
  it('item facts take prefixes and markers from the classifier, never language words: "The French Film" keeps "french" in its key and gets no fr fact from it', () => {
    expect(itemFactsOf({ kind: 'movie', name: 'The French Film' }, [])).toEqual({
      kind: 'movie',
      key: 'the french film',
      langFacts: [],
    });
    expect(itemFactsOf({ kind: 'live', name: 'English Channel' }, ['fr'])).toEqual({
      kind: 'live',
      key: 'english channel',
      langFacts: ['fr'],
    });
    // A country name too: "France" is a title word on an item, live included.
    expect(itemFactsOf({ kind: 'live', name: 'Example France' }, [])?.key).toBe('example france');
    // A prefix code is the classifier's: only before the first separator, alone.
    expect(itemFactsOf({ kind: 'live', name: 'FR Channel A' }, [])).toEqual({
      kind: 'live',
      key: 'fr channel a',
      langFacts: [],
    });
  });
  it('a heading sold as a channel has a key of its own kind: it meets no channel, only the same heading', () => {
    const keyOf = (name: string, tags: readonly LangTag[] = []) =>
      itemFactsOf({ kind: 'live', name }, tags)?.key;
    expect(keyOf('##### Example Sports #####')).toBe('# example sports');
    expect(keyOf('=== EXAMPLE SPORTS ===')).toBe('# example sports');
    expect(keyOf('🔴 Example Sports ✅')).toBe('example sports');
    // A film's name is a name, whatever is around it.
    expect(itemFactsOf({ kind: 'movie', name: '=== Example Sports ===' }, [])?.key).toBe(
      'example sports',
    );
  });
  it('a name of quality and version words only ("HD", "MULTI 4K") gives no facts (null)', () => {
    for (const name of ['HD', 'MULTI 4K', 'FR: HD', 'VOSTFR', '', '[ ]', 'FHD | HEVC']) {
      expect(itemFactsOf({ kind: 'movie', name }, []), name).toBeNull();
      expect(itemFactsOf({ kind: 'live', name }, ['fr']), name).toBeNull();
    }
    // A year with nothing else is a title, so it gives facts.
    expect(itemFactsOf({ kind: 'movie', name: 'MULTI 2019' }, [])?.key).toBe('2019');
  });
  it('the year is item.year when set, else the last 1900–2099 word, only if another word remains', () => {
    const film = (name: string, year?: number) =>
      itemFactsOf({ kind: 'movie', name, ...(year === undefined ? {} : { year }) }, []);
    // item.year: its last word in the name goes; another year word stays a title word.
    expect(film('The Long Film 2019 (2019)', 2019)).toMatchObject({
      key: 'the long film 2019',
      year: 2019,
    });
    expect(film('The Long Film 1984 (2019)', 1984)).toMatchObject({
      key: 'the long film 2019',
      year: 1984,
    });
    expect(film('The Long Film', 2019)).toMatchObject({ key: 'the long film', year: 2019 });
    expect(film('2019', 2019)).toMatchObject({ key: '2019', year: 2019 });
    // No item.year: the last word in range.
    expect(film('The Long Film 1984 2019')).toMatchObject({
      key: 'the long film 1984',
      year: 2019,
    });
    expect(film('The Long Film 1899')).toEqual({
      kind: 'movie',
      key: 'the long film 1899',
      langFacts: [],
    });
    expect(film('The Long Film 2100')?.year).toBeUndefined();
    expect(film('The Long Film 20190')?.year).toBeUndefined();
    expect(film('The Long Film 1900')?.year).toBe(1900);
    expect(film('The Long Film 2099')?.year).toBe(2099);
    // The last remaining word is never taken.
    expect(film('1917')).toEqual({ kind: 'movie', key: '1917', langFacts: [] });
    expect(film('HD 1917 MULTI')).toEqual({ kind: 'movie', key: '1917', langFacts: [] });
    // Series take years as films do.
    expect(itemFactsOf({ kind: 'series', name: 'A Series 2020' }, [])).toMatchObject({
      key: 'a series',
      year: 2020,
    });
    // The bounds are data.
    const narrow: MatchingRules = {
      language: CONTENT_LANGUAGE_RULES,
      match: { ...MATCH_RULES, yearMin: 2000, yearMax: 2010 },
    };
    expect(itemFactsOf({ kind: 'movie', name: 'The Long Film 2019' }, [], narrow)?.year).toBe(
      undefined,
    );
    expect(itemFactsOf({ kind: 'movie', name: 'The Long Film 2005' }, [], narrow)?.year).toBe(2005);
  });
  it('live items take no year: "Channel 2019" keeps 2019 as a word', () => {
    expect(itemFactsOf({ kind: 'live', name: 'Channel 2019' }, [])).toEqual({
      kind: 'live',
      key: 'channel 2019',
      langFacts: [],
    });
    expect(itemFactsOf({ kind: 'live', name: 'Channel', year: 2019 }, [])).toEqual({
      kind: 'live',
      key: 'channel',
      langFacts: [],
    });
  });
  it('langFacts are in LANG_TAGS order with no repeats', () => {
    const facts = itemFactsOf({ kind: 'movie', name: 'The Long Film [مدبلج] VOSTFR [مترجم]' }, [
      'other',
      'en',
      'fr',
      'en',
    ]);
    expect(facts?.langFacts).toEqual(['fr', 'en', 'sub', 'dub-ar', 'other']);
    expect(facts?.key).toBe('the long film');
    // A prefix stands for the category's tags, markers add to it.
    expect(
      itemFactsOf({ kind: 'movie', name: 'AR: The Long Film VOSTFR' }, ['other', 'en'])?.langFacts,
    ).toEqual(['ar', 'sub']);
    for (const c of ITEM_CASES) {
      for (const side of [c.origin, c.candidate]) {
        const tags = factsOf(c.kind, side)?.langFacts ?? [];
        expect(tags).toEqual(LANG_TAGS.filter((tag) => tags.includes(tag)));
      }
    }
  });
  it('compareItems of two kinds (a movie against a series) is null', () => {
    const film = itemFactsOf({ kind: 'movie', name: 'The Long Film (2019)' }, ['fr']);
    const show = itemFactsOf({ kind: 'series', name: 'The Long Film (2019)' }, ['fr']);
    const live = itemFactsOf({ kind: 'live', name: 'The Long Film' }, ['fr']);
    expect(film).not.toBeNull();
    expect(show).not.toBeNull();
    expect(live).not.toBeNull();
    if (film === null || show === null || live === null) return;
    expect(compareItems(film, film)).toBe('exact');
    expect(compareItems(film, show)).toBeNull();
    expect(compareItems(show, film)).toBeNull();
    expect(compareItems(live, { kind: 'live', key: film.key, langFacts: film.langFacts })).toBe(
      'exact',
    );
    expect(compareItems(live, { ...film, kind: 'movie' })).toBeNull();
  });
  it('the quality and version words are data: other rules keep other words', () => {
    const noQuality: MatchingRules = {
      language: CONTENT_LANGUAGE_RULES,
      match: { ...MATCH_RULES, qualityWords: [], versionWords: [] },
    };
    expect(itemFactsOf({ kind: 'live', name: 'Channel A HD' }, [], noQuality)?.key).toBe(
      'channel a hd',
    );
    expect(itemFactsOf({ kind: 'live', name: 'Channel A HD' }, [])?.key).toBe('channel a');
  });
});

/** French, Arabic and mixed-script item names (CORE-19b), in the fixtures' style. */
const SCRIPT_ITEM_CASES: readonly ItemCase[] = [
  {
    kind: 'live',
    origin: { name: 'FR: Example Chaîne Info', categoryTags: ['fr'] },
    candidate: { name: 'EXAMPLE CHAINE INFO HD', categoryTags: ['fr'] },
    level: 'exact',
    why: 'case, the accent and the quality word fold away',
  },
  {
    kind: 'movie',
    origin: { name: 'Example Œuvre (2015)', categoryTags: ['fr'] },
    candidate: { name: 'EXAMPLE OEUVRE 2015', categoryTags: ['fr'] },
    level: 'exact',
    why: 'œ is oe; the year in brackets or not',
  },
  {
    kind: 'movie',
    origin: { name: "L'Example Film (2020)", categoryTags: ['fr'] },
    candidate: { name: 'L’Example Film', year: 2020, categoryTags: ['fr'] },
    level: 'exact',
    why: 'both apostrophes split words the same way',
  },
  {
    kind: 'movie',
    origin: { name: 'Example Film VFF', categoryTags: [] },
    candidate: { name: 'Example Film TRUEFRENCH', categoryTags: [] },
    level: 'exact',
    why: 'version words drop and give no fact',
  },
  {
    kind: 'movie',
    origin: { name: 'Example Film VF', categoryTags: [] },
    candidate: { name: 'Example Film', categoryTags: ['fr'] },
    level: 'likely',
    why: 'VF is no language fact, so one side knows none',
  },
  {
    kind: 'movie',
    origin: { name: 'Le Film Français', categoryTags: ['fr'] },
    candidate: { name: 'Le Film', categoryTags: ['fr'] },
    level: null,
    why: 'a French language word is a title word on an item',
  },
  {
    kind: 'live',
    origin: { name: 'قناة مثال', categoryTags: ['ar'] },
    candidate: { name: 'قناه مثال', categoryTags: ['ar'] },
    level: 'exact',
    why: 'ة and ه fold the same',
  },
  {
    kind: 'live',
    origin: { name: 'قَنـاة مِثال', categoryTags: ['ar'] },
    candidate: { name: 'قناة مثال', categoryTags: ['ar'] },
    level: 'exact',
    why: 'diacritics and tatweel go',
  },
  {
    kind: 'live',
    origin: { name: 'أمسية مثال', categoryTags: [] },
    candidate: { name: 'امسيه مثال', categoryTags: [] },
    level: 'exact',
    why: 'the alef forms fold',
  },
  {
    kind: 'movie',
    origin: { name: 'فيلم مثال (٢٠١٩)', categoryTags: ['ar'] },
    candidate: { name: 'فيلم مثال', year: 2019, categoryTags: ['ar'] },
    level: 'exact',
    why: 'Arabic-Indic digits are a year word',
  },
  {
    kind: 'live',
    origin: { name: 'القناة مثال', categoryTags: ['ar'] },
    candidate: { name: 'قناة مثال', categoryTags: ['ar'] },
    level: null,
    why: 'the article ال stays in a title word: exact keys only',
  },
  {
    kind: 'live',
    origin: { name: 'AR: قناة مثال', categoryTags: [] },
    candidate: { name: 'قناة مثال', categoryTags: ['ar'] },
    level: 'exact',
    why: "an Arabic prefix code stands for an untagged category's tags",
  },
  {
    kind: 'movie',
    origin: { name: 'فيلم عربي', categoryTags: [] },
    candidate: { name: 'فيلم', categoryTags: [] },
    level: null,
    why: 'an Arabic language word is a title word on an item',
  },
  {
    kind: 'movie',
    origin: { name: 'فيلم مثال [مدبلج]', categoryTags: [] },
    candidate: { name: 'فيلم مثال', categoryTags: ['ar'] },
    level: 'differs',
    why: 'dubbed into Arabic against an Arabic category: dub-ar against ar',
  },
  {
    kind: 'movie',
    origin: { name: 'فيلم مثال [مترجم]', categoryTags: [] },
    candidate: { name: 'فيلم مثال VOSTFR', categoryTags: [] },
    level: 'exact',
    why: 'an Arabic and a French subtitle marker give one tag',
  },
  {
    kind: 'live',
    origin: { name: 'Example Tunis | قناة تونس مثال HD', categoryTags: ['ar'] },
    candidate: { name: 'Example Tunis | قناة تونس مثال', categoryTags: ['ar'] },
    level: 'exact',
    why: 'a mixed-script name keeps every word but the quality word',
  },
  {
    kind: 'live',
    origin: { name: 'Example Tunis | قناة تونس مثال', categoryTags: [] },
    candidate: { name: 'Example Tunis', categoryTags: [] },
    level: null,
    why: "an item's title keeps its Arabic words: the bilingual rule is for categories only",
  },
  {
    kind: 'live',
    origin: { name: '‏قناة مثال‏', categoryTags: [] },
    candidate: { name: 'قناة مثال', categoryTags: [] },
    level: 'exact',
    why: 'direction marks are removed',
  },
];

describe('item facts and levels in French, Arabic and mixed scripts (CORE-19b)', () => {
  for (const c of SCRIPT_ITEM_CASES) {
    it(`${c.kind}: ${itemLabel(c.origin)} against ${itemLabel(c.candidate)}: ${c.level ?? 'no candidate'} (${c.why})`, () => {
      expectItemCase(c);
    });
  }
});

/** A series' facts, for the episode checks. */
function seriesFacts(
  name: string,
  categoryTags: readonly LangTag[],
  year?: number,
): ItemMatchFacts {
  const facts = itemFactsOf(
    { kind: 'series', name, ...(year === undefined ? {} : { year }) },
    categoryTags,
  );
  if (facts === null) throw new Error(`no facts for ${name}`);
  return facts;
}

describe('episodes and ties (ADR-0020 §2.3, §2.4)', () => {
  const origin: EpisodeMatchFacts = {
    series: seriesFacts('A Series (2020)', ['en']),
    season: 2,
    number: 3,
  };

  it('an episode is found through its series: the series compared as a film is (key, year), then the same season and number in its detail', () => {
    const at = (series: ItemMatchFacts): EpisodeMatchFacts => ({ series, season: 2, number: 3 });
    expect(compareEpisodeCopies(origin, at(seriesFacts('EN | A Series', [], 2020)))).toBe('exact');
    expect(compareEpisodeCopies(origin, at(seriesFacts('EN | A Series', [])))).toBe('likely');
    expect(compareEpisodeCopies(origin, at(seriesFacts('A Series (2020)', ['fr'])))).toBe(
      'differs',
    );
    expect(compareEpisodeCopies(origin, at(seriesFacts('A Series (2011)', ['en'])))).toBeNull();
    expect(compareEpisodeCopies(origin, at(seriesFacts('A Series 2', ['en'], 2020)))).toBeNull();
    // As a film is: the same level compareItems gives the two series.
    const copy = seriesFacts('EN | A Series', []);
    expect(compareEpisodeCopies(origin, at(copy))).toBe(compareItems(origin.series, copy));
  });

  it('another season or number is no candidate, whatever the episode titles say', () => {
    const series = seriesFacts('EN | A Series', [], 2020);
    expect(compareEpisodeCopies(origin, { series, season: 2, number: 4 })).toBeNull();
    expect(compareEpisodeCopies(origin, { series, season: 3, number: 3 })).toBeNull();
    expect(compareEpisodeCopies(origin, { series, season: 0, number: 3 })).toBeNull();
    expect(compareEpisodeCopies(origin, { series, season: 2, number: 3 })).toBe('exact');
  });

  it('episode titles are never compared', () => {
    // An episode has no facts of its own: it is found through its series and its place.
    for (const name of ['A Series S02E03', 'Épisode 3', 'A Series 2x03', 'الحلقة ٣']) {
      expect(itemFactsOf({ kind: 'episode', name }, ['en']), name).toBeNull();
    }
    // The episode shape has no title to compare.
    expectTypeOf<EpisodeMatchFacts>().not.toHaveProperty('name');
    expectTypeOf<EpisodeMatchFacts>().not.toHaveProperty('key');
  });

  it('two exact candidates in one account ("Channel A HD", "Channel A FHD") both stay, in the provider order', () => {
    const originFacts = itemFactsOf({ kind: 'live', name: 'FR: Channel A' }, ['fr']);
    if (originFacts === null) throw new Error('no facts');
    const account = [
      { name: 'DE: Channel A', tags: ['other'] },
      { name: 'Channel A HD', tags: ['fr'] },
      { name: 'Channel B', tags: ['fr'] },
      { name: 'Channel A', tags: [] },
      { name: 'Channel A FHD', tags: ['fr'] },
      { name: 'Channel A +1', tags: ['fr'] },
      { name: 'HD', tags: ['fr'] },
    ] as const;
    const ranked = rankCandidates(originFacts, account, (c) =>
      itemFactsOf({ kind: 'live', name: c.name }, c.tags),
    );
    expect(ranked.map((r) => [r.candidate.name, r.level])).toEqual([
      ['Channel A HD', 'exact'],
      ['Channel A FHD', 'exact'],
      ['Channel A', 'likely'],
      ['DE: Channel A', 'differs'],
    ]);
    expect(rankCandidates(originFacts, [], () => null)).toEqual([]);
  });
});

describe('speed (loose bound: never flaky)', () => {
  it('keys a 5,000-item film category and ranks it against one origin within the budget', () => {
    const prefixes = ['FR: ', 'FR - ', '|FR| ', '', '', 'EN | ', 'AR: '];
    const words = ['Example', 'Grand', 'Film', 'Étrange', 'Voyage', 'Nuit', 'Saga', 'Monde'];
    const tails = [' (2019)', ' [MULTI] 2021', ' 4K', ' VOSTFR', ' HD', '', ' [مترجم]', ' HEVC'];
    const names = Array.from({ length: 5000 }, (_, i) => {
      const title =
        i % 5 === 0
          ? `فيلم مثال ${String(i)}`
          : `${words[i % words.length] as string} ${words[(i * 3) % words.length] as string} ${String(i)}`;
      return `${prefixes[i % prefixes.length] as string}${title}${tails[(i * 7) % tails.length] as string}`;
    });
    names[4000] = 'Example Grand Film 8';
    names[100] = 'FR: Example Grand Film 8 (2019) HD';
    const origin = itemFactsOf({ kind: 'movie', name: 'Example Grand Film 8 (2019)' }, ['fr']);
    if (origin === null) throw new Error('no facts');
    const spent = processorTime();
    const ranked = rankCandidates(origin, names, (name) =>
      itemFactsOf({ kind: 'movie', name }, ['fr']),
    );
    const elapsed = spent();
    expect(ranked.map((r) => [r.candidate, r.level])).toEqual([
      ['FR: Example Grand Film 8 (2019) HD', 'exact'],
      ['Example Grand Film 8', 'likely'],
    ]);
    // About 35–80 ms on the laptop under load (CORE-19b's PR); 30× that still passes.
    expect(elapsed).toBeLessThan(2500);
  });
});
