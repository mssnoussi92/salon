// The expiry banner's rules (US-09 AC4, US-07 AC3; NOTIF-01; 05 §4.5 item 1, §4.14.1 "Banner"):
// framework-free, so they are tested without a view. The banner is about the account in use,
// whatever the number of saved accounts (OD-11): a switch puts the new account's state in its
// place. It reads the root's saved accounts, whose countdowns CORE-11a republishes as minutes pass
// (by the provider's clock, US-09 AC3), so it comes on its own when the 6 h or the 1 h mark passes.
// - It has something to say while the account in use has under 6 h left (warning), under 1 h
//   (danger), or has expired: its countdown ran out, or the provider says so (US-07 AC3).
// - ✕ hides it until the next start, or until the 1 h mark (AC4); an account that then expires
//   shows it again, with the expired words (US-07 AC3: nothing fails silently). What ✕ hid is kept
//   in memory for the page's life, by account and expiry date: new details with another date
//   (US-08's Replace keeps the account's ID, or a renewal) are news of their own.
// - **Switch account** is offered while another saved account is Active (US-51 AC2; 05 §4.14.2).
import type { Countdown } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { hasExpired } from '../../shell/header/expiry.ts';
import type { ManagedAccount, SavedAccounts } from './types.ts';

/** What the banner says about the account in use. */
export type ExpiryNotice =
  | {
      readonly kind: 'expiring';
      readonly id: AccountId;
      /** Under 6 h (amber) or under 1 h (red), by the provider's clock. */
      readonly countdown: Countdown & { readonly band: 'warning' | 'danger' };
    }
  | {
      readonly kind: 'expired';
      readonly id: AccountId;
      /** When, as the provider gave it; none when it said "Expired" without a date. */
      readonly expiresAt?: number;
    };

export interface ExpiryBannerModel {
  /** The account in use's state, or null when there's nothing to say (or ✕ hid it). */
  readonly notice: ReadableStore<ExpiryNotice | null>;
  /** Another saved account is Active: Switch account is offered. */
  readonly canSwitch: ReadableStore<boolean>;
  /** ✕: hidden until the next start, the 1 h mark or the expiry, whichever comes first. */
  dismiss(): void;
}

/** An account a switch would open on something to watch: Active, and not refused in this page. */
export function usable(account: ManagedAccount): boolean {
  return (
    account.status.state === 'active' &&
    account.countdown.band !== 'expired' &&
    account.checkError?.code !== 'AUTH_REFUSED'
  );
}

/** How urgent: ✕ hides the banner until it gets more urgent than when it was pressed. */
const URGENCY = { warning: 1, danger: 2, expired: 3 } as const;
type Urgency = keyof typeof URGENCY;

function urgencyOf(account: ManagedAccount): Urgency | null {
  if (hasExpired(account.status, account.countdown)) return 'expired';
  const { band } = account.countdown;
  return band === 'warning' || band === 'danger' ? band : null;
}

/** What ✕ hid is the account's notice for this expiry date only. */
const hiddenKey = (account: ManagedAccount): string =>
  `${account.id} ${String(account.status.expiresAt)}`;

function noticeOf(account: ManagedAccount, urgency: Urgency): ExpiryNotice {
  const { id, countdown, status } = account;
  if (urgency === 'expired') {
    return typeof status.expiresAt === 'number'
      ? { kind: 'expired', id, expiresAt: status.expiresAt }
      : { kind: 'expired', id };
  }
  return { kind: 'expiring', id, countdown: { band: urgency, minutesLeft: countdown.minutesLeft } };
}

/** The same words on screen: no new render while the minute hasn't changed. */
function sameNotice(a: ExpiryNotice | null, b: ExpiryNotice | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.id !== b.id) return false;
  if (a.kind === 'expired') return b.kind === 'expired' && a.expiresAt === b.expiresAt;
  return (
    b.kind === 'expiring' &&
    a.countdown.band === b.countdown.band &&
    a.countdown.minutesLeft === b.countdown.minutesLeft
  );
}

export function createExpiryBanner(accounts: Pick<SavedAccounts, 'list'>): ExpiryBannerModel {
  /** ✕ pressed: the urgency it hid, by account and expiry date. */
  const hidden = writable<ReadonlyMap<string, number>>(new Map());
  const inUse = derived([accounts.list], ([list]) => list.find((each) => each.isActive) ?? null);
  const notice = derived(
    [inUse, hidden],
    ([account, dismissed]): ExpiryNotice | null => {
      if (account === null) return null;
      const urgency = urgencyOf(account);
      if (urgency === null) return null;
      if ((dismissed.get(hiddenKey(account)) ?? 0) >= URGENCY[urgency]) return null;
      return noticeOf(account, urgency);
    },
    sameNotice,
  );
  const canSwitch = derived([accounts.list], ([list]) =>
    list.some((each) => !each.isActive && usable(each)),
  );
  return {
    notice,
    canSwitch,
    dismiss() {
      const account = inUse.get();
      const urgency = account === null ? null : urgencyOf(account);
      if (account === null || urgency === null) return;
      const next = new Map(hidden.get());
      next.set(hiddenKey(account), URGENCY[urgency]);
      hidden.set(next);
    },
  };
}
