// The expiry chip and the expiry banner (US-09 AC1, AC4, US-07 AC3; NOTIF-01; 05 §2.3, §4.4, §4.5,
// §4.14.1, §5.4, §5.8) in the real shell with the header, the focus engine, the kit and the account
// switcher, over the test-support fake of the root's saved accounts, whose countdowns are CORE-11a's
// `countdownOf` at a fake clock's time, threshold by threshold. The banner sits between the header
// and Home, above "Update available"; Up from Home's first row reaches it; Replace opens the
// account's replace form, Switch account the switcher; ✕ hides it until the 1 h mark; a switch
// shows the new account's state; keys, mouse and touch; French. Placeholders only.
import { countdownOf, type UpdateOffer } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import feedbackStyles from '../../components/feedback.module.css';
import shellStyles from '../../shell/shell.module.css';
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
  /** The banner row between the header and Home, or null. */
  row(): Element | null;
  /** The expiry banner itself. */
  banner(): HTMLElement | null;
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
  const s = await startSwitcher(fake, options, { banner: true, ...extras });
  const host = (): Element | null => s.host.querySelector(`.${shellStyles.bannerHost}`);
  return {
    ...s,
    row: host,
    banner: () =>
      [...(host()?.querySelectorAll<HTMLElement>('section') ?? [])].find(
        (section) => section.getAttribute('data-focus-id') === 'banner/expiry',
      ) ?? null,
    strip: () => plain(s.host.querySelector('header [aria-haspopup]')?.getAttribute('aria-label')),
    clockAt(ms) {
      sync(() => fake.list.set(at(NOW + ms, fake.list.get())));
    },
  };
}

