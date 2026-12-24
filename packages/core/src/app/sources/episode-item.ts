// An episode of a series' copy, as the player and the library take one: for the finder, and for a
// series in two accounts (CORE-20; ./cards/episodes.ts). Pure.
import { itemKeyOf, type Episode, type ItemSummary } from '../../domain/index.ts';
import type { AccountItem } from './types.ts';

const two = (value: number): string => String(value).padStart(2, '0');

/**
 * A copy's episode as the player takes it, as the series page builds one (US-33): its own ID and
 * container, "Series Title · S02E04", the series' categories, poster and year.
 */
export function episodeItem(series: ItemSummary, episode: Episode): ItemSummary {
  const code = `S${two(episode.season)}E${two(episode.number)}`;
  const name = episode.title?.trim() ?? '';
  const item: { -readonly [K in keyof ItemSummary]: ItemSummary[K] } = {
    kind: 'episode',
    id: episode.id,
    name: name === '' ? code : name,
    title: `${series.title} · ${code}`,
    categoryIds: series.categoryIds,
    container: episode.container,
  };
  const image = series.image ?? episode.image;
  if (image !== undefined) item.image = image;
  if (series.year !== undefined) item.year = series.year;
  if (series.adult === true) item.adult = true;
  return item;
}

/** An episode of a series' copy, as a copy of its own: what a PlayContext needs. */
export interface EpisodeCopy extends AccountItem {
  readonly seriesId: string;
  readonly episode: Episode;
}

export const episodeCopy = (series: AccountItem, episode: Episode): EpisodeCopy => ({
  accountId: series.accountId,
  libraryKey: series.libraryKey,
  item: episodeItem(series.item, episode),
  itemKey: itemKeyOf(series.libraryKey, 'episode', episode.id),
  langHint: series.langHint,
  seriesId: series.item.id,
  episode,
});
