// Receive from my phone (US-05a; 05 §4.3.1, §4.16, §5.4) in happy-dom: the real shell, focus
// engine and kit, S04 over a fake of CORE-17's receiver. The code, its expiry, the helper not
// answering, several accounts arriving, unticking one, an update against a new account, the offer
// to replace, Keep and where the app goes, Back's question, and the words in French.
import type { ContentLanguageService, KeepOutcome } from '@salon/core/app';
import { appError } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  idOf,
  outcome,
  row,
  settle,
  startReceive,
  stopReceive,
  sync,
  TAILNET,
} from './receive.test-support.tsx';

afterEach(stopReceive);

describe('the code (05 §4.3.1)', () => {
  it('the wall has the code in two groups; the table, what is awaited, the time left and Type it with the remote, focused', async () => {
    const r = await startReceive();
    expect(r.heading()).toBe('On your phone, scan this, or type this code in Salon');
    expect(r.text()).toContain('482 913');
    expect(r.text()).toContain('Waiting for your phone9 min left');
    expect(r.buttons('').map((key) => key.textContent)).toEqual(['Type it with the remote']);
    expect(r.focused()).toBe('type');
    sync(() => r.receiver.secondsLeft.set(42));
    expect(r.text()).toContain('42 s left');
  });

  it('draws the QR code for the tailnet origin’s send page in the window, with a name', async () => {
    const r = await startReceive();
    await vi.waitFor(() => {
      if (r.host.querySelector('svg[data-modules]') === null) throw new Error('no QR code yet');
    });
    const svg = r.host.querySelector('svg[data-modules]');
    expect(svg?.closest('[role="img"]')?.getAttribute('aria-label')).toBe(
      'QR code: opens Salon on your phone with the code filled in',
    );
    expect(Number(svg?.getAttribute('data-modules'))).toBeGreaterThanOrEqual(21);
    expect(svg?.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h\d+v1h-\d+z/);
    expect(TAILNET).toMatch(/^http:/);
  });

  it('without a tailnet origin: no window, and where Salon asks for the code', async () => {
    const r = await startReceive({ tailnet: null });
    expect(r.text()).toContain('482 913');
    expect(r.heading()).toBe(
      'On your phone, open Salon, then Accounts → Send to TV, and type this code',
    );
    expect(r.shell.context.stage?.parts.wall.get()?.window).toBeUndefined();
  });

  it('says “Getting a code…” while the service’s chunk loads', async () => {
    const r = await startReceive({ receive: () => new Promise(() => undefined) });
    expect(r.text()).toContain('Getting a code…');
    expect(r.text()).not.toContain('left');
    expect(r.focused()).toBe('type');
  });

  it('an expired code goes, with Get a new code focused; OK asks for one and the code is back', async () => {
    const r = await startReceive();
    sync(() => r.receiver.state.set({ phase: 'expired' }));
    await settle();
    expect(r.text()).toContain('This code has expired');
    expect(r.text()).toContain('Codes last 10 minutes.');
    expect(r.text()).not.toContain('482 913');
    expect(r.focused()).toBe('newcode');
    r.press('ok');
    await settle();
    expect(r.receiver.newCode).toHaveBeenCalledTimes(1);
    expect(r.text()).toContain('135 790');
    expect(r.focused()).toBe('type');
  });

  it('the helper not answering: the panel, Try again focused, and Type it with the remote', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.state.set({
        phase: 'unavailable',
        error: appError('COMPANION_UNAVAILABLE', 'receive-handoff'),
      }),
    );
    await settle();
    expect(r.text()).toContain('The home server’s helper isn’t responding.');
    expect(r.text()).toContain('You can still type the details.');
    expect(r.focused()).toBe('retry');
    r.press('ok');
    expect(r.receiver.retry).toHaveBeenCalledTimes(1);
  });

  it('a chunk that didn’t load says the helper isn’t responding; Try again loads it again', async () => {
    const receive = vi.fn(() => Promise.reject(new Error('chunk')));
    const r = await startReceive({ receive });
    expect(r.text()).toContain('The home server’s helper isn’t responding.');
    r.press('ok');
    await settle();
    expect(receive).toHaveBeenCalledTimes(2);
  });

  it('what came unreadable: the panel with Get a new code', async () => {
    const r = await startReceive();
    sync(() => r.receiver.state.set({ phase: 'unreadable' }));
    await settle();
    expect(r.text()).toContain('Salon couldn’t read what your phone sent.');
    expect(r.focused()).toBe('newcode');
    r.press('ok');
    expect(r.receiver.newCode).toHaveBeenCalledTimes(1);
  });

  it('Type the details instead opens the form in S04’s place, or goes back to the form it came from', async () => {
    const r = await startReceive();
    r.press('ok');
    await settle();
    expect(r.path()).toBe('/add');
    expect(r.shell.context.navigation.depth.get()).toBe(2);
    expect(r.receiver.dispose).toHaveBeenCalled();
    stopReceive();
    const f = await startReceive({ from: ['/welcome', '/add'], fromForm: true });
    f.press('ok');
    await settle();
    expect(f.path()).toBe('/add');
    expect(f.shell.context.navigation.depth.get()).toBe(2);
  });
});

