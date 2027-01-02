// The numbers of the actors on the device (US-75; 05 §4.9.1; UI-23 B6, B7), as data. UNVERIFIED on the
// owner's devices.
import { SALON_READING } from '../salon/limits.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import type { PeopleLimits } from './types.ts';

/** The cards' bound is the device's: `maxCopiesOf` (../sources/cards/limits.ts). */
export const PEOPLE: Omit<PeopleLimits, 'maxCopies'> = {
  standsMs: 500,
  kept: 30,
  atOnce: SEARCH_LIMITS.accountsAtOnce,
  togetherMs: SALON_READING.firstAnswerMs,
};
