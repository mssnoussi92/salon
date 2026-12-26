// Test support for the Accounts manager's (US-06), the account switcher's (US-07) and an account's
// Status (US-50) tests: the real shell, focus engine, kit and UI mode (US-15); the manager (or a
// Status) on top of a stand-in Home, or the header and the switcher over a Home with a row;
// stand-ins for Welcome, Settings and the account form; and a fake of the root's saved accounts
// that keeps its list in a store, and of the accounts' view the chooser changes (US-69). Placeholders only: `pro•••`-style hosts, `US•••`, made-up
// nicknames. Imported by tests only.
import type { AccountId, AccountStatus, AppError } from '@salon/core/domain';
import { accountIdFromBytes, AppFailure, appError } from '@salon/core/domain';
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
import type { ComponentType } from 'preact';
import { act } from 'preact/test-utils';
import { vi, type Mock } from 'vitest';
import { Button } from '../../components/button.tsx';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell, type ShellOptions } from '../../shell/create-shell.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { i18nIn, type Words } from '../../shell/layout.test-support.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { CategoryChoices } from '../../shell/stage/types.ts';
import { useCategoryChoices } from '../../shell/stage/use-stage.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule, HeaderAccountView, ScreenModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import type { AccountKeeping } from '../onboarding/types.ts';
import {
  ACCOUNTS_PATH,
  accountsFeature,
  accountStatusPath,
  accountSwitcher,
  expiryLine,
  headerAccountsView,
} from './index.ts';
import { expiryLineOf } from './expiry-banner.tsx';
import type {
  AccountChange,
  AccountRemoval,
  AccountsDeps,
  ChooserView,
  ManagedAccount,
  SavedAccounts,
  SendToTvEntry,
} from './types.ts';

export { settle };

// The manager's and the switcher's chunks, before the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./accounts-screen.tsx'),
  () => import('./status-screen.tsx'),
  () => import('./switcher.tsx'),
  () => import('./expiry-sheet.tsx'),
  () => import('../../shell/update-sheet.tsx'),
  () => import('../../shell/tv/tv-frame.tsx'),
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

/** 2026-12-10, noon UTC: the fake clock's now. */
export const NOW = Date.UTC(2026, 11, 10, 12);
const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export const idOf = (n: number): AccountId => accountIdFromBytes(new Uint8Array(16).fill(n));

const ACTIVE: AccountStatus = { state: 'active', checkedAt: NOW, expiresAt: null };

/** A saved account as the root gives it: active, no expiry, not in use, unless `over` says. */
export function account(n: number, over: Partial<ManagedAccount> = {}): ManagedAccount {
  return {
    id: idOf(n),
    nickname: `Account ${String(n)}`,
    maskedHost: 'http://pro•••:8080',
    status: ACTIVE,
    countdown: { band: 'never', minutesLeft: null },
    isActive: false,
    checking: false,
    checkError: null,
    ...over,
  };
}

/** The root's saved accounts, faked: the list in a store, and every call recorded. */
export interface FakeAccounts extends SavedAccounts {
  readonly list: WritableStore<readonly ManagedAccount[]>;
  readonly previous: WritableStore<AccountId | null>;
  readonly refresh: Mock<(id: AccountId) => Promise<void>>;
  readonly maskedUser: Mock<(id: AccountId) => Promise<string | null>>;
  readonly activate: Mock<(id: AccountId) => Promise<AccountChange>>;
  readonly rename: Mock<(id: AccountId, nickname: string) => Promise<AccountChange>>;
  readonly remove: Mock<(id: AccountId) => Promise<AccountRemoval>>;
  readonly removeAll: Mock<() => Promise<AccountChange>>;
}

/**
 * As the root's do: a switch marks the account in use and keeps the one before as `previous`; a
 * rename renames (an empty name is refused); a deletion takes it out and, when it was in use, the
 * first one left is in use; Remove all accounts empties the list.
 */
