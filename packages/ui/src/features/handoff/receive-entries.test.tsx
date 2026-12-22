// Where **Receive from my phone** is offered (US-05a; 05 §4.3 "Where it's offered", §4.1, §4.2,
// §4.4, §5.4): the TV welcome (first and focused, the line under it; a late companion takes the
// focus only before the first key), the TV add form (above the fields, one Up from the server
// field, not in replace mode) and Accounts (before Add account, one Left away). TV mode only, and
// never while the companion doesn't offer the handoff (US-05 AC7). Home's expiry banner is
// expiry-banner.test.tsx's.
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { account, fakeAccounts, startAccounts, stopAccounts } from '../accounts/test-support.tsx';
import {
  fakeSession,
  REPLACE_PATH,
  SAVED,
  startForm,
  stopForms,
} from '../onboarding/account-form-test-support.tsx';
import { settle, startWelcome, stopWelcomes, sync } from '../onboarding/test-support.tsx';

afterEach(() => {
  stopWelcomes();
  stopForms();
  stopAccounts();
});

const OPEN = 'Receive from my phone';
const EASIEST = 'The easiest way: no typing with the remote';

const labels = (host: HTMLElement): (string | null)[] =>
  [...host.querySelectorAll('main button')].map((b) => b.textContent);

describe('the TV welcome (05 §4.1 "Welcome with the companion")', () => {
  it('puts Receive from my phone first and focused, the line under it, Add an account under that', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    expect(labels(w.host)).toEqual(['About', OPEN, 'Add an account']);
    expect(w.text()).toContain(EASIEST);
    expect(w.focused()).toBe('receive');
    w.press('down');
    expect(w.focused()).toBe('add');
    w.press('up');
    w.press('up');
    expect(w.focused()).toBe('about');
  });

  it('OK opens S04; Back comes back to the welcome', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    w.press('ok');
    await settle();
    expect(w.heading()).toBe('Receive accounts');
    w.press('back');
    await settle();
    expect(w.focused()).toBe('receive');
  });

  it('without the companion, the two-action welcome (US-05 AC7)', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(false) });
    expect(labels(w.host)).toEqual(['About', 'Add an account']);
    expect(w.text()).not.toContain(EASIEST);
    expect(w.focused()).toBe('add');
  });

  it('a companion answering late takes the focus while no key was pressed', async () => {
    const receive = writable(false);
    const w = await startWelcome({ uiMode: 'tv', receive });
    sync(() => receive.set(true));
    await settle();
    expect(w.focused()).toBe('receive');
  });

  it('… and leaves it where it is once a key was pressed', async () => {
    const receive = writable(false);
    const w = await startWelcome({ uiMode: 'tv', receive });
    w.press('up');
    expect(w.focused()).toBe('about');
    sync(() => receive.set(true));
    await settle();
    expect(w.focused()).toBe('about');
    expect(labels(w.host)).toContain(OPEN);
  });

  it('isn’t on the phone or the desktop welcome: receiving there is Later (05 §4.1)', async () => {
    const w = await startWelcome({ uiMode: 'desktop', receive: writable(true) });
    expect(labels(w.host)).not.toContain(OPEN);
  });
});

describe('the TV add form (05 §4.2)', () => {
  it('shows Receive from my phone above the fields; the server field keeps the focus, Up reaches it', async () => {
    const h = await startForm({ uiMode: 'tv', receive: writable(true) });
    expect(h.button(OPEN)).toBeDefined();
    expect(h.focused()).toBe('server');
    h.press('up');
    expect(h.focused()).toBe('receive');
    h.press('ok');
    await settle();
    expect(h.heading()).toBe('Receive accounts');
    expect(h.shell.context.navigation.path.get()).toBe('/receive?from=form');
  });

  it('isn’t there without the companion, nor in replace mode, nor off TV', async () => {
    const without = await startForm({ uiMode: 'tv', receive: writable(false) });
    expect(without.text()).not.toContain(OPEN);
    stopForms();
    const desktop = await startForm({ uiMode: 'desktop', receive: writable(true) });
    expect(desktop.text()).not.toContain(OPEN);
    stopForms();
    const session = fakeSession(null);
    session.target.mockResolvedValue(SAVED);
    const replace = await startForm({
      session,
      uiMode: 'tv',
      root: '/accounts',
      receive: writable(true),
    });
    await replace.open(REPLACE_PATH);
    expect(replace.text()).toContain('Replace details for');
    expect(replace.text()).not.toContain(OPEN);
  });
});

describe('Accounts (05 §4.4)', () => {
  it('TV: Receive from my phone before Add account, one Left from it; OK opens S04', async () => {
    const s = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
      uiMode: 'tv',
      receive: writable(true),
    });
    const top = [...s.host.querySelectorAll('main button')].map((b) => b.textContent);
    expect(top.indexOf(OPEN)).toBeGreaterThanOrEqual(0);
    expect(top.indexOf(OPEN)).toBeLessThan(top.indexOf('Add account'));
    s.press('up');
    expect(s.focused()).toBe('add');
    s.press('left');
    expect(s.focused()).toBe('receive');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/receive');
  });

  it('not on the desktop, and not without the companion', async () => {
    const desktop = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
      uiMode: 'desktop',
      receive: writable(true),
    });
    expect(desktop.host.textContent).not.toContain(OPEN);
    stopAccounts();
    const tv = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
      uiMode: 'tv',
      receive: writable(false),
    });
    expect(tv.host.textContent).not.toContain(OPEN);
  });
});
