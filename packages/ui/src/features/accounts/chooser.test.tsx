// The account chooser (US-69 AC1, AC2, AC5, AC6, AC8, AC9; ADR-0020 §9; 05 §4.4, §4.5, §5.5) in the
// real shell with the header, the focus engine and the kit: one, two and three saved accounts, one
// that is out; the chip that names the view; the rows, their marks and where the focus starts; the
// choices (the account in use, another, All accounts), a switch that failed and a view the device
// couldn't keep; the section behind opened again; the expiry chip and Home's banners across the
// accounts; keys, mouse and touch; French. Fakes of the root's saved accounts and of CORE-19e's
// view. Placeholders only.
import { countdownOf, type UpdateOffer } from '@salon/core/app';
import { AppFailure, appError } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  account,
  DAY,
  fakeAccounts,
  fakeView,
  idOf,
  NOW,
  settle,
  startSwitcher,
  stopAccounts,
  sync,
  type AccountsOptions,
  type FakeAccounts,
  type FakeView,
  type SwitcherExtras,
  type SwitcherHarness,
} from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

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
const MINUTE = 60_000;

const main = (over: Partial<ManagedAccount> = {}) =>
  account(1, { nickname: 'Main', isActive: true, ...over });
const backup = (over: Partial<ManagedAccount> = {}) =>
  account(2, { nickname: 'Backup', maskedHost: 'http://bac•••:8080', ...over });
/** Expired three days ago: it takes no part in All accounts. */
const old = (over: Partial<ManagedAccount> = {}) =>
  account(3, {
    nickname: 'Old',
    status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - 3 * DAY },
    countdown: { band: 'expired', minutesLeft: 0 },
    ...over,
  });

interface ChooserHarness extends SwitcherHarness {
  readonly view: FakeView;
}

async function start(
  list: readonly ManagedAccount[],
  options: AccountsOptions = { uiMode: 'tv' },
  extras: SwitcherExtras & {
    readonly shown?: 'all' | 'one';
    readonly fake?: FakeAccounts;
  } = {},
): Promise<ChooserHarness> {
  const { shown = 'all', fake = fakeAccounts(list), ...rest } = extras;
  const view = fakeView(fake, shown);
  const s = await startSwitcher(fake, options, { view, ...rest });
  return { ...s, view };
}

/** Waits for the chooser's lazy chunk and its dialog. */
async function opened(s: SwitcherHarness): Promise<HTMLElement> {
  const dialog = await vi.waitFor(() => {
    const found = s.dialog();
    if (found?.querySelector('h2') == null) throw new Error('no chooser');
    return found;
  });
  await settle();
  return dialog;
}

/** Up, Up, OK from a screen's first row (05 §5.4). */
async function byKeys(s: SwitcherHarness): Promise<void> {
  s.press('up');
  s.press('up');
  expect(s.focused()).toBe('account');
  s.press('ok');
  await opened(s);
}

const current = (s: SwitcherHarness): (string | null)[] =>
  s.rows().map((row) => row.getAttribute('aria-current'));

