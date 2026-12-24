// The languages of a card (CORE-20; DESIGN.md §5), pure: its chips say what is behind it, and the copy
// it opens is chosen by them (./best.ts).
import { LANG_TAGS, nameLanguagesOf, type LangTag } from '../../../domain/index.ts';
import type { TitleCard } from './types.ts';

/**
 * What the chips say of all its copies, each tag once, in their order: as for one account's item, its
 * category's tags and what its own name says (US-29 AC2).
 */
export function cardLanguages({ sources }: TitleCard): readonly LangTag[] {
  const found = new Set(
    sources.flatMap(({ item, langHint }) => [...langHint, ...nameLanguagesOf(item)]),
  );
  return LANG_TAGS.filter((tag) => found.has(tag));
}
