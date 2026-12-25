// One page of a smart category in one index (US-64 PR 2; core/app/smart/DESIGN.md §5): the titles that
// meet the filter, newest first, with the total and the index's date. Nothing is kept from one page to
// the next: each is a pass over the kind's rows from the start, by the search's own rule of what a
// household sees.
import type { Result } from '@salon/core/domain';
import type { TitlesPage, TitlesRequest } from '@salon/core/ports';
import { shownPlaces } from '@salon/core/search';
import type { OpenIndex } from './index-file.ts';
import { langTagsAmong } from './lang-tags.ts';
import { pickTitles, type FilterRequest } from './pick-titles.ts';
import { ANSWER_BYTES } from './search.ts';
import type { FileProblem } from './types.ts';

/** What only Salon's own categories ask (US-72), beside `where: null`. */
const SALON_PARTS = [
  'alsoIn',
  'alsoMarkedAdult',
  'unsaid',
  'countGenres',
] as const satisfies readonly (keyof TitlesRequest)[];

/**
 * The filter of a request, or the names of the parts that nothing here answers before US-72's PR 5.
 * `features.salonTitles` is false until then, so no device asks. One that does is refused, as a
 * companion from before the contract refuses it: a page without them would be another category's.
 */
export function filterIn(request: TitlesRequest): Result<FilterRequest, readonly string[]> {
  const { where } = request;
  const parts = SALON_PARTS.filter((part) => part in request);
  if (where === null) return { ok: false, error: ['where', ...parts] };
  return parts.length > 0
    ? { ok: false, error: parts }
    : { ok: true, value: { ...request, where } };
}

/** undefined: a file of format 1, which has nothing to filter on. It is no index here, and stays. */
export async function titlesIn(
  { header, rows, facts, itemsAt }: Pick<OpenIndex, 'header' | 'rows' | 'facts' | 'itemsAt'>,
  request: FilterRequest,
): Promise<Result<TitlesPage | undefined, FileProblem>> {
  if (facts === undefined) return { ok: true, value: undefined };
  const { kind, excludeCategoryIds, includeAdultItems } = request;
  const shown = shownPlaces(rows.places, {
    excludeCategoryIds: { [kind]: excludeCategoryIds },
    includeAdultItems,
  });
  const { positions, total } = pickTitles(rows, facts, shown, request);
  const found = await itemsAt(positions);
  if (!found.ok) return found;

  const langTagsOf = langTagsAmong(header.categories);
  const items: TitlesPage['items'][number][] = [];
  const page: TitlesPage = { items, total, builtAt: header.builtAt };
  let room = ANSWER_BYTES - Buffer.byteLength(JSON.stringify(page));
  for (const item of found.value) {
    const title = { ...item, langTags: langTagsOf(kind, item) };
    room -= Buffer.byteLength(JSON.stringify(title)) + 1; // and its comma
    // The next page starts after the titles of this one: an empty one would be asked for again and
    // again, so a title that has no room alone goes alone.
    if (room < 0 && items.length > 0) break;
    items.push(title);
  }
  return { ok: true, value: page };
}