describe('the accounts in the line name the view (AC1, AC8)', () => {
  it('one saved account: its nickname, and the switcher as it was, with no All accounts', async () => {
    const s = await start([main()]);
    expect(plain(s.chip().textContent)).toBe('Main');
    expect(plain(s.chip().getAttribute('aria-label'))).toBe('Account: Main');
    sync(() => s.chip().click());
    await opened(s);
    expect(s.rows().map(said)).toEqual(['Main http://pro•••:8080 Active No expiry In use']);
    expect(current(s)).toEqual(['true']);
    expect(s.actions()).toEqual(['Add account', 'Manage accounts…']);
  });

  it('two: All accounts, or the one shown, named "Showing: …" in every mode', async () => {
    const s = await start([main(), backup()]);
    expect(plain(s.chip().textContent)).toBe('All accounts');
    expect(plain(s.chip().getAttribute('aria-label'))).toBe('All accounts');
    expect(s.chip().querySelector('use')?.getAttribute('href')).toMatch(/#all-accounts$/);
    sync(() => s.view.view.set('one'));
    expect(plain(s.chip().textContent)).toBe('Main');
    expect(plain(s.chip().getAttribute('aria-label'))).toBe('Showing: Main');
    // A second account deleted: as with one.
    sync(() => s.accounts.list.set([main()]));
    expect(plain(s.chip().getAttribute('aria-label'))).toBe('Account: Main');
  });

  it('the phone and the Fold: the view’s icon alone, a pill with the nickname on one account; the name in full', async () => {
    const phone = await start([main(), backup()], { uiMode: 'touch', width: 412 });
    expect(phone.chip().textContent).toBe('');
    expect(plain(phone.chip().getAttribute('aria-label'))).toBe('All accounts');
    sync(() => phone.view.view.set('one'));
    expect(plain(phone.chip().textContent)).toBe('Main');
    expect(plain(phone.chip().getAttribute('aria-label'))).toBe('Showing: Main');
    sync(() => phone.accounts.list.set([main()]));
    expect(phone.chip().textContent).toBe('');
    expect(plain(phone.chip().getAttribute('aria-label'))).toBe('Account: Main');
    stopAccounts();

    const tablet = await start([main(), backup()], { uiMode: 'touch', width: 884 });
    expect(tablet.chip().textContent).toBe('');
    expect(plain(tablet.chip().getAttribute('aria-label'))).toBe('All accounts');
  });
});

describe('the list (AC2, AC5; 05 §4.4)', () => {
  it('All accounts, every saved account in order, then Add account and Manage accounts…; ✓ on the view, "In use" on the account in use, "Left out of All accounts" on one that is out', async () => {
    const s = await start([main(), backup(), old()]);
    sync(() => s.chip().click());
    await opened(s);
    expect(s.rows().map(said)).toEqual([
      'All accounts Every saved account together shown',
      'Main http://pro•••:8080 Active No expiry In use',
      'Backup http://bac•••:8080 Active No expiry',
      expect.stringMatching(/^Old \S+ Left out of All accounts Expired on /),
    ]);
    expect(current(s)).toEqual(['true', null, null, null]);
    expect(s.actions()).toEqual(['Add account', 'Manage accounts…']);
    // Nothing is checked on opening (US-06 AC4), and nothing whole of a host or a login shows.
    expect(s.accounts.refresh).not.toHaveBeenCalled();
    expect(s.dialog()?.textContent).not.toMatch(/USER|PASS|provider\.example/);
  });

  it('one account shown: ✓ and "In use" on it, no account said to be left out', async () => {
    const s = await start([main(), backup(), old()], { uiMode: 'tv' }, { shown: 'one' });
    sync(() => s.chip().click());
    await opened(s);
    expect(s.rows().map(said)).toEqual([
      'All accounts Every saved account together',
      expect.stringMatching(/^Main .*shown.*In use$|^Main .*In use.*shown$/),
      'Backup http://bac•••:8080 Active No expiry',
      expect.stringMatching(/^Old .*Expired on [^L]*$/),
    ]);
    expect(current(s)).toEqual([null, 'true', null, null]);
  });

  it('the phone’s sheet has Settings too', async () => {
    const s = await start([main(), backup()], { uiMode: 'touch', width: 412 });
    sync(() => s.chip().click());
    await opened(s);
    expect(s.rows()).toHaveLength(3);
    expect(s.actions()).toEqual(['Add account', 'Manage accounts…', 'Settings']);
  });
});

describe('by keys (AC9; 05 §5.4)', () => {
  it('under All accounts, Up, Up, OK, OK: the account in use alone; nothing stops, Home opens again on its first row', async () => {
    const s = await start([main(), backup({ isActive: false })]);
    s.press('right');
    expect(s.focused()).toBe('second');
    await byKeys(s);
    expect(said(document.activeElement)).toMatch(/^Main /);
    s.press('ok');
    await settle();
    expect(s.view.chooseAccount).toHaveBeenCalledExactlyOnceWith(idOf(1));
    expect(s.accounts.activate).not.toHaveBeenCalled();
    expect(s.dialog()).toBeNull();
    expect(plain(s.chip().textContent)).toBe('Main');
    expect(s.toasts().map(plain)).toEqual(['Now using “Main”.']);
    // The focus on the screen's first item, not where it was (05 §5.5).
    expect(s.heading()).toBe('Home');
    expect(s.focused()).toBe('first');
  });

  it('with one account shown, Up, Up, OK, OK: All accounts again', async () => {
    const s = await start([main(), backup()], { uiMode: 'tv' }, { shown: 'one' });
    await byKeys(s);
    expect(said(document.activeElement)).toMatch(/^All accounts /);
    s.press('ok');
    await settle();
    expect(s.view.chooseAll).toHaveBeenCalledOnce();
    expect(s.accounts.activate).not.toHaveBeenCalled();
    expect(s.dialog()).toBeNull();
    expect(plain(s.chip().textContent)).toBe('All accounts');
    expect(s.toasts().map(plain)).toEqual(['Showing all accounts.']);
    expect(s.focused()).toBe('first');
  });

  it('Down to another account: the switch, "Switching…" on its row, then its Home, shown alone', async () => {
    const s = await start([main(), backup(), old()]);
    await byKeys(s);
    s.press('down');
    expect(said(document.activeElement)).toMatch(/^Backup /);
    let finish: () => void = () => undefined;
    const running = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const switching = s.view.chooseAccount.getMockImplementation();
    s.view.chooseAccount.mockImplementationOnce(async (id) => {
      await running;
      await switching?.(id);
    });
    s.press('ok');
    await settle();
    expect(said(s.rows()[2])).toContain('Switching…');
    // Another press waits for it.
    s.press('up');
    s.press('ok');
    expect(s.view.chooseAccount).toHaveBeenCalledOnce();
    sync(finish);
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(2));
    expect(s.dialog()).toBeNull();
    expect(plain(s.chip().textContent)).toBe('Backup');
    expect(s.toasts().map(plain)).toEqual(['Now using “Backup”.']);
    expect(s.shell.context.navigation.depth.get()).toBe(1);
  });

  it('the row of the view shown closes the list and changes nothing', async () => {
    const s = await start([main(), backup()], { uiMode: 'tv' }, { shown: 'one' });
    await byKeys(s);
    s.press('down');
    s.press('ok');
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.view.chooseAccount).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual([]);
    expect(s.focused()).toBe('account');
  });
});

