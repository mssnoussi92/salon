// A press on the account form's buttons while a field is edited (05 §4.2, §5.6), in a real Chromium
// with the real stylesheets. The press takes the focus from the field, and what that changed on the
// page moved the button away before the release, so there was no click:
// - the TV's form came down from its place above the keyboard (CHORE-FORM-16);
// - the line under the server field (what its clean-up changed, or why the address is refused) and the
//   paste box's note pushed the button down, on the phone and the desktop too (CHORE-FORM-17).
// happy-dom lays nothing out and sends no real press: here the button is held longer than any
// movement, so nothing depends on the machine's speed. Placeholders only: the server is
// provider.example, the account USER / PASS.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import {
  addGlobalStyles,
  enter,
  LAYOUTS,
  letGo,
  mouse,
  placeOn,
  pressDown,
  pressHeld,
  reducedMotion,
  type At,
} from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  deferred,
  fakeSession,
  field,
  fillAndSubmit,
  NICKNAME,
  REPLACE_PATH,
  SAVE_ACCOUNT,
  SAVED,
  SERVER,
  startForm,
  stopForms,
  type,
  type FakeSession,
  type FormHarness,
} from './account-form-test-support.tsx';
import type { CheckResult } from './types.ts';

beforeAll(addGlobalStyles);
afterEach(async () => {
  stopForms();
  document.documentElement.removeAttribute('data-ui');
  window.scrollTo(0, 0);
  await reducedMotion(false);
});

const top = (element: Element): number => element.getBoundingClientRect().top;

/** The form's page in the TV's layout, as the owner's laptop shows it (`?ui=tv`). */
async function open(root?: string, session = fakeSession(null)): Promise<FormHarness> {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  session.target.mockResolvedValue(SAVED);
  const h = await startForm({ uiMode: 'tv', session, ...(root === undefined ? {} : { root }) });
  await atRest();
  return h;
}

/** A lower field edited with the mouse: the form is moved up, at rest. */
async function edit(h: FormHarness, label: string): Promise<void> {
  const before = formTop(h);
  await enter('mouse', field(h, label));
  expect(formTop(h)).toBeLessThan(before - 50);
}

/** The edited field ends the top third of the screen (05 §4.2). */
function expectAtItsPlace(input: HTMLInputElement): void {
  const { bottom } = (input.parentElement ?? input).getBoundingClientRect();
  expect(Math.abs(bottom - 1080 / 3)).toBeLessThanOrEqual(1);
}

/** Beside the form. */
const AWAY: At = { x: 1700, y: 900 };

/** The three fields filled, the password still edited. */
async function filled(h: FormHarness): Promise<void> {
  type(h, 'Server address', SERVER);
  type(h, 'Username', 'USER');
  type(h, 'Password', 'PASS');
  await atRest();
  await edit(h, 'Password');
}

/** Where the form's page stands, moved up or not. */
function formTop(h: FormHarness): number {
  const form = h.host.querySelector('[data-focus-id$="/page"]');
  if (form === null) throw new Error('no form');
  return top(form);
}

/** `on` pressed, and held longer than any movement: the form stands still under it. */
async function hold(h: FormHarness, on: Element): Promise<At> {
  const [at, before] = [placeOn(on), formTop(h)];
  await mouse('mousePressed', at);
  await atRest();
  expect.soft(formTop(h)).toBe(before);
  return at;
}

