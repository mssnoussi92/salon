// The account switcher (US-07; S06, 05 §4.4, §5.4, §5.8, §8.2) in the real shell with the header:
// the accounts open it (the side sheet on TV and the desktop, a sheet on the phone); every saved account
// with its nickname, status and "In use"; the focus on the most recently used other
// account, so the switch is Up, Up, OK, OK (AC1); "Switching…" while it runs; that account's Home;
// a switch that failed; Back to the chip; Add account, Manage accounts… and the phone's Settings;
// each opening starting afresh; twenty accounts; the mouse and touch; a screen's Switch account;
// French. The root's saved accounts are the test-support fake. Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import sideStyles from '../../components/side-sheet.module.css';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import type { AccountChange } from './types.ts';
import {
  account,
  fakeAccounts,
  idOf,
  NOW,
  settle,
  startSwitcher,
  stopAccounts,
  sync,
  type SwitcherHarness,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom(1920, 1080);
});
afterEach(() => {
  stopAccounts();
  dom.restore();
});

/** Text as a screen reader gets it: no bidi isolates, plain spaces. */
function plain(text: string | null | undefined): string {
  return Array.from(text ?? '')
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code >= 0x2066 && code <= 0x2069) return '';
      return code === 0xa0 || code === 0x202f ? ' ' : char;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

const said = (element: Element | null | undefined): string =>
  element === null || element === undefined ? '' : plain(spokenText(element));

const HOUR = 3_600_000;

/**
 * Four accounts, the second in use, the third the one in use before: "Main", "Backup" (in use,
 * 5 h left), "Spare", "Old" (expired).
 */
function four(before = idOf(3)) {
  return fakeAccounts(
    [
      account(1, { nickname: 'Main' }),
      account(2, {
        nickname: 'Backup',
        maskedHost: 'http://bac•••:8080',
        isActive: true,
        status: { state: 'active', checkedAt: NOW, expiresAt: NOW + 5 * HOUR },
        countdown: { band: 'warning', minutesLeft: 300 },
      }),
      account(3, { nickname: 'Spare', maskedHost: 'http://spa•••:2095' }),
      account(4, {
        nickname: 'Old',
        status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - 3 * 24 * HOUR },
        countdown: { band: 'expired', minutesLeft: 0 },
      }),
    ],
    'device',
    before,
  );
}

/** Waits for the switcher's lazy chunk and its dialog. */
async function shown(s: SwitcherHarness): Promise<HTMLElement> {
  await vi.waitFor(() => {
    if (s.dialog()?.querySelector('h2') === null || s.dialog() === null) throw new Error('none');
  });
  await settle();
  const dialog = s.dialog();
  if (dialog === null) throw new Error('no switcher');
  return dialog;
}

