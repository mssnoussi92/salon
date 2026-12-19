// The account's status and expiry in words and shapes (UI-07; PRD US-09 AC1, AC2; 05 §2.3, §4.4,
// §7.6). Pure: the countdown is CORE-11a's, already corrected for a wrong device clock (US-09 AC3)
// and republished as minutes pass; these only choose the recipe. Never colour alone: every chip
// is a shape and a word (A11Y-05).
import type { Countdown } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import type { StatusBadgeProps } from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';

const MINUTE_MS = 60_000;

/** "3 d 4 h", "23 h 41 min", "41 min": the countdown's two largest units (05 §7.6). */
function left(countdown: Countdown, format: Translator['format']): string {
  return format.duration((countdown.minutesLeft ?? 0) * MINUTE_MS);
}

/**
 * The header's expiry chip (US-09 AC1, AC2; 05 §2.3): within 7 days the neutral clock chip; under
 * 6 h the filled warning chip; under 1 h and once expired the filled danger chip. More than 7 days
 * left, no expiry (`exp_date` null) or an unknown one: no chip.
 */
export function expiryChip(
  countdown: Countdown,
  { t, format }: Pick<Translator, 't' | 'format'>,
): StatusBadgeProps | null {
  switch (countdown.band) {
    case 'week':
      return { kind: 'neutral', icon: 'clock', text: left(countdown, format) };
    case 'warning':
      return { kind: 'warning', icon: 'warning', text: left(countdown, format) };
    case 'danger':
      return { kind: 'danger', icon: 'alert', text: left(countdown, format) };
    case 'expired':
      return { kind: 'danger', icon: 'alert', text: t('header.expired') };
    default:
      return null;
  }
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
  if (countdown.band === 'expired' || status.state === 'expired') {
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
