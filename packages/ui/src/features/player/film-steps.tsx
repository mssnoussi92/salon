// The films beside the one on screen in its list (US-70; 05 §4.11.8): their keys are the tables'
// (./film-table.tsx), and Previous film a row of ⋯ More on the TV (./options-sheet.tsx).
import { writable, type ReadableStore } from '@salon/core/ports';
import { useStore } from '../../shell/use-store.ts';
import type { FilmsBeside } from './films.ts';
import type { PlayerModel } from './player-model.ts';

const ALONE: ReadableStore<FilmsBeside> = writable<FilmsBeside>({ previous: null, next: null });

/** The films beside the one on screen; none for an episode, a channel, or with no list. */
export const useFilmsBeside = (model: PlayerModel): FilmsBeside =>
  useStore(model.films?.beside ?? ALONE);

/** The local focus ID of each button. */
export const STEP_IDS = { previous: 'previous-film', next: 'next-film' } as const;
