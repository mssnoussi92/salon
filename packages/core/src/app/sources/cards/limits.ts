// The numbers of one card per title (CORE-20; DESIGN.md §3), as data: measured on Chromium 79 slowed
// 6 times and on the synthetic catalogue, UNVERIFIED on the owner's TV.
import { MB } from '../../../ports/index.ts';
import type { CardLimits } from './types.ts';

/**
 * What the cards may hold, Movies and Series together, by the device's byte guard for one list
 * (`maxCategoryBytes`, 03 §3.7): 10,000 copies on a TV and an iPhone (12 MB), about 12 MB of memory;
 * 20,000 on the Android phone and a computer (32 MB).
 */
export const maxCopiesOf = (maxCategoryBytes: number): number =>
  maxCategoryBytes > 12 * MB ? 20_000 : 10_000;

export const CARD_LIMITS: Omit<CardLimits, 'maxCopies'> = {
  sliceItems: 50,
  sliceMs: 50,
  publishEveryMs: 500,
  overtakeAfterMs: 3_000,
  askNextAfterMs: 1_000,
  askedAtOnce: 4,
};
