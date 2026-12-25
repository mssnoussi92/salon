// The expiry banner comes with Home's chunk (CHORE-SIZE-17; US-09 AC4; 05 §4.5 item 1): Home puts it
// in the shell as it opens, so the first render that has Home has the banner too, and nothing on the
// page moves for it. What the banner says and does is ../accounts/expiry-banner.test.tsx's.
import { accountIdFromBytes } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expiryBanner, type AccountsDeps, type ManagedAccount } from '../accounts/index.ts';
import { startHome, stopHome, sync } from './test-support.tsx';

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
  return expiryBanner({
    accounts: { list: writable(accounts) } as unknown as AccountsDeps['accounts'], // all it reads
    add: '/add',
    replace: (id) => `/replace/${id}`,
    home: '/home',
    welcome: '/welcome',
  });
}

const bannerIn = (host: ParentNode): Element | null =>
  host.querySelector('[data-focus-id="banner/expiry"]');

describe('the expiry banner comes with Home (CHORE-SIZE-17)', () => {
  it('is drawn in Home’s first render, never after it', async () => {
    const slot = slotOf([TRIAL]);
    const seen: { readonly home: boolean; readonly banner: boolean }[] = [];
    const watch = new MutationObserver(() => {
      seen.push({
        home: document.querySelector('main h1') !== null,
        banner: bannerIn(document) !== null,
      });
    });
    const show = vi.fn<typeof slot.show>((bannerOf) => {
      // Home is about to show: neither is on the page.
      expect(document.querySelector('main h1')).toBeNull();
      watch.observe(document.body, { childList: true, subtree: true });
      slot.show(bannerOf);
    });
    expect(slot.banner.get()).toBeNull();
    const s = await startHome({ mode: 'touch', banner: { banner: slot.banner, show } });
    watch.disconnect();
    expect(show).toHaveBeenCalledOnce();
    expect(seen[0]).toEqual({ home: true, banner: true });
    expect(seen.every(({ banner }) => banner)).toBe(true);
    expect(bannerIn(s.host)?.textContent).toContain('Expires in');
    // It never takes the focus: Home's first control has it.
    expect(s.focused()).toMatch(/^s\//);
  });

  it('is made once: ✕ keeps it hidden when Home opens again', async () => {
    const slot = slotOf([TRIAL]);
    const s = await startHome({ mode: 'touch', banner: slot });
    const made = slot.banner.get();
    const close = bannerIn(s.host)?.querySelector<HTMLButtonElement>('[aria-label="Close"]');
    sync(() => close?.click());
    expect(bannerIn(s.host)).toBeNull();
    sync(() => void s.shell.context.navigation.navigate('/welcome'));
    sync(() => void s.shell.context.navigation.navigate('/home'));
    expect(s.heading()).toBe('Home');
    expect(slot.banner.get()).toBe(made);
    expect(bannerIn(s.host)).toBeNull();
  });
});
