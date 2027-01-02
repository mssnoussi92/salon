// The country of a channel (ADR-0020 §2.3; CORE-21c). `Channel 1` in Arabic is one channel in Morocco
// and another one in Tunisia: two channels found in two whole accounts are the same one for sure only
// when what is said of their countries agrees too. Two lists of one name agree by their key already
// (category-key.ts).
import { classifyCategory } from '../language/classify.ts';
import type { MatchingRules } from './types.ts';

/** The countries that a text names, by its code or its words (`MA: …`, `AR | MAROC`). */
function countriesIn(text: string, rules: MatchingRules): readonly string[] {
  const { places, unclaimed } = classifyCategory(text, 'live', rules.language);
  if (places.length > 0) return places;
  // The code said the language (`AR`): the words after it may say the country.
  return classifyCategory(unclaimed.join(' '), 'live', rules.language).places;
}

/**
 * Its name's countries, else those of the lists it is in; empty: nobody says one. Some countries have no
 * rule, and say none (`FR | BELGIQUE`).
 *
 *   countriesOf('MA: Channel 1', ['AR | SPORT'], MATCHING_RULES) // ['ma']
 *   countriesOf('Channel 1', ['AR | MAROC'], MATCHING_RULES)     // ['ma']
 */
export function countriesOf(
  name: string,
  lists: readonly string[],
  rules: MatchingRules,
): readonly string[] {
  const own = countriesIn(name, rules);
  if (own.length > 0) return own;
  return [...new Set(lists.flatMap((list) => countriesIn(list, rules)))].sort();
}

/**
 * What the countries of two channels say: the `same`, `another` one, `unsaid` on both sides, or
 * `unsure` (one side says none, or only some are shared). Symmetric.
 */
export function compareCountries(
  a: readonly string[],
  b: readonly string[],
): 'same' | 'another' | 'unsaid' | 'unsure' {
  if (a.length === 0 && b.length === 0) return 'unsaid';
  if (a.length === 0 || b.length === 0) return 'unsure';
  if (!a.some((country) => b.includes(country))) return 'another';
  return a.join() === b.join() ? 'same' : 'unsure';
}
