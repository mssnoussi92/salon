// One search in one index (CMP-03b; ADR-0011 §2; ADR-0019 §5; PRD US-37 AC1, AC6, US-38): the
// request's words and choices in, the contract's results out. The matcher and its ranks are core's.
import {
  cleanTitle,
  LANG_TAGS,
  type CatalogueKind,
  type ItemSummary,
  type LangTag,
  type Result,
} from '@salon/core/domain';
import type { SearchHit, SearchRequest, SearchResults } from '@salon/core/ports';
import type { SearchMatch } from '@salon/core/search';
import type { OpenIndex } from './index-file.ts';
import type { FileHeader } from './rows.ts';
import type { FileProblem } from './types.ts';

/** ADR-0011 §2: "under 50 KB". 150 titles take 38 to 42 KB with names and pictures of usual length. */
export const ANSWER_BYTES = 50_000;

const keyOf = (kind: CatalogueKind, categoryId: string): string => `${kind}:${categoryId}`;

/** The tags of each category that has some. */
function tagsByCategory(categories: FileHeader['categories']): Map<string, readonly LangTag[]> {
  const tags = new Map<string, readonly LangTag[]>();
  for (const { kind, id, langTags } of categories) {
    if (langTags.length > 0) tags.set(keyOf(kind, id), langTags);
  }
  return tags;
}

/** What the clean title took off the name counts too: a list's cards read them the same way. */
const ownTagsOf = ({ name, title, year }: ItemSummary): readonly LangTag[] =>
  name === title ? [] : cleanTitle(name, year).langTags;

export async function searchIn(
  { header, search, itemsAt }: Pick<OpenIndex, 'header' | 'search' | 'itemsAt'>,
  request: SearchRequest,
): Promise<Result<SearchResults, FileProblem>> {
  const matches = Object.entries(search(request)) as [CatalogueKind, readonly SearchMatch[]][];
  const found = await itemsAt(matches.flatMap(([, ofKind]) => ofKind.map(({ at }) => at)));
  if (!found.ok) return found;

  const tagsIn = tagsByCategory(header.categories);
  const hitOf = (kind: CatalogueKind, item: ItemSummary, rank: number): SearchHit => {
    const tags = new Set(ownTagsOf(item));
    for (const id of item.categoryIds) {
      for (const tag of tagsIn.get(keyOf(kind, id)) ?? []) tags.add(tag);
    }
    return { ...item, langTags: LANG_TAGS.filter((tag) => tags.has(tag)), rank };
  };

  let from = 0;
  const groups: Partial<Record<CatalogueKind, SearchHit[]>> = {};
  const lists = matches.map(([kind, ofKind]) => {
    const hits: SearchHit[] = [];
    groups[kind] = hits;
    return { kind, hits, ofKind, items: found.value.slice(from, (from += ofKind.length)) };
  });
  const results: SearchResults = { scope: 'full', groups };
  let room = ANSWER_BYTES - Buffer.byteLength(JSON.stringify(results));
  // The first of each kind, then the second: when the room ends, each kind has lost its last ones.
  for (let place = 0; place < request.limitPerKind; place += 1) {
    for (const { kind, hits, ofKind, items } of lists) {
      const item = items[place];
      if (item === undefined) continue;
      const hit = hitOf(kind, item, (ofKind[place] as SearchMatch).rank);
      const bytes = Buffer.byteLength(JSON.stringify(hit)) + 1; // and its comma
      if (bytes > room) continue;
      room -= bytes;
      hits.push(hit);
    }
  }
  return { ok: true, value: results };
}
