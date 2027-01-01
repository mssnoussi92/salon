// Test support for the account form's component tests (US-02, US-03, US-04): the real shell, focus
// engine and screens (the form on its page, and inside the welcome, US-01), with a stand-in session
// whose answers each test gives, a stand-in About and a stand-in Home (US-16's own tests are in
// features/home). Placeholders only: the server is provider.example, the account USER / PASS.
// Imported by tests only.
import {
  accountIdFromBytes,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type AccountStatus,
  type AppError,
} from '@salon/core/domain';
import {
  derived,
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
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { i18nIn, type Words } from '../../shell/layout.test-support.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type { WallSays } from '../../shell/stage/types.ts';
import type {
  AccountSwitcher,
  FeatureModule,
  HeaderAccountView,
  UiModeChoice,
} from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { ABOUT_PATH } from '../settings/paths.ts';
import { accountForm, onboardingFeature } from './index.ts';
import type {
  AccountKeeping,
  AccountSession,
  AccountToSave,
  CheckResult,
  PasteReader,
  ReplaceTarget,
  SaveResult,
  SignedInAccount,
  WelcomeProblem,
} from './types.ts';

export { settle };

// The welcome's and the form's chunks, before the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./welcome-screen.tsx'),
  () => import('./account-form-screen.tsx'),
  () => import('../../shell/tv/tv-frame.tsx'),
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

const ACCOUNT: SignedInAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(3)),
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  ),
};

/** One minute, in the harness's clock (its `now` is 0). */
const MINUTE = 60_000;

/**
 * What the stand-in check answers by default (US-04 AC1): Active, a trial, 23 h 41 min left by the
 * harness's clock, one screen, m3u8 and ts.
 */
export const STATUS: AccountStatus = {
  state: 'active',
  expiresAt: (23 * 60 + 41) * MINUTE,
  isTrial: true,
  maxConnections: 1,
  allowedFormats: ['m3u8', 'ts'],
  checkedAt: 0,
};

/** The card's server and the session's nickname pre-fill (05 P8; US-04 AC1). */
export const MASKED_HOST = 'http://pro•••:8080';
export const NICKNAME = 'pro••• 2026-12-10';

/** A saved account the replace form is for (US-08): not the one in use. */
export const SAVED: ReplaceTarget = {
  id: accountIdFromBytes(new Array<number>(16).fill(7)),
  nickname: 'Trial Monday',
  server: 'http://provider.example:8080',
};

/** Its replace form's route (03 §3.6). */
export const REPLACE_PATH = `/accounts/${SAVED.id}/replace`;

export interface FakeSession extends AccountSession {
  readonly active: WritableStore<SignedInAccount | null>;
  readonly problem: WritableStore<WelcomeProblem | null>;
  readonly check: Mock<AccountSession['check']>;
  /** The save of every account the stand-in gives: the nickname, and whether it was unchecked. */
  readonly save: Mock<(nickname: string, unchecked: boolean) => Promise<SaveResult>>;
  /** Smart paste's reader once it is there; `pasteReader` gives it, at once unless a test says so. */
  readonly parsePaste: Mock<PasteReader>;
  readonly pasteReader: Mock<AccountSession['pasteReader']>;
  readonly cleanServer: Mock<AccountSession['cleanServer']>;
  readonly target: Mock<AccountSession['target']>;
  /** Every Replace the stand-in gives (US-08): the saved account it went into. */
  readonly replaced: Mock<(id: AccountId) => Promise<SaveResult>>;
  /** The check's answer: the account as the card shows it, with `status`. */
  checked(status?: AccountStatus): CheckResult;
  /**
   * The check's answer with a Replace (US-08): into `SAVED` ("Trial Monday") by default, on the same
   * server (`from` null) or another one; `lost`: its login is, so the card asks (AND-03b).
   */
  replacing(more?: {
    readonly from?: string | null;
    readonly id?: AccountId;
    readonly lost?: true;
  }): CheckResult;
  /** A failed check: `error`, the provider's status, and the account Save anyway saves. */
  failed(
    error: AppError,
    more?: { readonly status?: AccountStatus; readonly unchecked?: boolean },
  ): CheckResult;
}

