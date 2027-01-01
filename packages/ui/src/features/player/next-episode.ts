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
import type { AccountId, Episode, ItemSummary, SeriesDetail } from '@salon/core/domain';
import { writable, type PlayContext, type ReadableStore } from '@salon/core/ports';
import type { AppServices } from '../../shell/types.ts';
import { codeOf, episodeItem } from '../series-detail/episodes.ts';

export interface EpisodeNext {
  /** The episode after the one on screen; null for the last one, or while it isn't known. */
  readonly next: ReadableStore<NextUp | null>;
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
export function seriesItemOf(detail: SeriesDetail, current: PlayContext): ItemSummary {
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

/** An episode as the player shows it: "Series Title · S02E05", or "S02E05" alone. */
export function itemOf(episode: Episode, detail: SeriesDetail, current: PlayContext): ItemSummary {
  const series = seriesItemOf(detail, current);
  return episodeItem(series.title === '' ? null : series, episode);
}

export function createEpisodeNext(
  /** The account of the episode that the screen opened with, and its catalogue. */
  own: { readonly account: AccountId; readonly catalogue: CatalogueService },
  /** `library` absent before it opened: the next episode then starts at its beginning. */
  servicesOf: (account: AccountId) => Pick<AppServices, 'catalogue' | 'library'>,
): EpisodeNext {
  const next = writable<NextUp | null>(null);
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
    follow(on) {
      if (current?.itemKey === on.itemKey) return;
      if (reader.account !== on.accountId) {
        reader.stop();
        reader = readerOf(on.accountId);
      }
      current = on;
      next.set(null);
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
