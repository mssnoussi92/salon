// Settings → Data and privacy (US-53, SET-04; 05 §4.12, §4.14.1, §4.15.2, §4.16, §5.4; OD-11) in
// the real shell: the four rows and whom each applies to, each confirmation (what goes, what stays,
// Cancel focused, Back cancels), what each action calls and what it leaves alone, one action at a
// time, the failures, Remove all accounts (US-10's dialog, then Welcome), Reset app, by keys on TV,
// the mouse on the desktop, a finger on the phone, and French. The root's actions are the
// test-support fake; placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { account, fakeAccounts } from '../accounts/test-support.tsx';
// The support loads Settings' lazy chunk before the tests (CHORE-FLAKE-8, -9).
import { fakeData, settle, startSettings, stopSettings, sync } from './test-support.tsx';
import type { SettingsData } from './types.ts';

afterEach(stopSettings);

/** Text as read: bidi isolates dropped, no-break spaces as spaces, runs of space as one. */
function plain(text: string | null | undefined): string {
  return Array.from(text ?? '')
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code < 0x2066 || code > 0x2069;
    })
    .join('')
    .replace(/[  ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');

const paneTitle = (): string | undefined =>
  document.querySelector('section h2')?.textContent ?? undefined;

/** Each pane row's lines (its name, whom it applies to, a value), one space apart. */
const rowTexts = (): string[] =>
  [...document.querySelectorAll<HTMLButtonElement>('section button')].map((b) =>
    [...b.querySelectorAll('*')]
      .filter((el) => el.children.length === 0 && plain(el.textContent) !== '')
      .map((el) => plain(el.textContent))
      .join(' '),
  );

/** Settings on TV, on Data and privacy's first row. */
async function onTvRows(data = fakeData()) {
  const s = await startSettings({ uiMode: 'tv', data });
  // Accounts, Display, Data and privacy, About.
  s.press('down');
  s.press('down');
  expect(paneTitle()).toBe('Data and privacy');
  s.press('right');
  expect(s.focused()).toBe('row.clear-cache');
  return { s, data };
}

describe('the section (05 §4.12; OD-11: whom each action applies to)', () => {
  it('shows the four rows in 05’s order, each saying whom it applies to and what it leaves', async () => {
    const { s } = await onTvRows();
    expect(rowTexts()).toEqual([
      'Clear catalogue cache Every saved account',
      'Clear watch progress The account in use: “Trial Monday”',
      'Remove all accounts from this device Every saved account (2)',
      'Reset app Everything on this device',
    ]);
    // Down walks the rows, without wrapping (05 §5.3), each explained by the wall; Left goes back to the
    // sections.
    expect(plain(s.wall())).toContain('They load again from the provider.');
    s.press('down');
    expect(plain(s.wall())).toContain(
      'the channel watched last, whatever its account. Favourites stay.',
    );
    s.press('down');
    expect(plain(s.wall())).toContain('Favourites and progress stay with their servers.');
    s.press('down');
    expect(plain(s.wall())).toContain('Salon starts again at the welcome screen.');
    expect(s.focused()).toBe('row.reset-app');
    s.press('down');
    expect(s.focused()).toBe('row.reset-app');
    s.press('left');
    expect(s.focused()).toBe('section.data');
  });

  it('follows the saved accounts: another account in use, one saved, none in use', async () => {
    const accounts = fakeAccounts([
      account(1, { nickname: 'Trial Monday' }),
      account(2, { nickname: 'Backup', isActive: true }),
    ]);
    await onTvRows(fakeData(accounts));
    expect(rowTexts()[1]).toBe('Clear watch progress The account in use: “Backup”');
    sync(() => accounts.list.set([account(3, { nickname: 'Living room' })]));
    expect(rowTexts()[1]).toBe('Clear watch progress No account in use');
    expect(rowTexts()[2]).toBe('Remove all accounts from this device Every saved account (1)');
  });

  it('is hidden when the root gives no actions (05 P6)', async () => {
    await startSettings({ uiMode: 'tv' });
    expect(document.querySelector('nav')?.textContent).not.toContain('Data and privacy');
  });
});

describe('its actions are a lazy part of the root’s (CHORE-SIZE-17)', () => {
  it('asked for when Settings opens, not before, and not by About', async () => {
    const loadData = vi.fn(() => Promise.resolve<SettingsData>(fakeData()));
    const s = await startSettings({ open: '/about', loadData });
    expect(loadData).not.toHaveBeenCalled();
    await s.open('/settings');
    expect(loadData).toHaveBeenCalledOnce();
    expect(document.querySelector('nav')?.textContent).toContain('Data and privacy');
    // Opened again: the same ones.
    await s.open('/home');
    await s.open('/settings');
    expect(loadData).toHaveBeenCalledOnce();
  });

  it('not loaded: Settings says it didn’t load, and Try again asks for it again', async () => {
    const loadData = vi.fn(() => Promise.resolve<SettingsData>(fakeData()));
    loadData.mockRejectedValueOnce(new Error('offline'));
    const s = await startSettings({ loadData });
    expect(s.host.textContent).toContain('This screen didn’t load');
    expect(document.querySelector('nav')).toBeNull();
    sync(() => s.button('Try again').click());
    await settle();
    expect(loadData).toHaveBeenCalledTimes(2);
    expect(document.querySelector('nav')?.textContent).toContain('Data and privacy');
  });
});

describe('Clear catalogue cache', () => {
  it('asks first with Cancel focused (US-53 AC1, 05 §4.16); Back cancels and nothing is cleared', async () => {
    const { s, data } = await onTvRows();
    s.press('ok');
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Clear the catalogue cache?');
    expect(plain(dialog()?.textContent)).toContain(
      'lists Salon keeps on this device go, for every saved account',
    );
    expect(plain(dialog()?.textContent)).toContain(
      'Accounts, favourites, watch progress, content languages and your other settings are kept.',
    );
    expect(s.focused()).toBe('settings-data-clear-cache.cancel');
    s.press('back');
    expect(dialog()).toBeNull();
    expect(s.focused()).toBe('row.clear-cache');
    // Cancel itself does the same.
    s.press('ok');
    s.press('ok');
    expect(dialog()).toBeNull();
    expect(data.clearCache).not.toHaveBeenCalled();
  });

  it('Clear cache clears it alone, says so, and the focus stays on the row', async () => {
    const { s, data } = await onTvRows();
    s.press('ok');
    s.press('right');
    expect(s.focused()).toBe('settings-data-clear-cache.confirm');
    s.press('ok');
    await settle();
    expect(data.clearCache).toHaveBeenCalledOnce();
    expect(data.clearProgress).not.toHaveBeenCalled();
    expect(data.accounts.removeAll).not.toHaveBeenCalled();
    expect(data.reset).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual(['Catalogue cache cleared.']);
    expect(s.focused()).toBe('row.clear-cache');
    expect(paneTitle()).toBe('Data and privacy');
  });

  it('says why when it failed (US-51a words, Details), and stays', async () => {
    const data = fakeData();
    data.clearCache.mockResolvedValue(appError('UNKNOWN', 'clear-cache'));
    const { s } = await onTvRows(data);
    s.press('ok');
    s.press('right');
    s.press('ok');
    await settle();
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Couldn’t clear the cache');
    expect(plain(dialog()?.textContent)).toContain('UNKNOWN · clear-cache');
    expect(s.focused()).toBe('accounts-error.ok');
    s.press('ok');
    expect(dialog()).toBeNull();
    expect(s.toasts()).toEqual([]);
    expect(s.focused()).toBe('row.clear-cache');
  });
});

describe('Clear watch progress', () => {
  it('names the account in use in its confirmation, clears only progress, and says so', async () => {
    const { s, data } = await onTvRows();
    s.press('down');
    s.press('ok');
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Clear watch progress?');
    expect(plain(dialog()?.textContent)).toContain(
      'Every resume point and Watched mark of “Trial Monday” goes, and of any other account on the same server.',
    );
    expect(plain(dialog()?.textContent)).toContain(
      'Favourites, and the progress on other servers, are kept.',
    );
    expect(s.focused()).toBe('settings-data-clear-progress.cancel');
    s.press('right');
    s.press('ok');
    await settle();
    expect(data.clearProgress).toHaveBeenCalledOnce();
    expect(data.clearCache).not.toHaveBeenCalled();
    expect(data.reset).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual(['Watch progress cleared.']);
    expect(s.focused()).toBe('row.clear-progress');
  });

  it.each([
    ['en-GB', 'The channel watched last goes too, whatever its account.'],
    ['fr-FR', 'La dernière chaîne regardée aussi, quel que soit son compte.'],
  ] as const)('%s: one account in view, the last channel goes too (#85)', async (locale, line) => {
    const s = await startSettings({ uiMode: 'tv', locale, data: fakeData() });
    for (const key of ['down', 'down', 'right', 'down', 'ok'] as const) s.press(key);
    expect(plain(dialog()?.textContent)).toContain(line);
  });

  it('under All accounts it says every saved account, before and in the confirmation (US-71)', async () => {
    const data = fakeData(fakeAccounts([account(1), account(2)]));
    data.progressOfAll.set(true);
    // No account in use: the row still acts on those saved.
    const { s } = await onTvRows(data);
    s.press('down');
    expect(document.activeElement?.textContent).toContain('Every saved account');
    s.press('ok');
    const words = plain(dialog()?.textContent);
    expect(words).toContain('Every resume point and Watched mark goes, for every saved account.');
    expect(words).toContain('The channel watched last goes too.');
    expect(words).toContain('Favourites are kept.');
    expect(words).not.toContain('other servers');
    s.press('right');
    s.press('ok');
    await settle();
    expect(data.clearProgress).toHaveBeenCalledOnce();
  });

  it('with no account in use the row stays focusable but opens nothing', async () => {
    const data = fakeData(fakeAccounts([account(1)]));
    const { s } = await onTvRows(data);
    s.press('down');
    expect(s.focused()).toBe('row.clear-progress');
    expect(document.activeElement?.getAttribute('aria-disabled')).toBe('true');
    s.press('ok');
    expect(dialog()).toBeNull();
    expect(data.clearProgress).not.toHaveBeenCalled();
  });

  it('one action at a time: the running row says so, and another row opens nothing meanwhile', async () => {
    const data = fakeData();
    let finish: (value: null) => void = () => undefined;
    data.clearProgress.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { s } = await onTvRows(data);
    s.press('down');
    s.press('ok');
    s.press('right');
    s.press('ok');
    await settle();
    expect(rowTexts()[1]).toContain('Clearing…');
    s.press('up');
    s.press('ok');
    expect(dialog()).toBeNull();
    sync(() => finish(null));
    await settle();
    expect(rowTexts()[1]).not.toContain('Clearing…');
    expect(data.clearCache).not.toHaveBeenCalled();
  });
});

describe('Remove all accounts (US-10 AC3 delivered here)', () => {
  it('opens US-10’s own confirmation; Remove all removes every account and Welcome opens', async () => {
    const { s, data } = await onTvRows();
    s.press('down');
    s.press('down');
    s.press('ok');
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe(
      'Remove all accounts from this device?',
    );
    expect(plain(dialog()?.textContent)).toContain('Favourites and progress are kept');
    expect(s.focused()).toBe('accounts-remove-all.cancel');
    s.press('right');
    s.press('ok');
    await settle();
    expect(data.accounts.removeAll).toHaveBeenCalledOnce();
    expect(data.clearCache).not.toHaveBeenCalled();
    expect(data.reset).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual(['Every account was removed from this device.']);
    // The stand-in Welcome, on a new stack (05 §4.15.2).
    expect(s.heading()).toBe('Login');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
  });

  it('with no account saved the row opens nothing', async () => {
    const data = fakeData(fakeAccounts([]));
    const { s } = await onTvRows(data);
    expect(rowTexts()[2]).toBe('Remove all accounts from this device No account saved');
    s.press('down');
    s.press('down');
    s.press('ok');
    expect(dialog()).toBeNull();
  });
});

describe('Reset app (US-53 AC2)', () => {
  it('says everything goes and Salon starts at Welcome; Reset hands it to the root, the row busy until the reload', async () => {
    const { s, data } = await onTvRows();
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Reset Salon?');
    expect(plain(dialog()?.textContent)).toContain(
      'every saved account and its login, favourites, watch progress, content languages, settings and the catalogue lists',
    );
    expect(plain(dialog()?.textContent)).toContain('starts again at the welcome screen');
    expect(s.focused()).toBe('settings-data-reset-app.cancel');
    s.press('back');
    expect(data.reset).not.toHaveBeenCalled();
    s.press('ok');
    s.press('right');
    s.press('ok');
    await settle();
    expect(data.reset).toHaveBeenCalledOnce();
    expect(data.accounts.removeAll).not.toHaveBeenCalled();
    expect(rowTexts()[3]).toContain('Resetting…');
    expect(data.reload).not.toHaveBeenCalled();
  });

  it('a reset that failed says why, and the page reloads once that is closed', async () => {
    const data = fakeData();
    data.reset.mockResolvedValue(
      appError('UNKNOWN', 'reset-app', { details: 'IndexedDB blocked' }),
    );
    const { s } = await onTvRows(data);
    s.press('down');
    s.press('down');
    s.press('down');
    s.press('ok');
    s.press('right');
    s.press('ok');
    await settle();
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Couldn’t reset the app');
    expect(rowTexts()[3]).not.toContain('Resetting…');
    expect(data.reload).not.toHaveBeenCalled();
    s.press('back');
    expect(dialog()).toBeNull();
    expect(data.reload).toHaveBeenCalledOnce();
  });
});

describe('the mouse, the phone and French', () => {
  it('desktop: a click opens the confirmation and another runs it', async () => {
    const data = fakeData();
    const s = await startSettings({ uiMode: 'desktop', data });
    sync(() => s.button('Data and privacy').click());
    sync(() => s.button('Clear catalogue cache').click());
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Clear the catalogue cache?');
    sync(() => s.button('Clear cache').click());
    await settle();
    expect(data.clearCache).toHaveBeenCalledOnce();
    expect(s.toasts()).toEqual(['Catalogue cache cleared.']);
  });

  it('touch: Data and privacy has its page; a tap asks first', async () => {
    const data = fakeData();
    const s = await startSettings({ uiMode: 'touch', width: 412, data });
    sync(() => s.button('Data and privacy').click());
    await settle();
    expect(s.heading()).toBe('Data and privacy');
    sync(() => s.button('Clear watch progress').click());
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Clear watch progress?');
    sync(() => s.button('Clear progress').click());
    await settle();
    expect(data.clearProgress).toHaveBeenCalledOnce();
    expect(s.toasts()).toEqual(['Watch progress cleared.']);
  });

  it('in French: the rows, whom they apply to, a confirmation and its toast', async () => {
    const data = fakeData();
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR', data });
    s.press('down');
    s.press('down');
    expect(paneTitle()).toBe('Données');
    expect(rowTexts()).toEqual([
      'Vider le cache du catalogue Tous les comptes enregistrés',
      'Effacer la progression Le compte utilisé : « Trial Monday »',
      'Supprimer tous les comptes de cet appareil Tous les comptes enregistrés (2)',
      'Réinitialiser l’application Tout ce qui est sur cet appareil',
    ]);
    s.press('right');
    s.press('ok');
    expect(plain(dialog()?.querySelector('h2')?.textContent)).toBe('Vider le cache du catalogue ?');
    s.press('right');
    s.press('ok');
    await settle();
    expect(data.clearCache).toHaveBeenCalledOnce();
    expect(s.toasts()).toEqual(['Cache du catalogue vidé.']);
  });
});
