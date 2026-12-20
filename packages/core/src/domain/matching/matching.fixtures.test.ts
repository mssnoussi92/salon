// The matcher over QA-02b's three overlapping catalogues (packages/test-fixtures/accounts): every
// case of MOCK_CASES gets the level ADR-0020 §2.3 gives it, which QA-02b could only state
// (its open point 2: UNVERIFIED until CORE-19b). Category tags come from CORE-18a's classifier, as
// the data worker stores them. Placeholder names only ("Example …", "مثال").
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { categoryKeyOf } from './category-key.ts';
import { compareEpisodeCopies, compareItems, rankCandidates } from './compare.ts';
import { itemFactsOf } from './item-facts.ts';
import type { CategoryMatchKey, ItemMatchFacts, MatchLevel } from './types.ts';

/** What this test reads of the fixtures (packages/test-fixtures/accounts/catalogues.ts). */
interface FixtureItem {
  readonly id: number;
  readonly name: string;
  readonly year?: number;
  readonly work?: string;
  readonly seasons?: readonly number[];
}
interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly FixtureItem[];
}
interface FixtureCatalogue {
  readonly live: readonly FixtureCategory[];
  readonly vod: readonly FixtureCategory[];
  readonly series: readonly FixtureCategory[];
}
interface Fixtures {
  readonly MOCK_CATALOGUES: readonly string[];
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<Record<string, FixtureCatalogue>>;
  readonly MOCK_CASES: readonly { readonly id: string; readonly works: readonly string[] }[];
}

/** One item as another account's finder would see it: its facts, its category's key and tags. */
interface Copy {
  /** `a611001`: the account, then the provider's ID. */
  readonly ref: string;
  readonly account: string;
  readonly kind: CatalogueKind;
  readonly item: FixtureItem;
  readonly category: string;
  readonly tags: readonly LangTag[];
  readonly facts: ItemMatchFacts;
}

let fixtures: Fixtures;
/** Every category's key, by `a6110`. */
const categoryKeys = new Map<string, CategoryMatchKey | null>();
/** Every item, by `a611001`. */
const copies = new Map<string, Copy>();

beforeAll(async () => {
  // Test files may import the fixtures (depcruise `fixtures-in-tests-only`); read at run time, as
  // conditions.test.ts reads the provider harness, so the core's types don't take in the package.
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/catalogues.ts');
  for (const account of fixtures.MOCK_CATALOGUES) {
    const catalogue = fixtures.MOCK_ACCOUNT_CATALOGUES[account];
    if (catalogue === undefined) throw new Error(`no catalogue ${account}`);
    const lists: readonly (readonly [CatalogueKind, readonly FixtureCategory[]])[] = [
      ['live', catalogue.live],
      ['movie', catalogue.vod],
      ['series', catalogue.series],
    ];
    for (const [kind, categories] of lists) {
      for (const category of categories) {
        const ref = `${account}${String(category.id)}`;
        const tags = classifyCategory(category.name, kind, CONTENT_LANGUAGE_RULES).tags;
        categoryKeys.set(
          ref,
          categoryKeyOf({ kind, name: category.name, adult: false, langTags: tags }),
        );
        for (const item of category.items) {
          const { name, year } = item;
          const facts = itemFactsOf({ kind, name, ...(year === undefined ? {} : { year }) }, tags);
          if (facts === null) throw new Error(`no facts for ${name}`);
          const itemRef = `${account}${String(item.id)}`;
          copies.set(itemRef, { ref: itemRef, account, kind, item, category: ref, tags, facts });
        }
      }
    }
  }
});

const copy = (ref: string): Copy => {
  const found = copies.get(ref);
  if (found === undefined) throw new Error(`no item ${ref}`);
  return found;
};

const level = (a: string, b: string): MatchLevel | null => {
  const one = compareItems(copy(a).facts, copy(b).facts);
  expect(compareItems(copy(b).facts, copy(a).facts), `${b} against ${a}`).toBe(one);
  return one;
};

