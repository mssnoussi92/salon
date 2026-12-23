// What an account's Status says (US-50 AC1–AC2; 05 §2.3, §4.13, §7.6), row by row, in 05's order:
// status (and Trial) · expires, with the countdown · screens, with the ones in use when the
// provider says · formats · created · the server's time zone and time · server · user · last
// checked. Pure: the countdown is CORE-11a's, by the provider's clock (US-09 AC3); a row the
// provider gave nothing for is left out, never shown empty. The status chip and the countdown chip
// are the header's recipes (UI-07's expiry.ts, through the manager's row words), so an account
// reads the same everywhere; never colour alone. The server and the user come partly hidden
// (`http://pro•••:8080`, `US•••`, 05 P8); a password is never there to show.
import type { StatusBadgeProps } from '../../components/badges.tsx';
import type { Translator } from '../../i18n/types.ts';
import { expiryChip, timeLeft } from '../../shell/header/expiry.ts';
import { rowWords } from './row-words.ts';
import type { ManagedAccount } from './types.ts';

const MINUTE_MS = 60_000;

type StatusFactId =
  'status' | 'expires' | 'screens' | 'formats' | 'created' | 'time' | 'server' | 'user' | 'checked';

/** One row: a label, then its value's words, chips, or both. */
export interface StatusFact {
  readonly id: StatusFactId;
  readonly label: string;
  /** The value's words; null while it is read (a text bar); none when the chips say it all. */
  readonly value?: string | null;
  /** On the value's line: the status and Trial chips (05 §2.3). */
  readonly chips?: readonly StatusBadgeProps[];
  /** Under the value: the countdown (a chip within 7 days, words later), the screens in use. */
  readonly more?: string | StatusBadgeProps;
  /** An address, a code or a time zone: left to right in every language (05 §7.7). */
  readonly ltr?: boolean;
}

export interface StatusFactsInput {
  readonly account: ManagedAccount;
  /** `US•••`; undefined while it is read; null when no login is stored. */
  readonly user: string | null | undefined;
  /** The Clock's now (the device's time). */
  readonly now: number;
}

/** One formatter per time zone, made on first use (a TV pays for each one it makes). */
const ZONE_FORMATS = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormat(zone: string): Intl.DateTimeFormat | null {
  if (!ZONE_FORMATS.has(zone)) {
    let made: Intl.DateTimeFormat | null = null;
    try {
      made = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      // Not a time zone this engine knows ("GMT+1" from a panel): the zone's name alone.
    }
    ZONE_FORMATS.set(zone, made);
  }
  return ZONE_FORMATS.get(zone) ?? null;
}

/**
 * "21:40" in the server's time zone, by the server's clock (US-09 AC3: the device's time plus the
 * offset the last check measured); null when this engine can't tell the time in that zone.
 */
function zoneTime(zone: string, at: number, format: Translator['format']): string | null {
  const intl = zoneFormat(zone);
  if (intl === null) return null;
  const parts = intl.formatToParts(at);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  // The zone's hours and minutes on a day without a clock change, in the catalogue's format.
  return format.time(new Date(2000, 0, 1, hour % 24, minute).getTime());
}

/** The expiry (05 §4.13: "Tue 8 Dec 2026, 21:40 / in 23 h 41 min"), or "No expiry". */
function expiryFact(
  account: ManagedAccount,
  translator: Pick<Translator, 't' | 'format'>,
): StatusFact | null {
  const { t, format } = translator;
  const { countdown, status } = account;
  const label = t('accounts.status.expires');
  if (countdown.band === 'never') {
    return { id: 'expires', label, value: t('accounts.expiry.never') };
  }
  const at = status.expiresAt;
  if (typeof at !== 'number') return null;
  const value = t('accounts.status.at', format.dateWithYear(at), format.time(at));
  switch (countdown.band) {
    case 'week':
    case 'warning':
    case 'danger': {
      const chip = expiryChip(countdown, translator);
      return chip === null
        ? { id: 'expires', label, value }
        : { id: 'expires', label, value, more: chip };
    }
    case 'later':
      return {
        id: 'expires',
        label,
        value,
        more: t('accounts.status.expires.in', timeLeft(countdown, translator)),
      };
    default:
      // Expired: the status chip says so.
      return { id: 'expires', label, value };
  }
}

/** "Just now", "2 min ago", "yesterday"; "Not checked yet" for an account saved unchecked. */
function checkedWords(
  checkedAt: number,
  now: number,
  { t, format }: Pick<Translator, 't' | 'format'>,
): string {
  if (checkedAt <= 0) return t('accounts.status.checked.never');
  if (now - checkedAt < MINUTE_MS) return t('accounts.status.checked.now');
  return format.relative(checkedAt, now);
}

export function statusFacts(
  input: StatusFactsInput,
  translator: Pick<Translator, 't' | 'format'>,
): readonly StatusFact[] {
  const { t, format } = translator;
  const { account, user, now } = input;
  const { status } = account;
  const facts: StatusFact[] = [];

  // The status chip as the manager's row has it ("Login refused" after a refused check), and Trial.
  const chips: StatusBadgeProps[] = [rowWords(account, null, translator).status];
  if (status.isTrial === true) {
    chips.push({ kind: 'neutral', icon: 'clock', text: t('accounts.status.trial') });
  }
  facts.push({ id: 'status', label: t('accounts.status.status'), chips });

  const expiry = expiryFact(account, translator);
  if (expiry !== null) facts.push(expiry);

  // OD-10: what the account reports is a hint, not a limit; `active_cons` for information only
  // (OD-08, G0-13): the provider's word, never the app's.
  const screens = status.maxConnections;
  if (screens !== undefined && screens > 0) {
    const inUse = status.activeConnections;
    facts.push({
      id: 'screens',
      label: t('accounts.status.screens'),
      value: t('accounts.status.screens.value', format.number(screens)),
      ...(inUse === undefined
        ? {}
        : { more: t('accounts.status.screens.active', format.number(inUse)) }),
    });
  }

  const formats = status.allowedFormats;
  if (formats !== undefined && formats.length > 0) {
    facts.push({
      id: 'formats',
      label: t('accounts.status.formats'),
      value: formats.join(', '),
      ltr: true,
    });
  }

  if (status.createdAt !== undefined) {
    facts.push({
      id: 'created',
      label: t('accounts.status.created'),
      value: format.dateWithYear(status.createdAt),
    });
  }

  const zone = status.serverTimezone?.trim() ?? '';
  if (zone !== '') {
    const time = zoneTime(zone, now + (status.clockOffsetMs ?? 0), format);
    facts.push({
      id: 'time',
      label: t('accounts.status.time'),
      value: time === null ? zone : t('accounts.status.time.value', zone, time),
      ltr: true,
    });
  }

  facts.push({
    id: 'server',
    label: t('accounts.status.server'),
    value: account.maskedHost,
    ltr: true,
  });
  if (user !== null) {
    facts.push({ id: 'user', label: t('accounts.status.user'), value: user ?? null, ltr: true });
  }
  facts.push({
    id: 'checked',
    label: t('accounts.status.checked'),
    value: checkedWords(status.checkedAt, now, translator),
  });
  return facts;
}
