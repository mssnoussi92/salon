// Test support for the language step's tests (US-63a): the real shell, focus engine, virtualiser
// and screen at `#/languages`, CORE-18b's ContentLanguageService over a library in memory, browse's
// stand-in CatalogueService (each test gives its answers), a stand-in Home, and a manual Clock
// (04 §6.2: tests never sleep). Placeholders only: the host is provider.example, the categories
// have made-up IDs and names. Imported by tests only.
import {
  createContentLanguageService,
  type ContentLanguageService,
  type ContentLanguageServiceDeps,
} from '@salon/core/app';
import {
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type CatalogueKind,
  type Category,
  type CategoryPref,
  type LangTag,
  type LibraryKey,
  type SourcePrefs,
} from '@salon/core/domain';
import { writable, type InputAction, type InputEvent, type UiMode } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule, ScreenModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { cached, fakeCatalogue, type FakeCatalogue } from '../browse/test-support.tsx';
import { manualClock, settle, type ManualClock } from '../player/test-support.tsx';
import { LANGUAGES_PATH, languagesFeature, languagesSettingsPage } from './index.ts';

export { cached, fakeCatalogue, settle, type FakeCatalogue };

// The step's chunk (also Settings → Content languages), before the tests (CHORE-FLAKE-9).
warmUp(() => import('./languages-screen.tsx'));

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

export const LIBRARY: LibraryKey = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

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

/** `salon-library`'s four calls the service makes, over records in memory. */
export interface MemoryLibrary extends Library {
  /** The stored overrides, tombstones left out, by `<kind>:<categoryId>`. */
  overrides(): ReadonlyMap<string, CategoryPref['visibility']>;
  source(): SourcePrefs | undefined;
  /** The writes fail from now (true) or succeed again (false). */
  failWrites(on: boolean): void;
}

export function memoryLibrary(initial?: SourcePrefs): MemoryLibrary {
  const prefs = new Map<string, CategoryPref>();
  let source = initial;
  let failing = false;
  return {
    categoryPrefs: (libraryKey, kind) =>
      Promise.resolve(
        [...prefs.values()].filter((pref) => pref.libraryKey === libraryKey && pref.kind === kind),
      ),
    setCategoryPref(pref) {
      if (failing) return Promise.reject(fail('STORAGE_FULL', 'save-library'));
      prefs.set(`${pref.kind}:${pref.categoryId}`, pref);
      return Promise.resolve();
    },
    sourcePrefs: () => Promise.resolve(source),
    setSourcePrefs(next) {
      if (failing) return Promise.reject(fail('STORAGE_FULL', 'save-library'));
      source = next;
      return Promise.resolve();
    },
    overrides: () =>
      new Map(
        [...prefs]
          .filter(([, pref]) => pref.deletedAt === undefined)
          .map(([key, pref]) => [key, pref.visibility]),
      ),
    source: () => source,
    failWrites(on) {
      failing = on;
    },
  };
}

/** The stand-in Home's heading: the step ends there. */
export const HOME_HEADING = 'Home';

/** The stand-in Settings' heading: Back from Settings → Content languages goes there (US-63b). */
export const SETTINGS_HEADING = 'Settings';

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
const SETTINGS_STAND_IN: FeatureModule = {
  id: 'settings',
  routes: [
    {
      pattern: '/settings',
      topLevel: true,
      section: 'settings',
      load: () => headingPage(SETTINGS_HEADING),
    },
    { pattern: SETTINGS_LANGUAGES_PATH, load: languagesSettingsPage },
  ],
};

export interface Languages {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly clock: ManualClock;
  readonly catalogue: FakeCatalogue;
  readonly service: ContentLanguageService;
  readonly library: MemoryLibrary;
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
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: options.uiMode ?? 'tv' }),
    features: [languagesFeature(), HOME_STAND_IN, SETTINGS_STAND_IN],
    root: options.settings === true ? '/settings' : LANGUAGES_PATH,
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: { catalogue, languages: service },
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
