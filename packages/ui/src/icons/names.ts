// The icons of the sprite (UI-02a, redrawn in UI-12; UX §2.10). Each name is a <symbol id> in
// sprite.svg; icons.test.tsx checks the two lists match. The redrawn set has 24 more
// (docs/design/icons/sprite.svg): one of them comes in with the first screen that uses it.
export const ICON_NAMES = [
  'home',
  'live-tv',
  'film',
  'series',
  'settings',
  'account',
  // The accounts chooser's view "All accounts" (US-69; UX §2.10 draws it as a split square).
  'all-accounts',
  'clock',
  'warning',
  'alert',
  'check',
  'tick-box-on',
  'tick-box-off',
  'close',
  'question',
  'star',
  'star-filled',
  'play',
  'pause',
  'skip-back-10',
  'skip-forward-10',
  // Next episode, and Next film (US-70); Previous film is its mirror.
  'next-episode',
  'previous-film',
  // The player's Last channel on the phone and the tablet (OD-19): there and back again.
  'last-channel',
  'audio',
  'subtitles',
  'language',
  'move-up',
  'move-down',
  'list',
  'chevron-up',
  'chevron-down',
  'chevron-start',
  'chevron-end',
  'back',
  'more',
  'external-app',
  'copy',
  'eye',
  'eye-off',
  // The accounts' sheet (UI-13b; UX §4.4, §4.5): the category's order; Receive from my phone.
  'sort',
  'phone',
  'lock',
  'server',
  'refresh',
  'trash',
  'edit',
  'info',
  // The player's Full screen (CHORE-UI-9; UX §4.11.4 draws ⤢), on and off.
  'fullscreen',
  'fullscreen-exit',
  // The accounts that have a channel (UI-17; UX §4.6): the Sources row of its sheet.
  'sources',
  // Search (US-37): it doesn't mirror (UX §7.8).
  'search',
  // Films and series by language and by year (UI-22): the row that opens the filters.
  'filter',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/**
 * Drawn for left-to-right and mirrored in a right-to-left layout: the back arrow and the chevrons
 * toward the inline start and end (UX §2.10, §7.7). Play, pause, skip, next episode, clocks and
 * stars keep their direction, because time and transport controls don't mirror.
 */
export const MIRRORED_ICONS: ReadonlySet<IconName> = new Set<IconName>([
  'back',
  'chevron-start',
  'chevron-end',
]);

/** On by what they say: a favourite, a ticked box (UX §2.10). */
export const ALWAYS_LIT_ICONS: ReadonlySet<IconName> = new Set<IconName>([
  'star-filled',
  'tick-box-on',
]);
