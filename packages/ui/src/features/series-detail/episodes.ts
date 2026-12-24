// What the series page makes of a `SeriesDetail` (US-33 AC1, AC2; US-34 AC1–AC3; 05 §4.5, §4.9): the
// seasons and their episodes, the main button's action (which Home's Up next plays too), and an
// episode as the player takes it. Pure, so the rules are tested without a view; the words are the
// view's.
import {
  itemKeyOf,
  nextEpisode,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type LibraryKey,
  type NextEpisode,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import { shownText } from '../movie-detail/meta.ts';

/** A season of the picker: its number (0 = specials) and how many episodes it has. */
export interface Season {
  readonly number: number;
  readonly count: number;
}

/** The series' episodes by season, and its seasons in number order (AC1). */
export interface SeasonIndex {
  readonly seasons: readonly Season[];
  /** One array per season, in episode-number order: the episode list's `items`, kept as is. */
  readonly episodes: ReadonlyMap<number, readonly Episode[]>;
}

/**
 * The seasons come from the episodes' own seasons, which the adapter took from the keys of
 * `episodes` (CORE-04c, both shapes): a season with no episode isn't listed. Sorted by number (AC1);
 * the provider's `seasons` array only names them, and the page uses its own words.
 */
export function seasonIndexOf(detail: Pick<SeriesDetail, 'episodes'>): SeasonIndex {
  const bySeason = new Map<number, Episode[]>();
  for (const episode of detail.episodes) {
    const list = bySeason.get(episode.season);
    if (list === undefined) bySeason.set(episode.season, [episode]);
    else list.push(episode);
  }
  const numbers = [...bySeason.keys()].sort((a, b) => a - b);
  const episodes = new Map<number, readonly Episode[]>();
  for (const number of numbers) {
    // A stable sort: the adapter's order stays for equal numbers.
    episodes.set(
      number,
      [...(bySeason.get(number) ?? [])].sort((a, b) => a.number - b.number),
    );
  }
  return {
    seasons: numbers.map((number) => ({ number, count: episodes.get(number)?.length ?? 0 })),
    episodes,
  };
}

/**
 * "S02E04", the episode's place: two digits at least, the same in every interface language (05
 * §4.5, §4.9). Home's Continue watching and Up next cards write it the same way.
 */
export function codeOf(episode: Pick<Episode, 'season' | 'number'>): string {
  const two = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));
  return `S${two(episode.season)}E${two(episode.number)}`;
}

/**
 * The main button (05 §4.9; US-34 AC1), from CORE-09a's choice: "Resume S02E04 at 12:30" (`resume`),
 * "Play S02E05" (`play`: the next episode, or S01E01 when nothing was watched), "Watch again from
 * S01E01" (`again`). Null for a series without episodes.
 */
export type MainAction =
  | { readonly kind: 'resume'; readonly episode: Episode; readonly atSec: number }
  | { readonly kind: 'play' | 'again'; readonly episode: Episode };

export function mainActionOf(next: NextEpisode | undefined): MainAction | null {
  if (next === undefined) return null;
  switch (next.reason) {
    case 'resume':
      return { kind: 'resume', episode: next.episode, atSec: next.positionSec };
    case 'again':
      return { kind: 'again', episode: next.episode };
    default:
      return { kind: 'play', episode: next.episode };
  }
}

/**
 * How a series continues (US-34; 03 §3.4.1 `continueSeriesAction`): CORE-09a's next episode, across
 * seasons (AC3), over the records of the host `libraryKey`, as the main button's action (AC1). The
 * series page's main button and Home's Up next card both take it from here, so they play the same
 * episode from the same place (AC2). Null without episodes; no record is read without a host.
 */
export function continueSeries(
  detail: Pick<SeriesDetail, 'episodes'>,
  libraryKey: LibraryKey | null,
  progressOf: (itemKey: ItemKey) => Progress | undefined,
): MainAction | null {
  return mainActionOf(
    nextEpisode(detail, (episode) =>
      libraryKey === null ? undefined : progressOf(itemKeyOf(libraryKey, 'episode', episode.id)),
    ),
  );
}

/** What an episode row shows besides its number (AC2), each part absent when unknown. */
export interface EpisodeFacts {
  readonly title?: string;
  readonly durationMs?: number;
  readonly plot?: string;
}

export function episodeFacts(episode: Episode): EpisodeFacts {
  const facts: { -readonly [K in keyof EpisodeFacts]: EpisodeFacts[K] } = {};
  const title = shownText(episode.title);
  if (title !== undefined) facts.title = title;
  const seconds = episode.durationSec;
  // Under a minute reads as nothing: the duration is written in hours and minutes.
  if (seconds !== undefined && Number.isFinite(seconds) && seconds >= 60) {
    facts.durationMs = seconds * 1000;
  }
  const plot = shownText(episode.plot);
  if (plot !== undefined) facts.plot = plot;
  return facts;
}

/**
 * An episode as the player takes it (`PlayContext.item`, kind `episode`): its own ID and container
 * (the stream URL needs both), "Series Title · S02E04" for the player's title line, the series'
 * poster (what a later Continue watching card shows, a 2:3 card), categories and year: its record
 * then says which series of that title it is of (CORE-20). No screen shows an episode's year.
 */
export function episodeItem(series: ItemSummary | null, episode: Episode): ItemSummary {
  const code = codeOf(episode);
  const item: { -readonly [K in keyof ItemSummary]: ItemSummary[K] } = {
    kind: 'episode',
    id: episode.id,
    name: shownText(episode.title) ?? code,
    title: series === null ? code : `${series.title} · ${code}`,
    categoryIds: series?.categoryIds ?? [],
    container: episode.container,
  };
  const image = series?.image ?? episode.image;
  if (image !== undefined) item.image = image;
  if (series?.year !== undefined) item.year = series.year;
  if (series?.adult === true) item.adult = true;
  return item;
}
