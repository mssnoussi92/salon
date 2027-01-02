// Smart categories (US-64's DESIGN pull request; OD-09 item 3; PRD PERS-10, MOV-03, HOME-04,
// HOME-05): the shapes. A smart category is a saved filter over whole catalogues: "French films, 7
// and more, last 3 years". The design, with the reason of each choice: core/app/smart/DESIGN.md.
//
// A filter is said twice. `SmartFilter` is what the household keeps: it is stored, it travels in the
// backup, and it says "the last 3 years". `SmartWhere` is what one index is asked: absolute, so the
// companion needs no calendar and keeps nothing.
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import type { PersonId } from '../ids/index.ts';
import type { TrackLang } from '../language-prefs.ts';
import type { SalonCategoryId, SalonView } from '../salon/category.ts';
import type { ArabRegion, TitleOrigin } from '../salon/origins.ts';

/** Films or series, never both: they have rails, IDs and lists of their own. No channels. */
export type SmartKind = Exclude<CatalogueKind, 'live'>;

/** What a filter may ask for as a language: the chips a card can show (ADR-0019 §5). */
export type SmartLanguage = Exclude<LangTag, 'other'>;

/**
 * The genres, whatever words a provider writes them in (genre-rules.ts).
 *
 * Their order is part of the companion's index file: a bit each, all 16 taken (facts.ts there). To
 * move one, or to add one, takes a new format of the file, or every file that is there answers
 * "comedy" with crime films.
 */
export const GENRE_IDS = [
  'action',
  'animation',
  'comedy',
  'crime',
  'documentary',
  'drama',
  'family',
  'fantasy',
  'history',
  'horror',
  'music',
  'romance',
  'science-fiction',
  'thriller',
  'war',
  'western',
] as const;
export type GenreId = (typeof GENRE_IDS)[number];

/** The smart categories that are there without any setting (presets.ts). */
export const PRESET_IDS = [
  'movies-top',
  'movies-recent-fr',
  'movies-recent-ar',
  'movies-recent-en',
  'movies-dub-ar',
  'series-top',
  'series-dub-ar',
] as const;
export type PresetId = (typeof PRESET_IDS)[number];

/** Moving with the calendar, or fixed. */
export type SmartYears =
  /** This year and the `last` before it: on 1 January "the last 3 years" loses no film. */
  | { readonly last: number }
  /** Both ends included; at least one of them. */
  | { readonly from?: number; readonly to?: number };

/**
 * What the household keeps. All the conditions must be met; within `languages` and `genres` one is
 * enough. A title that doesn't say (no year, no rating, no genre) doesn't meet a condition about it.
 */
export interface SmartFilter {
  /** Raised when a condition of an older filter changes its meaning. A new condition doesn't. */
  readonly v: 1;
  readonly kind: SmartKind;
  /** "7 and more": 1 to 9 on the provider's own scale of 10 (rating.ts). */
  readonly ratingMin?: number;
  readonly years?: SmartYears;
  readonly languages?: readonly SmartLanguage[];
  readonly genres?: readonly GenreId[];
  /** Categories to leave out, by their names: an ID means something in one account only. */
  readonly leaveOut?: readonly string[];
}

/** One that the household made, or a preset it changed: a copy, under a name of its own. */
export interface SmartCategory {
  /** `own-` and some letters: never a preset's. */
  readonly id: string;
  /** As typed, or as the filter says it. */
  readonly name: string;
  readonly filter: SmartFilter;
}

/**
 * The device setting `smart.categories`: no account, no host, nothing of a provider but the names left
 * out. What it says of Salon's own list (US-72) is read whole by `salonChoicesOf` (core/app/salon).
 */
export interface SmartCategories {
  /** In the order they were made: after the presets on the rail. At most 20. */
  readonly own: readonly SmartCategory[];
  /** Taken off the rail: presets, and entries of Salon's own list (US-72; ADR-0024 §7). */
  readonly hidden: readonly (PresetId | SalonCategoryId)[];
  /**
   * The rows of Home, by ID: two at most. Absent: nobody chose yet, and Home has the recent films in
   * the household's first language. Empty: no row.
   */
  readonly home?: readonly string[];
  /** The list that the sections open with (US-72). Absent: nobody chose, and it is Salon's. */
  readonly view?: SalonView;
  /** The order of the languages in Salon's list, each once. Absent: Arabic, French, English. */
  readonly languages?: readonly TrackLang[];
}

/**
 * What one index is asked (`TitlesRequest`, core/ports): the filter, once the years are fixed and the
 * categories are its own.
 */
export interface SmartWhere {
  readonly ratingMin?: number;
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly languages?: readonly SmartLanguage[];
  readonly genres?: readonly GenreId[];
  /**
   * These three are Salon's rail of films and series (US-74; ADR-0024 §1.1, §1.2), and asked only while
   * `features.titleOrigins` is true. Where a title was made: one of these is enough. `unsaid`: neither the
   * film database nor a list says it. It says nothing of the copy's language, as `TitlesRequest.unsaid`
   * does.
   */
  readonly origins?: readonly TitleOrigin[];
  /** Made in Arabic, and in one of these regions. */
  readonly regions?: readonly ArabRegion[];
  /** Nobody knows its year, so never beside `yearFrom` or `yearTo`. */
  readonly undated?: true;
  /**
   * With this actor (US-75; ADR-0024 §9.2), and asked only while `features.people` is true. By the film
   * database's number of the title, so one that it doesn't know isn't in the answer.
   */
  readonly person?: PersonId;
}
