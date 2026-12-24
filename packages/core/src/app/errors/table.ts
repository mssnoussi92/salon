// The error taxonomy's one table (US-51a; DIAG-03; 03 §6.1; 05 §4.14.2): each AppError code, with
// what the app was doing (its `op`) and what the screen knows, is one condition with its actions,
// as data in one place. The words of each condition are the UI's (`ui/features/errors`): the core
// never produces text for the user (03 §3.1 rule 5). The automatic parts of these rows (US-51b):
// busy's one retry after 3 s is the controller's (PLY-01b), told while it waits (./busy-retry.ts);
// an offline panel tries again by itself once the device is back online (`whenOnline`).
import type { AppError, ErrorCode, OperationId } from '../../domain/index.ts';
import { errorDetailsOf } from './details.ts';
import { NO_PICTURE } from './no-picture.ts';

/**
 * What went wrong, as the household sees it: one row of 05 §4.14.2 each. A code is one condition,
 * except STREAM_FAILED, whose words say whether a film or a channel failed, and whether it had
 * played (BUG-SEEK-1: "This video stopped" never says the stream didn't start), and
 * FORMAT_UNSUPPORTED, whose words name the format only when the format is why (CHORE-CARDS-18).
 */
export const ERROR_CONDITIONS = [
  'login-refused',
  'account-expired',
  'account-disabled',
  'account-busy',
  'provider-unreachable',
  'provider-down',
  'device-offline',
  'not-xtream',
  'format-unsupported',
  /** The sound plays, and this device can't show the picture (CORE-20). */
  'no-picture',
  'title-removed',
  /** A film didn't start. */
  'stream-failed',
  /** A film stopped after its first frame, and recovery's tries failed. */
  'stream-stopped',
  /** A channel didn't start. */
  'channel-failed',
  /** A channel stopped after its first frame, and recovery's tries failed. */
  'channel-stopped',
  'category-too-large',
  'companion-unavailable',
  'code-expired',
  'code-limited',
  'storage-full',
  'storage-lost',
  'data-partial',
  /** Anything else: its words name the operation (03 §6.1, M9). */
  'unknown',
] as const;
export type ErrorCondition = (typeof ERROR_CONDITIONS)[number];

/**
 * The next steps a message can offer (05 §4.14.2), in no order. A screen offers those it can do;
 * the others are left out (Replace arrives with US-08, Switch account with US-07, Check account
 * with US-50, Save anyway with US-04, Next channel with US-24, Open in another app with US-45).
 */
export const ERROR_ACTIONS = [
  'retry',
  'back',
  /** The account's details again (US-08 replace in place). */
  'replace',
  /** Another saved account (US-07); only when one is Active (US-51 AC2). */
  'switch-account',
  /** The account's status (US-50). */
  'check-account',
  /** The login form's server field (NOT_XTREAM, US-04 AC5). */
  'edit-address',
  /** The login form, still filled (US-04 AC2). */
  'edit-details',
  /** The check card's "Save anyway" (US-04 AC4). */
  'save-anyway',
  'next-channel',
  /** Open in VLC, in another app, or Copy link, per device (US-45). */
  'open-external',
  'clear-cache',
  'reload',
  /** v0.2 handoff. */
  'new-code',
  /** v0.2, TV only, with the companion. */
  'receive-from-phone',
] as const;
export type ErrorAction = (typeof ERROR_ACTIONS)[number];

/**
 * Where a message shows, from its op (05 §4.14.1): `check`, the login form and the check card
 * (US-04); `play`, the player's panel in place of the picture; `area`, a panel in place of what
 * didn't load (a list, a category, a detail page's extra part) or anything else.
 */
export type ErrorPlace = 'check' | 'play' | 'area';

const CHECK_OPS: readonly OperationId[] = ['check-account', 'save-account', 'replace-account'];
const PLAY_OPS: readonly OperationId[] = ['play', 'open-external'];

export function placeOf(op: OperationId): ErrorPlace {
  if (CHECK_OPS.includes(op)) return 'check';
  return PLAY_OPS.includes(op) ? 'play' : 'area';
}

/** 03 §6.1 "Automatic retry": ACCOUNT_BUSY's one retry after 3 s (the controller runs it). */
export interface AutoRetry {
  readonly afterMs: number;
  readonly times: number;
}

