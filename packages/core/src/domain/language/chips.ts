// Language chips (CORE-18a; ADR-0019 §5; PRD MOV-05, US-29 AC2; UX §4.18).
import type { LangTag } from '../catalogue.ts';
import { LANGUAGE_CHIPS, type LanguageChip } from '../language-prefs.ts';

/** The chip of each tag; `other` gives none. */
const CHIP_OF_TAG: { readonly [T in LangTag]: LanguageChip | undefined } = {
  fr: 'FR',
  ar: 'AR',
  en: 'EN',
  sub: 'SUB',
  'dub-ar': 'DUB_AR',
  other: undefined,
};

/**
 * The chips for a set of tags, always in the order FR, AR, EN, SUB, DUB_AR, each at most once. Pass
 * an item's tags as they come: the union of its categories' tags plus any marker `cleanTitle` took
 * from its own name, repeats allowed. How many fit on a card is the UI's choice (US-29 AC2).
 *
 *   languageChips(['sub', 'other', 'fr', 'sub'])  // ['FR', 'SUB']
 */
export function languageChips(tags: readonly LangTag[]): LanguageChip[] {
  const present = new Set<LanguageChip | undefined>(tags.map((tag) => CHIP_OF_TAG[tag]));
  return LANGUAGE_CHIPS.filter((chip) => present.has(chip));
}
