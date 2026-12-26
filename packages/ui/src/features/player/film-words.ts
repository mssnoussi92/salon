// A film's and an episode's own words on the player (05 §4.11.1): the series' name, then "Season 2, episode
// 4". An episode comes with its title as its lists give it, "‹series› · S02E04" (../series-detail/episodes.ts).
import type { Translator } from '../../i18n/types.ts';

const EPISODE = /^(.*) · S(\d+)E(\d+)$/;

export interface FilmWords {
  readonly title: string;
  /** "Season 2, episode 4"; null for a film, and when the title doesn't say it. */
  readonly code: string | null;
}

export function filmWordsOf(heading: string, episode: boolean, t: Translator['t']): FilmWords {
  const parts = episode ? EPISODE.exec(heading) : null;
  if (parts === null) return { title: heading, code: null };
  const [, title = '', season = '', number = ''] = parts;
  return { title, code: t('player.table.episode', String(Number(season)), String(Number(number))) };
}
