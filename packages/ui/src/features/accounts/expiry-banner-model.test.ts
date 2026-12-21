// The expiry banner's rules (US-09 AC4, US-07 AC3; NOTIF-01; 05 §4.5, §4.14.2) with a fake clock at
// each threshold: the saved accounts' countdowns are CORE-11a's own `countdownOf` at that time, as
// the root republishes them each minute. Several saved accounts (OD-11): it is about the one in
// use. Placeholders only.
import { countdownOf } from '@salon/core/app';
import { appError, type AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { createExpiryBanner, type ExpiryNotice } from './expiry-banner-model.ts';
import { account, idOf, NOW } from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The account in use expires 6 h 30 min after NOW. */
const EXPIRES = NOW + 6 * HOUR + 30 * MINUTE;

const status = (fields: Partial<AccountStatus> = {}): AccountStatus => ({
  state: 'active',
  checkedAt: NOW,
  expiresAt: EXPIRES,
  ...fields,
});

/** The saved accounts as the root republishes them at `now` (the provider's clock). */
function savedAt(now: number, accounts: readonly ManagedAccount[]): readonly ManagedAccount[] {
  return accounts.map((each) => ({ ...each, countdown: countdownOf(each.status, now) }));
}

function setup(accounts: readonly ManagedAccount[]) {
  let saved = accounts;
  let now = NOW;
  const list = writable(savedAt(now, saved));
  const model = createExpiryBanner({ list });
  const seen: (ExpiryNotice | null)[] = [];
  const first = (notices: readonly ExpiryNotice[]): ExpiryNotice | null => notices[0] ?? null;
  model.notices.subscribe((notices) => seen.push(first(notices)));
  return {
    model,
    seen,
    list,
    /** The clock moves to `NOW + ms`: every countdown is published again. */
    at(ms: number): void {
      now = NOW + ms;
      list.set(savedAt(now, saved));
    },
    /** The saved accounts change (a switch, a replace, a check): published at the same time. */
    change(next: readonly ManagedAccount[]): void {
      saved = next;
      list.set(savedAt(now, saved));
    },
    /** The one banner: the account in use's. */
    notice: () => first(model.notices.get()),
  };
}

const inUse = (n: number, over: Partial<ManagedAccount> = {}): ManagedAccount =>
  account(n, { isActive: true, status: status(), ...over });

describe('when the banner has something to say (US-09 AC4)', () => {
  it('nothing with 6 h or more left; the 6 h mark passes: the warning, counting down', () => {
    const s = setup([inUse(1)]);
    expect(s.notice()).toBeNull();
    s.at(30 * MINUTE); // exactly 6 h left: still the neutral chip's, no banner
    expect(s.notice()).toBeNull();
    s.at(30 * MINUTE + 1);
    expect(s.notice()).toEqual({
      kind: 'expiring',
      id: idOf(1),
      countdown: { band: 'warning', minutesLeft: 5 * 60 + 59 },
    });
    s.at(78 * MINUTE + 30_000); // 5 h 12 min left
    expect(s.notice()).toMatchObject({ countdown: { band: 'warning', minutesLeft: 5 * 60 + 11 } });
  });

  it('the 1 h mark: the danger; the expiry: expired, with the provider’s date (US-07 AC3)', () => {
    const s = setup([inUse(1)]);
    s.at(5 * HOUR + 30 * MINUTE + 1); // just under 1 h
    expect(s.notice()).toEqual({
      kind: 'expiring',
      id: idOf(1),
      countdown: { band: 'danger', minutesLeft: 59 },
    });
    s.at(6 * HOUR + 30 * MINUTE);
    expect(s.notice()).toEqual({ kind: 'expired', id: idOf(1), expiresAt: EXPIRES });
  });

  it('the provider says Expired: expired at once, with its date or without one', () => {
    const s = setup([inUse(1, { status: status({ state: 'expired' }) })]);
    expect(s.notice()).toEqual({ kind: 'expired', id: idOf(1), expiresAt: EXPIRES });
    s.change([inUse(1, { status: status({ state: 'expired', expiresAt: null }) })]);
    expect(s.notice()).toEqual({ kind: 'expired', id: idOf(1) });
  });

  it('no expiry, an unknown one, a disabled account or no account in use: nothing', () => {
    const s = setup([inUse(1, { status: status({ expiresAt: null }) })]);
    s.at(10 * HOUR);
    expect(s.notice()).toBeNull();
    s.change([inUse(1, { status: { state: 'active', checkedAt: NOW } })]);
    expect(s.notice()).toBeNull();
    s.change([inUse(1, { status: status({ state: 'disabled', expiresAt: null }) })]);
    expect(s.notice()).toBeNull();
    s.change([account(1, { status: status() })]);
    expect(s.notice()).toBeNull();
  });

  it('a new notice only when its words change: the same minute is the same notice', () => {
    const s = setup([inUse(1)]);
    s.at(2 * HOUR + 10_000); // 4 h 29 min 50 s left
    const before = s.seen.length;
    s.change([inUse(1, { checking: true })]);
    s.at(2 * HOUR + 40_000); // 4 h 29 min 20 s: the same minute shown
    expect(s.seen).toHaveLength(before);
    s.at(2 * HOUR + 70_000);
    expect(s.seen).toHaveLength(before + 1);
  });
});

describe('✕ (US-09 AC4: "Dismiss hides it until the next start, or until the 1 h mark")', () => {
  it('hides the warning until the 1 h mark, the danger until the expiry, the expired for good', () => {
    const s = setup([inUse(1)]);
    s.at(2 * HOUR);
    s.model.dismiss(idOf(1));
    expect(s.notice()).toBeNull();
    s.at(5 * HOUR);
    expect(s.notice()).toBeNull();
    s.at(5 * HOUR + 31 * MINUTE); // the 1 h mark has passed
    expect(s.notice()).toMatchObject({ kind: 'expiring', countdown: { band: 'danger' } });
    s.model.dismiss(idOf(1));
    expect(s.notice()).toBeNull();
    s.at(6 * HOUR + 30 * MINUTE);
    expect(s.notice()).toMatchObject({ kind: 'expired' });
    s.model.dismiss(idOf(1));
    s.at(30 * HOUR);
    expect(s.notice()).toBeNull();
  });

  it('the next start shows it again: what ✕ hid lives in memory only', () => {
    const accounts = [inUse(1)];
    const first = setup(accounts);
    first.at(2 * HOUR);
    first.model.dismiss(idOf(1));
    expect(first.notice()).toBeNull();
    const next = setup(accounts);
    next.at(2 * HOUR);
    expect(next.notice()).toMatchObject({ kind: 'expiring' });
  });

  it('new details with another date (US-08’s Replace keeps the ID) are news of their own', () => {
    const s = setup([inUse(1)]);
    s.at(2 * HOUR);
    s.model.dismiss(idOf(1));
    // Replaced by a trial that also ends today, 1 h after the old one: 5 h 30 min left.
    s.change([inUse(1, { status: status({ expiresAt: EXPIRES + HOUR }) })]);
    expect(s.notice()).toMatchObject({ kind: 'expiring', id: idOf(1) });
  });

  it('does nothing when there is nothing to hide', () => {
    const s = setup([inUse(1)]);
    s.model.dismiss(idOf(1));
    s.at(2 * HOUR);
    expect(s.notice()).toMatchObject({ kind: 'expiring' });
  });
});

describe('several saved accounts (OD-11)', () => {
  it('always the account in use’s: a switch puts the new one’s state in its place', () => {
    const second = account(2, { status: status({ expiresAt: NOW + 30 * MINUTE }) });
    const s = setup([inUse(1), second]);
    s.at(2 * HOUR);
    expect(s.notice()).toMatchObject({ id: idOf(1), countdown: { band: 'warning' } });
    s.model.dismiss(idOf(1));
    // Switch to the second, already expired by now.
    s.change([account(1, { status: status() }), { ...second, isActive: true }]);
    expect(s.notice()).toEqual({ kind: 'expired', id: idOf(2), expiresAt: NOW + 30 * MINUTE });
    // And back: the first's warning stays hidden until its 1 h mark.
    s.change([inUse(1), second]);
    expect(s.notice()).toBeNull();
  });

  it('Switch account while another saved account is Active (US-51 AC2)', () => {
    const s = setup([inUse(1)]);
    expect(s.model.canSwitch.get()).toBe(false);
    s.change([inUse(1), account(2, { status: status({ state: 'expired' }) })]);
    expect(s.model.canSwitch.get()).toBe(false);
    s.change([inUse(1), account(2, { checkError: appError('AUTH_REFUSED', 'check-account') })]);
    expect(s.model.canSwitch.get()).toBe(false);
    s.change([inUse(1), account(2, { status: status({ expiresAt: null }) })]);
    expect(s.model.canSwitch.get()).toBe(true);
  });
});
