// The S11 screen's state (US-26, US-32; 05 §4.7, §4.14, §4.15, §5.4, §5.5; 03 §3.5):
// framework-free, so its rules are tested without a view. Everything goes through the
// CatalogueService one call at a time: the section's categories, then the selected category's
// items, never a full catalogue (AGENTS.md rule 5, US-26 AC1, US-32 AC1). In order:
// - The rail: the provider's categories in its order, minus those the visibility rule hides
//   (CORE-18b, US-63 and US-49), filtered again when the household's choices change.
// - The selection: what Back brings back (the snapshot), else the route's category
//   (`/movies/c/:catId`), else where this section was left in the session (a tab switch drops the
//   screen, 05 §5.5), else the first category. A category the rule hides gives way to the first.
//   The rail selects on focus after 350 ms (05 §4.7); OK, a click or a tap selects at once.
// - The items: loading ("Loading Action…", after 8 s "The provider is slow to answer." with
//   Cancel, 05 §4.15.1), ready, or failed (CATEGORY_TOO_LARGE is the byte
//   guard's, US-26 AC5; the repository remembers it, so the next visit downloads nothing). A
//   revalidation that changed the list swaps it in place; the grid keeps the focus by key. An item
//   the panel marks adult hides with the adult categories (US-49 AC1), again at once when the
//   household's choices change; an adult category's items are marked adult (visible-items.ts).
// - The order (US-26 AC3): the device's choice for the kind (SortMemory), applied to the list here;
//   a list is sorted once per order. Each category and order is its own grid, entered at the item
//   last focused in that category, else at the first (a new order starts at the top).
// - Favourites (US-39 AC2; 05 §4.7): the library's favourite films or series (CORE-11b) head the
//   rail while there are some, in the order they were added, from their saved details: no
//   catalogue request. The rail waits for the host's library the first time, so it doesn't shift
//   under the focus. An emptied Favourites stays while it is selected ("No favourite films yet",
//   05 §4.15.2) and leaves the rail with the selection.
// - Category options (US-48 through US-63b; 05 §4.16): Hide this category writes the override the
//   review list's untick writes; the category leaves the rail at once, the next one is selected
//   when it was the selected one, and a toast says where it comes back. Favourites has none. With
//   every category hidden, the empty screen's one action is Content languages (05 §4.15.2).
// - A chosen film takes the grid with it (US-70 AC2): its category and its films as shown, so the
//   player's Previous film and Next film walk them. Back from a film they reached lands on its
//   poster (AC10, 05 §4.11.8), as Live TV lands on the channel zapped to.
// - Language chips (US-29a; 05 §4.18): worked out once per list from the categories' tags
//   (chips.ts); a category's grid leaves off what the category itself says, Favourites shows all.
import type { BadgeIndex, CatalogueService, ContentLanguageService } from '@salon/core/app';
import {
  itemKeyOf,
  splitItemKey,
  toAppError,
  type AppError,
  type Category,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LangTag,
  type OperationId,
  type Progress,
  type SortOrder,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { summaryOf } from '../home/rows.ts';
import { hideCategory, neighbourOf } from '../languages/hide-category.ts';
import { categoryEntriesOf, categoryOfList, zapListIdOf } from '../live/lists.ts';
import { listChips, NO_CHIPS, tagIndexOf, type ListChips, type TagIndex } from './chips.ts';
import { createSorter, titleCollator } from './sort.ts';
import type { BrowseSection, BrowseShared, FilmList } from './types.ts';
import { visibleItemsOf } from './visible-items.ts';

/**
 * "The provider is slow to answer." and Cancel show after this (05 §4.15.1). "Loading Action…"
 * needs no timer: the kit's LoadingLine shows itself 500 ms after it is drawn.
 */
const SLOW_MS = 8_000;

type RailState =
  | { readonly s: 'loading' }
  /** `shown`: the categories the visibility rule keeps, in the provider's order. */
  | { readonly s: 'ready'; readonly shown: readonly Category[]; readonly total: number }
  | { readonly s: 'failed'; readonly error: AppError };

export type ListState =
  /** No category is selected (the rail is loading, empty or failed). */
  | { readonly s: 'none' }
  /** `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly slow: boolean }
  /** The items in the provider's order; `items` (the model's store) has them sorted. */
  | { readonly s: 'ready'; readonly items: readonly ItemSummary[] }
  | { readonly s: 'failed'; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled' };

export interface BrowseModel extends ScreenModel {
  readonly section: BrowseSection;
  readonly rail: ReadableStore<RailState>;
  readonly selected: ReadableStore<Category | null>;
  readonly list: ReadableStore<ListState>;
  /** The selected category's items in the chosen order; empty until they are ready. */
  readonly items: ReadableStore<readonly ItemSummary[]>;
  readonly order: ReadableStore<SortOrder>;
  /** The grid's focus ID: one per category and order, so each keeps its own place. */
  readonly gridId: ReadableStore<string>;
  /** The library's badges (CORE-11b), null without a library: no markers. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /**
   * The language chips of the shown list (US-29a; 05 §4.18): `card` without what the selected
   * category shares, `all` for the TV focus info line. One per list, a Map lookup per tile.
   */
  readonly chips: ReadableStore<ListChips>;
  /**
   * Where the focus goes first (05 §5.4 Movies): the rail on the first visit; the grid when a
   * category is already chosen (the route's, or the one this section was left on).
   */
  readonly start: 'rail' | 'grid';
  /** Selects a category at once (OK, a click, a tap, the phone's sheet) and loads its items. */
  select(categoryId: string): void;
  /** The rail's focus: the category is selected 350 ms later unless the focus moves on; null cancels. */
  focusCategory(categoryId: string | null): void;
  /** Sorts the list; rejects when the device couldn't keep the choice (it still applies). */
  chooseOrder(order: SortOrder): Promise<void>;
  /** Loads again what failed or was cancelled. */
  retry(): void;
  /** Stops a slow load (05 §4.15.1). */
  cancel(): void;
  /**
   * A chosen poster: its detail page (US-27 for a film, US-33 for a series). Without one, a film
   * plays (US-42) and a series says its page is coming.
   */
  open(item: ItemSummary): void;
  /** The poster's key for its library badge; null with no active account. */
  badgeKey(item: ItemSummary): ItemKey | null;
  /**
   * The item's progress record, for the words of the focused poster only ("52 min left", 05 §2.3);
   * the grid's tiles read the badge index. Undefined without a library, an account or a record.
   */
  progressOf(item: ItemSummary): Progress | undefined;
  /** The grid's focus moved to `item` (or left it): where the grid is entered next time. */
  remember(item: ItemSummary | null): void;
  /** Where the grid is entered: the item remembered for the category, else the first. */
  entryIndex(): number;
  /**
   * The film the player's Previous film or Next film left the household on (US-70 AC10): its place
   * in the list now, once; null when there is none, or it isn't in this category.
   */
  landing(): number | null;
  /** Back from the screen's own action (the byte guard's panel on the phone): the shell's Back. */
  back(): void;
  /**
   * Whether a category has options (US-48; 05 §4.16): a provider category, with the household's
   * choices to write to. Favourites (the library's) has none.
   */
  canHide(category: Category | null): category is Category;
  /** Hide this category (US-48 AC1, AC2): gone from the rail at once; the next one is selected. */
  hide(category: Category): void;
  /** Content languages (05 §4.15.2): Settings' page when it exists, else Settings. */
  openLanguages(): void;
}

/** What Back gives back (05 §5.5): the category and the item remembered in each. */
interface Saved {
  readonly categoryId: string | null;
  readonly positions: readonly (readonly [string, string])[];
}

/** The Favourites category's ID: never a provider's (Xtream's are numbers; this starts with ':'). */
export const FAVOURITES_ID = ':favourites';

/** Whether `category` is Favourites (its name is the view's, in the interface language). */
export const isFavourites = (category: Pick<Category, 'id'> | null | undefined): boolean =>
  category?.id === FAVOURITES_ID;

/** Favourites (05 §4.7), one per kind: the library's items, not a provider category's. */
const FAVOURITES: Readonly<Record<BrowseSection['kind'], Category>> = {
  movie: { kind: 'movie', id: FAVOURITES_ID, name: '', order: -1, adult: false, langTags: [] },
  series: { kind: 'series', id: FAVOURITES_ID, name: '', order: -1, adult: false, langTags: [] },
};

const NO_FAVOURITES: readonly Favourite[] = [];

/** The favourites' items from their saved details (a record whose key is damaged is left out). */
function favouriteItems(records: readonly Favourite[]): readonly ItemSummary[] {
  const items: ItemSummary[] = [];
  for (const record of records) {
    const item = summaryOf(record);
    if (item !== null) items.push(item);
  }
  return items;
}

/**
 * The language tags each favourite saved (CORE-11b: its categories' tags when it was added), by
 * provider ID: its chips, as on Home's rows. One saved without them is judged by its categories.
 */
function favouriteTags(records: readonly Favourite[]): ReadonlyMap<string, readonly LangTag[]> {
  const tags = new Map<string, readonly LangTag[]>();
  for (const record of records) {
    const saved = record.snapshot.langTags;
    const parts = saved === undefined ? null : splitItemKey(record.itemKey);
    if (saved !== undefined && parts !== null) tags.set(parts.providerId, saved);
  }
  return tags;
}

const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' &&
  value !== null &&
  'positions' in value &&
  Array.isArray((value as Saved).positions);

/** A list's key for the grid: the provider's ID is unique within one category. */
export const itemKey = (item: ItemSummary): string => item.id;

const NONE: readonly ItemSummary[] = [];
const NO_BADGES = writable<BadgeIndex | null>(null);
/** The household's choices without the rule (a test's shell): they never change. */
const NO_CHOICES = writable<unknown>(null);

/** Settings → Content languages (UI-08's `PAGE_PATHS.languages`, US-63b's page), and Settings. */
const LANGUAGES_PATH = '/settings/languages';
const SETTINGS_PATH = '/settings';

/** Whether two category lists hold the same categories in the same order. */
const sameCategories = (a: readonly Category[], b: readonly Category[]): boolean =>
  a.length === b.length && a.every((category, i) => category === b[i]);

function catalogueOf(ctx: AppContext): CatalogueService {
  const { catalogue } = ctx.services;
  if (catalogue === undefined) throw new Error('the composition root gave no CatalogueService');
  return catalogue;
}

/** The visible categories: all of them without the rule (a test's shell). */
function visibleOf(
  languages: ContentLanguageService | undefined,
  kind: BrowseSection['kind'],
  all: readonly Category[],
): readonly Category[] {
  return languages === undefined ? all : languages.visibleCategories(kind, all);
}

export function createBrowseModel(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  params: RouteParams,
): BrowseModel {
  const catalogue = catalogueOf(ctx);
  const { languages, library } = ctx.services;
  const { kind } = section;
  const account = shared.session.active.get();
  /** The library's favourites of this kind, in the order they were added, and their items. */
  const records = library?.favourites[kind] ?? writable(NO_FAVOURITES);
  const favourites = derived([records], ([saved]) => favouriteItems(saved));
  const libraryLoaded = (): boolean => library === undefined || library.state.get().loaded;

  // Where this section was left in the session, for the same account only.
  const visit = shared.visits[kind];
  const visited = visit !== undefined && account !== null && visit.accountId === account.id;
  if (!visited) delete shared.visits[kind];
  const routeCategory = params['catId'];
  /** The category to select once the rail is known; a restore replaces it. */
  let wanted: string | undefined = routeCategory ?? (visited ? visit.categoryId : undefined);
  /** Per category: the key of the item the grid's focus was last on. */
  let positions = new Map<string, string>();
  if (visited && visit.itemKey !== null) positions.set(visit.categoryId, visit.itemKey);
  /** The film to land on after Back from the player, by way of its page (US-70 AC10). */
  let landOn: { readonly categoryId: string; readonly id: string } | null = null;

  const rail = writable<RailState>({ s: 'loading' });
  const selected = writable<Category | null>(null);
  const list = writable<ListState>({ s: 'none' });
  const sort = shared.sort(ctx.clock);
  const order = sort.order(kind);
  /** Every category of the section, in the provider's order, as last loaded. */
  let all: readonly Category[] = [];
  /** Their language tags (US-29a), by ID: what the chips are worked out from. */
  const tagIndex = writable<TagIndex>(tagIndexOf(null));
  /** `all` is loaded: the rail shows once the host's library is read too. */
  let categoriesLoaded = false;

  let railLoad: AbortController | undefined;
  let itemsLoad: AbortController | undefined;
  const timers: Unsubscribe[] = [];
  let pendingSelect: { readonly id: string; readonly cancel: Unsubscribe } | undefined;
  const stops: Unsubscribe[] = [];
  let disposed = false;

  const stopTimers = (): void => {
    for (const stop of timers.splice(0)) stop();
  };
  const cancelPending = (): void => {
    pendingSelect?.cancel();
    pendingSelect = undefined;
  };

  /** Runs one catalogue call; only the last of its kind writes (`keep`: a quiet revalidation). */
  function run<T>(
    previous: AbortController | undefined,
    op: OperationId,
    call: (signal: AbortSignal) => Promise<{ readonly data: T }>,
    done: (
      result: { readonly ok: true; readonly data: T } | { ok: false; error: AppError },
    ) => void,
  ): AbortController {
    previous?.abort();
    const current = new AbortController();
    call(current.signal).then(
      (cached) => {
        if (!current.signal.aborted && !disposed) done({ ok: true, data: cached.data });
      },
      (caught: unknown) => {
        if (!current.signal.aborted && !disposed)
          done({ ok: false, error: toAppError(caught, op) });
      },
    );
    return current;
  }

  function loadItems(category: Category, quiet: boolean): void {
    stopTimers();
    if (!quiet) {
      list.set({ s: 'loading', slow: false });
      timers.push(
        ctx.clock.after(SLOW_MS, () => {
          if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
        }),
      );
    }
    itemsLoad = run(
      itemsLoad,
      'load-category',
      (signal) => catalogue.items(kind, category.id, { priority: 'user', signal }),
      (result) => {
        stopTimers();
        if (result.ok) list.set({ s: 'ready', items: result.data });
        // A failed revalidation keeps the list on screen.
        else if (!quiet) list.set({ s: 'failed', error: result.error });
      },
    );
  }

  function choose(category: Category): void {
    cancelPending();
    selected.set(category);
    if (isFavourites(category)) {
      // The library's items, at once: no request (US-16 AC4's saved details).
      itemsLoad?.abort();
      stopTimers();
      list.set({ s: 'ready', items: favourites.get() });
    } else {
      loadItems(category, false);
    }
  }

  /**
   * The rail's categories changed (a load, a revalidation, the household's choices, the
   * favourites). The first time, it waits for the host's library too.
   */
  function show(): void {
    if (!categoriesLoaded || !libraryLoaded()) return;
    const visible = visibleOf(languages, kind, all);
    // Favourites first while it has items, or while it is (or is about to be) the selection.
    const withFavourites =
      favourites.get().length > 0 ||
      isFavourites(selected.get()) ||
      (wanted === FAVOURITES_ID && library !== undefined);
    const shown = withFavourites ? [FAVOURITES[kind], ...visible] : visible;
    const before = rail.get();
    if (before.s !== 'ready' || !sameCategories(before.shown, shown)) {
      rail.set({ s: 'ready', shown, total: all.length });
    }
    const current = selected.get();
    const pick = wanted ?? current?.id;
    wanted = undefined;
    const keep = shown.find((category) => category.id === pick) ?? shown[0];
    if (keep === undefined) {
      itemsLoad?.abort();
      stopTimers();
      selected.set(null);
      list.set({ s: 'none' });
    } else if (keep.id !== current?.id) {
      choose(keep);
      // Leaving an emptied Favourites takes it out of the rail.
      if (isFavourites(current) && favourites.get().length === 0) show();
    } else if (keep !== current) {
      selected.set(keep); // the same category, renamed or re-tagged: no reload
    }
  }

  function select(categoryId: string): void {
    cancelPending();
    const state = rail.get();
    if (state.s !== 'ready') {
      wanted = categoryId;
      return;
    }
    const category = state.shown.find((c) => c.id === categoryId);
    if (category === undefined) return;
    const current = selected.get();
    const now = list.get().s;
    if (current?.id === categoryId && now !== 'failed' && now !== 'cancelled') return;
    choose(category);
    // Leaving an emptied Favourites takes it out of the rail.
    if (isFavourites(current) && favourites.get().length === 0) show();
  }

  function loadCategories(quiet: boolean): void {
    if (!quiet) {
      categoriesLoaded = false;
      rail.set({ s: 'loading' });
    }
    railLoad = run(
      railLoad,
      'load-categories',
      (signal) => catalogue.categories(kind, { priority: 'user', signal }),
      (result) => {
        if (result.ok) {
          all = result.data;
          tagIndex.set(tagIndexOf(all));
          categoriesLoaded = true;
          show();
        } else if (!quiet) {
          rail.set({ s: 'failed', error: result.error });
        }
      },
    );
  }

  stops.push(
    catalogue.onRevalidated(({ ref, changed }) => {
      if (!changed) return;
      if (ref.store === 'categories' && ref.kind === kind) loadCategories(true);
      const current = selected.get();
      if (
        ref.store === 'items' &&
        ref.kind === kind &&
        current !== null &&
        ref.categoryId === current.id
      ) {
        loadItems(current, true);
      }
    }),
  );
  if (languages !== undefined) {
    stops.push(
      languages.state.subscribe(() => {
        if (rail.get().s === 'ready') show();
      }),
    );
  }
  stops.push(
    favourites.subscribe((items) => {
      if (isFavourites(selected.get())) list.set({ s: 'ready', items });
      show();
    }),
  );
  if (library !== undefined) {
    // The host's library read: the rail can show (it waited for it the first time).
    stops.push(library.state.subscribe(() => show()));
  }
  loadCategories(false);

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
  // Without the items the rule hides (US-49 AC1), filtered again when the household's choices change.
  const visibleItems = visibleItemsOf(languages, kind);
  const items = derived(
    [list, order, ctx.i18n.translator, selected, languages?.state ?? NO_CHOICES],
    ([state, chosen, translator, category]) =>
      state.s === 'ready'
        ? sorter(visibleItems(state.items, category), chosen, collatorFor(translator.locale))
        : NONE,
  );
  const gridId = derived([selected, order], ([category, chosen]) =>
    category === null ? 'grid' : `grid-${encodeURIComponent(category.id)}-${chosen}`,
  );
  // A new one when the category, the categories' tags or the favourites change; the order and the
  // interface language don't change a chip.
  const ownTags = derived([records], ([saved]) => favouriteTags(saved));
  const chips = derived([tagIndex, selected, ownTags], ([index, category, own]) => {
    if (category === null) return NO_CHIPS;
    return isFavourites(category) ? listChips(index, [], own) : listChips(index, category.langTags);
  });
  const badgeKey = (item: ItemSummary): ItemKey | null => {
    const active = shared.session.active.get();
    return active === null ? null : itemKeyOf(active.libraryKey, item.kind, item.id);
  };
  /** The grid as it stands, for the player (US-70 AC2); none for Favourites: a film's own category. */
  const listAt = (item: ItemSummary): FilmList | undefined => {
    const active = shared.session.active.get();
    const category = selected.get();
    if (kind !== 'movie' || active === null || category === null || isFavourites(category)) {
      return undefined;
    }
    const shown = items.get();
    return {
      listId: zapListIdOf(category.id),
      entries: categoryEntriesOf(active.libraryKey, category, shown),
      index: shown.indexOf(item),
    };
  };

  return {
    section,
    rail,
    selected,
    list,
    items,
    order,
    gridId,
    badges: library?.badges ?? NO_BADGES,
    chips,
    start: routeCategory !== undefined || visited ? 'grid' : 'rail',

    select,

    focusCategory(categoryId) {
      if (pendingSelect?.id === categoryId) return;
      cancelPending();
      if (categoryId === null || selected.get()?.id === categoryId) return;
      pendingSelect = {
        id: categoryId,
        cancel: ctx.clock.after(SELECT_DELAY_MS, () => {
          pendingSelect = undefined;
          select(categoryId);
        }),
      };
    },

    chooseOrder(chosen) {
      const current = selected.get();
      // A new order starts at the top of the category (its grid is a new one).
      if (current !== null) positions.delete(current.id);
      return sort.choose(kind, chosen);
    },

    retry() {
      const state = rail.get();
      if (state.s === 'failed') {
        loadCategories(false);
        return;
      }
      const current = selected.get();
      if (current === null) return;
      if (isFavourites(current)) choose(current);
      else loadItems(current, false);
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      itemsLoad?.abort();
      stopTimers();
      list.set({ s: 'cancelled' });
    },

    open(item) {
      if (shared.details?.open(ctx.navigation, item, undefined, listAt(item)) === true) return;
      // A series has no stream of its own: its episodes play from its page (US-33). Until that
      // page is given, a toast says so (05 P6: never a dead end, never an error).
      if (item.kind !== 'movie') {
        ctx.overlays.showToast({ text: ctx.i18n.translator.get().t('browse.series.soon') });
        return;
      }
      const active = shared.session.active.get();
      if (active === null) return;
      shared.player.play(ctx.navigation, {
        accountId: active.id,
        item,
        itemKey: itemKeyOf(active.libraryKey, item.kind, item.id),
      });
    },

    badgeKey,

    progressOf(item) {
      const key = badgeKey(item);
      return key === null ? undefined : library?.progressOf(key);
    },

    remember(item) {
      const current = selected.get();
      if (current === null) return;
      if (item === null) positions.delete(current.id);
      else positions.set(current.id, itemKey(item));
    },

    entryIndex() {
      const current = selected.get();
      const key = current === null ? undefined : positions.get(current.id);
      if (key === undefined) return 0;
      const index = items.get().findIndex((item) => itemKey(item) === key);
      return index < 0 ? 0 : index;
    },

    landing() {
      const target = landOn;
      const current = selected.get();
      if (target === null || current === null || list.get().s !== 'ready') return null;
      landOn = null;
      if (target.categoryId !== current.id) return null;
      const index = items.get().findIndex((item) => itemKey(item) === target.id);
      return index < 0 ? null : index;
    },

    back() {
      ctx.navigation.back();
    },

    canHide(category): category is Category {
      return languages !== undefined && category !== null && !isFavourites(category);
    },

    hide(category) {
      if (languages === undefined || isFavourites(category)) return;
      const state = rail.get();
      const next =
        state.s === 'ready' && selected.get()?.id === category.id
          ? neighbourOf(state.shown, category)
          : undefined;
      // The rail re-filters when the service applies the change: `show` then selects it.
      if (next !== undefined) wanted = next.id;
      void hideCategory(ctx, languages, kind, category).then((hidden) => {
        if (!hidden && next !== undefined && wanted === next.id) wanted = undefined;
      });
    },

    openLanguages() {
      if (!ctx.navigation.navigate(LANGUAGES_PATH)) ctx.navigation.navigate(SETTINGS_PATH);
    },

    snapshot(): Saved {
      return { categoryId: selected.get()?.id ?? wanted ?? null, positions: [...positions] };
    },

    restore(saved) {
      if (!isSaved(saved)) return;
      positions = new Map(saved.positions);
      if (saved.categoryId !== null) wanted = saved.categoryId;
      // Back from the player by way of the page of the film it was moved to, in this category.
      const shown = shared.details?.lastShown?.() ?? null;
      const categoryId = shown === null ? null : categoryOfList(shown.listId);
      if (shown === null || categoryId === null || categoryId !== saved.categoryId) return;
      if (positions.get(categoryId) === shown.id) return;
      positions.set(categoryId, shown.id);
      landOn = { categoryId, id: shown.id };
    },

    dispose() {
      disposed = true;
      cancelPending();
      stopTimers();
      railLoad?.abort();
      itemsLoad?.abort();
      for (const stop of stops.splice(0)) stop();
      const current = selected.get();
      const active = shared.session.active.get();
      if (current !== null && active !== null) {
        shared.visits[kind] = {
          accountId: active.id,
          categoryId: current.id,
          itemKey: positions.get(current.id) ?? null,
        };
      }
    },
  };
}