export function fakeAccounts(
  initial: readonly ManagedAccount[],
  keeping: AccountKeeping = 'device',
  before: AccountId | null = null,
): FakeAccounts {
  const list = writable<readonly ManagedAccount[]>(initial);
  const previous = writable<AccountId | null>(before);
  const failed = (code: AppError['code'], op: AppError['op']) =>
    ({ kind: 'failed', error: appError(code, op) }) as const;
  return {
    list,
    previous,
    keeping,
    refresh: vi.fn(() => Promise.resolve()),
    // As the root gives it: masked (`US•••`), never the whole name.
    maskedUser: vi.fn(() => Promise.resolve<string | null>('US•••')),
    activate: vi.fn((id: AccountId) => {
      const was = list.get().find((each) => each.isActive)?.id;
      if (was !== undefined && was !== id) previous.set(was);
      list.set(list.get().map((each) => ({ ...each, isActive: each.id === id })));
      return Promise.resolve<AccountChange>({ kind: 'done' });
    }),
    rename: vi.fn((id: AccountId, nickname: string) => {
      if (nickname.trim() === '')
        return Promise.resolve<AccountChange>(failed('UNKNOWN', 'rename-account'));
      list.set(list.get().map((each) => (each.id === id ? { ...each, nickname } : each)));
      return Promise.resolve<AccountChange>({ kind: 'done' });
    }),
    remove: vi.fn((id: AccountId) => {
      const wasActive = list.get().find((each) => each.id === id)?.isActive === true;
      const left = list.get().filter((each) => each.id !== id);
      list.set(left.map((each, i) => (wasActive && i === 0 ? { ...each, isActive: true } : each)));
      return Promise.resolve<AccountRemoval>({ kind: 'removed', left: left.length });
    }),
    removeAll: vi.fn(() => {
      list.set([]);
      previous.set(null);
      return Promise.resolve<AccountChange>({ kind: 'done' });
    }),
  };
}

/** The accounts' view (CORE-19e's `AccountsView`), faked over the fake accounts. */
export interface FakeView extends ChooserView {
  readonly view: WritableStore<'all' | 'one'>;
  readonly expiry: WritableStore<ExpiryFacts>;
  readonly chooseAccount: Mock<(id: AccountId) => Promise<void>>;
  readonly chooseAll: Mock<() => Promise<void>>;
}

type ExpiryFacts = ReturnType<ChooserView['expiry']['get']>;

/**
 * As CORE-19e's: `chooseAccount` switches to an account not in use (its failure rejects, the view
 * kept), then the view shows it alone; every saved account takes part but the expired and disabled
 * ones; `together` with All accounts and two or more taking part.
 */
export function fakeView(accounts: FakeAccounts, initial: 'all' | 'one' = 'all'): FakeView {
  const view = writable(initial);
  const takingPart = derived([accounts.list], ([list]) =>
    list
      .filter(({ status, countdown }) => status.state === 'active' && countdown.band !== 'expired')
      .map(({ id }) => id),
  );
  return {
    view,
    takingPart,
    together: derived([view, takingPart], ([now, taking]) => now === 'all' && taking.length >= 2),
    expiry: writable<ExpiryFacts>({ chip: null, banners: [] }),
    chooseAccount: vi.fn(async (id: AccountId) => {
      if (accounts.list.get().find((each) => each.id === id)?.isActive !== true) {
        const change = await accounts.activate(id);
        if (change.kind === 'failed') throw new AppFailure(change.error);
      }
      view.set('one');
    }),
    chooseAll: vi.fn(() => {
      view.set('all');
      return Promise.resolve();
    }),
  };
}

/** A page with a heading: Home, Welcome, the account form. */
function page(title: string): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

/** Stand-ins for the screens the manager leads to. */
const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: '/home', topLevel: true, load: () => Promise.resolve(page('Home')) },
    { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Welcome')) },
    { pattern: '/add', load: () => Promise.resolve(page('Add your IPTV account')) },
    { pattern: '/replace/:id', load: () => Promise.resolve(page('Replace details')) },
    { pattern: '/send', load: () => Promise.resolve(page('Send to TV')) },
    { pattern: '/receive', load: () => Promise.resolve(page('Receive accounts')) },
  ],
};

/** happy-dom's own controls on its window: `setViewport` resizes it and fires `resize`. */
interface HappyDomWindow {
  readonly happyDOM?: { setViewport(viewport: { readonly width: number }): void };
}

const DEFAULT_WIDTH = 1024;

function setWindowWidth(width: number): void {
  const { happyDOM } = window as unknown as HappyDomWindow;
  if (happyDOM === undefined) throw new Error('setWindowWidth: happy-dom only');
  happyDOM.setViewport({ width });
}

