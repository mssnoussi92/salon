// What Receive from my phone says (US-05a; 05 §4.3.1's table), pure: the code's groups, the time
// left, the QR code's address and its modules, each row's chip and line, the offer, the main button
// and the toast.
import { appError } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { Translator } from '../../i18n/types.ts';
import { qrPath } from './receive-qr.tsx';
import {
  codeGroups,
  keepButton,
  noneCanBeKept,
  offerText,
  resultChip,
  rowExpiry,
  rowLine,
  sendAddress,
  timeLeftOf,
  toastText,
} from './receive-words.ts';
import { countsOf, idOf, NOW, outcome, row } from './receive.test-support.tsx';

async function english(): Promise<Translator> {
  const i18n = await createI18n({ deviceLanguage: 'en-GB' });
  return i18n.translator.get();
}

describe('the code and the time left', () => {
  it('splits the code in two groups', () => {
    expect(codeGroups('482913')).toEqual(['482', '913']);
  });

  it('says the minutes left, then the seconds, never below zero', async () => {
    const words = await english();
    expect(timeLeftOf(581, words)).toBe('9 min left');
    expect(timeLeftOf(60, words)).toBe('1 min left');
    expect(timeLeftOf(59.9, words)).toBe('59 s left');
    expect(timeLeftOf(-3, words)).toBe('0 s left');
  });
});

describe('the QR code (ADR-0012 §5)', () => {
  it('opens the tailnet origin’s send page with the code filled in', () => {
    expect(sendAddress('http://salon.tailnet.example', '482913')).toBe(
      'http://salon.tailnet.example/#/send?code=482913',
    );
    expect(sendAddress(' http://salon.tailnet.example/ ', '482913')).toBe(
      'http://salon.tailnet.example/#/send?code=482913',
    );
  });

  it('draws none without an origin, or with one that isn’t an http(s) origin', () => {
    expect(sendAddress(null, '482913')).toBeNull();
    expect(sendAddress('', '482913')).toBeNull();
    expect(sendAddress('javascript:alert(1)', '482913')).toBeNull();
    expect(sendAddress('http://salon.tailnet.example/path', '482913')).toBeNull();
  });

  it('draws one rectangle per run of dark modules on a line', () => {
    const dark = new Set(['0,0', '1,0', '3,0', '2,1']);
    expect(qrPath(4, (x, y) => dark.has(`${String(x)},${String(y)}`))).toBe(
      'M0 0h2v1h-2zM3 0h1v1h-1zM2 1h1v1h-1z',
    );
    expect(qrPath(3, () => false)).toBe('');
  });
});