/** One code's row (03 §6.1, 05 §4.14.2). */
export interface ErrorRow {
  readonly condition: ErrorCondition;
  /**
   * In a panel in place and in the player (03 §6.1 "Actions offered"), in order: the first one
   * shown takes the focus. The player adds Back last: its panel stands for the whole screen.
   */
  readonly actions: readonly ErrorAction[];
  /** On the account check (US-04), when they differ. */
  readonly check?: readonly ErrorAction[];
  readonly autoRetry?: AutoRetry;
  /** 03 §6.1 "Waits for the `online` event": the screen's Try again, once the device is back. */
  readonly whenOnline?: true;
}

/** An account the provider turned down: put right, or use another (US-51 AC2), or look again. */
const ACCOUNT_ACTIONS = ['replace', 'switch-account', 'check-account', 'retry'] as const;
/** On the account check, the form stays filled (US-04 AC2, AC3): change it, or use another. */
const ACCOUNT_CHECK = ['edit-details', 'switch-account'] as const;
/** The provider didn't answer, or answered with an error: try again, or keep it (US-04 AC4). */
const UNANSWERED_CHECK = ['retry', 'save-anyway', 'edit-details'] as const;

/**
 * The table. Every code has a row, so a new code (a contract PR) fails the type check here until
 * it has one (07 §7.2 rule 7).
 */
export const ERROR_TABLE: Readonly<Record<ErrorCode, ErrorRow>> = {
  AUTH_REFUSED: { condition: 'login-refused', actions: ACCOUNT_ACTIONS, check: ACCOUNT_CHECK },
  ACCOUNT_EXPIRED: {
    condition: 'account-expired',
    actions: ['replace', 'receive-from-phone', 'switch-account', 'check-account', 'retry'],
    check: ACCOUNT_CHECK,
  },
  ACCOUNT_DISABLED: {
    condition: 'account-disabled',
    actions: ACCOUNT_ACTIONS,
    check: ACCOUNT_CHECK,
  },
  ACCOUNT_BUSY: {
    condition: 'account-busy',
    actions: ['retry', 'switch-account'],
    check: ['retry', 'edit-details', 'switch-account'],
    autoRetry: { afterMs: 3000, times: 1 },
  },
  PROVIDER_UNREACHABLE: {
    condition: 'provider-unreachable',
    actions: ['retry'],
    check: UNANSWERED_CHECK,
  },
  PROVIDER_DOWN: {
    condition: 'provider-down',
    actions: ['retry'],
    check: UNANSWERED_CHECK,
  },
  DEVICE_OFFLINE: {
    condition: 'device-offline',
    actions: ['retry'],
    check: ['retry', 'edit-details'],
    whenOnline: true,
  },
  NOT_XTREAM: {
    condition: 'not-xtream',
    actions: ['retry'],
    check: ['edit-address'],
  },
  // Another app first (05 §4.14.2), then Try here anyway (US-28 AC4: the user can always try).
  FORMAT_UNSUPPORTED: {
    condition: 'format-unsupported',
    actions: ['open-external', 'retry', 'back'],
  },
  TITLE_REMOVED: { condition: 'title-removed', actions: ['back'] },
  STREAM_FAILED: { condition: 'stream-failed', actions: ['retry', 'next-channel', 'back'] },
  COMPANION_UNAVAILABLE: { condition: 'companion-unavailable', actions: ['retry'] },
  HANDOFF_CODE_EXPIRED: { condition: 'code-expired', actions: ['new-code'] },
  HANDOFF_RATE_LIMITED: { condition: 'code-limited', actions: ['new-code'] },
  STORAGE_FULL: {
    condition: 'storage-full',
    actions: ['clear-cache', 'retry'],
    check: ['retry', 'edit-details'],
  },
  STORAGE_LOST: {
    condition: 'storage-lost',
    actions: ['reload'],
    check: ['retry', 'edit-details'],
  },
  CATEGORY_TOO_LARGE: { condition: 'category-too-large', actions: ['back'] },
  DATA_PARTIAL: { condition: 'data-partial', actions: ['retry'] },
  UNKNOWN: {
    condition: 'unknown',
    actions: ['retry', 'back'],
    check: ['retry', 'edit-details'],
  },
};