export interface AccountsOptions {
  /** What the device gives (US-15). Default desktop. */
  readonly uiMode?: UiMode;
  /** The window's width in CSS px. Default happy-dom's 1024. */
  readonly width?: number;
  readonly locale?: Words;
  /** The shell's clock (default: `NOW`, its timers never firing). */
  readonly clock?: ShellOptions['clock'];
  /** The account switcher the root makes over the same deps (default: none). */
  readonly switcher?: boolean;
  /** Send to TV's entry (US-05b): the root's with the companion (default: none). */
  readonly send?: SendToTvEntry;
  /** Receive from my phone's store (US-05a): the companion offers the handoff. Default none. */
  readonly receive?: ReadableStore<boolean>;
}

export interface AccountsHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly i18n: I18n;
  readonly host: HTMLElement;
  readonly accounts: FakeAccounts;
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** The first button whose text holds `text`, or named `text`; inside `within` when given. */
  button(text: string, within?: ParentNode): HTMLButtonElement;
  heading(): string | undefined;
  path(): string;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The top dialog (a menu, Rename, Delete, an error). */
  dialog(): HTMLElement | null;
  /** The rows, top to bottom. */
  rows(): HTMLButtonElement[];
  /** The toasts' texts. */
  toasts(): string[];
  stop(): void;
}

const running: AccountsHarness[] = [];

/** Unmounts every harness the test started: `afterEach(stopAccounts)`. */
export function stopAccounts(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
  // A browser test sets its own window (`vitest/browser`).
  if ('happyDOM' in window) setWindowWidth(DEFAULT_WIDTH);
}

/** The deps the root hands to the manager and the switcher, over the fake accounts. */
const depsOf = (
  accounts: FakeAccounts,
  view?: ChooserView,
  entries: Pick<AccountsOptions, 'send' | 'receive'> = {},
): AccountsDeps => ({
  accounts,
  ...(view === undefined ? {} : { view }),
  ...(entries.send === undefined ? {} : { send: entries.send }),
  ...(entries.receive === undefined
    ? {}
    : { receive: { path: '/receive', available: entries.receive } }),
  add: '/add',
  replace: (id) => `/replace/${id}`,
  home: '/home',
  welcome: '/welcome',
});

/** The shell over the fake accounts, mounted; `rowsIn` holds the rows (the page or the dialog). */
async function mountShell(
  accounts: FakeAccounts,
  options: AccountsOptions,
  setup: {
    readonly features: readonly FeatureModule[];
    readonly extra?: Partial<ShellOptions>;
    readonly rowsIn: string;
  },
): Promise<AccountsHarness> {
  if (options.width !== undefined) setWindowWidth(options.width);
  const i18n = await i18nIn(options.locale);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock: options.clock ?? { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: setup.features,
    root: '/home',
    header: { account: { active: writable(null) } },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...setup.extra,
  });
  sync(() => shell.mount(host));
  await settle();
  const harness: AccountsHarness = {
    shell,
    engine,
    i18n,
    host,
    accounts,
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
    heading: () =>
      host.querySelector('main section[aria-label]')?.getAttribute('aria-label') ??
      host.querySelector('h1')?.textContent ??
      undefined,
    path: () => shell.context.navigation.path.get(),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    dialog() {
      const all = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      return all.item(all.length - 1) ?? null;
    },
    rows: () =>
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          `${setup.rowsIn} ul[role="list"] button, ${setup.rowsIn} [role="radio"]`,
        ),
      ]
        .map((row) => ({ row, at: Number(row.getAttribute('data-focus-index') ?? 0) }))
        .sort((a, b) => a.at - b.at)
        .map(({ row }) => row),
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

/** The shell with the manager, the root's way, open on `/accounts` above Home. */
export async function startAccounts(
  accounts: FakeAccounts,
  options: AccountsOptions = {},
): Promise<AccountsHarness> {
  const harness = await mountShell(accounts, options, {
    features: [STAND_INS, accountsFeature(depsOf(accounts, undefined, options))],
    rowsIn: 'main',
  });
  sync(() => void harness.shell.context.navigation.navigate(ACCOUNTS_PATH));
  await settle();
  return harness;
}

/** The shell with the manager, the root's way, open on an account's Status (`/accounts/:id`). */
export async function startStatus(
  accounts: FakeAccounts,
  id: AccountId,
  options: AccountsOptions = {},
): Promise<AccountsHarness> {
  const deps = depsOf(accounts);
  const harness = await mountShell(accounts, options, {
    features: [STAND_INS, accountsFeature(deps)],
    ...(options.switcher === true ? { extra: { switcher: accountSwitcher(deps) } } : {}),
    rowsIn: 'main',
  });
  sync(() => void harness.shell.context.navigation.navigate(accountStatusPath(id)));
  await settle();
  return harness;
}

