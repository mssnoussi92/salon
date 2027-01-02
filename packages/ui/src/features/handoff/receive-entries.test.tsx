// Where **Receive from my phone** is offered (US-05a; 05 §4.3 "Where it's offered", §4.1, §4.2,
// §4.4, §5.4): the TV welcome (its own tests are in onboarding/welcome.test.tsx), the TV add form (above the
// fields, one Up from the server field, not in replace mode) and Accounts (before Add account, one Left
// away). On the web in TV mode only, and never while the companion doesn't offer the handoff (US-05 AC7);
// the Android app's phone is receive-here.test.tsx's. Home's expiry banner is expiry-banner.test.tsx's.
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
import { settle, startWelcome, stopWelcomes } from '../onboarding/test-support.tsx';

afterEach(() => {
  stopWelcomes();
  stopForms();
  stopAccounts();
});

const OPEN = 'Receive from my phone';

describe('the TV welcome (05 §4.1)', () => {
  it('OK on Receive from my phone opens S04; Back comes back to it', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    w.press('ok');
    await settle();
    expect(w.heading()).toBe('Receive accounts');
    w.press('back');
    await settle();
    expect(w.focused()).toBe('receive');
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
    for (const uiMode of ['desktop', 'touch'] as const) {
      const web = await startForm({ uiMode, receive: writable(true) });
      expect(web.host.querySelector('input')).not.toBeNull();
      expect(web.host.querySelector('[data-focus-id$="/receive"]')).toBeNull();
      stopForms();
    }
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

  it('not on a laptop nor on a phone’s browser, and not without the companion', async () => {
    for (const uiMode of ['desktop', 'touch'] as const) {
      const web = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
        uiMode,
        receive: writable(true),
      });
      expect(web.host.textContent).toContain('Add account');
      expect(web.host.querySelector('[data-focus-id$="/receive"]')).toBeNull();
      stopAccounts();
    }
    const tv = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
      uiMode: 'tv',
      receive: writable(false),
    });
    expect(tv.host.textContent).not.toContain(OPEN);
  });
});
