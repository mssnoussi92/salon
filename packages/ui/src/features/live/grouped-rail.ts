// The rail across the accounts (US-67, US-69c; ADR-0020 §4.2 to §4.5, §11.1; 05 §4.6, §4.7), the same
// one for grouped Live TV (./grouped-model.ts) and for Movies and Series under All accounts
// (../browse/grouped-model.ts): what differs between them is what an entry opens. Framework-free.
// - One entry per category across the taking-part accounts, the account in use's first; Favourites
//   (the libraries', no catalogue request) before them while there are some. The rail waits for the
//   favourites the first time, so a screen opens on them when there are some.
// - Accounts answer at their own pace, and one that is down takes 47 s to fail (03 §6.2): what is in
//   shows meanwhile. It shows at once when the first account is in it (the others only add to its
//   end) and the entry to open too; else after a second, so the rail doesn't jump under the eyes
//   while two quick accounts answer (./parts.ts). `partial` says that more is to come.
// - The rail never shows without an entry open: past that second the first one opens, and stays
//   open when the one asked for comes later.
// - An account that failed is a note; the rail fails only when none answered, and that failure is
//   about the first one asked. Try again asks the accounts it is without as well (`askMissing`).
// - Hide this category (§4.4): on every account that has it. The entry leaves the rail at once.
// - What a screen remembers goes by the entry's key, which it keeps when an account answers later.
import {
  entryHolding,
  type CategoryGroup,
  type GroupedRail as RailAnswer,
  type GroupedTitles,
  type GroupNote,
} from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { neighbourOf, sayHidden } from '../languages/hide-category.ts';
import { FAVOURITES_ID, isFavourites } from './lists.ts';
import { runLatest, type LiveEntry, type RailState } from './live-view.ts';
import { accountsOf, held, noted } from './parts.ts';

/**
 * A rail entry: its key across the accounts, its first visible member's name (05 §4.6); or
 * Favourites (`group` null), whose name is the view's.
 */
export interface RailEntry extends LiveEntry {
  readonly group: CategoryGroup | null;
}

/**
 * The entry to open once the rail is known: by one account's category, or by its key, with the
 * account whose answer it needs besides (the one a films entry showed).
 */
export type AskedEntry =
  | { readonly accountId: AccountId; readonly categoryId: string }
  | { readonly key: string; readonly accountId?: AccountId | undefined };

/** What the rail reads, and what it tells the screen's model. `F`: a favourite as the lists give it. */
export interface RailHost<F> {
  readonly ctx: AppContext;
  readonly lists: Pick<GroupedTitles, 'rail' | 'hide'> & {
    favourites(): Promise<readonly F[]>;
  };
  /** The account asked first: a rail that nobody answered is told as its failure. */
  readonly first: () => AccountId | null;
  /** The entry open now. */
  readonly open: () => RailEntry | null;
  /** What the screen opens on: Back's, the route's, the last visit's; null: the first entry. */
  readonly asked: AskedEntry | null;
  /** Favourites stays in the rail without a favourite: it is open, or (`asked`) about to be. */
  favouritesStay(asked: boolean): boolean;
  /** The libraries' favourites, each time they are read; the rail shows after this. */
  onFavourites(latest: readonly F[]): void;
  /**
   * The rail's entries changed: `keep` is the one to have open now, null when none is left.
   * `asked`: it was asked for that way. `reread`: what it shows may have changed too.
   */
  onEntries(keep: RailEntry | null, o: { asked: AskedEntry | null; reread: boolean }): void;
}

