// Send to TV (US-05b; S05, 05 §4.3.2, §4.3, §4.14–§4.15; US-05 AC2, AC7; OD-16) in the real shell:
// the code (typed, pasted, from the TV's QR code), the saved accounts with All, the new account,
// each outcome CORE-17 gives, the companion's answer, TV, the phone and French. The root's parts
// are the test-support fakes. Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import type { PasteReader } from '../onboarding/types.ts';
import {
  DAY,
  deferred,
  DRAFT,
  fakeSendDeps,
  idOf,
  manualClock,
  NOW,
  settle,
  startSend,
  stopSend,
  sync,
  view,
  type FakeSendDeps,
} from './send-test-support.tsx';

afterEach(stopSend);

/** The bidi isolates a nickname comes in, and the no-break spaces as spaces. */
const plain = (text: string | null | undefined): string =>
  (text ?? '')
    .replace(/[\u2066-\u2069]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** What an element says, as a screen reader reads it. */
const said = (element: Element | undefined): string =>
  element === undefined ? '' : plain(spokenText(element));

const CODE = '482913';

/** Main (in use), Spare, Old trial (expired), Locked (disabled), Refused (login refused). */
function five(): FakeSendDeps {
  return fakeSendDeps([
    view(1, { nickname: 'Main', isActive: true }),
    view(2, {
      nickname: 'Spare',
      maskedHost: 'http://spa•••:8080',
      status: { state: 'active', checkedAt: NOW, expiresAt: NOW + 20 * DAY },
      countdown: { band: 'later', minutesLeft: 20 * 24 * 60 },
    }),
    view(3, {
      nickname: 'Old trial',
      status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - DAY },
      countdown: { band: 'expired', minutesLeft: 0 },
    }),
    view(4, {
      nickname: 'Locked',
      status: { state: 'disabled', checkedAt: NOW, expiresAt: null },
    }),
    view(5, { nickname: 'Refused', checkError: appError('AUTH_REFUSED', 'check-account') }),
  ]);
}

const two = (): FakeSendDeps =>
  fakeSendDeps([view(1, { nickname: 'Main', isActive: true }), view(2, { nickname: 'Spare' })]);

const ticked = (row: HTMLElement | undefined): boolean =>
  row?.getAttribute('aria-checked') === 'true';

