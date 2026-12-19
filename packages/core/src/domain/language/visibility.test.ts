// The one visibility rule (CORE-18b; ADR-0019 §2–§4): its order, the switches, "not sure", the
// defaults before the household has chosen, the review groups, the name snapshot and the matching
// of overrides after a renumbering. Placeholder names only (AGENTS.md rule 2, ADR-0001).
import { describe, expect, it } from 'vitest';
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import type { ContentLanguageSelection } from '../language-prefs.ts';
import type { CategoryPref } from '../library.ts';
import { parseLibraryKey, type LibraryKey } from '../ids/index.ts';
import { classifyCategory } from './classify.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import {
  DEFAULT_CONTENT_LANGUAGES,
  REVIEW_GROUPS,
  categoryNameSnapshot,
  isCategoryVisible,
  matchOverrides,
  meetsSelection,
  reviewGroup,
} from './visibility.ts';

const NONE_ON: ContentLanguageSelection = { fr: false, ar: false, en: false, sub: false };
const ONLY = (key: keyof ContentLanguageSelection): ContentLanguageSelection => ({
  ...NONE_ON,
  [key]: true,
});

const LIBRARY = parseLibraryKey('xtream:http://provider.example:8080') as LibraryKey;

const facts = (langTags: readonly LangTag[], adult = false) => ({ adult, langTags });

function pref(categoryId: string, nameSnapshot: string, extra: Partial<CategoryPref> = {}) {
  const value: CategoryPref = {
    libraryKey: LIBRARY,
    kind: 'movie',
    categoryId,
    visibility: 'hide',
    nameSnapshot,
    reason: 'user',
    updatedAt: 1,
    ...extra,
  };
  return value;
}

const named = (id: string, name: string) => ({ id, name });

describe('isCategoryVisible: ADR-0019 §2, in order', () => {
  it('1. an adult category stays hidden unless "Show adult categories" is on, whatever else says', () => {
    expect(isCategoryVisible(facts(['fr'], true), null, undefined, false)).toBe(false);
    expect(isCategoryVisible(facts([], true), null, 'show', false)).toBe(false);
    expect(isCategoryVisible(facts(['fr'], true), DEFAULT_CONTENT_LANGUAGES, 'show', false)).toBe(
      false,
    );
    // Switched on, the adult category goes through the other rules (US-49 AC2).
    expect(isCategoryVisible(facts([], true), null, undefined, true)).toBe(true);
    expect(isCategoryVisible(facts(['fr'], true), null, 'hide', true)).toBe(false);
    expect(isCategoryVisible(facts(['other'], true), null, undefined, true)).toBe(false);
  });

  it('2. otherwise a user override wins, over the tags and the switches', () => {
    expect(isCategoryVisible(facts(['other']), DEFAULT_CONTENT_LANGUAGES, 'show', false)).toBe(
      true,
    );
    expect(isCategoryVisible(facts(['fr']), DEFAULT_CONTENT_LANGUAGES, 'hide', false)).toBe(false);
    expect(isCategoryVisible(facts([]), NONE_ON, 'hide', false)).toBe(false);
    expect(isCategoryVisible(facts(['other']), NONE_ON, 'show', false)).toBe(true);
  });

  it('3. otherwise a category with no tag ("not sure") is shown, even with every switch off', () => {
    expect(isCategoryVisible(facts([]), NONE_ON, undefined, false)).toBe(true);
    expect(isCategoryVisible(facts([]), null, undefined, false)).toBe(true);
  });

  it('4. otherwise the tags must meet a switch that is on; `other` alone never does', () => {
    expect(isCategoryVisible(facts(['other']), DEFAULT_CONTENT_LANGUAGES, undefined, false)).toBe(
      false,
    );
    expect(isCategoryVisible(facts(['other', 'sub']), ONLY('sub'), undefined, false)).toBe(true);
    expect(isCategoryVisible(facts(['other', 'sub']), ONLY('fr'), undefined, false)).toBe(false);
    expect(isCategoryVisible(facts(['fr', 'ar']), ONLY('ar'), undefined, false)).toBe(true);
    expect(isCategoryVisible(facts(['fr']), NONE_ON, undefined, false)).toBe(false);
  });
});

