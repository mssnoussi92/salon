// `Retry-After` (RFC 9110 §10.2.3) as `HttpResponse.retryAfterMs` (03 §6.2). Browser fetch reads it
// only when the provider lists it in `Access-Control-Expose-Headers`; the scheduler honours it up
// to 8 s and otherwise backs off 1, 2, 4 s (CORE-06). CORE-04d (L2).

/** Whole seconds: `120`. */
const DELAY_SECONDS = /^\d+$/;
/** The three HTTP-date forms all start with the day's name: `Sun, 06 Nov 1994 08:49:37 GMT`. */
const HTTP_DATE = /^[A-Za-z]{3,9},? /;

/**
 * The wait the header asks for, in ms from `now` (epoch ms): `delay-seconds`, or an HTTP-date,
 * which counts from the device's wall clock and is never less than 0. Undefined when the header is
 * absent (or not exposed: `Headers.get` gives null) or unreadable.
 */
export function retryAfterMs(value: string | null, now: number): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  if (DELAY_SECONDS.test(text)) return Number(text) * 1000;
  if (!HTTP_DATE.test(text)) return undefined;
  const at = Date.parse(text);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}
