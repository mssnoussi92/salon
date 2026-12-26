// The player's words in English (US-42; 05 §4.11, §7.3). A failure's words are the app's error
// table's (US-51a, ../errors).
import { isolate } from '../../i18n/bidi.ts';

export const playerEn = {
  /** The state chip (05 §4.11.6, §8.2 StatusChip). */
  'player.starting': 'Starting…',
  'player.reconnecting': (attempt: string, of: string) => `Reconnecting… (${attempt} of ${of})`,
  /**
   * A refused start waits 3 s and tries once more (US-51b; 03 §6.1 ACCOUNT_BUSY). OD-10: the
   * provider refused another screen; another device is the likely reason, never a certainty.
   */
  'player.busy.retry': 'This account may be in use on another device. Trying again…',
  /** A muted start (US-20b): the browser refuses sound until a gesture; each device names its own. */
  'player.sound.tv': 'Press OK for sound',
  'player.sound.desktop': 'Press Enter or click for sound',
  'player.sound.touch': 'Tap for sound',
  /**
   * A menu or a sheet pressed before its part has loaded (CHORE-SIZE-18): the chip, the toast. The
   * toast is also that of a category's choices on touch (shell/touch/title-line.tsx).
   */
  'player.sheets.loading': 'Loading…',
  'player.sheets.unloaded':
    'Part of Salon didn’t load. Check this device’s connection to the home server, then try again.',
  'player.live': 'Live',

  /** Icon-only buttons carry their names (05 §2.10, §7.3). */
  'player.close': 'Close player',
  'player.play': 'Play',
  'player.pause': 'Pause',
  'player.back10': 'Back 10 seconds',
  'player.forward10': 'Forward 10 seconds',
  /**
   * A double-tap on a side of the picture (US-42c; touch): "+20 s" on that side, the seconds of the
   * run so far, in the interface's digits.
   */
  'player.gesture.forward': (seconds: string) => `+${seconds}\u00a0s`,
  'player.gesture.back': (seconds: string) => `\u2212${seconds}\u00a0s`,
  'player.fullscreen': 'Full screen',
  'player.fullscreen.exit': 'Exit full screen',
  /** ⋯ More (US-45d; 05 §4.11.1): Open in another app, Copy stream link. */
  'player.more': 'More actions',
  /** ▲ ▼ on a live channel (US-20; 05 §4.11.4). */
  'player.channel.up': 'Channel up',
  'player.channel.down': 'Channel down',
  /**
   * The channel watched before this one (US-22; 05 §4.11.3 "Previous channel", §4.11.4 "◄ Previous"):
   * named apart from ▼, the previous channel in the list. Its accessible name names the channel.
   */
  'player.channel.last': 'Last channel',
  'player.channel.last.to': (name: string) => `Last channel: ${isolate(name)}`,
  /**
   * The live table on the phone, the Fold and the laptop (UI-18; 05 §4.11.4): the last channel's key
   * ("Back to" over the name), the short words of its keys, and the rocker.
   */
  'player.table.back': 'Back to',
  'player.table.back.to': (name: string) => `Back to ${isolate(name)}`,
  'player.table.list': 'List',
  'player.table.channel': 'Channel',
  'player.table.up': (channel: string) => `Channel up: ${isolate(channel)}`,
  'player.table.down': (channel: string) => `Channel down: ${isolate(channel)}`,
  'player.table.next': (title: string) => `Next, ${isolate(title)}`,
  /** The options sheet (J6): the favourite, the sources, the channel's evening. */
  'player.options.add': 'Add to Favourites',
  'player.options.remove': 'Remove from Favourites',
  'player.options.sources': 'Sources',
  'player.options.tonight': 'Tonight',
  'player.options.today': 'Today',
  /** The channel list over the video (US-21; 05 §4.11.3, §4.11.4): the List button, ✕, a tap beside it. */
  'player.guide.open': 'Channel list',
  'player.guide.close': 'Close the channel list',
  /** The list's title when it names no category. */
  'player.guide.channels': 'Channels',
  /** What the title does, for screen readers: "Sports · 124 channels, show the categories". */
  'player.guide.categories.show': 'Show the categories',
  'player.guide.categories': 'Categories',
  /** A channel opened without a list: the categories first, the channel panel empty beside them. */
  'player.guide.choose': 'Choose a category to see its channels.',
  /** The keys on TV (05 §4.11.3): "▲ ▼ browse · OK switch · ◄ categories · ► favourite · Back close". */
  'player.guide.key.ok': 'OK',
  'player.guide.key.back': 'Back',
  'player.guide.hint.browse': 'browse',
  'player.guide.hint.switch': 'switch',
  'player.guide.hint.categories': 'categories',
  'player.guide.hint.favourite': 'favourite',
  'player.guide.hint.close': 'close',
  'player.guide.hint.open': 'open',
  'player.guide.hint.channels': 'channels',
  /** The live banner's key hint on a device's first 10 zaps (TV, 05 §4.11.3): "▲ ▼ change channel · OK channel list". */
  'player.banner.hint.zap': 'change channel',
  'player.banner.hint.list': 'channel list',
  /** "◄ last channel" (US-22), when there is one to go back to. */
  'player.banner.hint.last': 'last channel',
  /** The picture's name: what a tap or OK on it does now. */
  'player.picture.show': 'Show the controls',
  'player.picture.hide': 'Hide the controls',
  'player.picture.sound': 'Turn the sound on',

  /** The seek bar (05 §7.3): its name, and "42 min of 1 h 52 min" read as its value. */
  'player.seek': 'Position',
  'player.seek.value': (position: string, duration: string) => `${position} of ${duration}`,

  'player.stopped': 'Playback stopped',
  'player.stopped.sentence': 'Nothing is playing now. The stream was let go for other devices.',
  'player.again': 'Play again',
  /** Next episode (US-36; 05 §4.11.1, §4.11.4): the button, and the panel's action. */
  'player.next': 'Next episode',
  /** The panel once an episode ended, naming the next one as 05 §4.11.2's card does. */
  'player.next.title': (code: string, title: string) =>
    title === '' ? `Next: ${code}` : `Next: ${code} · ${isolate(title)}`,
  /** The one that only another account has (CORE-20; 05 §4.11.2): offered, never started. */
  'player.next.elsewhere': (code: string, nickname: string) =>
    `Next: ${code}, on “${isolate(nickname)}”`,
  'player.ended.sentence': 'This episode has ended. The stream was let go for other devices.',
  /** A film, or the last episode, played to its end (CHORE-UI-9): its own words, not "stopped". */
  'player.ended.film': 'This film has ended',
  'player.ended.episode': 'This episode has ended',
  'player.ended.released': 'The stream was let go for other devices.',
  'player.back': 'Back',
  /** Previous and next film (US-70; 05 §4.11.8): the buttons' words, their names, the ends. */
  'player.film.previous': 'Previous',
  'player.film.next': 'Next',
  'player.film.previous.to': (title: string) => `Previous film: ${isolate(title)}`,
  /** The end card's line too (05 §4.11.2). */
  'player.film.next.to': (title: string) => `Next film: ${isolate(title)}`,
  'player.film.first': 'This is the first film in this category',
  'player.film.last': 'This is the last film in this category',
  /** The card at the end of a film (US-70 AC6) and of an episode (US-35 AC1; 05 §4.11.2). */
  'player.card.film': 'Play next film',
  'player.card.now': 'Play now',
  'player.card.cancel': 'Cancel',
  'player.card.starts': (seconds: string) => `Starts in ${seconds}\u00a0s`,
  /** "Still watching?" after 4 h of live TV with no input (US-47 AC2; 05 §4.11.2, §4.16). */
  'player.still.title': 'Still watching?',
  'player.still.sentence': (seconds: string) =>
    `Playback stops in ${seconds} s to free the account for other devices.`,
  'player.still.continue': 'Continue',
  'player.still.stop': 'Stop',

  /**
   * Other sources (US-65; 05 §4.11.7; ADR-0020 §3), with two or more saved accounts. Nicknames are
   * the user's words (US-10): each is isolated. The failure panel's line while the policy looks,
   * an offer, its label when it isn't a sure match, the way to the sheet, nothing found, a try
   * ("Switch automatically", or an offer chosen), and none played.
   */
  'player.sources.looking': 'Looking in your other accounts… Back to stop.',
  'player.sources.offer': (nickname: string) => `Play from “${isolate(nickname)}”`,
  'player.sources.label.year': 'Year unknown',
  'player.sources.label.language': 'Language not stated',
  'player.sources.label.version': 'Other language version',
  'player.sources.more': 'Other sources…',
  'player.sources.none': 'Not in your other accounts',
  /** CORE-21: the same would say too much: an account not searched whole, or a copy that isn't sure. */
  'player.sources.partly': "Not found. Some accounts couldn't be searched entirely.",
  'player.sources.unsure': 'Perhaps in another account: see Other sources',
  'player.sources.trying': (nickname: string) => `Trying “${isolate(nickname)}”…`,
  'player.sources.tried': (nicknames: string) => `Also tried: ${nicknames}`,
  /** The notice once a copy plays, 4 s, passive (05 §4.11.7). */
  'player.sources.notice': (nickname: string) => `Now playing from “${isolate(nickname)}”`,
  /** The same account's other version (CORE-20): an offer, a try by itself, the notice. */
  'player.sources.version': 'Play another version',
  /** In short, on an offer of a phone held sideways. */
  'player.sources.version.short': 'Another version',
  'player.sources.version.next': 'Another version takes over',
  'player.sources.version.now': 'Now playing another version',
  /** ⋯ More's entry and the sheet's title. */
  'player.sources.title': 'Other sources',
  /** The sheet: the source playing, or the one that failed (choosing it is Try again). */
  'player.sources.playing': 'Playing',
  'player.sources.retry': 'Try again',
  /** The sheet: an account's one word when it lists no copy, and "In use elsewhere". */
  'player.sources.word.looking': 'Looking…',
  'player.sources.word.notfound': 'Not found',
  'player.sources.word.partly': 'Not looked at entirely',
  'player.sources.word.toolarge': 'Too big for this device',
  'player.sources.word.noanswer': "Didn't answer",
  'player.sources.word.expired': 'Expired',
  'player.sources.word.disabled': 'Disabled',
  'player.sources.word.loginmissing': 'Login missing',
  'player.sources.busy': 'In use elsewhere',
  'player.sources.foot': 'Salon finds copies by their name. A copy may differ slightly.',
  /**
   * The table of a film and an episode on the phone, the Fold and the laptop (UI-18; 05 §4.11.1,
   * §4.11.4), and the Fold's second page.
   */
  'player.table.episode': (season: string, episode: string) =>
    `Season ${season}, episode ${episode}`,
  'player.table.film.previous': 'Previous film',
  'player.table.film.next': 'Next film',
  /** Both on the phone's line: their names say the film. */
  'player.table.film.previous.short': 'Previous',
  'player.table.film.next.short': 'Next',
  'player.table.category': 'In the same category',
  'player.table.season': (season: string) => `Season ${season}`,
  'player.table.specials': 'Specials',
  /** "S2 E5" (05 §4.11.2), as the card at an episode's end names the next one. */
  'player.next.code': (season: string, episode: string) => `S${season} E${episode}`,
  /**
   * Nothing plays (05 §4.14): what the wall says, with the name of what failed; then who takes over
   * from whom, who was tried, and where it goes on from.
   */
  'player.fail.live': (name: string) => `${isolate(name)} doesn’t answer`,
  'player.fail.film': (name: string) => `${isolate(name)} doesn’t start`,
  'player.fail.stopped': (name: string) => `${isolate(name)} stopped`,
  'player.fail.live.on': (name: string, nickname: string) =>
    `${isolate(name)} doesn’t answer on ${isolate(nickname)}`,
  'player.fail.film.on': (name: string, nickname: string) =>
    `${isolate(name)} doesn’t start on ${isolate(nickname)}`,
  'player.fail.first.on': (nickname: string) =>
    `The first one doesn’t start on ${isolate(nickname)}`,
  'player.fail.takes': (nickname: string) => `${isolate(nickname)} takes over`,
  'player.fail.tried': (nicknames: string) => `Salon tried ${nicknames}`,
  'player.fail.and': (first: string, last: string) => `${first} and ${last}`,
  'player.fail.kept': (time: string) => `Your place is kept, at ${time}`,
  /** Why an account tried doesn't play, on the thread. */
  'player.stop.starting': 'starting',
  'player.stop.silent': 'doesn’t answer',
  'player.stop.busy': 'in use on another screen',
  'player.stop.removed': 'not found there',
  'player.stop.expired': 'expired',
  'player.stop.disabled': 'disabled',
  'player.stop.refused': 'login refused',
  'player.stop.format': 'can’t play here',
  'player.sources.choose': 'Choose the source',
  'player.sources.unsure.choose': 'Perhaps in another account: see Choose the source',
};
