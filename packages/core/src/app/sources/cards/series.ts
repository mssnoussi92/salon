// One series in two accounts (CORE-20; DESIGN.md §9), pure. A page shows one account's episodes and
// never mixes two lists. Two things pass from one to the other, by season and number, and only while
// the two count alike: where the person is, and the episode that only the other account has.
// How often real lists count differently is UNVERIFIED: when they do, nothing passes.
import {
  episodeAfter,
  type Episode,
  type EpisodePlace,
  type SeriesDetail,
} from '../../../domain/index.ts';

type Episodes = Pick<SeriesDetail, 'episodes'>;

/** The numbers a list has in a season, up to one of them. */
const upTo = ({ episodes }: Episodes, { season, number }: EpisodePlace): string =>
  [...new Set(episodes.filter((one) => one.season === season).map((one) => one.number))]
    .filter((one) => one <= number)
    .sort((a, b) => a - b)
    .join(',');

/**
 * The same episode in another account's list: at the same season and number, when both lists have the
 * same numbers in that season so far. Null otherwise: one of them counts in another way (seasons cut
 * differently, one long season, an episode in two parts), so the same number may be another episode.
 */
export function sameEpisode(here: Episodes, there: Episodes, at: EpisodePlace): Episode | null {
  const found = there.episodes.find((one) => one.season === at.season && one.number === at.number);
  if (found === undefined) return null;
  const counted = upTo(here, at);
  return counted !== '' && counted === upTo(there, at) ? found : null;
}

/**
 * What comes after `at` in another account (`there`) when the one that the series plays from (`here`,
 * which may not be the account in use) has nothing more: offered, never started by itself (OD-25
 * item 5). Null while the account that plays has a next episode, which Autoplay starts as before
 * (US-35), or when the two don't count alike.
 */
export function nextElsewhere(here: Episodes, there: Episodes, at: EpisodePlace): Episode | null {
  if (episodeAfter(here, at) !== undefined || sameEpisode(here, there, at) === null) return null;
  return episodeAfter(there, at) ?? null;
}
