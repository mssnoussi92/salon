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
import { someOf, type TitleFacts } from './facts.ts';
import { RULES, type FileHeader } from './rows.ts';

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

/** Each set of tags once, by its bits in the file. */
const TAGS_OF = Array.from({ length: 1 << LANG_TAGS.length }, (_, bits) => someOf(LANG_TAGS, bits));

/** Gives the tags of a title of an index, the one at this position. */
export type LangTagsOf = (kind: CatalogueKind, item: ItemSummary, at: number) => readonly LangTag[];

/**
 * The same, without reading its name again: the file has the tags of each title, by this rule
 * (`factOf`), and a search of about twenty accounts gives thousands of titles for each letter. Not of a
 * file made before the rules last changed, nor of one of format 1: there the name says them.
 */
export function langTagsIn(
  { categories, rules }: Pick<FileHeader, 'categories' | 'rules'>,
  positions: Uint32Array,
  facts: TitleFacts | undefined,
): LangTagsOf {
  const isByTheseRules = rules?.titles === RULES.titles && rules.languages === RULES.languages;
  if (facts === undefined || !isByTheseRules) return langTagsAmong(categories);
  const bitsAt = new Uint8Array(positions.length);
  for (let row = 0; row < positions.length; row += 1) {
    bitsAt[positions[row] as number] = facts.languages[row] as number;
  }
  return (_kind, _item, at) => TAGS_OF[bitsAt[at] as number] ?? [];
}
