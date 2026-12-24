// Smart categories on the device (US-64; DESIGN.md): the shapes, the numbers, the accounts' pages as
// one list of cards, the service, the setting and what the household chose already. The backup reads
// the setting (US-41); nothing makes the rest before the rails have them (DESIGN.md §12), and then in
// the chunk of Movies and Series.
export {
  openPresetHousehold,
  type PresetHouseholdDeps,
  type PresetHouseholdHandle,
} from './household.ts';
export { SMART_PAGES } from './limits.ts';
export { mergePages, type AccountPages, type MergedCards, type MergeOptions } from './merge.ts';
export {
  createSmartSetting,
  readSmartCategories,
  SMART_CATEGORIES_SETTING,
  type SmartSettingDeps,
} from './setting.ts';
export { createSmartTitles } from './smart-titles.ts';
export type {
  AccountCount,
  SmartCards,
  SmartEntry,
  SmartPages,
  SmartSetting,
  SmartTitles,
  SmartTitlesDeps,
  SmartVisit,
} from './types.ts';
