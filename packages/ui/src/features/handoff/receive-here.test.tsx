// The Android app's phone and tablet receive accounts too (AND-03e; 05 §4.1, §4.3): the three entries, S04's
// words and its main key in the slot. Where the accounts are kept and the code's life are the core's tests
// (app/handoff/receive.test.ts); the boxes, receive-here.browser.test.tsx's.
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountsEn } from '../accounts/messages.en.ts';
import { accountsFr } from '../accounts/messages.fr.ts';
import { account, fakeAccounts, startAccounts, stopAccounts } from '../accounts/test-support.tsx';
import {
  fakeSession,
  REPLACE_PATH,
  SAVED,
  startForm,
  stopForms,
} from '../onboarding/account-form-test-support.tsx';
import { settle, startWelcome, stopWelcomes } from '../onboarding/test-support.tsx';
import { hereEn } from './here-messages.en.ts';
import { hereFr } from './here-messages.fr.ts';
import { row, startReceive, stopReceive, sync } from './receive.test-support.tsx';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));

/** happy-dom's own control of its window. */
const resize = (width: number, height: number): void =>
  (
    window as unknown as { happyDOM: { setViewport(to: { width: number; height: number }): void } }
  ).happyDOM.setViewport({ width, height });

beforeEach(() => resize(412, 915));
afterEach(() => {
  stopWelcomes();
  stopForms();
  stopAccounts();
  stopReceive();
});

const OPEN = 'Receive from another device';

describe('where a phone is offered it', () => {
  it('Welcome: on the page, Add an account still in the slot; it opens S04', async () => {
    const receive = writable(false);
    const w = await startWelcome({ uiMode: 'touch', receive });
    expect(w.text()).not.toContain(OPEN);
    const slot = w.button('Add an account');
    sync(() => receive.set(true));
    await settle();
    expect(w.text()).toContain(hereEn['handoff.here.welcome'](true));
    // The home server's answer comes late: no key moves under the thumb.
    expect(w.button('Add an account')).toBe(slot);
    sync(() => w.button(OPEN).click());
    await settle();
    expect(w.heading()).toBe('Receive accounts');
  });

  it('the add form: above the fields, and not where an account’s details are replaced', async () => {
    const add = await startForm({ uiMode: 'touch', receive: writable(true) });
    sync(() => add.button(OPEN).click());
    await settle();
    expect(add.shell.context.navigation.path.get()).toBe('/receive?from=form');
    stopForms();
    const session = fakeSession(null);
    session.target.mockResolvedValue(SAVED);
    const replace = await startForm({
      session,
      uiMode: 'touch',
      root: '/accounts',
      receive: writable(true),
    });
    await replace.open(REPLACE_PATH);
    expect(replace.text()).toContain('Replace details for');
    expect(replace.text()).not.toContain(OPEN);
  });

  it('Accounts: beside Send to TV', async () => {
    const s = await startAccounts(fakeAccounts([account(1, { isActive: true })]), {
      uiMode: 'touch',
      receive: writable(true),
    });
    sync(() => s.button(OPEN).click());
    await settle();
    expect(s.path()).toBe('/receive');
  });

  it('a TV keeps its own words', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    expect(w.text()).toContain('Receive from my phone');
    expect(w.text()).not.toContain(OPEN);
  });
});

