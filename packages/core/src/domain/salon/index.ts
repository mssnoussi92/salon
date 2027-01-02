// Salon's own categories in the domain (US-72; ADR-0024): the shapes, the themes with their words as
// data, their order, the reader of a name, and the count over real names.
export { SALON_VIEWS, salonCategory, salonCategoryOf } from './category.ts';
export { groupsOf } from './groups.ts';
export { measureReading, unreadIn } from './measure.ts';
export {
  DEFAULT_SALON_CHOICES,
  FILM_YEARS,
  FOLDS_FIRST,
  GENRES_OF,
  MAX_ENTRIES_PER_LANGUAGE,
  PRESETS_NOW,
  THEMES_OF,
} from './order.ts';
export { mayHold, originAmong, originOfList, type ListOrigin } from './list-origin.ts';
export {
  ARAB_PLACES,
  ARAB_REGIONS,
  arabFirst,
  arabPlaceOf,
  NO_ORIGIN,
  ORIGIN_GROUPS,
  originFrom,
  originOf,
  TITLE_ORIGINS,
  type ArabPlace,
  type ArabRegion,
  type Origin,
  type OriginGroup,
  type TitleOrigin,
} from './origins.ts';
export { readCategory } from './read.ts';
export {
  NO_VOICE,
  placeByLetters,
  placeOf,
  SIGNAL_RULES,
  withVoice,
  type SignalRules,
  type Voices,
} from './signals.ts';
export { createCategoryReader } from './tagger.ts';
export { THEME_RULES } from './themes.ts';
export {
  COUNTRY_IDS,
  LANGUAGE_SIGNALS,
  PLATFORM_IDS,
  SALON_GROUPS,
  THEME_IDS,
  type CategoryAbout,
  type CategoryReading,
  type CountryId,
  type FilmYear,
  type KindCount,
  type LanguageSignal,
  type MeasuredList,
  type PlatformId,
  type ReadingReport,
  type SalonCategory,
  type SalonCategoryId,
  type SalonChoices,
  type SalonGroup,
  type SalonView,
  type SignalCount,
  type ThemeId,
  type ThemeRule,
  type ThemeRules,
  type UnreadLists,
} from './types.ts';
export { CATEGORY_RULES_VERSION } from './version.ts';
