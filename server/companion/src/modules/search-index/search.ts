// One search in one index (CMP-03b; ADR-0011 §2; ADR-0019 §5; PRD US-37 AC1, AC6, US-38): the
// request's words and choices in, the contract's results out. The matcher and its ranks are core's.
import type { CatalogueKind, ItemSummary, Result } from '@salon/core/domain';
import type { SearchHit, SearchRequest, SearchResults } from '@salon/core/ports';
import type { SearchMatch } from '@salon/core/search';
import type { OpenIndex } from './index-file.ts';
import { langTagsAmong } from './lang-tags.ts';
import type { FileProblem } from './types.ts';

/** ADR-0011 §2: "under 50 KB". 150 titles take 38 to 42 KB with names and pictures of usual length. */
export const ANSWER_BYTES = 50_000;

export async function searchIn(
  { header, search, itemsAt }: Pick<OpenIndex, 'header' | 'search' | 'itemsAt'>,
  request: SearchRequest,
): Promise<Result<SearchResults, FileProblem>> {
  const matches = Object.entries(search(request)) as [CatalogueKind, readonly SearchMatch[]][];
  const found = await itemsAt(matches.flatMap(([, ofKind]) => ofKind.map(({ at }) => at)));
  if (!found.ok) return found;

  const langTagsOf = langTagsAmong(header.categories);
  const hitOf = (kind: CatalogueKind, item: ItemSummary, rank: number): SearchHit => ({
    ...item,
    langTags: langTagsOf(kind, item),
    rank,
  });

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
