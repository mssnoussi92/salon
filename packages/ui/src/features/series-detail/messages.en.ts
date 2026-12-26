// The series detail page's words in English (US-33; 05 §4.9, §4.14.2, §4.15). The failure
// sentences for each error code are the browse screen's (`browse.failed.*`), the same conditions.
import { isolate } from '../../i18n/bidi.ts';
import { plural } from '../../i18n/plural.ts';

export const showEn = {
  /** The page's first line (05 §4.9, §5.2: "‹ Back" at the top start). */
  'show.back': 'Back',
  /** The main button until the episodes are known. */
  'show.play': 'Play',
  /** The main button (05 §4.9, US-34 AC1), the episode as "S02E05". */
  'show.play.episode': (code: string) => `Play ${code}`,
  'show.resume': (code: string, at: string) => `Resume ${code} at ${at}`,
  'show.again': (code: string) => `Watch again from ${code}`,
  /** The meta line (05 §4.9: "2016 · ★ 8.1 · 4 seasons"), and what a screen reader hears. */
  'show.rating': (value: string) => `★ ${value}`,
  'show.rating.name': (value: string) => `Rated ${value} out of 10`,
  'show.seasons.count': (n: number) => plural('en', n, { one: '# season', other: '# seasons' }),
  /** The season list's heading and name, and one season. */
  'show.seasons': 'Seasons',
  'show.season': (n: string) => `Season ${n}`,
  /** Season 0. */
  'show.specials': 'Specials',
  /** The phone's season picker (05 §4.9: "Season 2 ▾"). */
  'show.season.pick': 'Season',
  /** The episode list's heading: "Season 2 · 10 episodes" (05 §4.9). */
  'show.episodes.count': (n: number) => plural('en', n, { one: '# episode', other: '# episodes' }),
  /** An episode row: "4 · The Episode Title", "Episode 4" without one (US-33 AC2). */
  'show.episode.title': (n: string, title: string) => `${n} · ${isolate(title)}`,
  /** On an episode's card, on the TV (05 §4.9). */
  'show.episode.code': (n: string) => `E${n}`,
  /** The two sheets of the TV's More (05 §4.8, §4.9). */
  'show.about': 'About this series',
  'show.about.episode': 'About this episode',
  'show.episode.untitled': (n: string) => `Episode ${n}`,
  /** A started episode's place (05 §4.9: "12:30 of 44:00"), at the end of its title line. */
  'show.episode.progress': (at: string, of: string) => `${at} of ${of}`,
  /** The position pill of a season of more than 100 (05 §7.6): numbers grouped by the interface language. */
  'show.position': (position: string, total: string) => `${position} of ${total}`,
  /** 05 §4.15.1: under the skeletons, after 500 ms. */
  'show.loading': 'Loading the episodes…',
  /** 05 §4.14.1: the details didn't load, a panel in place of the lists. */
  'show.failed': 'Couldn’t load the episodes',
  /** The page has nothing to show at all (opened from Home or a reload, and the details failed). */
  'show.failed.page': 'Couldn’t load this series',
  'show.retry': 'Try again',
  /** 05 §4.14.2 "Title removed": the provider knows no such series. */
  'show.removed': 'No longer available',
  'show.removed.sentence': 'The provider has removed this title.',
  /** 05 §4.15.2 "Series with no episodes". */
  'show.empty': 'The provider lists no episodes for this series yet.',
};
