// Test support for Movies and Series across the accounts (US-69): three saved accounts,
// GroupedTitles' answers as each test gives them (the switch's rows as CORE-19f's), over them the real
// cards of CORE-20 with no pause between two tasks, and the library across the accounts. Placeholders only: the servers are
// *.example, the nicknames, categories and films are made up. Imported by tests only.
import type {
  AccountItem,
  BadgeIndex,
  CategoryGroup,
  CategoryGroupMember,
  GroupedListChange,
  GroupedRail,
  GroupedTitles,
  GroupNote,
  LibraryBadge,
  TitleCard,
  TitleKind,
  TitleRecords,
} from '@salon/core/app';
import { CARD_LIMITS, copiesInOrder, createTitleCards, itemSnapshotOf } from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Category,
  type ErrorCode,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LangTag,
  type Progress,
} from '@salon/core/domain';
import { writable, type Clock, type Logger, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import type { AccountPages, AcrossAccounts, TogetherLists } from '../../shell/types.ts';
import { ACCOUNT, fakeCatalogue, sync } from './test-support.tsx';
import type { BrowseAccount } from './types.ts';

export interface SavedAccount extends BrowseAccount {
  readonly nickname: string;
  /** Its categories' and films' IDs start here: each provider numbers its own. */
  readonly from: number;
}

/** What an account more is made of: its ID's byte, and its host. */
export const other = (byte: number, host: string): BrowseAccount => ({
  id: accountIdFromBytes(new Array<number>(16).fill(byte)),
  libraryKey: libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 })),
});

/** The account in use. */
export const MONDAY: SavedAccount = { ...ACCOUNT, nickname: 'Trial Monday', from: 1000 };
export const BACKUP: SavedAccount = {
  ...other(5, 'backup.example'),
  nickname: 'Backup',
  from: 2000,
};
export const SPARE: SavedAccount = { ...other(6, 'spare.example'), nickname: 'Spare', from: 3000 };

/** Category `n` of `account`, as a member of an entry. */
export function member(
  account: SavedAccount,
  n: number,
  name: string,
  extra: Partial<Category> & { readonly visible?: boolean } = {},
): CategoryGroupMember {
  const { visible = true, ...rest } = extra;
  return {
    accountId: account.id,
    libraryKey: account.libraryKey,
    category: {
      kind: 'movie',
      id: String(account.from + n),
      name,
      order: n,
      adult: false,
      langTags: [],
      ...rest,
    },
    visible,
  };
}

/** A rail entry of these members, or of category `n` of each account. */
export function group(
  name: string,
  of: readonly CategoryGroupMember[] | { readonly n: number; readonly in: readonly SavedAccount[] },
): CategoryGroup {
  const members = 'in' in of ? of.in.map((account) => member(account, of.n, name)) : of;
  return { key: `movie ${name.toLowerCase()}`, name, members };
}

/** Film `n` as `account` lists it: "Film 1 of Backup". */
export function filmOf(
  account: SavedAccount,
  n: number,
  extra: Partial<ItemSummary> = {},
): ItemSummary {
  const title = `Film ${String(n)} of ${account.nickname}`;
  return {
    kind: 'movie',
    id: String(account.from + n),
    name: title,
    title,
    categoryIds: [String(account.from + 1)],
    container: 'mp4',
    ...extra,
  };
}

export const filmsOf = (account: SavedAccount, count: number): ItemSummary[] =>
  Array.from({ length: count }, (_, i) => filmOf(account, i + 1));

/** A favourite of `account`'s library. */
export const favourite = (
  account: SavedAccount,
  item: ItemSummary,
  langHint: readonly LangTag[] = [],
): AccountItem => ({
  accountId: account.id,
  libraryKey: account.libraryKey,
  item,
  itemKey: itemKeyOf(account.libraryKey, item.kind, item.id),
  langHint,
});

/** The same film in every account that has it: its name and its year are what makes it one card. */
export const sharedFilm = (
  account: SavedAccount,
  n: number,
  extra: Partial<ItemSummary> = {},
): ItemSummary =>
  filmOf(account, n, {
    name: `Shared ${String(n)} (2021)`,
    title: `Shared ${String(n)}`,
    year: 2021,
    ...extra,
  });

