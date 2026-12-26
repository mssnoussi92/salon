// What a category's name says, as it is kept with the category (US-72 PR 2a; ADR-0024 §3): the groups,
// the themes, the years and the Arab countries. Apart from types.ts, because `Category` needs it and
// types.ts needs the catalogue's types: this file imports nothing.

/**
 * Whose entry it is, in the order of the rail. Between `all` and `sub` the household's languages
 * stand in its own order (`SalonChoices.languages`).
 *
 * - `all`: every language together: the years, the best rated;
 * - `sub`: another language, with subtitles;
 * - `unsaid`: no name says the language. The names say the theme all the same;
 * - `other`: languages outside the household's, when it shows them (US-63), and foreign films of no
 *   language that it says (OD-34).
 */
export const SALON_GROUPS = ['all', 'ar', 'fr', 'en', 'sub', 'unsaid', 'other'] as const;
export type SalonGroup = (typeof SALON_GROUPS)[number];

/** What a list is about. Their names are the screens', by these IDs. */
export const THEME_IDS = [
  'new',
  'general',
  'ramadan',
  'news',
  'sport',
  'cinema',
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
  'shows',
  'music',
  'religion',
  'dubbed',
  'events',
  'top',
  'adult',
  'other',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/**
 * The streaming services that providers name lists of films and series after, in the order of their rows
 * under `platform` (ADR-0024 §3, AM-53). Names of public services to read a name by, and nothing else of
 * theirs: no logo, no picture, no address (ADR-0001).
 */
export const PLATFORM_IDS = [
  'netflix',
  'disney',
  'prime',
  'apple',
  'max',
  'paramount',
  'hulu',
  'peacock',
  'shahid',
  'osn',
  'starzplay',
  'tod',
  'showtime',
  'discovery',
] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

/** Films only: a year of its own, `2026`. */
export type FilmYear = number;

/** The Arab countries, by ISO code, and the Gulf, which many names say as one. */
export const COUNTRY_IDS = [
  'ae',
  'bh',
  'dz',
  'eg',
  'iq',
  'jo',
  'kw',
  'lb',
  'ly',
  'ma',
  'mr',
  'om',
  'ps',
  'qa',
  'sa',
  'sd',
  'sy',
  'tn',
  'ye',
  'gulf',
] as const;
export type CountryId = (typeof COUNTRY_IDS)[number];

/**
 * What one category's name says, without a word of it. It is never empty: an unknown name is `unsaid`
 * and `other`. The data worker keeps it with the category (`Category.about`; US-72 PR 2a), so it grows
 * here, with the reader, and the contract stays as it is. **A row that is added later is optional:**
 * while the rules can't be loaded, a stored list still has what an older version read.
 */
export interface CategoryAbout {
  /** One at least, never `all`. `other` only when the name says other languages and no more. */
  readonly groups: readonly SalonGroup[];
  /**
   * One at least. `general`: the name says nothing more ("Arabic films"). `other`: it does, in words
   * that no rule knows. `adult` is alone, and such a list has no year: its one entry is
   * `‹kind›/all/adult`, whatever else its name says.
   */
  readonly themes: readonly ThemeId[];
  /** As the name writes them, "2026", "2025-2026": in order, and of a span its two ends. */
  readonly years: readonly FilmYear[];
  /** Of an Arabic list, or of one that says no language: a signal may still place that one. */
  readonly countries: readonly CountryId[];
  /**
   * Of the theme `platform` alone. None: the name doesn't say which ("Originals"). Absent: an older
   * version read the list (themes 1).
   */
  readonly platforms?: readonly PlatformId[];
  /**
   * Of films and series in an Arabic list, or in one that says no language, and there only when it is so:
   * the name says that they are from elsewhere, by another language (`AR | Turkish`) or without saying
   * which (`أفلام أجنبية`, foreign films). Such a list isn't among the Arabic ones (OD-34).
   */
  readonly foreign?: true;
}
