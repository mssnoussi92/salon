// What **Details** shows under an error (US-51a; 05 §4.14.1; US-51 AC3, SEC-02): the technical
// part for the owner, "PROVIDER_DOWN · check-account · HTTP 521". Built from the AppError's closed
// fields only. Its own `details` is already redacted by its producer (03 §6.1), and the producers
// keep it to fixed words ("html", "invalid-id"). It is masked here again, so a credential or a
// stream URL a producer lets slip doesn't reach the screen:
// 1. by the CORE-03 redactor's pattern rules, which know Xtream's shapes: the values of
//    `username`, `password`, `token` and `lvtoken` in a query, a form body, JSON or prose
//    (`username=USER password=PASS`); stream paths (`/movie/<u>/<p>/…`); URL user-info;
// 2. then here: any URL, `a@b`, a dotted host, an IPv4 address.
// Neither sees a bare user name or password with no key or path around it: only the redactor's
// rule 1, which holds the saved accounts' secrets, does, and it lives with the logger. Producers
// never put one in `details` (03 §6.1).
import type { AppError } from '../../domain/index.ts';
import type { Redactor } from '../../ports/index.ts';
import { MASK, createRedactor } from '../diagnostics/redactor.ts';

/** The error's own details are short words; anything longer is cut (a stray message, a dump). */
const MAX_DETAILS = 80;

/** The redactor with no secrets, for its pattern rules (2 to 4). Made on first use. */
let patterns: Redactor | undefined;

/**
 * Masked after the redactor, in this order: a URL (`http://…`, any scheme, to the next space),
 * user-info or an e-mail (`a@b`), a host with a dot and a letter label (`provider.example:8080`),
 * an IPv4 address with an optional port. No lookbehind (iOS Safari 16.0 to 16.3, 04 §1.6).
 */
const LEAKS: readonly RegExp[] = [
  /[a-z][a-z0-9+.-]*:\/\/\S*/gi,
  /\S+@\S+/g,
  /\b(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*(?::\d+)?(?:\/\S*)?/gi,
  /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\S*)?/g,
];

/** The error's own details, with anything URL-, credential-, host- or address-like masked. */
export function maskDetails(text: string): string {
  if (patterns === undefined) patterns = createRedactor();
  let safe = patterns.redact(text);
  for (const leak of LEAKS) safe = safe.replace(leak, MASK);
  safe = safe.replace(/\s+/g, ' ').trim();
  return safe.length > MAX_DETAILS ? `${safe.slice(0, MAX_DETAILS - 1)}…` : safe;
}

/** The size the byte guard stopped at, in whole megabytes (ADR-0004 §7). */
function megabytes(bytes: number): string {
  return `${String(Math.max(1, Math.round(bytes / 1e6)))} MB`;
}

/**
 * The Details line: the code, the operation, then what the error carries (HTTP status, the
 * provider's Retry-After, the byte guard's size, the items skipped, its own details). Never a
 * credential, a host or a URL (US-51 AC3).
 */
export function errorDetailsOf(error: AppError): string {
  const parts: string[] = [error.code, error.op];
  if (error.httpStatus !== undefined) parts.push(`HTTP ${String(error.httpStatus)}`);
  if (error.retryAfterMs !== undefined) {
    parts.push(`retry-after ${String(Math.round(error.retryAfterMs / 1000))} s`);
  }
  if (error.approxBytes !== undefined) parts.push(megabytes(error.approxBytes));
  if (error.skipped !== undefined) parts.push(`${String(error.skipped)} skipped`);
  if (error.details !== undefined) {
    const own = maskDetails(error.details);
    if (own !== '') parts.push(own);
  }
  return parts.join(' · ');
}
