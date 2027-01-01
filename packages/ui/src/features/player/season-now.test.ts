// The seasons and episodes beside the one that plays (US-34b): read once from the saved details, those
// of the account that plays, and none when nothing can be read. Invented series and accounts only.
import type { BadgeIndex, LibraryService, Revalidated } from '@salon/core/app';
import {
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type LibraryKey,
  type SeriesDetail,
} from '@salon/core/domain';
import { writable, type PlayContext } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../../shell/types.ts';
import { episodeItem } from '../series-detail/episodes.ts';
import { createSeasonFollower } from './season-now.ts';

const HOME = 'home' as AccountId;
const ATTIC = 'attic' as AccountId;
const libraryOf = (account: AccountId): LibraryKey =>
  libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host: `${account}.example`, port: 8080 }));
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const seriesOf = (id: string): ItemSummary => ({
  kind: 'series',
  id,
  name: 'Lanterns of Harrowmere',
  title: 'Lanterns of Harrowmere',
  categoryIds: ['300'],
});
const ep = (seriesId: string, season: number, number: number): Episode => ({
  id: `${seriesId}${String(season)}${String(number)}`,
  seriesId,
  season,
  number,
  container: 'mkv',
});
/** `counts` episodes in the first season, in the second, and so on. */
const detailOf = (id: string, counts: readonly number[]): SeriesDetail => ({
  id,
  seasons: counts.map((_, index) => ({ number: index + 1 })),
  episodes: counts.flatMap((count, index) =>
    Array.from({ length: count }, (_, at) => ep(id, index + 1, at + 1)),
  ),
  fetchedAt: 1,
});

const contextOf = (account: AccountId, episode: Episode): PlayContext => ({
  accountId: account,
  item: episodeItem(seriesOf(episode.seriesId), episode),
  itemKey: itemKeyOf(libraryOf(account), 'episode', episode.id),
  seriesId: episode.seriesId,
  langHint: ['fr'],
});