describe('from the chip on TV (US-07 AC1, AC2; 05 §4.4, §5.4)', () => {
  it('Up, Up, OK, OK from Home’s first row: the sheet on the account in use before, then the switch, a toast and its Home', async () => {
    const s = await startSwitcher(four(), { uiMode: 'tv' });
    expect(s.heading()).toBe('Home');
    expect(s.focused()).toBe('first');
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('account');
    s.press('ok');
    const popover = await shown(s);
    expect(plain(popover.querySelector('h2')?.textContent)).toBe('Accounts');
    expect(popover.querySelector(`.${sideStyles.side ?? 'none'}`)).not.toBeNull();
    expect(s.chip().getAttribute('aria-expanded')).toBe('true');
    // The likely target (05 §5.4): Spare, in use before Backup.
    expect(s.focused()).toBe(`account-switcher.${idOf(3)}`);
    expect(said(document.activeElement)).toMatch(/^Spare /);
    s.press('ok');
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(3));
    expect(s.heading()).toBe('Home');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.dialog()).toBeNull();
    expect(s.toasts().map(plain)).toEqual(['Now using “Spare”.']);
    // The chip shows the account now in use.
    expect(plain(s.chip().textContent)).toContain('Spare');
    expect(s.chip().getAttribute('aria-expanded')).toBe('false');
  });

  it('every saved account in order: nickname, "In use" and the tick on the active one, a mark only for what ends or has; then Add account and Manage accounts…', async () => {
    const s = await startSwitcher(four(), { uiMode: 'tv' });
    sync(() => s.chip().click());
    await shown(s);
    const rows = s.rows();
    expect(rows.map((row) => said(row))).toEqual([
      'Main Active, No expiry',
      'Backup In use 5 h Active',
      'Spare Active, No expiry',
      expect.stringMatching(/^Old Expired on /),
    ]);
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ]);
    // OK switches: no menu behind a row.
    expect(rows.some((row) => row.hasAttribute('aria-haspopup'))).toBe(false);
    expect(plain(s.dialog()?.querySelector('h3')?.textContent)).toBe('Accounts');
    expect(s.actions()).toEqual(['Add account', 'Manage accounts…']);
    // Never a user name or a whole host.
    expect(s.dialog()?.textContent).not.toMatch(/USER|PASS|provider\.example/);
    // Nothing is checked on opening: the manager does that (US-06 AC4).
    expect(s.accounts.refresh).not.toHaveBeenCalled();
  });

  it('Back closes it and the focus goes back to the chip; the next opening starts on the likely target again', async () => {
    const s = await startSwitcher(four(), { uiMode: 'tv' });
    s.press('up');
    s.press('up');
    s.press('ok');
    await shown(s);
    s.press('down');
    expect(said(document.activeElement)).toMatch(/^Old /);
    s.press('back');
    expect(s.dialog()).toBeNull();
    expect(s.focused()).toBe('account');
    expect(s.chip().getAttribute('aria-expanded')).toBe('false');
    s.press('ok');
    await shown(s);
    expect(said(document.activeElement)).toMatch(/^Spare /);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('none in use before: the first other account; only the one in use: Add account', async () => {
    const s = await startSwitcher(
      fakeAccounts([account(1, { nickname: 'Main', isActive: true }), account(2)]),
      { uiMode: 'tv' },
    );
    sync(() => s.chip().click());
    await shown(s);
    expect(said(document.activeElement)).toMatch(/^Account 2 /);
    stopAccounts();

    const one = await startSwitcher(
      fakeAccounts([account(1, { nickname: 'Main', isActive: true })]),
      { uiMode: 'tv' },
    );
    sync(() => one.chip().click());
    await shown(one);
    expect(one.focused()).toBe('account-switcher.add');
    // Up reaches the one in use; OK on it just closes.
    one.press('up');
    expect(said(document.activeElement)).toMatch(/^Main /);
    one.press('ok');
    await settle();
    expect(one.dialog()).toBeNull();
    expect(one.accounts.activate).not.toHaveBeenCalled();
    expect(one.heading()).toBe('Home');
  });

  it('"Switching…" on the row while the switch runs, and another OK waits for it', async () => {
    const accounts = four();
    let finish: (change: AccountChange) => void = () => undefined;
    accounts.activate.mockReturnValueOnce(
      new Promise<AccountChange>((resolve) => {
        finish = resolve;
      }),
    );
    const s = await startSwitcher(accounts, { uiMode: 'tv' });
    s.press('up');
    s.press('up');
    s.press('ok');
    await shown(s);
    s.press('ok');
    await settle();
    expect(said(s.rows()[2])).toContain('Switching…');
    s.press('down');
    s.press('ok');
    expect(accounts.activate).toHaveBeenCalledTimes(1);
    sync(() => finish({ kind: 'done' }));
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.heading()).toBe('Home');
  });

  it('a switch that failed: the switcher closes, the error table’s words in a dialog, OK closes it on the chip', async () => {
    const accounts = four();
    accounts.activate.mockResolvedValue({
      kind: 'failed',
      error: appError('PROVIDER_UNREACHABLE', 'switch-account'),
    });
    const s = await startSwitcher(accounts, { uiMode: 'tv' });
    s.press('up');
    s.press('up');
    s.press('ok');
    await shown(s);
    s.press('ok');
    await settle();
    const dialog = s.dialog();
    expect(dialog?.querySelector('[role="radio"]')).toBeNull();
    expect(plain(dialog?.textContent)).toContain('PROVIDER_UNREACHABLE');
    expect(s.focused()).toBe('accounts-error.ok');
    s.press('ok');
    expect(s.dialog()).toBeNull();
    expect(s.focused()).toBe('account');
    expect(s.toasts()).toEqual([]);
  });

  it('Add account and Manage accounts… close it and open their screen on top; Back comes back to Home', async () => {
    const s = await startSwitcher(four(), { uiMode: 'tv' });
    s.press('up');
    s.press('up');
    s.press('ok');
    await shown(s);
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('account-switcher.add');
    s.press('down');
    expect(s.focused()).toBe('account-switcher.manage');
    s.press('up');
    s.press('ok');
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.heading()).toBe('Add your IPTV account');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');

    sync(() => s.chip().click());
    await shown(s);
    sync(() => s.button('Manage accounts…', s.dialog() ?? document).click());
    await settle();
    expect(s.path()).toBe('/accounts');
    expect(s.heading()).toBe('Accounts');
  });

  it('twenty accounts: the focus starts on the one in use before and the list scrolls by key', async () => {
    const list = Array.from({ length: 20 }, (_, i) =>
      account(i + 1, { nickname: `Account ${String(i + 1)}`, isActive: i === 0 }),
    );
    const s = await startSwitcher(fakeAccounts(list, 'device', idOf(15)), { uiMode: 'tv' });
    s.press('up');
    s.press('up');
    s.press('ok');
    await shown(s);
    expect(said(document.activeElement)).toMatch(/^Account 15 /);
    // The rows out of sight come after its first picture.
    await vi.waitFor(() => {
      dom.frames();
      expect(s.rows()).toHaveLength(20);
    });
    for (let i = 0; i < 5; i += 1) s.press('down');
    expect(said(document.activeElement)).toMatch(/^Account 20 /);
    s.press('down');
    expect(s.focused()).toBe('account-switcher.add');
    for (let i = 0; i < 20; i += 1) s.press('up');
    expect(said(document.activeElement)).toMatch(/^Account 1 /);
    s.press('ok');
    await settle();
    expect(s.dialog()).toBeNull();
  });
});

