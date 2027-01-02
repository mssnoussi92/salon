// Which film of TMDB's one title of an index is (UI-23; DESIGN.md §5): from two lists of the file, which
// fill-file.ts writes and no open index keeps.
import { crc32 } from 'node:zlib';
import type { Result, SmartKind } from '@salon/core/domain';
import type { TitlesIndex } from './index-file.ts';
import { FILMS, IDS } from './rows.ts';
import type { ReadProblem } from './types.ts';

/**
 * Four bytes for a provider's ID. Nearly all are plain numbers, and those stay what they are: a list of
 * them zips to two thirds of any other hash's. Another way needs another name than `IDS`: files have it.
 */
export function idHash(id: string): number {
  const number = /^[1-9]\d{0,9}$/.test(id) ? Number(id) : Infinity;
  return number < 2 ** 32 ? number : crc32(id);
}

/**
 * TMDB's number of this title. 0: nobody is sure of it, or the index has no such title. undefined: no
 * stretch has written the lists into this file yet, so nobody can tell.
 */
export async function filmOf(
  {
    numbersIn,
    rows: { ranges, positions },
    itemsAt,
  }: Pick<TitlesIndex, 'numbersIn' | 'rows' | 'itemsAt'>,
  kind: SmartKind,
  id: string,
): Promise<Result<number | undefined, ReadProblem>> {
  const ids = await numbersIn(IDS);
  if (!ids.ok) return ids;
  const films = await numbersIn(FILMS);
  if (!films.ok) return films;
  if (ids.value === undefined || films.value === undefined) return { ok: true, value: undefined };

  const hash = idHash(id);
  const found: { readonly film: number; readonly at: number }[] = [];
  const [from, to] = ranges[kind];
  for (let row = from; row < to; row += 1) {
    const film = films.value[row] as number;
    if (ids.value[row] === hash && film !== 0) found.push({ film, at: positions[row] as number });
  }
  // Two titles may have one hash: the title's own ID says which it is.
  const items = await itemsAt(found.map(({ at }) => at));
  if (!items.ok) return items;
  const its = found.find((_, place) => items.value[place]?.id === id);
  return { ok: true, value: its?.film ?? 0 };
}
