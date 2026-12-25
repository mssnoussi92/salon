// What puts two copies of a film or a series on one card (CORE-20; ADR-0020 §13; OD-24 item 2:
// "the title and the year agree"). One rule for the grids, the search and Home. The title is the one
// the lists show (US-29's clean title), so two copies that are shown alike are always one card. It is
// wider than `compareItems`' `exact`, which stays the rule of what may start by itself after a failure
// (ADR-0020 §3.3): a card may hold a French and an English copy, and the player still never changes
// the language alone.
import { LANG_TAGS, type ItemSummary, type LangTag } from '../catalogue.ts';
import { readItemSignals } from '../language/name-reader.ts';
import { cleanTitle } from '../text/clean-title.ts';
import { foldWords } from '../text/normalise.ts';
import { itemFactsOf } from './item-facts.ts';
import { ITEM_MATCHING_RULES } from './rules.ts';
import type { ItemMatchFacts, ItemMatchingRules } from './types.ts';

/** What a card reads of a copy: its raw name, and the title and the year its list shows. */
export type CardItem = Pick<ItemSummary, 'kind' | 'name' | 'title' | 'year'>;

/** What a copy needs to share a card. */
export interface CardMatch {
  /** Only copies with the same key may share a card. Two kinds never have the same. */
  readonly key: string;
  /**
   * The year is known: the key is the title and the year, and every copy that has it is the same
   * film, whatever its account, its language or its quality. Else the title is all there is, and two
   * films may share it: the key holds the languages too, and a card takes such a copy only from an
   * account that has just one (core/app/sources/cards/join.ts).
   */
  readonly dated: boolean;
  /** The title alone, as `key` holds it: what a dated copy and an undated one may have in common. */
  readonly title: string;
}

/** They join a category's tags, where a language in the name takes their place. */
const MARKERS: readonly LangTag[] = ['sub', 'dub-ar'];

/**
 * The languages and the markers that a copy's own name says, wherever they stand: a code in front, a
 * marker, and what its clean title lost (`[FR]`, `(French)`, `- FR`, `VF`; US-29 AC2).
 *
 * The second reading costs six times the first, so it is for the names that lost a word which the
 * first can't explain: not for `FR - Larkhollow HD`.
 */
export function nameLanguagesOf(
  { name, title, year }: CardItem,
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): readonly LangTag[] {
  const words = readItemSignals(name, rules.language);
  const said = new Set(words.flatMap(({ match }) => match?.tag ?? []));
  if (name !== title) {
    const kept = new Set([...foldWords(title), ...rules.match.qualityWords]);
    if (words.some(({ word, match }) => match === undefined && !kept.has(word))) {
      for (const tag of cleanTitle(name, year).langTags) said.add(tag);
    }
  }
  return LANG_TAGS.filter((tag) => said.has(tag));
}

/**
 * The languages of a copy, to choose and to match by (ADR-0020 §2.2 item 3): its name's own when it
 * names one, else its category's, with the name's markers either way.
 */
export function copyLanguagesOf(
  item: CardItem,
  categoryTags: readonly LangTag[],
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): readonly LangTag[] {
  const said = nameLanguagesOf(item, rules);
  if (said.some((tag) => !MARKERS.includes(tag))) return said;
  return LANG_TAGS.filter((tag) => said.includes(tag) || categoryTags.includes(tag));
}

/** The title and the year that the lists show, read by the words of ADR-0020 §2.2 once more. */
function shownFactsOf(
  { kind, title, year }: CardItem,
  rules: ItemMatchingRules,
): ItemMatchFacts | null {
  const shown = { kind, name: title, ...(year === undefined ? {} : { year }) };
  return itemFactsOf(shown, [], rules);
}

/**
 * The facts of a film or a series as a card reads it, for `compareItems`: `Larkhollow [FR] (2021)`
 * is `Larkhollow (2021)` in French, which its raw name (`itemFactsOf`) doesn't say.
 */
export function titleFactsOf(
  item: CardItem,
  categoryTags: readonly LangTag[],
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): ItemMatchFacts | null {
  const facts = shownFactsOf(item, rules);
  return facts === null
    ? null
    : { ...facts, langFacts: copyLanguagesOf(item, categoryTags, rules) };
}

/**
 * The card of a film or a series; null when nothing is left to agree on (`FHD`, no year).
 *
 *   `Larkhollow (2021)`, `FR: Larkhollow 2021`, `Larkhollow [FR] (2021)`, `Larkhollow (2021) HDR10`
 *   // → `movie|larkhollow|2021`
 *   `Larkhollow`, `Larkhollow 4K` // → `movie|larkhollow||`, not dated: never with the ones above
 *   `Example Series S01`, `Example Series S02` // → two titles, so two cards
 *
 * The clean title is read by the words of ADR-0020 §2.2 once more: in doubt a title keeps a code, a
 * marker or a year (`Fr - Larkhollow`, `Larkhollow VOSTFR 2021` where no field gives the year), and a
 * card doesn't need them.
 */
export function cardMatchOf(
  item: CardItem,
  categoryTags: readonly LangTag[],
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): CardMatch | null {
  const { kind, title, year } = item;
  const facts = shownFactsOf(item, rules);
  if (facts?.year !== undefined) {
    return { key: `${kind}|${facts.key}|${String(facts.year)}`, dated: true, title: facts.key };
  }
  if (facts !== null) {
    const languages = copyLanguagesOf(item, categoryTags, rules).join(',');
    return { key: `${kind}|${facts.key}||${languages}`, dated: false, title: facts.key };
  }
  // `Backup (2021)`: a title of quality words, and a year all the same.
  const words = foldWords(title).join(' ');
  return year === undefined || words === ''
    ? null
    : { key: `${kind}|${words}|${String(year)}`, dated: true, title: words };
}
