// Test support for the browse screen's tests (US-26, US-32): the real shell, header, focus engine,
// virtualiser and screen, with a stand-in session, CatalogueService, sort store, library badges
// and PlaybackController (the player's, US-42) whose answers each test gives, and a manual Clock
// (04 §6.2: tests never sleep). Placeholders only: the server is provider.example, the categories
// and films have made-up IDs and names. Imported by tests only.
import {
  createLibraryService,
  type BadgeIndex,
  type Cached,
  type CatalogueService,
  type ContentLanguageService,
  type LibraryBadge,
  type LibraryService,
  type Revalidated,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  fail,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Category,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LibraryKey,
  type LibrarySnapshot,
  type Progress,
  type SourcePrefs,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type InputAction,
  type InputEvent,
  type UiMode,
  type ReadableStore,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { warmUp } from '../../shell/test-support.tsx';
import type { CategoryChoices } from '../../shell/stage/types.ts';
import type { AccountPages, AcrossAccounts, FeatureModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { loadRace } from '../../virtual/virtual-view.tsx';
import { playerFeature } from '../player/index.ts';
import {
  fakePlayback,
  manualClock,
  settle,
  type FakePlayback,
  type ManualClock,
} from '../player/test-support.tsx';
import { browseFeature, MOVIES } from './index.ts';
import type {
  BrowseAccount,
  BrowseDeps,
  BrowseSection,
  ItemOpener,
  SalonTitleLists,
  SourcePrefsStore,
} from './types.ts';

export { settle };

// The grid's chunk (Movies and Series), with the player's (registered by its support), before the
// tests of every file that imports this support (CHORE-FLAKE-9).
warmUp(
  () => import('./page-browse.tsx'),
  () => import('./browse-screen.tsx'),
  () => import('./grouped-model.ts'),
  loadRace,
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

export const ACCOUNT: BrowseAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(3)),
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  ),
};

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

export const cached = <T,>(data: T): Cached<T> => ({
  data,
  fetchedAt: 0,
  stale: false,
  origin: 'cache',
});

export interface FakeCatalogue extends CatalogueService {
  readonly categories: Mock<CatalogueService['categories']>;
  readonly items: Mock<CatalogueService['items']>;
  /** Tells the listeners a list was revalidated. */
  revalidate(event: Revalidated): void;
}

/** Every call waits for ever until the test gives it an answer (`mockResolvedValue`, a Deferred). */
export function fakeCatalogue(): FakeCatalogue {
  const listeners = new Set<(event: Revalidated) => void>();
  return {
    categories: vi.fn<CatalogueService['categories']>(() => new Promise(() => undefined)),
    items: vi.fn<CatalogueService['items']>(() => new Promise(() => undefined)),
    movieDetail: () => Promise.reject(new Error('not in these tests')),
    seriesDetail: () => Promise.reject(new Error('not in these tests')),
    nowNext: () => Promise.reject(new Error('not in these tests')),
    onRevalidated(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    revalidate(event) {
      sync(() => listeners.forEach((listener) => listener(event)));
    },
  };
}

/** `count` film (or series) categories, IDs from 100: "Category 1", "Category 2"… */
export function categories(count: number, kind: Category['kind'] = 'movie'): Category[] {
  return Array.from({ length: count }, (_, i) => ({
    kind,
    id: String(100 + i),
    name: `Category ${String(i + 1)}`,
    order: i,
    adult: false,
    langTags: [],
  }));
}

/** `count` films, IDs from `from`: "Film 1", "Film 2"… with no year, rating or date. */
export function films(count: number, from = 1): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => film(String(from + i)));
}

export function film(id: string, extra: Partial<ItemSummary> = {}): ItemSummary {
  return {
    kind: 'movie',
    id,
    name: `Film ${id}`,
    title: `Film ${id}`,
    categoryIds: ['100'],
    container: 'mp4',
    ...extra,
  };
}

