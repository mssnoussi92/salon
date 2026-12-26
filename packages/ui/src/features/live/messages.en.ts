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
  /** The same of several accounts. */
  'live.none.all': 'There are no live TV channels here.',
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
  /** The row menu's list, in the order the sources play. */
  'live.sources.title': (n: number) => plural('en', n, { one: 'Source', other: 'Sources' }),
  'live.sources.first': '(plays first)',
  /** Over the sources of a favourite (US-72): `title` is "Source" or "Sources". */
  'live.sources.looking': (title: string) => `${title} · looking in your other accounts…`,
  'live.sources.alone': (title: string) => `${title} · not found in your other accounts`,
  /** The list's foot: other accounts still being read, then each account left out. */
  'live.awaiting': 'Loading the other accounts…',
  'live.awaiting.late': (nicknames: string) => `Still waiting for: ${nicknames}`,
  'live.left.out': (nickname: string) => `“${isolate(nickname)}” didn’t answer.`,
  'live.left.out.large': (nickname: string) =>
    `“${isolate(nickname)}”: this category is too big for this device.`,
  /** Under All accounts, one account's screen, or the account a failure is about. */
  'live.from': (nickname: string) => `From “${isolate(nickname)}”`,

  /**
   * Salon's own categories (US-72; ADR-0024 §1, §2): a language and a theme, "Arabic · Sport"; an Arab
   * country is a row under its entry. The last row leads to the providers' list, whose first leads back.
   */
  'live.salon.languages': 'Languages',
  'live.salon.group.ar': 'Arabic',
  'live.salon.group.fr': 'French',
  'live.salon.group.en': 'English',
  'live.salon.group.sub': 'Subtitled',
  'live.salon.group.unsaid': 'Language not said',
  /** In the rail, which cuts a long name at its end. */
  'live.salon.group.unsaid.short': 'No language',
  'live.salon.group.other': 'Other languages',
  'live.salon.theme.general': 'General',
  'live.salon.theme.news': 'News',
  'live.salon.theme.sport': 'Sport',
  'live.salon.theme.cinema': 'Films and series',
  'live.salon.theme.kids': 'Children',
  'live.salon.theme.documentary': 'Documentaries',
  'live.salon.theme.music': 'Music',
  'live.salon.theme.religion': 'Religion',
  'live.salon.theme.events': 'Events',
  'live.salon.theme.other': 'Others',
  'live.salon.theme.adult': 'Adult',
  'live.salon.country.ae': 'United Arab Emirates',
  'live.salon.country.bh': 'Bahrain',
  'live.salon.country.dz': 'Algeria',
  'live.salon.country.eg': 'Egypt',
  'live.salon.country.iq': 'Iraq',
  'live.salon.country.jo': 'Jordan',
  'live.salon.country.kw': 'Kuwait',
  'live.salon.country.lb': 'Lebanon',
  'live.salon.country.ly': 'Libya',
  'live.salon.country.ma': 'Morocco',
  'live.salon.country.mr': 'Mauritania',
  'live.salon.country.om': 'Oman',
  'live.salon.country.ps': 'Palestine',
  'live.salon.country.qa': 'Qatar',
  'live.salon.country.sa': 'Saudi Arabia',
  'live.salon.country.sd': 'Sudan',
  'live.salon.country.sy': 'Syria',
  'live.salon.country.tn': 'Tunisia',
  'live.salon.country.ye': 'Yemen',
  'live.salon.country.gulf': 'Gulf',
  /** A rail that is silent: two lists to choose from. */
  'live.late': 'No answer yet. Salon keeps asking.',
  'live.late.again': 'Try again',
  'live.salon.lists.all': (count: string) => `Show all (${count})`,
  'live.salon.to.provider': 'Provider’s categories',
  'live.salon.to.salon': 'Salon’s categories',
  /** The TV's wall, with the remote on either of the two rows: they open on OK alone. */
  'live.salon.way': 'Press OK to open them',
  /** Hide on one of them (AC12): what stays, and where it comes back. */
  'live.salon.hidden': (name: string) =>
    `${isolate(name)} is off the list. Its channels stay in the search and in the provider’s categories. Settings → Content brings it back.`,
  /** The device kept nothing. The entry may be away until the next opening. */
  'live.salon.hidden.unsaved': (name: string) =>
    `This device couldn’t save the choice: ${isolate(name)} will be back when Live TV opens again.`,
  /** Under the list: how much of the entry is read, and the count until all of it is. */
  'live.salon.read': (read: string, lists: string) => `Lists read: ${read} of ${lists}`,
  'live.salon.over': (channels: string) =>
    `${channels} channels are here. The others are in the provider’s categories.`,
  'live.salon.count.more': (count: string) => `${count} and more`,
  /** The accounts it is without: those that failed, a list too big, and those still to come. */
  'live.salon.names.more': (names: string, n: number) =>
    `${names} ${plural('en', n, { one: 'and # other', other: 'and # others' })}`,
  'live.salon.out': (names: string) => `No answer from: ${names}.`,
  'live.salon.out.large': (names: string) => `Too big for this device, a list from: ${names}.`,
  'live.salon.waiting': (names: string) => `Not all here yet: ${names}.`,

  /** The position pill (05 §7.6): numbers grouped by the interface language. */
  'live.position': (position: string, total: string) => `${position} of ${total}`,

  /** The live banner's now/next and the time left (the player's; US-23b). */
  'live.now': 'Now',
  'live.next': 'Next',
  'live.span': (from: string, to: string) => `${from}–${to}`,
  'live.left': (time: string) => `${time} left`,
  /** The TV (UI-21; 05 §3.2, §4.6): a row's end, and the wall's line under what is on. */
  'live.ends': (time: string) => `ends ${time}`,
  /** The same at the end of a row of the page (05 §2.15, §2.16). */
  'live.ends.at': (time: string) => `ends at ${time}`,
  'live.wall': (channel: string, time: string) => `${channel}, ends at ${time}.`,
  'live.wall.next': (title: string) => `Next, ${title}`,

  /** Favourites (US-25; 05 §4.6): the first category while it has channels. */
  'live.favourites': 'Favourites',
  /** The toasts after the star (05 §8.2 Toast: "Added to Favourites"). */
  'live.favourite.added': 'Channel added to Favourites',
  'live.favourite.removed': 'Channel removed from Favourites',
  'live.favourite.unsaved': 'Couldn’t save your favourite. Try again.',
  /** A channel's sheet (05 §4.6), and the laptop's ⋯ that opens it. */
  /** First in the sheet opened from Home's evening (05 §2.17). */
  'live.sheet.watch': 'Watch the channel now',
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