describe('the accounts received (05 §4.3.1)', () => {
  it('several arrive: the count, All first, every row ticked, Keep focused and waiting while one is checked', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([
        row(1),
        row(2, { nickname: 'Backup', updates: idOf(9) }),
        row(3, { result: 'checking', status: null }),
      ]),
    );
    await settle();
    expect(r.heading()).toBe('3 accounts received');
    expect(r.text()).toContain('Choose the ones to keep on this TV.');
    const boxes = r.boxes();
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual([
      'true',
      'true',
      'true',
      'true',
    ]);
    expect(boxes[0]?.textContent).toBe('All');
    expect(r.focused()).toBe('keep');
    const keep = r.button('Checking… 2 of 3');
    expect(keep.getAttribute('aria-busy')).toBe('true');
    r.press('ok');
    expect(r.receiver.keep).not.toHaveBeenCalled();
    // The last answer comes: the button says what it does, the focus never moved.
    sync(() => r.receiver.receive([row(1), row(2, { updates: idOf(9) }), row(3)]));
    await settle();
    expect(r.button('Keep 3 accounts').getAttribute('aria-busy')).toBeNull();
    expect(r.focused()).toBe('keep');
  });

  it('a new account says New; one already on this TV says it will be updated; a failed match stays as it is', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([
        row(1),
        row(2, { updates: idOf(9) }),
        row(3, { result: 'refused', canKeep: false, ticked: false, updates: idOf(8) }),
        row(4, { result: 'expired', canKeep: false, ticked: false }),
      ]),
    );
    await settle();
    const [, first, second, third, fourth] = r.boxes();
    expect(first?.textContent).toContain('New');
    expect(first?.textContent).toContain('Active');
    expect(second?.textContent).toContain('Already on this TV: its details will be updated');
    expect(third?.textContent).toContain(
      'Can’t be kept: the provider refused this login. The one on this TV stays as it is.',
    );
    expect(third?.getAttribute('aria-disabled')).toBe('true');
    expect(fourth?.textContent).toContain('Can’t be kept: this account has expired');
    expect(fourth?.textContent).toContain('Expired');
  });

  it('Up from Keep reaches the last row; OK unticks it and Keep counts one fewer; All shows unticked', async () => {
    const r = await startReceive();
    sync(() => r.receiver.receive([row(1), row(2), row(3)]));
    await settle();
    r.press('up');
    expect(r.focused()).toBe('row-2');
    r.press('ok');
    await settle();
    expect(r.receiver.tick).toHaveBeenCalledWith('k3', false);
    expect(r.boxes()[3]?.getAttribute('aria-checked')).toBe('false');
    expect(r.boxes()[0]?.getAttribute('aria-checked')).toBe('false');
    r.press('down');
    expect(r.focused()).toBe('keep');
    expect(r.button('Keep 2 accounts')).toBeDefined();
    // Up row by row to All, the first stop.
    r.press('up');
    r.press('up');
    r.press('up');
    r.press('up');
    expect(r.focused()).toBe('all');
    r.press('ok');
    await settle();
    expect(r.receiver.tickAll).toHaveBeenCalledWith(true);
    r.press('up');
    expect(r.focused()).toBe('all');
  });

  it('the wall names the focused account, its state and its end; the keys bring its first line back', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([row(1), row(2, { result: 'no-answer', status: null, countdown: null })]),
    );
    await settle();
    const line = () => r.shell.context.stage?.parts.wall.get()?.facts;
    expect(line()).toBe('Choose the ones to keep on this TV.');
    r.press('up');
    expect(line()).toBe('\u2068Phone 2\u2069, didn’t answer');
    r.press('up');
    expect(line()).toMatch(/^\u2068Phone 1\u2069, active, /);
    r.press('up');
    expect(line()).toBe('Choose the ones to keep on this TV.');
  });

  it('a row that can’t be ticked stays a stop; OK on it does nothing', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([row(1), row(2, { result: 'disabled', canKeep: false, ticked: false })]),
    );
    await settle();
    r.press('up');
    expect(r.focused()).toBe('row-1');
    r.press('ok');
    expect(r.receiver.tick).not.toHaveBeenCalled();
    // One account can be kept: no All.
    expect(r.boxes()).toHaveLength(2);
  });

  it('nothing ticked: Keep accounts says why and does nothing', async () => {
    const r = await startReceive();
    sync(() => r.receiver.receive([row(1, { ticked: false }), row(2, { ticked: false })]));
    await settle();
    const keep = r.button('Keep accounts');
    expect(keep.getAttribute('aria-disabled')).toBe('true');
    expect(r.text()).toContain('Tick at least one account.');
    r.press('ok');
    expect(r.receiver.keep).not.toHaveBeenCalled();
  });

  it('one that didn’t answer: Tick it to keep it anyway, and Check again beside Keep', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([row(1), row(2, { result: 'no-answer', status: null, ticked: false })]),
    );
    await settle();
    expect(r.boxes()[2]?.textContent).toContain('Didn’t answer');
    expect(r.boxes()[2]?.textContent).toContain('Tick it to keep it anyway');
    r.press('right');
    expect(r.focused()).toBe('checkagain');
    r.press('ok');
    expect(r.receiver.checkAgain).toHaveBeenCalledTimes(1);
  });

  it('the offer to replace an account that is out: its own stop, unticked; OK ticks it', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([
        row(1, {
          offer: {
            id: idOf(7),
            nickname: 'Trial Monday',
            why: 'expired',
            countdown: { band: 'expired', minutesLeft: 0 },
            ticked: false,
          },
        }),
        row(2),
      ]),
    );
    await settle();
    const offer = r.boxes()[2];
    // The nickname is an isolate inside the sentence (UI-03 `isolate`).
    expect(offer?.textContent).toBe(
      'Replace “\u2068Trial Monday\u2069” (expired) with this account',
    );
    expect(offer?.getAttribute('aria-checked')).toBe('false');
    r.press('up');
    r.press('up');
    expect(r.focused()).toBe('offer-0');
    r.press('ok');
    await settle();
    expect(r.receiver.tickOffer).toHaveBeenCalledWith('k1', true);
    expect(r.boxes()[2]?.getAttribute('aria-checked')).toBe('true');
  });

  it('none can be kept: the rows say why, Get a new code focused and Type the details instead', async () => {
    const r = await startReceive();
    sync(() =>
      r.receiver.receive([
        row(1, { result: 'expired', canKeep: false, ticked: false }),
        row(2, { result: 'not-xtream', status: null, canKeep: false, ticked: false }),
      ]),
    );
    await settle();
    expect(r.heading()).toBe('2 accounts received');
    expect(r.text()).not.toContain('Choose the ones');
    expect(r.focused()).toBe('newcode');
    expect(r.button('Type it with the remote')).toBeDefined();
    expect(r.text()).toContain('Can’t be kept: this address doesn’t answer like an Xtream server');
    r.press('ok');
    expect(r.receiver.newCode).toHaveBeenCalledTimes(1);
  });

  it('one account: “Keep it on this TV?” and Keep 1 account', async () => {
    const r = await startReceive();
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    expect(r.heading()).toBe('1 account received');
    expect(r.text()).toContain('Keep it on this TV?');
    expect(r.button('Keep 1 account')).toBeDefined();
    expect(r.boxes()).toHaveLength(1);
  });

  it('a click toggles a row too (mouse and touch)', async () => {
    const r = await startReceive({ uiMode: 'touch' });
    sync(() => r.receiver.receive([row(1), row(2)]));
    await settle();
    sync(() => r.boxes()[1]?.click());
    expect(r.receiver.tick).toHaveBeenCalledWith('k1', false);
  });

  it('never shows a user name or a password: a row holds the nickname and the host partly hidden', async () => {
    const r = await startReceive();
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    const text = r.boxes()[0]?.textContent ?? '';
    expect(text).toContain('Phone 1');
    expect(text).toContain('http://pro•••:8080');
  });
});

