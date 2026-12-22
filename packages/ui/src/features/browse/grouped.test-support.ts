// Test support for Movies and Series across the accounts (US-69): three saved accounts,
// GroupedTitles' answers as each test gives them (the member shown, the choice and the switch's
// rows as CORE-19f's), and the library across the accounts. Placeholders only: the servers are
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
  TitleKind,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Category,
  type ErrorCode,
  type ItemKey,
  type ItemSummary,
  type LangTag,
  type Progress,
} from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import type { AccountPages, AcrossAccounts, TogetherLists } from '../../shell/types.ts';
import { ACCOUNT, fakeCatalogue, sync } from './test-support.tsx';
import type { BrowseAccount } from './types.ts';

export interface SavedAccount extends BrowseAccount {
  readonly nickname: string;
  /** Its categories' and films' IDs start here: each provider numbers its own. */
  readonly from: number;
}

const other = (byte: number, host: string): BrowseAccount => ({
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

/** Film `n` as `account` lists it: "Action 1 (Backup)". */
export function filmOf(
  account: SavedAccount,
  n: number,
  extra: Partial<ItemSummary> = {},
): ItemSummary {
  const title = `Film ${String(n)} (${account.nickname})`;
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
  } = {},
): Together {
  const accounts = o.accounts ?? SAVED;
  const titles = o.titles ?? fakeTitles('movie', accounts);
  const known = o.badges ?? new Map<ItemKey, LibraryBadge>();
  const badges = writable<BadgeIndex>({
    get: (key) => known.get(key) ?? NO_BADGE,
    size: known.size,
  });
  const lists = {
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
    takingPart: writable(accounts.map(({ id }) => id)),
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