describe('a view change on another section (AC2; ADR-0020 §9.8)', () => {
  it('the section stays, opened again above Home, its focus on the first item; Back is Home', async () => {
    const s = await start([main(), backup()], { uiMode: 'desktop', width: 1366 });
    sync(() => void s.shell.context.navigation.navigate('/movies'));
    await settle();
    s.press('right');
    expect(s.focused()).toBe('another');
    sync(() => s.chip().click());
    await opened(s);
    sync(() => s.rows()[1]?.click());
    await settle();
    expect(s.path()).toBe('/movies');
    expect(s.heading()).toBe('Movies');
    expect(s.dialog()).toBeNull();
    s.press('down');
    expect(s.focused()).toBe('film');
    s.press('back');
    await settle();
    expect(s.path()).toBe('/home');
  });

  it('from a screen’s Switch account: Home, whatever is chosen', async () => {
    const s = await start([main(), backup()]);
    sync(() => void s.shell.context.navigation.navigate('/add'));
    await settle();
    sync(() => s.shell.context.switcher?.open(s.shell.context, { from: 'screen' }));
    await opened(s);
    expect(said(document.activeElement)).toMatch(/^Main /);
    s.press('ok');
    await settle();
    expect(s.dialog()).toBeNull();
    expect(s.path()).toBe('/home');
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.view.view.get()).toBe('one');
  });
});

describe('when a choice fails', () => {
  it('a switch that failed: the error’s words, the account in use and the view as they were', async () => {
    const fake = fakeAccounts([main(), backup()]);
    fake.activate.mockResolvedValue({
      kind: 'failed',
      error: appError('PROVIDER_UNREACHABLE', 'switch-account'),
    });
    const s = await start([], { uiMode: 'desktop', width: 1366 }, { fake });
    sync(() => s.chip().click());
    await opened(s);
    sync(() => s.rows()[2]?.click());
    await settle();
    expect(plain(s.dialog()?.textContent)).toContain('PROVIDER_UNREACHABLE');
    expect(s.toasts()).toEqual([]);
    sync(() => s.button('OK', s.dialog() ?? document).click());
    expect(plain(s.chip().textContent)).toBe('All accounts');
    expect(s.view.view.get()).toBe('all');
  });

  it('a view the device couldn’t keep: the error’s words, no toast, the view as it was', async () => {
    const s = await start([main(), backup()], { uiMode: 'tv' }, { shown: 'one' });
    s.view.chooseAll.mockRejectedValue(new AppFailure(appError('STORAGE_FULL', 'save-settings')));
    await byKeys(s);
    s.press('ok');
    await settle();
    expect(plain(s.dialog()?.textContent)).toContain('STORAGE_FULL');
    expect(s.toasts()).toEqual([]);
    expect(plain(s.chip().textContent)).toBe('Main');
  });

  it('a switch made whose view couldn’t be kept: the new account’s Home, then the error’s words', async () => {
    const s = await start([main(), backup()], { uiMode: 'desktop', width: 1366 });
    s.view.chooseAccount.mockImplementationOnce(async (id) => {
      await s.accounts.activate(id);
      throw new AppFailure(appError('STORAGE_FULL', 'save-settings'));
    });
    sync(() => s.chip().click());
    await opened(s);
    sync(() => s.rows()[2]?.click());
    await settle();
    expect(s.accounts.list.get().find((each) => each.isActive)?.nickname).toBe('Backup');
    expect(s.path()).toBe('/home');
    expect(plain(s.dialog()?.textContent)).toContain('STORAGE_FULL');
    expect(s.toasts().map(plain)).toEqual(['Now using “Backup”.']);
  });
});

