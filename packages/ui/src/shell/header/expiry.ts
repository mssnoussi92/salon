// The account's status and expiry in words and shapes (UI-07, US-09; PRD US-09 AC1, AC2; 05 §2.3,
// §4.4, §7.6). Pure: the countdown is CORE-11a's, already corrected for a wrong device clock
// (US-09 AC3) and republished as minutes pass; these only choose the recipe. Never colour alone:
// every chip is a shape and a word (A11Y-05). The header's chip, the Accounts manager's and the
// switcher's rows (US-06, US-07) and the expiry banner on Home (US-09 AC4) all count down here.
import type { Countdown } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import type { StatusBadgeProps } from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';

const MINUTE_MS = 60_000;

/**
 * "3 d 4 h", "23 h 41 min", "41 min": the countdown's two largest units (05 §7.6); its last minute,
 * whole minutes left 0, is "less than a minute", never "0 s". Every sentence takes both after "in".
 * `short`: "< 1 min", where a strip has no room for the words (the phone's header, 05 §4.4).
 */
export function timeLeft(
  { minutesLeft }: Countdown,
  { t, format }: Pick<Translator, 't' | 'format'>,
  short = false,
): string {
  const minutes = minutesLeft ?? 0;
  if (minutes >= 1) return format.duration(minutes * MINUTE_MS);
  return t(short ? 'header.expiry.last.short' : 'header.expiry.last');
}

/**
 * The account has expired: its countdown has run out (before the next check says so, US-09 AC5),
 * or the provider says so, whatever date it gave.
 */
export function hasExpired(status: AccountStatus, countdown: Countdown): boolean {
  return countdown.band === 'expired' || status.state === 'expired';
}

/**
 * The expiry chip (US-09 AC1, AC2; 05 §2.3): within 7 days the neutral clock chip; under 6 h the
 * filled warning chip; under 1 h and once expired the filled danger chip. More than 7 days left,
 * no expiry (`exp_date` null) or an unknown one: no chip.
 */
export function expiryChip(
  countdown: Countdown,
  translator: Pick<Translator, 't' | 'format'>,
  short?: boolean,
): StatusBadgeProps | null {
  switch (countdown.band) {
    case 'week':
      return { kind: 'neutral', icon: 'clock', text: timeLeft(countdown, translator, short) };
    case 'warning':
      return { kind: 'warning', icon: 'warning', text: timeLeft(countdown, translator, short) };
    case 'danger':
      return { kind: 'danger', icon: 'alert', text: timeLeft(countdown, translator, short) };
    case 'expired':
      return { kind: 'danger', icon: 'alert', text: translator.t('header.expired') };
    default:
      return null;
  }
}

/** An account the provider says has expired: its chip reads Expired whatever its date. */
const EXPIRED: Countdown = { band: 'expired', minutesLeft: 0 };

/**
 * The header's chip for the account in use (US-09 AC1, AC2; 05 §4.4): the expiry chip, and
 * `(x) Expired` too when the provider says the account has expired with a date still ahead or no
 * date at all (05 §2.3: "Expired: filled danger chip with the word").
 */
export function accountExpiryChip(
  status: AccountStatus,
  countdown: Countdown,
  translator: Pick<Translator, 't' | 'format'>,
  short?: boolean,
): StatusBadgeProps | null {
  return expiryChip(hasExpired(status, countdown) ? EXPIRED : countdown, translator, short);
}

/**
 * The account's status chip (05 §2.3): `✓ Active`; `(x) Expired`, Banned, Disabled;
 * `? ‹the provider's word›` for a status Salon doesn't know. A countdown that has run out reads
 * Expired even before the next check says so (US-09 AC5).
 */
export function statusChip(
  status: AccountStatus,
  countdown: Countdown,
  { t }: Pick<Translator, 't'>,
): StatusBadgeProps {
  if (hasExpired(status, countdown)) {
    return { kind: 'danger', icon: 'alert', text: t('header.status.expired') };
  }
  switch (status.state) {
    case 'active':
      return { kind: 'success', icon: 'check', text: t('header.status.active') };
    case 'banned':
      return { kind: 'danger', icon: 'alert', text: t('header.status.banned') };
    case 'disabled':
      return { kind: 'danger', icon: 'alert', text: t('header.status.disabled') };
    default: {
      const raw = status.rawState?.trim() ?? '';
      return {
        kind: 'neutral',
        icon: 'question',
        text: raw === '' ? t('header.status.unknown') : raw,
      };
    }
  }
}
