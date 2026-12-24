// Smart categories in the domain (US-64; core/app/smart/DESIGN.md): the filter as the household keeps
// it and as an index is asked, the rule of the ratings, the genres' words as data, and the presets.
export { GENRE_RULES, type GenreRules } from './genre-rules.ts';
export { genresOf } from './genres.ts';
export { categoriesLeftOut } from './leave-out.ts';
export { presetsFor, type PresetHousehold, type SmartPreset } from './presets.ts';
export { ratingTenths } from './rating.ts';
export {
  GENRE_IDS,
  PRESET_IDS,
  type GenreId,
  type PresetId,
  type SmartCategories,
  type SmartCategory,
  type SmartFilter,
  type SmartKind,
  type SmartLanguage,
  type SmartWhere,
  type SmartYears,
  type TitlesPage,
  type TitlesRequest,
} from './types.ts';
export { whereOf } from './where.ts';