/** A page with a heading and a row of buttons: Up from it reaches the header's tabs (05 §5.4). */
function pageWithRow(
  title: string,
  buttons: readonly string[],
  Line?: ComponentType,
): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => (
      <section>
        {Line !== undefined && <Line />}
        <h1>{title}</h1>
        <FocusZone id="row" layout="row">
          {buttons.map((label) => (
            <Button key={label} id={label.toLowerCase()} label={label} />
          ))}
        </FocusZone>
      </section>
    ),
  });
}

/** The screens around the switcher: Home, Movies and Settings as sections, Welcome, the form. */
const sections = (line?: ComponentType, choices?: () => CategoryChoices | null): FeatureModule => ({
  id: 'stand-ins',
  routes: [
    {
      pattern: '/home',
      topLevel: true,
      section: 'home',
      load: () => Promise.resolve(pageWithRow('Home', ['First', 'Second'], line)),
    },
    {
      pattern: '/movies',
      topLevel: true,
      section: 'movies',
      load: () =>
        Promise.resolve(
          pageWithRow('Movies', ['Film', 'Another'], () => {
            useCategoryChoices(choices?.() ?? null);
            return null;
          }),
        ),
    },
    {
      pattern: '/settings',
      topLevel: true,
      section: 'settings',
      load: () => Promise.resolve(page('Settings')),
    },
    { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Welcome')) },
    { pattern: '/add', load: () => Promise.resolve(page('Add your IPTV account')) },
    { pattern: '/replace/:id', load: () => Promise.resolve(page('Replace details')) },
    { pattern: '/receive', load: () => Promise.resolve(page('Receive accounts')) },
  ],
});

/** What the switcher's shell takes besides: the expiry line (US-09), "Update available". */
export interface SwitcherExtras {
  /** The root's expiry line over the same deps (`expiryLine`), which its Home draws. */
  readonly line?: boolean;
  /** What Movies gives the accounts' sheet (`useCategoryChoices`), read as it renders. */
  readonly choices?: () => CategoryChoices | null;
  readonly updates?: ShellOptions['updates'];
  /** The accounts' view (US-69): with two or more accounts, the switcher is the chooser. */
  readonly view?: ChooserView;
  /** FND-07's Staging badge. */
  readonly staging?: boolean;
}

export interface SwitcherHarness extends AccountsHarness {
  /** The header's account chip. */
  chip(): HTMLButtonElement;
  /** The switcher's action rows' labels: Add account, Manage accounts…, Settings. */
  actions(): string[];
}

/**
 * The shell with the header and the account switcher (US-07), the root's way, on Home: the chip
 * shows the account in use, and `accountSwitcher` is the one the root makes over the same deps;
 * with `extras`, the expiry line (US-09) and "Update available" at the top of Home.
 */
export async function startSwitcher(
  accounts: FakeAccounts,
  options: AccountsOptions = {},
  extras: SwitcherExtras = {},
): Promise<SwitcherHarness> {
  const deps = depsOf(accounts, extras.view, options);
  const active = derived([accounts.list], ([list]): HeaderAccountView | null => {
    const now = list.find((each) => each.isActive);
    if (now === undefined) return null;
    const { nickname, maskedHost, status, countdown, checking } = now;
    return { nickname, maskedHost, status, countdown, checking };
  });
  // As the root's Home does (this one is a stand-in).
  const line = extras.line === true ? expiryLine(deps).view(expiryLineOf) : undefined;
  const harness = await mountShell(accounts, options, {
    features: [sections(line, extras.choices), accountsFeature(deps)],
    extra: {
      header: { account: { active, several: headerAccountsView(deps) } },
      ...(extras.staging === true ? { env: { staging: true } } : {}),
      switcher: accountSwitcher(deps),
      ...(extras.updates === undefined ? {} : { updates: extras.updates }),
    },
    rowsIn: '[role="dialog"]',
  });
  return {
    ...harness,
    chip: () => {
      const chip = harness.host.querySelector<HTMLButtonElement>(
        'header button[aria-haspopup="dialog"]',
      );
      if (chip === null) throw new Error('no account chip');
      return chip;
    },
    actions: () =>
      [...document.querySelectorAll('[role="dialog"] button')]
        .filter(
          (button) =>
            button.closest('ul[role="list"]') === null && button.getAttribute('role') !== 'radio',
        )
        .map((button) => button.textContent ?? '')
        .filter((text) => text !== ''),
  };
}
