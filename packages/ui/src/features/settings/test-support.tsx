// Test support for Settings' component tests (UI-08): the real shell, focus engine, kit and UI
// mode (US-15), with Settings on top of a stand-in Home (Back from a top-level section goes there),
// a stand-in Accounts manager behind Accounts, and fakes for the Settings record, `/version.json`,
// the build's licence list (US-54), the adult switch (US-49), When a stream fails (US-66), Data
// and privacy's actions (US-53) and the export and import service (US-41). Imported by tests only:
// happy-dom's (settings.test.tsx and the others) and a real Chromium's
// (settings-layout.browser.test.tsx, which leaves out `width`).
import { type BackupService, type ImportReport, type OtherSourcesMode } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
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
import { createI18n } from '../../i18n/create-i18n.ts';
import type { LanguageChoice } from '../../i18n/locale.ts';
import { pseudoCatalogue } from '../../i18n/pseudo.ts';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type {
  AppServices,
  FeatureModule,
  HeaderOptions,
  ScreenModule,
  UiModeChoice,
} from '../../shell/types.ts';
import { createUiMode, type UiModeHandle } from '../../shell/ui-mode.ts';
import { account, fakeAccounts, type FakeAccounts } from '../accounts/test-support.tsx';
import { settingsFeature } from './index.ts';
import type {
  SettingsAdult,
  SettingsAutoplay,
  SettingsData,
  SettingsLiveTogether,
  SettingsOtherSources,
  SettingsStart,
  StartScreen,
  SettingsSalon,
  SettingsPages,
} from './types.ts';

export { settle };

// Settings' chunk, loaded before the tests of every file that imports this support. The first test
// used to load it cold, longer than settle() waited under a full coverage run (CHORE-FLAKE-8, -9).
// The French words too: the language is chosen here, and the test's 1 s to see it ran out while they
// loaded cold (CHORE-FLAKE-17).
warmUp(
  () => import('./settings-screen.tsx'),
  () => import('../../i18n/fr.ts'),
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

/** A page with a heading: Home, the login, a page another item builds. */
function page(title: string): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

/** Stand-ins for the screens Settings leads to. */
const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: '/home', topLevel: true, load: () => Promise.resolve(page('Home')) },
    { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Login')) },
    { pattern: '/accounts', load: () => Promise.resolve(page('Accounts manager')) },
  ],
};

/** The adult switch as the LibraryService gives it (US-49), with what each call asked. */
export interface FakeAdult extends SettingsAdult {
  readonly calls: Mock<(on: boolean) => void>;
  /** The next writes fail: the old value comes back and the call rejects, as CORE-18b's does. */
  failing: boolean;
}

/** The switch, off as a new provider host has it (US-49 AC2); it applies at once. */
export function fakeAdult(on = false): FakeAdult {
  const showAdult = writable(on);
  const calls = vi.fn<(on: boolean) => void>();
  const fake: FakeAdult = {
    showAdult,
    calls,
    failing: false,
    setShowAdult(next) {
      calls(next);
      const before = showAdult.get();
      showAdult.set(next);
      if (!fake.failing) return Promise.resolve();
      showAdult.set(before);
      return Promise.reject(new Error('the library refused the write'));
    },
  };
  return fake;
}

/** When Salon opens as the root gives it (PERS-05): Home, and what each call asked. */
export function fakeStart(failing = false) {
  const value = writable<StartScreen>('home');
  const calls = vi.fn<(next: StartScreen) => void>();
  return {
    value,
    calls,
    set(next: StartScreen): Promise<void> {
      calls(next);
      if (failing) return Promise.reject(new Error('the device refused the write'));
      value.set(next);
      return Promise.resolve();
    },
  };
}

/** Autoplay next episode as the root gives it (US-35), with what each call asked. */
export interface FakeAutoplay extends SettingsAutoplay {
  readonly calls: Mock<(on: boolean) => void>;
  /** The next writes fail: the old value comes back and the call rejects. */
  failing: boolean;
}

/** The switch, on as a new device has it (US-35 AC2); it applies at once. */
export function fakeAutoplay(initial = true): FakeAutoplay {
  const on = writable(initial);
  const calls = vi.fn<(on: boolean) => void>();
  const fake: FakeAutoplay = {
    on,
    calls,
    failing: false,
    set(next) {
      calls(next);
      const before = on.get();
      on.set(next);
      if (!fake.failing) return Promise.resolve();
      on.set(before);
      return Promise.reject(new Error('the device refused the write'));
    },
  };
  return fake;
}

/** When a stream fails as the root gives it (US-66): the policy's setting, the saved accounts. */
export interface FakeOtherSources extends SettingsOtherSources {
  readonly accounts: FakeAccounts;
  readonly calls: Mock<(mode: OtherSourcesMode) => void>;
  /** The next writes fail: the old choice comes back and the call rejects, as PLY-28's does. */
  failing: boolean;
}

