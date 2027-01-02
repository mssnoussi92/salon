// Several saved accounts for Home's tests (US-69b): each with its own stand-in library, catalogue
// and nickname, on made-up hosts, and what the root gives Home over them. The lists together follow
// who takes part and the view, by CORE-11c's and CORE-19d's rules in short: each record with its
// account, newest first or as added, and one row per channel title. Placeholders only.
import type { GroupedChannel, GroupedChange, LibraryBadge } from '@salon/core/app';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  splitItemKey,
  type AccountId,
  type Favourite,
  type ItemSummary,
  type LibraryKey,
  type Programme,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import type {
  AccountPages,
  AcrossAccounts,
  PageAccount,
  TogetherLists,
} from '../../shell/types.ts';
import { listsByTitle } from '../../shell/by-title.test-support.ts';
import { createGroupedZapLists, type GroupedZapLists } from '../live/zap-rows.ts';
import { fakePages } from '../movie-detail/test-support.tsx';
import { summaryOf } from './rows.ts';
import {
  ACCOUNT,
  LIBRARY_KEY,
  badgeIndex,
  fakeCatalogue,
  fakeLibrary,
  type FakeCatalogue,
  type FakeLibrary,
  type LibraryContent,
} from './test-support.tsx';
import type { HomeAccounts, HomeRecord } from './types.ts';

const account = (n: number, host: string): PageAccount => ({
  id: accountIdFromBytes(new Array<number>(16).fill(n)),
  libraryKey: libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 })),
});

export const MAIN: PageAccount = { id: ACCOUNT.id, libraryKey: LIBRARY_KEY };
export const BACKUP = account(7, 'backup.example');
export const CABIN = account(9, 'cabin.example');

/** `record` in another server's library. */
export function movedTo<T extends Favourite | Progress>(record: T, { libraryKey }: PageAccount): T {
  const id = splitItemKey(record.itemKey)?.providerId ?? '';
  return { ...record, libraryKey, itemKey: itemKeyOf(libraryKey, record.kind, id) };
}

interface Member extends PageAccount {
  readonly nickname: string;
  readonly library: FakeLibrary;
  readonly catalogue: FakeCatalogue;
}

/** One account's content, written with MAIN's keys; it is moved to its own library. */
export interface MemberContent extends LibraryContent {
  readonly account: PageAccount;
  readonly nickname: string;
  readonly seriesDetails?: readonly SeriesDetail[];
}

export interface Household {
  readonly first: Member;
  readonly members: readonly Member[];
  readonly pages: AccountPages;
  readonly across: AcrossAccounts;
  readonly home: HomeAccounts & { readonly zap: GroupedZapLists };
  readonly view: WritableStore<'all' | 'one'>;
  readonly takingPart: WritableStore<readonly AccountId[]>;
  /** Grouped Live TV's favourites, asked for: Home's favourite channels under All accounts. */
  readonly favourites: Mock<() => Promise<readonly GroupedChannel[]>>;
  /** The star of a channel, for every account that has it. */
  readonly setFavourite: Mock<(row: GroupedChannel, on: boolean) => Promise<void>>;
  /** Tells what `live.onChanged` says. */
  changed(what: 'rail' | 'favourites'): void;
  /** An account expires (it takes no part any more), or is back. */
  expire(who: PageAccount): void;
  back(who: PageAccount): void;
}

function memberOf(content: MemberContent): Member {
  const { id, libraryKey } = content.account;
  const moved = <T extends Favourite | Progress>(records: readonly T[] | undefined) =>
    records?.map((record) => movedTo(record, content.account)) ?? [];
  const library = fakeLibrary({
    ...content,
    continueWatching: moved(content.continueWatching),
    records: moved(content.records),
    live: moved(content.live),
    movie: moved(content.movie),
    series: moved(content.series),
  });
  library.state.set({ libraryKey, loaded: content.loaded ?? true });
  return {
    id,
    libraryKey,
    nickname: content.nickname,
    library,
    catalogue: fakeCatalogue(content.seriesDetails),
  };
}

const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((item, i) => item === b[i]);

