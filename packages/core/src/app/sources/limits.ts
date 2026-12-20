// The limits and settings of several accounts together (ADR-0020 §1.4, §2.4, §2.5, §4.1), as
// data. DESIGN PR (ADR-0020-SOURCES): decided values; round 13 builds the services that read them.
import type { FinderLimits, PoolLimits } from './types.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** At most 4 lookup sessions besides the active one; closed 10 min after their last use. */
export const POOL_LIMITS: PoolLimits = { maxLookupSessions: 4, idleCloseMs: 10 * MINUTE };

/**
 * At most 2 categories per account and lookup (non-negotiable 5); 2 accounts side by side for the
 * manual list; 200 results kept in memory for the contents TTL (12 h, ADR-0007 §3).
 */
export const FINDER_LIMITS: FinderLimits = {
  maxCategoriesPerAccount: 2,
  parallelAccounts: 2,
  maxResults: 200,
  resultTtlMs: 12 * HOUR,
};

/** The device `Setting` record of grouped Live TV (03 §5.2): "Live TV from every account". */
export const GROUPED_LIVE_SETTING = 'live.allAccounts';

/** On by default (ADR-0020 §4.1): OD-14 asks for it, and its cost is bounded. */
export const DEFAULT_GROUPED_LIVE = true;