describe('the code', () => {
  it('says where to type it, with our own screens’ names', () => {
    for (const phone of [true, false]) {
      expect(hereEn['handoff.here.enter'](phone)).toContain(
        `${accountsEn['accounts.title']} → ${accountsEn['accounts.send']}`,
      );
      expect(hereFr['handoff.here.enter'](phone)).toContain(
        `${accountsFr['accounts.title']} → ${accountsFr['accounts.send']}`,
      );
    }
  });

  it('a phone: the code, its time left, the way out, and no QR code', async () => {
    const r = await startReceive({ uiMode: 'touch' });
    expect(r.text()).toContain(hereEn['handoff.here.enter'](true));
    expect(r.text()).toContain('482 913');
    expect(r.text()).toContain('Waiting for your accounts9 min left');
    expect(r.host.querySelector('[role="img"]')).toBeNull();
    expect(r.text()).not.toMatch(/\bTV\b(?!, and type)/);
    sync(() => r.button('Type the details instead').click());
    await settle();
    expect(r.path()).toBe('/add');
  });

  it('one that came by itself as the app came back says so; one the person asks for doesn’t', async () => {
    const r = await startReceive({ uiMode: 'touch' });
    expect(r.text()).not.toContain(hereEn['handoff.here.renewed']);
    sync(() => r.receiver.state.set({ phase: 'waiting', code: '135790', renewed: true }));
    await settle();
    expect(r.text()).toContain(hereEn['handoff.here.renewed']);
    stopReceive();
    const tv = await startReceive({ uiMode: 'tv' });
    sync(() => tv.receiver.state.set({ phase: 'waiting', code: '135790', renewed: true }));
    await settle();
    expect(tv.text()).toContain('135 790');
    expect(tv.text()).not.toContain(hereEn['handoff.here.renewed']);
  });

  it('the Fold opened: “this device”, and the QR code for another phone', async () => {
    resize(884, 1104);
    const r = await startReceive({ uiMode: 'touch' });
    expect(r.text()).toContain(hereEn['handoff.here.enter'](false));
    const qr = r.host.querySelector('[role="img"]');
    expect(qr?.getAttribute('aria-label')).toBe(hereEn['handoff.here.qr']);
    expect(r.text()).toContain(hereEn['handoff.here.scan']);
  });
});

describe('the accounts received', () => {
  const keep = (r: Awaited<ReturnType<typeof startReceive>>) => r.button('Keep');

  it('Keep is in the slot; it waits for the checks, and says why when nothing is ticked', async () => {
    const r = await startReceive({ uiMode: 'touch' });
    sync(() => r.receiver.receive([row(1), row(2, { result: 'checking', status: null })]));
    await settle();
    expect(r.text()).toContain('2 accounts received');
    expect(r.text()).toContain(hereEn['handoff.here.choose.many']);
    const slot = r.button('1 of 2');
    expect(slot.closest('main')).toBeNull();
    sync(() => slot.click());
    expect(r.receiver.keep).not.toHaveBeenCalled();
    sync(() => r.receiver.receive([row(1), row(2)]));
    await settle();
    sync(() => r.button('All').click());
    await settle();
    expect(r.text()).toContain('Tick at least one account.');
    sync(() => keep(r).click());
    expect(r.receiver.keep).not.toHaveBeenCalled();
    sync(() => r.button('All').click());
    await settle();
    sync(() => keep(r).click());
    expect(r.receiver.keep).toHaveBeenCalledOnce();
  });

  it('without an account yet, a phone waits for Keep: only a TV keeps by itself (J11)', async () => {
    const r = await startReceive({ uiMode: 'touch', from: ['/welcome'] });
    sync(() => r.receiver.receiveFirst([row(1)]));
    await settle();
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
    expect(r.text()).toContain(hereEn['handoff.here.choose.one']);
  });

  it('those that got no answer: how many, with Check again; nothing once they have answered', async () => {
    const r = await startReceive({ uiMode: 'touch' });
    const silent = (n: number) => row(n, { result: 'no-answer', ticked: false });
    sync(() => r.receiver.receive([row(1), silent(2)]));
    await settle();
    expect(r.button('Check again').parentElement?.textContent).toBe(
      '1 account got no answerCheck again',
    );
    sync(() => r.receiver.receive([row(1), silent(2), silent(3)]));
    await settle();
    expect(r.text()).toContain('2 accounts got no answer');
    sync(() => r.button('Check again').click());
    expect(r.receiver.checkAgain).toHaveBeenCalledOnce();
    sync(() => r.receiver.receive([row(1), row(2), row(3)]));
    await settle();
    expect(r.text()).not.toContain('no answer');
    expect(r.buttons('Check again')).toHaveLength(0);
  });

  it('a TV keeps Check again beside Keep, without the line', async () => {
    const r = await startReceive({ uiMode: 'tv' });
    sync(() => r.receiver.receive([row(1), row(2, { result: 'no-answer', ticked: false })]));
    await settle();
    expect(r.button('Check again')).toBeDefined();
    expect(r.text()).not.toContain('got no answer');
  });

  it('in French, Back asks with “cet appareil”', async () => {
    const r = await startReceive({ uiMode: 'touch', locale: 'fr-FR' });
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('back');
    await settle();
    expect(r.dialog()?.textContent).toContain(hereFr['handoff.here.leave.sentence']);
  });
});