/**
 * Ask me, the middle row, and two saved accounts by default ("Trial Monday" in use, then
 * "Backup": made-up nicknames); a choice applies at once, as `OtherSources.setMode` does.
 */
export function fakeOtherSources(
  accounts: FakeAccounts = fakeAccounts([
    account(1, { nickname: 'Trial Monday', isActive: true }),
    account(2, { nickname: 'Backup' }),
  ]),
  mode: OtherSourcesMode = 'ask',
): FakeOtherSources {
  const store = writable<OtherSourcesMode>(mode);
  const calls = vi.fn<(mode: OtherSourcesMode) => void>();
  const fake: FakeOtherSources = {
    accounts,
    calls,
    failing: false,
    setting: {
      mode: store,
      setMode(next) {
        calls(next);
        const before = store.get();
        store.set(next);
        if (!fake.failing) return Promise.resolve();
        store.set(before);
        return Promise.reject(new Error('the library refused the write'));
      },
    },
  };
  return fake;
}

/** Data and privacy's actions as the root gives them (US-53), each one recorded. */
export interface FakeLiveTogether extends SettingsLiveTogether {
  readonly accounts: FakeAccounts;
  readonly on: WritableStore<boolean>;
  readonly view: { readonly view: WritableStore<'all' | 'one'> };
  readonly calls: Mock<(on: boolean) => void>;
  /** The next writes fail: the old value comes back and the call rejects, as CORE-19d's does. */
  failing: boolean;
}

/**
 * Live TV from every account (US-67): on, as a new device has it, under All accounts, with two
 * saved accounts by default (made-up nicknames); a change applies at once.
 */
export function fakeLiveTogether(
  accounts: FakeAccounts = fakeAccounts([
    account(1, { nickname: 'Trial Monday', isActive: true }),
    account(2, { nickname: 'Backup' }),
  ]),
): FakeLiveTogether {
  const on = writable(true);
  const calls = vi.fn<(on: boolean) => void>();
  const fake: FakeLiveTogether = {
    accounts,
    on,
    view: { view: writable<'all' | 'one'>('all') },
    calls,
    failing: false,
    setting: {
      setting: on,
      setSetting(next) {
        calls(next);
        const before = on.get();
        on.set(next);
        if (!fake.failing) return Promise.resolve();
        on.set(before);
        return Promise.reject(new Error('the library refused the write'));
      },
    },
  };
  return fake;
}

export interface FakeData extends SettingsData {
  readonly accounts: FakeAccounts;
  readonly clearCache: Mock<() => Promise<AppError | null>>;
  readonly clearProgress: Mock<() => Promise<AppError | null>>;
  readonly progressOfAll: WritableStore<boolean>;
  readonly reset: Mock<() => Promise<AppError | null>>;
  readonly reload: Mock<() => void>;
}

/**
 * Each action done at once. By default two saved accounts, the first in use ("Trial Monday", a
 * made-up nickname); Remove all accounts empties the list, as the root's does.
 */
export function fakeData(
  accounts: FakeAccounts = fakeAccounts([
    account(1, { nickname: 'Trial Monday', isActive: true }),
    account(2, { nickname: 'Backup' }),
  ]),
): FakeData {
  const done = (): Promise<AppError | null> => Promise.resolve(null);
  return {
    accounts,
    welcome: '/welcome',
    clearCache: vi.fn(done),
    clearProgress: vi.fn(done),
    progressOfAll: writable(false),
    reset: vi.fn(done),
    reload: vi.fn(),
  };
}

/** Export and Import library as the root gives them (US-41), with what each call asked. */
export interface FakeBackup extends BackupService {
  readonly exportFile: Mock<BackupService['exportFile']>;
  readonly importFile: Mock<BackupService['importFile']>;
}

/** What an import says of a file with nothing new in it; `over` for what a test changes. */
export const importReport = (over: Partial<ImportReport> = {}): ImportReport => ({
  favourites: 0,
  progress: { added: 0, updated: 0, watched: 0 },
  choices: 0,
  settings: [],
  accounts: { added: [], same: 0, otherPassword: [], opened: null, openError: null },
  waiting: { servers: 0, favourites: 0, progress: 0 },
  clocksApart: false,
  ...over,
});

/**
 * Both done at once: a file of 12 favourites and 5 titles, with one account when it is asked for;
 * and an import that adds 12 favourites and 5 resume points.
 */
