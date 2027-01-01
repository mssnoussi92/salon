// What an account's row says (US-06 AC1; 05 §2.3, §4.4, §7.6): its status chip, its expiry and the
// tertiary note. Pure: the countdown is CORE-11a's, already by the provider's clock (US-09 AC3) and
// republished as minutes pass. The status chip and the countdown chip are the header's recipes
// (UI-07's expiry.ts), so an account reads the same in the header and here; never colour alone.
import type { StatusBadgeProps } from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';
import { expiryChip, statusChip, timeLeft } from '../../shell/header/expiry.ts';
import type { Working } from './accounts-model.ts';
import type { ManagedAccount } from './types.ts';

export interface RowWords {
  readonly status: StatusBadgeProps;
  /** Words, or within 7 days the countdown's chip; none when the expiry isn't known. */
  readonly expiry: string | StatusBadgeProps | undefined;
  /** "Switching…", "Deleting…", "Checking…", "Couldn't check just now" or what to do (tertiary text). */
  readonly note: string | undefined;
}

/**
 * The status chip: the provider's answer (`✓ Active`, `(x) Expired`, Banned, Disabled, `? ‹its
 * word›`), or `(x) Login refused` after a check it refused in this page (05 §4.14.2), or `(x) Login
 * lost` when this device no longer has it (AND-03b).
 */
function statusOf(account: ManagedAccount, t: Translator['t']): StatusBadgeProps {
  const code = account.checkError?.code;
  if (code === 'AUTH_REFUSED' || code === 'STORAGE_LOST') {
    const text = t(code === 'AUTH_REFUSED' ? 'accounts.status.refused' : 'accounts.status.lost');
    return { kind: 'danger', icon: 'alert', text };
  }
  return statusChip(account.status, account.countdown, { t });
}

/**
 * The expiry (05 §4.4): within 7 days the countdown's chip ("◷ 3 d 4 h", warning under 6 h, danger
 * under 1 h); later the date ("Expires 8 Jan, 21:40"); past, the date after the Expired chip ("on
 * 7 Dec, 09:12"); "No expiry"; nothing when the provider didn't say. The rows of the accounts a TV
 * receives say it the same way (US-05a).
 */
export function expiryWords(
  { countdown, status }: Pick<ManagedAccount, 'countdown' | 'status'>,
  { t, format }: Pick<Translator, 't' | 'format'>,
): string | StatusBadgeProps | undefined {
  const at = status.expiresAt;
  switch (countdown.band) {
    case 'never':
      return t('accounts.expiry.never');
    case 'week':
    case 'warning':
    case 'danger':
      return expiryChip(countdown, { t, format }) ?? undefined;
    case 'later':
      return typeof at === 'number'
        ? t('accounts.expiry.on', format.date(at), format.time(at))
        : undefined;
    case 'expired':
      return typeof at === 'number'
        ? t('accounts.expiry.ended', format.date(at), format.time(at))
        : undefined;
    default:
      return undefined;
  }
}

/**
 * The account's state and end in one line, as the wall says them (UI-19a; 05 §4.2, §4.3, §4.4):
 * "Active, ends Tue 8 Dec, 21:40"; within 7 days "Active, ends in 23 h 41 min".
 */
export function wallLine(
  { status, countdown }: Pick<ManagedAccount, 'countdown' | 'status'>,
  state: string,
  { t, format }: Pick<Translator, 't' | 'format'>,
): string {
  const at = status.expiresAt;
  switch (countdown.band) {
    case 'never':
      return t('accounts.wall.never', state);
    case 'week':
    case 'warning':
    case 'danger':
      return t('accounts.wall.in', state, timeLeft(countdown, { t, format }));
    case 'later':
      return typeof at === 'number'
        ? t('accounts.wall.at', state, format.date(at), format.time(at))
        : state;
    case 'expired':
      return typeof at === 'number'
        ? t('accounts.wall.ended', state, format.date(at), format.time(at))
        : state;
    default:
      return state;
  }
}

function noteOf(
  account: ManagedAccount,
  working: Working | null,
  t: Translator['t'],
): string | undefined {
  if (working?.id === account.id) {
    return t(working.kind === 'use' ? 'accounts.switching' : 'accounts.deleting');
  }
  if (account.checking) return t('components.account.checking');
  // A refused login is the status chip's; any other failure left the last answer in place.
  const error = account.checkError;
  if (error?.code === 'STORAGE_LOST') return t('accounts.lost.todo');
  return error === null || error.code === 'AUTH_REFUSED' ? undefined : t('accounts.check.failed');
}

export function rowWords(
  account: ManagedAccount,
  working: Working | null,
  translator: Pick<Translator, 't' | 'format'>,
): RowWords {
  const { t } = translator;
  return {
    status: statusOf(account, t),
    expiry: expiryWords(account, translator),
    note: noteOf(account, working, t),
  };
}
