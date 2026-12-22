// The Accounts manager's ways to Send to TV (US-05b; 05 §4.3 "Only where the companion answers",
// §4.4): the top action after Add account and the menu's entry after Status, on the phone, the
// tablet and the desktop, only while the root says the companion offers the handoff. The root's
// saved accounts are the test-support fake. Placeholders only.
import type { AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  account,
  fakeAccounts,
  idOf,
  settle,
  startAccounts,
  stopAccounts,
  sync,
} from './test-support.tsx';
import type { SendToTvEntry } from './types.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom(1366, 768);
});
afterEach(() => {
  stopAccounts();
  dom.restore();
});

/** The root's entry: shown as the companion's answer says, the route with the account's ID. */
function entry(shown: boolean) {
  const store = writable(shown);
  const send: SendToTvEntry = {
    shown: store,
    path: (id?: AccountId) => (id === undefined ? '/send' : `/send?id=${id}`),
  };
  return { store, send };
}

const two = () =>
  fakeAccounts([
    account(1, { nickname: 'Main', isActive: true }),
    account(2, { nickname: 'Spare' }),
  ]);

const plain = (text: string | null | undefined): string =>
  (text ?? '')
    .replace(/[\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const labels = (root: ParentNode): string[] =>
  [...root.querySelectorAll('button')].map((b) =>
    plain(b.textContent || b.getAttribute('aria-label')),
  );

const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="dialog"] [role="menuitem"]')].map((b) =>
    plain(b.textContent),
  );

describe('Send to TV in Accounts (US-05b; 05 §4.4)', () => {
  it('with the companion: the top action after Add account opens S05, nothing ticked by the route', async () => {
    const { send } = entry(true);
    const s = await startAccounts(two(), { send });
    expect(labels(s.host)).toEqual(expect.arrayContaining(['Add account', 'Send to TV']));
    // After Add account, one Right away.
    s.press('up');
    expect(s.focused()).toBe('add');
    s.press('right');
    expect(s.focused()).toBe('send');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/send');
    expect(s.heading()).toBe('Send to TV');
  });

  it('the menu adds Send to TV after Status; it opens S05 with that account', async () => {
    const { send } = entry(true);
    const s = await startAccounts(two(), { send });
    s.press('down');
    s.press('ok');
    expect(menuItems()).toEqual([
      'Use this account',
      'Replace details…',
      'Status',
      'Send to TV',
      'Rename',
      'Delete',
    ]);
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (b) => plain(b.textContent) === 'Send to TV',
    );
    sync(() => item?.click());
    await settle();
    expect(s.path()).toBe(`/send?id=${idOf(2)}`);
  });

  it('without the companion (or before it answers) nothing of it shows; its answer brings it', async () => {
    const { store, send } = entry(false);
    const s = await startAccounts(two(), { send });
    expect(labels(s.host)).not.toContain('Send to TV');
    s.press('ok');
    expect(menuItems()).not.toContain('Send to TV');
    s.press('back');
    sync(() => store.set(true));
    expect(labels(s.host)).toContain('Send to TV');
  });

  it('the page alone (no entry), TV (it receives) and no saved account: no Send to TV', async () => {
    const alone = await startAccounts(two());
    expect(labels(alone.host)).not.toContain('Send to TV');
    stopAccounts();
    const tv = await startAccounts(two(), { send: entry(true).send, uiMode: 'tv' });
    expect(labels(tv.host)).not.toContain('Send to TV');
    tv.press('ok');
    expect(menuItems()).not.toContain('Send to TV');
    stopAccounts();
    const none = await startAccounts(fakeAccounts([]), { send: entry(true).send });
    expect(labels(none.host)).not.toContain('Send to TV');
  });

  it('the phone: an icon named Send to TV beside + Add; French says Envoyer vers la TV', async () => {
    const phone = await startAccounts(two(), {
      send: entry(true).send,
      uiMode: 'touch',
      width: 412,
    });
    const icon = [...phone.host.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Send to TV',
    );
    expect(icon).toBeDefined();
    expect(plain(icon?.textContent)).toBe('');
    stopAccounts();
    const fr = await startAccounts(two(), { send: entry(true).send, locale: 'fr-FR' });
    expect(labels(fr.host)).toContain('Envoyer vers la TV');
  });
});
