// Specifications of matching across saved accounts (ADR-0020 §2). DESIGN PR ADR-0020-SOURCES: the
// data checks and the checks of the cases' inputs run now; each `it.todo` becomes a real test in
// round 13's `CORE-19b`, with the case tables below as its inputs and expected answers. Placeholder
// names only: generic topic words, "Channel A", "The Long Film" (ADR-0001, AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CatalogueKind, ItemKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import type { LanguageRuleKind } from '../language/types.ts';
import { foldWords } from '../text/normalise.ts';
import { MATCH_RULES } from './rules.ts';
import {
  MATCH_LEVELS,
  type CategoryKeyInput,
  type CategoryKeyOf,
  type CategoryMatchKey,
  type CompareItems,
  type ItemFactsInput,
  type ItemFactsOf,
  type ItemMatchFacts,
  type MatchLevel,
} from './types.ts';

describe('MATCH_RULES v1: data (ADR-0020 §2.2)', () => {
  it('is version 1, with years from 1900 to 2099', () => {
    expect(MATCH_RULES.dataVersion).toBe(1);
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
];

const sideLabel = (side: CategorySide): string =>
  side.adult === true ? `"${side.name}" (adult)` : `"${side.name}"`;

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
    it.todo(
      `${c.kind}: ${sideLabel(c.a)} and ${sideLabel(c.b)} ${c.same ? 'share a key' : 'stay apart'}: ${c.why}`,
    );
  }
  it.todo('a live and a film category of the same name stay apart: same kind only');
  it.todo('a name with no topic word and no tag ("|||", "- -") has no key: null, never grouped');
  it.todo(
    'the classifier returns its unclaimed words (CategoryClassification.unclaimed, folded, in name order); its tags, matches and notSure are unchanged',
  );
  it.todo('the key depends on MatchingRules: other content-language rules give other keys');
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
    it.todo(
      `${c.kind}: ${itemLabel(c.origin)} against ${itemLabel(c.candidate)}: ${c.level ?? 'no candidate'} (${c.why})`,
    );
  }
  it.todo(
    'item facts take prefixes and markers from the classifier, never language words: "The French Film" keeps "french" in its key and gets no fr fact from it',
  );
  it.todo('a name of quality and version words only ("HD", "MULTI 4K") gives no facts (null)');
  it.todo(
    'the year is item.year when set, else the last 1900–2099 word, only if another word remains',
  );
  it.todo('live items take no year: "Channel 2019" keeps 2019 as a word');
  it.todo('langFacts are in LANG_TAGS order with no repeats');
  it.todo('compareItems of two kinds (a movie against a series) is null');
});

describe('episodes and ties (ADR-0020 §2.3, §2.4)', () => {
  it.todo(
    'an episode is found through its series: the series compared as a film is (key, year), then the same season and number in its detail',
  );
  it.todo('another season or number is no candidate, whatever the episode titles say');
  it.todo('episode titles are never compared');
  it.todo(
    'two exact candidates in one account ("Channel A HD", "Channel A FHD") both stay, in the provider order',
  );
});
