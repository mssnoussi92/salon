// The expiry countdown and the host as screens show it (CORE-11a; US-09 AC1–AC3; UX §1, §2.3).
// Pure: the session service passes the provider's time and republishes as minutes pass.
import { splitSourceKey, type AccountStatus, type SourceKey } from '../../domain/index.ts';
import type { Countdown } from './types.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Under this: the red chip (US-09 AC1). */
const DANGER_MS = HOUR_MS;
/** Under this: the amber chip and the banner (US-09 AC1, AC4). */
const WARNING_MS = 6 * HOUR_MS;
/** Within this: the header chip (US-09 AC1). */
const WEEK_MS = 7 * 24 * HOUR_MS;

/**
 * The countdown of `status` at `serverNow`, the provider's time now (epoch ms): the device's time
 * corrected by the offset the last check measured (US-09 AC3).
 */
export function countdownOf(status: AccountStatus, serverNow: number): Countdown {
  const { expiresAt } = status;
  if (expiresAt === null) return { band: 'never', minutesLeft: null };
  if (expiresAt === undefined) return { band: 'unknown', minutesLeft: null };
  const left = expiresAt - serverNow;
  if (left <= 0) return { band: 'expired', minutesLeft: 0 };
  const minutesLeft = Math.floor(left / MINUTE_MS);
  if (left < DANGER_MS) return { band: 'danger', minutesLeft };
  if (left < WARNING_MS) return { band: 'warning', minutesLeft };
  return { band: left <= WEEK_MS ? 'week' : 'later', minutesLeft };
}

/** Milliseconds until the countdown's minute changes; null when it doesn't change any more. */
export function nextMinuteIn(status: AccountStatus, serverNow: number): number | null {
  const { expiresAt } = status;
  if (typeof expiresAt !== 'number' || expiresAt <= serverNow) return null;
  // Rounded down, the minute shown drops 1 ms after the rest of the current minute is gone.
  return ((expiresAt - serverNow) % MINUTE_MS) + 1;
}

/** The characters of a host kept before the dots (UX §1: `http://pro•••:8080`). */
const KEPT = 3;

/** `scheme://` + the host's first characters + `•••` + `:port`: never the whole host on a screen. */
export function maskHost(sourceKey: SourceKey): string {
  const parts = splitSourceKey(sourceKey);
  // A SourceKey is built by sourceKeyOf, so it always splits; the fallback shows nothing of it.
  if (parts === null) return '•••';
  const kept = parts.host.slice(0, Math.min(KEPT, parts.host.length - 1));
  return `${parts.scheme}://${kept}•••:${parts.port}`;
}
