// What puts the best films and series in order, the "Top 500" and "Arabic, best rated" (CMP-08; US-74;
// ADR-0024 §1.3). TMDB's average alone would give the films that ten people love; so each title gets
// `m` votes of a middling rating beside its own, which only many real ones outweigh.
import { GENRE_IDS, type SmartKind } from '@salon/core/domain';
import { bitsOf } from '../search-index/facts.ts';
import { countedRating, type TmdbFacts } from './look-up.ts';

/** Proposals: the owner sees the list, then they are changed, without asking TMDB again. */
const MIDDLING = 6.5;
const VOTES_OF_IT: Readonly<Record<SmartKind, number>> = { movie: 300, series: 150 };

/** A title of these alone is left out: a concert, a documentary. */
const NO_STORY = bitsOf(GENRE_IDS, ['documentary', 'music']);
const isStory = (genres: number): boolean => genres === 0 || (genres & ~NO_STORY) !== 0;

/** `(v × R + m × C) / (v + m)`, in hundredths; 0: none, because too few people voted, or it is no story. */
export function scoreOf(
  kind: SmartKind,
  { rating, votes, genres }: Pick<TmdbFacts, 'rating' | 'votes' | 'genres'>,
): number {
  if (countedRating({ rating, votes }) === 0 || !isStory(genres)) return 0;
  const m = VOTES_OF_IT[kind];
  return Math.round((100 * ((votes * rating) / 1000 + m * MIDDLING)) / (votes + m));
}
