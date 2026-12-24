// A series in two accounts, its lists read (CORE-20; DESIGN.md §7, §9): the same episode in another
// series of its card, and the one that only another account has. The rules are ./series.ts's. Main
// thread.
//
// - `user`: somebody waits, at the end of an episode, on a page, or for the copy that follows one that
//   doesn't play. A day's list is in the cache. One that takes longer than `LIST_WAIT_MS` is given up:
//   it is as if the account hadn't the episode.
// - `background`: an episode was left, and nobody waits. Its own series' list is the one the player
//   worked from, in the cache. The other's is asked for once a day at most, one that failed too, in
//   its account's turn, and only while nothing plays here from that account, whose one connection is
//   the stream's: a play takes it back, and the list is asked for again once the stream has gone.
// - Logs carry codes only, never a title, a card's key, an account or a host.
import { episodeAfter, splitItemKey, toAppError, type AccountId } from '../../../domain/index.ts';
import type {
  Clock,
  Logger,
  PlaybackState,
  ReadableStore,
  RequestPriority,
} from '../../../ports/index.ts';
import { episodeCopy } from '../episode-item.ts';
import { linked } from '../linked.ts';
import type { AccountCatalogues, AccountItem, Turns } from '../types.ts';
import { copiesInOrder } from './best.ts';
import { cardKeyOf } from './card-copies.ts';
import { nextElsewhere, sameEpisode } from './series.ts';
import type { CardEpisodes, CardMemory, EpisodeRef, SeriesList } from './types.ts';

/** How long somebody waits for a list. */
export const LIST_WAIT_MS = 5_000;
const DAY_MS = 24 * 60 * 60_000;

export interface CardEpisodesDeps {
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  /** The accounts' turns to be read (`createAccountTurns`), shared with the rails. */
  readonly turns: Turns;
  /** `PlaybackController.state`. */
  readonly playback: ReadableStore<PlaybackState>;
  readonly memory: Pick<CardMemory, 'of'>;
  readonly clock: Pick<Clock, 'after' | 'monotonic'>;
  readonly log: Logger;
}

type SeriesRef = Pick<EpisodeRef, 'accountId' | 'seriesId'>;

export function createCardEpisodes(deps: CardEpisodesDeps): CardEpisodes {
  const { catalogues, turns, playback, memory, clock, log } = deps;
  /** When a list couldn't be read in the background, by series: not asked for again that day. */
  const failed = new Map<string, number>();

  /** A stream of that account is open here, or one is on its way in or out. */
  const isPlaying = (id: AccountId): boolean => {
    const now = playback.get();
    if (now.s === 'releasing') return true;
    return now.s !== 'idle' && now.s !== 'failed' && now.ctx.accountId === id;
  };

  /** A signal that aborts as soon as `look` says so of the playback, now or later. */
  function whenever(look: () => boolean): {
    readonly signal: AbortSignal;
    readonly stop: () => void;
  } {
    const control = new AbortController();
    const see = (): void => {
      if (look()) control.abort();
    };
    const stop = playback.subscribe(see);
    see();
    return { signal: control.signal, stop };
  }

  /** Resolves once nothing plays from that account. */
  async function free(id: AccountId): Promise<void> {
    const { signal, stop } = whenever(() => !isPlaying(id));
    if (!signal.aborted) {
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
    stop();
  }

  /** The code of a list that wasn't read. */
  function notRead(caught: unknown): string {
    const { code } = toAppError(caught, 'load-detail');
    log.info('cards: a series was not read', { code });
    return code;
  }

  /** A list that somebody waits for, or that is in the cache. */
  async function read(
    { accountId, seriesId }: SeriesRef,
    priority: RequestPriority,
    outer?: AbortSignal,
  ): Promise<SeriesList | null> {
    const late = new AbortController();
    const stop = clock.after(LIST_WAIT_MS, () => late.abort());
    const { signal, unlink } = linked([outer, late.signal]);
    try {
      return (await catalogues.of(accountId).seriesDetail(seriesId, { priority, signal })).data;
    } catch (caught) {
      notRead(caught);
      return null;
    } finally {
      stop();
      unlink();
    }
  }

  /** Another series' list, for an episode that was left. */
  async function readBehind({ accountId, seriesId }: SeriesRef): Promise<SeriesList | null> {
    const key = `${accountId}|${seriesId}`;
    const before = failed.get(key);
    if (before !== undefined && clock.monotonic() - before < DAY_MS) return null;
    for (;;) {
      await free(accountId);
      const { signal, stop } = whenever(() => isPlaying(accountId));
      const lists: SeriesList[] = [];
      try {
        await turns.run(accountId, signal, async () => {
          // An older one is read again first: this request, and none behind it.
          const o = { priority: 'background', maxAgeMs: DAY_MS, signal } as const;
          lists.push((await catalogues.of(accountId).seriesDetail(seriesId, o)).data);
        });
      } catch (caught) {
        if (!signal.aborted) {
          const code = notRead(caught);
          // Offline, or an account that went away: its provider wasn't asked.
          if (code !== 'DEVICE_OFFLINE' && code !== 'UNKNOWN') failed.set(key, clock.monotonic());
          return null;
        }
      } finally {
        stop();
      }
      if (lists[0] !== undefined) return lists[0];
    }
  }

  const seriesOf = ({ accountId, item }: AccountItem) => ({ accountId, seriesId: item.id });
  const placeIn = (here: SeriesList | null, { itemKey }: Pick<EpisodeRef, 'itemKey'>) =>
    here?.episodes.find(({ id }) => id === splitItemKey(itemKey)?.providerId);

  return {
    list: (series) => read(series, 'user'),

    async same(from, to, lane, signal) {
      const here = await read(from, lane, signal);
      const at = placeIn(here, from);
      if (here === null || at === undefined) return null;
      const series = seriesOf(to);
      const there = await (lane === 'user' ? read(series, lane, signal) : readBehind(series));
      const found = there === null ? null : sameEpisode(here, there, at);
      return found === null ? null : episodeCopy(to, found);
    },

    async next(from, choiceOf, signal) {
      const key = cardKeyOf(from);
      const card = key === null ? undefined : memory.of(key);
      const own = card?.sources.find(
        ({ accountId, itemKey }) => accountId === from.accountId && itemKey === key,
      );
      if (card === undefined || own === undefined) return null;
      const here = await read(seriesOf(own), 'user', signal);
      const at = placeIn(here, from);
      if (here === null || at === undefined || episodeAfter(here, at) !== undefined) return null;
      const choice = choiceOf(card);
      for (const copy of copiesInOrder(card, choice)) {
        if (copy === own || !choice.accounts.includes(copy.accountId)) continue;
        const there = await read(seriesOf(copy), 'user', signal);
        const found = there === null ? null : nextElsewhere(here, there, at);
        if (found !== null) return episodeCopy(copy, found);
      }
      return null;
    },
  };
}