export function fakeSession(
  account: SignedInAccount | null = ACCOUNT,
  keeping: AccountKeeping = 'device',
): FakeSession {
  const active = writable(account);
  // As the root's: a save makes the account active.
  const save = vi.fn<(nickname: string, unchecked: boolean) => Promise<SaveResult>>(() => {
    active.set(ACCOUNT);
    return Promise.resolve<SaveResult>({ kind: 'saved' });
  });
  const toSave = (unchecked: boolean): AccountToSave => ({
    host: MASKED_HOST,
    nickname: NICKNAME,
    save: (nickname) => save(nickname, unchecked),
  });
  const checked = (status: AccountStatus = STATUS): CheckResult => ({
    kind: 'checked',
    status,
    account: toSave(false),
  });
  // As the root's: the account keeps whether it was in use (AC1).
  const replaced = vi.fn<(id: AccountId) => Promise<SaveResult>>(() =>
    Promise.resolve<SaveResult>({ kind: 'saved' }),
  );
  const parsePaste = vi.fn<PasteReader>(() => null);
  return {
    active,
    keeping,
    problem: writable<WelcomeProblem | null>(null),
    check: vi.fn<AccountSession['check']>(() => Promise.resolve(checked())),
    save,
    replaced,
    target: vi.fn<AccountSession['target']>(() => Promise.resolve(null)),
    checked,
    replacing: (more = {}) => {
      const id = more.id ?? SAVED.id;
      return {
        ...checked(),
        replace: {
          id,
          nickname: SAVED.nickname,
          from: more.from ?? null,
          ...(more.lost === undefined ? {} : { lost: more.lost }),
          replace: () => replaced(id),
        },
      };
    },
    failed: (error, more = {}) => ({
      kind: 'failed',
      error,
      ...(more.status === undefined ? {} : { status: more.status }),
      ...(more.unchecked === true ? { unchecked: toSave(true) } : {}),
    }),
    parsePaste,
    pasteReader: vi.fn<AccountSession['pasteReader']>(() => Promise.resolve(parsePaste)),
    cleanServer: vi.fn<AccountSession['cleanServer']>((text) => ({
      ok: true,
      server: text.trim(),
      changes: text === text.trim() ? [] : ['trimmed'],
      https: text.trim().startsWith('https:'),
    })),
  };
}

/** A promise the test settles. */
export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** The stand-in Home's and About's headings. */
export const HOME_HEADING = 'Home';
const ABOUT_HEADING = 'About Salon';
/** The stand-in Accounts manager (US-06), where a replace of another account goes back to. */
export const ACCOUNTS_HEADING = 'Accounts';

/** A page with a heading. */
const page = (title: string) =>
  Promise.resolve(
    defineScreen({
      createModel: () => ({ dispose: () => undefined }),
      View: () => <h1>{title}</h1>,
    }),
  );

/** Home (US-16) and About (UI-08), as the root registers them. */
const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: '/home', topLevel: true, section: 'home', load: () => page(HOME_HEADING) },
    { pattern: ABOUT_PATH, load: () => page(ABOUT_HEADING) },
    { pattern: '/accounts', load: () => page(ACCOUNTS_HEADING) },
    { pattern: '/receive', load: () => page('Receive accounts') },
  ],
};

export interface FormHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly session: FakeSession;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** OK pressed and released, as a remote sends it. */
  ok(): void;
  /** Opens `path` and waits for its screen. */
  open(path: string): Promise<void>;
  /** Switches the UI mode, as Settings does (US-15 AC4). */
  choose(choice: UiModeChoice): void;
  button(text: string): HTMLButtonElement;
  /** The step's name: the card's, else the page's title. */
  heading(): string | undefined;
  /** What the wall says, at the check card (TV, laptop). */
  wall(): WallSays | null | undefined;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The screen's text. */
  text(): string;
  stop(): void;
}

const running: FormHarness[] = [];

/** Unmounts every shell the test started: `afterEach(stopForms)`. */
export function stopForms(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
}

export interface FormOptions {
  readonly uiMode?: UiMode;
  readonly session?: FakeSession;
  readonly locale?: Words;
  /** The first screen: the form's own page (default), or the welcome that shows it (US-01). */
  readonly root?: string;
  /** The account switcher (US-07) the shell gives screens; none by default. */
  readonly switcher?: AccountSwitcher;
  /** Receive from my phone's store (US-05a): the companion offers the handoff. Default none. */
  readonly receive?: ReadableStore<boolean>;
}

/** The form's own page (03 §3.6), where the TV welcome's Add an account goes. */
const FORM_PATH = '/accounts/new';

