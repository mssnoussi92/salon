// An account's Status (US-50; S08, 05 §4.13, §4.14.1, §4.15.2, §5.4, §5.8) in the real shell: the
// rows, Check now focused, ‹ Back, the check and its answer in place (Checking…, Checked at…, the
// wait counted each second), a check that failed with Replace details and Switch account, an
// account no longer saved, TV, the phone, a narrow window, and French. The root's saved accounts
// are the test-support fake; the shell's clock is the test's. Placeholders only.
import { appError } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  account,
  fakeAccounts,
  idOf,
  NOW,
  settle,
  startStatus,
  stopAccounts,
  sync,
} from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom(1366, 768);
});
afterEach(() => {
  stopAccounts();
  dom.restore();
});

/** The bidi isolates out, no-break spaces as spaces, the words with one space between. */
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

const MINUTE = 60_000;

/** A clock the test moves: the shell's timers fire as `advance` passes them. */
function fakeClock() {
  let now = NOW;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    monotonic: () => now - NOW,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((each) => each !== timer);
      };
    },
  };
  return {
    clock,
    advance(ms: number) {
      const end = now + ms;
      sync(() => {
        for (;;) {
          const due = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
          if (due === undefined) break;
          timers = timers.filter((timer) => timer !== due);
          now = due.at;
          due.fn();
        }
        now = end;
      });
    },
  };
}

/** "Backup", in use, checked 5 min ago, everything a check gives; "Main" beside it. */
function backup(over: Partial<ManagedAccount> = {}): ManagedAccount {
  return account(2, {
    nickname: 'Backup',
    maskedHost: 'http://bac•••:8080',
    isActive: true,
    status: {
      state: 'active',
      checkedAt: NOW - 5 * MINUTE,
      expiresAt: null,
      maxConnections: 1,
      allowedFormats: ['m3u8', 'ts'],
      serverTimezone: 'Europe/Paris',
    },
    ...over,
  });
}

const two = (over: Partial<ManagedAccount> = {}) =>
  fakeAccounts([account(1, { nickname: 'Main' }), backup(over)]);

/** A promise the test settles. */
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The rows as "label: value" lines. */
function rows(host: HTMLElement): string[] {
  return [...host.querySelectorAll('dl > div')].map(
    (row) =>
      `${plain(row.querySelector('dt')?.textContent)}: ${plain(row.querySelector('dd')?.textContent)}`,
  );
}

const checkNow = (host: HTMLElement) => {
  const button = [...host.querySelectorAll('button')].find((b) =>
    plain(b.textContent).includes('Check now'),
  );
  if (button === undefined) throw new Error('no Check now');
  return button;
};

