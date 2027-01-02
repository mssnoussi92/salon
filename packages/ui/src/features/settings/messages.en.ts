// Settings' words in English (UI-08; 05 §4.12, §4.12.3, §4.16, §7.6; PRD US-54, L6).
import { plural } from '../../i18n/plural.ts';

export const settingsEn = {
  'settings.title': 'Settings',
  'settings.back': 'Back',
  /** The section list's accessible name (05 §7.3). */
  'settings.sections': 'Settings sections',

  /** The sections, in 05 §4.12's order. */
  'settings.section.accounts': 'Accounts',
  'settings.section.playback': 'Playback',
  'settings.section.content': 'Content',
  'settings.section.display': 'Display',
  'settings.section.data': 'Data and privacy',
  'settings.section.diagnostics': 'Diagnostics',
  'settings.section.about': 'About',

  /** Accounts: the Accounts manager (US-06; 05 §4.12 "Opens the Accounts manager (S07)"). */
  'settings.accounts': 'Manage accounts',
  'settings.accounts.hint': 'Switch, rename, delete or add the accounts saved on this device.',

  /** Rows that open another item's page. */
  'settings.tracks': 'Audio and subtitles',
  'settings.tracks.hint': 'Salon picks the sound and the subtitles by itself when something plays.',
  'settings.languages': 'Content languages',
  'settings.languages.hint': 'Choose which categories show in Live TV, Movies and Series.',
  /** The row's state (US-63b; 05 §4.12): shown over listed. */
  'settings.languages.count': (shown: string, total: string) =>
    `${shown} of ${total} categories shown`,
  /** All four switches off. */
  'settings.languages.none': 'No language switched on',
  'settings.diagnostics': 'Open diagnostics',
  'settings.diagnostics.hint': 'Formats played, key test, response times and last errors.',

  /**
   * Accounts → Live TV from every account (US-66 AC2, US-67; 05 §4.12.4's words): shown with two or
   * more saved accounts; its help says when it acts.
   */
  'settings.live': 'Live TV from every account',
  'settings.live.hint': 'Under All accounts, Live TV puts every account’s channels together.',
  'settings.live.hint.one': 'Acts when All accounts is shown.',
  'settings.live.on': 'Live TV from every account, on',
  'settings.live.off': 'Live TV from every account, off',
  'settings.live.failed': 'That didn’t change: this device couldn’t keep the choice. Try again.',

  /** Playback → When Salon opens (PERS-05, J14; 05 §4.12). Its first choice is Home's tab's name. */
  'settings.start': 'When Salon opens',
  'settings.start.hint': 'The last channel plays at once, and Back goes to Home.',
  'settings.start.channel': 'The last channel',
  'settings.start.changed': (choice: string) => `When Salon opens: ${choice}`,

  /** Playback → Autoplay next episode (US-35 AC2, AC3; 05 §4.12). */
  'settings.autoplay': 'Autoplay next episode',
  'settings.autoplay.hint': 'After 3 episodes with no input, Salon asks if you’re still watching.',
  'settings.autoplay.on': 'Autoplay next episode, on',
  'settings.autoplay.off': 'Autoplay next episode, off',
  'settings.autoplay.failed':
    'That didn’t change: this device couldn’t keep the choice. Try again.',

  /** Content → Show adult categories (US-49 AC2; 05 §4.12; OD-02 D-13: no PIN in v0.1). */
  /** US-72 AC12: what Hide took off Salon's list; OK on one brings it back. */
  'settings.salon.hidden': 'Hidden from Salon’s categories',
  'settings.salon.hidden.hint': 'Choose one to put it back in the list.',
  'settings.salon.shown': (name: string) => `${name} is back in the list.`,
  'settings.adult': 'Show adult categories',
  'settings.adult.hint': 'A PIN to protect this setting comes in a later version.',
  /** Announced once the choice is kept (05 §4.12: "The new state is announced"). */
  'settings.adult.on': 'Adult categories are shown.',
  'settings.adult.off': 'Adult categories are hidden.',
  'settings.adult.failed': 'That didn’t change: this device couldn’t keep the choice. Try again.',

  /**
   * Playback → When a stream fails (US-66; 05 §4.12.4's words; ADR-0020 §3.1): shown with two or
   * more saved accounts. Each choice has its help line under its name.
   */
  'settings.sources': 'When a stream fails',
  'settings.sources.auto': 'Switch automatically',
  'settings.sources.auto.help':
    'Salon plays a sure copy from another of your accounts. It may take a connection another screen is using.',
  'settings.sources.ask': 'Ask me',
  'settings.sources.ask.help': 'Salon finds copies in your other accounts and lets you choose.',
  'settings.sources.off': 'Do nothing',
  'settings.sources.off.help': 'Salon shows what went wrong and looks nowhere else.',
  /** Announced once the choice is kept (05 §4.12: "The new state is announced"). */
  'settings.sources.changed': (choice: string) => `When a stream fails: ${choice}`,
  'settings.sources.failed': 'That didn’t change: this device couldn’t keep the choice. Try again.',

  /** Display (05 §4.12.3). A language's name is written in its own language, in both catalogues. */
  'settings.language': 'Interface language',
  'settings.language.auto': (name: string) => `Automatic (${name})`,
  'settings.language.en': 'English',
  'settings.language.fr': 'Français',
  'settings.language.hint': 'Automatic follows this device’s language.',
  /** Announced in the new language once it applies (05 §4.12.3). */
  'settings.language.changed': (name: string) => `Interface language: ${name}`,
  'settings.language.failed': 'That language didn’t load. Check the connection and try again.',
  /** UI-09: the language applied, but the library didn't store it. */
  'settings.language.unsaved':
    'The interface language changed for now, but this device didn’t keep the choice.',
  'settings.mode': 'Interface mode',
  'settings.mode.auto': (mode: string) => `Automatic (${mode})`,
  'settings.mode.tv': 'TV',
  'settings.mode.touch': 'Touch',
  'settings.mode.desktop': 'Desktop',
  'settings.mode.hint': 'The layout for a remote, a finger, or a mouse and keyboard.',
  'settings.mode.changed': (mode: string) => `Interface mode: ${mode}`,
  'settings.mode.unsaved':
    'The interface mode changed for now, but this device didn’t keep the choice.',

  /**
   * Data and privacy → Export library, Import library (US-41, LIB-08; 05 §4.12): the phone's and the
   * desktop's. What a file holds is said in counts; `settings.backup.*` are their parts.
   */
  'settings.export': 'Export library',
  'settings.export.hint':
    'Favourites, resume points, languages and settings in one file, to import on another device. The file names your provider’s server: keep it private.',
  'settings.export.busy': 'Exporting…',
  'settings.export.accounts': 'Include accounts (contains passwords)',
  'settings.export.accounts.warning':
    'Anyone who opens the file can read your passwords. Don’t send it to anyone, and delete it once it is imported.',
  /** The browser saves it, or asks first: what Salon knows is that the file is made. */
  'settings.export.done': (file: string, held: string) =>
    `${file} is ready, with ${held}. Look for it in your downloads.`,
  /** For a library with nothing in it yet. */
  'settings.export.choices': 'your languages and settings',
  'settings.export.left': (left: string) => `The file stops at 5\u00a0MB. Left out: ${left}.`,
  'settings.import': 'Import library',
  'settings.import.hint':
    'Choose a file that Salon exported. What it holds is added to this device; nothing is removed.',
  'settings.import.busy': 'Importing…',
  'settings.import.added': (items: string) => `Added ${items}.`,
  /** Every position of the file took the place of an older one. */
  'settings.import.updated': (items: string) => `Updated ${items}.`,
  /** After "Added …", when some of them did; `marks`: only Watched marks came in (for French). */
  'settings.import.newer': ({ n }: { readonly n: number; readonly marks: boolean }) =>
    plural('en', n, {
      one: '# of them is more recent than the one this device had.',
      other: '# of them are more recent than the ones this device had.',
    }),
  'settings.import.choices': (n: number) =>
    plural('en', n, {
      one: '# choice changed (languages, categories, sound or settings).',
      other: '# choices changed (languages, categories, sound or settings).',
    }),
  'settings.import.nothing': 'Nothing new in this file.',
  /** Kept, and shown once an account on their server is saved here. */
  'settings.import.waiting': (n: number) =>
    plural('en', n, {
      one: '# item needs an account this device doesn’t have. It shows once you add that account.',
      other:
        '# items need an account this device doesn’t have. They show once you add that account.',
    }),
  'settings.import.password': (name: string) =>
    `“${name}” has another password in the file. This device keeps its own.`,
  'settings.import.replace': (name: string) => `Replace details of “${name}”`,
  'settings.import.clocks':
    'This device’s clock and the file’s don’t agree, so the file only filled in what was missing.',
  'settings.import.notsalon': 'This file isn’t a Salon backup. Nothing was changed.',
  'settings.import.toolarge':
    'This file is over 5\u00a0MB, too big for a Salon backup. Nothing was changed.',
  'settings.import.newerfile': import.meta.env.SALON_ANDROID
    ? 'This backup comes from a newer Salon. Nothing was changed. Update Salon, then try again.'
    : 'This backup comes from a newer Salon. Nothing was changed. Reload Salon, then try again.',
  'settings.import.damaged': 'This Salon backup is damaged or incomplete. Nothing was changed.',
  'settings.backup.favourites': (n: number) =>
    plural('en', n, { one: '# favourite', other: '# favourites' }),
  'settings.backup.positions': (n: number) =>
    plural('en', n, { one: '# resume point', other: '# resume points' }),
  'settings.backup.watched': (n: number) =>
    plural('en', n, { one: '# Watched mark', other: '# Watched marks' }),
  /** Resume points and Watched marks together. */
  'settings.backup.started': (n: number) =>
    plural('en', n, { one: '# title started or watched', other: '# titles started or watched' }),
  'settings.backup.accounts': (n: number) =>
    plural('en', n, { one: '# account', other: '# accounts' }),
  'settings.backup.pictures': (n: number) =>
    plural('en', n, { one: '# picture', other: '# pictures' }),
  /** "12 favourites, 5 resume points and 1 account". */
  'settings.backup.list': (parts: readonly string[]) =>
    parts.length < 2
      ? parts.join('')
      : `${parts.slice(0, -1).join(', ')} and ${parts.slice(-1).join('')}`,

  /**
   * Data and privacy (US-53, SET-04; 05 §4.12). Each row's second line says whom it applies to
   * (OD-11: several saved accounts); its hint says what goes and what stays. Remove all accounts
   * keeps the Accounts manager's words and dialog (US-10: `accounts.clear*`).
   */
  'settings.data.cache': 'Clear catalogue cache',
  'settings.data.cache.scope': 'Every saved account',
  'settings.data.cache.hint':
    'The channel, film and series lists kept on this device. They load again from the provider.',
  'settings.data.progress': 'Clear watch progress',
  'settings.data.progress.scope': (name: string) => `The account in use: “${name}”`,
  'settings.data.progress.scope.all': 'Every saved account',
  'settings.data.progress.none': 'No account in use',
  'settings.data.progress.hint':
    'Resume points and Watched marks, for every account on the same server, and the channel watched last, whatever its account. Favourites stay.',
  'settings.data.progress.hint.all':
    'Resume points, Watched marks and the channel watched last, for every saved account. Favourites stay.',
  'settings.data.accounts.scope': (n: string) => `Every saved account (${n})`,
  'settings.data.accounts.none': 'No account saved',
  'settings.data.accounts.hint':
    'Every login goes. Favourites and progress stay with their servers.',
  'settings.data.reset': 'Reset app',
  'settings.data.reset.scope': 'Everything on this device',
  'settings.data.reset.hint':
    'Accounts, favourites, progress, settings and lists all go. Salon starts again at the welcome screen.',
  /** The row's value while its action runs. */
  'settings.data.clearing': 'Clearing…',
  'settings.data.removing': 'Removing…',
  'settings.data.resetting': 'Resetting…',
  /** The confirmations (US-53 AC1: each says what will be lost; 05 §4.16: Cancel focused). */
  'settings.data.cancel': 'Cancel',
  'settings.data.cache.title': 'Clear the catalogue cache?',
  'settings.data.cache.lost':
    'The channel, film and series lists Salon keeps on this device go, for every saved account. They load again from the provider, a little slower the first time.',
  'settings.data.cache.kept':
    'Accounts, favourites, watch progress, content languages and your other settings are kept.',
  'settings.data.cache.confirm': 'Clear cache',
  'settings.data.progress.title': 'Clear watch progress?',
  'settings.data.progress.lost': (name: string) =>
    `Every resume point and Watched mark of “${name}” goes, and of any other account on the same server. The channel watched last goes too, whatever its account. Continue watching and Up next start empty.`,
  'settings.data.progress.kept': 'Favourites, and the progress on other servers, are kept.',
  'settings.data.progress.lost.all':
    'Every resume point and Watched mark goes, for every saved account. The channel watched last goes too. Continue watching and Up next start empty.',
  'settings.data.progress.kept.all': 'Favourites are kept.',
  'settings.data.progress.confirm': 'Clear progress',
  'settings.data.reset.title': 'Reset Salon?',
  'settings.data.reset.lost':
    'Everything Salon keeps on this device goes: every saved account and its login, favourites, watch progress, content languages, settings and the catalogue lists.',
  'settings.data.reset.next': 'Salon then starts again at the welcome screen, as on the first day.',
  'settings.data.reset.confirm': 'Reset',
  /** Toasts (05 §4.14.1): confirmations only. */
  'settings.data.cache.done': 'Catalogue cache cleared.',
  'settings.data.progress.done': 'Watch progress cleared.',

  /** About (S19; US-54 AC1; PRD L6). */
  'settings.about.open': 'About Salon',
  /** Under the name: the household brings its own account (05 §4.1's words, ADR-0001). */
  'settings.about.lead': 'A player for your own IPTV account.',
  'settings.about.version': 'Version',
  'settings.about.built': 'Built',
  'settings.about.stamp': (date: string, time: string) => `${date}, ${time}`,
  'settings.about.build': 'Build',
  'settings.about.test': 'Test build',
  'settings.about.unavailable': 'Salon couldn’t read its version just now.',
  'settings.about.retry': 'Try again',
  'settings.about.disclaimer':
    'Salon is a media player. It contains no channels, videos or playlists. You are responsible for having the rights to the sources you add.',
  'settings.about.privacy':
    'Salon sends nothing to anyone except your provider and your home server.',

  /** About → Film database (CMP-06, US-73 AC1, AC2); its title is Diagnostics' word for it. */
  'settings.films.use':
    'When your provider leaves out the year, the genre or the rating of a film or a series, your home server asks this database. It sends only the title, its year or its TMDB number, or the actor’s. When someone opens the page of a film, a series or an actor, it asks for the actors too: their names, their roles and their photos. It doesn’t save them, and takes no other picture and no other text. TMDB then learns which page was opened in your home and when, but not by whom. It is the one exception to what is said above: nothing else goes to anyone but your provider and your home server.',
  /** The logo's name: TMDB's own, the same in every language. */
  'settings.films.logo': 'TMDB',

  /** About → Open-source licences (US-54 AC1; 04 §8): the build's packages, listed when it was built. */
  'settings.licences': 'Open-source licences',
  'settings.licences.hint': 'The open-source packages inside Salon, and their licences.',
  'settings.licences.intro':
    'Salon is built with these open-source packages. Each one keeps its own licence.',
  'settings.licences.footer': 'This list was made when this version of Salon was built.',
  'settings.licences.version': (version: string) => `Version ${version}`,
  'settings.licences.licence': (licence: string) => `Licence: ${licence}`,
  'settings.licences.list': 'Packages',
  'settings.licences.unavailable': 'Salon couldn’t read its licence list just now.',
  'settings.licences.empty': 'This version of Salon includes no open-source package.',
};
