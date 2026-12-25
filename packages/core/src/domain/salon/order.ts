// The order of Salon's categories, as data (ADR-0024 §2, §3).
import type { CatalogueKind } from '../catalogue.ts';
import type { PresetId } from '../smart/types.ts';
import type { SalonCategoryId, SalonChoices, ThemeId } from './types.ts';

/** The themes of each kind, in the order of the rail. `other` is the last one of a language. */
export const THEMES_OF: Readonly<Record<CatalogueKind, readonly ThemeId[]>> = {
  live: [
    'general',
    'news',
    'sport',
    'cinema',
    'kids',
    'documentary',
    'music',
    'religion',
    'events',
    'other',
  ],
  movie: [
    'new',
    'general',
    'action',
    'comedy',
    'drama',
    'crime',
    'horror',
    'science-fiction',
    'kids',
    'documentary',
    'saga',
    'uhd',
    'music',
    'sport',
    'religion',
    'dubbed',
    'other',
  ],
  series: [
    'new',
    'general',
    'ramadan',
    'action',
    'comedy',
    'drama',
    'crime',
    'horror',
    'science-fiction',
    'kids',
    'documentary',
    'shows',
    'religion',
    'dubbed',
    'other',
  ],
};

/**
 * A language shows this many entries at most. Past it the themes with the fewest lists join `other`,
 * where they stand together, theme after theme. These never do.
 */
export const MAX_ENTRIES_PER_LANGUAGE = 12;
export const NEVER_FOLDED: readonly ThemeId[] = ['new', 'general', 'dubbed', 'other'];

/** OD-29 item 3: this year and the two before it. */
export const FILM_YEARS = 3;

/** OD-29 item 1. */
export const DEFAULT_SALON_CHOICES: SalonChoices = {
  view: 'salon',
  languages: ['ar', 'fr', 'en'],
  hidden: [],
};

/** US-64's presets in the one list: the same questions, under these IDs (ADR-0024 §7). */
export const PRESETS_NOW: Readonly<Record<PresetId, SalonCategoryId | null>> = {
  'movies-top': 'movie/all/top',
  'series-top': 'series/all/top',
  'movies-dub-ar': 'movie/ar/dubbed',
  'series-dub-ar': 'series/ar/dubbed',
  // "Recent films in ‹language›" asked for 7 and more over four years. `new` of each language and the
  // years take its place.
  'movies-recent-ar': null,
  'movies-recent-fr': null,
  'movies-recent-en': null,
};
