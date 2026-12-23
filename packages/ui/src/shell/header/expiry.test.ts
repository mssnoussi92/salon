// The expiry chip and the status chip (UI-07; PRD US-09 AC1, AC2; 05 §2.3, §4.4, §7.6), in both
// languages. Every chip is a shape and a word, never colour alone.
import type { Countdown } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en.ts';
import { fr } from '../../i18n/fr.ts';
import { createTranslator } from '../../i18n/translator.ts';
import { accountExpiryChip, expiryChip, hasExpired, statusChip, timeLeft } from './expiry.ts';

const english = createTranslator('en', en);
const french = createTranslator('fr', fr);

/** Durations keep a no-break space between a number and its unit (05 §7.6). */
const plain = (text: string | undefined): string | undefined => text?.replace(/\u00a0/g, ' ');
const plainChip = <T extends { readonly text: string } | null>(chip: T): T =>
  chip === null ? chip : { ...chip, text: plain(chip.text) };

const cd = (band: Countdown['band'], minutesLeft: number | null = null): Countdown => ({
  band,
  minutesLeft,
});

const status = (fields: Partial<AccountStatus> = {}): AccountStatus => ({
  state: 'active',
  checkedAt: 0,
  ...fields,
});

describe('the expiry chip (US-09 AC1, AC2)', () => {
  it('within 7 days the clock, under 6 h the warning, under 1 h and expired the alert', () => {
    expect(plainChip(expiryChip(cd('week', 3 * 1440 + 4 * 60), english))).toEqual({
      kind: 'neutral',
      icon: 'clock',
      text: '3 d 4 h',
    });
    expect(plainChip(expiryChip(cd('warning', 5 * 60 + 12), english))).toEqual({
      kind: 'warning',
      icon: 'warning',
      text: '5 h 12 min',
    });
    expect(plainChip(expiryChip(cd('danger', 41), english))).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: '41 min',
    });
    expect(expiryChip(cd('expired', 0), english)).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'Expired',
    });
    expect(expiryChip(cd('expired', 0), french)?.text).toBe('Expiré');
  });

  it('the last minute: "less than a minute", never "0 s"; "< 1 min" on a phone’s strip', () => {
    const last = cd('danger', 0);
    expect(expiryChip(last, english)).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'less than a minute',
    });
    expect(timeLeft(last, french)).toBe('moins d’une minute');
    expect(plain(accountExpiryChip(status(), last, english, true)?.text)).toBe('< 1 min');
    expect(plain(accountExpiryChip(status(), last, french, true)?.text)).toBe('< 1 min');
    expect(plain(timeLeft(cd('danger', 1), english))).toBe('1 min');
    expect(plain(timeLeft(cd('danger', 1), french, true))).toBe('1 min');
  });

  it('no chip with more than 7 days left, no expiry, or an unknown one', () => {
    expect(expiryChip(cd('later', 20_000), english)).toBeNull();
    expect(expiryChip(cd('never'), english)).toBeNull();
    expect(expiryChip(cd('unknown'), english)).toBeNull();
  });
});

describe('the header’s chip for the account in use (US-09 AC1; 05 §2.3, §4.4)', () => {
  it('the countdown’s chip, and Expired once the provider says so, whatever its date', () => {
    const ahead = status({ expiresAt: 5 * 60 * 60_000 });
    expect(plainChip(accountExpiryChip(ahead, cd('warning', 312), english))).toEqual({
      kind: 'warning',
      icon: 'warning',
      text: '5 h 12 min',
    });
    expect(accountExpiryChip(status({ state: 'expired' }), cd('warning', 312), english)).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'Expired',
    });
    expect(accountExpiryChip(status({ state: 'expired' }), cd('never'), french)?.text).toBe(
      'Expiré',
    );
    expect(accountExpiryChip(status(), cd('later', 20_000), english)).toBeNull();
    expect(accountExpiryChip(status({ state: 'disabled' }), cd('never'), english)).toBeNull();
  });

  it('the time left in the countdown’s two largest units, in both languages (05 §7.6)', () => {
    expect(plain(timeLeft(cd('week', 3 * 1440 + 4 * 60), english))).toBe('3 d 4 h');
    expect(plain(timeLeft(cd('week', 3 * 1440 + 4 * 60), french))).toBe('3 j 4 h');
    expect(plain(timeLeft(cd('danger', 41), english))).toBe('41 min');
    expect(hasExpired(status(), cd('expired', 0))).toBe(true);
    expect(hasExpired(status({ state: 'expired' }), cd('week', 100))).toBe(true);
    expect(hasExpired(status(), cd('danger', 1))).toBe(false);
  });
});

describe('the status chip (05 §2.3)', () => {
  it('Active, Expired, Banned, Disabled, and the provider’s own word when Salon doesn’t know it', () => {
    expect(statusChip(status(), cd('later', 20_000), english)).toEqual({
      kind: 'success',
      icon: 'check',
      text: 'Active',
    });
    expect(statusChip(status({ state: 'expired' }), cd('expired', 0), english).text).toBe(
      'Expired',
    );
    expect(statusChip(status({ state: 'banned' }), cd('never'), english)).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'Banned',
    });
    expect(statusChip(status({ state: 'disabled' }), cd('never'), french).text).toBe('Désactivé');
    expect(
      statusChip(status({ state: 'unknown', rawState: 'Paused' }), cd('never'), english),
    ).toEqual({ kind: 'neutral', icon: 'question', text: 'Paused' });
    expect(statusChip(status({ state: 'unknown', rawState: ' ' }), cd('never'), english).text).toBe(
      'Unknown',
    );
  });

  it('a countdown that has run out reads Expired before the next check says so (US-09 AC5)', () => {
    expect(statusChip(status(), cd('expired', 0), english)).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'Expired',
    });
  });
});
