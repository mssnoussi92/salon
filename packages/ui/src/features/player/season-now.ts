// The seasons and episodes of the series on screen (US-34b; 05 §4.11.1, §4.11.4): what the episodes' sheet
// and the Fold's second page list, from the details that the series' page reads too, in the cache. They are
// those of the account that plays: a copy's when another account's stands in for the episode chosen
// (ADR-0020 §3.9) and its details can be read, else the chosen one's. Null while nothing is read: the key
// isn't there then, so no press opens an empty sheet. No stream URL is asked for here, and nothing is logged.
import type { BadgeIndex } from '@salon/core/app';
import {
  itemKeyOf,
  splitItemKey,
  type AccountId,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type SeriesDetail,
} from '@salon/core/domain';
import { writable, type PlayContext, type ReadableStore } from '@salon/core/ports';
import type { AppServices } from '../../shell/types.ts';
import { seasonIndexOf, type SeasonIndex } from '../series-detail/episodes.ts';
import { itemOf, seriesItemOf } from './next-episode.ts';

type Services = Pick<AppServices, 'catalogue' | 'library'>;

export interface SeasonNow extends SeasonIndex {
  /** The season of the episode that plays, and that episode's ID in this list. */
  readonly number: number;
  readonly playing: string;
  /** The series of the episode chosen, for its favourite (05 §4.11.1 More): not a stand-in's. */
  readonly series: ItemSummary | null;
  /** What the library of this list's account knows of an episode: watched, or how far. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  keyOf(episode: Episode): ItemKey;
  /** `episode` as the player takes it, from where it was left. */
  contextOf(episode: Episode): PlayContext;
}

export interface SeasonFollower {
  /** Null while it isn't known, and for an episode whose details have no such one. */
  readonly season: ReadableStore<SeasonNow | null>;
  /** The screen is on `chosen`; `copy`: what plays for it from another account. */
  follow(chosen: PlayContext, copy: PlayContext | null): void;
  dispose(): void;
}

const NO_BADGES = writable<BadgeIndex | null>(null);

/** The seasons of `on`'s series, read in `data`; null when it has no such episode. */
function seasonsOf(
  on: PlayContext,
  data: SeriesDetail,
  index: SeasonIndex,
  library: Services['library'],
): SeasonNow | null {
  const own = data.episodes.find((episode) => episode.id === on.item.id);
  const parts = splitItemKey(on.itemKey);
  if (own === undefined || parts === null) return null;
  const keyOf = (episode: Episode): ItemKey => itemKeyOf(parts.libraryKey, 'episode', episode.id);
  return {
    ...index,
    number: own.season,
    playing: own.id,
    series: seriesItemOf(data, on),
    badges: library?.badges ?? NO_BADGES,
    keyOf,
    contextOf(episode) {
      const itemKey = keyOf(episode);
      const startAtSec = library?.resumeAt(itemKey);
      return {
        accountId: on.accountId,
        item: itemOf(episode, data, on),
        itemKey,
        seriesId: on.seriesId ?? data.id,
        ...(on.langHint === undefined ? {} : { langHint: on.langHint }),
        ...(startAtSec !== undefined && startAtSec > 0 ? { startAtSec } : {}),
      };
    },
  };
}

/** The list of one episode at a time, read again when its series' details change. */
function createReader(servicesOf: (account: AccountId) => Services, changed: () => void) {
  let on: PlayContext | null = null;
  let list: SeasonNow | null = null;
  let held: { readonly data: SeriesDetail; readonly index: SeasonIndex } | null = null;
  let turn: AbortController | null = null;
  let stop = (): void => undefined;

  const read = async (from: PlayContext, seriesId: string): Promise<void> => {
    turn?.abort();
    const mine = new AbortController();
    turn = mine;
    const { catalogue, library } = servicesOf(from.accountId);
    if (catalogue === undefined) return;
    try {
      const o = { priority: 'background', signal: mine.signal } as const;
      const { data } = await catalogue.seriesDetail(seriesId, o);
      if (turn !== mine) return;
      held = { data, index: seasonIndexOf(data) };
      list = seasonsOf(from, data, held.index, library);
      changed();
    } catch {
      // Not read, or the screen moved on: no list, and nothing to say.
    }
  };

  const leave = (): void => {
    stop();
    stop = () => undefined;
    turn?.abort();
    turn = null;
  };

  return {
    list: () => list,
    /** False when it is on `next` already. */
    follow(next: PlayContext | null): boolean {
      if (on?.itemKey === next?.itemKey && on?.accountId === next?.accountId) return false;
      const same = on !== null && on.accountId === next?.accountId && on.seriesId === next.seriesId;
      leave();
      on = next;
      const seriesId = next?.seriesId;
      if (next === null || seriesId === undefined || seriesId === '') {
        list = held = null;
        return true;
      }
      const { catalogue, library } = servicesOf(next.accountId);
      // Another episode of the list: it stays there, and marks that one at once.
      if (!same) held = null;
      list = held === null ? null : seasonsOf(next, held.data, held.index, library);
      stop =
        catalogue?.onRevalidated(({ ref, changed: fresh }) => {
          if (fresh && ref.store === 'series-detail' && ref.id === seriesId) {
            void read(next, seriesId);
          }
        }) ?? stop;
      void read(next, seriesId);
      return true;
    },
    dispose: leave,
  };
}

export function createSeasonFollower(servicesOf: (account: AccountId) => Services): SeasonFollower {
  const season = writable<SeasonNow | null>(null);
  const put = (): void => {
    const own = chosen.list();
    const list = copy.list() ?? own;
    season.set(list === null ? null : { ...list, series: own?.series ?? null });
  };
  const chosen = createReader(servicesOf, put);
  const copy = createReader(servicesOf, put);
  return {
    season,
    follow(film, standIn) {
      const moved = chosen.follow(film);
      if (copy.follow(standIn) || moved) put();
    },
    dispose() {
      chosen.dispose();
      copy.dispose();
    },
  };
}