describe('Keep, and where the app goes (05 §4.3.1 "After Keep")', () => {
  it('saves the ticked ones, says so, and goes back where it came from', async () => {
    const r = await startReceive({ from: ['/home', '/accounts'] });
    r.receiver.keep.mockResolvedValue(outcome({ saved: 2, updated: 1 }));
    sync(() => r.receiver.receive([row(1), row(2), row(3, { updates: idOf(9) })]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.receiver.keep).toHaveBeenCalledTimes(1);
    expect(r.toasts()).toContain('2 accounts saved, 1 updated.');
    expect(r.path()).toBe('/accounts');
    expect(r.receiver.dispose).toHaveBeenCalled();
  });

  it('from Welcome, Home rather than Welcome', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.toasts()).toContain('1 account saved.');
    expect(r.path()).toBe('/home');
    expect(r.shell.context.navigation.depth.get()).toBe(1);
  });

  it('from the account form, past it', async () => {
    const r = await startReceive({ from: ['/welcome', '/add'], fromForm: true });
    r.receiver.keep.mockResolvedValue(outcome({ saved: 0, replaced: 1, opened: idOf(1) }));
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.toasts()).toContain('1 account updated.');
    expect(r.path()).toBe('/home');
  });

  it('a row that couldn’t be saved keeps the screen open, saying why', async () => {
    const r = await startReceive();
    r.receiver.keep.mockImplementation(() => {
      r.receiver.receive([
        row(1, { kept: true, canKeep: false, ticked: false }),
        row(2, { saveError: appError('STORAGE_FULL', 'save-account') }),
      ]);
      return Promise.resolve(outcome({ saved: 1, failed: 1 }));
    });
    sync(() => r.receiver.receive([row(1), row(2)]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.path()).toBe('/receive');
    expect(r.toasts()).toContain('1 account saved.');
    expect(r.boxes()[0]?.textContent).toContain('Saved on this TV');
    expect(r.boxes()[1]?.textContent).toMatch(/^.*Not saved: /);
  });

  it('the account to use didn’t open: Accounts, and why in a dialog', async () => {
    const r = await startReceive({ from: ['/home'] });
    r.receiver.keep.mockResolvedValue(
      outcome({ openError: appError('AUTH_REFUSED', 'switch-account') }),
    );
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.path()).toBe('/accounts');
    expect(r.dialog()).not.toBeNull();
    r.press('ok');
    await settle();
    expect(r.dialog()).toBeNull();
  });

  it('a save that failed as a whole says so in a dialog and stays', async () => {
    const r = await startReceive();
    r.receiver.keep.mockRejectedValue(new Error('write'));
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('ok');
    await settle();
    expect(r.path()).toBe('/receive');
    expect(r.dialog()).not.toBeNull();
  });
});

