// The series detail page's words in English (US-33; 05 §4.9, §4.14.2, §4.15). The failure
// sentences for each error code are the browse screen's (`browse.failed.*`), the same conditions.
import { plural } from '../../i18n/plural.ts';

export const showEn = {
  /** The page's first line (05 §4.9, §5.2: "‹ Back" at the top start). */
  'show.back': 'Back',
  /** The main button until the episodes are known. */
  'show.play': 'Play',
  /** An episode's short name (05 §4.9), the same everywhere. */
  'show.code': (season: string, episode: string) => `S${season} E${episode}`,
  /** The main button (05 §4.9, US-34 AC1), the episode by its short name. */
  'show.play.episode': (code: string) => `Play ${code}`,
  'show.resume': (code: string) => `Resume ${code}`,
  /** What a screen reader hears of it. */
  'show.resume.at': (code: string, at: string) => `Resume ${code} at ${at}`,
  'show.again': (code: string) => `Watch again from ${code}`,
  /** The season list's heading and name, and one season. */
  'show.seasons': 'Seasons',
  'show.season': (n: string) => `Season ${n}`,
  /** Season 0. */
  'show.specials': 'Specials',
  /** The episode list's heading: "Season 2 · 10 episodes" (05 §4.9). */
  'show.episodes.count': (n: number) => plural('en', n, { one: '# episode', other: '# episodes' }),
  /** On an episode's card, on the TV (05 §4.9). */
  'show.episode.code': (n: string) => `E${n}`,
  /** The two sheets of the TV's More (05 §4.8, §4.9). */
  'show.about': 'About this series',
  'show.about.episode': 'About this episode',
  'show.episode.untitled': (n: string) => `Episode ${n}`,
  /** The position pill of a season of more than 100 (05 §7.6): numbers grouped by the interface language. */
  'show.position': (position: string, total: string) => `${position} of ${total}`,
  /** 05 §4.15.1: under the skeletons, after 500 ms. */
  'show.loading': 'Loading the episodes…',
  /** 05 §4.14.1: the details didn't load, a panel in place of the lists. */
  'show.failed': 'Couldn’t load the episodes',
  /** The page has nothing to show at all (opened from Home or a reload, and the details failed). */
  'show.failed.page': 'Couldn’t load this series',
  /** 05 §4.14.2 "Title removed": the provider knows no such series. */
  'show.removed': 'No longer available',
  'show.removed.sentence': 'The provider has removed this title.',
  /** 05 §4.15.2 "Series with no episodes". */
  'show.empty': 'The provider lists no episodes for this series yet.',
};
