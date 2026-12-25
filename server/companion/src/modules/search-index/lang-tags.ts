// The languages of a title in an index (ADR-0019 §5; US-29): those of its categories, and those that
// the clean title took off its name, as the cards of a list read them. One rule for the chips of a
// search's results (search.ts) and for the lists a smart category asks (facts.ts, US-64): a filter
// "in French" finds what the FR chip is on.
import {
  cleanTitle,
  LANG_TAGS,
  type CatalogueKind,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import type { FileHeader } from './rows.ts';

type Categories = readonly Pick<FileHeader['categories'][number], 'kind' | 'id' | 'langTags'>[];

const keyOf = (kind: CatalogueKind, categoryId: string): string => `${kind}:${categoryId}`;

/** A channel's title keeps its codes: it says no language of its own. */
const ownTagsOf = ({ kind, name, title, year }: ItemSummary): readonly LangTag[] =>
  kind === 'live' || name === title ? [] : cleanTitle(name, year).langTags;

/** Gives the tags of a title among these categories, each once, in the order of `LANG_TAGS`. */
export function langTagsAmong(
  categories: Categories,
): (kind: CatalogueKind, item: ItemSummary) => readonly LangTag[] {
  const tagsIn = new Map<string, readonly LangTag[]>();
  for (const { kind, id, langTags } of categories) {
    if (langTags.length > 0) tagsIn.set(keyOf(kind, id), langTags);
  }
  return (kind, item) => {
    const tags = new Set(ownTagsOf(item));
    for (const id of item.categoryIds) {
      for (const tag of tagsIn.get(keyOf(kind, id)) ?? []) tags.add(tag);
    }
    return LANG_TAGS.filter((tag) => tags.has(tag));
  };
}