/** `count` series, IDs from `from`: "Series 1", "Series 2"… with no year, rating or date. */
export function seriesList(count: number, from = 1): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => show(String(from + i)));
}

export function show(id: string, extra: Partial<ItemSummary> = {}): ItemSummary {
  return {
    kind: 'series',
    id,
    name: `Series ${id}`,
    title: `Series ${id}`,
    categoryIds: ['100'],
    ...extra,
  };
}

export interface FakePrefs extends SourcePrefsStore {
  readonly sourcePrefs: Mock<SourcePrefsStore['sourcePrefs']>;
  readonly setSourcePrefs: Mock<SourcePrefsStore['setSourcePrefs']>;
  /** What is stored now. */
  stored(): SourcePrefs | undefined;
}

/** A sort store holding `initial`; each write replaces it, as the LibraryRepository does. */
export function fakePrefs(initial?: SourcePrefs): FakePrefs {
  let record = initial;
  return {
    sourcePrefs: vi.fn<SourcePrefsStore['sourcePrefs']>(() => Promise.resolve(record)),
    setSourcePrefs: vi.fn<SourcePrefsStore['setSourcePrefs']>((prefs) => {
      record = prefs;
      return Promise.resolve();
    }),
    stored: () => record,
  };
}

const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

/**
 * The library's badges (CORE-11b) for the given item keys, read, with no favourite; the rest of the
 * service is unused.
 */
export function fakeLibrary(badges: ReadonlyMap<ItemKey, LibraryBadge>): LibraryService {
  const index: BadgeIndex = { get: (key) => badges.get(key) ?? NO_BADGE, size: badges.size };
  return {
    badges: writable(index),
    state: writable({ libraryKey: ACCOUNT.libraryKey, loaded: true }),
    favourites: { live: writable([]), movie: writable([]), series: writable([]) },
  } as unknown as LibraryService;
}

export interface FakeLanguages extends ContentLanguageService {
  /** The categories the rule hides, by ID; change it, then `changed()`. */
  readonly hidden: Set<string>;
  /** The household's choices changed: the lists filter again (US-63 AC8). */
  changed(): void;
}

/**
 * The visibility rule (CORE-18b) as a set of category IDs hidden by hand: a list's categories, and a
 * library record's (shown while one of its categories is); the rest is unused.
 */
export function fakeLanguages(hidden: Iterable<string> = []): FakeLanguages {
  const set = new Set(hidden);
  const state = writable(0);
  const shown = (_kind: unknown, item: { readonly categoryIds?: readonly string[] }): boolean => {
    const ids = item.categoryIds ?? [];
    return ids.length === 0 || ids.some((id) => !set.has(id));
  };
  const fake = {
    hidden: set,
    state,
    visibleCategories: (_kind: unknown, list: readonly Category[]) =>
      list.filter((category) => !set.has(category.id)),
    isItemVisible: shown,
    isRecordVisible: shown,
    setShowAdult: () => Promise.resolve(),
    changed: () => sync(() => state.update((n) => n + 1)),
  };
  return fake as unknown as FakeLanguages;
}

/** A favourite as the library keeps it: `snapshot` over a film's (or series') saved details. */
export function favouriteOf(
  item: ItemSummary,
  addedAt: number,
  snapshot: Partial<Favourite['snapshot']> = {},
): Favourite {
  return {
    itemKey: itemKeyOf(ACCOUNT.libraryKey, item.kind, item.id),
    libraryKey: ACCOUNT.libraryKey,
    kind: item.kind,
    snapshot: {
      title: item.title,
      categoryIds: item.categoryIds,
      ...(item.image === undefined ? {} : { image: item.image }),
      ...(item.year === undefined ? {} : { year: item.year }),
      ...snapshot,
    },
    addedAt,
    updatedAt: addedAt,
  };
}

