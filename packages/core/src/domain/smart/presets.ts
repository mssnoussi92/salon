// The smart categories that are there without any setting (US-64; DESIGN.md §7), as data: five at
// most, three for films and two for series, by the household's languages. Their names are the
// screens' (05 §4.7), by ID.
import type { TrackLang, TrackPreferences } from '../language-prefs.ts';
import { PRESET_IDS, type PresetId, type SmartFilter } from './types.ts';

/** A preset has no name here: the screens name it, by its ID. */
export interface SmartPreset {
  readonly id: PresetId;
  readonly filter: SmartFilter;
}

/** What the presets depend on: nothing is asked for them. */
export interface PresetHousehold {
  /** The languages to listen to, the first wanted first (`playback.trackPrefs`). */
  readonly audio: TrackPreferences['audio'];
  /** The languages that at least one account that takes part shows (US-63, US-68). */
  readonly shown: readonly TrackLang[];
}

const recentIn = (language: TrackLang): SmartFilter => ({
  v: 1,
  kind: 'movie',
  languages: [language],
  ratingMin: 7,
  years: { last: 3 },
});

const FILTERS: Readonly<Record<PresetId, SmartFilter>> = {
  'movies-top': { v: 1, kind: 'movie', ratingMin: 8 },
  'movies-recent-fr': recentIn('fr'),
  'movies-recent-ar': recentIn('ar'),
  'movies-recent-en': recentIn('en'),
  'movies-dub-ar': { v: 1, kind: 'movie', languages: ['dub-ar'] },
  'series-top': { v: 1, kind: 'series', ratingMin: 8 },
  'series-dub-ar': { v: 1, kind: 'series', languages: ['dub-ar'] },
};

/**
 * In the order of the rails, films first. "Recent" is in the first language of the household that an
 * account shows, "Dubbed into Arabic" is there when one shows Arabic: a preset that is empty by the
 * household's own choices is never offered. One that is empty for another reason leaves the rail once
 * every account has answered that it has nothing (DESIGN.md §6).
 */
export function presetsFor({ audio, shown }: PresetHousehold): readonly SmartPreset[] {
  const first = audio.find((language) => shown.includes(language));
  const offered = new Set<PresetId>(['movies-top', 'series-top']);
  if (first !== undefined) offered.add(`movies-recent-${first}`);
  if (shown.includes('ar')) offered.add('movies-dub-ar').add('series-dub-ar');
  return PRESET_IDS.filter((id) => offered.has(id)).map((id) => ({ id, filter: FILTERS[id] }));
}