export function fakeBackup(): FakeBackup {
  return {
    exportFile: vi.fn<BackupService['exportFile']>((o) =>
      Promise.resolve({
        text: '{"format":"salon-export"}',
        bytes: 25,
        favourites: 12,
        progress: 5,
        accounts: o?.accounts === true ? 1 : 0,
        leftOut: { favourites: 0, progress: 0, pictures: 0 },
      }),
    ),
    importFile: vi.fn<BackupService['importFile']>(() =>
      Promise.resolve({
        kind: 'imported',
        report: importReport({
          favourites: 12,
          progress: { added: 5, updated: 0, watched: 0 },
        }),
      }),
    ),
  };
}

/** A page another item builds behind a row (US-44a, US-63b, US-52a). */
export const stubPage = (title: string): (() => Promise<ScreenModule>) =>
  vi.fn(() => Promise.resolve(page(title)));

/** `/version.json` as the build writes it (tools/version-json.ts). Placeholders only. */
export const VERSION_BODY = {
  version: '0.1.0',
  buildId: '20261211-1405-abc1234',
  builtAt: '2026-12-11T14:05:00.000Z',
  mode: 'production',
};

/** The build's licence list as tools/licences.ts writes it (US-54). Made-up packages only. */
export const LICENCES_BODY = {
  packages: [
    {
      name: 'alpha-lib',
      version: '1.2.3',
      license: 'MIT',
      copyright: ['Copyright (c) 2020 A. Author'],
    },
    {
      name: 'beta-player',
      version: '4.5.6',
      license: 'Apache-2.0',
      copyright: ['Copyright (c) 2017 Some Company', 'Copyright (c) 2013 Other Company'],
    },
    { name: 'gamma-store', version: '7.8.9', license: 'ISC', copyright: [] },
  ],
};

/** happy-dom's own controls on its window: `setViewport` resizes it and fires `resize`. */
interface HappyDomWindow {
  readonly happyDOM?: { setViewport(viewport: { readonly width: number }): void };
}

/** happy-dom's default window width, which every test starts from. */
const DEFAULT_WIDTH = 1024;
/** A phone held upright, one page at a time (05 §3.5). */
const PHONE_WIDTH = 412;

const inHappyDom = (): boolean => (window as unknown as HappyDomWindow).happyDOM !== undefined;

/** Resizes the window (its media queries follow), as a phone or a narrow laptop window has it. */
function setWindowWidth(width: number): void {
  const { happyDOM } = window as unknown as HappyDomWindow;
  if (happyDOM === undefined) throw new Error('setWindowWidth: happy-dom only');
  happyDOM.setViewport({ width });
}

export interface SettingsOptions {
  /** What the device gives (US-15 `detectUiMode`). Default desktop. */
  readonly uiMode?: UiMode;
  /** The window's width in CSS px. Default happy-dom's 1024, and a phone's 412 by touch. */
  readonly width?: number;
  /** The `?ui=` this tab keeps (US-15). */
  readonly session?: UiMode;
  /** The library holds the Settings records (default); false: it didn't open, nothing is stored. */
  readonly library?: boolean;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** Every message 35 % longer (US-61 AC1), as `?lang=pseudo` has it. */
  readonly pseudo?: boolean;
  /** The Accounts manager's route (US-06); null: no Accounts section. Default `/accounts`. */
  readonly accounts?: string | null;
  /** Show adult categories (US-49); absent: no switch. */
  readonly adult?: SettingsAdult;
  /** When Salon opens (PERS-05); absent: no row. */
  readonly start?: SettingsStart;
  /** Autoplay next episode (US-35); absent: no switch. */
  readonly autoplay?: SettingsAutoplay;
  /** When a stream fails (US-66); absent: no group. */
  readonly otherSources?: SettingsOtherSources;
  /** Live TV from every account (US-67); absent: no switch. */
  readonly liveTogether?: SettingsLiveTogether;
  /** What is hidden of Salon's categories (US-72); absent: no row. */
  readonly salon?: () => Promise<SettingsSalon | null>;
  readonly version?: () => Promise<unknown>;
  /** The build's licence list (US-54); absent: no Open-source licences row. */
  readonly licences?: () => Promise<unknown>;
  /** `/api/v1/health`'s body (CMP-06); absent: no companion's client, as in a test's shell. */
  readonly health?: () => Promise<unknown>;
  readonly pages?: SettingsPages;
  /** The home server's address for its row (AND-03), with `pages.server`. */
  readonly serverAddress?: () => string | null;
  /** Data and privacy's actions (US-53); absent: no such section. */
  readonly data?: SettingsData;
  /** How the root's part with them loads (CHORE-SIZE-17). Default: at once, with `data`. */
  readonly loadData?: () => Promise<SettingsData>;
  /** Where the app starts; Settings opens on top of it. Default `/home`. */
  readonly open?: string;
  /** The app services (the Content languages row's summary reads two, US-63b). Default none. */
  readonly services?: AppServices;
  /** The header above Settings (UI-07), as the root has it; absent: none, a test's shell. */
  readonly header?: HeaderOptions;
  /** The app's clock (an exported file's date, its address's end, US-41). Default: stopped at 0. */
  readonly clock?: Clock;
}