describe('the desktop, the phone, a screen and French (05 §3.1, §5.8, §8.2)', () => {
  it('the desktop: from the side with ✕, or a popover beside the accounts when it is short; a click on a row switches', async () => {
    const s = await startSwitcher(four(), { uiMode: 'desktop', width: 1366 });
    sync(() => s.chip().click());
    const side = await shown(s);
    // Four accounts and two actions: six lines, a popover.
    expect(side.querySelector(`.${sideStyles.popover ?? 'none'}`)).not.toBeNull();
    expect(() => s.button('Close', side)).toThrow();
    s.press('back');
    sync(() => s.accounts.list.set([...s.accounts.list.get(), account(5)]));
    sync(() => s.chip().click());
    const longer = await shown(s);
    expect(longer.querySelector(`.${sideStyles.side ?? 'none'}`)).not.toBeNull();
    expect(s.button('Close', longer)).toBeDefined();
    sync(() => s.rows()[0]?.click());
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(1));
    expect(s.heading()).toBe('Home');
    expect(s.toasts().map(plain)).toEqual(['Now using “Main”.']);
  });

  it('the phone: a sheet titled Accounts with the rows, Add account, Manage accounts… and Settings; a tap switches', async () => {
    const s = await startSwitcher(four(), { uiMode: 'touch', width: 412 });
    sync(() => s.chip().click());
    const sheet = await shown(s);
    expect(plain(sheet.querySelector('h2')?.textContent)).toBe('Accounts');
    expect(s.button('Close', sheet)).toBeDefined();
    expect(s.rows()).toHaveLength(4);
    expect(s.actions()).toEqual(['Add account', 'Manage accounts…', 'Settings']);
    sync(() => s.rows()[3]?.click());
    await settle();
    // An expired account still switches; its Home says so (US-07 AC3, US-09's banner).
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(4));
    expect(s.heading()).toBe('Home');
  });

  it('the phone: Settings closes the sheet and opens Settings', async () => {
    const s = await startSwitcher(four(), { uiMode: 'touch', width: 412 });
    sync(() => s.chip().click());
    await shown(s);
    sync(() => s.button('Settings', s.dialog() ?? document).click());
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.path()).toBe('/settings');
  });

  it('a screen’s Switch account: on the likely target; there, the one in use opens its Home', async () => {
    const s = await startSwitcher(
      fakeAccounts([account(1, { nickname: 'Main', isActive: true })]),
      {
        uiMode: 'tv',
      },
    );
    sync(() => s.shell.context.navigation.navigate('/add'));
    await settle();
    const { switcher } = s.shell.context;
    sync(() => switcher?.open(s.shell.context, { from: 'screen' }));
    await shown(s);
    expect(said(document.activeElement)).toMatch(/^Main /);
    s.press('ok');
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.heading()).toBe('Home');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.accounts.activate).not.toHaveBeenCalled();
  });

  it('a screen can offer Switch account only while a saved account is Active (US-51 AC2)', async () => {
    const accounts = fakeAccounts([
      account(1, { isActive: true, checkError: appError('AUTH_REFUSED', 'check-account') }),
      account(2, {
        status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - HOUR },
        countdown: { band: 'expired', minutesLeft: 0 },
      }),
    ]);
    const s = await startSwitcher(accounts);
    const canSwitch = s.shell.context.switcher?.canSwitch;
    const seen: boolean[] = [];
    const stop = canSwitch?.subscribe((value) => seen.push(value));
    expect(canSwitch?.get()).toBe(false);
    accounts.list.set([...accounts.list.get(), account(3)]);
    expect(canSwitch?.get()).toBe(true);
    stop?.();
    expect(seen).toContain(true);
  });

  it('French: the title, the rows and the actions', async () => {
    const s = await startSwitcher(four(), { uiMode: 'touch', width: 412, locale: 'fr-FR' });
    sync(() => s.chip().click());
    const sheet = await shown(s);
    expect(plain(sheet.querySelector('h2')?.textContent)).toBe('Comptes');
    expect(said(s.rows()[0])).toContain('Sans expiration');
    expect(said(s.rows()[1])).toContain('Utilisé');
    expect(s.actions()).toEqual(['Ajouter un compte', 'Gérer les comptes…', 'Réglages']);
    sync(() => s.rows()[0]?.click());
    await settle();
    expect(s.toasts().map(plain)).toEqual(['Compte utilisé : « Main ».']);
  });
});
