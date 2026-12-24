// Where an episode sits in its series (CORE-20; core/app/sources/cards/DESIGN.md §8): what its record
// says (resume.ts, in the first download) and what the other sources look for in another account
// (PLY-28, their own chunk). A module of its own, so that the two share nothing else.
import type { LoadOpts } from '../../data/index.ts';
import type { EpisodePlace } from '../../domain/index.ts';
import type { PlayOrigin } from '../../ports/index.ts';
import type { CatalogueService } from '../catalogue.ts';

/** What the place is read from: an account's catalogue. */
export type SeriesReader = Pick<CatalogueService, 'seriesDetail'>;

/** Where an episode sits in its series, and its series' year when the series' details say one. */
export interface PlacedEpisode extends EpisodePlace {
  readonly year: number | undefined;
}

/**
 * The place of an episode, from the series' details of its own account (cached 24 h): what its record
 * says of it, and what the other sources look for (PLY-28). Null for an episode without a series, or
 * one that its series no longer lists. Rejects as `seriesDetail` does.
 */
export async function episodePlaceIn(
  catalogue: SeriesReader,
  { item, seriesId }: Pick<PlayOrigin, 'item' | 'seriesId'>,
  o: LoadOpts,
): Promise<PlacedEpisode | null> {
  if (seriesId === undefined || seriesId === '') return null;
  const { episodes, summary } = (await catalogue.seriesDetail(seriesId, o)).data;
  const episode = episodes.find(({ id }) => id === item.id);
  if (episode === undefined) return null;
  return { season: episode.season, number: episode.number, year: summary?.year };
}
