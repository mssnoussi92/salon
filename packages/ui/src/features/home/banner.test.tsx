// The expiry line comes with Home's chunk (CHORE-SIZE-17; US-09 AC4; 05 §4.5 item 4): it is there before
// the first paint that has Home, so nothing moves for it, and it is made once. What it says and does is
// ../accounts/expiry-banner.test.tsx's.
import { accountIdFromBytes } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expiryLine, type AccountsDeps, type ManagedAccount } from '../accounts/index.ts';
import { favourite, inProgress, startHome, stopHome, sync } from './test-support.tsx';

afterEach(stopHome);

const TRIAL: ManagedAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(5)),
  nickname: 'Trial',
  maskedHost: 'http://pro•••:8080',
  status: { state: 'active', expiresAt: 5 * 3_600_000, checkedAt: 0 },
  countdown: { band: 'warning', minutesLeft: 300 },
  isActive: true,
  checking: false,
  checkError: null,
};

function slotOf(accounts: readonly ManagedAccount[]) {
  return expiryLine({
    accounts: { list: writable(accounts) } as unknown as AccountsDeps['accounts'], // all it reads
    add: '/add',
    replace: (id) => `/replace/${id}`,
    home: '/home',
    welcome: '/welcome',
  });
}

const lineIn = (host: ParentNode): Element | null =>
  host.querySelector('[data-focus-id="banner/notice"]');

describe('the expiry line comes with Home (CHORE-SIZE-17)', () => {
  it('is said as Home shows, and never takes the focus', async () => {
    const s = await startHome({ expiry: slotOf([TRIAL]) });
    expect(lineIn(s.host)?.textContent).toContain('This account ends in');
    expect(s.focused()).toMatch(/^s\//);
  });

  it('is made once: Not now keeps it hidden when Home opens again', async () => {
    const slot = slotOf([TRIAL]);
    const view = vi.fn<typeof slot.view>((lineOf) => slot.view(lineOf));
    const s = await startHome({ expiry: { view } });
    sync(() => (lineIn(s.host) as HTMLButtonElement).click());
    const later = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('[role="dialog"] button')].find(
        (button) => button.textContent === 'Not now',
      );
      if (found === undefined) throw new Error('no sheet');
      return found as HTMLButtonElement;
    });
    sync(() => later.click());
    expect(lineIn(s.host)).toBeNull();
    sync(() => void s.shell.context.navigation.navigate('/welcome'));
    sync(() => void s.shell.context.navigation.navigate('/home'));
    expect(s.path()).toBe('/home');
    expect(lineIn(s.host)).toBeNull();
    const [first, ...others] = view.mock.results.map(({ value }) => value as unknown);
    expect(others.every((each) => each === first)).toBe(true);
  });

  it('in the Android app, Back from it goes to the first card, and leaves from there (05 §5.2 row 10)', async () => {
    vi.stubEnv('SALON_ANDROID', '1');
    const exit = vi.fn(() => true);
    const s = await startHome({ expiry: slotOf([TRIAL]), exit });
    s.press('right');
    s.press('up');
    expect(s.focused()).toBe('banner/notice');
    s.press('back');
    expect(s.focused()).toBe('s/tile.live');
    expect(exit).not.toHaveBeenCalled();
    s.press('back');
    expect(exit).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });

  it('stands with the TV’s first row alone; Up reaches it, then the sections', async () => {
    const s = await startHome({
      expiry: slotOf([TRIAL]),
      continueWatching: [inProgress('movie', '1')],
      movie: [favourite('movie', '2')],
    });
    const wall = s.wall();
    s.press('up');
    expect(s.focused()).toBe('banner/notice');
    // The wall keeps the last card's words.
    expect(s.wall()).toEqual(wall);
    s.press('down');
    expect(s.focused()).toBe('s/row.continue');
    s.press('down');
    expect(s.onTable()).toBe('movies');
    expect(lineIn(s.host)).toBeNull();
    s.press('up');
    expect(lineIn(s.host)).not.toBeNull();
    expect(s.focused()).toBe('s/row.continue');
  });
});