/** CORE-11b's LibraryService over a store in memory, as the root makes it (US-39's tests). */
export interface TestLibrary {
  readonly service: LibraryService;
  /** What the store holds now, by key. */
  readonly stored: ReadonlyMap<ItemKey, LibrarySnapshot>;
  /**
   * The store's writes (a favourite, a position removed) fail from now (true) or succeed again
   * (false).
   */
  failWrites(on: boolean): void;
  /** The host's library, held by `hold`, is read now. */
  release(): Promise<void>;
}

export function testLibrary(
  o: {
    readonly favourites?: readonly Favourite[];
    /** The host's progress records, as the repository keeps them (US-31's fixture records). */
    readonly progress?: readonly Progress[];
    readonly languages?: FakeLanguages;
    /** The host's read waits for `release()`. */
    readonly hold?: boolean;
    /** The host: `ACCOUNT`'s by default. */
    readonly libraryKey?: LibraryKey;
  } = {},
): TestLibrary {
  const stored = new Map<ItemKey, LibrarySnapshot>();
  const kept = new Map<ItemKey, Favourite>();
  for (const record of o.favourites ?? []) kept.set(record.itemKey, record);
  let failing = false;
  const gate = deferred<void>();
  if (o.hold !== true) gate.resolve();
  const service = createLibraryService({
    active: writable({ libraryKey: o.libraryKey ?? ACCOUNT.libraryKey }),
    library: {
      favourites: async () => {
        await gate.promise;
        return [...kept.values()];
      },
      setFavourite: (snapshot, on) => {
        if (failing) return Promise.reject(fail('STORAGE_FULL', 'save-library'));
        if (on) stored.set(snapshot.itemKey, snapshot);
        else stored.delete(snapshot.itemKey);
        return Promise.resolve();
      },
      progress: async () => {
        await gate.promise;
        return [...(o.progress ?? [])];
      },
      saveProgress: () => Promise.resolve(),
      removeProgress: () =>
        failing ? Promise.reject(fail('STORAGE_FULL', 'clear-progress')) : Promise.resolve(),
      clearProgress: () => Promise.resolve(),
    },
    languages: o.languages ?? fakeLanguages(),
    clock: manualClock(),
    log: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
  });
  return {
    service,
    stored,
    failWrites(on) {
      failing = on;
    },
    async release() {
      gate.resolve();
      await settle();
    },
  };
}

export interface Browse {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly clock: ManualClock;
  readonly catalogue: FakeCatalogue;
  readonly playback: FakePlayback;
  readonly active: WritableStore<BrowseAccount | null>;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** Opens `path` and waits for its screen. */
  open(path: string): Promise<void>;
  /** A button anywhere on the page (dialogs included), by its words or accessible name. */
  button(text: string): HTMLButtonElement;
  /** The rail's rows (or the open sheet's), by their index. */
  rows(): readonly HTMLElement[];
  /** The posters on the page, by their index. */
  posters(): readonly HTMLElement[];
  /** The focused element's local focus ID (without the screen's scope) and index. */
  focused(): string | undefined;
  index(): number | undefined;
  text(): string;
  /** The page's own heading, "Action · 1,240 films": what the grid is named after. */
  heading(): string;
  /** From ▾ or Sort ▾ on the TV and the laptop, by its label. */
  select(label: string): HTMLButtonElement;
  /** Touch: opens the title line's ⋯; the row of its sheet that starts with `label` is pressed when given. */
  more(label?: string): Promise<void>;
  /** The TV: the open category's group in the accounts' sheet (J3); null: none. */
  choices(): CategoryChoices | null;
  /** Presses the row `id` of that group, or the option of it that says `option`. */
  pick(id: 'from' | 'sort' | 'hide', option?: string): Promise<void>;
  /** What the TV's wall says; null in the other layouts. */
  wall(): HTMLElement | null;
  stop(): void;
}

const running: Browse[] = [];

/** Without the marks that keep a name's direction apart (i18n/bidi.ts). */
export const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '');

interface Size {
  readonly width: number;
  readonly height: number;
}

