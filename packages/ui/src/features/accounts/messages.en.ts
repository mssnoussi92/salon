// The Accounts manager's words in English (US-06; 05 §4.4, §4.14.1, §4.15.2, §4.16, §7.6). A
// nickname inside a sentence comes in as an isolate (UI-03 `isolate`), so an Arabic one keeps the
// quotes and the full stop where they belong.
export const accountsEn = {
  'accounts.title': 'Accounts',
  'accounts.back': 'Back',
  /** 05 §4.4: "Top action: Add account". */
  'accounts.add': 'Add account',
  /** US-05b: Accounts' top action with the companion, after Add account (05 §4.4). */
  'accounts.send': 'Send to TV',
  'accounts.intro':
    'Choose one to use it, replace its details, see its status, rename it or delete it.',
  /** TV: OK on a row opens its menu (05 §4.4 TV wireframe's line under the list). */
  'accounts.intro.tv':
    'Press OK on one to use it, replace its details, see its status, rename it or delete it.',
  /** The list's accessible name (05 §7.3). */
  'accounts.list': 'Saved accounts',
  /** The browser keeps no data for Salon (03 §6.4): the account lives for the page's life. */
  'accounts.page': import.meta.env.SALON_ANDROID
    ? 'This device isn’t letting Salon save anything, so this account lasts until Salon is closed.'
    : 'This browser isn’t letting Salon save anything, so this account lasts until the page is reloaded.',
  /** 05 §4.15.2: why, then what to do. */
  'accounts.empty': 'No account is saved on this device.',
  'accounts.empty.secondary': 'Add one to start watching.',

  /** The status chip after a check the provider refused (05 §4.14.2 "Login refused"). */
  'accounts.status.refused': 'Login refused',
  /** This device no longer has the account's login, or can't read it (AND-03b); then what to do. */
  'accounts.status.lost': 'Login lost',
  'accounts.lost.todo': 'Replace its details to use it again',
  /** The wall over an account in hand (UI-19a): its state, then when it ends. */
  'accounts.wall.never': (state: string) => `${state}, no expiry`,
  'accounts.wall.at': (state: string, date: string, time: string) =>
    `${state}, ends ${date}, ${time}`,
  'accounts.wall.in': (state: string, left: string) => `${state}, ends in ${left}`,
  'accounts.wall.ended': (state: string, date: string, time: string) =>
    `${state}, ended ${date}, ${time}`,
  'accounts.expiry.never': 'No expiry',
  /** More than 7 days left (05 §7.6 "Expiry line"): "Expires 8 Jan, 21:40". */
  'accounts.expiry.on': (date: string, time: string) => `Expires ${date}, ${time}`,
  /** After the Expired chip (05 §4.4 wireframes): "on 7 Dec, 09:12". */
  'accounts.expiry.ended': (date: string, time: string) => `on ${date}, ${time}`,
  /** The last check got no answer: the old values stay (05 §4.4). */
  'accounts.check.failed': 'Couldn’t check just now',
  'accounts.switching': 'Switching…',
  'accounts.deleting': 'Deleting…',

  /** The account menu (05 §4.4). */
  'accounts.menu.use': 'Use this account',
  /** US-08: the account form's replace mode (05 §4.4 "Replace details…"). */
  'accounts.menu.replace': 'Replace details…',
  /** US-50: the account's Status (S08). */
  'accounts.menu.status': 'Status',
  /** US-05b: with the companion, after Status (05 §4.4). */
  'accounts.menu.send': 'Send to TV',
  'accounts.menu.rename': 'Rename',
  'accounts.menu.delete': 'Delete',

  /**
   * An account's Status (S08; US-50 AC1, AC2; 05 §4.13 wireframe, §7.6): the rows, Check now and
   * its answer. The title names the account: "Backup · Status".
   */
  'accounts.status.title': (name: string) => `${name} · Status`,
  'accounts.status.title.plain': 'Account status',
  /** The rows' accessible name (05 §7.3). */
  'accounts.status.facts': 'What the provider says about this account',
  'accounts.status.status': 'Status',
  'accounts.status.trial': 'Trial',
  'accounts.status.expires': 'Expires',
  /** "Tue 8 Dec 2026, 21:40". */
  'accounts.status.at': (date: string, time: string) => `${date}, ${time}`,
  /** More than 7 days left (within 7 days, the header's countdown chip). */
  'accounts.status.expires.in': (left: string) => `in ${left}`,
  /** OD-10: what the account reports is a hint, not a limit (the check card's words). */
  'accounts.status.screens': 'Screens',
  'accounts.status.screens.value': (count: string) => `${count} at a time, as the account reports`,
  /** `active_cons`, only when the provider gives it, for information (OD-08, G0-13). */
  'accounts.status.screens.active': (count: string) => `The provider says ${count} in use now`,
  'accounts.status.formats': 'Formats',
  'accounts.status.created': 'Created',
  'accounts.status.time': 'Server time',
  /** "Europe/Paris · 21:40": the server's zone, and its time now. */
  'accounts.status.time.value': (zone: string, time: string) => `${zone} · ${time}`,
  'accounts.status.server': 'Server',
  'accounts.status.user': 'User',
  'accounts.status.checked': 'Last checked',
  'accounts.status.checked.now': 'Just now',
  /** Saved with Save anyway (US-04 AC4), and not checked since. */
  'accounts.status.checked.never': 'Not checked yet',
  /** 05 §4.13: "Check now works at most once every 30 s and says when it's available again." */
  'accounts.status.check.intro':
    'Ask the provider again what it says about this account. Salon asks at most once every 30 seconds.',
  'accounts.status.check': 'Check now',
  'accounts.status.checking': 'Checking the account…',
  /** "Available again in 24 s" (05 §4.13 wireframe). */
  'accounts.status.wait': (left: string) => `Available again in ${left}`,
  /** Check now answered (the rows show the answer): "Checked at 21:40." */
  'accounts.status.done': (time: string) => `Checked at ${time}.`,
  /** 05 §4.15.2: why, then the way out. */
  'accounts.status.missing': 'This account isn’t saved on this device any more.',
  'accounts.status.back': 'Back',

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
   * The account chooser (US-69; 05 §4.4), with two or more saved accounts: the first row and the
   * line under it, the mark of the view shown (read after "In use" or the row's name) and an
   * account that takes no part under All accounts.
   */
  'accounts.chooser.all': 'All accounts',
  /** Over them, on the TV and the laptop. */
  'accounts.chooser.show': 'Show',
  'accounts.chooser.all.line': 'Every saved account together',
  'accounts.chooser.shown': 'shown',
  'accounts.chooser.out': 'Left out of All accounts',

  /** The expiry line at the top of Home (US-09 AC4; 05 §4.5 item 4), named with two or more saved accounts. */
  'accounts.line.ends': (left: string) => `This account ends in ${left}`,
  'accounts.line.ends.named': (name: string, left: string) => `“${name}” ends in ${left}`,
  'accounts.line.ended': 'This account has expired',
  'accounts.line.ended.named': (name: string) => `“${name}” has expired`,

  /**
   * The sheet it opens (US-07 AC3; 05 §4.5, §4.14.2 "Expired"): its title, with the countdown in the
   * line's words, "5 h 12 min", then its rows.
   */
  'accounts.banner.expiring': (left: string) => `This account expires in ${left}.`,
  /** "Mon 7 Dec, 21:40" (05 §7.6). */
  'accounts.banner.expired': (when: string) => `This account expired on ${when}.`,
  /** The provider said Expired and gave no date. */
  'accounts.banner.expired.unknown': 'The provider says this account has expired.',
  /** Under All accounts (US-69 AC6; 05 §4.5): each names its account, on every screen size. */
  'accounts.banner.expiring.named': (name: string, left: string) => `“${name}” expires in ${left}.`,
  'accounts.banner.expired.named': (name: string) =>
    `“${name}” has expired. Its channels and films are left out until you replace its details.`,
  'accounts.banner.replace': 'Replace',
  'accounts.banner.switch': 'Switch account',
  /** Hides the line until the next start, or the 1 h mark. */
  'accounts.banner.later': 'Not now',

  /** An action that failed: the error table's words in a dialog, closed with this. */
  'accounts.error.ok': 'OK',

  /** Toasts (05 §4.14.1): confirmations only. */
  'accounts.toast.using': (name: string) => `Now using “${name}”.`,
  'accounts.toast.all': 'Showing all accounts.',
  'accounts.toast.renamed': 'Account renamed.',
  'accounts.toast.deleted': (name: string) => `“${name}” deleted.`,
  'accounts.toast.deleted.using': (name: string, next: string) =>
    `“${name}” deleted. Now using “${next}”.`,
  'accounts.toast.cleared': 'Every account was removed from this device.',
};