describe('a TV without any account keeps them without a press (J11; ADR-0012 §8.1)', () => {
  const undecided = {
    ready: () => Promise.resolve(),
    selection: writable(null),
  } as unknown as ContentLanguageService;
  const checking = (n: number) => row(n, { result: 'checking', status: null, countdown: null });
  /** The notice, without the isolates around the names. */
  const said = (toasts: readonly string[]) =>
    toasts.map((text) => text.replace(/[\u2068\u2069]/g, ''));

  it('during the checks: the rows, what will happen, Keep focused and waiting; then Home at once, past the language step', async () => {
    const r = await startReceive({ from: ['/welcome'], languages: undecided });
    sync(() => r.receiver.receiveFirst([row(1), checking(2), row(3)]));
    await settle();
    expect(r.heading()).toBe('3 accounts received');
    expect(r.shell.context.stage?.parts.wall.get()?.facts).toBe(
      'This TV keeps them as soon as they have been checked.',
    );
    expect(r.focused()).toBe('keep');
    r.press('ok');
    expect(r.receiver.keep).not.toHaveBeenCalled();
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
    sync(() => r.receiver.receiveFirst([row(1), row(2), row(3)]));
    await settle();
    expect(r.receiver.keepByItself).toHaveBeenCalledTimes(1);
    expect(r.path()).toBe('/home');
    expect(r.shell.context.navigation.depth.get()).toBe(1);
    expect(said(r.toasts())).toEqual([
      '3 accounts kept on this TV: Phone 1, Phone 2, Phone 3. To remove one: Settings → Accounts.',
    ]);
  });

  it('one account, from the form: past it, Home, and its name', async () => {
    const r = await startReceive({ from: ['/welcome', '/add'], fromForm: true });
    sync(() => r.receiver.receiveFirst([checking(1)]));
    await settle();
    expect(r.shell.context.stage?.parts.wall.get()?.facts).toBe(
      'This TV keeps it as soon as it has been checked.',
    );
    sync(() => r.receiver.receiveFirst([row(1)]));
    await settle();
    expect(r.path()).toBe('/home');
    expect(said(r.toasts())).toEqual([
      '1 account kept on this TV: Phone 1. To remove one: Settings → Accounts.',
    ]);
  });

  it('the most there can be: three names, and how many others', async () => {
    const r = await startReceive({ from: ['/welcome'], locale: 'fr-FR' });
    sync(() => r.receiver.receiveFirst(Array.from({ length: 40 }, (_, i) => row(i + 1))));
    await settle();
    expect(said(r.toasts())).toEqual([
      '40 comptes gardés sur cette TV\u202f: Phone 1, Phone 2, Phone 3 et 37 autres. Pour en retirer un\u202f: Réglages → Comptes.',
    ]);
  });

  it('one that expired, or none that works: nothing kept, the list or its other keys, focused', async () => {
    const out = { result: 'expired', ticked: false, canKeep: false } as const;
    const r = await startReceive({ from: ['/welcome'] });
    sync(() => r.receiver.receiveFirst([row(1), row(2, out)]));
    await settle();
    expect(r.focused()).toBe('keep');
    expect(r.button('Keep 1 account')).toBeDefined();
    expect(r.shell.context.stage?.parts.wall.get()?.facts).toBe(
      'Choose the ones to keep on this TV.',
    );
    sync(() => r.receiver.receiveFirst([row(1, out), row(2, out)]));
    await settle();
    expect(r.focused()).toBe('newcode');
    expect(r.path()).toBe('/receive');
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
    expect(r.toasts()).toEqual([]);
  });

  it('Back during the checks asks and keeps nothing, though they end meanwhile; Keep choosing, then Keep', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    sync(() => r.receiver.receiveFirst([row(1), checking(2)]));
    await settle();
    r.press('back');
    await settle();
    expect(r.focused()).toBe('receive-leave.stay');
    expect(r.receiver.waitForKeep).toHaveBeenCalledTimes(1);
    sync(() => r.receiver.receive([row(1), row(2)]));
    await settle();
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
    r.press('ok');
    await settle();
    expect(r.path()).toBe('/receive');
    expect(r.focused()).toBe('keep');
    r.press('ok');
    await settle();
    expect(r.receiver.keep).toHaveBeenCalledTimes(1);
    expect(r.path()).toBe('/home');
  });

  it('Back, then Leave: Welcome, and nothing kept', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    sync(() => r.receiver.receiveFirst([checking(1)]));
    await settle();
    r.press('back');
    await settle();
    sync(() => r.button('Leave', r.dialog() ?? document).click());
    await settle();
    expect(r.path()).toBe('/welcome');
    expect(r.receiver.dispose).toHaveBeenCalled();
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
  });

  it('while they are being saved, Back doesn’t say that they won’t be', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    let done: (kept: KeepOutcome) => void = () => undefined;
    r.receiver.keepByItself.mockImplementation(() => {
      const now = r.receiver.state.get();
      if (now.phase === 'received') r.receiver.state.set({ ...now, byItself: false, saving: true });
      return new Promise((resolve) => (done = resolve));
    });
    sync(() => r.receiver.receiveFirst([row(1)]));
    await settle();
    r.press('back');
    await settle();
    expect(r.dialog()).toBeNull();
    expect(r.path()).toBe('/receive');
    r.receiver.receive([row(1, { kept: true, canKeep: false, ticked: false })]);
    done(outcome());
    await settle();
    expect(r.path()).toBe('/home');
  });

  it('an account saved meanwhile: the list, Keep focused, nothing said', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    r.receiver.keepByItself.mockImplementation(() => {
      r.receiver.receive([row(1, { updates: idOf(9) }), row(2)]);
      return Promise.resolve(null);
    });
    sync(() => r.receiver.receiveFirst([row(1), row(2)]));
    await settle();
    expect(r.receiver.keepByItself).toHaveBeenCalledTimes(1);
    expect(r.path()).toBe('/receive');
    expect(r.focused()).toBe('keep');
    expect(r.boxes()[1]?.textContent).toContain('Already on this TV');
    expect(r.toasts()).toEqual([]);
  });

  it('the account to use didn’t open afterwards: what was kept, Accounts, and why, OK focused', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    r.receiver.keepByItself.mockImplementation(() => {
      r.receiver.receive([row(1, { kept: true, canKeep: false, ticked: false })]);
      return Promise.resolve(outcome({ openError: appError('AUTH_REFUSED', 'switch-account') }));
    });
    sync(() => r.receiver.receiveFirst([row(1)]));
    await settle();
    expect(r.path()).toBe('/accounts');
    expect(said(r.toasts())[0]).toContain('1 account kept on this TV: Phone 1.');
    expect(r.focused()).toBe('receive-error.ok');
    r.press('ok');
    await settle();
    expect(r.dialog()).toBeNull();
  });

  it('one that couldn’t be written: the list stays with why, and the notice names the other', async () => {
    const r = await startReceive({ from: ['/welcome'] });
    r.receiver.keepByItself.mockImplementation(() => {
      r.receiver.receive([
        row(1, { kept: true, canKeep: false, ticked: false }),
        row(2, { saveError: appError('STORAGE_FULL', 'save-account') }),
      ]);
      return Promise.resolve(outcome({ failed: 1 }));
    });
    sync(() => r.receiver.receiveFirst([row(1), row(2)]));
    await settle();
    expect(r.path()).toBe('/receive');
    expect(r.focused()).toBe('keep');
    expect(said(r.toasts())[0]).toContain('1 account kept on this TV: Phone 1.');
    expect(r.boxes()[1]?.textContent).toMatch(/Not saved: /);
  });

  it('off the TV, after a change of the interface mode, the list waits for Keep', async () => {
    const r = await startReceive({ uiMode: 'desktop' });
    sync(() => r.receiver.receiveFirst([row(1)]));
    await settle();
    expect(r.receiver.keepByItself).not.toHaveBeenCalled();
    expect(r.button('Keep 1 account')).toBeDefined();
  });
});

