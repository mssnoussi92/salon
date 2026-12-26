// Test support for the language step's tests (US-63a): the real shell, focus engine, virtualiser
// and screen at `#/languages`, CORE-18b's ContentLanguageService over a library in memory, browse's
// stand-in CatalogueService (each test gives its answers), a stand-in Home, and a manual Clock
// (04 §6.2: tests never sleep). Placeholders only: the host is provider.example, the categories
// have made-up IDs and names. Imported by tests only.
import {
  createContentLanguageService,
  createLibraryLanguages,
  type AccountView,
  type ContentLanguageService,
  type ContentLanguageServiceDeps,
  type LibraryLanguagesDeps,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type CatalogueKind,
  type Category,
  type CategoryPref,
  type LangTag,
  type LibraryKey,
  type SourcePrefs,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type InputAction,
  type InputEvent,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { warmUp } from '../../shell/test-support.tsx';
import type { AccountPages, FeatureModule, ScreenModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { cached, fakeCatalogue, type FakeCatalogue } from '../browse/test-support.tsx';
import { manualClock, settle, type ManualClock } from '../player/test-support.tsx';
import {
  LANGUAGES_PATH,
  languagesFeature,
  languagesSettingsPage,
  type LanguageServers,
  type LoadLanguageServers,
} from './index.ts';

export { cached, fakeCatalogue, settle, type FakeCatalogue };

// The step's chunk (also Settings → Content languages), before the tests (CHORE-FLAKE-9).
warmUp(() => import('./languages-screen.tsx'));

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

const libraryAt = (host: string): LibraryKey =>
  libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 }));

export const LIBRARY: LibraryKey = libraryAt('provider.example');
/** Two other servers (US-68). */
export const SECOND: LibraryKey = libraryAt('second.example');
export const THIRD: LibraryKey = libraryAt('third.example');

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export function category(
  kind: CatalogueKind,
  id: string,
  name: string,
  langTags: readonly LangTag[] = [],
): Category {
  return { kind, id, name, order: Number(id), adult: false, langTags };
}

/**
 * The provider's lists as the classifier tagged them. With the four switches on: Live 3/4 (two of
 * yours, one not sure, one other), Movies 3/3, Series 1/2.
 */
export const LISTS: Readonly<Record<CatalogueKind, readonly Category[]>> = {
  live: [
    category('live', '101', 'FR | News', ['fr']),
    category('live', '102', 'Tunisia تونس', ['ar']),
    category('live', '103', 'Sports'),
    category('live', '104', 'DE | News', ['other']),
  ],
  movie: [
    category('movie', '201', 'FR | Films', ['fr']),
    category('movie', '202', 'Films [مترجم]', ['sub']),
    category('movie', '203', 'Kids'),
  ],
  series: [
    category('series', '301', 'EN | Series', ['en']),
    category('series', '302', 'IT | Drama', ['other']),
  ],
};

/** A catalogue answering `lists` at once (LISTS by default). */
export function listsCatalogue(
  lists: Readonly<Record<CatalogueKind, readonly Category[]>> = LISTS,
): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockImplementation((kind) => Promise.resolve(cached([...lists[kind]])));
  return catalogue;
}

type Library = NonNullable<ContentLanguageServiceDeps['library']>;

/** `salon-library`'s four calls the service makes, over records in memory; of LIBRARY by default. */
export interface MemoryLibrary extends Library {
  /** The stored overrides, tombstones left out, by `<kind>:<categoryId>`. */
  overrides(libraryKey?: LibraryKey): ReadonlyMap<string, CategoryPref['visibility']>;
  source(libraryKey?: LibraryKey): SourcePrefs | undefined;
  /** The writes fail from now (true) or succeed again (false). */
  failWrites(on: boolean): void;
}

export function memoryLibrary(...initial: readonly SourcePrefs[]): MemoryLibrary {
  const prefs = new Map<string, CategoryPref>();
  const sources = new Map(initial.map((each) => [each.libraryKey, each]));
  let failing = false;
  return {
    categoryPrefs: (libraryKey, kind) =>
      Promise.resolve(
        [...prefs.values()].filter((pref) => pref.libraryKey === libraryKey && pref.kind === kind),
      ),
    setCategoryPref(pref) {
      if (failing) return Promise.reject(fail('STORAGE_FULL', 'save-library'));
      prefs.set(`${pref.libraryKey} ${pref.kind}:${pref.categoryId}`, pref);
      return Promise.resolve();
    },
    sourcePrefs: (libraryKey) => Promise.resolve(sources.get(libraryKey)),
    setSourcePrefs(next) {
      if (failing) return Promise.reject(fail('STORAGE_FULL', 'save-library'));
      sources.set(next.libraryKey, next);
      return Promise.resolve();
    },
    overrides: (libraryKey = LIBRARY) =>
      new Map(
        [...prefs.values()]
          .filter((pref) => pref.libraryKey === libraryKey && pref.deletedAt === undefined)
          .map((pref) => [`${pref.kind}:${pref.categoryId}`, pref.visibility]),
      ),
    source: (libraryKey = LIBRARY) => sources.get(libraryKey),
    failWrites(on) {
      failing = on;
    },
  };
}

