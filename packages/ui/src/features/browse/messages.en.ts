// The browse screen's words in English (US-26, US-32; 05 §4.7, §4.14.2, §4.15). One set per kind
// where the words name it (films, series), so Series (US-32) reuses the screen with its own.
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';

export const browseEn = {
  /** The rail's accessible name (05 §7.3). */
  'browse.movie.categories': 'Film categories',
  'browse.series.categories': 'Series categories',
  /** The toolbar's count after the category's name: "Action · 1,240 films" (05 §4.7). */
  'browse.movie.count': (n: number) => plural('en', n, { one: '# film', other: '# films' }),
  'browse.series.count': (n: number) => plural('en', n, { one: '# series', other: '# series' }),
  /** The provider lists no category of this kind. */
  'browse.movie.none': 'This provider has no film categories.',
  'browse.series.none': 'This provider has no series categories.',
  /** The category list didn't load: the panel in place of the screen (05 §4.14.1). */
  'browse.movie.failed': 'Couldn’t load the film categories',
  'browse.series.failed': 'Couldn’t load the series categories',
  /** A chosen series before its page exists (US-33): a toast, never a dead end (05 P6). */
  'browse.series.soon': 'Series pages are coming soon.',
  /** The library's favourites, first in the rail (US-39 AC2; 05 §4.7: "★ Favourites"). */
  'browse.favourites': 'Favourites',
  /** The smart categories that are there without a setting (US-64; 05 §4.7), by ./smart-names.ts. */
  'browse.smart.movies.top': 'Top rated',
  'browse.smart.movies.recent.fr': 'Recent films in French',
  'browse.smart.movies.recent.ar': 'Recent films in Arabic',
  'browse.smart.movies.recent.en': 'Recent films in English',
  'browse.smart.movies.dub.ar': 'Dubbed into Arabic',
  'browse.smart.series.top': 'Top rated',
  'browse.smart.series.dub.ar': 'Dubbed into Arabic',
  /** 05 §4.15.2: Movies/Series "Favourites" empty (the last one removed while it was selected). */
  'browse.movie.favourites.empty': 'No favourite films yet. Open a film and choose Favourite.',
  'browse.series.favourites.empty': 'No favourite series yet. Open a series and choose Favourite.',

  /** The phone's category picker (05 §4.7: "Category ▾ opens the category sheet"). */
  'browse.category': 'Category',
  /** Sorting within a category (US-26 AC3). */
  'browse.sort': 'Sort',
  /** The sort menu's title (CHORE-UI-9): its own words, not the select's label. */
  'browse.sort.title': 'Sort by',
  'browse.sort.provider': 'Provider order',
  'browse.sort.added': 'Recently added',
  'browse.sort.az': 'A–Z',
  'browse.sort.rating': 'Rating',
  'browse.sort.unsaved':
    'This device couldn’t keep the sort order. It applies until the page is reloaded.',

  /**
   * Under All accounts (US-69; 05 §4.7): whose category the grid shows, "From: Backup ▾", its name
   * for screen readers, and its list's title.
   */
  'browse.source': 'From',
  'browse.source.name': (source: string, n: number) =>
    `Source: ${source}. ${plural('en', n, { one: '# source', other: '# sources' })} for this category.`,
  'browse.source.title': 'Show this category from',
  /** The accounts whose films are one grid (US-71), and one that would make too many. */
  'browse.together': (nicknames: string) => `Together: ${nicknames}`,
  'browse.movie.many': (nickname: string) =>
    `“${isolate(nickname)}” has too many films here to show with the others. Choose it in From.`,
  'browse.series.many': (nickname: string) =>
    `“${isolate(nickname)}” has too many series here to show with the others. Choose it in From.`,

  /** The wall of the TV's grid (UI-21; 05 §4.7): "2022, rated 8.1". */
  'browse.wall.rating': (value: string) => `rated ${value}`,
  /** The focused poster's progress, there too (05 §2.3: "32 min left"), from the duration format. */
  'browse.left': (duration: string) => `${duration} left`,
  /** The position pill (05 §4.7, §7.6): numbers grouped by the interface language. */
  'browse.position': (position: string, total: string) => `${position} of ${total}`,

  /** 05 §4.15.1: after 500 ms, and after 8 s. */
  'browse.loading': (name: string) => `Loading ${isolate(name)}…`,
  'browse.loading.from': (name: string, nickname: string) =>
    `Loading ${isolate(name)} from “${isolate(nickname)}”…`,
  'browse.loading.categories': 'Loading the categories…',
  'browse.slow': 'The provider is slow to answer.',
  'browse.cancel': 'Cancel',

  /** 05 §4.15.2. */
  'browse.empty': 'This category is empty at the provider.',
  'browse.hidden': 'No categories are shown here. Choose them in Content languages.',
  /** US-63b: the empty state's way to Settings → Content languages. */
  'browse.hidden.action': 'Content languages',

  /** 05 §4.14.2: "Category failed to load", the title of the error table's words (US-51a). */
  'browse.failed': (name: string) => `Couldn’t load ${isolate(name)}`,
  'browse.failed.from': (name: string, nickname: string) =>
    `Couldn’t load ${isolate(name)} from “${isolate(nickname)}”`,
  'browse.failed.cancelled': 'Loading was stopped.',
  'browse.retry': 'Try again',
};