/** The header's view of the fake session's account (UI-07): placeholders, no expiry. */
function headerView(account: SignedInAccount | null): HeaderAccountView | null {
  return account === null
    ? null
    : {
        nickname: 'provider.example 2026-12-10',
        maskedHost: 'http://pro•••:8080',
        status: { state: 'active', expiresAt: null, checkedAt: 0 },
        countdown: { band: 'never', minutesLeft: null },
        checking: false,
      };
}

/**
 * The shell with the account form at `/accounts/new`, the welcome (US-01) showing it in place, a
 * stand-in Home and About, and the header (UI-07), the root's way.
 */
export async function startForm(options: FormOptions = {}): Promise<FormHarness> {
  const i18n = await i18nIn(options.locale);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const session = options.session ?? fakeSession(null);
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  ui.connect('auto', () => Promise.resolve());
  const form = accountForm({
    session,
    ...(options.receive === undefined
      ? {}
      : { receive: { path: '/receive?from=form', available: options.receive } }),
  });
  const shell = createShell({
    env: { staging: false },
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [
      onboardingFeature({ form: form.path, problem: session.problem }),
      form.feature,
      STAND_INS,
    ],
    root: options.root ?? FORM_PATH,
    header: {
      account: {
        active: derived([session.active], ([account]) => headerView(account)),
      },
    },
    ...(options.switcher === undefined ? {} : { switcher: options.switcher }),
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  // The DOM focus moved by itself (a click, the Tab key): the engine follows, as the root wires it.
  const follow = (event: FocusEvent): void => {
    if (event.target instanceof Element) engine.followDom(event.target);
  };
  document.addEventListener('focusin', follow);
  sync(() => shell.mount(host));
  await settle();
  const harness: FormHarness = {
    shell,
    engine,
    host,
    session,
    writes,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs: 0, at: 0, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    ok() {
      harness.press('ok');
      harness.press('ok', 'up');
    },
    async open(path) {
      sync(() => void shell.context.navigation.navigate(path));
      await settle();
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
    heading: () =>
      host.querySelector('section[aria-label]')?.getAttribute('aria-label') ??
      host.querySelector('h1')?.textContent ??
      undefined,
    wall: () => shell.context.stage?.parts.wall.get(),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    text: () => host.textContent ?? '',
    stop() {
      document.removeEventListener('focusin', follow);
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(harness);
  return harness;
}

/** The control the label names (`for`). */
function labelled(h: FormHarness, label: string): HTMLElement | null {
  const found = [...h.host.querySelectorAll('label')].find((l) => l.textContent === label);
  return found === undefined ? null : document.getElementById(found.htmlFor);
}

/** The field labelled `label`. */
export function field(h: FormHarness, label: string): HTMLInputElement {
  const input = labelled(h, label);
  if (!(input instanceof HTMLInputElement)) throw new Error(`no input "${label}"`);
  return input;
}

/** Types into the field labelled `label`, as the browser does. */
export function type(h: FormHarness, label: string, value: string): void {
  const input = field(h, label);
  sync(() => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The field labelled `label` loses the focus. */
export function blur(h: FormHarness, label: string): void {
  sync(() => field(h, label).dispatchEvent(new Event('blur')));
}

/** The placeholder server. */
export const SERVER = 'http://provider.example:8080';

/** The fields' labels and the main button. */
type Labels = Readonly<Record<'server' | 'username' | 'password' | 'submit', string>>;

/** As the French catalogue words them. */
export const FR_LABELS: Labels = {
  server: 'Adresse du serveur',
  username: 'Identifiant',
  password: 'Mot de passe',
  submit: 'Vérifier le compte',
};

/** As the English catalogue words them. */
const EN_LABELS: Labels = {
  server: 'Server address',
  username: 'Username',
  password: 'Password',
  submit: 'Check account',
};

/** Fills the three fields and presses Check account. */
export async function fillAndSubmit(h: FormHarness, labels: Labels = EN_LABELS): Promise<void> {
  type(h, labels.server, SERVER);
  type(h, labels.username, 'USER');
  type(h, labels.password, 'PASS');
  sync(() => h.button(labels.submit).click());
  await settle();
}

/** The check card's main button, as the English catalogue words it (US-04). */
export const SAVE_ACCOUNT = 'Save account';

/** Fills the form, checks the account, and presses Save account on the card (US-04). */
export async function logIn(h: FormHarness): Promise<void> {
  await fillAndSubmit(h);
  sync(() => h.button(SAVE_ACCOUNT).click());
  await settle();
}
