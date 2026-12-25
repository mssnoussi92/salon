// The expiry line and its sheet (US-09 AC1, AC4, US-07 AC3; NOTIF-01; UI-13b b8; 05 §2.3, §4.4, §4.5
// item 4, §5.4) in the real shell with the header, the focus engine, the kit and the account switcher,
// over the test-support fake of the root's saved accounts, whose countdowns are CORE-11a's `countdownOf`
// at a fake clock's time, threshold by threshold: one line between the top line and Home; Up from Home's
// first row reaches it; its sheet has Replace, Receive from my phone, Switch account and Not now, which
// hides it until the 1 h mark; a switch shows the new account's state; the three modes; French.
// Placeholders only.
import { countdownOf, type UpdateOffer } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  account,
  fakeAccounts,
  idOf,
  NOW,
  settle,
  startSwitcher,
  stopAccounts,
  sync,
  type FakeAccounts,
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

/** Text as it reads: no bidi isolates, plain spaces. */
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
const HOUR = 60 * MINUTE;

/** "Trial" in use, ending 5 h 12 min after NOW; "Spare", no expiry. */
const ENDS = NOW + 5 * HOUR + 12 * MINUTE;

const status = (expiresAt: number | null, state: AccountStatus['state'] = 'active') => ({
  state,
  checkedAt: NOW,
  expiresAt,
});

/** The saved accounts as the root republishes them at `now`, by the provider's clock. */
const at = (now: number, accounts: readonly ManagedAccount[]): readonly ManagedAccount[] =>
  accounts.map((each) => ({ ...each, countdown: countdownOf(each.status, now) }));

function trialAndSpare(): ManagedAccount[] {
  return [
    account(1, { nickname: 'Trial', isActive: true, status: status(ENDS) }),
    account(2, { nickname: 'Spare', maskedHost: 'http://spa•••:2095', status: status(null) }),
  ];
}

interface ExpiryHarness extends SwitcherHarness {
  /** The line, or null. */
  line(): HTMLButtonElement | null;
  /** Its words, and its icon's name. */
  says(): readonly [string, string | undefined] | null;
  /** Presses the line and waits for its sheet. */
  open(): Promise<HTMLElement>;
  /** The open sheet's rows. */
  names(): string[];
  /** A press on the sheet's row of this name. */
  choose(name: string): Promise<void>;
  /** The accounts control's accessible name in the top line: it says the end in full (05 §4.4). */
  strip(): string;
  /** The fake clock moves to `NOW + ms`: every countdown is republished, as the root does. */
  clockAt(ms: number): void;
}

async function start(
  accounts: readonly ManagedAccount[] = trialAndSpare(),
  options: Parameters<typeof startSwitcher>[1] = { uiMode: 'tv' },
  extras: SwitcherExtras = {},
): Promise<ExpiryHarness> {
  const fake: FakeAccounts = fakeAccounts(at(NOW, accounts));
  const s = await startSwitcher(fake, options, { line: true, ...extras });
  const line = () => s.host.querySelector<HTMLButtonElement>('[data-focus-id="banner/notice"]');
  return {
    ...s,
    line,
    says() {
      const found = line();
      if (found === null) return null;
      return [
        plain(found.textContent),
        found.querySelector('use')?.getAttribute('href')?.split('#')[1],
      ];
    },
    async open() {
      if (options?.uiMode === 'touch') sync(() => line()?.click());
      else {
        if (s.focused() !== 'notice') s.press('up');
        s.press('ok');
      }
      const sheet = await vi.waitFor(() => {
        const found = s.dialog();
        if (found?.querySelector('h2') == null) throw new Error('no sheet yet');
        return found;
      });
      await settle();
      return sheet;
    },
    names: () =>
      [...(s.dialog()?.querySelectorAll('button') ?? [])]
        .map((button) => plain(button.textContent))
        .filter((name) => name !== ''),
    async choose(name) {
      sync(() => s.button(name, s.dialog() ?? document).click());
      await settle();
    },
    strip: () => plain(s.host.querySelector('header [aria-haspopup]')?.getAttribute('aria-label')),
    clockAt(ms) {
      sync(() => fake.list.set(at(NOW + ms, fake.list.get())));
    },
  };
}

const UI_MODES = [
  { uiMode: 'tv' },
  { uiMode: 'desktop', width: 1366 },
  { uiMode: 'touch', width: 412 },
] as const;