describe('the switches (ADR-0019 §2 rule 4, US-63 AC3)', () => {
  // Français → fr; العربية → ar and dub-ar; English → en; Subtitled → sub.
  const MET_BY: Readonly<Record<keyof ContentLanguageSelection, readonly LangTag[]>> = {
    fr: ['fr'],
    ar: ['ar', 'dub-ar'],
    en: ['en'],
    sub: ['sub'],
  };

  it.each(Object.entries(MET_BY))('%s alone meets exactly %j', (key, tags) => {
    const selection = ONLY(key as keyof ContentLanguageSelection);
    for (const tag of LANG_TAGS) {
      expect(meetsSelection([tag], selection), tag).toBe(tags.includes(tag));
      expect(isCategoryVisible(facts([tag]), selection, undefined, false), tag).toBe(
        tags.includes(tag),
      );
    }
  });

  it('no tag and `other` meet no switch', () => {
    expect(meetsSelection([], DEFAULT_CONTENT_LANGUAGES)).toBe(false);
    expect(meetsSelection(['other'], DEFAULT_CONTENT_LANGUAGES)).toBe(false);
  });
});

describe('before the household has chosen (selection null)', () => {
  it('the defaults are the household answer: all four switches on (ADR-0019 §4, US-63 AC2)', () => {
    expect(DEFAULT_CONTENT_LANGUAGES).toEqual({ fr: true, ar: true, en: true, sub: true });
  });

  it('null decides exactly as the defaults, for every tag set', () => {
    const sets: LangTag[][] = [
      [],
      ...LANG_TAGS.map((tag) => [tag]),
      ['other', 'sub'],
      ['fr', 'en'],
    ];
    for (const tags of sets) {
      expect(isCategoryVisible(facts(tags), null, undefined, false), tags.join()).toBe(
        isCategoryVisible(facts(tags), DEFAULT_CONTENT_LANGUAGES, undefined, false),
      );
    }
  });

  it("never empties a list because no choice exists: only `other`-only and adult rows go (US-63 AC4's names)", () => {
    const rows: [string, CatalogueKind, boolean][] = [
      ['FR | Action', 'movie', true],
      ['French Movies | أفلام فرنسية', 'movie', true],
      ['Tunisia تونس', 'live', true],
      ['Turkish Series [مترجم]', 'series', true],
      ['English Sub', 'series', true],
      ['Cartoons [مدبلج]', 'series', true],
      ['Kids [AR-DUB]', 'series', true],
      ['Series MODBLJ', 'series', true],
      ['DE | Filme', 'movie', false],
      ['Germany', 'live', false],
      ['Kids', 'movie', true],
      ['Anime', 'series', true],
    ];
    const shown = rows.filter(([name, kind]) => {
      const { tags } = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
      return isCategoryVisible(facts(tags), null, undefined, false);
    });
    expect(shown.map(([name]) => name)).toEqual(
      rows.filter(([, , visible]) => visible).map(([name]) => name),
    );
  });

  it('"English Sub" follows Subtitled, not English; the dubbed ones follow العربية', () => {
    const tagsOf = (name: string) => classifyCategory(name, 'series', CONTENT_LANGUAGE_RULES).tags;
    expect(isCategoryVisible(facts(tagsOf('English Sub')), ONLY('en'), undefined, false)).toBe(
      false,
    );
    expect(isCategoryVisible(facts(tagsOf('English Sub')), ONLY('sub'), undefined, false)).toBe(
      true,
    );
    expect(isCategoryVisible(facts(tagsOf('Cartoons [مدبلج]')), ONLY('ar'), undefined, false)).toBe(
      true,
    );
  });
});

describe('reviewGroup: the classifier result, never the tick (ADR-0019 §4, UX §4.17)', () => {
  it('groups in the order Your languages, Not sure, Other languages', () => {
    expect(REVIEW_GROUPS).toEqual(['yours', 'not-sure', 'other']);
  });

  it('no tag → not sure; only `other` → other; any household tag → yours', () => {
    expect(reviewGroup([])).toBe('not-sure');
    expect(reviewGroup(['other'])).toBe('other');
    expect(reviewGroup(['other', 'other'])).toBe('other');
    for (const tag of LANG_TAGS.filter((t) => t !== 'other')) {
      expect(reviewGroup([tag]), tag).toBe('yours');
      expect(reviewGroup(['other', tag]), tag).toBe('yours');
    }
  });
});

