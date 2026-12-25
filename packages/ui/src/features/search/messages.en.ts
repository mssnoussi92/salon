// Search's words in English (US-37; 05 §4.10, §4.15). The status line's are 05 §4.10's table.
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';

/** "Only categories you've opened are searched", of one account or of several that wait or can't be. */
const only = (where: string, end: string): string =>
  `In ${where}, only categories you’ve opened are searched${end}.`;

export const searchEn = {
  'search.title': 'Search',
  /** The field's accessible name, and what stands in it while it is empty. */
  'search.field': 'Search channels, films and series',
  'search.placeholder': 'A title or a channel',
  'search.clear': 'Clear the text',
  /** On touch, beside the field while it is edited: empties it and closes the keyboard. */
  'search.cancel': 'Cancel',
  /** The filter (05 §4.10), its accessible name first. */
  'search.parts': 'Show',
  'search.part.all': 'All',
  'search.part.live': 'Channels',
  'search.part.movie': 'Films',
  'search.part.series': 'Series',
  /** Beside a group's title on touch: it chooses the group's filter. */
  'search.all': (n: number) => `Show all ${String(n)}`,
  /** The same for screen readers, which don't see whose it is. */
  'search.all.of': (n: number, group: string) => `Show all ${String(n)}: ${group}`,
  /** Read out once the results are there (05 §7.3). */
  'search.found': (live: number, movie: number, series: number) =>
    [
      plural('en', live, { one: '# channel', other: '# channels' }),
      plural('en', movie, { one: '# film', other: '# films' }),
      plural('en', series, { one: '# series', other: '# series' }),
    ].join(', '),
  /** Nothing typed (05 §4.15.2). */
  'search.start': 'Search channels, films and series.',
  'search.none': (query: string) =>
    `No matches for “${isolate(query)}”. Check the spelling, or try fewer words.`,
  /** The same while a part isn't searched whole: the status line says which. */
  'search.none.yet': (query: string) => `No matches for “${isolate(query)}” so far.`,
  /** The filter chosen has none, and another one has. */
  'search.none.live': (query: string) => `No channel matches “${isolate(query)}”.`,
  'search.none.movie': (query: string) => `No film matches “${isolate(query)}”.`,
  'search.none.series': (query: string) => `No series matches “${isolate(query)}”.`,
  'search.failed': 'Search didn’t work',
  'search.line.minute':
    'Full search will be ready in about a minute. For now, only categories you’ve opened are searched.',
  'search.line.minutes':
    'Full search will be ready in a few minutes. For now, only categories you’ve opened are searched.',
  'search.line.late':
    'Full search is taking longer than usual. For now, only categories you’ve opened are searched.',
  'search.line.late.step': (step: string) =>
    `Full search is taking longer than usual (${step}). For now, only categories you’ve opened are searched.`,
  'search.step.categories': 'reading the categories',
  'search.step.live': 'reading the channels',
  'search.step.movies': 'reading the films',
  'search.step.series': 'reading the series',
  'search.step.saving': 'almost ready',
  'search.line.limited': 'Search is limited right now. Only categories you’ve opened are searched.',
  'search.line.soon.one': (nickname: string) => only(`“${isolate(nickname)}”`, ' for now'),
  'search.line.soon.some': (n: number) => only(`${String(n)} of your accounts`, ' for now'),
  'search.line.limited.one': (nickname: string) => only(`“${isolate(nickname)}”`, ''),
  'search.line.limited.some': (n: number) => only(`${String(n)} of your accounts`, ''),
};
