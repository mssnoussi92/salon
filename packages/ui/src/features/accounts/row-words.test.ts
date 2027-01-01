// What an account's row says (US-06 AC1; 05 §2.3, §4.4, §7.6): the status chip, the expiry for each
// countdown band, and the tertiary note, in English and French. Placeholders only.
import { appError } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { rowWords } from './row-words.ts';
import { account, DAY, idOf, NOW } from './test-support.tsx';

const english = async () => (await createI18n({ deviceLanguage: 'en-GB' })).translator.get();
const french = async () => (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get();

describe('rowWords', () => {
  it('the status chip: the provider’s answer, never colour alone; Login refused after a refused check', async () => {
    const t = await english();
    expect(rowWords(account(1), null, t).status).toEqual({
      kind: 'success',
      icon: 'check',
      text: 'Active',
    });
    const banned = account(1, { status: { state: 'banned', checkedAt: NOW } });
    expect(rowWords(banned, null, t).status).toMatchObject({ kind: 'danger', icon: 'alert' });
    const refused = account(1, { checkError: appError('AUTH_REFUSED', 'check-account') });
    expect(rowWords(refused, null, t).status).toEqual({
      kind: 'danger',
      icon: 'alert',
      text: 'Login refused',
    });
    // A refused login is the chip's alone: no note beside it.
    expect(rowWords(refused, null, t).note).toBeUndefined();
  });

  it('a lost login (AND-03b): the chip says so, the note what to do', async () => {
    const lost = account(1, { checkError: appError('STORAGE_LOST', 'check-account') });
    expect(rowWords(lost, null, await english())).toMatchObject({
      status: { kind: 'danger', icon: 'alert', text: 'Login lost' },
      note: 'Replace its details to use it again',
    });
    expect(rowWords(lost, null, await french())).toMatchObject({
      status: { text: 'Identifiants perdus' },
      note: 'Remplacez ses identifiants pour l’utiliser à nouveau',
    });
  });

  it('the expiry for each band: No expiry, the countdown’s chip within 7 days, the date later and once past, nothing unknown', async () => {
    const t = await english();
    const at = (
      band: 'never' | 'unknown' | 'later' | 'week' | 'warning' | 'danger' | 'expired',
      expiresAt: number | null,
      minutesLeft: number | null,
    ) =>
      rowWords(
        account(1, {
          status: { state: band === 'expired' ? 'expired' : 'active', checkedAt: NOW, expiresAt },
          countdown: { band, minutesLeft },
        }),
        null,
        t,
      ).expiry;
    expect(at('never', null, null)).toBe('No expiry');
    expect(at('unknown', null, null)).toBeUndefined();
    expect(at('week', NOW + 3 * DAY, 3 * 24 * 60)).toMatchObject({
      kind: 'neutral',
      icon: 'clock',
    });
    expect(at('warning', NOW + 5 * 3_600_000, 300)).toMatchObject({ kind: 'warning' });
    expect(at('danger', NOW + 30 * 60_000, 30)).toMatchObject({
      kind: 'danger',
      text: expect.stringMatching(/^30\smin$/) as unknown,
    });
    expect(at('later', NOW + 30 * DAY, 30 * 24 * 60)).toMatch(/^Expires \w+ 9 Jan, \d\d:\d\d$/);
    expect(at('expired', NOW - 3 * DAY, 0)).toMatch(/^on \w+ 7 Dec, \d\d:\d\d$/);
    // A provider that gave no date: nothing to write.
    expect(at('later', null, null)).toBeUndefined();
    expect(at('expired', null, 0)).toBeUndefined();
  });

  it('the note: Switching… or Deleting… on the account worked on, Checking…, a check that got no answer', async () => {
    const t = await english();
    const one = account(1, { checking: true });
    expect(rowWords(one, { id: idOf(1), kind: 'use' }, t).note).toBe('Switching…');
    expect(rowWords(one, { id: idOf(1), kind: 'remove' }, t).note).toBe('Deleting…');
    expect(rowWords(one, { id: idOf(2), kind: 'use' }, t).note).toBe('Checking…');
    const unanswered = account(1, {
      checkError: appError('PROVIDER_UNREACHABLE', 'check-account'),
    });
    expect(rowWords(unanswered, null, t).note).toBe('Couldn’t check just now');
    expect(rowWords(account(1), null, t).note).toBeUndefined();
  });

  it('French', async () => {
    const t = await french();
    const words = rowWords(
      account(1, { checkError: appError('PROVIDER_UNREACHABLE', 'check-account') }),
      null,
      t,
    );
    expect(words.expiry).toBe('Sans expiration');
    expect(words.note).toBe('Vérification impossible pour l’instant');
    expect(rowWords(account(1), { id: idOf(1), kind: 'use' }, t).note).toBe('Changement…');
  });
});
