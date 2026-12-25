// The ContentLanguageService's shapes (CORE-18b; 03 §3.4.4, §3.5; ADR-0019 §2–§4). Not contracts:
// L3's own, after 03's sketch, with AM-19's review groups (UX §4.17).
import type { LibraryRepository, LoadOpts } from '../../data/index.ts';
import type {
  CatalogueKind,
  Category,
  CategoryPref,
  CategoryVisibility,
  ContentLanguageSelection,
  ItemKind,
  ItemSnapshot,
  LibraryKey,
  ReviewGroup,
} from '../../domain/index.ts';
import type { Clock, Logger, ReadableStore } from '../../ports/index.ts';
import type { CatalogueService } from '../catalogue.ts';
import type { LibraryStore } from '../library/library-repository.ts';

/** What the service reads of the active session (`ActiveSession` carries more; 03 §3.4.4). */
export interface ActiveLibrary {
  readonly libraryKey: LibraryKey;
}

/** The library's records the service reads and writes. */
export type LanguageRecords = Pick<
  LibraryRepository,
  'categoryPrefs' | 'setCategoryPref' | 'sourcePrefs' | 'setSourcePrefs'
> &
  Partial<Pick<LibraryStore, 'onStored'>>;

export interface ContentLanguageServiceDeps {
  /**
   * `SessionService.active` (CORE-11a), or the root's own store. Only its `libraryKey` is read: the
   * choices belong to the provider host, so another account on the same host keeps them (US-63 AC9).
   */
  readonly active: ReadableStore<ActiveLibrary | null>;
  /**
   * `salon-library` (CORE-08). Absent when the browser keeps no data for Salon (the page session,
   * 03 §6.4): the choices then last for the page. With `onStored`, an import's choices are read as
   * soon as they are stored (US-41).
   */
  readonly library?: LanguageRecords;
  /** For `review`: a section's categories with their tags (CORE-10). */
  readonly catalogue: Pick<CatalogueService, 'categories'>;
  /** Stamps the records kept in memory; the repository stamps what it stores. */
  readonly clock: Clock;
  readonly log: Logger;
  /**
   * Whether a category is adult (PAR-02 lite, US-49 AC1). Default: the panel's flag
   * (`Category.adult`). The root adds CORE-09a's keyword match here.
   */
  readonly isAdult?: (category: Category) => boolean;
}

/** Everything the visibility rule reads for the active host, as one value (03 §3.5). */
export interface ContentLanguageState {
  /** The active host; null with no active account. */
  readonly libraryKey: LibraryKey | null;
  /** False while the host's choices are being read: the rule uses the defaults meanwhile. */
  readonly loaded: boolean;
  /**
   * The four switches as the household chose them on this host; null until it has (the first-run
   * step opens, US-63 AC1). The rule then uses `DEFAULT_CONTENT_LANGUAGES`: all four on.
   */
  readonly selection: ContentLanguageSelection | null;
  /** "Show adult categories" (PAR-02 lite, US-49 AC2): off by default. */
  readonly showAdult: boolean;
  /** This host's overrides per section, as stored (tombstones left out). */
  readonly overrides: Readonly<Record<CatalogueKind, readonly CategoryPref[]>>;
}

/**
 * What `isItemVisible` and `isRecordVisible` read of an item: a title that the search or an
 * index gave, or a library record's `ItemSnapshot`. A snapshot saved without these fields is shown, unfiltered.
 */
export type VisibilityItem = Pick<ItemSnapshot, 'adult' | 'categoryIds' | 'langTags'>;

/** One row of the review list (UX §4.17). */
export interface ReviewRow {
  readonly category: Category;
  /** The classifier's result: the row never moves when it is ticked (ADR-0019 §4). */
  readonly group: ReviewGroup;
  /** Ticked: shown in the lists. */
  readonly shown: boolean;
  /** What the classifier and the switches decide without an override. */
  readonly automatic: boolean;
  /** An override decides: "Changed by you" (US-63 AC6). */
  readonly changedByYou: boolean;
}

