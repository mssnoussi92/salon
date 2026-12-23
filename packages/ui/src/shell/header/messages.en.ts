// The header's words in English (UI-07; 05 UX-5, §2.3, §4.4, §4.15.2, §7.6). The tabs are 05's
// section names; buttons and tabs never truncate.
export const headerEn = {
  /** The tabs (05 UX-5): "Home · Live TV · Movies · Series · Settings". */
  'header.tab.home': 'Home',
  'header.tab.live': 'Live TV',
  'header.tab.movies': 'Movies',
  'header.tab.series': 'Series',
  'header.tab.settings': 'Settings',
  /** The tab band's accessible name (05 §7.3). */
  'header.sections': 'Sections',

  /** Read before the expiry chip's countdown: "Expires in 23 h 41 min" (US-09 AC1). */
  'header.expiry.in': 'Expires in',
  /** The countdown's last minute, in the chip and after "expires in" (US-09; 05 §7.6). */
  'header.expiry.last': 'less than a minute',
  /** The same on the phone's strip and a narrow window's, which have no room for the words. */
  'header.expiry.last.short': '<\u00a01\u00a0min',
  'header.expired': 'Expired',

  /** The account chip's accessible name where it shows no words (the phone). */
  'header.account': (name: string) => `Account: ${name}`,
  /**
   * Two or more saved accounts: the chip names the view (US-69; 05 §4.4). The phone's is the short
   * one; its accessible name stays the long one.
   */
  'header.view.all': 'All accounts',
  'header.view.all.short': 'All',
  'header.view.showing': (view: string) => `Showing: ${view}`,
  /** Read before the countdown under All accounts: "“Backup” expires in 3 d 4 h" (US-69 AC6). */
  'header.expiry.of': (name: string) => `“${name}” expires in`,
  /**
   * On touch, after the view in the accounts button's name (05 §4.4), what its mark can't say: "All
   * accounts, “Backup” ends in 3 d 4 h"; the account's name only under All accounts.
   */
  'header.ends': (whose: string | null, left: string) =>
    `${whose === null ? '' : `“${whose}” `}ends in ${left}`,
  'header.ended': (whose: string | null) =>
    whose === null ? 'has expired' : `“${whose}” has expired`,
  /** The keys of the title's line on touch (05 §3.6). */
  'header.back': 'Back',
  'header.more': 'More options',
  /** The status chip (05 §2.3), in the account switcher's rows (US-07) and the Accounts manager's. */
  'header.status.active': 'Active',
  'header.status.expired': 'Expired',
  'header.status.banned': 'Banned',
  'header.status.disabled': 'Disabled',
  'header.status.unknown': 'Unknown',

  /** A tab whose screen isn't built yet (05 §4.15.2: why, then what to do, one action). */
  'header.soon.home': 'Home will be here soon.',
  'header.soon.live': 'Live TV will be here soon.',
  'header.soon.movies': 'Movies will be here soon.',
  'header.soon.series': 'Series will be here soon.',
  'header.soon.settings': 'Settings will be here soon.',
  'header.soon.more': 'This part of Salon is still being built. The other tabs work already.',
  'header.soon.action': 'Go to Home',
};