describe('the line at the top of Home (US-09 AC4; 05 §4.5)', () => {
  it.each(UI_MODES)(
    '$uiMode, under 6 h: its account’s name and the time left, as the accounts say it; the focus stays on Home',
    async (options) => {
      const s = await start(trialAndSpare(), options);
      expect(s.says()).toEqual(['“Trial” ends in 5 h 12 min', 'warning']);
      expect(s.strip()).toContain('ends in 5 h 12 min');
      expect(s.focused()).toBe('first');
      const sheet = await s.open();
      expect(plain(sheet.querySelector('h2')?.textContent)).toBe(
        'This account expires in 5 h 12 min.',
      );
      expect(s.names()).toEqual(['Replace', 'Switch account', 'Not now']);
      expect(s.focused()).toBe('expiry.replace');
      // Nothing of the host or the login (US-10).
      expect(plain(document.body.textContent)).not.toMatch(/pro•••|USER|PASS/);
      s.press('back');
      expect(s.focused()).toBe(options.uiMode === 'touch' ? 'first' : 'notice');
    },
  );

  it('one saved account: "This account", and no Switch account (US-69 AC8, US-51 AC2)', async () => {
    const s = await start([account(1, { isActive: true, status: status(ENDS) })]);
    expect(s.says()?.[0]).toBe('This account ends in 5 h 12 min');
    await s.open();
    expect(s.names()).toEqual(['Replace', 'Not now']);
  });

  it('a long nickname is cut, never the time', async () => {
    const [trial, spare] = trialAndSpare();
    const nickname = 'The living room’s account until the end of January';
    const s = await start([{ ...trial, nickname } as ManagedAccount, spare as ManagedAccount]);
    expect(s.says()?.[0]).toBe('“The living room’s accou…” ends in 5 h 12 min');
  });

  it('keys (05 §5.4): Up from Home’s first row reaches it, Up again the tab; Down comes back through it', async () => {
    const s = await start();
    s.press('up');
    expect(s.focused()).toBe('notice');
    s.press('up');
    expect(s.focused()).toBe('tab.home');
    s.press('down');
    expect(s.focused()).toBe('notice');
    s.press('down');
    expect(s.focused()).toBe('first');
  });

  it('Replace opens the account’s replace form (US-08), and the line stays on Home', async () => {
    const s = await start();
    await s.open();
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(1)}`);
    expect(s.line()).toBeNull();
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');
    expect(s.line()).not.toBeNull();
  });

  it('Switch account opens the switcher; a switch shows the new account’s state (OD-11)', async () => {
    const s = await start();
    await s.open();
    await s.choose('Switch account');
    await vi.waitFor(() => {
      if (s.rows().length !== 2) throw new Error('no switcher yet');
    });
    await settle();
    s.press('ok'); // the switcher's focus starts on the other account
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(2));
    expect(s.line()).toBeNull();
    expect(s.strip()).not.toContain('ends in');
    // Back to Trial: its line again, nothing was dismissed.
    sync(() => void s.accounts.activate(idOf(1)));
    expect(s.line()).not.toBeNull();
  });

  it('only on Home: not over Settings, back on Home', async () => {
    const s = await start();
    sync(() => void s.shell.context.navigation.navigate('/settings'));
    await settle();
    expect(s.line()).toBeNull();
    expect(s.strip()).toContain('ends in 5 h 12 min');
    sync(() => void s.shell.context.navigation.navigate('/home'));
    await settle();
    expect(s.line()).not.toBeNull();
  });
});

describe('thresholds and Not now with a fake clock (US-09 AC1, AC4, US-07 AC3; 05 §2.3)', () => {
  it('the laptop’s mark: within 7 days the clock, under 6 h the warning, under 1 h the alert, then ended', async () => {
    const s = await start(
      [account(1, { nickname: 'Trial', isActive: true, status: status(NOW + 7 * 24 * HOUR) })],
      { uiMode: 'desktop' },
    );
    /** The mark's shape, on the accounts' icon; the accessible name says how long (05 §4.4). */
    const shape = (): string | null | undefined =>
      [...s.host.querySelectorAll('header use')]
        .map((use) => use.getAttribute('href'))
        .find((href) => /#(clock|warning|alert)$/.test(href ?? ''));
    const name = (): string => plain(s.chip().getAttribute('aria-label'));
    expect(name()).toBe('Account: Trial, ends in 7 d');
    expect(shape()).toMatch(/#clock$/);
    expect(s.says()).toBeNull();
    s.clockAt(24 * 7 * HOUR - 6 * HOUR + 1);
    expect(name()).toBe('Account: Trial, ends in 5 h 59 min');
    expect(shape()).toMatch(/#warning$/);
    expect(s.says()?.[1]).toBe('warning');
    s.clockAt(24 * 7 * HOUR - HOUR + 1);
    expect(name()).toBe('Account: Trial, ends in 59 min');
    expect(shape()).toMatch(/#alert$/);
    expect(s.says()?.[1]).toBe('alert');
    s.clockAt(24 * 7 * HOUR);
    expect(name()).toBe('Account: Trial, has expired');
    expect(s.says()).toEqual(['This account has expired', 'alert']);
    const sheet = await s.open();
    expect(plain(sheet.querySelector('h2')?.textContent)).toMatch(
      /^This account expired on \w{3} \d{1,2} \w{3}, \d{2}:\d{2}\.$/,
    );
  });

  it('Not now hides it until the 1 h mark, then until the expiry; the focus is Home’s again', async () => {
    const s = await start();
    await s.open();
    await s.choose('Not now');
    expect(s.line()).toBeNull();
    expect(s.focused()).toBe('first');
    s.clockAt(4 * HOUR);
    expect(s.line()).toBeNull();
    s.clockAt(4 * HOUR + 13 * MINUTE); // 59 min left
    expect(s.says()).toEqual(['“Trial” ends in 59 min', 'alert']);
    await s.open();
    await s.choose('Not now');
    expect(s.line()).toBeNull();
    s.clockAt(5 * HOUR + 12 * MINUTE);
    expect(s.says()?.[0]).toBe('“Trial” has expired');
  });

  it('"Update available" waits behind it, and takes its place', async () => {
    const banner = writable<UpdateOffer | null>({ buildId: '20261212-1430-def5678' });
    const updates = {
      banner,
      chunkFailed: () => Promise.resolve(false),
      dismiss: () => banner.set(null),
      reload: () => undefined,
    };
    const s = await start(trialAndSpare(), { uiMode: 'tv' }, { updates });
    expect(s.says()?.[0]).toBe('“Trial” ends in 5 h 12 min');
    await s.open();
    await s.choose('Not now');
    expect(s.says()).toEqual(['Update available', 'refresh']);
  });
});

describe('French (05 §7.6)', () => {
  it('the last minute in words, never "0 s", in the line, its sheet and the accounts', async () => {
    const last = [
      account(1, { nickname: 'Trial', isActive: true, status: status(NOW + MINUTE - 1) }),
      account(2, { nickname: 'Spare' }),
    ];
    const s = await start(last, { uiMode: 'desktop', locale: 'fr-FR' });
    expect(s.says()?.[0]).toBe('« Trial » se termine dans moins d’une minute');
    expect(s.strip()).toBe('Compte : Trial, se termine dans moins d’une minute');
    const sheet = await s.open();
    expect(plain(sheet.querySelector('h2')?.textContent)).toBe(
      'Ce compte expire dans moins d’une minute.',
    );
    expect(s.names()).toEqual(['Remplacer', 'Changer de compte', 'Pas maintenant']);
  });

  it('expired, with the date in its sheet', async () => {
    const s = await start([account(1, { isActive: true, status: status(NOW - HOUR, 'expired') })], {
      uiMode: 'touch',
      width: 412,
      locale: 'fr-FR',
    });
    expect(s.says()).toEqual(['Ce compte a expiré', 'alert']);
    const sheet = await s.open();
    expect(plain(sheet.querySelector('h2')?.textContent)).toMatch(/^Ce compte a expiré le /);
  });
});

describe('with the companion (US-05a; 05 §4.5, §4.3 "Where it’s offered")', () => {
  const RECEIVE = 'Receive from my phone';

  it('TV: Receive from my phone between Replace and Switch account; OK opens S04', async () => {
    const s = await start(trialAndSpare(), { uiMode: 'tv', receive: writable(true) });
    await s.open();
    expect(s.names()).toEqual(['Replace', RECEIVE, 'Switch account', 'Not now']);
    await s.choose(RECEIVE);
    expect(s.path()).toBe('/receive');
  });

  it('not on the desktop, and not without the companion', async () => {
    const desktop = await start(trialAndSpare(), { uiMode: 'desktop', receive: writable(true) });
    await desktop.open();
    expect(desktop.names()).not.toContain(RECEIVE);
    stopAccounts();
    const without = await start(trialAndSpare(), { uiMode: 'tv', receive: writable(false) });
    await without.open();
    expect(without.names()).not.toContain(RECEIVE);
  });
});
