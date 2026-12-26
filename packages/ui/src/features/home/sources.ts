// Where Home's rows come from (US-16, US-69; 05 §4.5; ADR-0020 §10): the account in use's library,
// or every taking-part account's together. Both give the same rows, so Home draws them the same
// way and changes from one to the other in place, under the focus (home-model.ts).
// - One account saved, or one chosen: today's Home. Its LibraryService's lists, its catalogue for Up
//   next and its live categories in the background; nothing of the other accounts is read (§10.7).
// - Under All accounts the films and series are read by title (US-71; by-title.ts), also when the other
//   accounts have ended and one alone is left.
// - Together: CORE-11c's AccountsLibrary, each record with the account its card opens or plays from,
//   and grouped Live TV's favourite channels, a tile per channel whatever the accounts that have it.
//   Library reads only (US-16 AC4): an account that is slow or down is missing nothing here.
import type { BadgeIndex, GroupedChannel, OneLibrary } from '@salon/core/app';
import type { AccountId, LibraryKey, Programme } from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AccountPages, AppContext, TogetherLists } from '../../shell/types.ts';
import { createHomeCatalogues, warmLiveTv } from './accounts.ts';
import { rowsByTitle, type TitleRows } from './by-title.ts';
import type { EveningChannel } from './evening-programmes.ts';
import { homeRows, isGrouped, sameRows } from './rows.ts';
import type {
  HomeAccounts,
  HomeChannel,
  HomeDeps,
  HomeLastChannel,
  HomeRow,
  UpNextMemory,
} from './types.ts';
import { createUpNext, type UpNext } from './up-next.ts';

export interface HomeSource {
  /** The rows with something in them; a new value only when one changed. */
  readonly rows: ReadableStore<readonly HomeRow[]>;
  readonly badges: ReadableStore<BadgeIndex | null>;
  /** Every library shown is read: the rows are whole. */
  readonly read: ReadableStore<boolean>;
  /** Up next's series details are known or failed. */
  readonly settled: ReadableStore<boolean>;
  /**
   * The rows on screen stay while a library is read, instead of the ones still coming in: an
   * account that joins, or another account put in use, moves a library for a moment. The records
   * name their account, so a card kept on screen still plays from the right one. Not with one
   * account, whose cards play from the account in use: a switch empties its Home at once.
   */
  readonly keepsRows: boolean;
  /** The channel watched last, when its server is shown here and its category isn't hidden (J1). */
  readonly lastChannel: ReadableStore<HomeLastChannel | null>;
  /** What a channel shows now and next (US-23); undefined: no answer. */
  nowNext(channel: EveningChannel, signal: AbortSignal): Promise<readonly Programme[] | undefined>;
  /** The library a record is in: its resume point and its removal (ADR-0020 §10.5). */
  libraryOf(libraryKey: LibraryKey): OneLibrary | undefined;
  /** Takes a channel out of the favourites, in every account that has it there (US-25, US-67b). */
  unstar(channel: HomeChannel): Promise<unknown>;
  /** Films and series by title, whichever accounts have them (US-71); null: the account in use's own. */
  readonly titles: Pick<TitleRows, 'open' | 'remove'> | null;
  dispose(): void;
}

export interface SourceDeps {
  readonly ctx: AppContext;
  readonly deps: HomeDeps;
  readonly memory: UpNextMemory;
  /** Home drew its rows. */
  readonly drawn: ReadableStore<boolean>;
  /** The accounts whose live categories this Home has asked for: once each, whatever the view. */
  readonly warmed: Set<AccountId>;
}

const always = <T>(value: T): ReadableStore<T> => writable(value);

/** Home's rows from a library's lists, Up next's cards and the favourite channels. */
function rowsOf(
  library: Pick<TitleRows, 'continueWatching' | 'favourites'> | OneLibrary,
  upNext: UpNext,
  channels: ReadableStore<Extract<HomeRow, { id: 'channels' }>['items']>,
): ReadableStore<readonly HomeRow[]> {
  return derived(
    [
      library.continueWatching,
      upNext.cards,
      channels,
      library.favourites.movie,
      library.favourites.series,
    ],
    ([continueWatching, next, live, movies, series]) =>
      homeRows(continueWatching, next, live, movies, series),
    sameRows,
  );
}

/**
 * The account in use's Home. `lists`: the view is All accounts and the others have ended, so its films
 * and its series go by title (DESIGN.md §11 of core's cards).
 */