describe('the code (05 §4.3.2: six boxes that behave as one field)', () => {
  it('digits only, six at most: a paste of "482 913" fills all six; the button says what is missing', async () => {
    const s = await startSend(two());
    expect(s.heading()).toBe('Send to TV');
    // A screen of its own, without the header.
    expect(s.host.querySelector('header')).toBeNull();
    const input = s.codeInput();
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(document.querySelector(`label[for="${input.id}"]`)?.textContent).toBe(
      'Code shown on the TV',
    );
    // The focus starts in the code: nothing typed yet.
    expect(s.focused()).toBe('code');
    expect(s.reason()).toBe('Enter the 6 digits shown on the TV.');
    s.typeCode('48a2');
    expect(s.boxes()).toBe('482');
    expect(input.value).toBe('482');
    s.typeCode('482 913');
    expect(s.boxes()).toBe(CODE);
    s.typeCode('4829131234');
    expect(s.boxes()).toBe(CODE);
    expect(s.reason()).toBe('Tick at least one account.');
  });

  it('more accounts ticked than one code carries: the button says so before the code is typed', async () => {
    const many = Array.from({ length: 41 }, (_, i) =>
      view(i + 1, { nickname: `Trial ${String(i)}` }),
    );
    const s = await startSend(fakeSendDeps(many));
    sync(() => s.ticks()[0]?.click());
    expect(plain(s.sendButton().textContent)).toBe('Send 41 accounts');
    expect(s.reason()).toBe('Tick 40 accounts at most: that’s the most one code carries.');
    sync(() => s.ticks()[1]?.click());
    expect(s.reason()).toBe('Enter the 6 digits shown on the TV.');
  });

  it('from the TV’s QR code (`?code=`): the six digits are there, and the focus is past them', async () => {
    const s = await startSend(two(), `/send?code=${CODE}`, { from: 'address' });
    expect(s.path()).toBe(`/send?code=${CODE}`);
    expect(s.boxes()).toBe(CODE);
    expect(s.focused()).toBe('all');
  });

  it('a touch screen: the sixth digit ends the editing (its keyboard closes); the desktop keeps it', async () => {
    const touch = await startSend(two(), '/send', { uiMode: 'touch' });
    touch.typeCode('48291');
    expect(document.activeElement).toBe(touch.codeInput());
    touch.typeCode(CODE);
    expect(document.activeElement).not.toBe(touch.codeInput());
    stopSend();
    const desktop = await startSend(two());
    desktop.typeCode(CODE);
    expect(document.activeElement).toBe(desktop.codeInput());
  });

  it('the desktop: Enter in the code moves the focus to the list and ticks nothing', async () => {
    // From an account's menu: that account ticked, and it stays the only one.
    const menu = await startSend(two(), `/send?id=${idOf(2)}`);
    expect(plain(menu.sendButton().textContent)).toBe('Send 1 account');
    sync(() => menu.codeInput().click());
    menu.typeCode(CODE);
    menu.enter();
    expect(menu.focused()).toBe('all');
    expect(document.activeElement).not.toBe(menu.codeInput());
    expect(menu.ticks().map(ticked)).toEqual([false, false, true]);
    expect(plain(menu.sendButton().textContent)).toBe('Send 1 account');
    stopSend();
    // From the top action: still nothing ticked.
    const top = await startSend(two());
    top.typeCode(CODE);
    top.enter();
    expect(top.focused()).toBe('all');
    expect(top.ticks().some(ticked)).toBe(false);
    expect(top.sendButton().textContent).toContain('Send');
    expect(top.reason()).toBe('Tick at least one account.');
  });
});

describe('the saved accounts (05 §4.3.2; OD-16)', () => {
  it('in Accounts’ order with All first; an account that is out says why and can’t be ticked', async () => {
    const s = await startSend(five());
    const rows = s.ticks();
    expect(rows.map((row) => said(row))).toEqual([
      'All',
      'Main http://pro•••:8080 Active No expiry',
      expect.stringMatching(/^Spare http:\/\/spa•••:8080 Active Expires/),
      expect.stringMatching(/^Old trial Expired: it can’t be sent Expired/),
      expect.stringMatching(/^Locked Disabled: it can’t be sent/),
      expect.stringMatching(/^Refused Login refused: it can’t be sent/),
    ]);
    // Opened from Accounts: nothing ticked yet.
    expect(rows.every((row) => !ticked(row))).toBe(true);
    expect(rows.slice(3).map((row) => row.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
      'true',
    ]);
    sync(() => s.tick('Old trial').click());
    expect(ticked(s.tick('Old trial'))).toBe(false);
    // Never a user name or a whole host.
    expect(s.host.textContent).not.toMatch(/USER|PASS|provider\.example/);
  });

  it('All ticks every account that can be sent, and unticks them; ticking each one ticks All', async () => {
    const s = await startSend(five());
    s.typeCode(CODE);
    expect(plain(s.sendButton().textContent)).toBe('Send accounts');
    sync(() => s.tick('All').click());
    expect(s.ticks().map(ticked)).toEqual([true, true, true, false, false, false]);
    expect(plain(s.sendButton().textContent)).toBe('Send 2 accounts');
    expect(s.reason()).toBeNull();
    sync(() => s.tick('All').click());
    expect(s.ticks().some(ticked)).toBe(false);
    sync(() => s.tick('Main').click());
    expect(plain(s.sendButton().textContent)).toBe('Send 1 account');
    expect(ticked(s.tick('All'))).toBe(false);
    sync(() => s.tick('Spare').click());
    expect(ticked(s.tick('All'))).toBe(true);
  });

  it('one saved account comes ticked, with no All; from an account’s menu that account is', async () => {
    const one = await startSend(fakeSendDeps([view(1, { nickname: 'Main' })]));
    expect(one.ticks().map((row) => said(row).split(' ')[0])).toEqual(['Main']);
    expect(ticked(one.ticks()[0])).toBe(true);
    stopSend();
    const menu = await startSend(two(), `/send?id=${idOf(2)}`);
    expect(menu.ticks().map(ticked)).toEqual([false, false, true]);
    stopSend();
    // An account that is out isn't ticked, even from its menu.
    const out = await startSend(five(), `/send?id=${idOf(3)}`);
    expect(out.ticks().some(ticked)).toBe(false);
  });

  it('keys: code · All · each account · Send a new account instead · Send; OK ticks a row', async () => {
    const s = await startSend(two());
    expect(s.focused()).toBe('code');
    s.press('down');
    expect(s.focused()).toBe('all');
    s.press('ok');
    expect(s.ticks().map(ticked)).toEqual([true, true, true]);
    s.press('down');
    expect(document.activeElement).toBe(s.tick('Main'));
    s.press('ok');
    expect(ticked(s.tick('Main'))).toBe(false);
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('other');
    s.press('down');
    expect(s.focused()).toBe('send');
    s.press('up');
    s.press('up');
    s.press('up');
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('code');
    s.press('up');
    expect(s.focused()).toBe('back');
  });
});