describe('Back (05 §4.3.1, §4.16)', () => {
  it('before anything came: the previous screen, the code dropped', async () => {
    const r = await startReceive();
    r.press('back');
    await settle();
    expect(r.path()).toBe('/home');
    expect(r.receiver.dispose).toHaveBeenCalled();
  });

  it('once accounts came: “Leave without keeping them?”, Keep choosing focused; Leave goes back', async () => {
    const r = await startReceive();
    sync(() => r.receiver.receive([row(1)]));
    await settle();
    r.press('back');
    await settle();
    expect(r.dialog()?.textContent).toContain('Leave without keeping them?');
    expect(r.focused()).toBe('receive-leave.stay');
    r.press('ok');
    await settle();
    expect(r.dialog()).toBeNull();
    expect(r.path()).toBe('/receive');
    r.press('back');
    await settle();
    sync(() => r.button('Leave', r.dialog() ?? document).click());
    await settle();
    expect(r.path()).toBe('/home');
    expect(r.receiver.dispose).toHaveBeenCalled();
  });
});

describe('after a change of the interface mode: off the TV', () => {
  it.each(['touch', 'desktop'] as const)(
    '%s: the same words, and ‹ Back asks too',
    async (uiMode) => {
      const r = await startReceive({ uiMode });
      expect(r.text()).toContain('482 913');
      expect(r.button('Type the details instead')).toBeDefined();
      sync(() => r.receiver.receive([row(1)]));
      await settle();
      expect(r.text()).toContain('1 account received');
      sync(() => r.button('Back').click());
      await settle();
      expect(r.dialog()?.textContent).toContain('Leave without keeping them?');
      sync(() => r.button('Leave', r.dialog() ?? document).click());
      await settle();
      expect(r.path()).toBe('/home');
    },
  );
});

describe('in French (05 §4.3.1 table)', () => {
  it('says the code’s words and the count in French', async () => {
    const r = await startReceive({ locale: 'fr-FR' });
    expect(r.heading()).toBe('Sur votre téléphone, scannez, ou tapez ce code dans Salon');
    expect(r.text()).toContain('On attend votre téléphoneencore 9 min');
    expect(r.button('Saisir à la télécommande')).toBeDefined();
    sync(() => r.receiver.receive([row(1), row(2)]));
    await settle();
    expect(r.heading()).toBe('2 comptes reçus');
    expect(r.button('Garder 2 comptes')).toBeDefined();
    expect(r.boxes()[0]?.textContent).toBe('Tous');
  });
});

describe('the entry store', () => {
  it('keeps the deps the root gives', async () => {
    const available = writable(true);
    const r = await startReceive({ available });
    expect(r.deps.available.get()).toBe(true);
  });
});
