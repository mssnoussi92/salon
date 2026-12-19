// Settings' words in English (UI-08; 05 §4.12, §4.12.3, §4.16, §7.6; PRD US-54, L6).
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
  /** The row's summary (US-63b; 05 §4.12): the switches on, then shown over listed. */
  'settings.languages.summary': (names: string, shown: string, total: string) =>
    `${names} · ${shown} of ${total} shown`,
  /** The phone's (05 §4.12 phone frame). */
  'settings.languages.count': (shown: string, total: string) =>
    `${shown} of ${total} categories shown`,
  /** All four switches off. */
  'settings.languages.none': 'No language switched on',
  'settings.diagnostics': 'Diagnostics',
  'settings.diagnostics.hint': 'Version, timings, keys received and recent errors.',

  /** Content → Show adult categories (US-49 AC2; 05 §4.12; OD-02 D-13: no PIN in v0.1). */
  'settings.adult': 'Show adult categories',
  'settings.adult.hint': 'A PIN to protect this setting comes in a later version.',
  /** Announced once the choice is kept (05 §4.12: "The new state is announced"). */
  'settings.adult.on': 'Adult categories are shown.',
  'settings.adult.off': 'Adult categories are hidden.',
  'settings.adult.failed': 'That didn’t change: this device couldn’t keep the choice. Try again.',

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

  /** About (S19; US-54 AC1; PRD L6). */
  'settings.about.open': 'About Salon',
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
};
