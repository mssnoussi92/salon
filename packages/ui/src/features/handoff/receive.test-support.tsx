// Test support for Receive from my phone (US-05a): the real shell, focus engine, kit and UI mode
// (US-15); S04 on top of stand-ins for Home, Welcome, the account form and Accounts; and a fake of
// CORE-17's HandoffReceiver whose state a test sets, and whose ticks change its rows as the real
// one's do. Placeholders only: `pro•••`-style hosts, made-up nicknames, no credential anywhere.
// Imported by tests only.
import type {
  ContentLanguageService,
  HandoffReceiver,
  KeepOutcome,
  ReceivedAccount,
  ReceivedCounts,
  ReceiveState,
} from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { accountIdFromBytes } from '@salon/core/domain';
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
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { i18nIn, type Words } from '../../shell/layout.test-support.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule, ScreenModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { RECEIVE_FROM_FORM, RECEIVE_PATH, receiveFeature, type ReceiveDeps } from './receive.ts';

export { settle };

// The screen's chunk and lean-qr's, before the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./receive-screen.tsx'),
  () => import('lean-qr/nano'),
  () => import('../../shell/tv/tv-frame.tsx'),
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

/** 2026-12-10, noon UTC. */
export const NOW = Date.UTC(2026, 11, 10, 12);

export const idOf = (n: number) => accountIdFromBytes(new Uint8Array(16).fill(n));

const ACTIVE: AccountStatus = { state: 'active', checkedAt: NOW, expiresAt: null };

/** A received row as CORE-17 gives it: Active, new, ticked, unless `over` says. */
export function row(n: number, over: Partial<ReceivedAccount> = {}): ReceivedAccount {
  return {
    key: `k${String(n)}`,
    nickname: `Phone ${String(n)}`,
    maskedHost: 'http://pro•••:8080',
    result: 'active',
    status: ACTIVE,
    countdown: { band: 'never', minutesLeft: null },
    error: null,
    updates: null,
    canKeep: true,
    ticked: true,
    offer: null,
    kept: false,
    saveError: null,
    ...over,
  };
}

/** What CORE-17 counts over the rows (receive.ts `countsOf`). */
export function countsOf(rows: readonly ReceivedAccount[]): ReceivedCounts {
  const count = (test: (r: ReceivedAccount) => boolean): number => rows.filter(test).length;
  return {
    total: rows.length,
    answered: count((r) => r.result !== 'checking'),
    ticked: count((r) => r.ticked),
    canKeep: count((r) => r.canKeep),
    waiting: rows.some((r) => r.ticked && r.result === 'checking'),
    noAnswer: count((r) => r.result === 'no-answer' && !r.kept),
  };
}

function received(
  rows: readonly ReceivedAccount[],
  saving = false,
  byItself = false,
): ReceiveState {
  return { phase: 'received', accounts: rows, counts: countsOf(rows), saving, byItself };
}

/** CORE-17's receiver, faked: a test sets its state; ticks change the rows as the real ones do. */
interface FakeReceiver extends HandoffReceiver {
  readonly state: WritableStore<ReceiveState>;
  readonly secondsLeft: WritableStore<number>;
  readonly newCode: Mock<() => void>;
  readonly retry: Mock<() => void>;
  readonly tick: Mock<(key: string, on: boolean) => void>;
  readonly tickAll: Mock<(on: boolean) => void>;
  readonly tickOffer: Mock<(key: string, on: boolean) => void>;
  readonly checkAgain: Mock<() => void>;
  readonly keep: Mock<() => Promise<KeepOutcome | null>>;
  readonly keepByItself: Mock<() => Promise<KeepOutcome | null>>;
  readonly waitForKeep: Mock<() => void>;
  readonly dispose: Mock<() => void>;
  /** The rows, for a test to change one. */
  rows(): readonly ReceivedAccount[];
  /** Sets the received rows. */
  receive(rows: readonly ReceivedAccount[]): void;
  /** The same on a TV without any account: `byItself` while none needs a decision. */
  receiveFirst(rows: readonly ReceivedAccount[]): void;
}

/** "3 accounts saved": what Keep did, by default one new account kept and none in use. */
export function outcome(over: Partial<KeepOutcome> = {}): KeepOutcome {
  return {
    saved: 1,
    updated: 0,
    replaced: 0,
    failed: 0,
    first: idOf(1),
    opened: null,
    openError: null,
    ...over,
  };
}

function fakeReceiver(code = '482913'): FakeReceiver {
  const state = writable<ReceiveState>({ phase: 'waiting', code });
  const rows = (): readonly ReceivedAccount[] => {
    const now = state.get();
    return now.phase === 'received' ? now.accounts : [];
  };
  const change = (
    test: (r: ReceivedAccount) => boolean,
    to: (r: ReceivedAccount) => ReceivedAccount,
  ) => {
    const now = state.get();
    if (now.phase !== 'received') return;
    state.set(
      received(
        now.accounts.map((r) => (r.canKeep && test(r) ? to(r) : r)),
        now.saving,
      ),
    );
  };
  return {
    state,
    secondsLeft: writable(581),
    newCode: vi.fn(() => state.set({ phase: 'waiting', code: '135790' })),
    retry: vi.fn(() => state.set({ phase: 'waiting', code })),
    tick: vi.fn((key: string, on: boolean) =>
      change(
        (r) => r.key === key,
        (r) => ({
          ...r,
          ticked: on,
          offer: r.offer === null || on ? r.offer : { ...r.offer, ticked: false },
        }),
      ),
    ),
    tickAll: vi.fn((on: boolean) =>
      change(
        () => true,
        (r) => ({ ...r, ticked: on }),
      ),
    ),
    tickOffer: vi.fn((key: string, on: boolean) =>
      change(
        (r) => r.key === key && r.offer !== null,
        (r) => ({
          ...r,
          ticked: r.ticked || on,
          offer: r.offer === null ? null : { ...r.offer, ticked: on },
        }),
      ),
    ),
    checkAgain: vi.fn(() => undefined),
    keep: vi.fn(() => Promise.resolve<KeepOutcome | null>(outcome())),
    keepByItself: vi.fn(() => {
      const kept = rows().map((r) => ({ ...r, kept: true, canKeep: false, ticked: false }));
      state.set(received(kept));
      return Promise.resolve<KeepOutcome | null>(outcome({ saved: kept.length, opened: idOf(1) }));
    }),
    waitForKeep: vi.fn(() => state.set(received(rows()))),
    dispose: vi.fn(() => undefined),
    rows,
    receive: (next) => state.set(received(next)),
    receiveFirst: (next) =>
      state.set(
        received(
          next,
          false,
          next.every((r) => r.result === 'checking' || r.result === 'active'),
        ),
      ),
  };
}

