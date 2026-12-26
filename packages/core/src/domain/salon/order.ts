// The order of Salon's categories, as data (ADR-0024 §2, §3).
import type { CatalogueKind } from '../catalogue.ts';
import type { GenreId, PresetId, SmartKind } from '../smart/types.ts';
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
    'platform',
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
    'platform',
    'shows',
    'religion',
    'dubbed',
    'other',
  ],
};

/**
 * A language shows this many entries at most. Past it themes join `other`, in the order of
 * `FOLDS_FIRST` and until twelve remain: never by their number of lists, which changes from one day
 * to the next. What the household took off the rail is taken off first, and isn't folded.
 */
export const MAX_ENTRIES_PER_LANGUAGE = 12;
export const FOLDS_FIRST: Readonly<Record<CatalogueKind, readonly ThemeId[]>> = {
  live: [],
  movie: ['sport', 'music', 'religion', 'uhd', 'saga', 'horror'],
  series: ['religion', 'horror', 'science-fiction', 'documentary'],
};

/** OD-29 item 3: this year and the two before it. */
export const FILM_YEARS = 3;

/** OD-29 item 1. */
export const DEFAULT_SALON_CHOICES: SalonChoices = {
  view: 'salon',
  languages: ['ar', 'fr', 'en'],
  hidden: [],
};

/** US-64's presets in the one list: the same questions, under these IDs (ADR-0024 §7). */
export const PRESETS_NOW: Readonly<Record<PresetId, SalonCategoryId>> = {
  'movies-top': 'movie/all/top',
  'series-top': 'series/all/top',
  'movies-dub-ar': 'movie/ar/dubbed',
  'series-dub-ar': 'series/ar/dubbed',
  // "Recent films in ‹language›": 7 and more, over four years. The new arrivals take its place, on
  // Home too.
  'movies-recent-ar': 'movie/ar/new',
  'movies-recent-fr': 'movie/fr/new',
  'movies-recent-en': 'movie/en/new',
};

/**
 * The genres that a theme gathers, for what an index is asked (US-72 PR 6). They are `THEME_RULES`'
 * (a test holds them equal), without its words: the main thread doesn't load those.
 */
const STORY_GENRES: Readonly<Partial<Record<ThemeId, readonly GenreId[]>>> = {
  action: ['action', 'war', 'western'],
  comedy: ['comedy'],
  drama: ['drama', 'romance', 'history'],
  crime: ['crime', 'thriller'],
  horror: ['horror'],
  'science-fiction': ['science-fiction', 'fantasy'],
  kids: ['family', 'animation'],
  documentary: ['documentary'],
};
export const GENRES_OF: Readonly<
  Record<SmartKind, Readonly<Partial<Record<ThemeId, readonly GenreId[]>>>>
> = {
  movie: { ...STORY_GENRES, music: ['music'] },
  series: { ...STORY_GENRES, shows: ['music'] },
};
