// Settings' routes (03 §3.6), in a file of their own: the feature's entry, in the first download, and
// Welcome take them without Settings' tables of rows (sections.ts), which stay in its lazy chunk.

/** Home server (AND-03; 05 §4.12.5), the Android app's: what needs the server and has none leads there. */
export const SERVER_PATH = '/settings/server';

/** The routes of the pages other items build (03 §3.6). */
export const PAGE_PATHS = {
  tracks: '/settings/audio',
  languages: '/settings/languages',
  diagnostics: '/diagnostics',
  ...((import.meta.env.SALON_ANDROID && { homeserver: SERVER_PATH }) as {
    readonly homeserver: typeof SERVER_PATH;
  }),
} as const;

/** About (S19, 05 §4.12): its own screen on the phone, and from Welcome (US-54). */
export const ABOUT_PATH = '/about';

/** About → Open-source licences (US-54; 04 §8 "About → Licences"): the build's packages. */
export const LICENCES_PATH = '/about/licences';

/** Settings itself: the header's tab (UI-07) and Home's tile (US-16) open it. */
export const SETTINGS_PATH = '/settings';

/** One section on its own page (05 §4.12): the phone's, and a narrow window's. */
export const SECTION_PATH = '/settings/:section';