/** A page with a heading: Home, Welcome, the account form, Accounts. */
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
    { pattern: '/add', load: () => Promise.resolve(page('Add an account')) },
    { pattern: '/accounts', load: () => Promise.resolve(page('Accounts')) },
    { pattern: '/languages', load: () => Promise.resolve(page('Languages')) },
  ],
};

export interface ReceiveOptions {
  /** Default TV (US-05 AC1: the TV's screen). */
  readonly uiMode?: UiMode;
  readonly locale?: Words;
  /** The screens under S04, bottom first (default Home): `/welcome`, `/add`, `/accounts`. */
  readonly from?: readonly string[];
  /** Opened from the account form (`?from=form`). */
  readonly fromForm?: boolean;
  /** The receiver the root makes; a function to make it fail. Default a fake, as given back. */
  readonly receive?: () => Promise<HandoffReceiver>;
  /** `appOrigins.tailnet`. Default the placeholder tailnet origin. */
  readonly tailnet?: string | null;
  readonly available?: ReadableStore<boolean>;
  /** The server in use has no content-language choice yet: Keep opens the language step. */
  readonly languages?: ContentLanguageService;
}

export interface ReceiveHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly receiver: FakeReceiver;
  readonly deps: ReceiveDeps;
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** The first button whose text holds `text`, or named `text`. */
  button(text: string, within?: ParentNode): HTMLButtonElement;
  /** Every button whose text holds `text`. */
  buttons(text: string): HTMLButtonElement[];
  heading(): string | undefined;
  text(): string;
  path(): string;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  dialog(): HTMLElement | null;
  /** The check boxes of the list: All, the rows and the offers, top to bottom. */
  boxes(): HTMLButtonElement[];
  toasts(): string[];
  stop(): void;
}

const running: ReceiveHarness[] = [];

/** Unmounts every harness the test started: `afterEach(stopReceive)`. */
export function stopReceive(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
}

/** The tailnet origin's placeholder (no real tailnet name: AGENTS.md rule 2). */
export const TAILNET = 'http://salon.tailnet.example';

/** The shell with S04 open, the root's way, above `from` (default Home). */
export async function startReceive(options: ReceiveOptions = {}): Promise<ReceiveHarness> {
  const receiver = fakeReceiver();
  const deps: ReceiveDeps = {
    available: options.available ?? writable(true),
    tailnet: writable(options.tailnet === undefined ? TAILNET : options.tailnet),
    receive: options.receive ?? (() => Promise.resolve(receiver)),
    form: '/add',
    welcome: '/welcome',
    accounts: '/accounts',
  };
  const i18n = await i18nIn(options.locale);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.uiMode ?? 'tv' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const host = document.createElement('div');
  document.body.append(host);
  const from = options.from ?? ['/home'];
  const shell = createShell({
    env: { staging: false },
    clock: { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [STAND_INS, receiveFeature(deps)],
    root: from[0] ?? '/home',
    header: { account: { active: writable(null) } },
    address: { read: () => '', write: () => undefined },
    engine,
    ...(options.languages === undefined ? {} : { services: { languages: options.languages } }),
    focus: engineFocusKeeper(engine, document),
  });
  sync(() => shell.mount(host));
  await settle();
  for (const path of from.slice(1)) {
    sync(() => void shell.context.navigation.navigate(path));
    await settle();
  }
  sync(
    () =>
      void shell.context.navigation.navigate(
        options.fromForm === true ? RECEIVE_FROM_FORM : RECEIVE_PATH,
      ),
  );
  await settle();
  const harness: ReceiveHarness = {
    shell,
    engine,
    host,
    receiver,
    deps,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs: 0, at: 0, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    button(text, within = document) {
      const found = [...within.querySelectorAll('button')].find(
        (b) => b.textContent?.includes(text) === true || b.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    buttons: (text) =>
      [...document.querySelectorAll('button')].filter(
        (b) => b.textContent?.includes(text) === true,
      ),
    heading: () =>
      shell.context.stage?.parts.wall.get()?.title ??
      host.querySelector('h1')?.textContent ??
      undefined,
    text: () => host.textContent ?? '',
    path: () => shell.context.navigation.path.get(),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    dialog() {
      const all = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      return all.item(all.length - 1) ?? null;
    },
    boxes: () => [...host.querySelectorAll<HTMLButtonElement>('main button[role="checkbox"]')],
    toasts: () =>
      [...document.querySelectorAll('[role="status"][aria-live="polite"] p')].map(
        (p) => p.textContent ?? '',
      ),
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(harness);
  return harness;
}
