// One page of a smart category (US-64 PR 2; core/app/smart/DESIGN.md §5) or of one of Salon's own
// categories (US-72; ADR-0024 §6) in one index: the titles that are asked for, newest first, with the
// total and the index's date, and how many each genre has when the request wants it. Nothing is kept
// from one page to the next: each is a pass over the kind's rows from the start.
import type { Result } from '@salon/core/domain';
import type { TitlesPage, TitlesRequest } from '@salon/core/ports';
import type { OpenIndex } from './index-file.ts';
import { langTagsAmong } from './lang-tags.ts';
import { pickTitles } from './pick-titles.ts';
import { ANSWER_BYTES } from './search.ts';
import type { FileProblem } from './types.ts';

/**
 * The parts of a request that the rail of films and series asks (US-74), by name: the schema knows them,
 * and no answer here holds them before CMP-08's PR 5. `features.titleOrigins` is false until then.
 */
export function notAnsweredIn({ where, order }: TitlesRequest): readonly string[] {
  const inWhere = (['origins', 'regions', 'undated'] as const).filter(
    (part) => where?.[part] !== undefined,
  );
  return [...inWhere.map((part) => `where.${part}`), ...(order === undefined ? [] : ['order'])];
}

/** undefined: a file of format 1, which has nothing to filter on. It is no index here, and stays. */
export async function titlesIn(
  { header, rows, facts, itemsAt }: Pick<OpenIndex, 'header' | 'rows' | 'facts' | 'itemsAt'>,
  request: TitlesRequest,
): Promise<Result<TitlesPage | undefined, FileProblem>> {
  if (facts === undefined) return { ok: true, value: undefined };
  const { positions, ...counted } = pickTitles(rows, facts, request);
  const found = await itemsAt(positions);
  if (!found.ok) return found;

  const langTagsOf = langTagsAmong(header.categories);
  const items: TitlesPage['items'][number][] = [];
  const page: TitlesPage = { items, ...counted, builtAt: header.builtAt };
  let room = ANSWER_BYTES - Buffer.byteLength(JSON.stringify(page));
  for (const item of found.value) {
    const title = { ...item, langTags: langTagsOf(request.kind, item) };
    room -= Buffer.byteLength(JSON.stringify(title)) + 1; // and its comma
    // The next page starts after the titles of this one: an empty one would be asked for again and
    // again, so a title that has no room alone goes alone.
    if (room < 0 && items.length > 0) break;
    items.push(title);
  }
  return { ok: true, value: page };
}