describe('categoryNameSnapshot', () => {
  it('folds case, accents, punctuation and Arabic forms (ADR-0019 §7 steps 1–7)', () => {
    expect(categoryNameSnapshot('FR | Action')).toBe('fr action');
    expect(categoryNameSnapshot('fr - ACTION')).toBe('fr action');
    expect(categoryNameSnapshot('Séries  [مُترجَم]')).toBe('series مترجم');
    expect(categoryNameSnapshot('French Movies | أفلام فرنسية')).toBe('french movies افلام فرنسيه');
  });

  it('keeps no article-free extras, is stable when folded again, and can be empty', () => {
    expect(categoryNameSnapshot('المكتبة')).toBe('المكتبه');
    for (const name of ['FR | Action', 'Tunisia تونس', 'Kids [AR-DUB]', 'Æsop & Œuvre']) {
      const once = categoryNameSnapshot(name);
      expect(categoryNameSnapshot(once), name).toBe(once);
    }
    expect(categoryNameSnapshot(' | - ')).toBe('');
  });
});

describe('matchOverrides (ADR-0019 §3, US-63 AC9)', () => {
  it('applies an override to the category with its ID', () => {
    const hide = pref('10', 'example action');
    const matched = matchOverrides([named('10', 'Example Action'), named('11', 'Other')], [hide]);
    expect([...matched]).toEqual([['10', hide]]);
  });

  it('matches an override whose ID is gone by its name snapshot (the panel renumbered)', () => {
    const hide = pref('10', categoryNameSnapshot('FR | Example'));
    const matched = matchOverrides([named('7', 'Other'), named('99', 'fr - example')], [hide]);
    expect([...matched]).toEqual([['99', hide]]);
  });

  it('never moves an override whose category is still there', () => {
    const hide = pref('10', 'example');
    const matched = matchOverrides([named('10', 'Example'), named('11', 'Example')], [hide]);
    expect([...matched]).toEqual([['10', hide]]);
  });

  it('a category with an override of its own keeps it; an orphan takes the next one of that name', () => {
    const own = pref('20', 'example', { visibility: 'show', updatedAt: 5 });
    const orphan = pref('10', 'example', { updatedAt: 9 });
    const matched = matchOverrides(
      [named('20', 'Example'), named('21', 'Example'), named('22', 'Example')],
      [own, orphan],
    );
    expect(matched.get('20')).toBe(own);
    expect(matched.get('21')).toBe(orphan);
    expect(matched.has('22')).toBe(false);
  });

  it('same-named orphans go newest first, in the list order', () => {
    const older = pref('1', 'kids', { visibility: 'show', updatedAt: 1 });
    const newer = pref('2', 'kids', { visibility: 'hide', updatedAt: 2 });
    const matched = matchOverrides([named('30', 'Kids'), named('31', 'KIDS')], [older, newer]);
    expect(matched.get('30')).toBe(newer);
    expect(matched.get('31')).toBe(older);
  });

  it('an empty snapshot never matches by name, and a stored snapshot is folded again', () => {
    const empty = pref('1', '');
    const raw = pref('2', 'FR | Example');
    const matched = matchOverrides([named('40', '|'), named('41', 'fr example')], [empty, raw]);
    expect([...matched]).toEqual([['41', raw]]);
  });

  it('of two records for one ID, the newest applies', () => {
    const older = pref('10', 'example', { visibility: 'show', updatedAt: 1 });
    const newer = pref('10', 'example', { visibility: 'hide', updatedAt: 2 });
    expect(matchOverrides([named('10', 'Example')], [newer, older]).get('10')).toBe(newer);
    expect(matchOverrides([named('10', 'Example')], [older, newer]).get('10')).toBe(newer);
  });

  it('with no overrides nothing matches', () => {
    expect(matchOverrides([named('1', 'Example')], []).size).toBe(0);
  });
});
