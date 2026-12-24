// Smart categories on the device (US-64; DESIGN.md): the shapes, the numbers, and the accounts' pages
// as one list of cards. Nothing makes them before the rails have them (DESIGN.md §12), and then in
// the chunk of Movies and Series.
export { SMART_PAGES } from './limits.ts';
export { mergePages, type AccountPages, type MergedCards, type MergeOptions } from './merge.ts';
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