describe('an account’s Status (US-50 AC1, AC2; 05 §4.13)', () => {
  it('the account’s rows, the server and the user partly hidden; the focus on Check now; nothing sent on opening', async () => {
    const s = await startStatus(two(), idOf(2));
    expect(s.path()).toBe(`/accounts/${idOf(2)}`);
    expect(plain(s.heading())).toBe('Backup · Status');
    // A screen of its own, without the header.
    expect(s.host.querySelector('header')).toBeNull();
    await settle();
    expect(rows(s.host)).toEqual([
      'Status: Active',
      'Expires: No expiry',
      'Screens: 1 at a time, as the account reports',
      'Formats: m3u8, ts',
      'Server time: Europe/Paris · 13:00',
      'Server: http://bac•••:8080',
      'User: US•••',
      'Last checked: 5 min ago',
    ]);
    expect(s.host.querySelector('dl')?.getAttribute('aria-label')).toBe(
      'What the provider says about this account',
    );
    expect(s.focused()).toBe('check-now');
    expect(plain(s.host.textContent)).toContain('Salon asks at most once every 30 seconds.');
    expect(s.accounts.refresh).not.toHaveBeenCalled();
    expect(s.host.textContent).not.toMatch(/USER|PASS|provider\.example/);
  });

  it('keys: Up from Check now reaches ‹ Back; Back, or ‹ Back, is the previous screen', async () => {
    const s = await startStatus(two(), idOf(2));
    s.press('up');
    expect(s.focused()).toBe('back');
    s.press('down');
    expect(s.focused()).toBe('check-now');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');

    const again = await startStatus(two(), idOf(2));
    sync(() => again.button('Back', again.host).click());
    await settle();
    expect(again.heading()).toBe('Home');
  });

  it('Check now: Checking…, then the rows’ new answer and “Checked at”, and the wait counted each second', async () => {
    const time = fakeClock();
    const accounts = two();
    const answer = deferred();
    accounts.refresh.mockImplementationOnce(() => answer.promise);
    const s = await startStatus(accounts, idOf(2), { clock: time.clock });
    s.press('ok');
    expect(accounts.refresh).toHaveBeenCalledWith(idOf(2));
    expect(plain(s.host.textContent)).toContain('Checking the account…');
    expect(checkNow(s.host).getAttribute('aria-busy')).toBe('true');

    // The root's answer: the account's new status, now.
    accounts.list.set([
      account(1, { nickname: 'Main' }),
      backup({ status: { state: 'active', checkedAt: NOW, expiresAt: null } }),
    ]);
    answer.resolve();
    await settle();
    expect(plain(s.host.textContent)).not.toContain('Checking the account…');
    const done = s.host.querySelector('p[role="status"]');
    expect(plain(done?.textContent)).toBe(
      `Checked at ${s.i18n.translator.get().format.time(NOW)}.`,
    );
    expect(rows(s.host)).toContain('Last checked: Just now');
    // Fewer rows: the answer gave fewer facts.
    expect(rows(s.host).some((row) => row.startsWith('Screens'))).toBe(false);
    expect(checkNow(s.host).getAttribute('aria-disabled')).toBe('true');
    expect(plain(s.host.textContent)).toContain('Available again in 30 s');
    // The focus stays on Check now, which says why it waits.
    expect(s.focused()).toBe('check-now');

    time.advance(1000);
    expect(plain(s.host.textContent)).toContain('Available again in 29 s');
    s.press('ok');
    expect(accounts.refresh).toHaveBeenCalledExactlyOnceWith(idOf(2));
    time.advance(29_000);
    expect(checkNow(s.host).getAttribute('aria-disabled')).toBeNull();
    expect(plain(s.host.textContent)).not.toContain('Available again');
    s.press('ok');
    await settle();
    expect(accounts.refresh).toHaveBeenCalledTimes(2);
  });

  it('checked elsewhere less than 30 s ago: Check now waits and says until when', async () => {
    const time = fakeClock();
    const s = await startStatus(
      two({ status: { state: 'active', checkedAt: NOW - 12_000, expiresAt: null } }),
      idOf(2),
      { clock: time.clock },
    );
    expect(plain(s.host.textContent)).toContain('Available again in 18 s');
    s.press('ok');
    expect(s.accounts.refresh).not.toHaveBeenCalled();
  });

  it('a refused login: the error table’s message in place, the focus on Replace details; it opens the account’s replace form', async () => {
    const accounts = two();
    accounts.refresh.mockImplementationOnce(() => {
      accounts.list.set([
        account(1, { nickname: 'Main' }),
        backup({ checkError: appError('AUTH_REFUSED', 'check-account') }),
      ]);
      return Promise.resolve();
    });
    const s = await startStatus(accounts, idOf(2));
    s.press('ok');
    await settle();
    const panel = s.host.querySelector('[role="alert"]');
    expect(panel).not.toBeNull();
    expect(rows(s.host)[0]).toBe('Status: Login refused');
    // No switcher in this shell: Replace details only.
    expect(
      [...(panel?.querySelectorAll('button') ?? [])]
        .map((b) => plain(b.textContent))
        .filter((text) => text !== 'Details'),
    ).toEqual(['Replace details']);
    expect(s.focused()).toBe('edit-details');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(2)}`);
    expect(s.heading()).toBe('Replace details');
  });

  it('with another account Active and the switcher there: Switch account too', async () => {
    const accounts = two({ checkError: appError('AUTH_REFUSED', 'check-account') });
    const s = await startStatus(accounts, idOf(2), { switcher: true });
    const panel = s.host.querySelector('[role="alert"]');
    const labels = [...(panel?.querySelectorAll('button') ?? [])].map((b) => plain(b.textContent));
    expect(labels).toContain('Replace details');
    expect(labels).toContain('Switch account');
    // A message already there leaves the focus on Check now.
    expect(s.focused()).toBe('check-now');
    sync(() => s.button('Switch account', panel ?? document).click());
    await settle();
    expect(s.dialog()).not.toBeNull();
  });

  it('a provider that didn’t answer: its message, and Check now (once it works) is the way to try again', async () => {
    const accounts = two();
    accounts.refresh.mockImplementationOnce(() => {
      accounts.list.set([
        account(1, { nickname: 'Main' }),
        backup({ checkError: appError('PROVIDER_UNREACHABLE', 'check-account') }),
      ]);
      return Promise.resolve();
    });
    const s = await startStatus(accounts, idOf(2));
    s.press('ok');
    await settle();
    const panel = s.host.querySelector('[role="alert"]');
    expect(plain(panel?.textContent)).toContain('Can’t reach the provider');
    expect(
      [...(panel?.querySelectorAll('button') ?? [])]
        .map((b) => plain(b.textContent))
        .filter((text) => text !== 'Details'),
    ).toEqual([]);
    expect(s.focused()).toBe('check-now');
    expect(plain(s.host.textContent)).not.toContain('Checked at');
  });

  it('an account not saved (any more): why, and Back', async () => {
    const s = await startStatus(two(), idOf(9));
    expect(plain(s.heading())).toBe('Account status');
    expect(plain(s.host.textContent)).toContain(
      'This account isn’t saved on this device any more.',
    );
    expect(s.focused()).toBe('missing.back');
    expect(s.host.querySelector('dl')).toBeNull();
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('deleted while it shows: the same', async () => {
    const s = await startStatus(two(), idOf(2));
    sync(() => s.accounts.list.set([account(1, { nickname: 'Main' })]));
    await settle();
    expect(plain(s.host.textContent)).toContain(
      'This account isn’t saved on this device any more.',
    );
  });
});

describe('the modes (05 §3.1, §5.8, §8.2)', () => {
  it('TV: no ‹ Back (the remote has its key), Check now beside the rows; Back returns', async () => {
    const s = await startStatus(two(), idOf(2), { uiMode: 'tv' });
    const labels = [...s.host.querySelectorAll('button')].map((b) => plain(b.textContent));
    expect(labels).not.toContain('Back');
    expect(s.focused()).toBe('check-now');
    expect(s.host.querySelector('main > * > div')?.className ?? '').not.toMatch(/stacked/);
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('the phone and a narrow desktop window: Check now under the rows; a tap checks', async () => {
    const phone = await startStatus(two(), idOf(2), { uiMode: 'touch', width: 412 });
    expect(phone.host.innerHTML).toMatch(/stacked/);
    expect(phone.host.innerHTML).toMatch(/touch/);
    sync(() => checkNow(phone.host).click());
    await settle();
    expect(phone.accounts.refresh).toHaveBeenCalledWith(idOf(2));
    stopAccounts();

    const narrow = await startStatus(two(), idOf(2), { width: 600 });
    expect(narrow.host.innerHTML).toMatch(/stacked/);
    stopAccounts();

    const wide = await startStatus(two(), idOf(2));
    expect(wide.host.innerHTML).not.toMatch(/stacked/);
  });

  it('French: every word of the screen', async () => {
    const time = fakeClock();
    const s = await startStatus(two(), idOf(2), { locale: 'fr-FR', clock: time.clock });
    await settle();
    expect(plain(s.heading())).toBe('Backup · État');
    expect(rows(s.host)).toEqual([
      'État: Actif',
      'Expiration: Sans expiration',
      'Écrans: 1 à la fois, selon le compte',
      'Formats: m3u8, ts',
      'Heure du serveur: Europe/Paris · 13:00',
      'Serveur: http://bac•••:8080',
      'Identifiant: US•••',
      expect.stringMatching(/^Dernière vérification: il y a 5 min/),
    ]);
    expect(plain(s.host.textContent)).toContain('Vérifier maintenant');
    expect(plain(s.host.textContent)).toContain('au plus une fois toutes les 30 secondes');
    s.press('ok');
    await settle();
    expect(plain(s.host.textContent)).toContain('De nouveau possible dans 30 s');
    expect(plain(s.host.textContent)).toContain('Vérifié à');
    expect(s.button('Retour', s.host)).toBeDefined();
  });
});