/** The second server's lists: other categories, one of them with an ID LISTS has too. */
export const SECOND_LISTS: Readonly<Record<CatalogueKind, readonly Category[]>> = {
  live: [
    category('live', '101', 'EN | Weather', ['en']),
    category('live', '601', 'FR | Kids', ['fr']),
    category('live', '602', 'Mixed'),
  ],
  movie: [category('movie', '701', 'EN | Films', ['en'])],
  series: [],
};

/** A saved account of US-68's tests: its server, and what that server lists. */
export interface SavedStandIn {
  readonly nickname: string;
  readonly libraryKey: LibraryKey;
  readonly catalogue: FakeCatalogue;
}

const idOf = (index: number): AccountId =>
  accountIdFromBytes(new Array<number>(16).fill(index + 1));

/** The saved accounts as the root gives them, over CORE-19d's own LibraryLanguages. */
export interface SavedAccounts {
  readonly pages: AccountPages;
  readonly views: WritableStore<readonly AccountView[]>;
  readonly servers: LanguageServers;
  /** The one instance's loader, as the root's slot. */
  readonly load: LoadLanguageServers;
  id(nickname: string): AccountId;
}

/**
 * `saved` in the saved order, the first in use unless `inUse` names another; `inUse` null: none.
 * `languages` is the app's own service, on the library of the account in use.
 */
export function savedAccounts(
  saved: readonly SavedStandIn[],
  deps: Pick<LibraryLanguagesDeps, 'languages' | 'library' | 'clock'>,
  inUse: string | null = saved[0]?.nickname ?? null,
): SavedAccounts {
  const views = writable(
    saved.map(({ nickname }, order): AccountView => ({
      id: idOf(order),
      sourceType: 'xtream',
      nickname,
      maskedHost: 'http://pro•••:8080',
      order,
      isActive: nickname === inUse,
      status: { state: 'active', checkedAt: 0 },
      countdown: { band: 'never', minutesLeft: null },
      checkError: null,
      checking: false,
    })),
  );
  const at = (id: AccountId): SavedStandIn | undefined =>
    saved.find((_, index) => idOf(index) === id);
  const catalogue = (id: AccountId): FakeCatalogue => at(id)?.catalogue ?? fakeCatalogue();
  const servers = createLibraryLanguages({
    ...deps,
    accounts: views,
    account: (id) => at(id) as ReturnType<LibraryLanguagesDeps['account']>,
    catalogues: { of: catalogue },
    log: LOG,
  });
  return {
    views,
    servers,
    load: () => Promise.resolve(servers),
    id: (nickname) => idOf(saved.findIndex((each) => each.nickname === nickname)),
    pages: {
      list: derived([views], ([now]) => now),
      together: writable(true),
      find: () => null,
      catalogue,
      replace: (id) => `/accounts/${id}/replace`,
      status: (id) => `/accounts/${id}`,
    },
  };
}

/** The stand-in Home's heading: the step ends there. */
export const HOME_HEADING = 'Home';

/** The stand-in Settings' heading: Back from Settings → Content languages goes there (US-63b). */
export const SETTINGS_HEADING = 'Settings';

/** The stand-in replace form's heading (US-08). */
export const REPLACE_HEADING = 'Replace details';

/** The path Settings registers the page at (UI-08 `PAGE_PATHS.languages`). */
const SETTINGS_LANGUAGES_PATH = '/settings/languages';

const headingPage = (title: string): Promise<ScreenModule> =>
  Promise.resolve(
    defineScreen({
      createModel: () => ({ dispose: () => undefined }),
      View: () => <h1>{title}</h1>,
    }),
  );

const HOME_STAND_IN: FeatureModule = {
  id: 'home',
  routes: [
    { pattern: '/home', topLevel: true, section: 'home', load: () => headingPage(HOME_HEADING) },
  ],
};

/** Settings as the root registers it, with the page behind its Content languages row. */
const settingsStandIn = (servers?: LoadLanguageServers): FeatureModule => ({
  id: 'settings',
  routes: [
    {
      pattern: '/settings',
      topLevel: true,
      section: 'settings',
      load: () => headingPage(SETTINGS_HEADING),
    },
    { pattern: SETTINGS_LANGUAGES_PATH, load: languagesSettingsPage(servers) },
    { pattern: '/accounts/:id/replace', load: () => headingPage(REPLACE_HEADING) },
  ],
});

