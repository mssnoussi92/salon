// The companion's web side (CORE-12; 03 §3.4.7 `companionBaseUrl`, §4.1; ADR-0003): where it is
// (the page's own origin, `/api/v1`, which answers 404 in v0.1), where it has an account's index
// (CMP-05), and when the client asks: once, after the first paint, so the first screen never waits
// for it.
import type { IndexPlace } from '@salon/core/data';
import type { Account } from '@salon/core/domain';
import type { Clock, Unsubscribe } from '@salon/core/ports';

/** `Platform.companionBaseUrl()` on the web: same origin, so no new host (US-58 AC1). */
export const WEB_COMPANION_BASE_URL = '/api/v1';

/** Undefined until a build's answer has put an index in the account's record (CORE-16). */
export function indexPlaceOf(
  account: Pick<Account, 'indexRef'> | undefined,
): IndexPlace | undefined {
  const indexId = account?.indexRef?.indexId;
  return indexId === undefined ? undefined : { baseUrl: WEB_COMPANION_BASE_URL, indexId };
}

/**
 * Runs `fn` once, after the next frame has been painted: a frame callback runs before its paint,
 * and a timer it sets runs after it. A hidden tab paints nothing, so it waits until it is shown.
 * The returned function cancels it while it hasn't run.
 */
export function afterFirstPaint(
  frame: (fn: () => void) => void,
  clock: Pick<Clock, 'after'>,
  fn: () => void,
): Unsubscribe {
  let cancelled = false;
  let stopTimer: Unsubscribe = () => undefined;
  frame(() => {
    if (!cancelled) stopTimer = clock.after(0, fn);
  });
  return () => {
    cancelled = true;
    stopTimer();
  };
}
