// The next episode across seasons (CORE-09a; PRD SER-03: US-34 AC1, AC3; US-33 AC3; US-35, US-36
// AC1; 03 §3.4.1). Worked out from the series details already loaded and the series' progress
// records: no request, no stream URL. The words on the button ("Resume S02E04 at 12:30") and the
// Up next row are US-34's; this decides which episode and why.
import type { Episode, SeriesDetail } from '../catalogue.ts';
import type { Progress } from '../library.ts';
import { progressStateOf, type ProgressState } from './progress.ts';

/** What `nextEpisode` reads of an episode's progress record; a `Progress` is one. */
export type EpisodeProgress = Pick<
  Progress,
  'positionSec' | 'durationSec' | 'watched' | 'updatedAt' | 'deletedAt'
>;

/**
 * The episode a series continues with, and why (US-34 AC1's four rows):
 * - `resume`: the last episode played is in progress, at `positionSec` ("Resume S02E04 at 12:30");
 * - `next`: play this one from the start ("Play S02E05");
 * - `again`: every episode is watched, so the first one ("Watch again from S01E01");
 * - `first`: nothing has been played yet ("Play S01E01").
 */
export type NextEpisode =
  | { readonly reason: 'resume'; readonly episode: Episode; readonly positionSec: number }
  | { readonly reason: 'next' | 'again' | 'first'; readonly episode: Episode };

/** Where an episode sits: its season and number. */
export type EpisodePlace = Pick<Episode, 'season' | 'number'>;

/** Specials (season 0) come after the numbered seasons, so a series starts at S01E01. */
const seasonRank = (season: number): number => (season === 0 ? Number.MAX_SAFE_INTEGER : season);

/**
 * Viewing order (US-34 AC3): the next episode number, then the next season; specials (season 0)
 * last. The season picker still lists seasons by number (US-33 AC1): this is only the order in
 * which they are watched.
 */
export function compareEpisodes(a: EpisodePlace, b: EpisodePlace): number {
  return seasonRank(a.season) - seasonRank(b.season) || a.number - b.number;
}

/** The episodes in viewing order; equal places keep the order they came in. */
const inViewingOrder = (episodes: readonly Episode[]): Episode[] =>
  [...episodes].sort(compareEpisodes);

/** One key per place, so two entries for the same episode count as one ("watched" if either is). */
const placeKey = (place: EpisodePlace): string => `${place.season}:${place.number}`;

interface LastPlayed {
  readonly episode: Episode;
  readonly progress: EpisodeProgress;
  readonly state: ProgressState;
}

/** The first episode placed strictly after `place`: a duplicate of the same place is never next. */
const firstAfter = (ordered: readonly Episode[], place: EpisodePlace): Episode | undefined =>
  ordered.find((episode) => compareEpisodes(episode, place) > 0);

/**
 * The episode after `current` in viewing order, across seasons, or `undefined` after the last one
 * (US-35 autoplay, US-36 AC1). `current` needs only its season and number, so it works with an
 * episode from details loaded earlier.
 *
 *   episodeAfter(detail, s1e10)  // S02E01 when season 1 ends at episode 10
 */
export function episodeAfter(
  detail: Pick<SeriesDetail, 'episodes'>,
  current: EpisodePlace,
): Episode | undefined {
  return firstAfter(inViewingOrder(detail.episodes), current);
}

/**
 * Which episode the series continues with (US-34 AC1), or `undefined` when it has no episode.
 * `progressOf` gives an episode's progress record, if any (by its ItemKey, `${libraryKey}|episode|
 * ${episode.id}`); a tombstoned record counts as none. "The last episode played" is the record
 * updated last (a tie goes to the later episode). The record's own duration is used, or the
 * episode's when the record has none.
 *
 * Beyond US-34's table (brief open point 2): a last episode stopped within 60 s is played again
 * from the start (`next`), and when the last one played is the final episode, watched, the first
 * episode not yet watched comes next before "watch again".
 */
export function nextEpisode(
  detail: Pick<SeriesDetail, 'episodes'>,
  progressOf: (episode: Episode) => EpisodeProgress | undefined,
): NextEpisode | undefined {
  const ordered = inViewingOrder(detail.episodes);
  const first = ordered[0];
  if (first === undefined) return undefined;

  const watchedPlaces = new Set<string>();
  let last: LastPlayed | undefined;
  for (const episode of ordered) {
    const progress = progressOf(episode);
    if (progress === undefined || progress.deletedAt !== undefined) continue;
    const durationSec = progress.durationSec ?? episode.durationSec;
    const state = progressStateOf({ ...progress, durationSec });
    if (state === 'watched') watchedPlaces.add(placeKey(episode));
    if (last === undefined || progress.updatedAt >= last.progress.updatedAt) {
      last = { episode, progress, state };
    }
  }
  if (last === undefined) return { reason: 'first', episode: first };

  if (last.state === 'inProgress') {
    return { reason: 'resume', episode: last.episode, positionSec: last.progress.positionSec };
  }
  if (last.state === 'none') return { reason: 'next', episode: last.episode };

  const after = firstAfter(ordered, last.episode);
  if (after !== undefined) return { reason: 'next', episode: after };
  const unwatched = ordered.find((episode) => !watchedPlaces.has(placeKey(episode)));
  return unwatched === undefined
    ? { reason: 'again', episode: first }
    : { reason: 'next', episode: unwatched };
}
