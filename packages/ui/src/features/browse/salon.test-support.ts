// Test support for Salon's own categories of films and series (US-72 PR 8): a rail and cards whose states
// each test gives, over the accounts of ./grouped.test-support.ts, and entries as core/app/salon makes them.
// Placeholders only: every name of a category or of a title is made up. Imported by tests only.
import {
  entryIn,
  type AccountItem,
  type CategoryGroup,
  type GroupNote,
  type ReadingState,
  type SalonEntry,
  type SalonRailState,
  type SalonRow,
  type SalonTitlesState,
  type TitleCard,
} from '@salon/core/app';
import {
  salonCategoryOf,
  type CountryId,
  type ItemSummary,
  type SalonCategoryId,
  type ThemeId,
} from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import { BACKUP, favourite, member, MONDAY, type SavedAccount } from './grouped.test-support.ts';
import { sync } from './test-support.tsx';
import type { SalonTitleLists } from './types.ts';

/**
 * The entry `id` whose lists are category `n` of each account; `countries`: its rows. `n` null: no name
 * says it, the home server's index does.
 */
export function titlesEntry(
  id: SalonCategoryId,
  n: number | null,
  countries: readonly CountryId[] = [],
  accounts: readonly SavedAccount[] = [MONDAY, BACKUP],
): SalonEntry {
  const category = salonCategoryOf(id);
  if (category === undefined) throw new Error(`no category ${id}`);
  const lists = (key: string): CategoryGroup => ({
    key,
    name: `List ${String(n)}`,
    members: accounts.map((account) => member(account, n ?? 0, `List ${String(n)}`)),
  });
  return {
    category,
    lists: n === null ? null : lists(id),
    where: {},
    narrowBy: countries.map((country) => ({
      by: { by: 'country', id: country },
      lists: lists(`${id}/${country}`),
    })),
    folded: [],
  };
}

/** One card for `item`, as `accounts` have it: the first one's copy shows. */
export function cardFor(
  item: ItemSummary,
  accounts: readonly [SavedAccount, ...SavedAccount[]] = [MONDAY],
): TitleCard {
  const [first, ...others] = accounts.map((account): AccountItem => favourite(account, item));
  if (first === undefined) throw new Error('no account');
  return { key: `card ${item.id}`, sources: [first, ...others] };
}

const WHOLE: ReadingState = { read: 1, lists: 1, rest: 'none' };

export const titlesOf = (
  rows: readonly TitleCard[],
  reading: Partial<ReadingState> = {},
  notes: readonly GroupNote[] = [],
): SalonTitlesState => ({ s: 'ready', rows, reading: { ...WHOLE, ...reading }, notes });

/** The genres that the home server counted under a year. */
export const genres = (...ids: readonly ThemeId[]): readonly SalonRow[] =>
  ids.map((id) => ({ by: { by: 'theme', id }, lists: null }));

/** A year's films, once its genres are counted. */
export const yearOf = (
  rows: readonly TitleCard[],
  narrowBy: readonly SalonRow[],
): SalonTitlesState => ({ s: 'ready', rows, reading: WHOLE, notes: [], narrowBy });

export interface FakeSalonTitles extends SalonTitleLists {
  /** The rail's state, the same for every visit. */
  setRail(state: SalonRailState): void;
  /** The state of an entry's cards, or of a row's under it, by its ID; loading until the test says. */
  setTitles(id: string, state: SalonTitlesState): void;
  /** What was opened, in turn. */
  readonly asked: string[];
  /** How many screens say that they show them. */
  readonly sections: { readonly now: number };
  /** What was given anew while it was open. */
  readonly updated: string[];
  /** The entry that the rail was last told is open. */
  readonly held: () => SalonCategoryId | null;
  /** How many cards the person is among, each time it was said. */
  readonly kept: number[];
  readonly settled: Mock<() => void>;
  readonly retryRail: Mock<() => void>;
  readonly retryTitles: Mock<() => void>;
  readonly hide: Mock<SalonTitleLists['hide']>;
  readonly view: Mock<SalonTitleLists['view']>;
}

/** The stand-in's own mark of the filters an entry opens with: the real one says them in `where`. */
export type FilteredEntry = SalonEntry & { readonly filteredBy?: string };

export function fakeSalonTitles(first: SalonRailState = { s: 'loading' }): FakeSalonTitles {
  const rail = writable(first);
  const titles = new Map<string, WritableStore<SalonTitlesState>>();
  const stateOf = (id: string): WritableStore<SalonTitlesState> => {
    const store = titles.get(id) ?? writable<SalonTitlesState>({ s: 'loading' });
    titles.set(id, store);
    return store;
  };
  const idOf = (entry: SalonEntry, row?: SalonRow | null): string =>
    row?.lists?.key ??
    (row?.by.by === 'theme' ? `${entry.category.id}/${row.by.id}` : entry.category.id) +
      ((entry as FilteredEntry).filteredBy ?? '');
  let held: SalonCategoryId | null = null;
  const sections = { now: 0 };
  const asked: string[] = [];
  const updated: string[] = [];
  const kept: number[] = [];
  const settled = vi.fn<() => void>();
  const retryRail = vi.fn<() => void>();
  const retryTitles = vi.fn<() => void>();
  const rails = {
    categories: () => [],
    open: () => ({
      state: rail,
      hold: (id: SalonCategoryId | null) => void (held = id),
      retry: retryRail,
      close: () => undefined,
    }),
  };
  return {
    rails: { movie: rails, series: rails },
    titles: {
      open(entry, row) {
        asked.push(idOf(entry, row));
        return {
          state: stateOf(idOf(entry, row)),
          update: (now, nowRow) => void updated.push(idOf(now, nowRow)),
          hold: (count) => void kept.push(count),
          settle: settled,
          retry: retryTitles,
          close: () => undefined,
        };
      },
    },
    entryIn,
    opened: vi.fn(() => {
      let isOpen = true;
      sections.now += 1;
      return () => {
        if (isOpen) sections.now -= 1;
        isOpen = false;
      };
    }),
    sections,
    view: vi.fn<SalonTitleLists['view']>(() => 'salon'),
    hide: vi.fn<SalonTitleLists['hide']>(() => Promise.resolve()),
    setRail: (state) => sync(() => rail.set(state)),
    setTitles: (id, state) => sync(() => stateOf(id).set(state)),
    asked,
    updated,
    held: () => held,
    kept,
    settled,
    retryRail,
    retryTitles,
  };
}