export interface Languages {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly clock: ManualClock;
  readonly catalogue: FakeCatalogue;
  readonly service: ContentLanguageService;
  readonly library: MemoryLibrary;
  /** With `saved`. */
  readonly accounts: SavedAccounts | undefined;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** A button anywhere on the page, by its words or accessible name. */
  button(text: string): HTMLButtonElement;
  /** A switch by its label. */
  switchOf(label: string): HTMLButtonElement;
  /** The section tabs' words, in order: "Live3/4". */
  tabs(): readonly string[];
  /** The selected section tab's words. */
  selectedTab(): string | undefined;
  /** The review list's rows (tick boxes) on screen, in order. */
  rows(): readonly HTMLButtonElement[];
  row(name: string): HTMLButtonElement;
  /** The group headers' words, in order. */
  groups(): readonly string[];
  status(): string;
  heading(): string | undefined;
  /** The focused element's local focus ID (without the screen's scope) and index. */
  focused(): string | undefined;
  index(): number | undefined;
  text(): string;
  stop(): void;
}

const running: Languages[] = [];

/** Unmounts every screen the test started: `afterEach(stopLanguages)`. */
export function stopLanguages(): void {
  for (const each of running.splice(0)) each.stop();
  document.body.replaceChildren();
}

export interface LanguagesOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** Set before the shell starts (the requests are made at mount); LISTS at once by default. */
  readonly catalogue?: FakeCatalogue;
  readonly library?: MemoryLibrary;
  /** Settings → Content languages (US-63b), opened from a stand-in Settings, in place of the step. */
  readonly settings?: boolean;
  /** The saved accounts (US-68), in the saved order, the first in use on LIBRARY; none by default. */
  readonly saved?: readonly SavedStandIn[];
  /** The frame around the screen, as the app has it: by touch, its table with the slot's key. */
  readonly framed?: boolean;
}

/**
 * The shell with the step at `/languages` (its first screen) and a stand-in Home; or, with
 * `settings`, the page at `/settings/languages` over a stand-in Settings.
 */
export async function startLanguages(options: LanguagesOptions = {}): Promise<Languages> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const catalogue = options.catalogue ?? listsCatalogue();
  const library = options.library ?? memoryLibrary();
  const clock = manualClock();
  const service = createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library,
    catalogue,
    clock,
    log: LOG,
  });
  await service.ready();
  const accounts =
    options.saved === undefined
      ? undefined
      : savedAccounts(options.saved, { languages: service, library, clock });
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: options.uiMode ?? 'tv' }),
    features: [languagesFeature(), HOME_STAND_IN, settingsStandIn(accounts?.load)],
    root: options.settings === true ? '/settings' : LANGUAGES_PATH,
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: { catalogue, languages: service },
    ...(options.framed === true ? { header: { account: { active: writable(null) } } } : {}),
    ...(accounts === undefined ? {} : { accounts: accounts.pages }),
  });
  sync(() => shell.mount(host));
  await settle();
  if (options.settings === true) {
    sync(() => void shell.context.navigation.navigate(SETTINGS_LANGUAGES_PATH));
    await settle();
  }
  const buttons = (): HTMLButtonElement[] => [...host.querySelectorAll('button')];
  const languages: Languages = {
    shell,
    engine,
    host,
    clock,
    catalogue,
    service,
    library,
    accounts,
    writes,
    press(action, phase = 'down') {
      sync(() => {
        shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
      });
    },
    button(text) {
      const found = buttons().find(
        (button) =>
          button.textContent?.trim() === text || button.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    switchOf(label) {
      const found = buttons().find(
        (button) =>
          button.getAttribute('role') === 'switch' && button.textContent?.startsWith(label),
      );
      if (found === undefined) throw new Error(`no "${label}" switch`);
      return found;
    },
    tabs: () =>
      [...host.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim() ?? ''),
    selectedTab: () =>
      host.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim(),
    rows: () =>
      buttons()
        .filter((button) => button.getAttribute('role') === 'checkbox')
        .sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex'])),
    row(name) {
      const found = languages.rows().find((row) => row.textContent?.startsWith(name));
      if (found === undefined) throw new Error(`no "${name}" row`);
      return found;
    },
    groups: () => [...host.querySelectorAll('main ul h2')].map((h) => h.textContent ?? ''),
    status: () => host.querySelector('main [role="status"]')?.textContent ?? '',
    heading: () => host.querySelector('main h1')?.textContent ?? undefined,
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    index: () => engine.focused.get()?.index,
    text: () => host.textContent ?? '',
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(languages);
  return languages;
}
