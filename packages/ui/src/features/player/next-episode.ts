// The player's next episode (US-36, SER-10; 05 §4.11.1, §4.11.4): core's `createNextEpisodes`
// (DESIGN.md §16) with the player's words for an episode, and what the screen reads of it. While
// an episode is on screen, the one after it is worked out from the series details already loaded
// (AC1) and kept in `next`: Next episode shows only when there is one, and US-35's card will name
// it. It is worked out again when the screen moves to another episode, and when a revalidation
// changed the series' details. An episode chosen in another account (CORE-20) has its next one there:
// the details and the library are those of the account of the episode on screen. Starting it
// (`resolve`) reads the details again, fetched first when older than 6 h (AC2); the model then plays
// it through the controller. No stream URL is asked for here, and nothing is logged.
import { createNextEpisodes, type CatalogueService, type NextUp } from '@salon/core/app';
import {
  itemKeyOf,
  splitItemKey,
  type AccountId,
  type Episode,
  type ItemSummary,
  type SeriesDetail,
} from '@salon/core/domain';
import { writable, type PlayContext, type ReadableStore } from '@salon/core/ports';
import type { AppServices } from '../../shell/types.ts';
import { codeOf, episodeItem, seasonIndexOf } from '../series-detail/episodes.ts';

/** The season of the episode on screen, in order, as the unfolded Fold lists it (J17). */
export interface SeasonNow {
  readonly number: number;
  readonly episodes: readonly Episode[];
  /** The series, for its favourite (05 §4.11.1 More). */
  readonly series: ItemSummary;
  /** `episode` as the player takes it, from where it was left. */
  contextOf(episode: Episode): PlayContext;
}

export interface EpisodeNext {
  /** The episode after the one on screen; null for the last one, or while it isn't known. */
  readonly next: ReadableStore<NextUp | null>;
  /** Its season, from the same details; null while it isn't known. */
  readonly season: ReadableStore<SeasonNow | null>;
  /** The screen is on `current` now: the episode after it is worked out from the saved details. */
  follow(current: PlayContext): void;
  /**
   * Right before the next episode starts: the details no older than 6 h, the next episode from
   * them. A newer call or `dispose` makes an earlier one resolve null.
   */
  resolve(current: PlayContext): Promise<NextUp | null>;
  dispose(): void;
}

/**
 * The series as the next episode's title line needs it (`episodeItem`): the name the episode on
 * screen carries ("Series Title · S02E04" without its code), else the details' own; the current
 * episode's categories, poster, year and adult flag, as the list it came from gave them.
 */
function seriesItemOf(detail: SeriesDetail, current: PlayContext): ItemSummary {
  const own = detail.episodes.find((episode) => episode.id === current.item.id);
  const suffix = own === undefined ? null : ` · ${codeOf(own)}`;
  const shown = current.item.title;
  const title =
    suffix !== null && shown.endsWith(suffix) && shown.length > suffix.length
      ? shown.slice(0, -suffix.length)
      : (detail.summary?.title ?? null);
  const item: { -readonly [K in keyof ItemSummary]: ItemSummary[K] } = {
    kind: 'series',
    id: detail.id,
    name: title ?? '',
    title: title ?? '',
    categoryIds: current.item.categoryIds,
  };
  const image = current.item.image ?? detail.summary?.image;
  if (image !== undefined) item.image = image;
  const year = current.item.year ?? detail.summary?.year;
  if (year !== undefined) item.year = year;
  if (current.item.adult === true || detail.summary?.adult === true) item.adult = true;
  return item;
}

/** The next episode as the player shows it: "Series Title · S02E05", or "S02E05" alone. */
function itemOf(episode: Episode, detail: SeriesDetail, current: PlayContext): ItemSummary {
  const series = seriesItemOf(detail, current);
  return episodeItem(series.title === '' ? null : series, episode);
}

export function createEpisodeNext(
  /** The account of the episode that the screen opened with, and its catalogue. */
  own: { readonly account: AccountId; readonly catalogue: CatalogueService },
  /** `library` absent before it opened: the next episode then starts at its beginning. */
  servicesOf: (account: AccountId) => Pick<AppServices, 'catalogue' | 'library'>,
  /** Its season is asked for (`season`): the TV shows none yet. */
  withSeason = false,
): EpisodeNext {
  const next = writable<NextUp | null>(null);
  const season = writable<SeasonNow | null>(null);
  let current: PlayContext | null = null;
  let peeking: AbortController | null = null;
  let starting: AbortController | null = null;

  function peek(): void {
    peeking?.abort();
    const on = current;
    if (on === null) return;
    const turn = new AbortController();
    peeking = turn;
    void reader.finder.peek(on, turn.signal).then((found) => {
      if (peeking === turn) next.set(found);
    });
    if (withSeason) void readSeason(on, turn);
  }

  /** The season of `on`, from the saved details that `peek` reads too. */
  async function readSeason(on: PlayContext, turn: AbortController): Promise<void> {
    const parts = splitItemKey(on.itemKey);
    // A copy that other sources play goes on in the account it was chosen from (ADR-0020 §3.9).
    if (on.origin !== undefined || on.seriesId === undefined || parts === null) return;
    const { catalogue, library } = reader;
    const { seriesId } = on;
    try {
      const { data } = await catalogue.seriesDetail(seriesId, {
        priority: 'background',
        signal: turn.signal,
      });
      const own = data.episodes.find((episode) => episode.id === on.item.id);
      if (peeking !== turn || own === undefined) return;
      season.set({
        number: own.season,
        episodes: seasonIndexOf(data).episodes.get(own.season) ?? [],
        series: seriesItemOf(data, on),
        contextOf(episode) {
          const itemKey = itemKeyOf(parts.libraryKey, 'episode', episode.id);
          const startAtSec = library?.resumeAt(itemKey);
          return {
            accountId: on.accountId,
            item: itemOf(episode, data, on),
            itemKey,
            seriesId,
            ...(on.langHint === undefined ? {} : { langHint: on.langHint }),
            ...(startAtSec !== undefined && startAtSec > 0 ? { startAtSec } : {}),
          };
        },
      });
    } catch {
      // Not read, or the screen moved on: no list, and nothing to say.
    }
  }

  /** What reads the series' details of `account`, until `stop`. */
  function readerOf(account: AccountId) {
    const { catalogue = own.catalogue, library } = servicesOf(account);
    return {
      account,
      catalogue,
      library,
      finder: createNextEpisodes({
        catalogue,
        itemOf,
        // Read at each call: an episode started before goes on where it was left (US-40).
        resumeAt: (key) => library?.resumeAt(key),
      }),
      stop: catalogue.onRevalidated(({ ref, changed }) => {
        if (changed && ref.store === 'series-detail' && ref.id === current?.seriesId) peek();
      }),
    };
  }
  let reader = readerOf(own.account);

  return {
    next,
    season,
    follow(on) {
      if (current?.itemKey === on.itemKey) return;
      if (reader.account !== on.accountId) {
        reader.stop();
        reader = readerOf(on.accountId);
      }
      current = on;
      next.set(null);
      if (season.get()?.episodes.some((episode) => episode.id === on.item.id) !== true) {
        season.set(null);
      }
      peek();
    },
    resolve(from) {
      starting?.abort();
      const turn = new AbortController();
      starting = turn;
      return reader.finder.resolve(from, turn.signal).then((found) => {
        if (starting === turn) starting = null;
        return turn.signal.aborted ? null : found;
      });
    },
    dispose() {
      peeking?.abort();
      starting?.abort();
      current = null;
      reader.stop();
    },
  };
}