describe('what a send gets (05 §4.3.2; US-05 AC5, AC7)', () => {
  it('Sent: one call with the code and the ticked accounts in order; Done goes back to Accounts', async () => {
    const deps = five();
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.tick('Spare').click());
    sync(() => s.tick('Main').click());
    sync(() => s.sendButton().click());
    await settle();
    expect(deps.handoff.send).toHaveBeenCalledTimes(1);
    expect(deps.handoff.send).toHaveBeenCalledWith(CODE, [idOf(1), idOf(2)]);
    expect(plain(s.host.textContent)).toContain('Sent. Look at the TV.');
    expect(plain(s.host.textContent)).toContain(
      '2 accounts sent. Choose on the TV the ones to keep.',
    );
    expect(s.focused()).toBe('done');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Accounts');
  });

  it('a code that doesn’t work: the code is cleared, its message under the boxes, the ticks kept', async () => {
    const deps = two();
    deps.handoff.send.mockResolvedValueOnce({
      kind: 'failed',
      why: 'code',
      error: appError('HANDOFF_CODE_EXPIRED', 'send-handoff'),
    });
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.tick('Main').click());
    sync(() => s.sendButton().click());
    await settle();
    expect(s.boxes()).toBe('');
    expect(s.codeInput().getAttribute('aria-invalid')).toBe('true');
    expect(plain(s.host.textContent)).toContain(
      'This code doesn’t work. Check the 6 digits on the TV: a code lasts 10 minutes and works once.',
    );
    expect(s.focused()).toBe('code');
    expect(ticked(s.tick('Main'))).toBe(true);
    s.typeCode('1');
    expect(s.codeInput().getAttribute('aria-invalid')).toBeNull();
  });

  it('too many wrong codes: the button waits a minute, the code kept', async () => {
    const clock = manualClock();
    const deps = two();
    deps.handoff.send.mockResolvedValueOnce({
      kind: 'failed',
      why: 'limited',
      error: appError('HANDOFF_RATE_LIMITED', 'send-handoff', { httpStatus: 429 }),
    });
    const s = await startSend(deps, `/send?id=${idOf(1)}`, { clock });
    s.typeCode(CODE);
    sync(() => s.sendButton().click());
    await settle();
    expect(s.reason()).toBe('Too many wrong codes. Wait a minute, then try again.');
    sync(() => s.sendButton().click());
    expect(deps.handoff.send).toHaveBeenCalledTimes(1);
    clock.advance(59_000);
    expect(s.reason()).not.toBeNull();
    clock.advance(1_000);
    expect(s.reason()).toBeNull();
    expect(s.boxes()).toBe(CODE);
  });

  it('refused: nothing was sent, and Try again (focused) sends again', async () => {
    const deps = two();
    deps.handoff.send.mockResolvedValueOnce({
      kind: 'failed',
      why: 'refused',
      error: appError('COMPANION_UNAVAILABLE', 'send-handoff', { httpStatus: 503 }),
    });
    const s = await startSend(deps, `/send?id=${idOf(1)}`);
    s.typeCode(CODE);
    sync(() => s.sendButton().click());
    await settle();
    expect(s.alerts().map(plain)).toEqual([
      'The home server’s helper isn’t responding. Nothing was sent.Try again',
    ]);
    expect(s.focused()).toBe('retry');
    s.press('ok');
    await settle();
    expect(deps.handoff.send).toHaveBeenCalledTimes(2);
    expect(plain(s.host.textContent)).toContain('Sent. Look at the TV.');
  });

  it('no answer: it never says nothing was sent; the code is cleared, and nothing is sent again by itself', async () => {
    const deps = two();
    deps.handoff.send.mockResolvedValueOnce({
      kind: 'failed',
      why: 'unsure',
      error: appError('PROVIDER_UNREACHABLE', 'send-handoff'),
    });
    const s = await startSend(deps, `/send?id=${idOf(1)}`);
    s.typeCode(CODE);
    sync(() => s.sendButton().click());
    await settle();
    const [alert] = s.alerts().map(plain);
    expect(alert).toContain('the TV may have what you sent. Look at the TV first.');
    expect(alert).not.toContain('Nothing was sent');
    expect(() => s.button('Try again')).toThrow();
    expect(s.boxes()).toBe('');
    expect(s.focused()).toBe('code');
    expect(deps.handoff.send).toHaveBeenCalledTimes(1);
  });

  it('saved details that can’t be read: those accounts are unticked, nothing sent', async () => {
    const deps = two();
    deps.handoff.send.mockResolvedValueOnce({
      kind: 'failed',
      why: 'accounts',
      error: appError('UNKNOWN', 'send-handoff'),
      ids: [idOf(2)],
    });
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.tick('All').click());
    sync(() => s.sendButton().click());
    await settle();
    expect(s.ticks().map(ticked)).toEqual([false, true, false]);
    expect(plain(s.alerts()[0])).toContain(
      'The saved details of 1 account you ticked can’t be read on this device any more',
    );
  });

  it('the sender’s chunk that didn’t load: nothing was sent, and Try again loads it again', async () => {
    const deps = two();
    deps.sender.mockRejectedValueOnce(new Error('chunk'));
    const s = await startSend(deps, `/send?id=${idOf(1)}`);
    s.typeCode(CODE);
    sync(() => s.sendButton().click());
    await settle();
    expect(plain(s.alerts()[0])).toContain('Nothing was sent.');
    s.press('ok');
    await settle();
    expect(deps.sender).toHaveBeenCalledTimes(2);
    expect(deps.handoff.send).toHaveBeenCalledTimes(1);
  });
});

