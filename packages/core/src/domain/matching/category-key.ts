// A category's key across saved accounts (ADR-0020 §2.1; CORE-19b): equal keys group in grouped
// Live TV, and the finder reads only the categories whose key equals one of the origin's. Built on
// CORE-18a's classifier: the words no rule consumed are the topic words.
//
// Exact keys only: the topic words must be equal as a set, so `Sports` and `Sports HD` stay apart
// (no quality word is dropped from a category name) and a partial name never merges.
import { LANG_TAGS } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { MATCHING_RULES } from './all-rules.ts';
import type { CategoryKeyInput, CategoryMatchKey, MatchingRules } from './types.ts';

/**
 * A word in Arabic script: the Arabic blocks, its supplement and extended-A, and the presentation
 * forms (written as code-point ranges: no Unicode property escapes before Chromium 79's floor).
 */
const ARABIC_WORD = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

/** A word in Latin script, once folded: a–z, or a Latin letter the fold keeps (ø, ł, đ). */
const LATIN_WORD = /[a-zÀ-ɏḀ-ỿ]/;

/** Between the key's fields: a character the fold always splits on, so no word can hold it. */
const FIELD = '|';

/**
 * The topic words (ADR-0020 §2.1 items 3 and 4): each once, sorted. When they hold both Latin and
 * Arabic words, the Arabic ones go: a bilingual name is a translation (`Sports | رياضة` and
 * `Sports` share a key). Words in neither script, such as digits, stay (`Sports 2 | رياضة 2` keeps
 * `2`, so it groups with `Sports 2`, not with `Sports`).
 */
function topicWords(unclaimed: readonly string[]): string[] {
  let words = Array.from(new Set(unclaimed));
  const arabic = words.filter((word) => ARABIC_WORD.test(word));
  if (arabic.length > 0 && words.some((word) => !ARABIC_WORD.test(word) && LATIN_WORD.test(word))) {
    words = words.filter((word) => !arabic.includes(word));
  }
  return words.sort();
}

/**
 * The category key (ADR-0020 §2.1): the kind, the adult flag, the language tags, the countries and
 * languages that the tags don't say, and the topic words. Null when the name has no topic word and
 * the category no tag: never grouped.
 *
 *   categoryKeyOf({ kind: 'live', name: 'FR | Sports', adult: false, langTags: ['fr'] })
 *   categoryKeyOf({ kind: 'live', name: 'French Sports', adult: false, langTags: ['fr'] }) // equal
 *   categoryKeyOf({ kind: 'live', name: 'TR • Sports', adult: false, langTags: ['other'] })
 *   categoryKeyOf({ kind: 'live', name: 'DE | Sports', adult: false, langTags: ['other'] }) // differs
 *   categoryKeyOf({ kind: 'live', name: '|||', adult: false, langTags: [] })              // null
 *
 * The tags are the category's own (`Category.langTags`, what the worker stored); the places and the
 * topic words are read from the name again, with `rules.language`. The key's text is this module's:
 * only equality counts, and it is stored nowhere, so another release may write it another way.
 */
export function categoryKeyOf(
  category: CategoryKeyInput,
  rules: MatchingRules = MATCHING_RULES,
): CategoryMatchKey | null {
  const { unclaimed, places } = classifyCategory(category.name, category.kind, rules.language);
  const topics = topicWords(unclaimed);
  const tags = LANG_TAGS.filter((tag) => category.langTags.includes(tag));
  if (topics.length === 0 && tags.length === 0) return null;
  return [
    category.kind,
    category.adult ? 'adult' : '',
    tags.join(','),
    places.join(','),
    topics.join(' '),
  ].join(FIELD);
}
