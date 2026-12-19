// What an account's Status says (US-50 AC1, AC2; 05 §4.13, §2.3, §7.6), row by row in 05's order:
// each row from what the check gave, none for what it didn't, the countdown's chip within 7 days
// and words later, the server's time in its zone by the server's clock, the server and the user
// partly hidden, when it was last checked; English and French. Placeholders only.
import { appError } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { statusFacts, type StatusFact } from './status-facts.ts';
import { account, DAY, NOW } from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

const english = async () => (await createI18n({ deviceLanguage: 'en-GB' })).translator.get();
const french = async () => (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Everything a check can give: trial, 30 days left, two screens, formats, a zone. */
const full = (): ManagedAccount =>
  account(2, {
    nickname: 'Backup',
    status: {
      state: 'active',
      checkedAt: NOW - 2 * MINUTE,
      expiresAt: NOW + 30 * DAY,
      isTrial: true,
      maxConnections: 2,
      activeConnections: 1,
      allowedFormats: ['m3u8', 'ts'],
      createdAt: Date.UTC(2025, 0, 15, 12),
      serverTimezone: 'Europe/Paris',
      clockOffsetMs: 0,
    },
    countdown: { band: 'later', minutesLeft: 30 * 24 * 60 },
  });

const byId = (facts: readonly StatusFact[], id: StatusFact['id']) =>
  facts.find((fact) => fact.id === id);

describe('statusFacts', () => {
  it('every row 05 lists, in its order, from what the check gave (English)', async () => {
    const t = await english();
    const shown = full();
    const facts = statusFacts({ account: shown, user: 'US•••', now: NOW }, t);
    expect(facts.map((fact) => fact.id)).toEqual([
      'status',
      'expires',
      'screens',
      'formats',
      'created',
      'time',
      'server',
      'user',
      'checked',
    ]);
    expect(facts.map((fact) => fact.label)).toEqual([
      'Status',
      'Expires',
      'Screens',
      'Formats',
      'Created',
      'Server time',
      'Server',
      'User',
      'Last checked',
    ]);
    // The status chip and Trial: never colour alone.
    expect(byId(facts, 'status')?.chips).toEqual([
      { kind: 'success', icon: 'check', text: 'Active' },
      { kind: 'neutral', icon: 'clock', text: 'Trial' },
    ]);
    const at = NOW + 30 * DAY;
    // The date and time in the device's zone (05 §7.6); more than 7 days left: words, no chip.
    expect(byId(facts, 'expires')).toMatchObject({
      value: `${t.format.dateWithYear(at)}, ${t.format.time(at)}`,
      more: 'in 30 d',
    });
    // OD-10: a hint, not a limit; what the provider says is in use, as its word.
    expect(byId(facts, 'screens')).toMatchObject({
      value: '2 at a time, as the account reports',
      more: 'The provider says 1 in use now',
    });
    expect(byId(facts, 'formats')).toMatchObject({ value: 'm3u8, ts', ltr: true });
    expect(byId(facts, 'created')?.value).toBe(t.format.dateWithYear(Date.UTC(2025, 0, 15, 12)));
    // Noon UTC is 13:00 in Paris, whatever the device's zone.
    expect(byId(facts, 'time')).toMatchObject({ value: 'Europe/Paris · 13:00', ltr: true });
    expect(byId(facts, 'server')).toMatchObject({ value: 'http://pro•••:8080', ltr: true });
    expect(byId(facts, 'user')).toMatchObject({ value: 'US•••', ltr: true });
    expect(byId(facts, 'checked')?.value).toBe('2 min ago');
    // Never a whole host, a user name or a password.
    expect(JSON.stringify(facts)).not.toMatch(/USER|PASS|provider\.example/);
  });

  it('a row the check gave nothing for is left out, never shown empty', async () => {
    const t = await english();
    // A panel that gives only the status (an account saved before its check).
    const bare = account(1, {
      status: { state: 'active', checkedAt: NOW },
      countdown: { band: 'unknown', minutesLeft: null },
    });
    const facts = statusFacts({ account: bare, user: null, now: NOW }, t);
    expect(facts.map((fact) => fact.id)).toEqual(['status', 'server', 'checked']);
    expect(byId(facts, 'status')?.chips).toHaveLength(1);
    // Zero screens is no answer; no formats is none.
    const zero = account(1, {
      status: {
        state: 'active',
        checkedAt: NOW,
        expiresAt: null,
        maxConnections: 0,
        allowedFormats: [],
      },
    });
    expect(statusFacts({ account: zero, user: null, now: NOW }, t).map((f) => f.id)).toEqual([
      'status',
      'expires',
      'server',
      'checked',
    ]);
  });

  it('the expiry for each band: No expiry; within 7 days the header’s chip; expired, the date under its chip', async () => {
    const t = await english();
    const at = (
      band: ManagedAccount['countdown']['band'],
      expiresAt: number | null,
      left: number | null,
    ) =>
      byId(
        statusFacts(
          {
            account: account(1, {
              status: {
                state: band === 'expired' ? 'expired' : 'active',
                checkedAt: NOW,
                expiresAt,
              },
              countdown: { band, minutesLeft: left },
            }),
            user: null,
            now: NOW,
          },
          t,
        ),
        'expires',
      );
    expect(at('never', null, null)).toEqual({
      id: 'expires',
      label: 'Expires',
      value: 'No expiry',
    });
    expect(at('week', NOW + 3 * DAY, 3 * 24 * 60)?.more).toEqual({
      kind: 'neutral',
      icon: 'clock',
      text: '3 d',
    });
    expect(at('warning', NOW + 5 * HOUR, 300)?.more).toMatchObject({
      kind: 'warning',
      text: '5 h',
    });
    expect(at('danger', NOW + 20 * MINUTE, 20)?.more).toMatchObject({
      kind: 'danger',
      text: '20 min',
    });
    const past = NOW - 3 * DAY;
    expect(at('expired', past, 0)).toEqual({
      id: 'expires',
      label: 'Expires',
      value: `${t.format.dateWithYear(past)}, ${t.format.time(past)}`,
    });
  });

  it('the status chip as the manager’s row: Login refused after a refused check; Expired', async () => {
    const t = await english();
    const refused = account(1, { checkError: appError('AUTH_REFUSED', 'check-account') });
    expect(
      byId(statusFacts({ account: refused, user: null, now: NOW }, t), 'status')?.chips,
    ).toEqual([{ kind: 'danger', icon: 'alert', text: 'Login refused' }]);
    const expired = account(1, {
      status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - DAY },
      countdown: { band: 'expired', minutesLeft: 0 },
    });
    expect(
      byId(statusFacts({ account: expired, user: null, now: NOW }, t), 'status')?.chips?.[0],
    ).toMatchObject({ kind: 'danger', text: 'Expired' });
  });

  it('the server’s time by the server’s clock; a zone this engine doesn’t know: its name alone', async () => {
    const t = await english();
    const zoned = (serverTimezone: string, clockOffsetMs: number) =>
      byId(
        statusFacts(
          {
            account: account(1, {
              status: {
                state: 'active',
                checkedAt: NOW,
                expiresAt: null,
                serverTimezone,
                clockOffsetMs,
              },
            }),
            user: null,
            now: NOW,
          },
          t,
        ),
        'time',
      )?.value;
    // The server's clock 1 h 10 min ahead of the device's (US-09 AC3).
    expect(zoned('UTC', 70 * MINUTE)).toBe('UTC · 13:10');
    expect(zoned('Asia/Tokyo', 0)).toBe('Asia/Tokyo · 21:00');
    expect(zoned('Mars/Olympus_Mons', 0)).toBe('Mars/Olympus_Mons');
    expect(zoned('  ', 0)).toBeUndefined();
  });

  it('the user name: a text bar while it’s read, no row when none is stored', async () => {
    const t = await english();
    expect(
      byId(statusFacts({ account: full(), user: undefined, now: NOW }, t), 'user')?.value,
    ).toBeNull();
    expect(byId(statusFacts({ account: full(), user: null, now: NOW }, t), 'user')).toBeUndefined();
  });

  it('last checked: just now within a minute, then how long ago; never for an account saved unchecked', async () => {
    const t = await english();
    const checkedAt = (at: number, now: number) =>
      byId(
        statusFacts(
          {
            account: account(1, { status: { state: 'active', checkedAt: at, expiresAt: null } }),
            user: null,
            now,
          },
          t,
        ),
        'checked',
      )?.value;
    expect(checkedAt(NOW - 10_000, NOW)).toBe('Just now');
    expect(checkedAt(NOW - 3 * HOUR, NOW)).toBe('3 hr ago');
    expect(checkedAt(0, NOW)).toBe('Not checked yet');
  });

  it('French: every label and every sentence', async () => {
    const t = await french();
    const facts = statusFacts({ account: full(), user: 'US•••', now: NOW }, t);
    expect(facts.map((fact) => fact.label)).toEqual([
      'État',
      'Expiration',
      'Écrans',
      'Formats',
      'Création',
      'Heure du serveur',
      'Serveur',
      'Identifiant',
      'Dernière vérification',
    ]);
    expect(byId(facts, 'status')?.chips?.map((chip) => chip.text)).toEqual(['Actif', 'Essai']);
    const at = NOW + 30 * DAY;
    expect(byId(facts, 'expires')).toMatchObject({
      value: `${t.format.dateWithYear(at)} à ${t.format.time(at)}`,
      more: 'dans 30 j',
    });
    expect(byId(facts, 'screens')).toMatchObject({
      value: '2 à la fois, selon le compte',
      more: 'Le fournisseur indique 1 en cours d’utilisation',
    });
    expect(byId(facts, 'time')?.value).toBe('Europe/Paris · 13:00');
    const never = account(1, { status: { state: 'active', checkedAt: 0, expiresAt: null } });
    expect(byId(statusFacts({ account: never, user: null, now: NOW }, t), 'checked')?.value).toBe(
      'Pas encore vérifié',
    );
  });
});