describe('a new account (05 §4.3.2 "Send a new account instead")', () => {
  it('the three fields, then Check and send: checked and sent once, saved here too by default', async () => {
    const deps = two();
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.button('Send a new account instead').click());
    expect(s.ticks().map((row) => said(row))).toEqual(['Save it on this device too']);
    expect(ticked(s.ticks()[0])).toBe(true);
    expect(plain(s.sendButton().textContent)).toBe('Check and send');
    expect(s.reason()).toBe(
      'Fill in the server address, username and password to check the account.',
    );
    s.type('Server address', 'http://provider.example:8080');
    s.type('Username', 'USER');
    s.type('Password', 'PASS');
    expect(s.reason()).toBeNull();
    sync(() => s.sendButton().click());
    await settle();
    expect(deps.handoff.sendNew).toHaveBeenCalledTimes(1);
    expect(deps.handoff.sendNew.mock.calls[0]?.slice(0, 2)).toEqual([
      CODE,
      { draft: DRAFT, nickname: 'pro••• 2026-12-10', save: true },
    ]);
    expect(deps.form.draft).toHaveBeenCalledWith({
      server: 'http://provider.example:8080',
      username: 'USER',
      password: 'PASS',
    });
    expect(plain(s.host.textContent)).toContain('Sent. Look at the TV.');
    // The saved accounts are one press away.
    expect(deps.handoff.send).not.toHaveBeenCalled();
  });

  it('a field the form refuses says so under it, and nothing is sent', async () => {
    const deps = two();
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.button('Send a new account instead').click());
    s.type('Server address', 'provider');
    s.type('Username', 'USER');
    s.type('Password', 'PASS');
    sync(() => s.sendButton().click());
    await settle();
    expect(deps.handoff.sendNew).not.toHaveBeenCalled();
    expect(s.field('Server address').getAttribute('aria-invalid')).toBe('true');
    expect(s.focused()).toBe('server');
  });

  it('a paste fills the fields it finds, and the focus goes to the first one still empty', async () => {
    const deps = two();
    deps.form.parsePaste.mockReturnValue({
      server: 'http://provider.example:8080',
      username: 'USER',
    });
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.button('Send a new account instead').click());
    const box = s.host.querySelector('textarea');
    if (box === null) throw new Error('no paste box');
    sync(() => {
      box.value = 'a provider’s message';
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    });
    expect(s.field('Server address').value).toBe('http://provider.example:8080');
    expect(s.field('Username').value).toBe('USER');
    expect(s.focused()).toBe('password');
  });

  describe('a paste whose reader, a lazy chunk, isn’t there (CHORE-SIZE-17)', () => {
    const SERVER = 'http://provider.example:8080';

    /** The new account's form open on `deps`, the code typed, `text` pasted in the box. */
    async function pasted(deps: FakeSendDeps, text = 'a provider’s message') {
      const s = await startSend(deps);
      s.typeCode(CODE);
      sync(() => s.button('Send a new account instead').click());
      const box = s.host.querySelector('textarea');
      if (box === null) throw new Error('no paste box');
      box.focus();
      sync(() => {
        box.value = text;
        box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
      });
      return { s, box };
    }

    it('the text waits, says so, and fills the form as the reader comes', async () => {
      const deps = two();
      deps.form.parsePaste.mockReturnValue({ server: SERVER, username: 'USER' });
      const reader = deferred<PasteReader>();
      deps.form.pasteReader.mockReturnValueOnce(reader.promise);
      const { s, box } = await pasted(deps);
      expect(s.host.textContent).toContain('Reading the text…');
      sync(() => box.dispatchEvent(new Event('blur')));
      reader.resolve(deps.form.parsePaste);
      await settle();
      expect(deps.form.pasteReader).toHaveBeenCalledOnce();
      expect(deps.form.parsePaste).toHaveBeenCalledOnce();
      expect(s.field('Username').value).toBe('USER');
      expect(box.value).toBe('');
      expect(s.focused()).toBe('password');
    });

    it('a code corrected meanwhile keeps the focus; an edited text isn’t read as it was', async () => {
      const deps = two();
      deps.form.parsePaste.mockReturnValue({ server: SERVER, username: 'USER' });
      const reader = deferred<PasteReader>();
      deps.form.pasteReader.mockReturnValue(reader.promise);
      const { s } = await pasted(deps);
      const { id } = s.engine.focused.get() ?? { id: '' };
      sync(() => s.engine.focus(id.replace(/paste$/, 'code')));
      reader.resolve(deps.form.parsePaste);
      await settle();
      expect(s.field('Username').value).toBe('USER');
      expect(s.focused()).toBe('code');

      const other = two();
      const late = deferred<PasteReader>();
      other.form.pasteReader.mockReturnValue(late.promise);
      const edited = await pasted(other);
      sync(() => {
        edited.box.value = 'a provider’s messages';
        edited.box.dispatchEvent(new InputEvent('input', { bubbles: true }));
      });
      expect(edited.s.host.textContent).not.toContain('Reading the text…');
      late.resolve(other.form.parsePaste);
      await settle();
      expect(other.form.parsePaste).not.toHaveBeenCalled();
    });

    it('not loaded: the words and Try again, which reads the text once it is there', async () => {
      const deps = two();
      deps.form.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
      deps.form.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
      const { s, box } = await pasted(deps);
      await settle();
      expect(s.host.textContent).toContain('This text couldn’t be read');
      // Left as it is: the text stays, and leaving the box doesn't ask again by itself.
      sync(() => box.dispatchEvent(new Event('blur')));
      await settle();
      expect(deps.form.pasteReader).toHaveBeenCalledTimes(2);

      sync(() => s.button('Try again').focus());
      sync(() => s.button('Try again').click());
      await settle();
      expect(deps.form.parsePaste).toHaveBeenCalledWith('a provider’s message');
      expect(s.host.textContent).toContain('This text wasn’t recognised');
      expect(s.focused()).toBe('paste');
    });

    it('what is sent is what the fields held when Send was pressed', async () => {
      const deps = two();
      deps.form.parsePaste.mockReturnValue({ server: SERVER, username: 'USER', password: 'PASS' });
      const reader = deferred<PasteReader>();
      deps.form.pasteReader.mockReturnValue(reader.promise);
      const { s } = await pasted(deps);
      s.type('Server address', 'http://other.example');
      s.type('Username', 'OTHER');
      s.type('Password', 'OTHERPASS');
      const answer = deferred<never>();
      deps.handoff.sendNew.mockReturnValue(answer.promise);
      sync(() => s.sendButton().click());
      reader.resolve(deps.form.parsePaste);
      await settle();
      expect(deps.form.parsePaste).not.toHaveBeenCalled();
      expect(s.field('Username').value).toBe('OTHER');
    });
  });

  it('a check that failed shows the error table’s words; the next press sends the same draft', async () => {
    const deps = two();
    deps.handoff.sendNew.mockResolvedValueOnce({
      send: {
        kind: 'failed',
        why: 'check',
        error: appError('PROVIDER_UNREACHABLE', 'check-account'),
      },
      saveError: null,
    });
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.button('Send a new account instead').click());
    s.type('Server address', 'http://provider.example:8080');
    s.type('Username', 'USER');
    s.type('Password', 'PASS');
    sync(() => s.sendButton().click());
    await settle();
    expect(s.focused()?.startsWith('problem.')).toBe(true);
    expect(s.host.querySelector('[role="alert"], [role="status"]')).not.toBeNull();
    sync(() => s.sendButton().click());
    await settle();
    expect(deps.handoff.sendNew).toHaveBeenCalledTimes(2);
    expect(deps.handoff.sendNew.mock.calls[1]?.[1].draft).toBe(
      deps.handoff.sendNew.mock.calls[0]?.[1].draft,
    );
    expect(deps.form.draft).toHaveBeenCalledTimes(1);
  });

  it('the QR page with nothing saved: the new account, not saved here by default, and the Home Screen note', async () => {
    const deps = fakeSendDeps([]);
    const s = await startSend(deps, `/send?code=${CODE}`, { from: 'address', root: '/welcome' });
    expect(s.boxes()).toBe(CODE);
    expect(s.field('Server address')).toBeDefined();
    expect(ticked(s.tick('Save it on this device too'))).toBe(false);
    expect(plain(s.host.textContent)).toContain(
      'Your saved accounts are in Salon on your Home Screen: Accounts → Send to TV.',
    );
    expect(() => s.button('Send saved accounts instead')).toThrow();
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('Welcome');
  });

  it('saved here too from Welcome: Done leaves Welcome behind for Home', async () => {
    const deps = fakeSendDeps([]);
    deps.handoff.sendNew.mockImplementationOnce(() => {
      deps.accounts.set([view(1, { nickname: 'pro••• 2026-12-10', isActive: true })]);
      return Promise.resolve({ send: { kind: 'sent', count: 1 }, saveError: null });
    });
    const s = await startSend(deps, `/send?code=${CODE}`, { from: 'address', root: '/welcome' });
    sync(() => s.tick('Save it on this device too').click());
    s.type('Server address', 'http://provider.example:8080');
    s.type('Username', 'USER');
    s.type('Password', 'PASS');
    sync(() => s.sendButton().click());
    await settle();
    expect(deps.handoff.sendNew.mock.calls[0]?.[1].save).toBe(true);
    sync(() => s.button('Done').click());
    await settle();
    expect(s.heading()).toBe('Home');
    expect(s.path()).toBe('/home');
  });

  it('sent, not saved here: the Sent screen says so', async () => {
    const deps = two();
    deps.handoff.sendNew.mockResolvedValueOnce({
      send: { kind: 'sent', count: 1 },
      saveError: appError('STORAGE_FULL', 'save-account'),
    });
    const s = await startSend(deps);
    s.typeCode(CODE);
    sync(() => s.button('Send a new account instead').click());
    s.type('Server address', 'http://provider.example:8080');
    s.type('Username', 'USER');
    s.type('Password', 'PASS');
    sync(() => s.sendButton().click());
    await settle();
    expect(plain(s.host.textContent)).toContain(
      'It couldn’t be saved on this device too. You can add it in Accounts.',
    );
  });
});

