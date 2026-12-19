// The Accounts manager's words in English (US-06; 05 §4.4, §4.14.1, §4.15.2, §4.16, §7.6). A
// nickname inside a sentence comes in as an isolate (UI-03 `isolate`), so an Arabic one keeps the
// quotes and the full stop where they belong.
export const accountsEn = {
  'accounts.title': 'Accounts',
  'accounts.back': 'Back',
  /** 05 §4.4: "Top action: Add account". */
  'accounts.add': 'Add account',
  'accounts.intro':
    'The accounts saved on this device. Choose one to use it, replace its details, rename it or delete it.',
  /** TV: OK on a row opens its menu (05 §4.4 TV wireframe's line under the list). */
  'accounts.intro.tv':
    'The accounts saved on this device. Press OK on one to use it, replace its details, rename it or delete it.',
  /** The list's accessible name (05 §7.3). */
  'accounts.list': 'Saved accounts',
  /** The browser keeps no data for Salon (03 §6.4): the account lives for the page's life. */
  'accounts.page':
    'This browser isn’t letting Salon save anything, so this account lasts until the page is reloaded.',
  /** 05 §4.15.2: why, then what to do. */
  'accounts.empty': 'No account is saved on this device.',
  'accounts.empty.secondary': 'Add one to start watching.',

  /** The status chip after a check the provider refused (05 §4.14.2 "Login refused"). */
  'accounts.status.refused': 'Login refused',
  'accounts.expiry.never': 'No expiry',
  /** More than 7 days left (05 §7.6 "Expiry line"): "Expires 8 Jan, 21:40". */
  'accounts.expiry.on': (date: string, time: string) => `Expires ${date}, ${time}`,
  /** After the Expired chip (05 §4.4 wireframes): "on 7 Dec, 09:12". */
  'accounts.expiry.ended': (date: string, time: string) => `on ${date}, ${time}`,
  /** The last check got no answer: the old values stay (05 §4.4). */
  'accounts.check.failed': 'Couldn’t check just now',
  'accounts.switching': 'Switching…',
  'accounts.deleting': 'Deleting…',

  /** The account menu (05 §4.4); Status comes with US-50. */
  'accounts.menu.use': 'Use this account',
  /** US-08: the account form's replace mode (05 §4.4 "Replace details…"). */
  'accounts.menu.replace': 'Replace details…',
  'accounts.menu.rename': 'Rename',
  'accounts.menu.delete': 'Delete',

  'accounts.rename.title': 'Rename account',
  'accounts.rename.field': 'Nickname',
  'accounts.rename.hint': 'The name Salon shows for this account.',
  'accounts.rename.missing': 'Give the account a nickname.',
  'accounts.rename.cancel': 'Cancel',
  'accounts.rename.save': 'Save',

  /** 05 §4.16 "Delete account", Cancel focused. */
  'accounts.delete.title': (name: string) => `Delete “${name}” from this device?`,
  'accounts.delete.sentence': 'Favourites and progress for its server are kept.',
  'accounts.delete.active': (next: string) => `You’re using it now: Salon switches to “${next}”.`,
  'accounts.delete.last':
    'It’s the last account on this device: Salon goes back to the welcome screen.',
  'accounts.delete.cancel': 'Cancel',
  'accounts.delete.confirm': 'Delete',

  /**
   * Remove all accounts (US-10; 05 §4.12 "Remove all accounts from this device", SET-04): at the
   * foot of the list, then its confirmation (US-53 AC1: it says what will be lost), Cancel focused.
   */
  'accounts.clear': 'Remove all accounts from this device',
  'accounts.clear.title': 'Remove all accounts from this device?',
  'accounts.clear.lost':
    'Every saved login goes, with the lists Salon kept for each account. Salon then goes back to the welcome screen.',
  'accounts.clear.kept':
    'Favourites and progress are kept for their servers: they come back when you add an account on the same server.',
  'accounts.clear.cancel': 'Cancel',
  'accounts.clear.confirm': 'Remove all',

  /** The account switcher's last entry (S06, 05 §4.4): the Accounts manager. */
  'accounts.switcher.manage': 'Manage accounts…',

  /**
   * The expiry banner at the top of Home (US-09 AC4, US-07 AC3; 05 §4.5 wireframes, §4.14.2
   * "Expired"): the countdown in the header chip's words, "5 h 12 min"; the phone's is shorter.
   */
  'accounts.banner.expiring': (left: string) => `This account expires in ${left}.`,
  'accounts.banner.expiring.short': (left: string) => `Expires in ${left}.`,
  /** "Mon 7 Dec, 21:40" (05 §7.6). */
  'accounts.banner.expired': (when: string) => `This account expired on ${when}.`,
  /** The provider said Expired and gave no date. */
  'accounts.banner.expired.unknown': 'The provider says this account has expired.',
  'accounts.banner.replace': 'Replace',
  'accounts.banner.switch': 'Switch account',
  /** The phone's (05 §4.5 phone wireframe: "[ Replace ] [ Switch ]"). */
  'accounts.banner.switch.short': 'Switch',

  /** An action that failed: the error table's words in a dialog, closed with this. */
  'accounts.error.ok': 'OK',

  /** Toasts (05 §4.14.1): confirmations only. */
  'accounts.toast.using': (name: string) => `Now using “${name}”.`,
  'accounts.toast.renamed': 'Account renamed.',
  'accounts.toast.deleted': (name: string) => `“${name}” deleted.`,
  'accounts.toast.deleted.using': (name: string, next: string) =>
    `“${name}” deleted. Now using “${next}”.`,
  'accounts.toast.cleared': 'Every account was removed from this device.',
};
