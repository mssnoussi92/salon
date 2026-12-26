// The film detail page's words in English (US-27; 05 §4.8, §4.14.2, §4.15), and what the series
// page and Home share with it: the Favourite switch (US-39), Start over, ⋯ More and "Remove from
// Continue watching" (US-40). The failure sentences for each error code are the browse screen's
// (`browse.failed.*`), the same conditions.
export const movieEn = {
  /** The page's first line (05 §4.8, §5.2: "‹ Back" at the top start). */
  'movie.back': 'Back',
  /** The first action (05 §4.8 action row). */
  'movie.play': 'Play',
  /** The first action with a resume point (05 §4.8: "Resume from 42:10", US-40 AC2). */
  'movie.resume': (at: string) => `Resume from ${at}`,
  /** The same on the TV's key (05 §4.8), whose accessible name is the line above. */
  'movie.resume.short': 'Resume',
  /** The TV's key after ☆ Favourite, for a film that has been begun (05 §4.8). */
  'movie.fromstart': 'From the start',
  /** The TV's last key (05 §4.8, §4.9), and its sheet. */
  'movie.more.key': 'More',
  /** Beside the thread (05 §2.15, §4.8). */
  'movie.left.ends': (left: string, end: string) => `${left} left, ends at ${end}`,
  /** The rating in the wall's line of facts (05 §3.6: "2019, 1 h 48, drama, rated 7.4"). */
  'movie.rated': (value: string) => `rated ${value}`,
  /** The row of the list one came from (05 §4.8). */
  'movie.category': 'In the same category',
  /** The sheet with everything the provider says (05 §4.8): its name in More, and its headings. */
  'movie.about': 'About this film',
  'movie.about.genre': 'Genre',
  'movie.about.languages': 'Languages',
  'movie.about.version': 'Version',
  'movie.about.account': 'Account',
  /**
   * The first action when the route says it won't play here (05 §4.8, US-28 AC1): it still plays
   * in the app (AC4), from the resume point when there is one.
   */
  'movie.try': 'Try here anyway',
  /**
   * The playability badge (US-28; 05 §2.3 "MKV · Plays in VLC"), after the format it names: the
   * container, or the codec (AC2). The element may doubt the format; a codec rule; the table says
   * this device can't; a format failure here before (AC3); another app the device offers (AC1).
   */
  'movie.badge.maybe': 'May not play on this device',
  'movie.badge.sound': 'Likely no sound',
  'movie.badge.sound.codec': (codec: string) => `Likely no sound: ${codec}`,
  'movie.badge.unsupported': 'Doesn’t play on this device',
  'movie.badge.failed': 'Didn’t play on this device',
  'movie.badge.vlc': 'Plays in VLC',
  'movie.badge.app': 'Plays in another app',
  /** After ☆ Favourite with a resume point (05 §4.8: "↺ Start over"); the series page's too. */
  'movie.startover': 'Start over',
  /** Under the action row (05 §4.8: "42 min of 1 h 52 min"), from the duration format. */
  'movie.progress': (at: string, of: string) => `${at} of ${of}`,
  /** ⋯ in the action row and on a phone's Continue watching card: its name (05 §4.8 `[ ⋯ ]`). */
  'movie.actions': 'More actions',
  /** ⋯ More's entry (05 §4.5, §4.8; US-40 AC4), and its toasts. */
  'movie.continue.remove': 'Remove from Continue watching',
  'movie.continue.removed': 'Removed from Continue watching',
  'movie.continue.failed': 'Couldn’t remove it. Try again.',
  /**
   * ☆ Favourite in the action row of the film and series pages (US-39 AC1; 05 §4.8, §4.9): the
   * same word on and off, the star and `aria-pressed` saying which (05 §7.3 "Favourite, on").
   */
  'movie.favourite': 'Favourite',
  /** The toasts after a press (05 §4.14.1: "Added to Favourites"). */
  'movie.favourite.added': 'Added to Favourites',
  'movie.favourite.removed': 'Removed from Favourites',
  'movie.favourite.failed': 'Couldn’t save your favourite. Try again.',
  /** The meta line's rating (05 §4.8: "★ 7.2"), and what a screen reader hears instead. */
  'movie.rating': (value: string) => `★ ${value}`,
  'movie.rating.name': (value: string) => `Rated ${value} out of 10`,
  /** The credits under the plot (05 §4.8). */
  'movie.director': 'Director',
  'movie.cast': 'Cast',
  /** US-27 AC4: the provider's raw name, in small text, when it differs from the clean title. */
  'movie.raw.name': 'Name at the provider',
  /** The plot cut after its lines (05 §4.8: 4 on TV): More opens it in full. */
  'movie.more': 'More',
  'movie.close': 'Close',
  /** 05 §4.15.1: under the skeleton, after 500 ms. */
  'movie.loading': 'Loading the details…',
  /** 05 §4.14.1: the details didn't load, a panel in place of the plot. */
  'movie.failed': 'Couldn’t load the details',
  /** The page has nothing to show at all (opened from Home or a reload, and the details failed). */
  'movie.failed.page': 'Couldn’t load this film',
  'movie.retry': 'Try again',
  /** 05 §4.14.2 "Title removed": the provider knows no such film. */
  'movie.removed': 'No longer available',
  'movie.removed.sentence': 'The provider has removed this title.',
};