/** happy-dom's own window, which every test starts from; and a phone's. */
const WINDOW: Size = { width: 1024, height: 768 };
const PHONE: Size = { width: 412, height: 915 };

/** Resizes happy-dom's window: its media queries follow. A real browser has its own. */
function setViewport(size: Size): void {
  (
    window as unknown as { readonly happyDOM?: { setViewport(viewport: Size): void } }
  ).happyDOM?.setViewport(size);
}

/** Unmounts every screen the test started: `afterEach(stopBrowses)`. */
export function stopBrowses(): void {
  for (const browse of running.splice(0)) browse.stop();
  document.body.replaceChildren();
  setViewport(WINDOW);
}

export interface BrowseOptions {
  /** The window; default a phone's in touch, else happy-dom's 1024 × 768. */
  readonly viewport?: Size;
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** Where the sort is kept; omitted: for the page only. */
  readonly prefs?: SourcePrefsStore;
  readonly library?: LibraryService;
  readonly languages?: ContentLanguageService;
  readonly details?: ItemOpener;
  /** Set before the shell starts (the first request is made at mount). */
  readonly catalogue?: FakeCatalogue;
  /**
   * The sections registered, each its own feature over the same deps, as the root does: Movies
   * alone by default; Series (US-32).
   */
  readonly sections?: readonly BrowseSection[];
  /** Several saved accounts (US-69, ./grouped.test-support.ts); omitted: one, and no list of them. */
  readonly accounts?: {
    readonly pages: AccountPages;
    readonly across: AcrossAccounts;
    readonly takingPart: ReadableStore<readonly AccountId[]>;
    readonly view: ReadableStore<'all' | 'one'>;
  };
  /**
   * Salon's own categories (US-72, ./salon.test-support.ts), or what gives them; omitted: the chunk
   * didn't load.
   */
  readonly salon?: SalonTitleLists | NonNullable<BrowseDeps['salon']>;
  readonly offersSalon?: BrowseDeps['offersSalon'];
  /** The first screen: the first section's by default; `/home` (its "coming soon") to come back to. */
  readonly root?: string;
}

/** Stand-ins for Settings → Content languages (US-63b), where "no category shown" leads. */
export const LANGUAGES_HEADING = 'Content languages';

const standIn = (heading: string) => () =>
  Promise.resolve(
    defineScreen({
      createModel: () => ({ dispose: () => undefined }),
      View: () => <h1>{heading}</h1>,
    }),
  );

const STAND_INS: FeatureModule = {
  id: 'stand-ins',
  routes: [
    { pattern: '/settings/languages', load: standIn(LANGUAGES_HEADING) },
    // An error panel's Replace details (US-08), for the account it is about.
    { pattern: '/accounts/:id/replace', load: standIn('Replace details') },
  ],
};

const byIndex = (elements: Iterable<Element>): HTMLElement[] =>
  [...elements]
    .filter((element): element is HTMLElement => element instanceof HTMLElement)
    .sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));

/**
 * The shell with Movies (US-26) at `/movies` (or the given sections, Series at `/series`), the
 * player (US-42) and the header (UI-07).
 */
