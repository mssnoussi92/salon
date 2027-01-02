// One page of a smart category (US-64 PR 2; core/app/smart/DESIGN.md §5), of one of Salon's own
// categories (US-72; ADR-0024 §6) or of an entry of the rail of films and series (US-74; §6.1) in one
// index: the titles that are asked for, newest or best first, with the total and the index's date, and
// how many each genre has when the request wants it. And the titles with an actor (US-75; §9.2), by the
// film database's numbers of all that they play in. Nothing is kept from one page to the next: each is
// a pass over the kind's rows from the start.
import type { Result } from '@salon/core/domain';
import type { TitlesPage, TitlesRequest } from '@salon/core/ports';
import { writingOf, type TitlesIndex } from './index-file.ts';
import { knownOf, pickTitles } from './pick-titles.ts';
import { FILMS } from './rows.ts';
import { ANSWER_BYTES } from './search.ts';
import type { ReadProblem } from './types.ts';

/** undefined: a file of format 1, which has nothing to filter on. It is no index here, and stays. */
export async function titlesIn(
  index: Pick<
    TitlesIndex,
    'header' | 'rows' | 'facts' | 'rail' | 'itemsAt' | 'langTagsOf' | 'numbersIn'
  >,
  request: TitlesRequest,
  /** For `where.person`: what they play in, of the kind that is asked. */
  played?: ReadonlySet<number>,
): Promise<Result<TitlesPage | undefined, ReadProblem>> {
  const { header, rows, itemsAt, langTagsOf } = index;
  const known = knownOf(index);
  if (known === undefined) return { ok: true, value: undefined };
  let isWith: ((row: number) => boolean) | undefined;
  if (played !== undefined) {
    const films = await index.numbersIn(FILMS);
    if (!films.ok) return films;
    const numbers = films.value;
    if (numbers === undefined) {
      // No stretch has been through it: which titles they are in, nobody can tell.
      const nothing = { items: [], total: 0, ...writingOf(header), isSorted: false } as const;
      return { ok: true, value: nothing };
    }
    isWith = (row) => played.has(numbers[row] as number);
  }
  const { positions, scores, ...counted } = pickTitles(rows, known, request, isWith);
  const found = await itemsAt(positions);
  if (!found.ok) return found;

  const items: TitlesPage['items'][number][] = [];
  const itsScores: number[] = [];
  const page: TitlesPage = {
    items,
    ...counted,
    ...writingOf(header),
    ...(scores && { scores: itsScores }),
  };
  let room = ANSWER_BYTES - Buffer.byteLength(JSON.stringify(page));
  for (const [at, item] of found.value.entries()) {
    const title = { ...item, langTags: langTagsOf(request.kind, item, positions[at] as number) };
    const score = scores?.[at];
    room -= Buffer.byteLength(JSON.stringify(title)) + 1; // and its comma
    if (score !== undefined) room -= String(score).length + 1;
    // The next page starts after the titles of this one: an empty one would be asked for again and
    // again, so a title that has no room alone goes alone.
    if (room < 0 && items.length > 0) break;
    items.push(title);
    if (score !== undefined) itsScores.push(score);
  }
  return { ok: true, value: page };
}