describe('the companion (05 §4.3; ADR-0012 §11)', () => {
  it('before its answer a quiet line; with the handoff, the screen', async () => {
    const deps = two();
    deps.available.set('unknown');
    const s = await startSend(deps);
    expect(plain(s.host.textContent)).toContain('Asking the home server…');
    expect(s.host.querySelector('input')).toBeNull();
    sync(() => deps.available.set('yes'));
    expect(s.codeInput()).toBeDefined();
  });

  it('without it: why, and OK opens Accounts (or Welcome with no saved account); nothing is sent', async () => {
    const deps = two();
    deps.available.set('no');
    const s = await startSend(deps, `/send?code=${CODE}`, { from: 'address' });
    expect(plain(s.host.textContent)).toContain('Sending to a TV needs the home server');
    expect(s.host.querySelector('input')).toBeNull();
    expect(s.focused()).toBe('none.ok');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Accounts');
    stopSend();
    const none = fakeSendDeps([], 'no');
    const empty = await startSend(none, `/send?code=${CODE}`, {
      from: 'address',
      root: '/welcome',
    });
    empty.press('ok');
    await settle();
    expect(empty.heading()).toBe('Welcome');
    expect(none.sender).not.toHaveBeenCalled();
  });
});

describe('the modes and French (05 §3.1, §5.8)', () => {
  it('TV: no ‹ Back and no paste box; the Back key returns to Accounts', async () => {
    const s = await startSend(two(), '/send', { uiMode: 'tv' });
    expect(() => s.button('Back')).toThrow();
    sync(() => s.button('Send a new account instead').click());
    expect(s.host.querySelector('textarea')).toBeNull();
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Accounts');
  });

  it('the phone: the chip only when an account isn’t Active; “Save it on this phone too”', async () => {
    const s = await startSend(five(), '/send', { uiMode: 'touch', width: 412 });
    expect(said(s.tick('Main'))).toBe('Main http://pro•••:8080 No expiry');
    expect(said(s.tick('Old trial'))).toContain('Expired');
    sync(() => s.button('Send a new account instead').click());
    expect(s.tick('Save it on this phone too')).toBeDefined();
  });

  it('French: every word of the screen', async () => {
    const deps = two();
    const s = await startSend(deps, '/send', { locale: 'fr-FR' });
    expect(s.heading()).toBe('Envoyer vers la TV');
    expect(plain(s.host.textContent)).toContain('Code affiché sur la TV');
    expect(plain(s.host.textContent)).toContain('Comptes à envoyer');
    expect(s.reason()).toBe('Saisissez les 6 chiffres affichés sur la TV.');
    s.typeCode(CODE);
    sync(() => s.tick('Tous').click());
    expect(plain(s.sendButton().textContent)).toBe('Envoyer 2 comptes');
    sync(() => s.sendButton().click());
    await settle();
    expect(plain(s.host.textContent)).toContain('Envoyé. Regardez la TV.');
  });
});
