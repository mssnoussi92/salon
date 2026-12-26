// The Accounts manager (US-06; S07, 05 §4.4, §4.14.1, §4.15.2, §4.16, §5.4, §5.8) in the real
// shell: what a row shows, the focus map, the row's menu, Use this account, Replace details…
// (US-08), Status (US-50), Rename (a Save with the masked nickname it opened with renames
// nothing: US-10), Delete with Cancel focused, Remove all accounts (US-10), the errors, Add
// account, an empty list, twenty accounts, TV, the phone and a narrow window, the mouse, and
// French. The root's saved accounts are the test-support fake. Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  account,
  DAY,
  fakeAccounts,
  idOf,
  NOW,
  settle,
  startAccounts,
  stopAccounts,
  sync,
} from './test-support.tsx';

// A viewport of a set size, so the list draws every row it holds (UI-04 measures it once).
let dom: Dom;
beforeEach(() => {
  dom = installDom(1366, 768);
});
afterEach(() => {
  stopAccounts();
  dom.restore();
});

/** The bidi isolates (U+2066–U+2069) a nickname comes in, and the no-break spaces as spaces. */
function plainChar(char: string): string {
  const code = char.charCodeAt(0);
  if (code >= 0x2066 && code <= 0x2069) return '';
  return code === 0xa0 || code === 0x202f ? ' ' : char;
}

/** Text as a screen reader gets it: the words with spaces between, no isolates, plain spaces. */
function plain(text: string | null | undefined): string {
  return Array.from(text ?? '')
    .map(plainChar)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What a row says, as `plain` gives it. */
const said = (element: Element | undefined): string =>
  element === undefined ? '' : plain(spokenText(element));

const HOUR = 3_600_000;

/** Three accounts, the second in use: "Main" (no expiry), "Backup" (in use, 5 h left), "Old". */
function three() {
  return fakeAccounts([
    account(1, { nickname: 'Main' }),
    account(2, {
      nickname: 'Backup',
      maskedHost: 'http://bac•••:8080',
      isActive: true,
      status: { state: 'active', checkedAt: NOW, expiresAt: NOW + 5 * HOUR },
      countdown: { band: 'warning', minutesLeft: 300 },
    }),
    account(3, {
      nickname: 'Old',
      maskedHost: 'http://old•••:8080',
      status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - 3 * DAY },
      countdown: { band: 'expired', minutesLeft: 0 },
    }),
  ]);
}

