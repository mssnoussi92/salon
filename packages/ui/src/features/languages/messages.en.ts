// "What does your family watch?" in English (US-63a; PRD US-63; 05 §4.17, §4.14.2, §7.6). The
// three language names are written in their own language and script in both catalogues (US-63
// AC2); "Subtitled" follows the interface language.
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';

export const languagesEn = {
  'languages.title': 'What does your family watch?',
  'languages.intro':
    'Salon shows the categories in these languages. You can change this later in Settings.',
  /** The four switches (US-63 AC2): Français, العربية and English in their own words. */
  'languages.switches': 'Languages',
  'languages.switch.fr': 'Français',
  'languages.switch.ar': 'العربية',
  'languages.switch.en': 'English',
  'languages.switch.sub': 'Subtitled',
  'languages.save': 'Save and continue',

  /** The status line, a polite live region (05 §4.17). */
  'languages.status.all':
    'All four on: every category in these languages, plus the “Not sure” ones.',
  'languages.status.some': (names: string) =>
    `${names} on: every category in these languages, plus the “Not sure” ones.`,
  'languages.status.none': 'Only the “Not sure” categories and the ones you tick will be shown.',
  /** "Français, English and Subtitled" for the line above. */
  'languages.status.and': (first: string, last: string) => `${first} and ${last}`,
  /** For 4 s after a switch (05 §4.17): "Français off · 61 categories unticked". */
  'languages.status.off': (name: string, n: number) =>
    `${isolate(name)} off · ${plural('en', n, { one: '# category unticked', other: '# categories unticked' })}`,
  'languages.status.on': (name: string, n: number) =>
    `${isolate(name)} on · ${plural('en', n, { one: '# category ticked', other: '# categories ticked' })}`,
  /** US-63 AC11 (05 §4.14.2). */
  'languages.status.failed':
    'The category lists didn’t load. Your choice will apply as soon as they do.',

  /** The review pane (05 §4.17): its name, the section tabs, the groups. */
  'languages.review': 'Categories',
  'languages.sections': 'Sections',
  'languages.section.live': 'Live',
  'languages.section.movie': 'Movies',
  'languages.section.series': 'Series',
  'languages.group.yours': (n: string) => `Your languages · ${n}`,
  'languages.group.notsure': (n: string) => `Not sure · ${n}`,
  'languages.group.other': (n: string) => `Other languages · ${n}`,
  'languages.list.live': 'Live categories',
  'languages.list.movie': 'Film categories',
  'languages.list.series': 'Series categories',
  /** At the end of each section (US-49 AC4). */
  'languages.adult':
    'Adult categories aren’t listed here. See Settings → Content → Show adult categories.',
  'languages.loading': 'Loading categories…',
  'languages.empty.live': 'This provider has no live categories.',
  'languages.empty.movie': 'This provider has no film categories.',
  'languages.empty.series': 'This provider has no series categories.',
  'languages.failed.live': 'Couldn’t load the live categories',
  'languages.failed.movie': 'Couldn’t load the film categories',
  'languages.failed.series': 'Couldn’t load the series categories',
  /**
   * A section still not there after 10 s (AC11): no AppError, so not the error table's (US-51a).
   * The request goes on: the list shows in the panel's place when it answers.
   */
  'languages.failed.late':
    'The provider hasn’t answered yet. The list shows here as soon as it does.',
  'languages.retry': 'Try again',
  /** A switch or a tick the device couldn't keep: the service put it back as it was. */
  'languages.unsaved': 'This device couldn’t save your choice. Try again.',

  /** Settings → Content languages (US-63b; US-63 AC10; 05 §4.12.1, §4.16, §4.17). */
  'languages.settings.title': 'Content languages',
  'languages.settings.intro': 'Salon shows the categories in these languages.',
  'languages.back': 'Back',
  /**
   * Whose choices show, with two or more servers among the saved accounts (US-68; 05 §4.17):
   * "Choices for: Trial Monday · Backup ▾", its list's title, and the line under it when the
   * server shown has two or more accounts.
   */
  'languages.servers': 'Choices for',
  'languages.servers.shared': 'Accounts on the same server share these choices.',
  /** The status line for 4 s after another server was chosen. */
  'languages.status.server': (names: string) => `Showing the choices for “${names}”.`,
  'languages.reset': 'Reset to automatic',
  /** The disabled button's hint (05 §4.15.2). */
  'languages.reset.none': 'Nothing to reset',
  'languages.reset.changed': (n: number) =>
    plural('en', n, { one: '# category changed by you', other: '# categories changed by you' }),
  'languages.reset.title': 'Reset your category choices?',
  'languages.reset.sentence': (n: number) =>
    plural('en', n, {
      one: 'The category you changed by hand goes back to the automatic choice. The four switches stay as they are.',
      other:
        'The # categories you changed by hand go back to the automatic choice. The four switches stay as they are.',
    }),
  'languages.reset.cancel': 'Cancel',
  'languages.reset.confirm': 'Reset',
  /** The status line for 4 s after a reset (05 §4.17 states). */
  'languages.status.reset': (n: number) =>
    plural('en', n, {
      one: '# category back to automatic',
      other: '# categories back to automatic',
    }),

  /** A rail's category options (US-48; 05 §4.6, §4.7, §4.16): the ⋯ button, the dialog or sheet. */
  'languages.options': 'Category options',
  'languages.options.hide': 'Hide this category',
  'languages.options.cancel': 'Cancel',
  /** US-48 AC2: where to bring it back. */
  'languages.options.hidden': (name: string) =>
    `${isolate(name)} is hidden. Settings → Content languages brings it back.`,
  /** The service put the category back: the device didn't keep the choice. */
  'languages.options.unsaved': 'The category is still shown: this device couldn’t save the choice.',
};
