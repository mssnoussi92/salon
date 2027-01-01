// Test support for Live TV across the accounts (US-67): three saved accounts, GroupedLive's
// answers as each test gives them, and the root's `accounts` dep over them. Placeholders only: the
// servers are *.example, the nicknames, categories and channels are made up. Imported by tests only.
import type {
  AccountSearch,
  ChannelSource,
  GroupedChange,
  GroupedChannel,
  GroupedLive,
  GroupNote,
  LiveGroup,
  SourceCandidate,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ErrorCode,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import type { AccountPages } from '../../shell/types.ts';
import { ACCOUNT, fakeCatalogue, sync } from './test-support.tsx';
import type { ChannelCopies, LoadChannelCopies } from './elsewhere.ts';
import type { GroupedLists, LiveAccount, LiveAccounts } from './types.ts';
import { createGroupedZapLists, type GroupedZapLists } from './zap-rows.ts';

export interface SavedAccount extends LiveAccount {
  readonly nickname: string;
  /** Its channels' and categories' IDs start here: each provider numbers its own. */
  readonly from: number;
}

const other = (byte: number, host: string): LiveAccount => ({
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

/** A rail entry whose members are category `n` of each account; `hidden`: accounts that hide it. */
export function group(
  name: string,
  n: number,
  accounts: readonly SavedAccount[],
  hidden: readonly SavedAccount[] = [],
): LiveGroup {
  return {
    key: `en ${name.toLowerCase()}`,
    name,
    members: accounts.map((account) => ({
      accountId: account.id,
      libraryKey: account.libraryKey,
      category: {
        kind: 'live',
        id: String(account.from + n),
        name,
        order: n,
        adult: false,
        langTags: [],
      },
      visible: !hidden.includes(account),
    })),
  };
}

/** Channel `n` as `account` lists it. */
export function source(
  n: number,
  account: SavedAccount,
  extra: { readonly title?: string; readonly epg?: boolean; readonly hint?: LangTag[] } = {},
): ChannelSource {
  const id = String(account.from + n);
  const title = extra.title ?? `Channel ${String(n)}`;
  const item: ItemSummary = {
    kind: 'live',
    id,
    name: title,
    title,
    categoryIds: [String(account.from)],
    num: account.from + n,
    ...(extra.epg === false ? {} : { epgChannelId: `epg-${id}` }),
  };
  return {
    accountId: account.id,
    libraryKey: account.libraryKey,
    item,
    itemKey: itemKeyOf(account.libraryKey, 'live', id),
    langHint: extra.hint ?? [],
  };
}

/** The row of channel `n`, its sources in order. */
export const row = (first: ChannelSource, ...more: readonly ChannelSource[]): GroupedChannel => ({
  key: `${first.item.title}|${first.accountId}`,
  sources: [first, ...more],
});

export const note = (account: SavedAccount, code: ErrorCode = 'PROVIDER_DOWN'): GroupNote => ({
  accountId: account.id,
  error: appError(code, 'load-category'),
});

export interface FakeLists extends GroupedLists {
  readonly rail: Mock<GroupedLive['rail']>;
  readonly channels: Mock<GroupedLive['channels']>;
  readonly favourites: Mock<GroupedLive['favourites']>;
  readonly setFavourite: Mock<GroupedLive['setFavourite']>;
  readonly hide: Mock<GroupedLive['hide']>;
  readonly nowNext: Mock<GroupedLive['nowNext']>;
  readonly starred: WritableStore<(row: GroupedChannel) => boolean>;
  /** Tells the screen that what it shows changed. */
  change(change: GroupedChange): void;
}

/** The rail and the rows wait for ever until the test gives them an answer; no favourites. */
export function fakeLists(): FakeLists {
  const listeners = new Set<(change: GroupedChange) => void>();
  const starred = writable<(row: GroupedChannel) => boolean>(() => false);
  return {
    rail: vi.fn<GroupedLive['rail']>(() => new Promise(() => undefined)),
    channels: vi.fn<GroupedLive['channels']>(() => new Promise(() => undefined)),
    // No favourite unless the test gives some: the libraries answer at once.
    favourites: vi.fn<GroupedLive['favourites']>(() => Promise.resolve([])),
    setFavourite: vi.fn<GroupedLive['setFavourite']>((changed, on) => {
      const before = starred.get();
      starred.set((each) => (each.key === changed.key ? on : before(each)));
      return Promise.resolve();
    }),
    hide: vi.fn<GroupedLive['hide']>(() => Promise.resolve()),
    nowNext: vi.fn<GroupedLive['nowNext']>(() => Promise.resolve(new Map())),
    starred,
    onChanged(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    change(change) {
      sync(() => listeners.forEach((listener) => listener(change)));
    },
  };
}

type Saved = ReturnType<AccountPages['list']['get']>;

export interface FakeAccounts {
  /** Live TV's `accounts` dep. */
  readonly live: LiveAccounts;
  /** The shell's saved accounts (`AppContext.accounts`). */
  readonly pages: AccountPages;
  readonly lists: FakeLists;
  readonly grouped: WritableStore<boolean>;
  readonly view: WritableStore<'all' | 'one'>;
  readonly takingPart: WritableStore<readonly AccountId[]>;
  readonly saved: WritableStore<Saved>;
  /** Where the grouped zap lists are kept, as the root's (US-67b). */
  readonly zap: GroupedZapLists;
}

/** The root's part, with `accounts` saved and the first in use: grouped, under All accounts. */
export function fakeAccounts(
  accounts: readonly SavedAccount[] = [MONDAY, BACKUP, SPARE],
  options: { readonly grouped?: boolean; readonly lists?: FakeLists | null } = {},
): FakeAccounts {
  const lists = options.lists ?? fakeLists();
  const grouped = writable(options.grouped ?? true);
  const view = writable<'all' | 'one'>('all');
  const takingPart = writable<readonly AccountId[]>(accounts.map((account) => account.id));
  const saved = writable<Saved>(
    accounts.map(({ id, nickname }, i) => ({
      id,
      nickname,
      status: { state: 'active', checkedAt: 0 },
      isActive: i === 0,
    })),
  );
  const zap = createGroupedZapLists();
  return {
    lists,
    grouped,
    view,
    takingPart,
    saved,
    zap,
    live: {
      view: { view, takingPart },
      grouped,
      lists: () => Promise.resolve(options.lists === null ? null : lists),
      several: () => saved.get().length >= 2,
      zap,
    },
    pages: {
      list: saved,
      together: writable(true),
      find: (id) => accounts.find((account) => account.id === id) ?? null,
      // The player's page of another account; Live TV asks the lists only.
      catalogue: () => fakeCatalogue(),
      replace: (id) => `/accounts/${id}/replace`,
      status: (id) => `/accounts/${id}`,
    },
  };
}

/** The channel `n` of `account` as the finder gives it. */
export function copy(n: number, account: SavedAccount): SourceCandidate {
  const { accountId, item, itemKey, langHint } = source(n, account);
  return { accountId, item, itemKey, langHint, level: 'exact' };
}

/** The finder behind a favourite's sheet (./elsewhere.ts): it answers and ends when the test says. */
export function fakeCopies() {
  interface Asked {
    readonly item: string;
    readonly exclude: readonly AccountId[];
    readonly signal: AbortSignal;
  }
  const asked: Asked[] = [];
  let results = writable<readonly AccountSearch[]>([]);
  let end = (): void => undefined;
  const channelCopies: ChannelCopies['channelCopies'] = ({ item }, exclude, signal) => {
    asked.push({ item: item.id, exclude, signal });
    const of = writable<readonly AccountSearch[]>([]);
    results = of;
    const done = new Promise<readonly AccountSearch[]>((resolve) => {
      end = () => resolve(of.get());
    });
    return { results: of, done };
  };
  return {
    asked,
    load: vi.fn<LoadChannelCopies>(() => Promise.resolve({ channelCopies })),
    /** The accounts that have it so far, in the household's order. */
    answer(...found: readonly SourceCandidate[]): void {
      results.set(
        found.map((each) => ({ state: 'found', accountId: each.accountId, candidates: [each] })),
      );
    },
    end: (): void => end(),
  };
}
