// Library records (`salon-library`; 03 §5.2, §5.3; ADR-0007 §2, §5, §9; ADR-0019 §3).
// Contract file (CORE-01): changed only through a contract PR.
// Library scope = LibraryKey (≈ the provider host). No record ever holds a user name, a password or
// a stream URL (ADR-0007 §2, US-08 AC5). Every record carries `updatedAt` and, once deleted, a
// `deletedAt` tombstone kept 90 days, so Later sync needs no migration (ADR-0007 §5).
import type { CatalogueKind, ItemKind, LangTag } from './catalogue.ts';
import type { ItemKey, LibraryKey } from './ids/index.ts';
import type { ContentLanguageSelection } from './language-prefs.ts';

/** Fields every synced library record has (ADR-0007 §5). */
export interface Tombstoned {
  /** Epoch ms of the last change, set by the device that made it. */
  readonly updatedAt: number;
  /** Epoch ms; present = deleted (kept 90 days). */
  readonly deletedAt?: number;
}

/**
 * What Home rows, Favourites and Continue watching need without loading any category (US-16 AC4,
 * AC5; AGENTS.md rule 5): to show the item, filter it and play it. Taken when the record is saved.
 * The optional fields need no migration; a record saved without them is shown, unfiltered.
 */
export interface ItemSnapshot {
  readonly title: string;
  /** The provider's raw name of a film or a series, when its clean title is another text. */
  readonly name?: string;
  readonly image?: string;
  /**
   * The address of a film's or a series' wide picture (16:9), for the window on the wall (05 §2.14):
   * without it the poster stands there. Only the item's detail knows it, so the pages write it when
   * they save a record (`UI-16`). Checked as `image` is, and never a reason to ask for the detail.
   */
  readonly backdrop?: string;
  readonly year?: number;
  /** Live channel number. */
  readonly num?: number;
  readonly seriesId?: string;
  readonly durationSec?: number;
  /** The file extension a film or episode URL needs (`PlayTarget.container`). */
  readonly container?: string;
  /** For the visibility function (US-16 AC5): overrides are keyed by category ID. */
  readonly categoryIds?: readonly string[];
  /**
   * The union of its categories' tags and the markers `cleanTitle` removed from its own name
   * (ADR-0019 §5): the chips (US-29 AC2) and `PlayContext.langHint` (US-44 AC6).
   */
  readonly langTags?: readonly LangTag[];
  /** In an adult category, or adult itself (PAR-02 lite). */
  readonly adult?: boolean;
}

/** The argument of `LibraryRepository.setFavourite`. */
export interface LibrarySnapshot {
  readonly itemKey: ItemKey;
  readonly libraryKey: LibraryKey;
  readonly kind: ItemKind;
  readonly snapshot: ItemSnapshot;
}

/** Ordered by `addedAt` (US-25 AC2). */
export interface Favourite extends LibrarySnapshot, Tombstoned {
  readonly addedAt: number;
}

/**
 * The channel watched last on this device (OD-22, J1; 05 §4.5): one record, replaced by the next
 * one, so never a history, and never a progress record (US-40 AC5). A device `Setting` (03 §5.2),
 * not a synced library record: removed for good, with no tombstone.
 */
export interface LastChannel extends LibrarySnapshot {
  readonly kind: 'live';
  /** Epoch ms: when it had played long enough to count. Its date in the row "Continue". */
  readonly watchedAt: number;
  /**
   * The list it was watched from (`PlayContext.zapList`'s ID): what Up and Down walk when it is resumed
   * (US-16). Absent: it had none, or the record is older than 2 January 2027.
   */
  readonly listId?: string;
}

/** Live never creates progress (US-40 AC5). */
export type ProgressKind = 'movie' | 'episode';

/**
 * The argument of `LibraryRepository.saveProgress`, which writes at once: LibraryService paces the
 * writes (at most 1 per item per 5 s, flushed on pause, Back and hidden; 03 §4.6).
 */
export interface ProgressInput {
  readonly itemKey: ItemKey;
  readonly libraryKey: LibraryKey;
  readonly kind: ProgressKind;
  readonly positionSec: number;
  readonly durationSec?: number;
  readonly seriesId?: string;
  readonly season?: number;
  readonly episode?: number;
  readonly snapshot: ItemSnapshot;
}

export interface Progress extends ProgressInput, Tombstoned {
  /** 95 % or more (LIB-02); the rule itself is `progressState` in core/domain (CORE-09a). */
  readonly watched: boolean;
}

/**
 * A user override of one category's visibility (PERS-01, ADR-0019 §3). Only overrides are stored;
 * automatic visibility is computed from the tags and the selection.
 */
export interface CategoryPref extends Tombstoned {
  readonly libraryKey: LibraryKey;
  readonly kind: CatalogueKind;
  readonly categoryId: string;
  readonly visibility: 'show' | 'hide';
  /** The normalised name, to match the override again if the panel renumbers its categories. */
  readonly nameSnapshot: string;
  readonly reason: 'user';
}

/** Sorting within a category (US-26 AC3): provider order (default), recently added, A–Z, rating. */
export const SORT_ORDERS = ['provider', 'added', 'a-z', 'rating'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface SourcePrefs extends Tombstoned {
  readonly libraryKey: LibraryKey;
  /** Absent = the first-run language step isn't done on this host (ADR-0019 §4). */
  readonly contentLanguages?: ContentLanguageSelection;
  readonly sort: Readonly<Partial<Record<CatalogueKind, SortOrder>>>;
  /** `PAR-02` lite: adult categories hidden unless this is on. */
  readonly showAdult: boolean;
}

/** A track the user picked, matched again by language, label and position (ADR-0019 §6). */
export interface TrackChoice {
  readonly lang?: string;
  readonly label?: string;
  readonly index: number;
}

/** Per-item track choices (US-44 AC1). `textTrack: null` = the user turned subtitles off. */
export interface ItemPrefs extends Tombstoned {
  readonly itemKey: ItemKey;
  readonly audioTrack?: TrackChoice;
  readonly textTrack?: TrackChoice | null;
}
