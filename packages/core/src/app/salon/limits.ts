// The numbers of Salon's own categories (US-72; ADR-0024 §5, §6), as data. None is measured on the
// owner's TV. A slice is the cards' (../sources/cards/limits.ts), measured on Chromium 79 slowed 6 times;
// 12 h is how long the device's cache believes a list (`CATALOGUE_TTL_MS`).
import { MB } from '../../ports/index.ts';
import type { ReadingLimits } from './types.ts';

export const SALON_READING: ReadingLimits = {
  serversAtOnce: 2,
  askNextAfterMs: 1_000,
  serversOnceLate: 3,
  overtakeAfterMs: 3_000,
  lastAnswerMs: 10_000,
  cacheAnswerMs: 50,
  keptForMs: 12 * 60 * 60_000,
  sliceItems: 50,
  sliceMs: 50,
  aheadCards: 40,
  maxCards: 2_000,
  // The first of 22 indexes answers in 0.1 to 0.2 s, measured in the build container (PR 5).
  indexAloneMs: 1_000,
  railSettlesAfterMs: 5_000,
  railSettlesAtMostMs: 20_000,
  firstAnswerMs: 1_500,
  secondAnswerMs: 5_000,
  drawEveryMs: 100,
  railQuestionEveryMs: 250,
  railQuestions: 120,
};

/**
 * Channels of one entry, by the device's byte guard for one list: 5,000 on a TV and an iPhone, twice
 * that elsewhere. The largest account measured has 55 channels a list on average (13,931 in 253
 * lists, docs/09), so 5,000 are about 90 lists. Films and series have `maxCopiesOf` (US-71).
 */
export const maxChannelsOf = (maxCategoryBytes: number): number =>
  maxCategoryBytes > 12 * MB ? 10_000 : 5_000;
