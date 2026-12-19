// Which sections and rows Settings shows (UI-08; 05 §4.12, P6). Pure: the deps say what is built.
// A row whose feature isn't built yet is hidden, never shown greyed out with nothing behind it,
// and a section left with no row is hidden too (05 P6: "Empty menus are never shown"). About always
// shows. Accounts opens the Accounts manager (US-06); Data and privacy holds US-53's four actions.
// Rows still to come, with the item that adds them: Autoplay next episode (US-35), Adult keywords
// (US-49's open point: the keyword editor), Export and Import library (LIB-08, v0.2).
import type { DataRowId, RowId, Section, SectionId, SettingsDeps } from './types.ts';

/** Data and privacy's rows (US-53), in 05 §4.12's order. */
const DATA_ROWS: readonly DataRowId[] = [
  'clear-cache',
  'clear-progress',
  'remove-accounts',
  'reset-app',
];

/** 05 §4.12's order. */
const ORDER: readonly SectionId[] = [
  'accounts',
  'playback',
  'content',
  'display',
  'data',
  'diagnostics',
  'about',
];

function rowsOf(id: SectionId, deps: SettingsDeps): RowId[] {
  const pages = deps.pages ?? {};
  switch (id) {
    case 'accounts':
      return deps.accounts === undefined ? [] : ['accounts'];
    case 'playback':
      return pages.tracks === undefined ? [] : ['tracks'];
    case 'content':
      // Content languages (US-63b), then Show adult categories (US-49), as 05 §4.12 lists them.
      return [
        ...(pages.languages === undefined ? [] : (['languages'] as const)),
        ...(deps.adult === undefined ? [] : (['adult'] as const)),
      ];
    case 'display':
      // The interface language switches at run time (UI-03; UI-09 stores the choice); the
      // interface mode is US-15's, through `AppContext.ui`.
      return ['interface-language', 'interface-mode'];
    case 'data':
      return deps.data === undefined ? [] : [...DATA_ROWS];
    case 'diagnostics':
      return pages.diagnostics === undefined ? [] : ['diagnostics'];
    case 'about':
      return ['about'];
  }
}

/** The sections to show, in order, each with its rows. */
export function visibleSections(deps: SettingsDeps): Section[] {
  return ORDER.map((id) => ({ id, rows: rowsOf(id, deps) })).filter((s) => s.rows.length > 0);
}

/** The routes of the pages other items build (03 §3.6). */
export const PAGE_PATHS = {
  tracks: '/settings/audio',
  languages: '/settings/languages',
  diagnostics: '/diagnostics',
} as const;

/** About (S19, 05 §4.12): its own screen on the phone, and from Welcome (US-54). */
export const ABOUT_PATH = '/about';

/** About → Open-source licences (US-54; 04 §8 "About → Licences"): the build's packages. */
export const LICENCES_PATH = '/about/licences';

/** Settings itself: the header's tab (UI-07) and Home's tile (US-16) open it. */
export const SETTINGS_PATH = '/settings';
