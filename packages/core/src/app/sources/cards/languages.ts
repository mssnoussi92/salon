// The languages of a card (CORE-20; DESIGN.md §5), pure: its chips say what is behind it, and the copy
// it opens is chosen by them (./best.ts).
import { itemFactsOf, LANG_TAGS, type LangTag } from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import type { TitleCard } from './types.ts';

/** The languages of a copy: what its name says, else its category (ADR-0020 §2.2). */
export const languagesOf = ({ item, langHint }: AccountItem): readonly LangTag[] =>
  itemFactsOf(item, langHint)?.langFacts ?? langHint;

/** The languages of all its copies, each once, in the order of the chips. */
export function cardLanguages({ sources }: TitleCard): readonly LangTag[] {
  const found = new Set(sources.flatMap(languagesOf));
  return LANG_TAGS.filter((tag) => found.has(tag));
}
