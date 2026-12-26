// What is under the rail on S11 (US-26, US-32; 05 §4.7, §4.15, §5.5), the same for the account in
// use's screen (./browse-model.ts) and the accounts together (./grouped-model.ts): one list at a time,
// its order, and the place kept in it. Framework-free.
// - The items: loading ("Loading Action…", after 8 s "The provider is slow to answer." with
//   Cancel, 05 §4.15.1), ready, or failed (CATEGORY_TOO_LARGE is the byte guard's, US-26 AC5; the
//   repository remembers it, so the next visit downloads nothing). A new list drops the one on
//   screen first; a revalidation that changed the list swaps it in place, and one that failed
//   keeps it.
// - The order (US-26 AC3): the device's choice for the kind (SortMemory), applied to the list here;
//   a list is sorted once per order.
// - Each list (a category, or one account's in an entry across them) and order is its own grid,
//   entered at the item last focused in that list, else at the first (a new order starts at the
//   top).
// - A chosen film takes the grid with it (US-70 AC2): its category and its films as shown, so the
//   player's Previous film and Next film walk them. Back from a film they reached lands on its
//   poster (AC10, 05 §4.11.8), as Live TV lands on the channel zapped to.
// - Several accounts' films as one card each (US-71, CORE-20): `follow` draws the cards of a visit, in
//   their order already, as the accounts give them. Whoever opens the visit decides what is on it.
import type { EntryCards, ItemOrder, TitleCard, TitleCardsVisit } from '@salon/core/app';
import {
  itemKeyOf,
  type AccountId,
  type Category,
  type ItemSummary,
  type LibraryKey,
  type SortOrder,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { categoryEntriesOf, categoryOfList, zapListIdOf } from '../live/lists.ts';
import { runLatest, SLOW_MS } from '../live/live-view.ts';
import type { BrowseEntry, ListState } from './browse-view.ts';
import { createSorter, orderIn, titleCollator } from './sort.ts';
import type { BrowseAccount, BrowseSection, BrowseShared, FilmList, Place } from './types.ts';

/** What Back gives back (05 §5.5): the category, the item remembered in each list, the list shown. */
export interface Saved {
  readonly categoryId: string | null;
  readonly positions: readonly Place[];
  readonly list: string | null;
}

export const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' &&
  value !== null &&
  'positions' in value &&
  Array.isArray((value as Saved).positions);

/** The household's choices without the rule (a test's shell): they never change. */
const NO_CHOICES = writable<unknown>(null);

const NONE: readonly ItemSummary[] = [];

export interface GridHost<E extends BrowseEntry> {
  readonly ctx: AppContext;
  readonly shared: BrowseShared;
  readonly section: BrowseSection;
  readonly selected: ReadableStore<E | null>;
  /** The key of the list an entry shows: its grid, and the place kept in it. */
  listOf(entry: E): string;
  keyOf(item: ItemSummary): string;
  /**
   * With several accounts (US-71): where a place is kept, by a copy's ItemKey, and whether an item is
   * that place. Any copy of a card finds it. Absent: by the item's key.
   */
  readonly places?: {
    of(item: ItemSummary): string;
    is(item: ItemSummary, place: string): boolean;
  };
  /** What the household's choices leave of a list as loaded, asked again when `choices` moves. */
  readonly kept?: {
    readonly choices: ReadableStore<unknown> | undefined;
    of(items: readonly ItemSummary[], entry: E | null): readonly ItemSummary[];
  };
  /** An order of its own (Salon's lists, US-72); absent: the one that the device keeps for the kind. */
  readonly sort?: {
    readonly order: ReadableStore<SortOrder>;
    choose(order: SortOrder): Promise<void>;
  };
  /** Where the section was left in the session. */
  readonly place: Place | null;
}

export interface PosterGrid {
  readonly list: ReadableStore<ListState>;
  readonly items: ReadableStore<readonly ItemSummary[]>;
  readonly order: ReadableStore<SortOrder>;
  readonly gridId: ReadableStore<string>;
  /** Loads the list: the one on screen goes first, unless `quiet`, which leaves it if it fails. */
  load(call: (signal: AbortSignal) => Promise<readonly ItemSummary[]>, quiet: boolean): void;
  /**
   * Shows the cards of a visit as they come (US-71): `open` is given the order chosen. `again`: the
   * entry on screen, opened again because its accounts changed. Nothing of it goes.
   */
  follow(open: (order: ItemOrder) => TitleCardsVisit, again: boolean): void;
  /** What the visit on screen says; null when the list isn't one. */
  readonly cards: ReadableStore<EntryCards | null>;
  /** The card that shows an item. */
  readonly cardOf: (item: ItemSummary) => TitleCard | undefined;
  /** Asks the accounts of the visit that failed again. */
  readonly retry: () => void;
  readonly hold: (count: number) => void;
  readonly settle: () => void;
  /** Items there at once, with no request (Favourites). */
  give(items: readonly ItemSummary[]): void;
  /** No list: no category is left. */
  clear(): void;
  readonly cancel: () => void;
  readonly chooseOrder: (order: SortOrder) => Promise<void>;
  readonly remember: (item: ItemSummary | null) => void;
  readonly entryIndex: () => number;
  readonly landing: () => number | null;
  /** The place kept in the list shown, for the next visit. */
  place(): Place | null;
  saved(categoryId: string | null): Saved;
  restore(saved: Saved): void;
  /** The grid as it stands, for the player (US-70 AC2), of films read from `category`. */
  filmsAt(item: ItemSummary, libraryKey: LibraryKey, category: Category): FilmList;
  dispose(): void;
}

export function createPosterGrid<E extends BrowseEntry>(host: GridHost<E>): PosterGrid {
  const { ctx, shared, section, selected } = host;
  const { kind } = section;
  const list = writable<ListState>({ s: 'none' });
  const kept = shared.sort(ctx.clock);
  const order = host.sort?.order ?? kept.order(kind);
  /** Per list: the key of the item the grid's focus was last on. */
  let positions = new Map<string, string>(host.place === null ? [] : [host.place]);
  /** The film to land on after Back from the player, by way of its page (US-70 AC10). */
  let landOn: Place | null = null;
  let running: AbortController | undefined;
  let slow: Unsubscribe | undefined;

  const cards = writable<EntryCards | null>(null);
  /** By the item that a card shows, which stays its own for as long as the card is there. */
  const cardBy = new WeakMap<ItemSummary, TitleCard>();
  let visit: TitleCardsVisit | null = null;
  let unfollow: Unsubscribe | undefined;
  let drawn: readonly TitleCard[] | null = null;
  let orderedBy: ItemOrder = null;

  const stopSlow = (): void => {
    slow?.();
    slow = undefined;
  };
  const listNow = (): string | null => {
    const entry = selected.get();
    return entry === null ? null : host.listOf(entry);
  };

  function startLoading(): void {
    list.set({ s: 'loading', slow: false });
    stopSlow();
    slow = ctx.clock.after(SLOW_MS, () => {
      if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
    });
  }

  function leaveVisit(): void {
    unfollow?.();
    unfollow = undefined;
    visit?.close();
    visit = null;
    drawn = null;
    cards.set(null);
  }

  const orderNow = (): ItemOrder => orderIn(order.get(), ctx.i18n.translator.get().locale);

  function draw(state: EntryCards): void {
    cards.set(state);
    if (state.s === 'failed') {
      stopSlow();
      drawn = null;
      list.set({ s: 'failed', error: state.error });
      return;
    }
    // An account with nothing here says nothing of those to come.
    if (state.s === 'loading' || (state.cards.length === 0 && state.coming.length > 0)) {
      drawn = null;
      if (list.get().s !== 'loading') startLoading();
      return;
    }
    if (state.cards === drawn) return;
    stopSlow();
    drawn = state.cards;
    const shown = state.cards.map((card) => {
      const { item } = card.sources[0];
      cardBy.set(item, card);
      return item;
    });
    list.set({ s: 'ready', items: shown, sorted: true });
  }

  /** Another order, or another language for A–Z. */
  function reorder(): void {
    if (visit === null) return;
    const next = orderNow();
    if (next === orderedBy) return;
    orderedBy = next;
    visit.sort(next);
  }
  const stopOrder = [order.subscribe(reorder), ctx.i18n.translator.subscribe(reorder)];

  // Sorted once per list, order and interface language.
  const sorter = createSorter();
  const collators = new Map<string, (a: string, b: string) => number>();
  const collatorFor = (locale: string): ((a: string, b: string) => number) => {
    let compare = collators.get(locale);
    if (compare === undefined) {
      compare = titleCollator(locale);
      collators.set(locale, compare);
    }
    return compare;
  };
  const items = derived(
    [list, order, ctx.i18n.translator, selected, host.kept?.choices ?? NO_CHOICES],
    ([state, chosen, translator, entry]) =>
      state.s !== 'ready'
        ? NONE
        : state.sorted === true
          ? state.items
          : sorter(
              host.kept?.of(state.items, entry) ?? state.items,
              chosen,
              collatorFor(translator.locale),
            ),
  );
  const gridId = derived([selected, order], ([entry, chosen]) =>
    entry === null ? 'grid' : `grid-${encodeURIComponent(host.listOf(entry))}-${chosen}`,
  );
  const placeOf = (item: ItemSummary): string => host.places?.of(item) ?? host.keyOf(item);
  const indexOf = (place: string): number =>
    items.get().findIndex((item) => host.places?.is(item, place) ?? host.keyOf(item) === place);

  return {
    list,
    items,
    order,
    gridId,

    cards,
    cardOf: (item) => cardBy.get(item),

    follow(open, again) {
      running?.abort();
      if (!again) {
        // Two entries may have the same array: both empty, for one.
        drawn = null;
        startLoading();
      }
      // The visit before is let go by the one that opens: closed first, it would stop its reading.
      unfollow?.();
      orderedBy = orderNow();
      visit = open(orderedBy);
      unfollow = visit.state.subscribe(draw);
      draw(visit.state.get());
    },

    retry: () => visit?.retry(),
    hold: (count) => visit?.hold(count),
    settle: () => visit?.settle(),

    load(call, quiet) {
      leaveVisit();
      stopSlow();
      if (!quiet) startLoading();
      running = runLatest(running, 'load-category', call, (result) => {
        stopSlow();
        if (result.ok) list.set({ s: 'ready', items: result.data });
        else if (!quiet) list.set({ s: 'failed', error: result.error });
      });
    },

    give(given) {
      leaveVisit();
      running?.abort();
      stopSlow();
      list.set({ s: 'ready', items: given });
    },

    clear() {
      leaveVisit();
      running?.abort();
      stopSlow();
      list.set({ s: 'none' });
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      leaveVisit();
      running?.abort();
      stopSlow();
      list.set({ s: 'cancelled' });
    },

    chooseOrder(chosen) {
      const now = listNow();
      // A new order starts at the top of the category (its grid is a new one).
      if (now !== null) positions.delete(now);
      return host.sort?.choose(chosen) ?? kept.choose(kind, chosen);
    },

    remember(item) {
      const now = listNow();
      if (now === null) return;
      if (item === null) positions.delete(now);
      else positions.set(now, placeOf(item));
    },

    entryIndex() {
      const now = listNow();
      const key = now === null ? undefined : positions.get(now);
      return key === undefined ? 0 : Math.max(0, indexOf(key));
    },

    landing() {
      const now = listNow();
      if (landOn === null || now === null || list.get().s !== 'ready') return null;
      const [at, key] = landOn;
      landOn = null;
      const index = at === now ? indexOf(key) : -1;
      return index < 0 ? null : index;
    },

    place() {
      const now = listNow();
      const key = now === null ? undefined : positions.get(now);
      return now === null || key === undefined ? null : [now, key];
    },

    saved: (categoryId) => ({ categoryId, positions: [...positions], list: listNow() }),

    restore(saved) {
      positions = new Map(saved.positions);
      // Back from the player by way of the page of the film it was moved to, in this list.
      const shown = shared.details?.lastShown?.() ?? null;
      const at = shown === null ? null : categoryOfList(shown.listId);
      if (shown === null || at === null || at !== saved.list) return;
      const place = (host.places === undefined ? undefined : shown.itemKey) ?? shown.id;
      if (positions.get(at) === place) return;
      positions.set(at, place);
      landOn = [at, place];
    },

    filmsAt(item, libraryKey, category) {
      const shown = items.get();
      return {
        listId: zapListIdOf(listNow() ?? category.id),
        entries: categoryEntriesOf(libraryKey, category, shown),
        index: shown.indexOf(item),
      };
    },

    dispose() {
      for (const stop of stopOrder) stop();
      leaveVisit();
      stopSlow();
      running?.abort();
    },
  };
}

/**
 * A chosen poster (US-26, US-32): its detail page, over `list` for a film. Without one, a film plays
 * and a series says its page is coming (05 P6: never a dead end, never an error; a series has no
 * stream of its own). `page`: the account the page's route names when it isn't the one in use.
 */
export function openPoster(
  ctx: AppContext,
  shared: BrowseShared,
  item: ItemSummary,
  o: {
    readonly account: BrowseAccount | null;
    readonly page?: AccountId;
    readonly list?: FilmList | undefined;
  },
): void {
  const { account } = o;
  if (shared.details?.open(ctx.navigation, item, o.page, o.list) === true) return;
  if (item.kind !== 'movie') {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t('browse.series.soon') });
    return;
  }
  if (account === null) return;
  shared.player.play(ctx.navigation, {
    accountId: account.id,
    item,
    itemKey: itemKeyOf(account.libraryKey, item.kind, item.id),
  });
}