export const note = (account: SavedAccount, code: ErrorCode = 'PROVIDER_DOWN'): GroupNote => ({
  accountId: account.id,
  error: appError(code, 'load-categories'),
});

const SAVED = [MONDAY, BACKUP, SPARE];

export interface FakeTitles extends GroupedTitles {
  readonly rail: Mock<GroupedTitles['rail']>;
  readonly items: Mock<GroupedTitles['items']>;
  readonly favourites: Mock<GroupedTitles['favourites']>;
  readonly hide: Mock<GroupedTitles['hide']>;
  readonly choose: Mock<GroupedTitles['choose']>;
  readonly categories: Mock<GroupedTitles['categories']>;
  /** The view left All accounts: the choices are forgotten (CORE-19f). */
  forget(): void;
  /** Tells the screen that what it shows changed. */
  change(change: GroupedListChange): void;
}

/** The rail and the films wait for ever until the test gives them an answer; no favourites. */
export function fakeTitles(
  kind: TitleKind = 'movie',
  accounts: readonly SavedAccount[] = SAVED,
): FakeTitles {
  const listeners = new Set<(change: GroupedListChange) => void>();
  const chosen = new Map<string, string>();
  const refOf = ({ accountId, category }: CategoryGroupMember): string =>
    `${accountId} ${category.id}`;
  const visible = (of: CategoryGroup) => of.members.filter((each) => each.visible);
  const shown = (of: CategoryGroup): CategoryGroupMember => {
    const own = visible(of);
    const found = own.find((each) => refOf(each) === chosen.get(of.key)) ?? own[0];
    if (found === undefined) throw new Error('an entry with no visible member');
    return found;
  };
  return {
    kind,
    rail: vi.fn<GroupedTitles['rail']>(() => new Promise(() => undefined)),
    items: vi.fn<GroupedTitles['items']>(() => new Promise(() => undefined)),
    favourites: vi.fn<GroupedTitles['favourites']>(() => Promise.resolve([])),
    hide: vi.fn<GroupedTitles['hide']>(() => Promise.resolve()),
    categories: vi.fn<GroupedTitles['categories']>(() => []),
    shown,
    choose: vi.fn<GroupedTitles['choose']>((of, accountId, categoryId) => {
      const ref = `${accountId} ${categoryId}`;
      if (visible(of).some((each) => refOf(each) === ref)) chosen.set(of.key, ref);
      return shown(of);
    }),
    sources: (of) =>
      visible(of).map((each) => ({
        member: each,
        nickname: accounts.find(({ id }) => id === each.accountId)?.nickname ?? '',
        ...(visible(of).filter(({ accountId }) => accountId === each.accountId).length > 1
          ? { category: each.category.name }
          : {}),
        shown: each === shown(of),
      })),
    onChanged(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose: () => undefined,
    forget: () => chosen.clear(),
    change(change) {
      sync(() => listeners.forEach((listener) => listener(change)));
    },
  };
}

/** What a rail call was given, and the answer it waits for. */
export function railSoFar(titles: FakeTitles, soFar: GroupedRail): void {
  sync(() => titles.rail.mock.lastCall?.[0]?.onPartial?.(soFar));
}

/** The stars of one title, as the libraries read by title give them: one for each account's copy. */
export function starsOf(
  ...copies: readonly [AccountItem, ...AccountItem[]]
): TitleRecords<Favourite> {
  const [first, ...others] = copies.map(({ accountId, libraryKey, item, itemKey, langHint }) => ({
    accountId,
    libraryKey,
    itemKey,
    kind: item.kind,
    snapshot: { ...itemSnapshotOf(item), langTags: langHint },
    addedAt: 1,
    updatedAt: 1,
  }));
  if (first === undefined) throw new Error('no star');
  return [first, ...others];
}

const NO_LOG = (): void => undefined;
const SILENT: Logger = {
  debug: NO_LOG,
  info: NO_LOG,
  warn: NO_LOG,
  error: NO_LOG,
};

type Saved = ReturnType<AccountPages['list']['get']>;

export interface Together {
  readonly titles: FakeTitles;
  /** `BrowseDeps.takingPart`. */
  readonly takingPart: WritableStore<readonly AccountId[]>;
  /** The shell's saved accounts (`AppContext.accounts`). */
  readonly pages: AccountPages;
  /** `AccountPages.together`. */
  readonly grouped: WritableStore<boolean>;
  /** `BrowseDeps.view`: the chooser's; it leaves `grouped` to the test. */
  readonly view: WritableStore<'all' | 'one'>;
  /** `AppServices.across`, loaded at once. */
  readonly across: AcrossAccounts;
  readonly badges: WritableStore<BadgeIndex>;
  /** The libraries by title: the favourites, each once. */
  readonly stars: WritableStore<readonly TitleRecords<Favourite>[]>;
  /** The cards that were opened (`CardMemory.note`). */
  readonly noted: Mock<(card: TitleCard) => void>;
  /** The libraries are read. */
  readonly loaded: WritableStore<{ readonly loaded: boolean }>;
  /** Three seconds: an account that hasn't answered lets the next one be asked. */
  overtake(): void;
}

const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

/** All accounts over the three of them, the first in use: `titles` for Movies and for Series. */
export function together(
  o: {
    /** The three, when a test names them otherwise. */
    readonly accounts?: readonly SavedAccount[];
    readonly titles?: FakeTitles;
    readonly badges?: ReadonlyMap<ItemKey, LibraryBadge>;
    readonly progress?: ReadonlyMap<ItemKey, Progress>;
    /** The device's bound on the copies of an entry. */
    readonly maxCopies?: number;
  } = {},
): Together {
  const accounts = o.accounts ?? SAVED;
  const titles = o.titles ?? fakeTitles('movie', accounts);
  const known = o.badges ?? new Map<ItemKey, LibraryBadge>();
  const badges = writable<BadgeIndex>({
    get: (key) => known.get(key) ?? NO_BADGE,
    size: known.size,
  });
  const waits = new Set<() => void>();
  // Between two tasks nothing waits; only an account that is slow does.
  const clock: Clock = {
    now: () => 0,
    monotonic: () => 0,
    after(ms, fn) {
      if (ms > 0) {
        waits.add(fn);
        return () => void waits.delete(fn);
      }
      let on = true;
      queueMicrotask(() => {
        if (on) fn();
      });
      return () => (on = false);
    },
  };
  const takingPart = writable(accounts.map(({ id }) => id));
  const titleCards = createTitleCards({
    titles: { movie: titles, series: titles },
    account: () => undefined,
    languages: {
      of: () => ({ state: writable({ showAdult: false }) }),
      onChanged: () => () => undefined,
    } as unknown as Parameters<typeof createTitleCards>[0]['languages'],
    limits: { ...CARD_LIMITS, maxCopies: o.maxCopies ?? 10_000 },
    view: { together: writable(true), takingPart },
    clock,
    log: SILENT,
  });
  const stars = writable<readonly TitleRecords<Favourite>[]>([]);
  const loaded = writable({ loaded: true });
  const noted = vi.fn<(card: TitleCard) => void>();
  const lists = {
    titleCards,
    copyOf: (card: TitleCard) =>
      copiesInOrder(card, { accounts: takingPart.get(), languages: [] })[0] ?? card.sources[0],
    byTitle: writable(true),
    cards: { state: loaded, favourites: { movie: stars, series: stars } },
    cardMemory: { note: noted, of: () => undefined },
    library: { badges, progressOf: (key: ItemKey) => o.progress?.get(key) },
    titles: { movie: titles, series: titles },
  } as unknown as TogetherLists;
  const grouped = writable(true);
  const list = writable<Saved>(
    accounts.map(({ id, nickname }, i) => ({
      id,
      nickname,
      status: { state: 'active', checkedAt: 0 },
      isActive: i === 0,
    })),
  );
  return {
    titles,
    takingPart,
    noted,
    stars,
    loaded,
    overtake: () => sync(() => [...waits].forEach((fn) => fn())),
    grouped,
    view: writable('all'),
    badges,
    pages: {
      list,
      together: grouped,
      find: (id) => accounts.find((account) => account.id === id) ?? null,
      catalogue: () => fakeCatalogue(),
      replace: (id) => `/accounts/${id}/replace`,
      status: (id) => `/accounts/${id}`,
    },
    across: { load: () => Promise.resolve(lists), loaded: () => lists, missing: () => false },
  };
}