function ownSource(
  { ctx, deps, memory, warmed }: SourceDeps,
  lists: TogetherLists | null,
): HomeSource {
  const { library, catalogue } = ctx.services;
  const inUse = deps.account.get()?.id;
  if (inUse === undefined || !warmed.has(inUse)) {
    if (inUse !== undefined) warmed.add(inUse);
    // The live categories, so Live TV opens on cached data. Background: it never delays a screen,
    // and its failure is Live TV's to show.
    catalogue?.categories('live', { priority: 'background' }).catch(() => undefined);
  }
  const nowNext: HomeSource['nowNext'] = async ({ item }, signal) =>
    (await catalogue?.nowNext([item], { signal }))?.get(item.id);
  if (library === undefined) {
    return {
      rows: always([]),
      badges: always(null),
      read: always(true),
      settled: always(true),
      keepsRows: false,
      lastChannel: always(null),
      nowNext,
      libraryOf: () => undefined,
      unstar: () => Promise.resolve(),
      titles: null,
      dispose: () => undefined,
    };
  }
  const titles = lists === null ? null : rowsByTitle(lists, false);
  const upNext = createUpNext({
    library: titles?.upNext ?? library,
    catalogueOf: () => catalogue,
    listenTo: catalogue,
    clock: ctx.clock,
    memory,
  });
  return {
    rows: rowsOf(titles ?? library, upNext, library.favourites.live),
    badges: titles?.badges ?? library.badges,
    read: derived(
      [library.state, titles?.state ?? library.state],
      ([own, all]) => own.loaded && all.loaded,
    ),
    settled: upNext.settled,
    keepsRows: false,
    lastChannel: library.lastChannel,
    nowNext,
    libraryOf: () => library,
    unstar: async (channel) => {
      if (!isGrouped(channel)) await library.setFavourite(channel, false);
    },
    titles,
    dispose: () => upNext.dispose(),
  };
}

/** Two answers draw and play the same: the row keeps its array. */
function sameChannels(
  a: readonly GroupedChannel[] | null,
  b: readonly GroupedChannel[] | null,
): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.length === b.length &&
    a.every((row, i) => {
      const other = b[i];
      return (
        row.key === other?.key &&
        row.sources.length === other.sources.length &&
        row.sources.every(({ accountId, itemKey, item }, at) => {
          const source = other.sources[at];
          return (
            source?.accountId === accountId &&
            source.itemKey === itemKey &&
            source.item.title === item.title &&
            source.item.image === item.image
          );
        })
      );
    })
  );
}

/** The favourite channels of every taking-part account; null until they are read. */
function favouriteChannels(live: TogetherLists['live']): {
  readonly channels: ReadableStore<readonly GroupedChannel[] | null>;
  readonly stop: Unsubscribe;
} {
  const channels = writable<readonly GroupedChannel[] | null>(null, sameChannels);
  let asked = 0;
  const read = (): void => {
    asked += 1;
    const mine = asked;
    // Library reads: they never reject, and wait for no account.
    void live.favourites().then((rows) => {
      if (mine === asked) channels.set(rows);
    });
  };
  const stopLive = live.onChanged(({ what }) => {
    if (what !== 'channels') read();
  });
  read();
  return {
    channels,
    stop() {
      asked += 1;
      stopLive();
    },
  };
}

/** Every taking-part account's Home. */
function togetherSource(
  { ctx, deps, memory, drawn, warmed }: SourceDeps,
  lists: TogetherLists,
  accounts: AccountPages,
  { takingPart }: HomeAccounts,
): HomeSource {
  const { library, live } = lists;
  const titles = rowsByTitle(lists, true);
  const catalogues = createHomeCatalogues(accounts, ctx.clock);
  const upNext = createUpNext({
    library: titles.upNext,
    catalogueOf: ({ accountId }) =>
      accountId === undefined ? undefined : catalogues.of(accountId),
    clock: ctx.clock,
    memory,
  });
  const { channels, stop } = favouriteChannels(live);
  const stopWarming = warmLiveTv({
    takingPart,
    catalogues,
    inUse: () => deps.account.get()?.id,
    drawn,
    warmed,
  });
  return {
    rows: rowsOf(
      titles,
      upNext,
      derived([channels], ([rows]) => rows ?? []),
    ),
    badges: titles.badges,
    read: derived([titles.state, channels], ([state, rows]) => state.loaded && rows !== null),
    settled: upNext.settled,
    keepsRows: true,
    lastChannel: library.lastChannel,
    // The channel's own account, in grouped Live TV's turns: a slow one keeps nobody waiting.
    nowNext: async ({ accountId, item }, signal) =>
      accountId === undefined
        ? undefined
        : (await live.nowNext(accountId, [item], { signal })).get(item.id),
    libraryOf: (libraryKey) => library.of(libraryKey),
    unstar: async (channel) => {
      if (isGrouped(channel)) await live.setFavourite(channel, false);
    },
    titles,
    dispose() {
      stopWarming();
      stop();
      upNext.dispose();
      catalogues.dispose();
    },
  };
}

/** What Home shows: several accounts' rows, or the account in use's by title when it alone is left. */
export interface ListsShown {
  readonly lists: TogetherLists;
  readonly together: boolean;
}

/** What Home shows now; null for the account in use's own library alone. */
export function listsShown(ctx: AppContext, deps: HomeDeps): ListsShown | null {
  const lists = ctx.services.across?.loaded() ?? null;
  if (lists === null) return null;
  const together = deps.accounts !== undefined && ctx.accounts?.together.get() === true;
  return together || lists.byTitle.get() ? { lists, together } : null;
}

/** Home's source for `shown` ({@link listsShown}). */
export function sourceFor(from: SourceDeps, shown: ListsShown | null): HomeSource {
  const { accounts } = from.ctx;
  const several = from.deps.accounts;
  return shown?.together === true && accounts !== undefined && several !== undefined
    ? togetherSource(from, shown.lists, accounts, several)
    : ownSource(from, shown?.lists ?? null);
}
