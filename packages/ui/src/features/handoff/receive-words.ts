// What Receive from my phone says (US-05a; 05 §4.3.1's table and frames, §2.3, §7.6), pure: the
// code in two groups, the time left, the QR code's address, each row's result, expiry and line,
// the offer to replace, the main button and the toast after Keep. Never colour alone: a result is a
// shape and a word (05 §2.3). Nothing here reads a credential: CORE-17's rows hold none.
import { describeError, type KeepOutcome, type ReceivedAccount } from '@salon/core/app';
import type { ReceivedCounts, ReplaceOffer } from '@salon/core/app';
import type { StatusBadgeProps } from '../../components/badges.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { statusChip, timeLeft } from '../../shell/header/expiry.ts';
import { expiryWords, wallLine } from '../accounts/row-words.ts';
import { errorWords } from '../errors/words.ts';
import { placeWords, type PlaceWords } from './here.ts';

type Words = Pick<Translator, 't' | 'format'>;

/** `482913` → `['482', '913']` (05 §4.3.1: "the 6-digit code in two groups"). */
export function codeGroups(code: string): readonly [string, string] {
  const half = Math.ceil(code.length / 2);
  return [code.slice(0, half), code.slice(half)];
}

/** The time left, in minutes, then in seconds under one: "9 min left", "40 s left". */
export function timeLeftOf(seconds: number, { t }: Pick<Translator, 't'>): string {
  const whole = Math.max(0, Math.floor(seconds));
  return whole < 60
    ? t('handoff.receive.left.seconds', whole)
    : t('handoff.receive.left', Math.floor(whole / 60));
}

/**
 * What the QR code opens (ADR-0012 §5): the send page of the same channel's tailnet origin, the
 * code filled in. Null without an origin, or with one that isn't an `http://` address (ADR-0013:
 * plain HTTP is the baseline; anything else isn't the app's).
 */
export function sendAddress(tailnet: string | null, code: string): string | null {
  if (tailnet === null) return null;
  const origin = tailnet.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/?#\s]+$/i.test(origin)) return null;
  return `${origin}/#/send?code=${encodeURIComponent(code)}`;
}

/** A row's result as a chip (05 §4.3.1 "A result"); null while it is checked (the words alone). */
export function resultChip(row: ReceivedAccount, words: Words): StatusBadgeProps | null {
  const { t } = words;
  switch (row.result) {
    case 'checking':
      return null;
    case 'active':
      return { kind: 'success', icon: 'check', text: t('handoff.receive.result.active') };
    case 'expired':
      return { kind: 'danger', icon: 'alert', text: t('handoff.receive.result.expired') };
    case 'disabled':
      return { kind: 'danger', icon: 'alert', text: t('handoff.receive.result.disabled') };
    case 'refused':
      return { kind: 'danger', icon: 'alert', text: t('handoff.receive.result.refused') };
    case 'not-xtream':
      return { kind: 'danger', icon: 'alert', text: t('handoff.receive.result.notxtream') };
    case 'no-answer':
      return { kind: 'neutral', icon: 'question', text: t('handoff.receive.result.noanswer') };
    default:
      // A word Salon doesn't know: `? ‹the provider's word›`, as the header shows it (05 §2.3).
      return row.status === null || row.countdown === null
        ? { kind: 'neutral', icon: 'question', text: t('header.status.unknown') }
        : statusChip(row.status, row.countdown, { t });
  }
}

/** The expiry once the provider said (05 §4.3.1 frames: "◷ 23 h 41 min", "on 7 Dec, 09:12"). */
export function rowExpiry(row: ReceivedAccount, words: Words): string | StatusBadgeProps | null {
  const { status, countdown } = row;
  if (status === null || countdown === null) return null;
  return expiryWords({ status, countdown }, words) ?? null;
}

