// How long another server asks us to wait (RFC 9110 §10.2.3): a provider (CMP-03a), TMDB (CMP-06).

/** `Retry-After` is seconds or a date; undefined for one that is over, or neither. */
export function retryAfterMs(value: string | undefined, now: number): number | undefined {
  if (value === undefined) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  return ms > 0 ? ms : undefined;
}