describe('the Accounts manager (US-06 AC1, AC2; 05 §4.4)', () => {
  it('one row per saved account in order: nickname, host partly hidden, status, expiry, In use on the one in use', async () => {
    const s = await startAccounts(three());
    expect(s.heading()).toBe('Accounts');
    expect(s.path()).toBe('/accounts');
    const rows = s.rows();
    expect(rows.map((row) => said(row))).toEqual([
      'Main http://pro•••:8080 Active No expiry',
      'Backup http://bac•••:8080 Active 5 h In use',
      // The date and time in the device's time zone (05 §7.6).
      expect.stringMatching(/^Old http:\/\/old•••:8080 Expired on \w+ 7 Dec, \d\d:\d\d$/),
    ]);
    expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(rows.every((row) => row.getAttribute('aria-haspopup') === 'menu')).toBe(true);
    expect(s.host.querySelector('ul[role="list"]')?.getAttribute('aria-label')).toBe(
      'Saved accounts',
    );
    // Never a user name or a whole host.
    expect(s.host.textContent).not.toMatch(/USER|PASS|provider\.example/);
    // Each account checked again on opening, the one in use first (AC4).
    await settle();
    expect(s.accounts.refresh.mock.calls[0]).toEqual([idOf(2)]);
  });

  it('keys: the focus starts on the account in use; Up reaches Add account, then ‹ Back; Down comes back', async () => {
    const s = await startAccounts(three());
    expect(s.focused()).toBe('list');
    expect(document.activeElement).toBe(s.rows()[1]);
    s.press('down');
    expect(document.activeElement).toBe(s.rows()[2]);
    s.press('up');
    s.press('up');
    expect(document.activeElement).toBe(s.rows()[0]);
    s.press('up');
    expect(s.focused()).toBe('add');
    s.press('left');
    expect(s.focused()).toBe('back');
    s.press('down');
    expect(s.focused()).toBe('list');
    expect(document.activeElement).toBe(s.rows()[0]);
  });

  it('‹ Back where there’s a pointer: the previous screen', async () => {
    const s = await startAccounts(three());
    const back = [...s.host.querySelectorAll('button')].find(
      (b) => plain(b.textContent) === 'Back',
    );
    sync(() => back?.click());
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('OK on a row opens its menu, named by the account: Use this account, Replace details…, Status, Rename, Delete; Back closes it on the row', async () => {
    const s = await startAccounts(three());
    s.press('down');
    s.press('ok');
    const menu = s.dialog();
    expect(plain(menu?.querySelector('h2')?.textContent)).toBe('Old');
    expect(
      [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])].map((b) => plain(b.textContent)),
    ).toEqual(['Use this account', 'Replace details…', 'Status', 'Rename', 'Delete']);
    expect(s.focused()).toBe('accounts-menu.use');
    s.press('back');
    expect(s.dialog()).toBeNull();
    expect(document.activeElement).toBe(s.rows()[2]);

    // The one in use has nothing to switch to.
    s.press('up');
    s.press('ok');
    expect(
      [...(s.dialog()?.querySelectorAll('[role="menuitem"]') ?? [])].map((b) =>
        plain(b.textContent),
      ),
    ).toEqual(['Replace details…', 'Status', 'Rename', 'Delete']);
    expect(s.focused()).toBe('accounts-menu.replace');
  });

  it('Replace details… (US-08): the account form’s replace mode for that account, on top; Back comes back', async () => {
    const s = await startAccounts(three());
    s.press('down');
    s.press('ok');
    s.press('down');
    expect(s.focused()).toBe('accounts-menu.replace');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(3)}`);
    expect(s.heading()).toBe('Replace details');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Accounts');
    expect(document.activeElement).toBe(s.rows()[2]);
  });

  it('Status (US-50): that account’s Status on top; Back comes back to the row', async () => {
    const s = await startAccounts(three());
    s.press('down');
    s.press('ok');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('accounts-menu.status');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/accounts/${idOf(3)}`);
    expect(plain(s.heading())).toBe('Old · Status');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Accounts');
    expect(document.activeElement).toBe(s.rows()[2]);
  });

  it('Use this account: the switch, a toast, and Home', async () => {
    const s = await startAccounts(three());
    s.press('up');
    s.press('ok');
    s.press('ok');
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(1));
    expect(s.heading()).toBe('Home');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.toasts().map(plain)).toEqual(['Now using “Main”.']);
  });

  it('a switch that failed: the error table’s words in a dialog, OK closes it, and the list stays', async () => {
    const accounts = three();
    accounts.activate.mockResolvedValue({
      kind: 'failed',
      error: appError('PROVIDER_UNREACHABLE', 'switch-account'),
    });
    const s = await startAccounts(accounts);
    s.press('up');
    s.press('ok');
    s.press('ok');
    await settle();
    const dialog = s.dialog();
    expect(dialog?.querySelector('h2')?.textContent).toBeTruthy();
    expect(plain(dialog?.textContent)).toContain('PROVIDER_UNREACHABLE');
    expect(s.focused()).toBe('accounts-error.ok');
    s.press('ok');
    expect(s.dialog()).toBeNull();
    expect(s.heading()).toBe('Accounts');
    expect(s.rows()).toHaveLength(3);
  });
});

