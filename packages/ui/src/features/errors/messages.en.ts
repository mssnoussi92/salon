// The error words in English (US-51a; 05 §4.14.2, the v0.1 strings; PRD US-51): each condition's
// title and sentence, each action's label, and what each operation couldn't do (UNKNOWN's title,
// 03 §6.1). A title or sentence is a function of the facts (`WordsFacts`); `plain` when it needs
// none. Never a bare "Error" or a code (US-51 AC1): codes go under Details.
import { plain, type WordsFacts } from './facts.ts';

const device = (f: WordsFacts): string => (f.tv ? 'TV' : 'device');

export const errorsEn = {
  'errors.login.refused': plain('Login refused'),
  'errors.login.refused.sentence': plain('The provider refused this username or password.'),
  'errors.account.expired': plain('Account expired'),
  'errors.account.expired.sentence': (f: WordsFacts): string =>
    f.expired === undefined
      ? 'The provider says this account has expired.'
      : `This account expired on ${f.expired}.`,
  'errors.account.disabled': plain('Account disabled'),
  'errors.account.disabled.sentence': plain('The provider has disabled this account.'),
  'errors.account.busy': plain('Account in use'),
  /**
   * OD-10 (amended): the provider refused one more stream. The number the account reports is a
   * hint (some providers report 1 and accept 2), so it is told as what the account reports, never
   * as the limit.
   */
  'errors.account.busy.sentence': (f: WordsFacts): string =>
    'Your provider won’t accept another screen on this account right now.' +
    (f.streams === undefined
      ? ''
      : ` The account reports ${String(f.streams)} ${f.streams === 1 ? 'screen' : 'screens'} at a time.`) +
    ' Stop watching on another device, then try again.',
  'errors.provider.unreachable': plain('Can’t reach the provider'),
  /** 05 §4.14.2: a category's own words ("Category failed to load") in place of a list. */
  'errors.provider.unreachable.sentence': (f: WordsFacts): string =>
    f.place === 'area'
      ? 'The provider didn’t answer in time.'
      : 'Check this device’s internet connection, or try again in a few minutes.',
  'errors.provider.down': plain('The provider is having problems'),
  'errors.provider.down.sentence': (f: WordsFacts): string =>
    f.status === undefined
      ? 'Their server answered with an error. This isn’t a problem with this device.'
      : `Their server answered with an error (${f.status}). This isn’t a problem with this device.`,
  'errors.device.offline': plain('This device is offline'),
  'errors.device.offline.sentence': (f: WordsFacts): string =>
    f.place === 'check'
      ? 'Reconnect to the internet, then try again.'
      : 'Reconnect to the internet. You can still browse what was already loaded.',
  'errors.not.xtream': plain('This address doesn’t look right'),
  'errors.not.xtream.sentence': plain(
    'It doesn’t answer like an Xtream server. Check the address: it usually looks like http://provider.example:8080.',
  ),
  'errors.format.unsupported': plain('Can’t play this format here'),
  'errors.format.unsupported.sentence': (f: WordsFacts): string =>
    f.format === undefined
      ? `This ${device(f)} can’t play this video in Salon.`
      : `This video is ${f.format}, which this ${device(f)} can’t play.`,
  /**
   * The sound plays, the picture doesn't (CHORE-CARDS-18): never "This video is MP4", which isn't why.
   * No codec is named: the player knows the container alone.
   */
  'errors.no.picture': plain('Sound, but no picture'),
  'errors.no.picture.sentence': (f: WordsFacts): string =>
    `This ${device(f)} plays the sound of this video, but can’t show its picture in Salon.`,
  'errors.title.removed': plain('No longer available'),
  /** A channel the provider took away says so (US-51b): "title" reads as a film's. */
  'errors.title.removed.sentence': (f: WordsFacts): string =>
    f.live ? 'The provider has removed this channel.' : 'The provider has removed this title.',
  'errors.stream.failed': plain('This video isn’t playing'),
  'errors.stream.failed.sentence': plain(
    'The stream didn’t start. It may be down at the provider.',
  ),
  /** BUG-SEEK-1: after its first frame, recovery's 3 tries failed. */
  'errors.stream.stopped': plain('This video stopped'),
  'errors.stream.stopped.sentence': plain(
    'The connection to the provider was lost. We tried 3 times. Try again to go on from where you were.',
  ),
  'errors.channel.failed': plain('This channel isn’t playing'),
  'errors.channel.failed.sentence': plain(
    'It didn’t start. The channel may be down at the provider.',
  ),
  'errors.channel.stopped': plain('This channel isn’t playing'),
  'errors.channel.stopped.sentence': plain(
    'We tried 3 times. The channel may be down at the provider.',
  ),
  /** The byte guard (US-26 AC5; ADR-0004 §7). The TV's words, and every other device's. */
  'errors.category.toolarge': (f: WordsFacts): string =>
    `This category is too big to open on this ${device(f)}`,
  'errors.category.toolarge.sentence': (f: WordsFacts): string => {
    const what = f.live ? 'channels' : 'titles';
    return f.tv
      ? `It has more ${what} than this TV can load safely. It opens on the phone and the laptop.`
      : `It has more ${what} than this device can load safely.`;
  },
  'errors.companion.unavailable': plain('Search is limited right now'),
  'errors.companion.unavailable.sentence': plain('Only categories you’ve opened are searched.'),
  'errors.code.expired': plain('This code has expired'),
  'errors.code.expired.sentence': plain('Codes last 10 minutes.'),
  'errors.code.limited': plain('Too many wrong codes'),
  'errors.code.limited.sentence': plain('Wait a minute, then get a new code.'),
  'errors.storage.full': plain('This device is out of space'),
  'errors.storage.full.sentence': (f: WordsFacts): string =>
    f.place === 'check'
      ? import.meta.env.SALON_ANDROID
        ? 'Salon couldn’t save your account. Free some space on this device, then try again.'
        : 'Salon couldn’t save your account. Free some space in this browser, then try again.'
      : import.meta.env.SALON_ANDROID
        ? 'Salon couldn’t save this. Free some space on this device, then try again.'
        : 'Salon couldn’t save this. Free some space in this browser, then try again.',
  'errors.storage.lost': plain('Salon’s saved data is gone'),
  'errors.storage.lost.sentence': plain(
    import.meta.env.SALON_ANDROID
      ? 'This device deleted what Salon had saved. Check your account again to add it back.'
      : 'This browser deleted what Salon had saved. Check your account again to add it back.',
  ),
  'errors.data.partial': plain('Some of this didn’t load'),
  'errors.data.partial.sentence': plain('The provider sent some items Salon couldn’t read.'),
  'errors.unknown.sentence': (f: WordsFacts): string =>
    f.place === 'play'
      ? 'Try again. If it keeps happening, go back and open it again.'
      : import.meta.env.SALON_ANDROID
        ? 'Try again. If it keeps happening, close Salon and open it again.'
        : 'Try again. If it keeps happening, reload the page.',

  'errors.action.retry': 'Try again',
  /** A format failure's Try again (US-28 AC4), as the film page says it. */
  'errors.action.try.here': 'Try here anyway',
  'errors.action.back': 'Back',
  'errors.action.replace': 'Replace details',
  'errors.action.switch': 'Switch account',
  'errors.action.check': 'Check account',
  'errors.action.edit.address': 'Edit address',
  'errors.action.edit.details': 'Edit details',
  'errors.action.save.anyway': 'Save anyway',
  'errors.action.next.channel': 'Next channel',
  'errors.action.open.external': 'Open in another app',
  'errors.action.clear.cache': 'Clear cache',
  'errors.action.reload': import.meta.env.SALON_ANDROID ? 'Start Salon again' : 'Reload',
  'errors.action.new.code': 'Get a new code',
  'errors.action.receive': 'Receive from phone',

  /** UNKNOWN names what the app was doing (03 §6.1, M9). */
  'errors.op.start': 'Salon couldn’t start',
  'errors.op.check.account': 'Couldn’t check the account',
  'errors.op.save.account': 'Couldn’t save the account',
  'errors.op.replace.account': 'Couldn’t replace the account’s details',
  'errors.op.switch.account': 'Couldn’t switch accounts',
  'errors.op.rename.account': 'Couldn’t rename the account',
  'errors.op.remove.account': 'Couldn’t remove the account',
  'errors.op.remove.all.accounts': 'Couldn’t remove the accounts',
  'errors.op.load.categories': 'Couldn’t load the categories',
  'errors.op.load.category': 'Couldn’t open this category',
  'errors.op.load.detail': 'Couldn’t load the details',
  'errors.op.load.epg': 'Couldn’t load the programme guide',
  'errors.op.play': 'Couldn’t play this',
  'errors.op.open.external': 'Couldn’t open it in another app',
  'errors.op.load.library': 'Couldn’t load your favourites and progress',
  'errors.op.save.library': 'Couldn’t save your change',
  'errors.op.clear.progress': 'Couldn’t clear the watch progress',
  'errors.op.save.settings': 'Couldn’t save the setting',
  'errors.op.clear.cache': 'Couldn’t clear the cache',
  'errors.op.reset.app': 'Couldn’t reset the app',
  'errors.op.probe.companion': 'Couldn’t reach the home server’s helper',
  'errors.op.search': 'Couldn’t search',
  'errors.op.send.handoff': 'Couldn’t send the account',
  'errors.op.receive.handoff': 'Couldn’t receive the account',
  'errors.op.export': 'Couldn’t export',
  'errors.op.import': 'Couldn’t import',
};
