// Smart categories (US-64's DESIGN pull request; OD-09 item 3; PRD PERS-10, MOV-03, HOME-04,
// HOME-05): the shapes. A smart category is a saved filter over whole catalogues: "French films, 7
// and more, last 3 years". The design, with the reason of each choice: core/app/smart/DESIGN.md.
//
// A filter is said twice. `SmartFilter` is what the household keeps: it is stored, it travels in the
// backup, and it says "the last 3 years". `SmartWhere` is what one index is asked: absolute, so the
// companion needs no calendar and keeps nothing.
import type { CatalogueKind, ItemSummary, LangTag } from '../catalogue.ts';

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

/** The device setting `smart.categories`: no account, no host, nothing of a provider but the names left out. */
export interface SmartCategories {
  /** In the order they were made: after the presets on the rail. At most 20. */
  readonly own: readonly SmartCategory[];
  /** Presets taken off the rail. */
  readonly hidden: readonly PresetId[];
  /**
   * The rows of Home, by ID: two at most. Absent: nobody chose yet, and Home has the recent films in
   * the household's first language. Empty: no row.
   */
  readonly home?: readonly string[];
}

/** What one index is asked: the filter, once the years are fixed and the categories are its own. */
export interface SmartWhere {
  readonly ratingMin?: number;
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly languages?: readonly SmartLanguage[];
  readonly genres?: readonly GenreId[];
}

/**
 * PROPOSED for core/ports/companion.ts, by the contract pull request (DESIGN.md §11), and here until
 * then: `POST /api/v1/index/<indexId>/titles`. One index per request, as a search: the companion
 * never learns which accounts belong together.
 */
export interface TitlesRequest {
  readonly kind: SmartKind;
  readonly where: SmartWhere;
  /** Of `kind`: the hidden categories and the filter's own, as a search says them (ADR-0011 §2). */
  readonly excludeCategoryIds: readonly string[];
  readonly includeAdultItems: boolean;
  readonly offset: number;
  /** At most 100. */
  readonly limit: number;
}

/** PROPOSED, as {@link TitlesRequest}: the answer, the newest added first, under 50 KB. */
export interface TitlesPage {
  /** The language tags as a hit of the search has them: the categories' and the name's own. */
  readonly items: readonly (ItemSummary & { readonly langTags: readonly LangTag[] })[];
  /** All that this index has for the request, whatever the page. */
  readonly total: number;
  /** Another one than the page before had: the index was built again in between. */
  readonly builtAt: number;
}