describe('Rename (US-06 AC3; 05 §4.14.1)', () => {
  it('the field takes the focus with the nickname; empty, it says so and keeps the focus; Save renames', async () => {
    const s = await startAccounts(three());
    s.press('ok');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('accounts-menu.rename');
    s.press('ok');
    const dialog = s.dialog();
    expect(plain(dialog?.querySelector('h2')?.textContent)).toBe('Rename account');
    expect(s.focused()).toBe('account-rename.name');
    const input = dialog?.querySelector('input');
    expect(input?.value).toBe('Backup');

    sync(() => {
      if (input === null || input === undefined) return;
      input.value = '   ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    sync(() => s.button('Save', s.dialog() ?? document).click());
    await settle();
    expect(plain(s.dialog()?.textContent)).toContain('Give the account a nickname.');
    expect(s.accounts.rename).not.toHaveBeenCalled();
    expect(s.focused()).toBe('account-rename.name');

    sync(() => {
      const field = s.dialog()?.querySelector('input');
      if (field === null || field === undefined) return;
      field.value = 'Kitchen';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    sync(() => s.button('Save', s.dialog() ?? document).click());
    await settle();
    expect(s.accounts.rename).toHaveBeenCalledWith(idOf(2), 'Kitchen');
    expect(s.dialog()).toBeNull();
    expect(said(s.rows()[1])).toMatch(/^Kitchen /);
    expect(s.toasts()).toEqual(['Account renamed.']);
    expect(document.activeElement).toBe(s.rows()[1]);
  });

  it('the field opens with the nickname as shown, masked (US-10): Save with that text keeps the stored one; a change renames', async () => {
    // The root masks a host or a credential in a nickname wherever it shows (US-10).
    const masked = 'http://pro•••:8080 US•••';
    const s = await startAccounts(
      fakeAccounts([account(1, { nickname: masked, isActive: true }), account(2)]),
    );
    const rename = (text?: string): void => {
      s.press('ok');
      s.press('down');
      s.press('down');
      s.press('ok');
      expect(s.dialog()?.querySelector('input')?.value).toBe(masked);
      if (text !== undefined)
        sync(() => {
          const field = s.dialog()?.querySelector('input');
          if (field === null || field === undefined) return;
          field.value = text;
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
      sync(() => s.button('Save', s.dialog() ?? document).click());
    };
    rename();
    await settle();
    // The text it opened with: nothing renamed, the dialog closes on the row, no toast.
    expect(s.accounts.rename).not.toHaveBeenCalled();
    expect(s.dialog()).toBeNull();
    expect(s.toasts()).toEqual([]);
    expect(document.activeElement).toBe(s.rows()[0]);

    // The same text with spaces around it is the same text.
    rename(`  ${masked} `);
    await settle();
    expect(s.accounts.rename).not.toHaveBeenCalled();
    expect(s.dialog()).toBeNull();

    // Any change renames.
    rename('Living room');
    await settle();
    expect(s.accounts.rename).toHaveBeenCalledWith(idOf(1), 'Living room');
    expect(s.toasts()).toEqual(['Account renamed.']);
  });

  it('a rename that failed says why under the field', async () => {
    const accounts = three();
    accounts.rename.mockResolvedValue({
      kind: 'failed',
      error: appError('STORAGE_FULL', 'rename-account'),
    });
    const s = await startAccounts(accounts);
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('ok');
    sync(() => {
      const field = s.dialog()?.querySelector('input');
      if (field === null || field === undefined) return;
      field.value = 'Kitchen';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    sync(() => s.button('Save', s.dialog() ?? document).click());
    await settle();
    expect(s.accounts.rename).toHaveBeenCalledWith(idOf(2), 'Kitchen');
    expect(s.dialog()?.querySelector('[role="alert"], [aria-invalid="true"]')).not.toBeNull();
    expect(s.dialog()).not.toBeNull();
  });
});

describe('Delete (US-06 AC3; 05 §4.16, §4.15.2)', () => {
  it('asks first with Cancel focused; Back keeps the account; the one in use says which opens next', async () => {
    const s = await startAccounts(three());
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    const dialog = s.dialog();
    expect(plain(dialog?.querySelector('h2')?.textContent)).toBe(
      'Delete “Backup” from this device?',
    );
    expect(plain(dialog?.textContent)).toContain(
      'Favourites and progress for its server are kept.',
    );
    expect(plain(dialog?.textContent)).toContain('You’re using it now: Salon switches to “Main”.');
    expect(s.focused()).toBe('account-delete.cancel');
    s.press('back');
    expect(s.dialog()).toBeNull();
    expect(s.accounts.remove).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(s.rows()[1]);

    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    s.press('right');
    expect(s.focused()).toBe('account-delete.confirm');
    s.press('ok');
    await settle();
    expect(s.accounts.remove).toHaveBeenCalledWith(idOf(2));
    expect(s.rows().map((row) => said(row).split(' ')[0])).toEqual(['Main', 'Old']);
    expect(s.toasts().map(plain)).toEqual(['“Backup” deleted. Now using “Main”.']);
    expect(s.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(s.host.contains(document.activeElement)).toBe(true);
  });

  it('the last account: the dialog says so, and Delete goes back to Welcome', async () => {
    const s = await startAccounts(fakeAccounts([account(1, { nickname: 'Main', isActive: true })]));
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    expect(plain(s.dialog()?.textContent)).toContain('It’s the last account on this device');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Welcome');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.toasts().map(plain)).toEqual(['“Main” deleted.']);
  });

  it('a deletion that failed shows why; the account stays', async () => {
    const accounts = three();
    accounts.remove.mockResolvedValue({
      kind: 'failed',
      error: appError('UNKNOWN', 'remove-account'),
    });
    const s = await startAccounts(accounts);
    s.press('down');
    s.press('ok');
    // Old's menu: Use this account, Replace details…, Status, Rename, Delete.
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.focused()).toBe('accounts-error.ok');
    expect(plain(s.dialog()?.textContent)).toContain('UNKNOWN');
    s.press('ok');
    expect(s.dialog()).toBeNull();
    expect(s.rows()).toHaveLength(3);
  });
});

describe('Remove all accounts (US-10; 05 §4.12, §4.15.2, §4.16)', () => {
  it('at the foot: Down from the last row reaches it, Up comes back; it asks first with Cancel focused, and Back keeps every account', async () => {
    const s = await startAccounts(three());
    s.press('down');
    expect(document.activeElement).toBe(s.rows()[2]);
    s.press('down');
    expect(s.focused()).toBe('remove-all');
    expect(plain(document.activeElement?.textContent)).toBe('Remove all accounts from this device');
    s.press('up');
    expect(s.focused()).toBe('list');
    expect(document.activeElement).toBe(s.rows()[2]);
    s.press('down');
    s.press('ok');
    const dialog = s.dialog();
    expect(plain(dialog?.querySelector('h2')?.textContent)).toBe(
      'Remove all accounts from this device?',
    );
    expect(plain(dialog?.textContent)).toContain('Every saved login goes');
    expect(plain(dialog?.textContent)).toContain('goes back to the welcome screen');
    expect(plain(dialog?.textContent)).toContain('Favourites and progress are kept');
    expect(s.focused()).toBe('accounts-remove-all.cancel');
    s.press('back');
    expect(s.dialog()).toBeNull();
    expect(s.accounts.removeAll).not.toHaveBeenCalled();
    expect(s.focused()).toBe('remove-all');
    s.press('ok');
    s.press('ok');
    expect(s.dialog()).toBeNull();
    expect(s.accounts.removeAll).not.toHaveBeenCalled();
    expect(s.rows()).toHaveLength(3);
  });

  it('Remove all: every account goes, a toast says so, and Welcome opens on a new stack', async () => {
    const s = await startAccounts(three());
    sync(() => s.button('Remove all accounts from this device').click());
    sync(() => s.button('Remove all', s.dialog() ?? document).click());
    await settle();
    expect(s.accounts.removeAll).toHaveBeenCalledOnce();
    expect(s.heading()).toBe('Welcome');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.toasts().map(plain)).toEqual(['Every account was removed from this device.']);
  });

  it('a removal that failed shows why, its Details masked (US-58 AC2); the accounts stay', async () => {
    const accounts = three();
    accounts.removeAll.mockResolvedValue({
      kind: 'failed',
      // A producer that slipped: Details never shows a URL, a host or a credential.
      error: appError('STORAGE_FULL', 'remove-all-accounts', {
        details: 'GET http://provider.example:8080/live/USER/PASS/1.ts username=USER',
      }),
    });
    const s = await startAccounts(accounts);
    s.press('down');
    s.press('down');
    s.press('ok');
    s.press('right');
    expect(s.focused()).toBe('accounts-remove-all.confirm');
    s.press('ok');
    await settle();
    expect(s.focused()).toBe('accounts-error.ok');
    expect(plain(s.dialog()?.textContent)).toContain('STORAGE_FULL · remove-all-accounts');
    expect(s.dialog()?.textContent).not.toMatch(/USER|PASS|provider\.example|http:/);
    s.press('ok');
    expect(s.rows()).toHaveLength(3);
    expect(s.heading()).toBe('Accounts');
  });

  it('no account saved: no Remove all', async () => {
    const s = await startAccounts(fakeAccounts([]));
    expect(plain(s.host.textContent)).not.toContain('Remove all');
  });
});

describe('Add account, an empty list, many accounts, the page only', () => {
  it('Add account opens the account form on top; Back comes back to the list', async () => {
    const s = await startAccounts(three());
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('add');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Add your IPTV account');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Accounts');
  });

  it('no account saved: why, what to do, and Add account focused (05 §4.15.2)', async () => {
    const s = await startAccounts(fakeAccounts([]));
    expect(plain(s.host.textContent)).toContain('No account is saved on this device.');
    expect(plain(s.host.textContent)).toContain('Add one to start watching.');
    expect(s.focused()).toBe('add');
    expect(s.rows()).toEqual([]);
  });

  it('twenty accounts: the list scrolls by key to the last one and back (AC2)', async () => {
    const list = Array.from({ length: 20 }, (_, i) =>
      account(i + 1, { nickname: `Account ${String(i + 1)}`, isActive: i === 0 }),
    );
    const s = await startAccounts(fakeAccounts(list));
    for (let i = 0; i < 19; i += 1) s.press('down');
    expect(said(document.activeElement ?? undefined)).toMatch(/^Account 20 /);
    s.press('ok');
    expect(plain(s.dialog()?.querySelector('h2')?.textContent)).toBe('Account 20');
    s.press('back');
    for (let i = 0; i < 19; i += 1) s.press('up');
    expect(said(document.activeElement ?? undefined)).toMatch(/^Account 1 /);
  });

  it('a browser that keeps nothing: the notice that the account lasts for the page', async () => {
    const s = await startAccounts(
      fakeAccounts([account(1, { nickname: 'Main', isActive: true })], 'page'),
    );
    expect(plain(s.host.textContent)).toContain('this account lasts until the page is reloaded');
  });
});

describe('the modes (05 §3.1, §5.8, §8.2)', () => {
  it('TV: no ‹ Back (the remote has its key), the TV sentence; Back returns to Home', async () => {
    const s = await startAccounts(three(), { uiMode: 'tv' });
    const labels = [...s.host.querySelectorAll('button')].map((b) => plain(b.textContent));
    expect(labels).not.toContain('Back');
    expect(labels).toContain('Add account');
    // The wall names the focused account; away from the rows, the screen and what its rows do.
    expect(plain(s.host.textContent)).not.toContain('Press OK on one to use it');
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('add');
    expect(plain(s.host.textContent)).toContain('Press OK on one to use it');
    expect(s.rows()[0]?.className).not.toMatch(/stacked/);
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('the phone: the rows in three lines with ⋯; a tap opens the menu in a sheet', async () => {
    const s = await startAccounts(three(), { uiMode: 'touch', width: 412 });
    const row = s.rows()[0];
    expect(row?.className).toMatch(/stacked/);
    expect(plain(s.host.textContent)).toContain(
      'Choose one to use it, replace its details, see its status, rename it or delete it.',
    );
    // Add account is what one does most here: in the table's slot, not twice on the page.
    const page = [...s.host.querySelectorAll('main button')].map((b) => plain(b.textContent));
    expect(page).not.toContain('Add account');
    expect(s.shell.context.stage?.parts.slot.get()?.main?.label).toBe('Add account');
    // Remove all accounts (US-10) full width at the foot, as the phone's other actions.
    expect(s.button('Remove all accounts from this device').className).toMatch(/removeAll/);
    sync(() => row?.click());
    const sheet = s.dialog();
    expect(sheet).not.toBeNull();
    expect(s.button('Close', sheet ?? document)).toBeDefined();
    expect([...(sheet?.querySelectorAll('[role="menuitem"]') ?? [])]).toHaveLength(5);
  });

  it('a narrow desktop window draws the phone’s rows; a click opens the menu as OK does', async () => {
    const s = await startAccounts(three(), { width: 600 });
    expect(s.rows()[0]?.className).toMatch(/stacked/);
    sync(() => s.rows()[2]?.click());
    expect(plain(s.dialog()?.querySelector('h2')?.textContent)).toBe('Old');
    sync(() => s.button('Use this account', s.dialog() ?? document).click());
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(3));
    expect(s.heading()).toBe('Home');
  });

  it('French: every word of the screen', async () => {
    const s = await startAccounts(three(), { locale: 'fr-FR' });
    expect(s.heading()).toBe('Comptes');
    expect(plain(s.host.textContent)).toContain('Ajouter un compte');
    expect(said(s.rows()[0])).toContain('Sans expiration');
    expect(said(s.rows()[1])).toContain('Utilisé');
    s.press('ok');
    expect(
      [...(s.dialog()?.querySelectorAll('[role="menuitem"]') ?? [])].map((b) =>
        plain(b.textContent),
      ),
    ).toEqual(['Remplacer les identifiants…', 'État', 'Renommer', 'Supprimer']);
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    expect(plain(s.dialog()?.querySelector('h2')?.textContent)).toBe(
      'Supprimer « Backup » de cet appareil ?',
    );
    s.press('back');
    sync(() => s.button('Supprimer tous les comptes de cet appareil').click());
    expect(plain(s.dialog()?.querySelector('h2')?.textContent)).toBe(
      'Supprimer tous les comptes de cet appareil ?',
    );
    expect(plain(s.dialog()?.textContent)).toContain('Les favoris et la progression');
    expect(
      [...(s.dialog()?.querySelectorAll('button') ?? [])].map((b) => plain(b.textContent)),
    ).toEqual(['Annuler', 'Tout supprimer']);
  });
});
