// The smart categories that are there without any setting (US-64; DESIGN.md §7), as data: five at
// most, three for films and two for series, by the household's languages. Their names are the
// screens' (05 §4.7), by ID.
import type { TrackLang, TrackPreferences } from '../language-prefs.ts';
import type { PresetId, SmartFilter } from './types.ts';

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

const recentIn = (language: TrackLang): SmartPreset => ({
  id: `movies-recent-${language}`,
  filter: { v: 1, kind: 'movie', languages: [language], ratingMin: 7, years: { last: 3 } },
});

/**
 * In the order of the rails, films first. "Recent" is in the first language of the household that an
 * account shows, "Dubbed into Arabic" is there when one shows Arabic: a preset that is empty by the
 * household's own choices is never offered. One that is empty for another reason leaves the rail when
 * its answer says so (DESIGN.md §6).
 */
export function presetsFor({ audio, shown }: PresetHousehold): readonly SmartPreset[] {
  const first = audio.find((language) => shown.includes(language));
  const dubbed = shown.includes('ar');
  return [
    { id: 'movies-top', filter: { v: 1, kind: 'movie', ratingMin: 8 } },
    ...(first === undefined ? [] : [recentIn(first)]),
    ...(dubbed
      ? [
          {
            id: 'movies-dub-ar',
            filter: { v: 1, kind: 'movie', languages: ['dub-ar'] },
          } satisfies SmartPreset,
        ]
      : []),
    { id: 'series-top', filter: { v: 1, kind: 'series', ratingMin: 8 } },
    ...(dubbed
      ? [
          {
            id: 'series-dub-ar',
            filter: { v: 1, kind: 'series', languages: ['dub-ar'] },
          } satisfies SmartPreset,
        ]
      : []),
  ];
}
