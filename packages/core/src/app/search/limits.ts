// The numbers of the device's search (CORE-16; DESIGN.md §2 to §5), as data.
import type { SearchLimits } from './types.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

export const SEARCH_LIMITS: SearchLimits = {
  pauseMs: 300,
  togetherMs: 400,
  // These two are what the companion takes: `perKind` and `letters` of core/schemas' SEARCH_LIMITS.
  // Read from there, they would bring Valibot into the search's chunk; request.test.ts compares them.
  perKind: 50,
  maxQueryLength: 100,
  accountsAtOnce: 4,
  companionAwayMs: 30 * SECOND,
  indexMaxAgeMs: 24 * 60 * MINUTE,
  pollMs: 3 * SECOND,
  // The companion's own five minutes begin later, once its worker has ended: `cancel` waits for that,
  // 10 s at most. Asked before, it answers as if another screen had stopped the build.
  stoppedRestMs: 5 * MINUTE + 10 * SECOND,
  usualBuildMs: MINUTE,
  promiseMs: 2 * MINUTE,
  longestBuildMs: 5 * MINUTE,
};
