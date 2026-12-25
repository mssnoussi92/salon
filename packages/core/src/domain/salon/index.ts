// Salon's own categories in the domain (US-72; ADR-0024): the shapes, the themes with their words as
// data, and their order. The reader of a name and the count are US-72's first pull request.
export {
  DEFAULT_SALON_CHOICES,
  FILM_YEARS,
  MAX_ENTRIES_PER_LANGUAGE,
  NEVER_FOLDED,
  PRESETS_NOW,
  THEMES_OF,
} from './order.ts';
export { THEME_RULES } from './themes.ts';
export {
  COUNTRY_IDS,
  LANGUAGE_SIGNALS,
  SALON_GROUPS,
  THEME_IDS,
  type CategoryReading,
  type CountryId,
  type FilmYear,
  type LanguageSignal,
  type ReadingReport,
  type SalonCategory,
  type SalonCategoryId,
  type SalonChoices,
  type SalonGroup,
  type ThemeId,
  type ThemeRule,
  type ThemeRules,
} from './types.ts';