export function household(contents: readonly [MemberContent, ...MemberContent[]]): Household {
  const members = contents.map(memberOf);
  const [first] = members;
  if (first === undefined) throw new Error('no account');
  const view = writable<'all' | 'one'>('all');
  const takingPart = writable<readonly AccountId[]>(members.map(({ id }) => id));
  // The first one is in use. Ended, with one other left, the screens are that one's (core's `areTogether`).
  const together = derived(
    [view, takingPart],
    ([now, ids]) => now === 'all' && (ids.length >= 2 || (ids.length === 1 && ids[0] !== first.id)),
  );
  const taking = (): readonly Member[] => members.filter(({ id }) => takingPart.get().includes(id));

  function rowOf<T extends Favourite | Progress>(
    pick: (library: FakeLibrary) => ReadableStore<readonly T[]>,
    order: (a: T, b: T) => number,
    limit = Infinity,
  ): ReadableStore<readonly HomeRecord<T>[]> {
    const cards = new WeakMap<T, HomeRecord<T>>();
    const cardOf = (record: T, accountId: AccountId): HomeRecord<T> => {
      const card = cards.get(record) ?? { ...record, accountId };
      cards.set(record, card);
      return card;
    };
    const stores: readonly ReadableStore<unknown>[] = [
      takingPart,
      ...members.flatMap(({ library }) => [pick(library), library.state]),
    ];
    return derived(
      stores,
      () =>
        taking()
          .filter(({ library }) => library.state.get().loaded)
          .flatMap(({ id, library }) =>
            pick(library)
              .get()
              .map((record) => cardOf(record, id)),
          )
          .sort(order)
          .slice(0, limit),
      sameItems,
    );
  }

  const newest = (a: Progress, b: Progress): number => b.updatedAt - a.updatedAt;
  const byAdded = (a: Favourite, b: Favourite): number => a.addedAt - b.addedAt;
  const libraryOf = (libraryKey: LibraryKey): FakeLibrary => {
    const member = members.find((each) => each.libraryKey === libraryKey);
    if (member === undefined) throw new Error('not a saved server');
    return member.library;
  };
  const library = {
    ready: () => Promise.resolve(),
    state: derived(
      [
        takingPart,
        ...members.map((each) => each.library.state),
      ] as readonly ReadableStore<unknown>[],
      () => ({ loaded: taking().every((each) => each.library.state.get().loaded) }),
      (a, b) => a.loaded === b.loaded,
    ),
    continueWatching: rowOf((each) => each.continueWatching, newest, 20),
    lastEpisodes: rowOf((each) => each.lastEpisodes, newest),
    lastChannel: derived(
      [
        takingPart,
        ...members.map((each) => each.library.lastChannel),
      ] as readonly ReadableStore<unknown>[],
      () =>
        taking()
          .flatMap(({ id, library: own }) => {
            const last = own.lastChannel.get();
            return last === null ? [] : [{ ...last, accountId: id }];
          })
          .sort((a, b) => b.watchedAt - a.watchedAt)[0] ?? null,
      (a, b) => a?.itemKey === b?.itemKey && a?.accountId === b?.accountId,
    ),
    favourites: {
      movie: rowOf((each) => each.movie, byAdded),
      series: rowOf((each) => each.series, byAdded),
    },
    badges: derived(
      members.map((each) => each.library.badges),
      (indexes) => {
        const known = new Map<string, LibraryBadge>();
        return {
          ...badgeIndex(known as never),
          get: (key: Parameters<ReturnType<typeof badgeIndex>['get']>[0]) =>
            indexes
              .map((index) => index.get(key))
              .find((badge) => badge.fav || badge.progress !== 'none') ?? {
              fav: false,
              progress: 'none' as const,
            },
        };
      },
    ),
    progressOf: (itemKey: Progress['itemKey']) =>
      libraryOf(splitItemKey(itemKey)?.libraryKey as LibraryKey).records.get(itemKey),
    of: (libraryKey: LibraryKey) => libraryOf(libraryKey).service,
  };

  /** One answer an account, each in its own time: what CORE-19d's `nowNext` asks for. */
  const nowNext = vi.fn((accountId: AccountId, items: readonly ItemSummary[]) => {
    const member = members.find(({ id }) => id === accountId);
    return member === undefined
      ? Promise.resolve(new Map<string, readonly Programme[]>())
      : member.catalogue.nowNext(items);
  });
  const listeners = new Set<(change: GroupedChange) => void>();
  const favourites = vi.fn(() => {
    const rows = new Map<string, GroupedChannel>();
    for (const { id, libraryKey, library: own } of taking()) {
      for (const record of own.live.get()) {
        const item = summaryOf(record);
        if (item === null) continue;
        const source = {
          accountId: id,
          libraryKey,
          item,
          itemKey: record.itemKey,
          langHint: record.snapshot.langTags ?? [],
        };
        const row = rows.get(item.title);
        rows.set(item.title, {
          key: item.title,
          sources: row === undefined ? [source] : [...row.sources, source],
        });
      }
    }
    return Promise.resolve([...rows.values()] as readonly GroupedChannel[]);
  });
  const setFavourite = vi.fn<(row: GroupedChannel, on: boolean) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const changed = (what: 'rail' | 'favourites'): void => {
    for (const listener of [...listeners]) listener({ what });
  };
  const byTitle = listsByTitle(
    members.map(({ id, libraryKey, library: own }) => ({ id, libraryKey, service: own.service })),
    takingPart,
    derived([view], (now) => now[0] === 'all' && members.length >= 2),
  );
  const { progress, favourites: stars, saved, whole } = byTitle.library;
  const lists = {
    ...byTitle,
    library: { ...library, progress, favourites: stars, saved, whole },
    live: {
      favourites,
      setFavourite,
      nowNext,
      onChanged(listener: (change: GroupedChange) => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
  } as unknown as TogetherLists; // only what Home reads

  const pages = fakePages(members.map((each) => ({ ...each, catalogue: each.catalogue.service })));
  const several = members.length >= 2;
  const order = (ids: readonly AccountId[]): readonly AccountId[] =>
    members.map(({ id }) => id).filter((id) => ids.includes(id));
  return {
    first,
    members,
    pages: { ...pages, together },
    across: {
      load: () => Promise.resolve(several ? lists : null),
      loaded: () => (several ? lists : null),
      missing: () => false,
    },
    home: { takingPart, zap: createGroupedZapLists() },
    view,
    takingPart,
    favourites,
    setFavourite,
    changed,
    expire({ id }) {
      takingPart.set(takingPart.get().filter((one) => one !== id));
      changed('rail');
    },
    back({ id }) {
      takingPart.set(order([...takingPart.get(), id]));
      changed('rail');
    },
  };
}