describe('a row (05 §4.3.1 "A result", "Under …")', () => {
  it('shows a chip for each result, none while it is checked', async () => {
    const t = await english();
    expect(resultChip(row(1, { result: 'checking' }), t)).toBeNull();
    expect(resultChip(row(1), t)).toEqual({ kind: 'success', icon: 'check', text: 'Active' });
    expect(resultChip(row(1, { result: 'expired' }), t)?.text).toBe('Expired');
    expect(resultChip(row(1, { result: 'disabled' }), t)?.text).toBe('Disabled');
    expect(resultChip(row(1, { result: 'refused' }), t)?.text).toBe('Login refused');
    expect(resultChip(row(1, { result: 'not-xtream' }), t)?.text).toBe('Not an Xtream server');
    expect(resultChip(row(1, { result: 'no-answer' }), t)).toEqual({
      kind: 'neutral',
      icon: 'question',
      text: 'Didn’t answer',
    });
    // A word Salon doesn't know: the header's way.
    const unknown = row(1, {
      result: 'unknown',
      status: { state: 'unknown', rawState: 'Paused', checkedAt: NOW, expiresAt: null },
      countdown: { band: 'unknown', minutesLeft: null },
    });
    expect(resultChip(unknown, t)?.kind).toBe('neutral');
    expect(resultChip(row(1, { result: 'unknown', status: null }), t)?.icon).toBe('question');
  });

  it('says the expiry once the provider said it', async () => {
    const t = await english();
    expect(rowExpiry(row(1, { status: null }), t)).toBeNull();
    expect(rowExpiry(row(1), t)).toBe('No expiry');
  });

  it('says what Keep does with it, or why it can’t be kept', async () => {
    const t = await english();
    expect(rowLine(row(1), t)).toBe('New');
    expect(rowLine(row(1, { updates: idOf(2) }), t)).toBe(
      'Already on this TV: its details will be updated',
    );
    expect(rowLine(row(1, { result: 'disabled' }), t)).toBe(
      'Can’t be kept: the provider has disabled it',
    );
    expect(rowLine(row(1, { result: 'expired', updates: idOf(2) }), t)).toBe(
      'Can’t be kept: this account has expired. The one on this TV stays as it is.',
    );
    expect(rowLine(row(1, { result: 'no-answer' }), t)).toBe('Tick it to keep it anyway');
    expect(rowLine(row(1, { result: 'no-answer', updates: idOf(2) }), t)).toBe(
      'The one on this TV stays as it is.',
    );
    expect(rowLine(row(1, { kept: true }), t)).toBe('Saved on this TV');
    expect(rowLine(row(1, { saveError: appError('STORAGE_FULL', 'save-account') }), t)).toMatch(
      /^Not saved: ./,
    );
  });

  it('words the offer to replace, with why', async () => {
    const t = await english();
    const offer = {
      id: idOf(7),
      nickname: 'Trial Monday',
      countdown: { band: 'warning', minutesLeft: 240 },
      ticked: false,
    } as const;
    expect(offerText({ ...offer, why: 'expired' }, t)).toContain('(expired)');
    expect(offerText({ ...offer, why: 'disabled' }, t)).toContain('(disabled)');
    expect(offerText({ ...offer, why: 'refused' }, t)).toContain('(login refused)');
    expect(offerText({ ...offer, why: 'expiring' }, t)).toContain('(expires in 4');
    expect(offerText({ ...offer, nickname: 'Papa', why: 'lost' }, t)).toBe(
      'Replace “\u2068Papa\u2069” (login lost) with this account',
    );
    const fr = (await createI18n({ deviceLanguage: 'fr-FR' })).translator.get();
    expect(offerText({ ...offer, nickname: 'Papa', why: 'lost' }, fr)).toContain(
      '(identifiants perdus)',
    );
  });
});

describe('the main button and the toast', () => {
  it('waits while a ticked row is checked, says why with nothing ticked, else counts', async () => {
    const t = await english();
    expect(keepButton(countsOf([row(1), row(2, { result: 'checking' })]), t)).toEqual({
      label: 'Checking… 1 of 2',
      waiting: true,
    });
    expect(keepButton(countsOf([row(1, { ticked: false })]), t)).toEqual({
      label: 'Keep accounts',
      reason: 'Tick at least one account.',
      waiting: false,
    });
    expect(keepButton(countsOf([row(1), row(2)]), t).label).toBe('Keep 2 accounts');
  });

  it('says what was saved and updated; a replaced account counts as updated', async () => {
    const t = await english();
    expect(toastText(outcome({ saved: 3, updated: 1 }), t)).toBe('3 accounts saved, 1 updated.');
    expect(toastText(outcome({ saved: 1 }), t)).toBe('1 account saved.');
    expect(toastText(outcome({ saved: 0, replaced: 2 }), t)).toBe('2 accounts updated.');
    expect(toastText(outcome({ saved: 0 }), t)).toBeNull();
  });

  it('none can be kept once every answer is in and nothing can be ticked or is saved', () => {
    const out = [row(1, { result: 'expired', canKeep: false, ticked: false })];
    expect(noneCanBeKept(out, countsOf(out))).toBe(true);
    const checking = [row(1, { result: 'checking', canKeep: false, ticked: false })];
    expect(noneCanBeKept(checking, countsOf(checking))).toBe(false);
    const kept = [row(1, { kept: true, canKeep: false, ticked: false })];
    expect(noneCanBeKept(kept, countsOf(kept))).toBe(false);
  });
});
