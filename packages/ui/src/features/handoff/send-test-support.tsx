// Test support for Send to TV (US-05b): the real shell, focus engine, kit and UI mode; stand-ins for
// Home, Welcome and Accounts; and fakes of what the root hands in: the saved accounts as CORE-11a
// lists them, the companion's answer, CORE-17's sender and the login form's tools. Placeholders
// only: `pro•••`-style hosts, made-up nicknames, USER and PASS. Imported by tests only.
import type { AccountDraft, AccountView, HandoffService } from '@salon/core/app';
import type { AccountId, AccountStatus } from '@salon/core/domain';
import { accountIdFromBytes } from '@salon/core/domain';
import {
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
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
import type { FeatureModule, ScreenModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import type { LoginFields, PasteReader } from '../onboarding/types.ts';
import { sendToTvFeature } from './index.ts';
import type { HandoffAvailability, HandoffSender, SendForm, SendToTvDeps } from './send-types.ts';

export { settle };

/** A promise the test settles. */
export function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

// The screen's chunk, before the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./send-screen.tsx'),
  () => import('../../shell/tv/tv-frame.tsx'),
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

/** 2026-12-10, noon UTC. */
export const NOW = Date.UTC(2026, 11, 10, 12);
export const DAY = 24 * 3_600_000;

export const idOf = (n: number): AccountId => accountIdFromBytes(new Uint8Array(16).fill(n));

const ACTIVE: AccountStatus = { state: 'active', checkedAt: NOW, expiresAt: null };

/** A saved account as CORE-11a lists it: active, no expiry, not in use, unless `over` says. */
export function view(n: number, over: Partial<AccountView> = {}): AccountView {
  return {
    id: idOf(n),
    sourceType: 'xtream',
    nickname: `Account ${String(n)}`,
    maskedHost: 'http://pro•••:8080',
    order: n,
    isActive: false,
    status: ACTIVE,
    countdown: { band: 'never', minutesLeft: null },
    checkError: null,
    checking: false,
    ...over,
  };
}

/** The draft the fake form makes: the placeholder credentials only. */
export const DRAFT: AccountDraft = {
  sourceType: 'xtream',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USER', password: 'PASS' },
};

/** CORE-17's sender, faked: every call recorded, "Sent" unless a test says otherwise. */
interface FakeSender extends HandoffSender {
  readonly send: Mock<HandoffService['send']>;
  readonly sendNew: Mock<HandoffService['sendNew']>;
}

export interface FakeSendDeps extends SendToTvDeps {
  readonly available: WritableStore<HandoffAvailability>;
  readonly accounts: WritableStore<readonly AccountView[]>;
  readonly sender: Mock<() => Promise<HandoffSender>>;
  readonly handoff: FakeSender;
  readonly form: {
    readonly draft: Mock<SendForm['draft']>;
    /** The reader `pasteReader` gives, at once unless a test says so. */
    readonly parsePaste: Mock<PasteReader>;
    readonly pasteReader: Mock<SendForm['pasteReader']>;
    readonly cleanServer: Mock<SendForm['cleanServer']>;
    readonly nickname: Mock<SendForm['nickname']>;
  };
}

/** What the root hands in, faked over `views`; the companion answered `available`. */
export function fakeSendDeps(
  views: readonly AccountView[],
  available: HandoffAvailability = 'yes',
): FakeSendDeps {
  const handoff: FakeSender = {
    send: vi.fn((_code: string, ids: readonly AccountId[]) =>
      Promise.resolve({ kind: 'sent' as const, count: ids.length }),
    ),
    sendNew: vi.fn(() =>
      Promise.resolve({ send: { kind: 'sent' as const, count: 1 }, saveError: null }),
    ),
  };
  const parsePaste = vi.fn<PasteReader>(() => null);
  return {
    available: writable(available),
    accounts: writable(views),
    sender: vi.fn(() => Promise.resolve<HandoffSender>(handoff)),
    handoff,
    form: {
      draft: vi.fn((fields: LoginFields) =>
        fields.server.startsWith('http')
          ? { ok: true as const, value: DRAFT }
          : { ok: false as const, error: [{ field: 'baseUrl', code: 'invalid' as const }] },
      ),
      parsePaste,
      pasteReader: vi.fn<SendForm['pasteReader']>(() => Promise.resolve(parsePaste)),
      cleanServer: vi.fn<SendForm['cleanServer']>((text: string) => ({
        ok: true,
        server: text.trim(),
        changes: [],
        https: false,
      })),
      nickname: vi.fn(() => 'pro••• 2026-12-10'),
    },
    manage: '/accounts',
    welcome: '/welcome',
  };
}

/** A clock whose timers run when `advance` passes them. */
export interface ManualClock extends Clock {
  advance(ms: number): void;
}

export function manualClock(): ManualClock {
  let now = NOW;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => now,
    monotonic: () => now - NOW,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((each) => each !== timer);
      };
    },
    advance(ms) {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      timers = timers.filter((timer) => timer.at > now);
      sync(() => due.forEach((timer) => timer.fn()));
    },
  };
}

/** happy-dom's own controls on its window: `setViewport` resizes it and fires `resize`. */
interface HappyDomWindow {
  readonly happyDOM?: { setViewport(viewport: { readonly width: number }): void };
}

const DEFAULT_WIDTH = 1024;
/** A test gave the window a width of its own. */
let resized = false;

function setWindowWidth(width: number): void {
  const { happyDOM } = window as unknown as HappyDomWindow;
  if (happyDOM === undefined) throw new Error('setWindowWidth: happy-dom only');
  happyDOM.setViewport({ width });
  resized = width !== DEFAULT_WIDTH;
}

