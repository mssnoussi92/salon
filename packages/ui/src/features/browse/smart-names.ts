// The names of the smart categories that are there without a setting (US-64; 05 §4.5, §4.7; the
// reasons: core/app/smart/DESIGN.md §7). Core gives their IDs, the screens their words. A new preset
// without a name doesn't compile.
import type { PresetId } from '@salon/core/domain';
import type { MessageKey } from '../../i18n/index.ts';

/** On the rails of Movies and Series, which say the kind. */
export const PRESET_NAMES = {
  'movies-top': 'browse.smart.movies.top',
  'movies-recent-fr': 'browse.smart.movies.recent.fr',
  'movies-recent-ar': 'browse.smart.movies.recent.ar',
  'movies-recent-en': 'browse.smart.movies.recent.en',
  'movies-dub-ar': 'browse.smart.movies.dub.ar',
  'series-top': 'browse.smart.series.top',
  'series-dub-ar': 'browse.smart.series.dub.ar',
} as const satisfies Readonly<Record<PresetId, MessageKey>>;

/** On Home, where nothing else does. */
export const PRESET_ROW_NAMES = {
  ...PRESET_NAMES,
  'movies-top': 'home.row.smart.movies.top',
  'movies-dub-ar': 'home.row.smart.movies.dub.ar',
  'series-top': 'home.row.smart.series.top',
  'series-dub-ar': 'home.row.smart.series.dub.ar',
} as const satisfies Readonly<Record<PresetId, MessageKey>>;
