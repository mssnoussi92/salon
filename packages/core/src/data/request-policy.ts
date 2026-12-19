// The request policies of 03 §6.2 as data, one row per op (CORE-06; ADR-0004 §4). The scheduler
// takes a request's timeout, retry count and default lane from its `op`, never from the provider's
// action name, so core/data knows no Xtream endpoint.
import type { OperationId } from '../domain/index.ts';
import type { RequestPriority } from '../ports/index.ts';

export interface RequestPolicy {
  /** The whole exchange, body included. The raw transport enforces it. */
  readonly timeoutMs: number;
  /** Retries after the first attempt, on a network error, a 429 or a 5xx. */
  readonly retries: number;
  /** The lane when the request names none (`HttpRequest.priority`). */
  readonly lane: RequestPriority;
}

/**
 * 03 §6.2, by op. Ops that send no provider request in the data runtime have no row and take
 * {@link FALLBACK_REQUEST_POLICY}; the companion calls (`probe-companion`, `search`, handoff) run on
 * the main thread, outside this scheduler (03 §3.3).
 */
export const REQUEST_POLICIES: Readonly<Partial<Record<OperationId, RequestPolicy>>> = {
  // Account check (login, replace, handoff) and status refresh: never retried (US-55 AC4). A status
  // refresh names the `background` lane; SessionService spaces refreshes 30 s apart (CORE-11a).
  'check-account': { timeoutMs: 10_000, retries: 0, lane: 'user' },
  // Category lists: user, visible or background, from the caller.
  'load-categories': { timeoutMs: 10_000, retries: 3, lane: 'user' },
  // Category contents: none after a byte-limit abort (CATEGORY_TOO_LARGE is never retried).
  'load-category': { timeoutMs: 30_000, retries: 3, lane: 'user' },
  // get_vod_info, get_series_info.
  'load-detail': { timeoutMs: 10_000, retries: 2, lane: 'user' },
  // get_short_epg. "At most 2 at a time" and "off for 1 hour after 3 failures" belong to the
  // repository and the source (US-23 AC3), not here.
  'load-epg': { timeoutMs: 5_000, retries: 0, lane: 'visible' },
  // Stream start. No v0.1 request uses it: resolvePlayback makes no call and the engine loads the
  // stream itself; the row is here so a stream request could never get another op's retries.
  play: { timeoutMs: 15_000, retries: 0, lane: 'user' },
};

/** An op without a row: the account check's policy, the safest one (never retried). */
export const FALLBACK_REQUEST_POLICY: RequestPolicy = {
  timeoutMs: 10_000,
  retries: 0,
  lane: 'user',
};

export function requestPolicy(op: OperationId): RequestPolicy {
  return REQUEST_POLICIES[op] ?? FALLBACK_REQUEST_POLICY;
}

/** The wait before the first retry; it doubles for each next one: 1, 2, 4 s (03 §6.2). */
const FIRST_BACKOFF_MS = 1_000;
/** The longest `Retry-After` the scheduler waits for (03 §6.2). */
export const MAX_RETRY_AFTER_MS = 8_000;
/** Jitter adds up to a quarter of the backoff, never less, so retries of a burst spread out. */
const BACKOFF_JITTER = 0.25;

/**
 * The wait before retry number `retry` (1 for the first): the backoff plus jitter, or the
 * provider's `Retry-After` when that is longer. `undefined` when the provider asked for more than
 * 8 s: the scheduler stops there rather than ask again sooner than it was told.
 * `random` returns a number in [0, 1) (`Math.random`).
 */
export function retryDelayMs(
  retry: number,
  retryAfterMs: number | undefined,
  random: () => number,
): number | undefined {
  if (retryAfterMs !== undefined && retryAfterMs > MAX_RETRY_AFTER_MS) return undefined;
  const backoff = FIRST_BACKOFF_MS * 2 ** (retry - 1);
  const jittered = Math.round(backoff * (1 + BACKOFF_JITTER * random()));
  // `Math.max` with NaN is NaN: a malformed Retry-After counts as none.
  const asked = retryAfterMs !== undefined && retryAfterMs > 0 ? retryAfterMs : 0;
  return Math.max(jittered, asked);
}