/** Words that start a line, inside a sentence. */
const inside = (words: string): string => `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

/** What the wall says of the focused row: "Trial Tuesday, active, ends in 23 h 41 min". */
export function rowSays(row: ReceivedAccount, words: Words): string {
  const { t } = words;
  const state = resultChip(row, words)?.text ?? t('handoff.receive.result.checking');
  const { status, countdown } = row;
  const line =
    status === null || countdown === null ? state : wallLine({ status, countdown }, state, words);
  return `${isolate(row.nickname)}, ${inside(line)}`;
}

/** Why a row can't be kept, per result (05 §4.3.1 "Can't be kept"). */
const CANNOT: Partial<Record<ReceivedAccount['result'], MessageKey>> = {
  expired: 'handoff.receive.cannot.expired',
  disabled: 'handoff.receive.cannot.disabled',
  refused: 'handoff.receive.cannot.refused',
  'not-xtream': 'handoff.receive.cannot.notxtream',
};

/**
 * The line under a row (05 §4.3.1's table): what Keep does with it, or why it can't be kept. An
 * account already here whose check failed, or got no answer, says that one stays as it is.
 */
export function rowLine(
  row: ReceivedAccount,
  translator: Translator,
  say: PlaceWords = placeWords('tv', translator),
): string {
  const { t } = translator;
  if (row.kept) return say('kept');
  if (row.saveError !== null) {
    const title = errorWords(describeError(row.saveError, { tv: false }), translator).title;
    return t('handoff.receive.notsaved', title);
  }
  const match = row.updates !== null;
  const cannot = CANNOT[row.result];
  if (cannot !== undefined) {
    return match ? `${t(cannot)}. ${say('stays')}` : t(cannot);
  }
  if (row.result === 'no-answer') {
    return match ? say('stays') : t('handoff.receive.anyway');
  }
  return match ? say('updates') : t('handoff.receive.new');
}

/** The offer's box: "Replace “Trial Monday” (expired) with this account" (ADR-0012 §10). */
export function offerText(offer: ReplaceOffer, words: Words): string {
  const { t } = words;
  let why: string;
  switch (offer.why) {
    case 'expiring':
      why = t('handoff.receive.offer.expiring', timeLeft(offer.countdown, words));
      break;
    case 'disabled':
      why = t('handoff.receive.offer.disabled');
      break;
    case 'refused':
      why = t('handoff.receive.offer.refused');
      break;
    case 'lost':
      // As its row in Accounts says it.
      why = inside(t('accounts.status.lost'));
      break;
    default:
      why = t('handoff.receive.offer.expired');
  }
  return t('handoff.receive.offer', isolate(offer.nickname), why);
}

/** The main button (05 §4.3.1): what it does, and whether it does anything now. */
export interface KeepButton {
  readonly label: string;
  /** Nothing is ticked: the button says why (it keeps the focus). */
  readonly reason?: string;
  /** A ticked row is still checked: the button waits, focused, and does nothing. */
  readonly waiting: boolean;
}

export function keepButton(counts: ReceivedCounts, words: Pick<Translator, 't'>): KeepButton {
  const { t } = words;
  if (counts.waiting) {
    return {
      label: t('handoff.receive.keep.checking', counts.answered, counts.total),
      waiting: true,
    };
  }
  if (counts.ticked === 0) {
    return {
      label: t('handoff.receive.keep.none'),
      reason: t('handoff.receive.keep.none.reason'),
      waiting: false,
    };
  }
  return { label: t('handoff.receive.keep', counts.ticked), waiting: false };
}

/**
 * The toast after Keep (US-05 AC11; 05 §4.3.1): "3 accounts saved, 1 updated." A replaced account
 * counts as updated: the saved account took the new login in place. Null when nothing was saved.
 */
export function toastText(outcome: KeepOutcome, words: Pick<Translator, 't'>): string | null {
  const { t } = words;
  const updated = outcome.updated + outcome.replaced;
  if (outcome.saved > 0 && updated > 0) {
    return t('handoff.receive.toast.both', outcome.saved, updated);
  }
  if (outcome.saved > 0) return t('handoff.receive.toast.saved', outcome.saved);
  if (updated > 0) return t('handoff.receive.toast.updated', updated);
  return null;
}

/** The names the notice says; the others are counted. */
const NAMES_SAID = 3;

/**
 * What a TV without any account kept without asking (J11; ADR-0012 §8.1): how many, which ones, and
 * where one is removed. Null when nothing was saved.
 */
export function keptByItselfText(
  names: readonly string[],
  { t }: Pick<Translator, 't'>,
): string | null {
  if (names.length === 0) return null;
  const said = names.slice(0, NAMES_SAID).map(isolate).join(', ');
  const others = names.length - NAMES_SAID;
  const list = others > 0 ? t('handoff.receive.itself.others', said, others) : said;
  return t('handoff.receive.itself.kept', names.length, list);
}

/** Nothing received can be kept any more: no row can be ticked and none is saved (05 §4.3.1). */
export function noneCanBeKept(rows: readonly ReceivedAccount[], counts: ReceivedCounts): boolean {
  return counts.answered === counts.total && counts.canKeep === 0 && !rows.some((row) => row.kept);
}
