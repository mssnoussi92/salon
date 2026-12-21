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
// - Under All accounts, while two or more take part (US-69 AC6; ADR-0020 §9.6; 05 §4.5): up to two,
//   each naming its account: the account in use's once it has expired, then the taking-part
//   account that expires soonest, under 6 h (CORE-19e's facts). ✕ hides each by the same rules. No
//   Switch account: the other accounts already show.
import type { Countdown } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { hasExpired } from '../../shell/header/expiry.ts';
import type { ChooserView, ManagedAccount, SavedAccounts } from './types.ts';

/** What a banner says about an account: the one in use, or under All accounts the one it names. */
export type ExpiryNotice =
  | {
      readonly kind: 'expiring';
      readonly id: AccountId;
      /** Under All accounts: the nickname the banner names it by. */
      readonly name?: string;
      /** Under 6 h (amber) or under 1 h (red), by the provider's clock. */
      readonly countdown: Countdown & { readonly band: 'warning' | 'danger' };
    }
  | {
      readonly kind: 'expired';
      readonly id: AccountId;
      readonly name?: string;
      /** When, as the provider gave it; none when it said "Expired" without a date. */
      readonly expiresAt?: number;
    };

export interface ExpiryBannerModel {
  /**
   * The banners, most urgent first: the account in use's, or none when there's nothing to say (or ✕
   * hid it); under All accounts at most two.
   */
  readonly notices: ReadableStore<readonly ExpiryNotice[]>;
  /** Another saved account is Active: Switch account is offered, but not under All accounts. */
  readonly canSwitch: ReadableStore<boolean>;
  /** ✕ on an account's: hidden until the next start, the 1 h mark or the expiry, whichever is first. */
  dismiss(id: AccountId): void;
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

function noticeOf(account: ManagedAccount, urgency: Urgency, named: boolean): ExpiryNotice {
  const { countdown, status } = account;
  const about = { id: account.id, ...(named ? { name: account.nickname } : {}) };
  if (urgency === 'expired') {
    return typeof status.expiresAt === 'number'
      ? { kind: 'expired', ...about, expiresAt: status.expiresAt }
      : { kind: 'expired', ...about };
  }
  return {
    kind: 'expiring',
    ...about,
    countdown: { band: urgency, minutesLeft: countdown.minutesLeft },
  };
}

/** The same words on screen: no new render while the minute hasn't changed. */
function sameNotice(a: ExpiryNotice, b: ExpiryNotice): boolean {
  if (a.id !== b.id || a.name !== b.name) return false;
  if (a.kind === 'expired') return b.kind === 'expired' && a.expiresAt === b.expiresAt;
  return (
    b.kind === 'expiring' &&
    a.countdown.band === b.countdown.band &&
    a.countdown.minutesLeft === b.countdown.minutesLeft
  );
}

const NOT_TOGETHER: Pick<ChooserView, 'together' | 'expiry'> = {
  together: writable(false),
  expiry: writable({ chip: null, banners: [] }),
};

export function createExpiryBanner(
  accounts: Pick<SavedAccounts, 'list'>,
  /** CORE-19e's view; absent: the account in use's banner alone. */
  view: Pick<ChooserView, 'together' | 'expiry'> = NOT_TOGETHER,
): ExpiryBannerModel {
  /** ✕ pressed: the urgency it hid, by account and expiry date. */
  const hidden = writable<ReadonlyMap<string, number>>(new Map());
  const notices = derived(
    [accounts.list, hidden, view.together, view.expiry],
    ([list, dismissed, together, { banners }]): readonly ExpiryNotice[] => {
      const about = together
        ? banners.map(({ accountId }) => list.find((each) => each.id === accountId))
        : [list.find((each) => each.isActive)];
      const said: ExpiryNotice[] = [];
      for (const account of about) {
        const urgency = account === undefined ? null : urgencyOf(account);
        if (account === undefined || urgency === null) continue;
        if ((dismissed.get(hiddenKey(account)) ?? 0) >= URGENCY[urgency]) continue;
        said.push(noticeOf(account, urgency, together));
      }
      return said;
    },
    (a, b) =>
      a.length === b.length &&
      a.every((notice, i) => {
        const other = b[i];
        return other !== undefined && sameNotice(notice, other);
      }),
  );
  const canSwitch = derived(
    [accounts.list, view.together],
    ([list, together]) => !together && list.some((each) => !each.isActive && usable(each)),
  );
  return {
    notices,
    canSwitch,
    dismiss(id) {
      const account = accounts.list.get().find((each) => each.id === id);
      const urgency = account === undefined ? null : urgencyOf(account);
      if (account === undefined || urgency === null) return;
      const next = new Map(hidden.get());
      next.set(hiddenKey(account), URGENCY[urgency]);
      hidden.set(next);
    },
  };
}
