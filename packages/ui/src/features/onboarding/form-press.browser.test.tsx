// A press of the mouse, or of the LG's pointer, on the TV's account form (CHORE-FORM-16; 05 §4.2,
// §5.6), in a real Chromium with the real stylesheets. While a field is edited the form is shifted up;
// a press on a button takes the focus from the field, and the form came down under the pointer: the
// release landed on a field and there was no click. happy-dom lays nothing out and sends no real
// press: here the button is held longer than any movement, so nothing depends on the machine's
// speed. Placeholders only: the server is provider.example, the account USER / PASS.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import {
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
  type FormHarness,
} from './account-form-test-support.tsx';

// The playwright provider gives `cdp()` a `send` at run time (Chromium only); its own typing would
// bring Playwright's Node types into this browser package (as platform-web's db tests have it).
declare module 'vitest/browser' {
  interface CDPSession {
    send(method: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  }
}

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
const reducedMotion = (on: boolean): Promise<unknown> =>
  cdp().send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : '' }],
  });
afterEach(async () => {
  stopForms();
  document.documentElement.removeAttribute('data-ui');
  await reducedMotion(false);
});

/** The middle of `element` in the top page's CSS px, where the browser's input lands. */
function middle(element: Element): { readonly x: number; readonly y: number } {
  const box = element.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: frame.left + box.left + box.width / 2, y: frame.top + box.top + box.height / 2 };
}

type At = ReturnType<typeof middle>;
const mouse = (kind: 'mouseMoved' | 'mousePressed' | 'mouseReleased', at: At): Promise<unknown> =>
  cdp().send('Input.dispatchMouseEvent', {
    type: kind,
    ...at,
    ...(kind === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
  });

const top = (element: Element): number => element.getBoundingClientRect().top;

/** The form's page in the TV's layout, as the owner's laptop shows it (`?ui=tv`). */
async function open(root?: string): Promise<FormHarness> {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const session = fakeSession(null);
  session.target.mockResolvedValue(SAVED);
  const h = await startForm({ uiMode: 'tv', session, ...(root === undefined ? {} : { root }) });
  await atRest();
  return h;
}

/** A field edited with the mouse: the form is moved up, at rest. */
async function edit(h: FormHarness, label: string): Promise<void> {
  const input = field(h, label);
  const [at, before] = [middle(input), formTop(h)];
  await mouse('mousePressed', at);
  await mouse('mouseReleased', at);
  await atRest();
  expect(document.activeElement).toBe(input);
  expect(formTop(h)).toBeLessThan(before - 50);
}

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
  const [at, before] = [middle(on), formTop(h)];
  await mouse('mousePressed', at);
  await atRest();
  expect.soft(formTop(h)).toBe(before);
  return at;
}

describe('the TV’s form stays under a press and comes down after its click', () => {
  it('Check account: one press is one check', async () => {
    const h = await open();
    const rest = formTop(h);
    await filled(h);
    const at = await hold(h, h.button('Check account'));
    expect(h.session.check).not.toHaveBeenCalled();
    await mouse('mouseReleased', at);
    await atRest();
    expect(h.session.check).toHaveBeenCalledTimes(1);
    expect(formTop(h)).toBe(rest);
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
    const away = { x: 1700, y: 900 };
    await mouse('mouseMoved', away);
    await mouse('mouseReleased', away);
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
    // The field ends the top third of the screen (05 §4.2).
    const { bottom } = (username.parentElement ?? username).getBoundingClientRect();
    expect(Math.abs(bottom - 1080 / 3)).toBeLessThanOrEqual(1);
  });

  for (const [what, end] of [
    ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
    ['a key is pressed', () => document.dispatchEvent(new KeyboardEvent('keydown'))],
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
    const touchPoints = [middle(h.button('Check account'))];
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await atRest();
    expect(h.session.check).toHaveBeenCalledTimes(1);
  });
});