describe('the TV’s form stays under a press and comes down after its click', () => {
  it('Check account: one press is one check', async () => {
    const h = await open();
    await filled(h);
    const at = await hold(h, h.button('Check account'));
    expect(h.session.check).not.toHaveBeenCalled();
    await mouse('mouseReleased', at);
    await atRest();
    expect(h.session.check).toHaveBeenCalledTimes(1);
    // The card stands at its own place, not where the form had moved.
    const moved = [...h.host.querySelectorAll<HTMLElement>('main *')].map((e) => e.style.transform);
    expect(moved.join('')).toBe('');
  });

  it('Replace details: the same', async () => {
    const h = await open(REPLACE_PATH);
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    await edit(h, 'Password');
    await mouse('mouseReleased', await hold(h, h.button('Check account')));
    await atRest();
    expect(h.session.check).toHaveBeenCalledTimes(1);
  });

  it('the check card, its nickname edited: Save account saves', async () => {
    const h = await open();
    await fillAndSubmit(h);
    await atRest();
    await edit(h, 'Nickname');
    await mouse('mouseReleased', await hold(h, h.button(SAVE_ACCOUNT)));
    await atRest();
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, false);
  });

  it('a press that ends outside the button does nothing, and the form comes down', async () => {
    const h = await open();
    const rest = formTop(h);
    await filled(h);
    await hold(h, h.button('Check account'));
    await mouse('mouseMoved', AWAY);
    await mouse('mouseReleased', AWAY);
    await atRest();
    expect(h.session.check).not.toHaveBeenCalled();
    expect(formTop(h)).toBe(rest);
  });

  it('a press on another field: the form goes to that field’s place after it', async () => {
    const h = await open();
    await filled(h);
    const username = field(h, 'Username');
    await mouse('mouseReleased', await hold(h, username));
    await atRest();
    expect(document.activeElement).toBe(username);
    expectAtItsPlace(username);
  });

  for (const [what, end] of [
    ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
    ['a key is pressed', () => document.dispatchEvent(new KeyboardEvent('keydown'))],
    ['Ctrl+click on a Mac', () => document.dispatchEvent(new MouseEvent('contextmenu'))],
  ] as const) {
    it(`a release that never comes doesn’t hold the form: ${what}`, async () => {
      const h = await open();
      const rest = formTop(h);
      await filled(h);
      const at = await hold(h, h.button('Check account'));
      end();
      await atRest();
      expect(formTop(h)).toBe(rest);
      await mouse('mouseReleased', at);
    });
  }

  it('a finger’s tap with reduced motion, where the form jumps instead of sliding', async () => {
    await reducedMotion(true);
    const h = await open();
    await filled(h);
    const at = placeOn(h.button('Check account'));
    await pressDown('finger', at);
    await letGo('finger', at);
    await atRest();
    expect(h.session.check).toHaveBeenCalledTimes(1);
  });
});

/** As a provider's site writes it: the clean-up adds `http://`, and says so. */
const TYPED = 'provider.example:8080';
const ADDED = 'Added http://.';
const REFUSED = 'This doesn’t look like a server address.';

/** A session whose clean-up has something to say, and whose check waits (so the form stays). */
function talkative(): FakeSession {
  const session = fakeSession(null);
  session.target.mockResolvedValue(SAVED);
  session.cleanServer.mockImplementation((text) => {
    if (text.includes(' ')) return { ok: false, error: 'invalid' };
    if (text.startsWith('http://')) return { ok: true, server: text, changes: [], https: false };
    return { ok: true, server: `http://${text}`, changes: ['scheme-added'], https: false };
  });
  session.check.mockReturnValue(deferred<CheckResult>().promise);
  return session;
}