/** Every category of the three accounts, grouped as grouped Live TV and the finder see them. */
const CATEGORY_GROUPS: readonly (readonly string[])[] = [
  ['a6110', 'b6210', 'c6310'],
  ['a6111', 'b6211'],
  ['a6112', 'c6312'],
  ['a6113', 'b6213', 'c6313'],
  ['a6114', 'c6314'],
  ['a6115', 'b6214'],
  ['b6212'],
  ['c6311'],
  ['a6140', 'b6240', 'c6340'],
  ['a6141', 'c6342'],
  ['a6142', 'b6242'],
  ['a6143', 'c6343'],
  ['c6341'],
  ['a6170', 'b6270', 'c6370'],
  ['a6171', 'b6271'],
];

/** The levels each case states (MOCK_CASES' notes), between two copies: [case, a, b, level]. */
const LEVELS: readonly (readonly [string, string, string, MatchLevel | null])[] = [
  ['same-everywhere', 'a611001', 'b621001', 'exact'],
  ['same-everywhere', 'a611001', 'b621002', 'exact'],
  ['same-everywhere', 'a611001', 'c631001', 'exact'],
  ['same-everywhere', 'a611003', 'b621003', 'exact'],
  ['same-everywhere', 'a611003', 'c631003', 'exact'],
  ['same-everywhere', 'a611301', 'b621301', 'exact'],
  ['same-everywhere', 'a611301', 'c631301', 'exact'],
  ['other-feed', 'a611002', 'c631002', 'exact'],
  ['other-feed', 'a611002', 'a611001', null],
  ['other-feed', 'c631002', 'b621001', null],
  ['accents-and-case', 'a614002', 'b624002', 'exact'],
  ['digits', 'a611101', 'b621102', null],
  ['digits', 'a611101', 'b621101', 'exact'],
  ['digits', 'a614201', 'b624201', 'exact'],
  ['digits', 'a614202', 'b624202', 'exact'],
  ['digits', 'a614201', 'b624202', null],
  ['digits', 'a614202', 'b624203', null],
  ['other-language', 'a614101', 'b624004', 'differs'],
  ['other-language', 'a614101', 'c634201', 'exact'],
  ['other-language', 'a611201', 'a611101', 'differs'],
  ['other-language', 'a611201', 'b621101', 'differs'],
  ['other-language', 'a611201', 'c631201', 'exact'],
  ['year-unknown', 'a614004', 'b624003', 'likely'],
  ['year-unknown', 'a617001', 'c637001', 'likely'],
  ['year-unknown', 'a617001', 'b627001', 'exact'],
  ['year-unknown', 'a617002', 'c637002', 'likely'],
  ['year-in-name', 'a614001', 'b624001', 'exact'],
  ['year-in-name', 'a614001', 'c634001', 'exact'],
  ['year-in-name', 'a614301', 'c634301', 'exact'],
  ['ambiguous-pair', 'a614003', 'b624005', 'likely'],
  ['remake', 'a614003', 'c634002', null],
  ['arabic-forms', 'a611302', 'c631302', 'exact'],
  ['mixed-script', 'a611501', 'b621401', 'exact'],
  ['mixed-script', 'a611401', 'c631401', 'exact'],
  ['category-miss', 'a614002', 'c634101', 'likely'],
  ['category-miss', 'a611103', 'b621201', 'likely'],
  ['episodes', 'a617101', 'b627101', 'exact'],
];

describe("QA-02b's catalogues: category keys (ADR-0020 §2.1)", () => {
  it('every category has a key, and they group as the cases say', () => {
    const listed = CATEGORY_GROUPS.flat();
    expect([...categoryKeys.keys()].sort()).toEqual([...listed].sort());
    const keyOfGroup = CATEGORY_GROUPS.map((group) => {
      const keys = new Set(group.map((ref) => categoryKeys.get(ref)));
      expect(keys.size, group.join(', ')).toBe(1);
      const [key] = [...keys];
      expect(key, group.join(', ')).not.toBeNull();
      return key;
    });
    expect(new Set(keyOfGroup).size).toBe(CATEGORY_GROUPS.length);
  });

  it("category-miss: the finder's categories don't hold Étrange in c or Sport 3 in b", () => {
    // c files Étrange under "France Example Films" (no tag on films), not with a's "FR | Example Films".
    expect(categoryKeys.get(copy('c634101').category)).not.toBe(
      categoryKeys.get(copy('a614002').category),
    );
    // b files Sport 3 under "Example Sports HD", not with a's "FR | Example Sports".
    expect(categoryKeys.get(copy('b621201').category)).not.toBe(
      categoryKeys.get(copy('a611103').category),
    );
  });
});

