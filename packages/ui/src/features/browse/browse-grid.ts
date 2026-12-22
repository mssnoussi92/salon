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
import { createSorter, titleCollator } from './sort.ts';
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
  /** What the household's choices leave of a list as loaded, asked again when `choices` moves. */
  readonly kept?: {
    readonly choices: ReadableStore<unknown> | undefined;
    of(items: readonly ItemSummary[], entry: E | null): readonly ItemSummary[];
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
  const sort = shared.sort(ctx.clock);
  const order = sort.order(kind);
  /** Per list: the key of the item the grid's focus was last on. */
  let positions = new Map<string, string>(host.place === null ? [] : [host.place]);
  /** The film to land on after Back from the player, by way of its page (US-70 AC10). */
  let landOn: Place | null = null;
  let running: AbortController | undefined;
  let slow: Unsubscribe | undefined;

  const stopSlow = (): void => {
    slow?.();
    slow = undefined;
  };
  const listNow = (): string | null => {
    const entry = selected.get();
    return entry === null ? null : host.listOf(entry);
  };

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
      state.s === 'ready'
        ? sorter(
            host.kept?.of(state.items, entry) ?? state.items,
            chosen,
            collatorFor(translator.locale),
          )
        : NONE,
  );
  const gridId = derived([selected, order], ([entry, chosen]) =>
    entry === null ? 'grid' : `grid-${encodeURIComponent(host.listOf(entry))}-${chosen}`,
  );
  const indexOf = (key: string): number =>
    items.get().findIndex((item) => host.keyOf(item) === key);

  return {
    list,
    items,
    order,
    gridId,

    load(call, quiet) {
      stopSlow();
      if (!quiet) {
        list.set({ s: 'loading', slow: false });
        slow = ctx.clock.after(SLOW_MS, () => {
          if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
        });
      }
      running = runLatest(running, 'load-category', call, (result) => {
        stopSlow();
        if (result.ok) list.set({ s: 'ready', items: result.data });
        else if (!quiet) list.set({ s: 'failed', error: result.error });
      });
    },

    give(given) {
      running?.abort();
      stopSlow();
      list.set({ s: 'ready', items: given });
    },

    clear() {
      running?.abort();
      stopSlow();
      list.set({ s: 'none' });
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      running?.abort();
      stopSlow();
      list.set({ s: 'cancelled' });
    },

    chooseOrder(chosen) {
      const now = listNow();
      // A new order starts at the top of the category (its grid is a new one).
      if (now !== null) positions.delete(now);
      return sort.choose(kind, chosen);
    },

    remember(item) {
      const now = listNow();
      if (now === null) return;
      if (item === null) positions.delete(now);
      else positions.set(now, host.keyOf(item));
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
      if (positions.get(at) === shown.id) return;
      positions.set(at, shown.id);
      landOn = [at, shown.id];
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