describe('a line that the press itself brings waits for its click (CHORE-FORM-17)', () => {
  for (const { on, ui, size, by } of LAYOUTS) {
    describe(`on the ${on}`, () => {
      async function openHere(root?: string): Promise<FormHarness> {
        await page.viewport(size[0], size[1]);
        document.documentElement.setAttribute('data-ui', ui);
        const session = talkative();
        const h = await startForm({
          uiMode: ui,
          session,
          ...(root === undefined ? {} : { root }),
        });
        await atRest();
        return h;
      }

      /** The field entered by a click or a tap, then its text: it is being edited. */
      async function editing(h: FormHarness, label: string, value: string): Promise<void> {
        await enter(by, field(h, label));
        type(h, label, value);
      }

      const line = (h: FormHarness): string | undefined => {
        const id = field(h, 'Server address').getAttribute('aria-describedby');
        return id === null ? undefined : (document.getElementById(id)?.textContent ?? undefined);
      };

      for (const share of [0.1, 0.5, 0.9]) {
        it(`Check account, pressed at ${String(share * 100)} % of its height: one check, of the cleaned address`, async () => {
          const h = await openHere();
          type(h, 'Username', 'USER');
          type(h, 'Password', 'PASS');
          await editing(h, 'Server address', TYPED);
          expect(line(h)).toBeUndefined();
          await pressHeld(by, h.button('Check account'), share);
          expect(h.session.check).toHaveBeenCalledTimes(1);
          expect(h.session.check.mock.calls[0]?.[0]).toEqual({
            server: SERVER,
            username: 'USER',
            password: 'PASS',
          });
          // It has come since: under the field, and its description for a screen reader.
          expect(line(h)).toBe(ADDED);
        });
      }

      it('an address that holds the login: the button it fills in for is ready for the click', async () => {
        const h = await openHere();
        h.session.cleanServer.mockImplementation((text) =>
          text === SERVER
            ? { ok: true, server: text, changes: [], https: false }
            : {
                ok: true,
                server: SERVER,
                changes: ['credentials-removed'],
                https: false,
                username: 'USER',
                password: 'PASS',
              },
        );
        await editing(h, 'Server address', 'http://USER:PASS@provider.example:8080');
        await pressHeld(by, h.button('Check account'));
        expect(h.session.check).toHaveBeenCalledTimes(1);
        expect(h.session.check.mock.calls[0]?.[0]).toEqual({
          server: SERVER,
          username: 'USER',
          password: 'PASS',
        });
        expect(line(h)).toBe('The username and password were filled in from it.');
      });

      it('Replace details: the same', async () => {
        const h = await openHere(REPLACE_PATH);
        type(h, 'Username', 'USER');
        type(h, 'Password', 'PASS');
        await editing(h, 'Server address', TYPED);
        await pressHeld(by, h.button('Check account'));
        expect(h.session.check).toHaveBeenCalledTimes(1);
        expect(line(h)).toBe(ADDED);
      });

      it('an address that is refused: nothing is sent, its line comes and the focus goes to it', async () => {
        const h = await openHere();
        type(h, 'Username', 'USER');
        type(h, 'Password', 'PASS');
        await editing(h, 'Server address', 'not an address');
        await pressHeld(by, h.button('Check account'));
        expect(h.session.check).not.toHaveBeenCalled();
        expect(line(h)).toContain(REFUSED);
        expect(h.focused()).toBe('server');
      });

      it('a press on another control: Show shows the password', async () => {
        const h = await openHere();
        type(h, 'Password', 'PASS');
        await editing(h, 'Server address', TYPED);
        await pressHeld(by, h.button('Show'));
        expect(field(h, 'Password').type).toBe('text');
        expect(line(h)).toBe(ADDED);
      });

      if (by === 'finger') {
        // A phone sends `contextmenu` while the finger is still down; this Chromium doesn't.
        it('a long press, with the menu event of the phone: nothing moves before it lifts', async () => {
          const h = await openHere();
          type(h, 'Username', 'USER');
          type(h, 'Password', 'PASS');
          await editing(h, 'Server address', TYPED);
          const button = h.button('Check account');
          const menu = (): void =>
            void button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
          const seen: string[] = [];
          const see = (event: Event): void => void seen.push(event.type);
          const events = ['touchstart', 'contextmenu', 'mousedown', 'mouseup'];
          for (const kind of events) button.addEventListener(kind, see);
          button.addEventListener('touchstart', menu, { once: true });
          await pressHeld(by, button);
          expect(seen).toEqual(['touchstart', 'contextmenu', 'mousedown', 'mouseup']);
          expect(h.session.check).toHaveBeenCalledTimes(1);
          expect(line(h)).toBe(ADDED);
        });
      }

      if (ui !== 'tv') {
        it('text typed in the paste box that isn’t recognised: the formats come after the check', async () => {
          const h = await openHere();
          type(h, 'Server address', SERVER);
          type(h, 'Username', 'USER');
          type(h, 'Password', 'PASS');
          const box = h.host.querySelector('textarea');
          if (box === null) throw new Error('no paste box');
          await enter(by, box);
          box.value = 'hello';
          box.dispatchEvent(new Event('input', { bubbles: true }));
          await atRest();
          await pressHeld(by, h.button('Check account'));
          expect(h.session.check).toHaveBeenCalledTimes(1);
          expect(h.text()).toContain('This text wasn’t recognised');
        });
      }
    });
  }

  it('TV: a press on another field puts the form at that field’s place, the new line counted', async () => {
    const h = await open(undefined, talkative());
    await enter('mouse', field(h, 'Server address'));
    type(h, 'Server address', TYPED);
    const username = field(h, 'Username');
    await mouse('mouseReleased', await hold(h, username));
    await atRest();
    expect(h.text()).toContain(ADDED);
    expect(document.activeElement).toBe(username);
    expectAtItsPlace(username);
  });

  it('a press that ends outside the button: no check, and the line comes all the same', async () => {
    const h = await open(undefined, talkative());
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    await enter('mouse', field(h, 'Server address'));
    type(h, 'Server address', TYPED);
    await hold(h, h.button('Check account'));
    expect(h.text()).not.toContain(ADDED);
    await mouse('mouseMoved', AWAY);
    await mouse('mouseReleased', AWAY);
    await atRest();
    expect(h.session.check).not.toHaveBeenCalled();
    expect(h.text()).toContain(ADDED);
  });
});
