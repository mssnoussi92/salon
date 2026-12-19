// The panel every screen shows an AppError with (US-51a; 05 §4.14.1): the table's words, the
// actions the screen can do in the table's order with the first focused, and Details with the
// code, the operation and the time as selectable, left-to-right text; never a URL or a credential.
// US-51b: the active account's facts in its words, and an offline panel's own Try again once the
// device is back online (never on the account check). US-08: Replace details opens the account in
// use's replace form; US-50: Check account opens its Status.
import { appError, type AppError } from '@salon/core/domain';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import feedbackStyles from '../../components/feedback.module.css';
import { byClass, sync } from '../../components/test-support.tsx';
import { closePanelPages, panelPage as page } from './panel.test-support.tsx';
import { labelFor, wordsFor } from './test-support.ts';

afterEach(closePanelPages);

describe('AppErrorPanel', () => {
  it('shows the table’s words and the actions the screen can do, in the table’s order', () => {
    const p = page();
    const retry = vi.fn();
    const back = vi.fn();
    const error = appError('PROVIDER_DOWN', 'play', { httpStatus: 521 });
    p.show({ error, on: { back, retry, 'edit-details': vi.fn() } });
    const words = wordsFor(error);
    expect(p.host.querySelector('h2')?.textContent).toBe(words.title);
    expect(p.host.textContent).toContain(words.sentence);
    // Edit details isn't one of the player's actions: left out. Back comes last.
    expect(p.buttons()).toEqual([labelFor('retry'), labelFor('back'), 'Details']);
    p.focus('panel');
    expect(p.focused()).toBe('retry');
    p.press('ok');
    expect(retry).toHaveBeenCalledTimes(1);
    p.press('right');
    expect(p.focused()).toBe('back');
    p.press('ok');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('Details: the code, the operation, the status and the time, as selectable left-to-right text', () => {
    const p = page();
    p.show({ error: appError('PROVIDER_DOWN', 'check-account', { httpStatus: 521 }), on: {} });
    p.focus('panel.details');
    p.press('ok');
    const details = byClass(p.host, feedbackStyles, 'details');
    expect(details?.textContent).toBe('PROVIDER_DOWN · check-account · HTTP 521 · 21:40:13');
    expect(details?.getAttribute('dir')).toBe('ltr');
    expect(details?.closest('button')).toBeNull();
  });

  it('never shows a URL, a host or a credential, even when a producer slipped (US-51 AC3)', () => {
    const p = page();
    const leaky: AppError = appError('UNKNOWN', 'play', {
      details: 'GET http://provider.example:8080/live/USER/PASS/1.ts',
    });
    p.show({ error: leaky, on: { back: vi.fn() } });
    p.focus('panel.details');
    p.press('ok');
    expect(p.host.textContent).not.toMatch(/USER|PASS|provider\.example|http:/);
    expect(p.host.textContent).toContain('UNKNOWN · play');
  });

  it('lets a screen name what failed to load, where the condition allows', () => {
    const p = page();
    p.show({
      error: appError('PROVIDER_UNREACHABLE', 'load-category'),
      title: 'Couldn’t load Action',
      on: { retry: vi.fn(), back: vi.fn() },
    });
    expect(p.host.querySelector('h2')?.textContent).toBe('Couldn’t load Action');
    expect(p.host.textContent).toContain('The provider didn’t answer in time.');
    expect(p.buttons()).toEqual([labelFor('retry'), 'Details']);
  });

  it('names the TV in TV mode and follows a mode switch in place', () => {
    const p = page('tv');
    const error = appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 41e6 });
    p.show({ error, on: { back: vi.fn(), retry: vi.fn() } });
    expect(p.host.querySelector('h2')?.textContent).toBe(wordsFor(error, { tv: true }).title);
    expect(p.buttons()).toEqual([labelFor('back'), 'Details']);
    sync(() => p.mode.set('touch'));
    expect(p.host.querySelector('h2')?.textContent).toBe(wordsFor(error).title);
  });

  it('takes the screen’s context: a channel after its first frame, Switch account, a label', () => {
    const p = page();
    const error = appError('STREAM_FAILED', 'play');
    p.show({
      error,
      context: { live: true, afterPlay: true },
      on: { retry: vi.fn(), 'next-channel': vi.fn(), back: vi.fn() },
      prefix: 'x-',
    });
    expect(p.host.querySelector('h2')?.textContent).toBe('This channel isn’t playing');
    expect(p.buttons()).toEqual([
      labelFor('retry'),
      labelFor('next-channel'),
      labelFor('back'),
      'Details',
    ]);
    p.focus('panel');
    expect(p.focused()).toBe('x-retry');
    const busy = appError('ACCOUNT_BUSY', 'play');
    p.show({
      error: busy,
      context: { canSwitch: true },
      on: { retry: vi.fn(), 'switch-account': vi.fn(), back: vi.fn() },
      labels: { back: 'Leave' },
    });
    expect(p.buttons()).toEqual([
      labelFor('retry'),
      labelFor('switch-account'),
      'Leave',
      'Details',
    ]);
  });

  it('words an error about the active account with its facts, never the check card’s (US-51b)', () => {
    const p = page();
    const expiresAt = new Date(2026, 11, 7, 21, 40).getTime();
    sync(() => p.status.set({ state: 'expired', expiresAt, maxConnections: 1, checkedAt: 0 }));
    p.show({ error: appError('ACCOUNT_EXPIRED', 'play'), on: { retry: vi.fn(), back: vi.fn() } });
    expect(p.host.textContent).toContain('This account expired on Mon 7 Dec, 21:40.');
    p.show({ error: appError('ACCOUNT_BUSY', 'play'), on: { retry: vi.fn(), back: vi.fn() } });
    expect(p.host.textContent).toContain('The account reports 1 screen at a time.');
    // The check card is about the account being checked: its own facts, not the active one's.
    p.show({ error: appError('ACCOUNT_EXPIRED', 'check-account'), on: {} });
    expect(p.host.textContent).toContain('The provider says this account has expired.');
    // The screen's context wins over the account's.
    p.show({
      error: appError('ACCOUNT_BUSY', 'play'),
      context: { maxConnections: 2 },
      on: { retry: vi.fn() },
    });
    expect(p.host.textContent).toContain('The account reports 2 screens at a time.');
  });

  it('Replace details opens the account in use’s replace form; never on the check card (US-08)', () => {
    const p = page('tv');
    const leave = vi.fn();
    // No account in use: nothing to replace, so not offered.
    p.show({ error: appError('ACCOUNT_EXPIRED', 'play'), on: { back: leave } });
    expect(p.buttons()).not.toContain(labelFor('replace'));
    sync(() => p.replaceActive.set('/accounts/x/replace'));
    p.show({ error: appError('ACCOUNT_EXPIRED', 'play'), on: { back: leave } });
    // The table's first action, so focused first (05 §4.14.1).
    expect(p.buttons()[0]).toBe(labelFor('replace'));
    p.focus('panel');
    expect(p.focused()).toBe('replace');
    p.press('ok');
    expect(p.opened).toEqual(['/accounts/x/replace']);
    // A refused login in the lists too.
    p.show({ error: appError('AUTH_REFUSED', 'load-categories'), on: { retry: vi.fn() } });
    expect(p.buttons()).toContain(labelFor('replace'));
    // The account check's card is about another account's details: its own Edit details.
    p.show({ error: appError('AUTH_REFUSED', 'check-account'), on: { 'edit-details': vi.fn() } });
    expect(p.buttons()).not.toContain(labelFor('replace'));
    // A screen's own Replace details wins.
    const own = vi.fn();
    p.show({ error: appError('ACCOUNT_DISABLED', 'play'), on: { replace: own } });
    p.focus('panel');
    p.press('ok');
    expect(own).toHaveBeenCalledOnce();
    expect(p.opened).toHaveLength(1);
  });

  it('Check account opens the account in use’s Status; never on the check card (US-50)', () => {
    const p = page();
    // No account in use: no Status to open, so not offered.
    p.show({ error: appError('ACCOUNT_DISABLED', 'play'), on: { back: vi.fn() } });
    expect(p.buttons()).not.toContain(labelFor('check-account'));
    sync(() => p.statusActive.set('/accounts/x'));
    p.show({ error: appError('ACCOUNT_DISABLED', 'play'), on: { back: vi.fn() } });
    // In the table's order: Replace details and Switch account, when offered, come first.
    expect(p.buttons()[0]).toBe(labelFor('check-account'));
    p.focus('panel');
    expect(p.focused()).toBe('check-account');
    p.press('ok');
    expect(p.opened).toEqual(['/accounts/x']);
    sync(() => p.replaceActive.set('/accounts/x/replace'));
    p.show({ error: appError('AUTH_REFUSED', 'load-categories'), on: { retry: vi.fn() } });
    expect(p.buttons().slice(0, 3)).toEqual([
      labelFor('replace'),
      labelFor('check-account'),
      labelFor('retry'),
    ]);
    p.show({ error: appError('ACCOUNT_EXPIRED', 'play'), on: {} });
    expect(p.buttons()).toContain(labelFor('check-account'));
    // Not for an error the account's Status can't explain.
    p.show({ error: appError('STREAM_FAILED', 'play'), on: { retry: vi.fn() } });
    expect(p.buttons()).not.toContain(labelFor('check-account'));
    // The account check's card (US-04) and the Status screen's own check: no Check account.
    p.show({
      error: appError('ACCOUNT_DISABLED', 'check-account'),
      on: { 'edit-details': vi.fn() },
    });
    expect(p.buttons()).not.toContain(labelFor('check-account'));
    // A screen's own Check account wins.
    const own = vi.fn();
    p.show({ error: appError('ACCOUNT_DISABLED', 'play'), on: { 'check-account': own } });
    p.focus('panel');
    p.press('right');
    p.press('ok');
    expect(own).toHaveBeenCalledOnce();
    expect(p.opened).toEqual(['/accounts/x']);
    // French.
    const fr = page('desktop', 'fr');
    sync(() => fr.statusActive.set('/accounts/x'));
    fr.show({ error: appError('ACCOUNT_EXPIRED', 'play'), on: {} });
    expect(fr.buttons()).toContain('Vérifier le compte');
  });

  it('tries again by itself once the device is back online, once per return (03 §6.1)', () => {
    const p = page();
    const retry = vi.fn();
    sync(() => p.online.set(false));
    p.show({ error: appError('DEVICE_OFFLINE', 'load-category'), on: { retry } });
    expect(retry).not.toHaveBeenCalled();
    sync(() => p.online.set(true));
    expect(retry).toHaveBeenCalledTimes(1);
    // Still offline for the provider: the panel stays and waits for the next return.
    sync(() => p.online.set(false));
    sync(() => p.online.set(true));
    expect(retry).toHaveBeenCalledTimes(2);
    // A newer handler (the screen rendered again) is the one pressed.
    const newer = vi.fn();
    p.show({ error: appError('DEVICE_OFFLINE', 'load-category'), on: { retry: newer } });
    sync(() => p.online.set(false));
    sync(() => p.online.set(true));
    expect(newer).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('never tries again by itself on the account check, for another condition, or once gone', () => {
    const p = page();
    const retry = vi.fn();
    sync(() => p.online.set(false));
    p.show({ error: appError('DEVICE_OFFLINE', 'check-account'), on: { retry } });
    sync(() => p.online.set(true));
    p.show({ error: appError('PROVIDER_UNREACHABLE', 'load-category'), on: { retry } });
    sync(() => p.online.set(false));
    sync(() => p.online.set(true));
    expect(retry).not.toHaveBeenCalled();
    p.show({ error: appError('DEVICE_OFFLINE', 'play'), on: { retry } });
    sync(() => render(null, p.host));
    sync(() => p.online.set(false));
    sync(() => p.online.set(true));
    expect(retry).not.toHaveBeenCalled();
  });

  it('offers Try here anyway after another app for a format, in both languages (US-28 AC4)', () => {
    const en = page();
    const error = appError('FORMAT_UNSUPPORTED', 'play');
    const on = { 'open-external': vi.fn(), retry: vi.fn(), back: vi.fn() };
    en.show({ error, context: { container: 'mkv' }, on, labels: { 'open-external': 'Copy' } });
    expect(en.host.textContent).toContain('This video is MKV, which this device can’t play.');
    expect(en.buttons()).toEqual(['Copy', 'Try here anyway', labelFor('back'), 'Details']);
    const fr = page('tv', 'fr');
    fr.show({ error, context: { container: 'avi' }, on: { retry: vi.fn(), back: vi.fn() } });
    expect(fr.host.textContent).toContain(
      'Cette vidéo est au format AVI, que ce téléviseur ne sait pas lire.',
    );
    expect(fr.buttons()).toEqual(['Essayer ici quand même', labelFor('back', 'fr'), 'Détails']);
    // Elsewhere, Try again keeps its own words.
    fr.show({ error: appError('PROVIDER_DOWN', 'play'), on: { retry: vi.fn() } });
    expect(fr.buttons()[0]).toBe(labelFor('retry', 'fr'));
  });

  it('speaks French', () => {
    const p = page('desktop', 'fr');
    const error = appError('AUTH_REFUSED', 'check-account');
    p.show({ error, on: { 'edit-details': vi.fn(), retry: vi.fn() } });
    expect(p.host.querySelector('h2')?.textContent).toBe(wordsFor(error, {}, 'fr').title);
    expect(p.buttons()).toEqual([labelFor('edit-details', 'fr'), 'Détails']);
  });
});