/** What the screen knows that the AppError doesn't. Everything is optional. */
export interface ErrorContext {
  /** STREAM_FAILED after the first frame: recovery's tries failed (BUG-SEEK-1). */
  readonly afterPlay?: boolean;
  /** A live channel: its words, and Next channel (05 §4.14.2). */
  readonly live?: boolean;
  /** TV mode: the byte guard's words name the TV; Receive from phone is a TV's. */
  readonly tv?: boolean;
  /** Another saved account is Active: Switch account shows (US-51 AC2). */
  readonly canSwitch?: boolean;
  /** The companion answers (v0.2): Receive from phone shows, on TV. */
  readonly companion?: boolean;
  /** The account check's expiry (epoch ms; null = no expiry): "This account expired on ‹date›". */
  readonly expiresAt?: number | null;
  /** The streams at a time the account check reports, a hint (OD-10): "the account reports ‹1›". */
  readonly maxConnections?: number;
  /** The container a format failure was about, `mkv` (US-28, US-51b). */
  readonly container?: string;
}

/** What a condition's words are written from (no text: the UI formats it). */
export interface ErrorFacts {
  readonly place: ErrorPlace;
  readonly tv: boolean;
  readonly live: boolean;
  readonly httpStatus?: number;
  readonly expiresAt?: number;
  readonly maxConnections?: number;
  readonly container?: string;
}

/** An AppError read through the table: what to say and what to offer. */
export interface ErrorDescription {
  readonly code: ErrorCode;
  readonly op: OperationId;
  readonly place: ErrorPlace;
  readonly condition: ErrorCondition;
  /** In order, the first shown takes the focus; a screen shows those it can do. */
  readonly actions: readonly ErrorAction[];
  readonly autoRetry: AutoRetry | null;
  /**
   * Try again by itself once the device is back online (03 §6.1), where the screen offers Try
   * again. Never on the account check: it is never retried by itself (03 §6.2).
   */
  readonly whenOnline: boolean;
  readonly facts: ErrorFacts;
  /** The technical line behind Details: "PROVIDER_DOWN · check-account · HTTP 521". */
  readonly details: string;
}

const STREAM_CONDITIONS = {
  film: { before: 'stream-failed', after: 'stream-stopped' },
  live: { before: 'channel-failed', after: 'channel-stopped' },
} as const satisfies Record<string, Record<string, ErrorCondition>>;

function conditionOf({ code, details }: AppError, context: ErrorContext): ErrorCondition {
  if (code === 'FORMAT_UNSUPPORTED' && details === NO_PICTURE) return 'no-picture';
  if (code !== 'STREAM_FAILED') return ERROR_TABLE[code].condition;
  return STREAM_CONDITIONS[context.live === true ? 'live' : 'film'][
    context.afterPlay === true ? 'after' : 'before'
  ];
}

/** Whether `action` can show in this context, whatever the screen can do. */
function allowed(action: ErrorAction, context: ErrorContext): boolean {
  switch (action) {
    case 'switch-account':
      return context.canSwitch === true;
    case 'receive-from-phone':
      return context.tv === true && context.companion === true;
    case 'next-channel':
      return context.live === true;
    default:
      return true;
  }
}

function factsOf(error: AppError, place: ErrorPlace, context: ErrorContext): ErrorFacts {
  const facts: { -readonly [K in keyof ErrorFacts]: ErrorFacts[K] } = {
    place,
    tv: context.tv === true,
    live: context.live === true,
  };
  if (error.httpStatus !== undefined) facts.httpStatus = error.httpStatus;
  if (typeof context.expiresAt === 'number') facts.expiresAt = context.expiresAt;
  if (context.maxConnections !== undefined && context.maxConnections > 0) {
    facts.maxConnections = context.maxConnections;
  }
  if (context.container !== undefined && context.container !== '') {
    facts.container = context.container;
  }
  return facts;
}

/** An AppError through the table (03 §6.1 "code + op"), for the screen that shows it. */
export function describeError(error: AppError, context: ErrorContext = {}): ErrorDescription {
  const row = ERROR_TABLE[error.code];
  const place = placeOf(error.op);
  const listed: readonly ErrorAction[] =
    place === 'check' ? (row.check ?? row.actions) : row.actions;
  // The player's panel stands for the whole screen: Back is always its last way out.
  const all: readonly ErrorAction[] =
    place === 'play' && !listed.includes('back') ? [...listed, 'back'] : listed;
  const actions = all.filter((action) => allowed(action, context));
  return {
    code: error.code,
    op: error.op,
    place,
    condition: conditionOf(error, context),
    actions,
    autoRetry: row.autoRetry ?? null,
    whenOnline: row.whenOnline === true && place !== 'check',
    facts: factsOf(error, place, context),
    details: errorDetailsOf(error),
  };
}
