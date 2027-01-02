// The limits and settings of several accounts together (ADR-0020 §1.4, §2.4, §2.5, §4.1, §9.1),
// as data. DESIGN PR (ADR-0020-SOURCES): decided values; rounds 13 and 14 build the services that
// read them.
import type { ErrorCode } from '../../domain/index.ts';
import type { AccountsViewMode, FinderLimits, PoolLimits, TurnLimits } from './types.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * At most 4 lookup sessions besides the active one and those a call is running on (`read`); closed
 * 10 min after their last use.
 */
export const POOL_LIMITS: PoolLimits = { maxLookupSessions: 4, idleCloseMs: 10 * MINUTE };

/**
 * How long an account's read keeps its turn, and the most accounts read at once, the late ones
 * included (ADR-0020 §1.6): the household has 22. The scheduler's own numbers are the same.
 */
export const TURN_LIMITS: TurnLimits = { lateMs: 1_000, openAtMost: 24 };

/**
 * At most 2 categories per account and lookup (non-negotiable 5); 6 copies of a channel in an account,
 * which has it in as many qualities (CORE-21c); 200 results kept in memory for the contents TTL (12 h,
 * ADR-0007 §3); an account that didn't answer left alone for as long as one in use elsewhere (§3.3 item 1). Three servers side by side leave one of the data runtime's four requests to
 * the lists that a person opens. The times are CORE-21b's (its brief, §4): one healthy account that has
 * the film is to be found in under 3 s, and to start in under 6 s, whatever the others do. How long an
 * account has to begin to answer stands here alone, `lateMs` while others wait and `answerMs` else:
 * what the owner's TV shows may change them.
 */
export const FINDER_LIMITS: FinderLimits = {
  maxCategoriesPerAccount: 2,
  maxChannelCopies: 6,
  servers: 3,
  serversBesidePicture: 2,
  indexMs: 1_000,
  lateMs: 1_500,
  answerMs: 6_000,
  betterMs: 2_000,
  freshMs: 5 * MINUTE,
  maxResults: 200,
  resultTtlMs: 12 * HOUR,
  silentMs: 5 * MINUTE,
};

/**
 * What says that an account doesn't answer, or refuses, whatever is asked of it (CORE-21). Not the
 * device's own network, its storage, or a title that is gone.
 */
export const SILENT_CODES: readonly ErrorCode[] = [
  'PROVIDER_UNREACHABLE',
  'PROVIDER_DOWN',
  'AUTH_REFUSED',
  'ACCOUNT_EXPIRED',
  'ACCOUNT_DISABLED',
  'ACCOUNT_BUSY',
  'NOT_XTREAM',
];

/**
 * The device `Setting` record of the account chooser's view (ADR-0020 §9.1; 03 §5.2), next to
 * `live.allAccounts`. Never in a route or the library (US-69 AC4).
 */
export const ACCOUNTS_VIEW_SETTING = 'accounts.view';

/** "All accounts" by default (OD-15 item 1). */
export const DEFAULT_ACCOUNTS_VIEW: AccountsViewMode = 'all';

/** The device `Setting` record of grouped Live TV (03 §5.2): "Live TV from every account". */
export const GROUPED_LIVE_SETTING = 'live.allAccounts';

/** On by default (ADR-0020 §4.1): OD-14 asks for it, and its cost is bounded. */
export const DEFAULT_GROUPED_LIVE = true;