export async function startBrowse(options: BrowseOptions = {}): Promise<Browse> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const active = writable<BrowseAccount | null>(ACCOUNT);
  const catalogue = options.catalogue ?? fakeCatalogue();
  const playback = fakePlayback();
  const clock = manualClock();
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const uiMode = options.uiMode ?? 'desktop';
  setViewport(options.viewport ?? (uiMode === 'touch' ? PHONE : WINDOW));
  const player = playerFeature({ uiMode });
  const sections = options.sections ?? [MOVIES];
  const { salon } = options;
  const deps = {
    session: { active },
    player,
    ...(options.prefs === undefined ? {} : { prefs: options.prefs }),
    ...(options.details === undefined ? {} : { details: options.details }),
    ...(options.accounts === undefined
      ? {}
      : { takingPart: options.accounts.takingPart, view: options.accounts.view }),
    ...(salon === undefined
      ? {}
      : { salon: typeof salon === 'function' ? salon : () => Promise.resolve(salon) }),
    ...(options.offersSalon === undefined ? {} : { offersSalon: options.offersSalon }),
  };
  const browsed = sections.map((section) => browseFeature(section, deps));
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: uiMode }),
    features: [...browsed, player, STAND_INS],
    root: options.root ?? sections[0]?.path ?? MOVIES.path,
    header: {
      account: {
        active: derived([active], ([account]) =>
          account === null
            ? null
            : {
                nickname: 'provider.example 2026-12-10',
                maskedHost: 'http://pro•••:8080',
                status: { state: 'active', expiresAt: null, checkedAt: 0 },
                countdown: { band: 'never', minutesLeft: null },
                checking: false,
              },
        ),
      },
    },
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: {
      catalogue,
      playback,
      ...(options.library === undefined ? {} : { library: options.library }),
      ...(options.languages === undefined ? {} : { languages: options.languages }),
      ...(options.accounts === undefined ? {} : { across: options.accounts.across }),
    },
    ...(options.accounts === undefined ? {} : { accounts: options.accounts.pages }),
    video: { element: document.createElement('video') },
  });
  sync(() => shell.mount(host));
  await settle();
  let downAt = 0;
  const browse: Browse = {
    shell,
    engine,
    host,
    clock,
    catalogue,
    playback,
    active,
    writes,
    press(action, phase = 'down') {
      sync(() => {
        const at = clock.monotonic();
        if (phase === 'down') downAt = at;
        shell.handle({ action, phase, heldMs: at - downAt, at, source: 'keys' });
      });
    },
    async open(path) {
      sync(() => void shell.context.navigation.navigate(path));
      await settle();
    },
    button(text) {
      const found = [...document.querySelectorAll('button')].find(
        (button) =>
          button.textContent === text ||
          button.getAttribute('aria-label') === text ||
          button.textContent?.trim() === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    rows() {
      const sheet = document.querySelector('[role="dialog"]');
      const within = sheet ?? host.querySelector('main nav');
      return within === null ? [] : byIndex(within.querySelectorAll('[data-focus-index]'));
    },
    posters: () =>
      byIndex(
        [...host.querySelectorAll('main [data-focus-index]')].filter(
          (element) => element.closest('nav') === null,
        ),
      ),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    index: () => engine.focused.get()?.index,
    text: () => document.body.textContent ?? '',
    heading: () => {
      const id = host.querySelector('main section')?.getAttribute('aria-labelledby') ?? 'none';
      return plain(document.getElementById(id)?.textContent);
    },
    select(label) {
      const found = [
        ...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
      ].find((each) => each.textContent?.includes(label) === true);
      if (found === undefined) throw new Error(`no ${label} ▾`);
      return found;
    },
    async more(label) {
      sync(() => browse.button(i18n.translator.get().t('header.more')).click());
      await vi.waitFor(() => {
        if (document.querySelector('[role="dialog"]') === null) throw new Error('no sheet');
      });
      await settle();
      if (label === undefined) return;
      const row = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (each) => each.textContent?.startsWith(label) === true,
      );
      if (row === undefined) throw new Error(`no ${label} in the sheet`);
      sync(() => row.click());
      await settle();
    },
    choices: () => shell.context.stage?.parts.choices.get() ?? null,
    async pick(id, option) {
      const row = browse.choices()?.rows.find((each) => each.id === id);
      const chosen = row?.options?.find((each) => plain(each.label) === option);
      if (row === undefined || (option !== undefined && chosen === undefined)) {
        throw new Error(`no ${id} ${option ?? ''} in the accounts' sheet`);
      }
      sync(() => row.onChoose(chosen?.id));
      await settle();
    },
    wall: () => host.querySelector<HTMLElement>('[data-stage="words"]'),
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(browse);
  return browse;
}
