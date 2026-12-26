// The ☆ Favourite switch of the film and series pages (US-39 AC1; 05 §4.8, §4.9; LIB-01): its
// state and what a press does, over CORE-11b's LibraryService. Framework-free, so its rules are
// tested without a view; US-33's series page uses it as US-27's film page does.
// - Across the accounts (US-71 AC8) the star is the title's: any copy's shows, and a press reaches every
//   library that has the title (title.ts).
// - On: CORE-11b's O(1) badge index for the item's key on the active host; a new value only when
//   the star changed, so a position saved elsewhere redraws nothing.
// - A press adds or removes the item at once (the library applies it in memory, then stores it per
//   provider host in salon-library, LIB-05); a toast says which (05 §4.14.1 "Added to
//   Favourites"), or that it couldn't be saved, and the library has put the old state back. A
//   second press replaces the first one's toast rather than stacking under it.
// - The record is the item's snapshot (CORE-11b `librarySnapshotOf`): its clean title, poster,
//   year and categories, never a stream URL or a credential. The page has no category of its own
//   (Home, a reload, the grid all open it by ID), so the language tags and the adult flag that
//   Home's rows and the visibility rule read (US-16 AC5, PAR-02 lite) come from the section's
//   category list, which the page reads once in the background (categories.ts) for its language
//   chips too (US-29a). The marks of the item's own name join the tags (US-29b, ADR-0019 §5).
import {
  adultCategoryRule,
  librarySnapshotOf,
  type OneLibrary,
  type SnapshotExtras,
} from '@salon/core/app';
import { itemKeyOf, type Category, type ItemSummary, type LangTag } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { AppContext } from '../../shell/types.ts';
import { takenOff } from '../browse/raw-name.ts';
import type { PageTitle } from './title.ts';
import type { DetailAccount } from './types.ts';

/** The default adult rule (CORE-18b, US-49 AC1), the root's too until the household's list exists. */
const isAdult = adultCategoryRule();

/** What a page's Favourite button reads and does. */
export interface FavouriteToggle {
  /** The app has a library (CORE-11b): the button shows. A test's shell may have none. */
  readonly available: boolean;
  /** The item is a favourite on the active host (the star filled, `aria-pressed`). */
  readonly on: ReadableStore<boolean>;
  /**
   * Adds the item to Favourites or removes it. False when nothing was done: no library, no
   * account, or the item isn't known yet (a page opened by its path, its details still loading).
   */
  toggle(): boolean;
}

export interface FavouriteDeps {
  readonly kind: 'movie' | 'series';
  /** The item's provider ID, from the route: the star is known before the item is. */
  readonly id: string;
  readonly active: ReadableStore<DetailAccount | null>;
  /** The item as far as the page knows it; null until then. */
  readonly item: ReadableStore<ItemSummary | null>;
  /** The section's categories as the page read them (categories.ts); null until then. */
  readonly categories: ReadableStore<readonly Category[] | null>;
  /** The title across the accounts (US-71); absent or null: the item in its own library. */
  readonly title?: PageTitle | null;
  /** What the page knows beyond the summary (a film's duration, for Continue watching). */
  readonly extras?: () => SnapshotExtras;
}

/**
 * What a record keeps of the item's languages, and its categories' adult flag (ADR-0019 §5, PAR-02
 * lite); nothing while the categories aren't known. The languages are its categories' tags joined
 * with the marks its clean title took off its name. Without a tag from the categories, the marks stay
 * out: the visibility rule reads a record's tags as its categories' (US-16 AC5), so the `TR - ` of a
 * film would take it off Home though its category, which the classifier isn't sure of, is shown. The
 * cards read them from the saved name either way.
 */
export function categoryExtras(
  categories: readonly Category[] | null,
  item: ItemSummary,
): SnapshotExtras {
  if (categories === null) return {};
  const ids = new Set(item.categoryIds);
  const tags = new Set<LangTag>();
  let adult = false;
  for (const category of categories) {
    if (!ids.has(category.id)) continue;
    for (const tag of category.langTags) tags.add(tag);
    if (isAdult(category)) adult = true;
  }
  if (tags.size > 0) for (const mark of takenOff(item).langTags) tags.add(mark);
  return { ...(tags.size === 0 ? {} : { langTags: [...tags] }), ...(adult ? { adult: true } : {}) };
}

/** Whether the item is a favourite, from the badge index (false with no account). */
function starOf(library: OneLibrary, deps: FavouriteDeps): ReadableStore<boolean> {
  return derived(
    [library.badges, deps.active],
    ([badges, active]) =>
      active !== null && badges.get(itemKeyOf(active.libraryKey, deps.kind, deps.id)).fav,
  );
}

export function createFavourite(ctx: AppContext, deps: FavouriteDeps): FavouriteToggle {
  const { library } = ctx.services;
  const title = deps.title ?? null;
  const on =
    title !== null
      ? title.starred
      : library === undefined
        ? writable(false)
        : starOf(library, deps);
  /** What the last press asked for, until it is saved: a second one asks for the other. */
  let asked: boolean | null = null;

  /** One toast at a time: a second press replaces the first one's words. */
  let dismiss: (() => void) | undefined;
  const toast = (key: MessageKey & `movie.favourite.${string}`): void => {
    dismiss?.();
    dismiss = ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };

  return {
    available: library !== undefined,
    on,

    toggle() {
      const item = deps.item.get();
      const active = deps.active.get();
      if (library === undefined || item === null || active === null) return false;
      const next = !(asked ?? on.get());
      // Without the categories the record keeps their IDs, and the rule judges it by those.
      const extras = { ...categoryExtras(deps.categories.get(), item), ...deps.extras?.() };
      const saved =
        title === null
          ? library.setFavourite(librarySnapshotOf(active.libraryKey, item, extras), next)
          : title.star(next, extras);
      asked = next;
      const done = (key: Parameters<typeof toast>[0]) => (): void => {
        if (asked === next) asked = null;
        toast(key);
      };
      saved.then(
        done(next ? 'movie.favourite.added' : 'movie.favourite.removed'),
        done('movie.favourite.failed'),
      );
      return true;
    },
  };
}
