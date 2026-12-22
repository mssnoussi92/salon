// Test support for the welcome's component tests (US-01): the real shell, focus engine and screen,
// with a stand-in account form (the slot US-02 fills; the real form is tested with the welcome in
// account-form.test.tsx) and stand-in pages for About and Home. Imported by tests only.
import {
  writable,
  type InputAction,
  type InputEvent,
  type ReadableStore,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { vi, type Mock } from 'vitest';
import { Button } from '../../components/button.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule, ScreenModel, ScreenModule, UiModeChoice } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { ABOUT_PATH } from '../settings/sections.ts';
import { onboardingFeature, WELCOME_PATH } from './index.ts';
import type { WelcomeProblem } from './types.ts';

export { settle };

// The welcome's chunk, before the tests (CHORE-FLAKE-9).
warmUp(() => import('./welcome-screen.tsx'));

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

/** The stand-in form's heading and its first control's label. */
export const FORM_HEADING = 'The account form';
export const FORM_FIELD = 'First field';
/** The form's own route (03 §3.6), where the TV welcome's Add an account goes. */
const FORM_PATH = '/accounts/new';
export const FORM_PAGE = 'The account form, on its page';
export const ABOUT_HEADING = 'About';

/** The stand-in form's model: what the welcome does with it. */
interface FakeFormModel extends ScreenModel {
  readonly dispose: Mock<() => void>;
  readonly snapshot: Mock<() => unknown>;
  readonly restore: Mock<(saved: unknown) => void>;
}

/** A form with a heading and two controls in a column, as US-02's is. */
function fakeForm(models: FakeFormModel[]): ScreenModule {
  return defineScreen({
    createModel: () => {
      const model: FakeFormModel = {
        dispose: vi.fn<() => void>(),
        snapshot: vi.fn<() => unknown>(() => ({ typed: models.length })),
        restore: vi.fn<(saved: unknown) => void>(),
      };
      models.push(model);
      return model;
    },
    View: () => (
      <FocusZone id="form" layout="column">
        <h1>{FORM_HEADING}</h1>
        <Button id="field" label={FORM_FIELD} />
        <Button id="submit" label={FORM_PAGE} />
      </FocusZone>
    ),
  });
}

/** A page with a heading. */
function page(title: string): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

/** The form's own page, About and Home, as the root registers them. */
const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: FORM_PATH, load: () => Promise.resolve(page(FORM_PAGE)) },
    { pattern: ABOUT_PATH, load: () => Promise.resolve(page(ABOUT_HEADING)) },
    { pattern: '/home', topLevel: true, load: () => Promise.resolve(page('Home')) },
    { pattern: '/receive', load: () => Promise.resolve(page('Receive accounts')) },
  ],
};

export interface Welcome {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly problem: WritableStore<WelcomeProblem | null>;
  /** Every model the form slot made, in order. */
  readonly forms: readonly FakeFormModel[];
  readonly writes: string[];
  /** One input event through the shell's pipeline, as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** Switches the UI mode, as Settings does (US-15 AC4). */
  choose(choice: UiModeChoice): void;
  button(text: string): HTMLButtonElement;
  heading(): string | undefined;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The screen's text. */
  text(): string;
}

const running: Shell[] = [];

/** Unmounts every shell the test started: `afterEach(stopWelcomes)`. */
export function stopWelcomes(): void {
  for (const shell of running.splice(0)) sync(() => shell.unmount());
  document.body.replaceChildren();
}

export interface WelcomeOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  readonly problem?: WelcomeProblem | null;
  /** Receive from my phone's store (US-05a): the companion offers the handoff. Default none. */
  readonly receive?: ReadableStore<boolean>;
}

/** The shell at `/welcome` with the onboarding feature and its stand-ins, the root's way. */
export async function startWelcome(options: WelcomeOptions = {}): Promise<Welcome> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const problem = writable<WelcomeProblem | null>(options.problem ?? null);
  const forms: FakeFormModel[] = [];
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  ui.connect('auto', () => Promise.resolve());
  const shell = createShell({
    env: { staging: false },
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [
      onboardingFeature({
        form: { path: FORM_PATH, load: () => Promise.resolve(fakeForm(forms)) },
        problem,
        ...(options.receive === undefined
          ? {}
          : { receive: { path: '/receive', available: options.receive } }),
      }),
      STAND_INS,
    ],
    root: WELCOME_PATH,
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  running.push(shell);
  sync(() => shell.mount(host));
  await settle();
  return {
    shell,
    engine,
    host,
    problem,
    forms,
    writes,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs: 0, at: 0, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    choose(choice) {
      sync(() => void ui.choose(choice));
    },
    button(text) {
      const found = [...host.querySelectorAll('button')].find(
        (button) => button.textContent === text || button.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    heading: () => host.querySelector('main h1')?.textContent ?? undefined,
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    text: () => host.querySelector('main')?.textContent ?? '',
  };
}