/** One section of the review list (US-63 AC5). Adult categories are never listed (US-49 AC4). */
export interface ReviewSection {
  readonly kind: CatalogueKind;
  /** Your languages, Not sure, Other languages; the provider's order within each group. */
  readonly rows: readonly ReviewRow[];
  /** Ticked rows, for the section tab ("Live 113/181"). */
  readonly shown: number;
  /** All rows. */
  readonly total: number;
  /** Rows per group, for the group headers ("Not sure · 15"). */
  readonly groups: Readonly<Record<ReviewGroup, number>>;
}

/**
 * Content languages for the active provider host (03 §2.3, §3.4.4; ADR-0019; OD-01): the
 * household's switches, the per-category overrides and "Show adult categories", and the one
 * visibility rule over them, used by every list, Home and, from v0.2, the search exclusions. Main
 * thread. Every change applies at once in memory, then is written to `salon-library`; a write that
 * fails puts the old value back and rejects with an AppFailure, op `save-library`.
 */
export interface ContentLanguageService {
  /** The four switches; null until the household chose on this host (03 §3.4.4). */
  readonly selection: ReadableStore<ContentLanguageSelection | null>;
  /** Everything the rule reads: a list re-filters when it changes (US-63 AC8, "at once"). */
  readonly state: ReadableStore<ContentLanguageState>;
  /**
   * Resolves once the active host's choices are read; at once without a library or an account.
   * Never rejects: a read that fails leaves the defaults (logged). The first-run step opens when
   * `selection.get()` is null after it (US-63 AC1).
   */
  ready(): Promise<void>;
  /** The rule for one category (ADR-0019 §2): adult, override, "not sure", selection. */
  isVisible(kind: CatalogueKind, category: Category): boolean;
  /** The visible categories of a section's list, in its order (US-19 AC1, US-26 AC1, US-63 AC8). */
  visibleCategories(kind: CatalogueKind, categories: readonly Category[]): Category[];
  /**
   * A title of the search or of a smart category (US-37 AC6, US-49 AC1): hidden when it is adult and adult categories are
   * hidden; otherwise visible when one of its categories is. A category of a list this service has seen
   * is judged as in that list; another one by the override stored under its ID and the item's own tags,
   * and an item without a category by its own tags alone. An `episode` follows its series' categories.
   * Not for a row of the library (`isRecordVisible`), nor for a list, whose categories were judged.
   */
  isItemVisible(kind: ItemKind, item: VisibilityItem): boolean;
  /**
   * An item that the person chose with the star, or has begun (US-16 AC5): as `isItemVisible`, but the
   * languages alone never hide it. They are read in a category's name, which may be read wrong. So it
   * is hidden by the adult rule, and when nothing shows it and one of its categories was hidden by hand.
   */
  isRecordVisible(kind: ItemKind, item: VisibilityItem): boolean;
  /** The review list of a section, over the CatalogueService's categories. */
  review(kind: CatalogueKind, o?: LoadOpts): Promise<ReviewSection>;
  /** The review list of a section's categories, at once (counts within 100 ms, US-63 AC5). */
  reviewOf(kind: CatalogueKind, categories: readonly Category[]): ReviewSection;
  /** The four switches (US-63 AC2, AC6, AC7); hand choices keep their value. */
  setSelection(selection: ContentLanguageSelection): Promise<void>;
  /**
   * A user override (US-48 AC1, US-63 AC5); null = automatic again. It is stored under the
   * category's ID with its name snapshot; an override matched by name moves to the new ID.
   */
  setOverride(
    kind: CatalogueKind,
    category: Category,
    visibility: CategoryVisibility | null,
  ): Promise<void>;
  /**
   * A tick in the review list (UX §4.17): an override, or none when `shown` is what the classifier
   * and the switches decide.
   */
  setShown(kind: CatalogueKind, category: Category, shown: boolean): Promise<void>;
  /** "Show adult categories" (US-49 AC2). */
  setShowAdult(on: boolean): Promise<void>;
  /**
   * "Reset to automatic" (US-63 AC10): removes this host's overrides, keeps the switches. Resolves
   * with how many were removed ("12 categories back to automatic").
   */
  resetToAutomatic(): Promise<number>;
  /** Stops following the active account. */
  dispose(): void;
}