/** A page with a heading: Home, Welcome, Accounts. */
function page(title: string): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: '/home', topLevel: true, load: () => Promise.resolve(page('Home')) },
    { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Welcome')) },
    { pattern: '/languages', load: () => Promise.resolve(page('Languages')) },
    { pattern: '/accounts', load: () => Promise.resolve(page('Accounts')) },
  ],
};

export interface SendOptions {
  /** Default desktop. */
  readonly uiMode?: UiMode;
  /** The window's width in CSS px. Default happy-dom's 1024. */
  readonly width?: number;
  readonly locale?: Words;
  /** The shell's root: Home (default) or Welcome, as the root picks with no saved account. */
  readonly root?: '/home' | '/welcome';
  /** Where the screen opens from: Accounts (default), or the address bar (the TV's QR code). */
  readonly from?: 'accounts' | 'address';
  /** The shell's clock (default: `NOW`, timers never firing). */
  readonly clock?: Clock;
}

export interface SendHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  /** One input event through the shell (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** The first button whose text holds `text`, or named `text`. */
  button(text: string): HTMLButtonElement;
  heading(): string | undefined;
  path(): string;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The code's real field. */
  codeInput(): HTMLInputElement;
  /** What the six boxes show. */
  boxes(): string;
  /** Text arriving in the code's field, as the browser sends it (typed, pasted, suggested). */
  typeCode(text: string): void;
  /**
   * Enter in the focused field, as the browser and the root deliver it: the keydown on the field
   * itself, then the same key through the shell as the engine's `ok`.
   */
  enter(): void;
  /** The tick rows (`role="checkbox"`), All first. */
  ticks(): HTMLElement[];
  /** The tick row whose text holds `text`. */
  tick(text: string): HTMLElement;
  /** The main button (Send, Check and send). */
  sendButton(): HTMLButtonElement;
  /** Why the main button waits (its hint line); null: it sends. */
  reason(): string | null;
  /** The field labelled `label`. */
  field(label: string): HTMLInputElement;
  /** Types into the field labelled `label`, as the browser does. */
  type(label: string, value: string): void;
  /** The alerts' texts. */
  alerts(): string[];
  stop(): void;
}

const running: SendHarness[] = [];

/** Unmounts every harness the test started: `afterEach(stopSend)`. */
export function stopSend(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
  if (resized) setWindowWidth(DEFAULT_WIDTH);
}

/** The shell with Send to TV, the root's way, open on `path` (default `/send`). */
export async function startSend(
  deps: FakeSendDeps,
  path = '/send',
  options: SendOptions = {},
): Promise<SendHarness> {
  if (options.width !== undefined) setWindowWidth(options.width);
  const i18n = await i18nIn(options.locale);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const host = document.createElement('div');
  document.body.append(host);
  const fromAddress = options.from === 'address';
  const shell = createShell({
    env: { staging: false },
    clock: options.clock ?? { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [STAND_INS, sendToTvFeature(deps)],
    root: options.root ?? '/home',
    header: { account: { active: writable(null) } },
    address: { read: () => (fromAddress ? `#${path}` : ''), write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  sync(() => shell.mount(host));
  await settle();
  if (!fromAddress) {
    sync(() => void shell.context.navigation.navigate('/accounts'));
    await settle();
    sync(() => void shell.context.navigation.navigate(path));
    await settle();
  }
  const labelled = (label: string): HTMLElement | null => {
    const found = [...host.querySelectorAll('label')].find((l) => l.textContent === label);
    return found === undefined ? null : document.getElementById(found.htmlFor);
  };
  const harness: SendHarness = {
    shell,
    engine,
    host,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs: 0, at: 0, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    button(text) {
      const found = [...host.querySelectorAll('button')].find(
        (b) => b.textContent?.includes(text) === true || b.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    heading: () => host.querySelector('h1')?.textContent ?? undefined,
    path: () => shell.context.navigation.path.get(),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    codeInput() {
      const input = host.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]');
      if (input === null) throw new Error('no code field');
      return input;
    },
    boxes() {
      const input = harness.codeInput();
      return [...(input.parentElement?.querySelectorAll('span[aria-hidden="true"]') ?? [])]
        .map((box) => box.textContent ?? '')
        .join('');
    },
    typeCode(text) {
      const input = harness.codeInput();
      sync(() => {
        input.focus();
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    enter() {
      const target = document.activeElement ?? document.body;
      sync(() => {
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      });
      harness.press('ok');
      harness.press('ok', 'up');
    },
    ticks: () => [...host.querySelectorAll<HTMLElement>('[role="checkbox"]')],
    tick(text) {
      const found = harness.ticks().find((row) => row.textContent?.includes(text) === true);
      if (found === undefined) throw new Error(`no "${text}" row`);
      return found;
    },
    sendButton() {
      const found = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.getAttribute('data-focus-id')?.endsWith('/send') === true,
      );
      return found ?? harness.button('Send');
    },
    reason() {
      const ids = harness.sendButton().getAttribute('aria-describedby');
      if (ids === null) return null;
      const hint = document.getElementById(ids.split(' ')[0] ?? '');
      return hint?.textContent ?? null;
    },
    field(label) {
      const input = labelled(label);
      if (!(input instanceof HTMLInputElement)) throw new Error(`no input "${label}"`);
      return input;
    },
    type(label, value) {
      const input = harness.field(label);
      sync(() => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    alerts: () =>
      [...host.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? ''),
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(harness);
  return harness;
}