/** One account: the details it has (null: refused), and its library's minutes. */
function account(detail: SeriesDetail | null, minutes = new Map<ItemKey, number>()) {
  const listeners = new Set<(event: Revalidated) => void>();
  const state = {
    detail,
    seriesDetail: vi.fn(() =>
      state.detail === null
        ? Promise.reject(new Error('refused'))
        : Promise.resolve({ data: state.detail, fetchedAt: 1, stale: false, origin: 'cache' }),
    ),
    listeners,
    revalidate(id: string) {
      const event = { ref: { store: 'series-detail', id }, changed: true } as Revalidated;
      for (const listener of listeners) listener(event);
    },
  };
  const badges = writable<BadgeIndex | null>(new Map());
  const services = {
    catalogue: {
      seriesDetail: state.seriesDetail,
      onRevalidated(listener: (event: Revalidated) => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
    library: { resumeAt: (key: ItemKey) => minutes.get(key), badges } as unknown as LibraryService,
  } as unknown as Pick<AppServices, 'catalogue' | 'library'>; // only what it reads
  return { state, services, badges };
}

function follower(accounts: Partial<Record<string, ReturnType<typeof account>>>) {
  const made = createSeasonFollower((id) => accounts[id]?.services ?? {});
  const { season } = made;
  const seen: unknown[] = [];
  season.subscribe((list) => seen.push(list?.playing ?? null));
  const follow = (chosen: PlayContext, copy: PlayContext | null): void => made.follow(chosen, copy);
  return { season, follow, dispose: () => made.dispose(), seen };
}

describe('the list of the episode that plays', () => {
  it('has every season in its order, the one that plays, and the library’s own minutes', async () => {
    const there = new Map<ItemKey, number>([[itemKeyOf(libraryOf(HOME), 'episode', '7022'), 480]]);
    const home = account(detailOf('70', [3, 2]), there);
    const { season, follow } = follower({ [HOME]: home });
    follow(contextOf(HOME, ep('70', 1, 2)), null);
    expect(season.get()).toBeNull();
    await settle();
    const list = season.get();
    expect(list?.seasons.map(({ number, count }) => [number, count])).toEqual([
      [1, 3],
      [2, 2],
    ]);
    expect([list?.number, list?.playing]).toEqual([1, '7012']);
    expect(list?.badges).toBe(home.badges);
    expect(list?.series).toMatchObject({ id: '70', title: 'Lanterns of Harrowmere' });
    expect(list?.contextOf(ep('70', 2, 2))).toEqual({
      ...contextOf(HOME, ep('70', 2, 2)),
      startAtSec: 480,
    });
    expect(list?.contextOf(ep('70', 2, 1))).not.toHaveProperty('startAtSec');
  });

  it('stays while another episode of the series starts, and marks that one at once', async () => {
    const home = account(detailOf('70', [3, 2]));
    const { season, follow, seen } = follower({ [HOME]: home });
    follow(contextOf(HOME, ep('70', 1, 2)), null);
    await settle();
    follow(contextOf(HOME, ep('70', 2, 1)), null);
    expect([season.get()?.number, season.get()?.playing]).toEqual([2, '7021']);
    await settle();
    // Never without a list in between.
    expect(seen).not.toContain(null);
    // The same episode again asks for nothing.
    const reads = home.state.seriesDetail.mock.calls.length;
    follow(contextOf(HOME, ep('70', 2, 1)), null);
    expect(home.state.seriesDetail).toHaveBeenCalledTimes(reads);
  });

  it('is read again when its details changed, and only for its own series', async () => {
    const home = account(detailOf('70', [3]));
    const { season, follow, dispose } = follower({ [HOME]: home });
    follow(contextOf(HOME, ep('70', 1, 2)), null);
    await settle();
    home.state.detail = detailOf('70', [4]);
    home.state.revalidate('71');
    await settle();
    expect(season.get()?.episodes.get(1)).toHaveLength(3);
    home.state.revalidate('70');
    await settle();
    expect(season.get()?.episodes.get(1)).toHaveLength(4);
    dispose();
    expect(home.state.listeners.size).toBe(0);
  });

  it('none when nothing can be read: refused, no catalogue, no series, or not one of its episodes', async () => {
    const on = contextOf(HOME, ep('70', 1, 2));
    const loose = { ...on, seriesId: '' };
    for (const [accounts, ctx] of [
      [{ [HOME]: account(null) }, on],
      [{}, on],
      [{ [HOME]: account(detailOf('70', [3])) }, loose],
      [{ [HOME]: account(detailOf('70', [1])) }, on],
    ] as const) {
      const { season, follow } = follower(accounts);
      follow(ctx, null);
      await settle();
      expect(season.get()).toBeNull();
    }
  });
});

describe('another account’s copy plays for the episode chosen', () => {
  const chosen = contextOf(HOME, ep('70', 1, 2));
  const copy: PlayContext = { ...contextOf(ATTIC, ep('80', 1, 2)), origin: chosen };

  it('the list is that account’s; the favourite stays the series chosen', async () => {
    const accounts = {
      [HOME]: account(detailOf('70', [3])),
      [ATTIC]: account(detailOf('80', [3, 5])),
    };
    const { season, follow } = follower(accounts);
    follow(chosen, null);
    await settle();
    follow(chosen, copy);
    // The list there is stays until the other one is read.
    expect(season.get()?.playing).toBe('7012');
    await settle();
    expect(season.get()).toMatchObject({ playing: '8012', series: { id: '70' } });
    expect(season.get()?.seasons).toHaveLength(2);
    expect(season.get()?.contextOf(ep('80', 2, 4))).toEqual(contextOf(ATTIC, ep('80', 2, 4)));
    expect(season.get()?.contextOf(ep('80', 2, 4))).not.toHaveProperty('origin');
    // The chosen one plays again.
    follow(chosen, null);
    expect(season.get()?.playing).toBe('7012');
  });

  it('without its details, the list of the account chosen; without either, none', async () => {
    const bare = { ...copy, seriesId: '' };
    for (const [accounts, standIn, playing] of [
      [{ [HOME]: account(detailOf('70', [3])), [ATTIC]: account(null) }, copy, '7012'],
      [
        { [HOME]: account(detailOf('70', [3])), [ATTIC]: account(detailOf('80', [3])) },
        bare,
        '7012',
      ],
      [{ [HOME]: account(null), [ATTIC]: account(detailOf('80', [3])) }, copy, '8012'],
      [{ [HOME]: account(null), [ATTIC]: account(null) }, copy, undefined],
    ] as const) {
      const { season, follow } = follower(accounts);
      follow(chosen, standIn);
      await settle();
      expect(season.get()?.playing).toBe(playing);
    }
  });
});