export interface GroupedRail {
  readonly rail: ReadableStore<RailState<RailEntry>>;
  /** The accounts the rail is without, one note each. */
  readonly notes: ReadableStore<readonly GroupNote[]>;
  /** Other accounts are still being read. */
  readonly partial: ReadableStore<boolean>;
  /** The account the rail's own failure is about. */
  failing(): AccountId | null;
  /** The key of the entry asked for and not open yet (what Back gives back meanwhile). */
  askedKey(): string | null;
  /** Opens on that entry once the rail is in (Back). */
  ask(entry: AskedEntry): void;
  /** The rail's entry of that ID, to open now. None yet: it is asked for, for when the rail is in. */
  find(entryId: string): RailEntry | undefined;
  /**
   * Reads the rail: from nothing (it says so), or behind the one on screen. `reread`: what the open
   * entry shows may have changed too (a change of what: 'rail').
   */
  load(reread: boolean): void;
  /** Reads the libraries' favourites again: the latest answer wins. */
  loadFavourites(): void;
  /** Try again: the accounts the rail is without are asked too, none of them an entry's member. */
  askMissing(): void;
  /** Leaving an emptied Favourites takes it out of the rail. */
  leftFavourites(): void;
  readonly hide: (entry: RailEntry) => void;
  dispose(): void;
}

const NO_NOTES: readonly GroupNote[] = [];

const entryOf = (group: CategoryGroup): RailEntry => ({ id: group.key, name: group.name, group });

/** Favourites across the accounts (ADR-0020 §4.7, §11.1): first in the rail while there are some. */
const FAVOURITES_ENTRY: RailEntry = { id: FAVOURITES_ID, name: '', group: null };

