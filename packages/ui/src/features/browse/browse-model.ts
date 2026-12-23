// The S11 screen's state for the account in use (US-26, US-32; 05 §4.7, §4.14, §4.15, §5.4, §5.5; 03
// §3.5): framework-free, so its rules are tested without a view. Under All accounts with two or more
// taking part, ./grouped-model.ts stands in its place (US-69). Everything goes through the
// CatalogueService one call at a time: the section's categories, then the selected category's
// items, never a full catalogue (AGENTS.md rule 5, US-26 AC1, US-32 AC1). In order:
// - The rail: the provider's categories in its order, minus those the visibility rule hides
//   (CORE-18b, US-63 and US-49), filtered again when the household's choices change.
// - The selection: what Back brings back (the snapshot), else the route's category
//   (`/movies/c/:catId`), else where this section was left in the session (a tab switch drops the
//   screen, 05 §5.5), else the first category. A category the rule hides gives way to the first.
//   The rail selects on focus after 350 ms (05 §4.7); OK, a click or a tap selects at once.
// - The items, their order and the place kept in each category: ./browse-grid.ts. An item the panel
//   marks adult hides with the adult categories (US-49 AC1), again at once when the household's
//   choices change; an adult category's items are marked adult (visible-items.ts).
// - Favourites (US-39 AC2; 05 §4.7): the library's favourite films or series (CORE-11b) head the
//   rail while there are some, in the order they were added, from their saved details: no
//   catalogue request. The rail waits for the host's library the first time, so it doesn't shift
//   under the focus. An emptied Favourites stays while it is selected ("No favourite films yet",
//   05 §4.15.2) and leaves the rail with the selection.
// - Category options (US-48 through US-63b; 05 §4.16): Hide this category writes the override the
//   review list's untick writes; the category leaves the rail at once, the next one is selected
//   when it was the selected one, and a toast says where it comes back. Favourites has none. With
//   every category hidden, the empty screen's one action is Content languages (05 §4.15.2).
// - Language chips (US-29a, US-29b; 05 §4.18): worked out once per list from the categories' tags and
//   each item's own name (chips.ts); a category's grid leaves off what the category itself says,
//   Favourites shows all.
import type { BadgeIndex, CatalogueService, ContentLanguageService } from '@salon/core/app';
import {
  itemKeyOf,
  splitItemKey,
  type Category,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import { summaryOf } from '../home/rows.ts';
import { hideCategory, neighbourOf } from '../languages/hide-category.ts';
import { FAVOURITES_ID, isFavourites } from '../live/lists.ts';
import {
  createSelectOnFocus,
  openLanguages,
  runLatest,
  type RailState,
} from '../live/live-view.ts';
import { createPosterGrid, isSaved, openPoster } from './browse-grid.ts';
import type { BrowseModel } from './browse-view.ts';
import { listChips, NO_CHIPS, tagIndexOf, type TagIndex } from './chips.ts';
import type { BrowseSection, BrowseShared } from './types.ts';
import { visibleItemsOf } from './visible-items.ts';

/** Favourites (05 §4.7), one per kind: the library's items, not a provider category's. */
const FAVOURITES: Readonly<Record<BrowseSection['kind'], Category>> = {
  movie: { kind: 'movie', id: FAVOURITES_ID, name: '', order: -1, adult: false, langTags: [] },
  series: { kind: 'series', id: FAVOURITES_ID, name: '', order: -1, adult: false, langTags: [] },
};

const NO_FAVOURITES: readonly Favourite[] = [];

/**
 * The favourites' items from their saved details, those saved before clean titles cleaned here
 * (US-29b); a record whose key is damaged is left out.
 */
function favouriteItems(records: readonly Favourite[]): readonly ItemSummary[] {
  const items: ItemSummary[] = [];
  for (const record of records) {
    const item = summaryOf(record);
    if (item !== null) items.push(item);
  }
  return items;
}

/**
 * The language tags each favourite saved (CORE-11b: its categories' tags when it was added, joined
 * with its name's), by provider ID: its chips, as on Home's rows. One saved without them takes its
 * categories'.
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

/** A list's key for the grid: the provider's ID is unique within one category. */
const itemKey = (item: ItemSummary): string => item.id;

const NO_BADGES = writable<BadgeIndex | null>(null);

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

  const rail = writable<RailState<Category>>({ s: 'loading' });
  const selected = writable<Category | null>(null);
  const grid = createPosterGrid<Category>({
    ctx,
    shared,
    section,
    selected,
    listOf: (category) => category.id,
    keyOf: itemKey,
    // Without the items the rule hides (US-49 AC1).
    kept: { choices: languages?.state, of: visibleItemsOf(languages, kind) },
    place: visited ? visit.place : null,
  });
  const { list } = grid;
  /** Every category of the section, in the provider's order, as last loaded. */
  let all: readonly Category[] = [];
  /** Their language tags (US-29a), by ID: what the chips are worked out from. */
  const tagIndex = writable<TagIndex>(tagIndexOf(null));
  /** `all` is loaded: the rail shows once the host's library is read too. */
  let categoriesLoaded = false;

  let railLoad: AbortController | undefined;
  const stops: Unsubscribe[] = [];
  const pause = createSelectOnFocus(ctx.clock, () => selected.get()?.id, select);

  const loadItems = (category: Category, quiet: boolean): void =>
    grid.load(
      (signal) =>
        catalogue
          .items(kind, category.id, { priority: 'user', signal })
          .then((cached) => cached.data),
      quiet,
    );

  function choose(category: Category): void {
    pause.cancel();
    selected.set(category);
    // The library's items are there at once: no request (US-16 AC4's saved details).
    if (isFavourites(category)) grid.give(favourites.get());
    else loadItems(category, false);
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
      selected.set(null);
      grid.clear();
    } else if (keep.id !== current?.id) {
      choose(keep);
      // Leaving an emptied Favourites takes it out of the rail.
      if (isFavourites(current) && favourites.get().length === 0) show();
    } else if (keep !== current) {
      selected.set(keep); // the same category, renamed or re-tagged: no reload
    }
  }

  function select(categoryId: string): void {
    pause.cancel();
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
    railLoad = runLatest(
      railLoad,
      'load-categories',
      (signal) =>
        catalogue.categories(kind, { priority: 'user', signal }).then((cached) => cached.data),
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
      if (isFavourites(selected.get())) grid.give(items);
      show();
    }),
  );
  if (library !== undefined) {
    // The host's library read: the rail can show (it waited for it the first time).
    stops.push(library.state.subscribe(() => show()));
  }
  loadCategories(false);

  // A new one when the category, the categories' tags or the favourites change; the order and the
  // interface language don't change a chip.
  const savedTags = derived([records], ([saved]) => favouriteTags(saved));
  const chips = derived([tagIndex, selected, savedTags], ([index, category, saved]) => {
    if (category === null) return NO_CHIPS;
    return isFavourites(category)
      ? listChips(index, [], saved)
      : listChips(index, category.langTags);
  });
  const badgeKey = (item: ItemSummary): ItemKey | null => {
    const active = shared.session.active.get();
    return active === null ? null : itemKeyOf(active.libraryKey, item.kind, item.id);
  };
  return {
    section,
    rail,
    selected,
    list,
    items: grid.items,
    order: grid.order,
    gridId: grid.gridId,
    badges: library?.badges ?? NO_BADGES,
    chips,
    start: routeCategory !== undefined || visited ? 'grid' : 'rail',
    keyOf: itemKey,

    select,
    focusCategory: pause.focus,
    chooseOrder: grid.chooseOrder,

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

    cancel: grid.cancel,

    open(item) {
      const active = shared.session.active.get();
      const category = selected.get();
      // None for Favourites: a film's own category (US-70 AC2).
      const listed =
        kind === 'movie' && active !== null && category !== null && !isFavourites(category);
      openPoster(ctx, shared, item, {
        account: active,
        list: listed ? grid.filmsAt(item, active.libraryKey, category) : undefined,
      });
    },

    badgeKey,

    progressOf(item) {
      const key = badgeKey(item);
      return key === null ? undefined : library?.progressOf(key);
    },

    remember: grid.remember,
    entryIndex: grid.entryIndex,
    landing: grid.landing,

    back() {
      ctx.navigation.back();
    },

    canHide: (category) => languages !== undefined && category !== null && !isFavourites(category),

    hide({ id }) {
      const state = rail.get();
      const category = state.s === 'ready' ? state.shown.find((c) => c.id === id) : undefined;
      if (languages === undefined || category === undefined || isFavourites(category)) return;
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

    openLanguages: () => openLanguages(ctx),

    snapshot: () => grid.saved(selected.get()?.id ?? wanted ?? null),

    restore(saved) {
      if (!isSaved(saved)) return;
      if (saved.categoryId !== null) wanted = saved.categoryId;
      grid.restore(saved);
    },

    dispose() {
      pause.cancel();
      railLoad?.abort();
      grid.dispose();
      for (const stop of stops.splice(0)) stop();
      const current = selected.get();
      const active = shared.session.active.get();
      if (current !== null && active !== null) {
        shared.visits[kind] = {
          accountId: active.id,
          categoryId: current.id,
          place: grid.place(),
        };
      }
    },
  };
}
