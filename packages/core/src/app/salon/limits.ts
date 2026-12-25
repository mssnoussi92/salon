// The numbers of Salon's own categories (US-72; ADR-0024 §5, §6), as data. None is measured on the
// owner's TV: PR 3a and PR 6 measure them.
import { MB } from '../../ports/index.ts';
import type { ReadingLimits } from './types.ts';

export const SALON_READING: ReadingLimits = {
  serversAtOnce: 2,
  overtakeAfterMs: 3_000,
  aheadCards: 40,
  maxCards: 2_000,
  railSettlesAfterMs: 5_000,
  firstAnswerMs: 1_500,
  drawEveryMs: 100,
};

/**
 * Channels of one entry, by the device's byte guard for one list: 5,000 on a TV and an iPhone, twice
 * that elsewhere. The largest account measured has 55 channels a list on average (13,931 in 253
 * lists, docs/09), so 5,000 are about 90 lists. Films and series have `maxCopiesOf` (US-71).
 */
export const maxChannelsOf = (maxCategoryBytes: number): number =>
  maxCategoryBytes > 12 * MB ? 10_000 : 5_000;
