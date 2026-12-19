// The UI mode in happy-dom (US-15; NAV-13, PERF-11; 05 §3.1): the automatic mode, the overrides in
// their order, the Settings choice applied at once and stored, the root attributes, and a switch
// that keeps the screen (AC4). apps/web/src/ui-mode.test.ts reads the page and the storage.
import { AppFailure, fail, type AppError } from '@salon/core/domain';
import { writable, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../i18n/create-i18n.ts';
import { useUiMode } from './context.ts';
import { createShell, type Shell } from './create-shell.ts';
import { engineFocusKeeper } from './focus-keeper.ts';
import { defineScreen } from './screen.ts';
import type { UiModeChoice, UiModeState } from './types.ts';
import { bindUiModeRoot, createUiMode, detectUiMode, parseUiModeChoice } from './ui-mode.ts';

const sync = (fn: () => void): void => void act(fn);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** What a rejected `choose` failed with. */
async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(caught instanceof AppFailure)) throw new Error('expected an AppFailure');
  return caught.error;
}

describe('the automatic mode (05 §3.1; US-15 AC1)', () => {
  it('a browser the user-agent table calls a TV is in TV mode, whatever its pointer', () => {
    // The LG's Magic Remote is a pointer; the launcher's WebView may report a finger.
    expect(detectUiMode('tv', false)).toBe('tv');
    expect(detectUiMode('tv', true)).toBe('tv');
  });

  it('a finger as the main pointer means touch on any device the table doesn’t call a TV', () => {
    // A phone or tablet whose browser asks for the desktop site has a desktop user agent.
    expect(detectUiMode('desktop', true)).toBe('touch');
    expect(detectUiMode('touch', true)).toBe('touch');
  });

  it('otherwise the table’s hint: desktop with a mouse, touch on a phone the table knows', () => {
    expect(detectUiMode('desktop', false)).toBe('desktop');
    expect(detectUiMode('touch', false)).toBe('touch');
  });

  it('reads a stored choice: a mode or auto, nothing else', () => {
    expect(['auto', 'tv', 'touch', 'desktop', 'phone', 3, null].map(parseUiModeChoice)).toEqual([
      'auto',
      'tv',
      'touch',
      'desktop',
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('createUiMode', () => {
  it('automatic: the detected mode, with low effects in TV mode only (PERF-11)', () => {
    expect(createUiMode({ detected: 'touch' }).state.get()).toEqual<UiModeState>({
      mode: 'touch',
      source: 'auto',
      detected: 'touch',
      setting: 'auto',
      lowEffects: false,
    });
    const tv = createUiMode({ detected: 'tv' });
    expect(tv.mode.get()).toBe('tv');
    expect(tv.state.get().lowEffects).toBe(true);
    expect(createUiMode({ detected: 'desktop' }).state.get().lowEffects).toBe(false);
  });

  it('the Settings choice forces a mode; the session’s ?ui= wins over it (US-15 AC2)', () => {
    const forced = createUiMode({ detected: 'desktop', setting: 'tv' });
    expect(forced.state.get()).toMatchObject({ mode: 'tv', source: 'setting', lowEffects: true });
    const tested = createUiMode({ detected: 'desktop', setting: 'tv', session: 'touch' });
    expect(tested.state.get()).toMatchObject({
      mode: 'touch',
      source: 'url',
      setting: 'tv',
      lowEffects: false,
    });
  });

  it('a choice applies in the call, then resolves once stored, and replaces the session’s ?ui=', async () => {
    const forgetSession = vi.fn();
    const ui = createUiMode({ detected: 'desktop', session: 'touch', forgetSession });
    const stored: UiModeChoice[] = [];
    let release = (): void => undefined;
    ui.connect('auto', (choice) => {
      stored.push(choice);
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    const modes: UiMode[] = [];
    ui.mode.subscribe((mode) => modes.push(mode));

    let done = false;
    const choosing = ui.choose('tv').then(() => (done = true));
    expect(ui.state.get()).toMatchObject({ mode: 'tv', source: 'setting', setting: 'tv' });
    expect(modes).toEqual(['tv']);
    expect(forgetSession).toHaveBeenCalledTimes(1);
    expect(stored).toEqual(['tv']);
    await Promise.resolve();
    expect(done).toBe(false);
    release();
    await choosing;
    expect(done).toBe(true);

    // Automatic again: the device's mode. The session's ?ui= was forgotten once only.
    const back = ui.choose('auto');
    release();
    await back;
    expect(ui.state.get()).toMatchObject({ mode: 'desktop', source: 'auto', setting: 'auto' });
    expect(modes).toEqual(['tv', 'desktop']);
    expect(forgetSession).toHaveBeenCalledTimes(1);
  });

  it('without the library a choice holds for the page and rejects, op save-settings', async () => {
    const ui = createUiMode({ detected: 'desktop' });
    const error = await failureOf(ui.choose('touch'));
    expect(error).toMatchObject({ code: 'UNKNOWN', op: 'save-settings' });
    expect(ui.mode.get()).toBe('touch');
  });

  it('a failed save keeps the mode for the page and rejects with its code, op save-settings', async () => {
    const ui = createUiMode({ detected: 'desktop' });
    ui.connect('auto', () => Promise.reject(fail('STORAGE_FULL', 'save-library')));
    const error = await failureOf(ui.choose('tv'));
    expect(error).toMatchObject({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(ui.mode.get()).toBe('tv');
  });

  it('the library’s choice replaces salon.boot’s copy, telling listeners only of a change', () => {
    const ui = createUiMode({ detected: 'desktop', setting: 'tv' });
    const states: UiModeState[] = [];
    const modes: UiMode[] = [];
    ui.state.subscribe((state) => states.push(state));
    ui.mode.subscribe((mode) => modes.push(mode));
    ui.connect('tv', () => Promise.resolve());
    expect(states).toEqual([]);
    ui.connect('auto', () => Promise.resolve());
    expect(ui.state.get()).toMatchObject({ mode: 'desktop', source: 'auto', setting: 'auto' });
    expect(modes).toEqual(['desktop']);
  });

  it('the shell without one is desktop, for the page', async () => {
    const shell = createShell({
      env: { staging: false },
      clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
      i18n: await createI18n({ deviceLanguage: 'en-GB' }),
      features: [{ id: 'home', routes: [{ pattern: '/home', load: () => new Promise(() => {}) }] }],
      root: '/home',
      address: { read: () => '', write: () => undefined },
      engine: createFocusEngine({ dir: writable('ltr') }),
      focus: { save: () => null, restore: () => false, enter: () => undefined },
    });
    expect(shell.context.ui.state.get()).toMatchObject({ mode: 'desktop', source: 'auto' });
  });
});

describe('the root attributes the stylesheets read (03 §3.4.10)', () => {
  const root = document.documentElement;
  afterEach(() => {
    root.removeAttribute('data-ui');
    root.removeAttribute('data-effects');
  });

  it('data-ui follows the mode, data-effects="low" goes with TV mode, and the unbind removes them', async () => {
    const ui = createUiMode({ detected: 'tv' });
    ui.connect('auto', () => Promise.resolve());
    const unbind = bindUiModeRoot(ui.state, root);
    expect(root.getAttribute('data-ui')).toBe('tv');
    expect(root.getAttribute('data-effects')).toBe('low');

    await ui.choose('touch');
    expect(root.getAttribute('data-ui')).toBe('touch');
    expect(root.hasAttribute('data-effects')).toBe(false);

    await ui.choose('auto');
    expect(root.getAttribute('data-effects')).toBe('low');
    unbind();
    expect(root.hasAttribute('data-ui')).toBe(false);
    expect(root.hasAttribute('data-effects')).toBe(false);
    await ui.choose('desktop');
    expect(root.hasAttribute('data-ui')).toBe(false);
  });
});

describe('a switch keeps the screen and its data (US-15 AC4)', () => {
  let shell: Shell | undefined;
  afterEach(() => {
    sync(() => shell?.unmount());
    shell = undefined;
    document.body.replaceChildren();
  });

  it('the screen stays mounted with its model, its typed text and the focus; its layout follows', async () => {
    const createModel = vi.fn(() => ({ dispose: vi.fn() }));
    const screen = defineScreen({
      createModel,
      View: () => {
        const mode = useUiMode();
        const [text, setText] = useState('');
        return (
          <section data-layout={mode}>
            <h1>Search</h1>
            <input
              aria-label="Words"
              value={text}
              onInput={(event) => setText(event.currentTarget.value)}
            />
          </section>
        );
      },
    });
    const ui = createUiMode({ detected: 'desktop' });
    ui.connect('auto', () => Promise.resolve());
    const engine = createFocusEngine({ dir: writable('ltr') });
    const element = document.createElement('div');
    document.body.append(element);
    shell = createShell({
      env: { staging: false },
      clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
      i18n: await createI18n({ deviceLanguage: 'en-GB' }),
      features: [
        { id: 'test', routes: [{ pattern: '/home', load: () => Promise.resolve(screen) }] },
      ],
      root: '/home',
      address: { read: () => '', write: () => undefined },
      engine,
      focus: engineFocusKeeper(engine, document),
      ui,
    });
    const mounted = shell;
    sync(() => mounted.mount(element));
    await settle();
    const section = element.querySelector('section');
    const input = element.querySelector('input');
    if (input === null) throw new Error('no input');
    input.focus();
    input.value = 'news';
    sync(() => input.dispatchEvent(new Event('input', { bubbles: true })));
    expect(section?.getAttribute('data-layout')).toBe('desktop');

    await act(() => ui.choose('tv'));
    expect(element.querySelector('section')).toBe(section);
    expect(section?.getAttribute('data-layout')).toBe('tv');
    expect(element.querySelector('input')).toBe(input);
    expect(input.value).toBe('news');
    expect(document.activeElement).toBe(input);
    expect(createModel).toHaveBeenCalledTimes(1);
    expect(mounted.context.navigation.path.get()).toBe('/home');
  });
});