export interface SettingsHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly i18n: I18n;
  readonly host: HTMLElement;
  readonly version: Mock<() => Promise<unknown>>;
  /** The UI mode (US-15's own), and what stores its Settings choice. */
  readonly ui: UiModeHandle;
  readonly save: Mock<(choice: UiModeChoice) => Promise<void>>;
  /** What stores the interface language's Settings choice (UI-09). */
  readonly saveLanguage: Mock<(choice: LanguageChoice) => Promise<void>>;
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  open(path: string): Promise<void>;
  button(text: string): HTMLButtonElement;
  /** The page's title; under a wall (TV, laptop) what the wall names. */
  heading(): string | undefined;
  /** What the wall says of what is in hand: its line under the title. */
  wall(): string | undefined;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The DOM's focused element. */
  active(): Element | null;
  /** The toasts' texts. */
  toasts(): string[];
  /** Resizes the window and flushes the renders that follow. */
  resize(width: number): void;
  stop(): void;
}

const running: SettingsHarness[] = [];

/** Unmounts every harness the test started: `afterEach(stopSettings)`. */
export function stopSettings(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
  if (inHappyDom()) setWindowWidth(DEFAULT_WIDTH);
}

/** The shell with Settings, the root's way, open on `/settings` above Home. */
export async function startSettings(options: SettingsOptions = {}): Promise<SettingsHarness> {
  // A real Chromium (settings-layout.browser.test.tsx) sizes its viewport itself.
  const width = options.width ?? (options.uiMode === 'touch' ? PHONE_WIDTH : undefined);
  if (width !== undefined && inHappyDom()) setWindowWidth(width);
  const { data, loadData = data && (() => Promise.resolve(data)) } = options;
  const i18n = await createI18n({
    deviceLanguage: options.locale ?? 'en-GB',
    ...(options.pseudo === true ? { pseudo: pseudoCatalogue } : {}),
  });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({
    detected: options.uiMode ?? 'desktop',
    ...(options.session === undefined ? {} : { session: options.session }),
  });
  const save = vi.fn<(choice: UiModeChoice) => Promise<void>>(() => Promise.resolve());
  const saveLanguage = vi.fn<(choice: LanguageChoice) => Promise<void>>(() => Promise.resolve());
  if (options.library !== false) {
    ui.connect('auto', save);
    await i18n.connect('auto', saveLanguage);
  }
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const version = vi.fn(options.version ?? (() => Promise.resolve<unknown>(VERSION_BODY)));
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock: options.clock ?? { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [
      STAND_INS,
      settingsFeature({
        version,
        ...(options.accounts === null ? {} : { accounts: options.accounts ?? '/accounts' }),
        ...(options.adult === undefined ? {} : { adult: options.adult }),
        ...(options.start === undefined ? {} : { start: options.start }),
        ...(options.autoplay === undefined ? {} : { autoplay: options.autoplay }),
        ...(options.otherSources === undefined ? {} : { otherSources: options.otherSources }),
        ...(options.liveTogether === undefined ? {} : { liveTogether: options.liveTogether }),
        ...(options.salon === undefined ? {} : { salon: options.salon }),
        ...(options.licences === undefined ? {} : { licences: options.licences }),
        ...(options.health === undefined ? {} : { health: options.health }),
        ...(options.pages === undefined ? {} : { pages: options.pages }),
        ...(options.serverAddress === undefined ? {} : { serverAddress: options.serverAddress }),
        ...(loadData === undefined ? {} : { data: loadData }),
      }),
    ],
    root: '/home',
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...(options.services === undefined ? {} : { services: options.services }),
    ...(options.header === undefined ? {} : { header: options.header }),
  });
  sync(() => shell.mount(host));
  await settle();
  const wallNow = () => shell.context.stage?.parts.wall.get();
  const harness: SettingsHarness = {
    shell,
    engine,
    i18n,
    host,
    version,
    ui,
    save,
    saveLanguage,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs: 0, at: 0, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    async open(path) {
      sync(() => void shell.context.navigation.navigate(path));
      await settle();
    },
    button(text) {
      const found = [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.includes(text) === true || b.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    heading: () => host.querySelector('h1')?.textContent ?? wallNow()?.title,
    wall: () => wallNow()?.sentence,
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    active: () => document.activeElement,
    toasts: () =>
      [...document.querySelectorAll('[role="status"][aria-live="polite"] p')].map(
        (p) => p.textContent ?? '',
      ),
    resize(width) {
      sync(() => setWindowWidth(width));
    },
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(harness);
  await harness.open(options.open ?? '/settings');
  return harness;
}