export function createGroupedRail<F>(host: RailHost<F>): GroupedRail {
  const { ctx, lists } = host;
  const { clock } = ctx;
  const rail = writable<RailState<RailEntry>>({ s: 'loading' });
  const notes = writable(NO_NOTES);
  const partial = writable(false);
  let first: AccountId | null = null;
  let groups: readonly CategoryGroup[] = [];
  /** The notes of the rail on screen: they are back when it can't be read again. */
  let left = NO_NOTES;
  let asked = host.asked;
  /** Entries being hidden: out of the rail before their accounts' choices are stored. */
  const leaving = new Set<string>();
  let hiding = 0;
  let favourites: readonly F[] = [];
  /** They were read once: the rail shows with them. */
  let favouritesIn = false;
  let favouritesAsked = 0;
  /** The entries were read once (in part, or all). */
  let entriesIn = false;
  let running: AbortController | undefined;
  let waiting: Unsubscribe | undefined;
  let disposed = false;

  /** Nothing to wait for: the entry asked for is in, or its account answered without it, or failed. */
  function askedIn(soFar: RailAnswer): boolean {
    if (asked === null) return true;
    const { accountId } = asked;
    if (
      accountId !== undefined &&
      !noted(soFar.notes, accountId) &&
      !accountsOf(soFar.groups).has(accountId)
    ) {
      return false;
    }
    if (!('key' in asked)) return true;
    const { key } = asked;
    // Favourites comes from the libraries, not from the accounts' lists.
    return key === FAVOURITES_ID || soFar.groups.some((group) => group.key === key);
  }

  /** The entry to open now: the one asked for, else the one open, else the first. */
  function pick(shown: readonly RailEntry[], wanted: AskedEntry | null): RailEntry | null {
    const key =
      wanted === null
        ? undefined
        : 'key' in wanted
          ? wanted.key
          : entryHolding(groups, wanted.accountId, wanted.categoryId)?.key;
    const open = host.open()?.id;
    return (
      shown.find((entry) => entry.id === key) ??
      shown.find((entry) => entry.id === open) ??
      shown[0] ??
      null
    );
  }

  const withFavourites = (): boolean =>
    favourites.length > 0 ||
    host.favouritesStay(asked !== null && 'key' in asked && asked.key === FAVOURITES_ID);

  // The lists leave out what the household's choices hide, so an empty rail reads as hidden.
  const publish = (shown: readonly RailEntry[]): void =>
    rail.set({ s: 'ready', shown, total: Math.max(1, shown.length) });

  /** The rail's entries now, and the one to have open. */
  function show(reread: boolean): void {
    entriesIn = true;
    if (!favouritesIn) return;
    const entries = groups.filter((group) => !leaving.has(group.key)).map(entryOf);
    const shown = withFavourites() ? [FAVOURITES_ENTRY, ...entries] : entries;
    const wanted = asked;
    asked = null;
    publish(shown);
    host.onEntries(pick(shown, wanted), { asked: wanted, reread });
  }

  /** Whether every account with a category on screen is in `soFar`: showing it takes none away. */
  function joins(soFar: RailAnswer): boolean {
    const answered = accountsOf(soFar.groups);
    return [...accountsOf(groups)].every((id) => answered.has(id));
  }

  /**
   * Behind a rail that still misses accounts, what is in joins it as they answer, once it has every
   * account on screen.
   */
  function load(reread: boolean): void {
    const quiet = rail.get().s === 'ready';
    if (!quiet) rail.set({ s: 'loading' });
    waiting?.();
    first = host.first();
    const from = first;
    const take = (soFar: RailAnswer, final: boolean): void => {
      groups = soFar.groups;
      left = soFar.notes;
      notes.set(left);
      partial.set(!final);
      if (final && hiding === 0) leaving.clear();
      show(final && reread);
    };
    const part = held(
      clock,
      (soFar: RailAnswer) =>
        askedIn(soFar) && (noted(soFar.notes, from) || accountsOf(soFar.groups).has(from)),
      (soFar) => take(soFar, false),
      (stop) => (waiting = stop),
    );
    running = runLatest(
      running,
      'load-categories',
      (signal) =>
        lists.rail({
          priority: 'user',
          signal,
          onPartial: (soFar) => {
            if (soFar.groups.length === 0) return;
            if (!quiet) part(soFar);
            else if (partial.get() && joins(soFar)) take(soFar, false);
          },
        }),
      (result) => {
        waiting?.();
        partial.set(false);
        if (result.ok) take(result.data, true);
        else if (quiet) notes.set(left);
        else rail.set({ s: 'failed', error: result.error });
      },
    );
  }

  /** Never a failure: a library that couldn't be read gives nothing. */
  function tookFavourites(turn: number, latest: readonly F[]): void {
    if (disposed || turn !== favouritesAsked) return;
    favourites = latest;
    favouritesIn = true;
    host.onFavourites(latest);
    if (entriesIn && rail.get().s !== 'failed') show(false);
  }

  return {
    rail,
    notes,
    partial,
    failing: () => first,
    askedKey: () => (asked !== null && 'key' in asked ? asked.key : null),
    load,

    ask(entry) {
      asked = entry;
    },

    find(entryId) {
      const state = rail.get();
      if (state.s !== 'ready') {
        asked = { key: entryId };
        return undefined;
      }
      const entry = state.shown.find((each) => each.id === entryId);
      if (entry !== undefined) asked = null;
      return entry;
    },

    loadFavourites() {
      favouritesAsked += 1;
      const turn = favouritesAsked;
      lists.favourites().then(
        (latest) => tookFavourites(turn, latest),
        () => tookFavourites(turn, favourites),
      );
    },

    askMissing() {
      if (notes.get().length === 0) return;
      notes.set(NO_NOTES);
      partial.set(true);
      load(false);
    },

    leftFavourites() {
      const state = rail.get();
      if (state.s === 'ready' && isFavourites(state.shown[0]) && !withFavourites()) {
        publish(state.shown.slice(1));
      }
    },

    hide(entry) {
      const { group } = entry;
      if (group === null) return;
      const state = rail.get();
      if (state.s === 'ready' && host.open()?.id === entry.id) {
        const next = neighbourOf(state.shown, entry);
        asked = next === undefined ? null : { key: next.id };
      }
      leaving.add(entry.id);
      hiding += 1;
      show(false);
      // The lists say the rail changed as the hiding ends, stored or not: it is read again then.
      void sayHidden(ctx, entry.name, lists.hide(group)).then((hidden) => {
        hiding -= 1;
        if (hidden) return;
        leaving.delete(entry.id);
        if (!disposed && rail.get().s === 'ready') show(false);
      });
    },

    dispose() {
      disposed = true;
      waiting?.();
      running?.abort();
    },
  };
}