describe("QA-02b's catalogues: the levels MOCK_CASES states (ADR-0020 §2.2, §2.3)", () => {
  it('every case is checked here', () => {
    const checked = new Set([...LEVELS.map(([id]) => id), 'tie', 'one-account-only']);
    for (const c of fixtures.MOCK_CASES) {
      if (c.id === 'other-container') continue; // a playback case: nothing to match
      expect(checked.has(c.id), c.id).toBe(true);
    }
  });

  for (const [id, a, b, expected] of LEVELS) {
    it(`${id}: ${a} against ${b}: ${expected ?? 'no candidate'}`, () => {
      expect(level(a, b)).toBe(expected);
    });
  }

  it("tie: b's two copies of Example Info are both exact, in the provider order", () => {
    const category = copy('b621001').category;
    const inCategory = [...copies.values()].filter((c) => c.category === category);
    const ranked = rankCandidates(copy('a611001').facts, inCategory, (c) => c.facts);
    expect(ranked.map((r) => [r.candidate.ref, r.level])).toEqual([
      ['b621001', 'exact'],
      ['b621002', 'exact'],
    ]);
  });

  it('one-account-only: no item of another account is a candidate', () => {
    for (const ref of ['a611005', 'a614005', 'b621302', 'b624203']) {
      const origin = copy(ref);
      const others = [...copies.values()].filter(
        (c) => c.account !== origin.account && c.kind === origin.kind,
      );
      expect(
        rankCandidates(origin.facts, others, (c) => c.facts),
        ref,
      ).toEqual([]);
    }
  });

  it("every pair of one work across accounts has a level, and no two works' copies are exact", () => {
    const all = [...copies.values()];
    const missed: string[] = [];
    const shared = new Set<string>();
    const levels = new Set<MatchLevel>();
    for (const one of all) {
      for (const other of all) {
        if (one.account === other.account || one.kind !== other.kind) continue;
        const found = compareItems(one.facts, other.facts);
        if (one.item.work === other.item.work) {
          if (found === null) missed.push(`${one.ref} / ${other.ref}`);
        } else if (found !== null) {
          shared.add([one.item.work, other.item.work].sort().join(' + '));
          levels.add(found);
        }
      }
    }
    expect(missed).toEqual([]);
    // Other works are never exact. Only two pairs share a title: the ambiguous films (one title,
    // two years) and Sport 1 with its German version.
    expect([...shared].sort()).toEqual(['sport-1 + sport-1-de', 'voyage-1984 + voyage-2019']);
    expect(levels.has('exact')).toBe(false);
  });

  it("episodes: a's and b's Saga at one place match; S3 is only in b, Detective's S1E3 only in a", () => {
    const places = (seasons: readonly number[]): string[] =>
      seasons.flatMap((count, s) =>
        Array.from({ length: count }, (_, e) => `${String(s + 1)}:${String(e + 1)}`),
      );
    const at = (ref: string, place: string) => {
      const [season, number] = place.split(':').map(Number) as [number, number];
      return { series: copy(ref).facts, season, number };
    };
    for (const [one, other] of [
      ['a617001', 'b627001'],
      ['a617101', 'b627101'],
    ] as const) {
      const otherPlaces = places(copy(other).item.seasons ?? []);
      for (const place of places(copy(one).item.seasons ?? [])) {
        const found = otherPlaces.includes(place)
          ? compareEpisodeCopies(at(one, place), at(other, place))
          : null;
        expect(found, `${one} ${place}`).toBe(otherPlaces.includes(place) ? 'exact' : null);
      }
    }
    expect(places(copy('b627001').item.seasons ?? [])).toContain('3:1');
    expect(places(copy('a617001').item.seasons ?? [])).not.toContain('3:1');
    expect(places(copy('b627101').item.seasons ?? [])).not.toContain('1:3');
    expect(compareEpisodeCopies(at('a617001', '1:2'), at('b627001', '1:3'))).toBeNull();
  });
});
