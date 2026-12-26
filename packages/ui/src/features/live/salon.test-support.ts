// Test support for Salon's own categories on Live TV (US-72 PR 3c): a rail and channels whose states each
// test gives, over the accounts of ./grouped.test-support.ts, and entries as core/app/salon makes them.
// Placeholders only: every name of a category or of a channel is made up. Imported by tests only.
import {
  entryIn,
  type CategoryGroup,
  type GroupedChannel,
  type GroupNote,
  type ReadingState,
  type SalonChannelsState,
  type SalonEntry,
  type SalonRail,
  type SalonRailState,
} from '@salon/core/app';
import {
  salonCategoryOf,
  SALON_GROUPS,
  type AccountId,
  type Category,
  type CountryId,
  type SalonCategoryId,
} from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import {
  BACKUP,
  fakeAccounts,
  group,
  MONDAY,
  type FakeAccounts,
  type SavedAccount,
} from './grouped.test-support.ts';
import { sync } from './test-support.tsx';
import type { SalonLive } from './types.ts';

/** The entry `id` whose lists are category `n` of each account; `countries`: its rows. */
export function entry(
  id: SalonCategoryId,
  n: number,
  accounts: readonly SavedAccount[] = [MONDAY, BACKUP],
  countries: readonly CountryId[] = [],
): SalonEntry {
  const category = salonCategoryOf(id);
  if (category === undefined) throw new Error(`no category ${id}`);
  const lists = (key: string): CategoryGroup => ({
    ...group(`List ${String(n)}`, n, accounts),
    key,
  });
  return {
    category,
    lists: lists(id),
    where: null,
    narrowBy: countries.map((country) => ({
      by: { by: 'country', id: country },
      lists: lists(`${id}/${country}`),
    })),
    folded: [],
  };
}

interface Told {
  readonly settled?: boolean;
  readonly notes?: readonly GroupNote[];
  readonly waiting?: readonly SavedAccount[];
}

/** The rail with these entries, a block a language, the adult one last. */
export function railOf(entries: readonly SalonEntry[], told: Told = {}): SalonRailState {
  const isAdult = ({ category }: SalonEntry): boolean => category.about === 'adult';
  const rail: SalonRail = {
    blocks: SALON_GROUPS.flatMap((of) => {
      const own = entries.filter((each) => each.category.group === of && !isAdult(each));
      return own.length === 0 ? [] : [{ group: of, entries: own }];
    }),
    yearsByLanguage: [],
    adult: entries.find(isAdult) ?? null,
    settled: told.settled ?? true,
    notes: told.notes ?? [],
    waiting: (told.waiting ?? []).map(({ id }): AccountId => id),
  };
  return { s: 'ready', rail };
}

const WHOLE: ReadingState = { read: 1, lists: 1, rest: 'none' };

export const channelsOf = (
  rows: readonly GroupedChannel[],
  reading: ReadingState = WHOLE,
  notes: readonly GroupNote[] = [],
): SalonChannelsState => ({ s: 'ready', rows, reading, notes });

export interface FakeSalon extends SalonLive {
  /** The rail's state, the same for every visit. */
  setRail(state: SalonRailState): void;
  /** No account has a category at all; otherwise a rail without entries has hidden ones. */
  setEmpty(): void;
  /** The state of an entry's channels by its lists' key; loading until the test says. */
  setChannels(key: string, state: SalonChannelsState): void;
  /** The keys that were opened, in turn: what is asked of a provider. */
  readonly opened: string[];
  /** The entry that the rail was last told is open. */
  readonly held: () => SalonCategoryId | null;
  /** The keys whose lists were given anew while they were open. */
  readonly updated: string[];
  readonly retryRail: Mock<() => void>;
  readonly retryChannels: Mock<() => void>;
  readonly hide: Mock<SalonLive['hide']>;
}

const HIDDEN: Category = {
  id: '1',
  name: 'Hidden',
  kind: 'live',
  order: 0,
  adult: false,
  langTags: [],
};

export function fakeSalon(first: SalonRailState = { s: 'loading' }): FakeSalon {
  const rail = writable(first);
  const channels = new Map<string, WritableStore<SalonChannelsState>>();
  const stateOf = (key: string): WritableStore<SalonChannelsState> => {
    const store = channels.get(key) ?? writable<SalonChannelsState>({ s: 'loading' });
    channels.set(key, store);
    return store;
  };
  let isEmpty = false;
  let held: SalonCategoryId | null = null;
  const opened: string[] = [];
  const updated: string[] = [];
  const retryRail = vi.fn<() => void>();
  const retryChannels = vi.fn<() => void>();
  return {
    rails: {
      categories: () => (isEmpty ? [] : [HIDDEN]),
      open: () => ({
        state: rail,
        hold: (id) => void (held = id),
        retry: retryRail,
        close: () => undefined,
      }),
    },
    channels: {
      open(lists) {
        opened.push(lists.key);
        return {
          state: stateOf(lists.key),
          update: ({ key }) => void updated.push(key),
          retry: retryChannels,
          close: () => undefined,
        };
      },
    },
    entryIn,
    view: () => 'salon',
    setEmpty: () => void (isEmpty = true),
    setRail: (state) => sync(() => rail.set(state)),
    setChannels: (key, state) => sync(() => stateOf(key).set(state)),
    opened,
    held: () => held,
    updated,
    retryRail,
    retryChannels,
    hide: vi.fn<SalonLive['hide']>(() => Promise.resolve()),
  };
}

/** The saved accounts, with Salon's own categories. */
export function salonAccounts(
  salon: SalonLive,
  accounts: readonly SavedAccount[] = [MONDAY, BACKUP],
): FakeAccounts {
  const made = fakeAccounts(accounts);
  return { ...made, live: { ...made.live, salon: () => Promise.resolve(salon) } };
}
