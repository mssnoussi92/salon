// TMDB's genres as our 16 (CMP-06; docs/briefs/CMP-06.md §3): a table, with no word of theirs kept.
// The numbers are those of TMDB's public documentation (its pages "Movie List" and "TV List", read on
// 2026-12-25). Each goes where GENRE_RULES puts its English name, so that a title has the same genres
// whether its provider wrote them or TMDB gave them (genres.test.ts).
import { GENRE_IDS, genresOf, type GenreId, type Result } from '@salon/core/domain';
import { bitsOf } from '../search-index/facts.ts';
import type { TmdbClient, TmdbFailure } from './client.ts';

/** Films and series share these numbers: one that both have means the same in both. */
export const TMDB_GENRES: ReadonlyMap<number, readonly GenreId[]> = new Map<
  number,
  readonly GenreId[]
>([
  [12, ['action']], // Adventure
  [14, ['fantasy']],
  [16, ['animation']],
  [18, ['drama']],
  [27, ['horror']],
  [28, ['action']],
  [35, ['comedy']],
  [36, ['history']],
  [37, ['western']],
  [53, ['thriller']],
  [80, ['crime']],
  [99, ['documentary']],
  [878, ['science-fiction']],
  [9648, ['thriller']], // Mystery
  [10402, ['music']],
  [10749, ['romance']],
  [10751, ['family']],
  [10752, ['war']],
  // Of series alone.
  [10759, ['action']], // Action & Adventure
  [10762, ['family']], // Kids
  [10765, ['fantasy', 'science-fiction']], // Sci-Fi & Fantasy
  [10768, ['war']], // War & Politics
  // No reason to choose a film tonight, as in GENRE_RULES.
  [10763, []], // News
  [10764, []], // Reality
  [10766, []], // Soap
  [10767, []], // Talk
  [10770, []], // TV Movie
]);

/** A bit each, in the order of `GENRE_IDS`, as the index file has them. An unknown number gives none. */
export const genreBitsOf = (numbers: readonly unknown[]): number =>
  bitsOf(
    GENRE_IDS,
    numbers.flatMap((number) => TMDB_GENRES.get(number as number) ?? []),
  );

export interface GenreCheck {
  /** Numbers of theirs that the table doesn't have: no title gets a genre from one. */
  readonly unknown: number;
  /** And those that mean something else to them than to the table. */
  readonly changed: number;
}

/**
 * Their two lists of today against the table, two requests: for the log, which says when the table
 * has to be made again. It changes nothing by itself.
 */
export async function checkGenres(
  client: Pick<TmdbClient, 'get'>,
  signal: AbortSignal,
): Promise<Result<GenreCheck, TmdbFailure>> {
  const names = new Map<unknown, unknown>();
  for (const kind of ['movie', 'tv']) {
    const answer = await client.get(`genre/${kind}/list`, { language: 'en-US' }, signal);
    if (!answer.ok) return answer;
    const { genres } = Object(answer.value) as { readonly genres?: unknown };
    if (!Array.isArray(genres)) return { ok: false, error: { code: 'bad-answer' } };
    for (const genre of genres as unknown[]) {
      const { id, name } = Object(genre) as { readonly id?: unknown; readonly name?: unknown };
      names.set(id, name);
    }
  }
  let unknown = 0;
  let changed = 0;
  for (const [number, name] of names) {
    const ours = TMDB_GENRES.get(number as number);
    if (ours === undefined) unknown += 1;
    else if (bitsOf(GENRE_IDS, ours) !== bitsOf(GENRE_IDS, genresOf(String(name)))) changed += 1;
  }
  return { ok: true, value: { unknown, changed } };
}
