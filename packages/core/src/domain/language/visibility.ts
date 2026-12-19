// The one visibility rule (CORE-18b; ADR-0019 §2–§4; 03 §3.4.1, §4.10; PRD US-63 AC3, AC5, AC9,
// US-49 AC1, AC4): pure functions of a category's facts and the household's choices, shared by
// every list, Home and, from v0.2, the search exclusions. The ContentLanguageService
// (core/app/languages) holds the choices of the active provider host and calls these.
import type { Category, LangTag } from '../catalogue.ts';
import type { ContentLanguageSelection } from '../language-prefs.ts';
import type { CategoryPref } from '../library.ts';
import { foldWords } from '../text/normalise.ts';

/**
 * The four switches before the household has chosen on a host: all on, which is the household's
 * answer (OD-01; ADR-0019 §4, US-63 AC2). The lists use it until the first-run step is saved, so
 * they show every category in French, Arabic, English or with subtitles, plus the "not sure" ones:
 * no choice never means an empty list.
 */
export const DEFAULT_CONTENT_LANGUAGES: ContentLanguageSelection = {
  fr: true,
  ar: true,
  en: true,
  sub: true,
};

/** A user override of one category (ADR-0019 §3). */
export type CategoryVisibility = CategoryPref['visibility'];

/** What the rule reads of a category: whether it is adult (PAR-02 lite) and its language tags. */
export interface VisibilityFacts {
  readonly adult: boolean;
  /** `Category.langTags`: `[]` = "not sure". */
  readonly langTags: readonly LangTag[];
}

/** The switch each tag answers to (ADR-0019 §2 rule 4); `other` answers to none. */
const SWITCH_OF_TAG: { readonly [T in LangTag]: keyof ContentLanguageSelection | undefined } = {
  fr: 'fr',
  ar: 'ar',
  'dub-ar': 'ar',
  en: 'en',
  sub: 'sub',
  other: undefined,
};

/**
 * True when one of the tags meets a switch that is on: Français → `fr`; العربية → `ar` and `dub-ar`;
 * English → `en`; Subtitled → `sub`. Tags only `other` (or none) never meet it.
 */
export function meetsSelection(
  tags: readonly LangTag[],
  selection: ContentLanguageSelection,
): boolean {
  return tags.some((tag) => {
    const key = SWITCH_OF_TAG[tag];
    return key !== undefined && selection[key];
  });
}

/**
 * ADR-0019 §2, in this order:
 * 1. an adult category stays hidden unless "Show adult categories" is on (no choice can show it);
 * 2. otherwise a user override wins;
 * 3. otherwise a category with no tag is shown ("not sure": hiding kids' content is worse);
 * 4. otherwise it is shown when its tags meet the selection; tagged only `other`, it is hidden.
 *
 * `selection` null = the household hasn't chosen on this host yet: {@link DEFAULT_CONTENT_LANGUAGES}.
 *
 *   isCategoryVisible({ adult: false, langTags: ['other'] }, null, undefined, false)   // false
 *   isCategoryVisible({ adult: false, langTags: [] }, NONE_ON, undefined, false)       // true
 *   isCategoryVisible({ adult: true, langTags: ['fr'] }, null, 'show', false)          // false
 */
export function isCategoryVisible(
  category: VisibilityFacts,
  selection: ContentLanguageSelection | null,
  override: CategoryVisibility | undefined,
  showAdult: boolean,
): boolean {
  if (category.adult && !showAdult) return false;
  if (override !== undefined) return override === 'show';
  if (category.langTags.length === 0) return true;
  return meetsSelection(category.langTags, selection ?? DEFAULT_CONTENT_LANGUAGES);
}

/**
 * The review list's groups (ADR-0019 §4, UX §4.17), in their order on screen: **Your languages**
 * (a tag of the household's: `fr`, `ar`, `en`, `sub`, `dub-ar`), **Not sure** (no tag), **Other
 * languages** (only `other`).
 */
export const REVIEW_GROUPS = ['yours', 'not-sure', 'other'] as const;
export type ReviewGroup = (typeof REVIEW_GROUPS)[number];

/**
 * A category's group: the classifier's result, never the tick state or the switches, so ticking
 * or a switch never moves a row (ADR-0019 §4).
 */
export function reviewGroup(tags: readonly LangTag[]): ReviewGroup {
  if (tags.length === 0) return 'not-sure';
  return tags.some((tag) => tag !== 'other') ? 'yours' : 'other';
}

/**
 * A category name as `CategoryPref.nameSnapshot` keeps it: its words after ADR-0019 §7 steps 1–7
 * (case, accents, Arabic forms, punctuation folded), joined by one space. Two spellings of one name
 * (`FR | Action`, `fr - action`) give the same snapshot.
 *
 *   categoryNameSnapshot('French Movies | أفلام فرنسية')  // 'french movies افلام فرنسيه'
 */
export function categoryNameSnapshot(name: string): string {
  return foldWords(name).join(' ');
}

/**
 * Which stored override applies to each category of a list (ADR-0019 §3, US-63 AC9): an override
 * applies to the category with its ID; one whose ID is no longer in the list (the panel renumbered
 * its categories) applies to a category with the same name snapshot that has no override of its
 * own, the newest override first, in the list's order. An empty snapshot never matches by name.
 * Returns the matches by category ID; a category absent from the map follows the automatic rule.
 */
export function matchOverrides(
  categories: readonly Pick<Category, 'id' | 'name'>[],
  overrides: readonly CategoryPref[],
): Map<string, CategoryPref> {
  const byId = new Map<string, CategoryPref>();
  for (const pref of overrides) {
    const seen = byId.get(pref.categoryId);
    if (seen === undefined || pref.updatedAt > seen.updatedAt) byId.set(pref.categoryId, pref);
  }
  const matched = new Map<string, CategoryPref>();
  const present = new Set<string>();
  for (const category of categories) {
    present.add(category.id);
    const pref = byId.get(category.id);
    if (pref !== undefined) matched.set(category.id, pref);
  }

  /** The overrides whose category is gone, by their snapshot, newest first. */
  const orphans = new Map<string, CategoryPref[]>();
  const gone = [...byId.values()].filter((pref) => !present.has(pref.categoryId));
  gone.sort((a, b) => b.updatedAt - a.updatedAt);
  for (const pref of gone) {
    // Folded again: a snapshot stored by an older normaliser, or by hand, still compares.
    const key = categoryNameSnapshot(pref.nameSnapshot);
    if (key === '') continue;
    const list = orphans.get(key);
    if (list === undefined) orphans.set(key, [pref]);
    else list.push(pref);
  }
  if (orphans.size === 0) return matched;

  for (const category of categories) {
    if (matched.has(category.id)) continue;
    const pref = orphans.get(categoryNameSnapshot(category.name))?.shift();
    if (pref !== undefined) matched.set(category.id, pref);
  }
  return matched;
}
