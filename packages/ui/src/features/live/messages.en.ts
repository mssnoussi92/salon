// Live TV's words in English (US-19; 05 §4.6, §4.14.2, §4.15).
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';

export const liveEn = {
  /** The rail's and the sheet's accessible name (05 §7.3). */
  'live.categories': 'Channel categories',
  /** The toolbar's count after the category's name: "Sports · 124 channels" (05 §4.6). */
  'live.count': (n: number) => plural('en', n, { one: '# channel', other: '# channels' }),
  /** The provider lists no live category at all. */
  'live.none': 'This provider has no live TV channels.',
  /** The category list didn't load: the panel in place of the screen (05 §4.14.1). */
  'live.failed.categories': 'Couldn’t load the channel categories',

  /** A narrow window's category button (05 §4.6: "Favourites ▾" opens the category sheet). */
  'live.category': 'Category',
  /** The key at the chips' end, and the one of a phone held sideways: the whole list (05 §4.6). */
  'live.category.all': 'All the categories',
  /** The sheet's filter field (05 §4.6: "providers can have hundreds of categories"). */
  'live.filter': 'Find a category',
  'live.filter.none': (text: string) => `No category matches “${isolate(text)}”.`,

  /**
   * Live TV across the accounts (US-67; 05 §4.6): after the count, how many accounts the channels
   * come from; short beside the phone's Category ▾, where the long one is the accessible name.
   */
  'live.accounts': (n: number) => plural('en', n, { one: '# account', other: '# accounts' }),
  'live.accounts.short': (n: number) => plural('en', n, { one: '# acc.', other: '# acc.' }),
  /** A row two accounts or more have; `names`: the accounts after the one that plays. */
  'live.sources': (n: number) => plural('en', n, { one: '# source', other: '# sources' }),
  'live.sources.also': (names: string) => `, also on ${names}`,
  /** The information column's and the row menu's list, in the order the sources play. */
  'live.sources.title': (n: number) => plural('en', n, { one: 'Source', other: 'Sources' }),
  'live.sources.first': '(plays first)',
  /** The list's foot: other accounts still being read, then each account left out. */
  'live.awaiting': 'Loading the other accounts…',
  'live.left.out': (nickname: string) => `“${isolate(nickname)}” didn’t answer.`,
  'live.left.out.large': (nickname: string) =>
    `“${isolate(nickname)}”: this category is too big for this device.`,
  /** Under All accounts, one account's screen, or the account a failure is about. */
  'live.from': (nickname: string) => `From “${isolate(nickname)}”`,

  /** The position pill (05 §7.6): numbers grouped by the interface language. */
  'live.position': (position: string, total: string) => `${position} of ${total}`,

  /** The information column (05 §4.6): now/next, the time left, how to start it. */
  'live.now': 'Now',
  'live.next': 'Next',
  'live.span': (from: string, to: string) => `${from}–${to}`,
  'live.left': (time: string) => `${time} left`,
  'live.watch': 'Press OK to watch',
  /** The TV (UI-21; 05 §3.2, §4.6): a row's end, and the wall's line under what is on. */
  'live.ends': (time: string) => `ends ${time}`,
  /** The same at the end of a row of the page (05 §2.15, §2.16). */
  'live.ends.at': (time: string) => `ends at ${time}`,
  'live.wall': (channel: string, time: string) => `${channel}, ends at ${time}.`,
  'live.wall.next': (title: string) => `Next, ${title}`,

  /** Favourites (US-25; 05 §4.6): the first category while it has channels. */
  'live.favourites': 'Favourites',
  /** The information column's favourite state (05 §4.6: "★ In Favourites"). */
  'live.favourite.in': 'In Favourites',
  /** The information column while the star has the focus: what OK does there. */
  'live.favourite.ok.add': 'Press OK to add to Favourites',
  'live.favourite.ok.remove': 'Press OK to remove from Favourites',
  /** The toasts after the star (05 §8.2 Toast: "Added to Favourites"). */
  'live.favourite.added': 'Channel added to Favourites',
  'live.favourite.removed': 'Channel removed from Favourites',
  'live.favourite.unsaved': 'Couldn’t save your favourite. Try again.',
  /** A channel's sheet (05 §4.6), and the laptop's ⋯ that opens it. */
  'live.sheet.add': 'Add to Favourites',
  'live.sheet.remove': 'Remove from Favourites',
  'live.sheet.open': (channel: string) => `Options for ${isolate(channel)}`,
  /** Over its evening: from 18:00, and before (05 §2.17); then a programme's two hours. */
  'live.sheet.tonight': 'Tonight',
  'live.sheet.today': 'Today',
  'live.sheet.span': (from: string, to: string) => `${from} – ${to}`,

  /** 05 §4.15.1: after 500 ms, and after 8 s. */
  'live.loading': (name: string) => `Loading ${isolate(name)}…`,
  'live.loading.categories': 'Loading the categories…',
  'live.slow': 'The provider is slow to answer.',
  'live.cancel': 'Cancel',

  /** 05 §4.15.2. */
  'live.empty': 'This category is empty at the provider.',
  'live.hidden': 'No categories are shown here. Choose them in Content languages.',
  'live.hidden.action': 'Content languages',

  /** 05 §4.14.2: "Category failed to load", the title of the error table's words (US-51a). */
  'live.failed': (name: string) => `Couldn’t load ${isolate(name)}`,
  'live.failed.cancelled': 'Loading was stopped.',
  'live.retry': 'Try again',
};
