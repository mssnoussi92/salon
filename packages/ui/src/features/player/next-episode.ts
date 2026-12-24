// The player's next episode (US-36, SER-10; 05 §4.11.1, §4.11.4): core's `createNextEpisodes`
// (DESIGN.md §16) with the player's words for an episode, and what the screen reads of it. While
// an episode is on screen, the one after it is worked out from the series details already loaded
// (AC1) and kept in `next`: Next episode shows only when there is one, and US-35's card will name
// it. It is worked out again when the screen moves to another episode, and when a revalidation
// changed the series' details. An episode chosen in another account (CORE-20) has its next one there:
// the details and the library are those of the account of the episode on screen. Starting it (`resolve`) reads the details again, fetched first when
// older than 6 h (AC2); the model then plays it through the controller. No stream URL is asked for
// here, and nothing is logged.
import { createNextEpisodes, type NextUp } from '@salon/core/app';
import type { AccountId, Episode, ItemKey, ItemSummary, SeriesDetail } from '@salon/core/domain';
import {
  writable,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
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

/** `library` absent before it opened: the next episode then starts at its beginning. */
export function createEpisodeNext(
  servicesOf: (account: AccountId) => Pick<AppServices, 'catalogue' | 'library'>,
): EpisodeNext {
  let finder: ReturnType<typeof createNextEpisodes> | null = null;
  let stopRevalidated: Unsubscribe | undefined;
  const next = writable<NextUp | null>(null);
  let current: PlayContext | null = null;
  let peeking: AbortController | null = null;
  let starting: AbortController | null = null;

  function peek(): void {
    peeking?.abort();
    const on = current;
    if (on === null || finder === null) return;
    const turn = new AbortController();
    peeking = turn;
    void finder.peek(on, turn.signal).then((found) => {
      if (peeking === turn) next.set(found);
    });
  }

  /** The details of `account`'s series, from now on. */
  function readFrom(account: AccountId): void {
    stopRevalidated?.();
    const { catalogue, library } = servicesOf(account);
    // Read at each call: an episode started before goes on where it was left (US-40).
    const resumeAt = (key: ItemKey) => library?.resumeAt(key);
    finder = catalogue === undefined ? null : createNextEpisodes({ catalogue, itemOf, resumeAt });
    stopRevalidated = catalogue?.onRevalidated(({ ref, changed }) => {
      if (changed && ref.store === 'series-detail' && ref.id === current?.seriesId) peek();
    });
  }

  return {
    next,
    follow(on) {
      if (current?.itemKey === on.itemKey) return;
      if (current?.accountId !== on.accountId) readFrom(on.accountId);
      current = on;
      next.set(null);
      peek();
    },
    resolve(from) {
      starting?.abort();
      if (finder === null) return Promise.resolve(null);
      const turn = new AbortController();
      starting = turn;
      return finder.resolve(from, turn.signal).then((found) => {
        if (starting === turn) starting = null;
        return turn.signal.aborted ? null : found;
      });
    },
    dispose() {
      peeking?.abort();
      starting?.abort();
      current = null;
      stopRevalidated?.();
    },
  };
}