describe('the expiry across accounts (AC6; 05 §2.3, §4.5)', () => {
  const ending = (ms: number) => {
    const status = { state: 'active', checkedAt: NOW, expiresAt: NOW + ms } as const;
    return { status, countdown: countdownOf(status, NOW) };
  };
  const banners = (s: SwitcherHarness): string[] =>
    [...s.host.querySelectorAll('section[data-focus-id^="banner/"]')].map((banner) =>
      plain(banner.textContent),
    );

  it('the time left is the soonest-ending account’s, by its name; one account shown: its own', async () => {
    const soon = ending(23 * HOUR + 41 * MINUTE);
    const s = await start([main(ending(3 * DAY)), backup(soon)]);
    sync(() =>
      s.view.expiry.set({
        chip: { accountId: idOf(2), countdown: { band: 'week', minutesLeft: 23 * 60 + 41 } },
        banners: [],
      }),
    );
    const strip = () => plain(s.chip().getAttribute('aria-label'));
    expect(strip()).toContain('“Backup” expires in 23 h 41 min');
    expect(plain(s.chip().textContent)).toContain('23 h 41 min');
    sync(() => s.view.view.set('one'));
    expect(strip()).toContain('Expires in 3 d');
    expect(strip()).not.toContain('Backup');
    // Under All accounts with nothing ending: no time, whatever the account in use's says.
    sync(() => {
      s.view.view.set('all');
      s.view.expiry.set({ chip: null, banners: [] });
    });
    expect(strip()).not.toContain('xpires in');
  });

  it('two banners at most, each naming its account, with Replace and ✕ only; the update waits', async () => {
    const soon = ending(5 * HOUR + 12 * MINUTE);
    const countdown = { band: 'warning', minutesLeft: 5 * 60 + 12 } as const;
    const expired = old({ isActive: true });
    const offer = writable<UpdateOffer | null>({ buildId: '20261212-1430-def5678' });
    const s = await start(
      [expired, main({ isActive: false }), backup(soon)],
      { uiMode: 'tv' },
      {
        banner: true,
        updates: {
          banner: offer,
          chunkFailed: () => Promise.resolve(false),
          dismiss: () => offer.set(null),
          reload: () => undefined,
        },
      },
    );
    expect(banners(s)).toHaveLength(1);
    sync(() =>
      s.view.expiry.set({
        chip: { accountId: idOf(2), countdown },
        banners: [
          { kind: 'expired', accountId: idOf(3) },
          { kind: 'expiring', accountId: idOf(2), countdown },
        ],
      }),
    );
    expect(banners(s)).toEqual([
      expect.stringMatching(/^“Old” has expired\. Its channels and films are left out/),
      expect.stringMatching(/^“Backup” expires in 5 h 12 min\./),
    ]);
    for (const banner of s.host.querySelectorAll('section[data-focus-id^="banner/ex"]')) {
      const buttons = [...banner.querySelectorAll('button')].map(
        (each) => each.getAttribute('aria-label') ?? plain(each.textContent),
      );
      expect(buttons).toEqual(['Replace', 'Close']);
    }
    // Keys: Up from Home enters on the most urgent, Down walks through both, then the screen.
    s.press('up');
    expect(s.focused()).toBe('expired.replace');
    s.press('down');
    expect(s.focused()).toBe('expiry.replace');
    s.press('down');
    expect(s.focused()).toBe('first');
    // Back on the one it left; its Replace is that account's.
    s.press('up');
    expect(s.focused()).toBe('expiry.replace');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(2)}`);
    s.press('back');
    await settle();
    // ✕ hides that account's alone; the update has its place again.
    const close = s.host.querySelector<HTMLButtonElement>(
      'section[data-focus-id="banner/expired"] button[aria-label="Close"]',
    );
    sync(() => close?.click());
    expect(banners(s)).toHaveLength(2);
    expect(banners(s)[0]).toMatch(/^“Backup” expires/);
  });

  // A banner drawn above one already there registers after it: the keys follow the screen.
  const countdown = { band: 'warning', minutesLeft: 5 * 60 + 12 } as const;
  const chip = { accountId: idOf(2), countdown };
  const expiring = { kind: 'expiring', accountId: idOf(2), countdown } as const;
  const spare = () => account(4, { nickname: 'Spare' });
  /** Where the focus goes from Home's first row: up to the tabs, then back down. */
  const upAndDown = (s: SwitcherHarness): (string | undefined)[] =>
    (['up', 'up', 'down', 'down', 'down'] as const).map((press) => {
      s.press(press);
      return s.focused();
    });

  it('the keys follow the screen when the account in use’s banner joins the expiring one', async () => {
    // A start whose status check then finds the account in use expired.
    const rest = [backup(ending(5 * HOUR + 12 * MINUTE)), spare()];
    const { status } = old();
    const s = await start([main(), ...rest], { uiMode: 'tv' }, { banner: true });
    sync(() => s.view.expiry.set({ chip, banners: [expiring] }));
    expect(banners(s)).toEqual([expect.stringMatching(/^“Backup” expires/)]);
    sync(() => {
      s.accounts.list.set([main({ status, countdown: countdownOf(status, NOW) }), ...rest]);
      s.view.expiry.set({ chip, banners: [{ kind: 'expired', accountId: idOf(1) }, expiring] });
    });
    expect(banners(s)).toEqual([
      expect.stringMatching(/^“Main” has expired/),
      expect.stringMatching(/^“Backup” expires/),
    ]);
    expect(upAndDown(s)).toEqual([
      'expired.replace',
      'tab.home',
      'expired.replace',
      'expiry.replace',
      'first',
    ]);
  });

  it('and when an account’s banner joins "Update available"', async () => {
    const offer = writable<UpdateOffer | null>({ buildId: '20261212-1430-def5678' });
    const s = await start(
      [main(), backup(ending(5 * HOUR + 12 * MINUTE)), spare()],
      { uiMode: 'tv' },
      {
        banner: true,
        updates: {
          banner: offer,
          chunkFailed: () => Promise.resolve(false),
          dismiss: () => offer.set(null),
          reload: () => undefined,
        },
      },
    );
    expect(banners(s)).toHaveLength(1);
    sync(() => s.view.expiry.set({ chip, banners: [expiring] }));
    expect(banners(s)[0]).toMatch(/^“Backup” expires/);
    expect(banners(s)).toHaveLength(2);
    expect(upAndDown(s)).toEqual([
      'expiry.replace',
      'tab.home',
      'expiry.replace',
      'update.reload',
      'first',
    ]);
  });

  it('and along a banner, when choosing one account adds Switch account to it', async () => {
    const s = await start(
      [main(ending(5 * HOUR + 12 * MINUTE)), backup(), spare()],
      { uiMode: 'tv' },
      { banner: true },
    );
    const own = { accountId: idOf(1), countdown } as const;
    sync(() => s.view.expiry.set({ chip: own, banners: [{ kind: 'expiring', ...own }] }));
    expect(s.host.querySelectorAll('section[data-focus-id="banner/expiry"] button')).toHaveLength(
      2,
    );
    sync(() => s.view.view.set('one'));
    s.press('up');
    const along = [s.focused()];
    for (let i = 0; i < 2; i++) {
      s.press('right');
      along.push(s.focused());
    }
    expect(along).toEqual(['expiry.replace', 'expiry.switch', 'expiry.close']);
  });
});

describe('French (05 §4.4)', () => {
  it('the chip, the rows, the toasts and the expiry’s name', async () => {
    const s = await start(
      [main(), backup(), old()],
      { uiMode: 'touch', width: 412, locale: 'fr-FR' },
      { staging: true },
    );
    expect(plain(s.chip().getAttribute('aria-label'))).toBe('Tous les comptes');
    sync(() => s.chip().click());
    await opened(s);
    expect(said(s.rows()[0])).toBe(
      'Tous les comptes Tous les comptes enregistrés ensemble affiché',
    );
    expect(said(s.rows()[1])).toContain('Utilisé');
    expect(said(s.rows()[3])).toContain('Exclu de Tous les comptes');
    sync(() => s.rows()[1]?.click());
    await settle();
    expect(s.toasts().map(plain)).toEqual(['Compte utilisé : « Main ».']);
    sync(() => s.chip().click());
    await opened(s);
    sync(() => s.rows()[0]?.click());
    await settle();
    expect(s.toasts().map(plain)).toContain('Affichage de tous les comptes.');
    sync(() =>
      s.view.expiry.set({
        chip: { accountId: idOf(2), countdown: { band: 'danger', minutesLeft: 41 } },
        banners: [],
      }),
    );
    expect(plain(s.chip().getAttribute('aria-label'))).toBe(
      'Tous les comptes, « Backup » se termine dans 41 min',
    );
  });
});