describe('the banner at the top of Home (US-09 AC4; 05 §4.5, §4.14.1)', () => {
  it('under 6 h: "(!) This account expires in 5 h 12 min." with Replace, Switch account and ✕; the chip agrees; the focus stays on Home', async () => {
    const s = await start();
    const banner = s.banner();
    expect(plain(banner?.textContent)).toContain('This account expires in 5 h 12 min.');
    expect(banner?.className).toContain(feedbackStyles.warning);
    expect(banner?.querySelector('use')?.getAttribute('href')).toMatch(/#warning$/);
    expect(s.button('Replace', banner ?? undefined)).toBeDefined();
    expect(s.button('Switch account', banner ?? undefined)).toBeDefined();
    expect(s.button('Close', banner ?? undefined)).toBeDefined();
    // Between the frame, with its top line, and the screen.
    expect(s.row()?.previousElementSibling?.querySelector('header')).not.toBeNull();
    expect(s.row()?.nextElementSibling?.tagName).toBe('MAIN');
    expect(s.strip()).toContain('ends in 5 h 12 min');
    // Never taken (05 §4.14.1).
    expect(s.focused()).toBe('first');
    // Nothing of the host or the login (US-10): the words and the chip only.
    expect(plain(banner?.textContent)).not.toMatch(/pro•••|USER|PASS/);
  });

  it('keys (05 §5.4): Up from Home’s first row reaches Replace, Up again the tab; Down comes back through it', async () => {
    const s = await start();
    s.press('up');
    expect(s.focused()).toBe('expiry.replace');
    s.press('right');
    expect(s.focused()).toBe('expiry.switch');
    s.press('right');
    expect(s.focused()).toBe('expiry.close');
    s.press('up');
    expect(s.focused()).toBe('tab.home');
    // Down: the banner on the button it remembers, then the screen.
    s.press('down');
    expect(s.focused()).toBe('expiry.close');
    s.press('left');
    s.press('left');
    s.press('down');
    expect(s.focused()).toBe('first');
    s.press('up');
    expect(s.focused()).toBe('expiry.replace');
  });

  it('Replace opens the account’s replace form (US-08), and the banner stays on Home', async () => {
    const s = await start();
    s.press('up');
    s.press('ok');
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(1)}`);
    expect(s.heading()).toBe('Replace details');
    expect(s.row()).toBeNull();
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');
    expect(s.banner()).not.toBeNull();
  });

  it('Switch account opens the switcher; a switch shows the new account’s state: Spare has no expiry, no chip and no banner (OD-11)', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.press('ok');
    await vi.waitFor(() => {
      if (s.dialog()?.querySelector('h2') == null) throw new Error('no switcher yet');
    });
    await settle();
    s.press('ok'); // the switcher's focus starts on the other account
    await settle();
    expect(s.accounts.activate).toHaveBeenCalledWith(idOf(2));
    expect(s.banner()).toBeNull();
    expect(s.strip()).not.toContain('ends in');
    // Back to Trial: its banner again, nothing was dismissed.
    sync(() => void s.accounts.activate(idOf(1)));
    expect(s.banner()).not.toBeNull();
    expect(s.strip()).toContain('ends in 5 h 12 min');
  });

  it('one saved account: no Switch account (US-51 AC2), Replace only', async () => {
    const s = await start([account(1, { isActive: true, status: status(ENDS) })]);
    const banner = s.banner();
    expect(banner).not.toBeNull();
    expect(() => s.button('Switch account', banner ?? undefined)).toThrow();
    s.press('up');
    s.press('right');
    expect(s.focused()).toBe('expiry.close');
  });

  it('only on Home: not over Settings, back on Home', async () => {
    const s = await start();
    sync(() => void s.shell.context.navigation.navigate('/settings'));
    await settle();
    expect(s.row()).toBeNull();
    expect(s.strip()).toContain('ends in 5 h 12 min');
    sync(() => void s.shell.context.navigation.navigate('/home'));
    await settle();
    expect(s.banner()).not.toBeNull();
  });
});

describe('thresholds and ✕ with a fake clock (US-09 AC1, AC4, US-07 AC3; 05 §2.3)', () => {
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
    expect(s.row()).toBeNull();
    s.clockAt(24 * 7 * HOUR - 6 * HOUR + 1);
    expect(name()).toBe('Account: Trial, ends in 5 h 59 min');
    expect(shape()).toMatch(/#warning$/);
    expect(s.banner()?.className).toContain(feedbackStyles.warning);
    s.clockAt(24 * 7 * HOUR - HOUR + 1);
    expect(name()).toBe('Account: Trial, ends in 59 min');
    expect(shape()).toMatch(/#alert$/);
    expect(s.banner()?.className).toContain(feedbackStyles.danger);
    s.clockAt(24 * 7 * HOUR);
    expect(name()).toBe('Account: Trial, has expired');
    expect(plain(s.banner()?.textContent)).toMatch(
      /^This account expired on \w{3} \d{1,2} \w{3}, \d{2}:\d{2}\./,
    );
  });

  it('✕ hides it until the 1 h mark, then until the expiry, which shows the expired words', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.press('right');
    s.press('ok');
    expect(s.row()).toBeNull();
    // The focus goes back to the screen's remembered row.
    expect(s.focused()).toBe('first');
    s.clockAt(4 * HOUR);
    expect(s.row()).toBeNull();
    s.clockAt(4 * HOUR + 13 * MINUTE); // 59 min left
    expect(plain(s.banner()?.textContent)).toContain('This account expires in 59 min.');
    sync(() => s.button('Close', s.banner() ?? undefined).click());
    expect(s.row()).toBeNull();
    s.clockAt(5 * HOUR + 12 * MINUTE);
    expect(plain(s.banner()?.textContent)).toContain('This account expired on');
  });
});

describe('with "Update available" (05 §4.5: at most two, most urgent first)', () => {
  const offer = (): SwitcherExtras['updates'] => {
    const banner = writable<UpdateOffer | null>({ buildId: '20261212-1430-def5678' });
    return {
      banner,
      chunkFailed: () => Promise.resolve(false),
      dismiss: () => banner.set(null),
      reload: () => undefined,
    };
  };

  it('the expiry first, then the update, a step apart; TV keeps room for two lines', async () => {
    const s = await start(trialAndSpare(), { uiMode: 'tv' }, { updates: offer() });
    const sections = [...(s.row()?.querySelectorAll('section') ?? [])].map((section) =>
      section.getAttribute('data-focus-id'),
    );
    expect(sections).toEqual(['banner/expiry', 'banner/update']);
    const frame = s.host.firstElementChild;
    expect(frame?.classList.contains(shellStyles.withBanner ?? '')).toBe(true);
    expect(frame?.classList.contains(shellStyles.twoBanners ?? '')).toBe(true);
    // Up from Home enters the banners on the most urgent (the engine's entry rule: a column's
    // first child), Up again the tabs; Down walks through both, then the screen.
    s.press('up');
    expect(s.focused()).toBe('expiry.replace');
    s.press('up');
    expect(s.focused()).toBe('tab.home');
    s.press('down');
    expect(s.focused()).toBe('expiry.replace');
    s.press('down');
    expect(s.focused()).toBe('update.reload');
    s.press('down');
    expect(s.focused()).toBe('first');
    // ✕ on the expiry leaves the update alone, on one line again.
    sync(() => s.button('Close', s.banner() ?? undefined).click());
    expect(s.banner()).toBeNull();
    expect(s.row()?.querySelectorAll('section')).toHaveLength(1);
    expect(frame?.classList.contains(shellStyles.twoBanners ?? '')).toBe(false);
  });
});

describe('the phone and French (05 §4.5 phone wireframe, §5.8, §7.6)', () => {
  it('touch: the shorter words, "Switch", and a tap works', async () => {
    const s = await start(trialAndSpare(), { uiMode: 'touch', width: 412 });
    const banner = s.banner();
    expect(plain(banner?.textContent)).toContain('Expires in 5 h 12 min.');
    expect(plain(banner?.textContent)).not.toContain('This account');
    expect(s.button('Switch', banner ?? undefined).textContent).toBe('Switch');
    sync(() => s.button('Replace', banner ?? undefined).click());
    await settle();
    expect(s.path()).toBe(`/replace/${idOf(1)}`);
  });

  it('the last minute in words, never "0 s": the banner and the chip agree, and the phone’s button says it', async () => {
    const last = [
      account(1, { nickname: 'Trial', isActive: true, status: status(NOW + MINUTE - 1) }),
    ];
    const tv = await start(last);
    expect(tv.banner()?.textContent).toContain('This account expires in less than a minute.');
    expect(tv.strip()).toContain('ends in less than a minute');
    stopAccounts();
    const desktop = await start(last, { uiMode: 'desktop', locale: 'fr-FR' });
    expect(desktop.banner()?.textContent).toContain('Ce compte expire dans moins d’une minute.');
    expect(plain(desktop.chip().getAttribute('aria-label'))).toBe(
      'Compte : Trial, se termine dans moins d’une minute',
    );
    stopAccounts();
    const phone = await start(last, { uiMode: 'touch', width: 412, locale: 'fr-FR' });
    expect(phone.banner()?.textContent).toContain('Expire dans moins d’une minute.');
    expect(plain(phone.chip().getAttribute('aria-label'))).toBe(
      'Compte : Trial, se termine dans moins d’une minute',
    );
  });

  it('in French, the expired words with the date', async () => {
    const s = await start([account(1, { isActive: true, status: status(NOW - HOUR, 'expired') })], {
      uiMode: 'desktop',
      locale: 'fr-FR',
    });
    expect(plain(s.banner()?.textContent)).toMatch(/^Ce compte a expiré le /);
    expect(s.button('Remplacer', s.banner() ?? undefined)).toBeDefined();
    expect(s.button('Fermer', s.banner() ?? undefined)).toBeDefined();
    expect(plain(s.chip().getAttribute('aria-label'))).toMatch(/, a expiré$/);
  });
});

describe('with the companion (US-05a; 05 §4.5, §4.3 "Where it’s offered")', () => {
  const RECEIVE = 'Receive from my phone';

  it('TV: Receive from my phone between Replace and Switch account; OK opens S04', async () => {
    const s = await start(trialAndSpare(), { uiMode: 'tv', receive: writable(true) });
    const banner = s.banner();
    const names = [...(banner?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
    expect(names.slice(0, 3)).toEqual(['Replace', RECEIVE, 'Switch account']);
    sync(() => s.button(RECEIVE, banner ?? undefined).click());
    await settle();
    expect(s.path()).toBe('/receive');
  });

  it('not on the desktop, and not without the companion', async () => {
    const desktop = await start(trialAndSpare(), { uiMode: 'desktop', receive: writable(true) });
    expect(desktop.banner()?.textContent).not.toContain(RECEIVE);
    stopAccounts();
    const without = await start(trialAndSpare(), { uiMode: 'tv', receive: writable(false) });
    expect(without.banner()?.textContent).not.toContain(RECEIVE);
  });
});
