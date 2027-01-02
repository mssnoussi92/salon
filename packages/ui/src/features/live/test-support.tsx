// Test support for Live TV's tests (US-19, US-25): the real shell, header, focus engine,
// virtualiser and screen, with a stand-in Home, Settings and Content languages (to come back to and
// to open), a stand-in session, CatalogueService and PlaybackController (the player's, US-42) whose
// answers each test gives, the real LibraryService (CORE-11b) over a store in memory, and a manual
// Clock (04 §6.2: tests never sleep). Placeholders only: the server is provider.example, the
// categories and channels have made-up IDs and names. Imported by tests only.
import {
  createLibraryService,
  type Cached,
  type CatalogueService,
  type ContentLanguageService,
  type LibraryService,
  type LibraryServiceDeps,
  type Revalidated,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  fail,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type Category,
  type Favourite,
  type ItemSnapshot,
  type ItemSummary,
  type LibrarySnapshot,
  type Programme,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
  type ReadableStore,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type {
  AccountPages,
  FeatureModule,
  HeaderAccountView,
  ScreenModule,
} from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { loadRace } from '../../virtual/virtual-view.tsx';
import { playerFeature, type PlayerFeature } from '../player/index.ts';
import {
  fakePlayback,
  manualClock,
  type FakePlayback,
  type ManualClock,
} from '../player/test-support.tsx';
import { liveFeature } from './index.ts';
import type { LoadChannelCopies } from './elsewhere.ts';
import type { LiveAccount, LiveAccounts } from './types.ts';
import type { GroupedZapLists } from './zap-rows.ts';

export { settle };

// Live TV's chunks, with the player's (registered by its support), before the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./live-root.tsx'),
  () => import('./page-live.tsx'),
  () => import('./live-screen.tsx'),
  loadRace,
);

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

export const ACCOUNT: LiveAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(3)),
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  ),
};

export const OTHER_ACCOUNT: LiveAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(4)),
  libraryKey: ACCOUNT.libraryKey,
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
  readonly nowNext: Mock<CatalogueService['nowNext']>;
  /** Tells the listeners a list was revalidated. */
  revalidate(event: Revalidated): void;
}

/** Every call waits for ever until the test gives it an answer (`mockResolvedValue`, a Deferred). */
export function fakeCatalogue(): FakeCatalogue {
  const listeners = new Set<(event: Revalidated) => void>();
  return {
    categories: vi.fn<CatalogueService['categories']>(() => new Promise(() => undefined)),
    items: vi.fn<CatalogueService['items']>(() => new Promise(() => undefined)),
    nowNext: vi.fn<CatalogueService['nowNext']>(() => Promise.resolve(new Map())),
    movieDetail: () => Promise.reject(new Error('not in Live TV')),
    seriesDetail: () => Promise.reject(new Error('not in Live TV')),
    onRevalidated(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    revalidate(event) {
      sync(() => listeners.forEach((listener) => listener(event)));
    },
  };
}

/** `count` live categories, IDs from 100, named "Category 1"…; `tags` on all of them. */
export function categories(count: number, tags: Category['langTags'] = []): Category[] {
  return Array.from({ length: count }, (_, i) => ({
    kind: 'live',
    id: String(100 + i),
    name: `Category ${String(i + 1)}`,
    order: i,
    adult: false,
    langTags: tags,
  }));
}

/** `count` channels numbered from `from`, IDs from `from`, named "Channel <n>", with an EPG ID. */
export function channels(count: number, from = 1): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    kind: 'live',
    id: String(from + i),
    name: `Channel ${String(from + i)}`,
    title: `Channel ${String(from + i)}`,
    categoryIds: ['100'],
    num: from + i,
    epgChannelId: `epg-${String(from + i)}`,
  }));
}

/** A programme of `channelId` from `start` to `end` (epoch ms). */
export const programme = (
  channelId: string,
  title: string,
  start: number,
  end: number,
): Programme => ({ channelId, title, start, end });

/**
 * A stand-in ContentLanguageService: only what the screen and the library read (the rule and its
 * state). An item is hidden when every one of its categories is.
 */
export interface FakeLanguages {
  readonly service: ContentLanguageService;
  /** Hides these category IDs; a change re-filters, as the household's choice does. */
  hide(ids: readonly string[]): void;
}

export function fakeLanguages(): FakeLanguages {
  let hidden = new Set<string>();
  const state = writable({ version: 0 });
  const shown = (_kind: unknown, item: Pick<ItemSnapshot, 'categoryIds'>): boolean => {
    const ids = item.categoryIds ?? [];
    return ids.length === 0 || ids.some((id) => !hidden.has(id));
  };
  const service = {
    state,
    visibleCategories: (_kind: unknown, list: readonly Category[]) =>
      list.filter((category) => !hidden.has(category.id)),
    isItemVisible: shown,
    isRecordVisible: shown,
    setShowAdult: () => Promise.resolve(),
  } as unknown as ContentLanguageService;
  return {
    service,
    hide(ids) {
      hidden = new Set(ids);
      sync(() => state.set({ version: state.get().version + 1 }));
    },
  };
}

/** A favourite channel of ACCOUNT's host, saved at `addedAt` from its list's details (US-25). */
export function favourite(
  channel: ItemSummary,
  addedAt: number,
  extra: Partial<ItemSnapshot> = {},
): Favourite {
  const snapshot: ItemSnapshot = {
    title: channel.title,
    ...(channel.num === undefined ? {} : { num: channel.num }),
    categoryIds: [...channel.categoryIds],
    ...extra,
  };
  return {
    itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', channel.id),
    libraryKey: ACCOUNT.libraryKey,
    kind: 'live',
    snapshot,
    addedAt,
    updatedAt: addedAt,
  };
}

/** The library's store in memory (`salon-library`'s stand-in): favourites only. */
export interface FakeLibraryStore {
  readonly repo: NonNullable<LibraryServiceDeps['library']>;
  /** The favourites stored, by key. */
  readonly stored: Map<string, LibrarySnapshot>;
  /** The next writes fail, as a full disk would. */
  failWrites: boolean;
  /** Answers the first read (held when the store was made with `hold`). */
  release(): void;
}

export function fakeLibraryStore(
  initial: readonly Favourite[] = [],
  options: { readonly hold?: boolean } = {},
): FakeLibraryStore {
  const records = new Map<string, Favourite>(initial.map((record) => [record.itemKey, record]));
  const gate = deferred<void>();
  if (options.hold !== true) gate.resolve();
  let added = 1_000;
  const store: FakeLibraryStore = {
    stored: records,
    failWrites: false,
    release: () => gate.resolve(),
    repo: {
      favourites: async (libraryKey) => {
        await gate.promise;
        return [...records.values()].filter((record) => record.libraryKey === libraryKey);
      },
      setFavourite: (item, on) => {
        if (store.failWrites) return Promise.reject(fail('UNKNOWN', 'save-library'));
        added += 1;
        if (on) records.set(item.itemKey, { ...item, addedAt: added, updatedAt: added });
        else records.delete(item.itemKey);
        return Promise.resolve();
      },
      progress: () => Promise.resolve([]),
      saveProgress: () => Promise.resolve(),
      removeProgress: () => Promise.resolve(),
      clearProgress: () => Promise.resolve(),
    },
  };
  return store;
}

/** The real LibraryService (CORE-11b) over `store`, for the session's active account. */
export function testLibrary(
  store: FakeLibraryStore,
  active: ReadableStore<LiveAccount | null>,
  languages: ContentLanguageService,
  clock: Clock,
): LibraryService {
  return createLibraryService({
    active,
    library: store.repo,
    languages,
    clock,
    log: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
  });
}

/** A page with a heading: Home, Settings, Content languages. */
function page(title: string): ScreenModule {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

/** Stand-ins for the screens Live TV leads to. */
function standIns(languagesPage: boolean, search: boolean): FeatureModule {
  return {
    id: 'stand-ins',
    routes: [
      {
        pattern: '/home',
        topLevel: true,
        section: 'home',
        load: () => Promise.resolve(page('Home')),
      },
      { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Login')) },
      { pattern: '/accounts/:id/replace', load: () => Promise.resolve(page('Replace details')) },
      {
        pattern: '/settings',
        topLevel: true,
        section: 'settings',
        load: () => Promise.resolve(page('Settings')),
      },
      ...(search
        ? [
            {
              pattern: '/search',
              topLevel: true,
              section: 'search' as const,
              load: () => Promise.resolve(page('Search')),
            },
          ]
        : []),
      ...(languagesPage
        ? [
            {
              pattern: '/settings/languages',
              load: () => Promise.resolve(page('Content languages')),
            },
          ]
        : []),
    ],
  };
}

export interface Live {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly active: WritableStore<LiveAccount | null>;
  readonly catalogue: FakeCatalogue;
  readonly playback: FakePlayback;
  /** The player's launcher, as Home has it too. */
  readonly player: PlayerFeature;
  readonly clock: ManualClock;
  /** The real LibraryService over `store` (absent with `library: false`). */
  readonly library: LibraryService | undefined;
  readonly store: FakeLibraryStore;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** Opens `path` and waits for its screen. */
  open(path: string): Promise<void>;
  /** A button of the screen, of the table's slot or of a dialog (not the header's), by its words. */
  button(text: string): HTMLButtonElement;
  /** The channel or category row that shows `text`. */
  row(text: string): HTMLButtonElement;
  /** The rows the lists render (channels and categories). */
  rows(): number;
  heading(): string | undefined;
  /** The focused element's local focus ID (without the screen's scope) and index. */
  focused(): string | undefined;
  index(): number | undefined;
  /** What the TV's wall says; undefined in the other layouts. */
  wall(): string | undefined;
  stop(): void;
}

const running: Live[] = [];

/** Unmounts every harness the test started: `afterEach(stopLive)`. */
export function stopLive(): void {
  for (const live of running.splice(0)) live.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
  setViewport(WINDOW);
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** happy-dom's own window, which every test starts from; and a phone's. */
const WINDOW: Size = { width: 1024, height: 768 };
const PHONE: Size = { width: 412, height: 915 };

/** Resizes the window: its media queries follow. */
function setViewport(size: Size): void {
  (
    window as unknown as { readonly happyDOM?: { setViewport(viewport: Size): void } }
  ).happyDOM?.setViewport(size);
}

export interface LiveOptions {
  readonly uiMode?: UiMode;
  /** The window; default a phone's in touch, else happy-dom's 1024 × 768. */
  readonly viewport?: Size;
  readonly account?: LiveAccount | null;
  readonly locale?: 'en-GB' | 'fr-FR';
  readonly languages?: ContentLanguageService;
  /** Whether Settings → Content languages exists (US-63b). Default true. */
  readonly languagesPage?: boolean;
  /** Whether there is a Search screen, and so its tab (US-37). Default false. */
  readonly search?: boolean;
  /** The catalogue's first answers, before the screen opens. */
  readonly setup?: (catalogue: FakeCatalogue) => void;
  /** Where the app opens; default `/live`. Null: Home only. */
  readonly open?: string | null;
  /** The library's store (default: empty); false: the app has no LibraryService. */
  readonly library?: FakeLibraryStore | false;
  /** The device's clock as the app starts, epoch ms; default 0. */
  readonly at?: number;
  /** Several saved accounts (US-67, ./grouped.test-support.ts). Default: one, as the page session. */
  readonly accounts?: {
    readonly live: LiveAccounts;
    readonly pages: AccountPages;
    /** Where the grouped zap lists are kept: the player's list over the video reads them too. */
    readonly zap?: GroupedZapLists;
  };
  /** Which other accounts have a favourite channel (US-72, ./elsewhere.ts). */
  readonly copies?: LoadChannelCopies;
}

/** The header's view of the account (UI-07): placeholders, no expiry. */
function headerView(account: LiveAccount | null): HeaderAccountView | null {
  return account === null
    ? null
    : {
        nickname: 'provider.example 2026-12-11',
        maskedHost: 'http://pro•••:8080',
        status: { state: 'active', expiresAt: null, checkedAt: 0 },
        countdown: { band: 'never', minutesLeft: null },
        checking: false,
      };
}

/** The shell with Live TV, the player (US-42) and the header (UI-07), the root's way, at Home. */
export async function startLive(options: LiveOptions = {}): Promise<Live> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const active = writable<LiveAccount | null>(
    options.account === undefined ? ACCOUNT : options.account,
  );
  const catalogue = fakeCatalogue();
  options.setup?.(catalogue);
  const ticks = manualClock();
  const clock: ManualClock = { ...ticks, now: () => (options.at ?? 0) + ticks.now() };
  // It zaps as the controller does (US-20): the player's Up/Down reach it.
  const playback = fakePlayback(clock);
  const store =
    options.library === false ? fakeLibraryStore() : (options.library ?? fakeLibraryStore());
  const languages = options.languages ?? fakeLanguages().service;
  const library =
    options.library === false ? undefined : testLibrary(store, active, languages, clock);
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const uiMode = options.uiMode ?? 'desktop';
  document.documentElement.setAttribute('data-ui', uiMode);
  setViewport(options.viewport ?? (uiMode === 'touch' ? PHONE : WINDOW));
  // The list over the video reads the lists Live TV loaded, as the root gives them (US-67b).
  const zap = options.accounts?.zap;
  const lists = (await options.accounts?.live.lists()) ?? null;
  const player = playerFeature({
    uiMode,
    session: { active },
    ...(zap === undefined
      ? {}
      : { grouped: { zap, lists: () => lists, accounts: options.accounts?.live } }),
  });
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: uiMode }),
    features: [
      standIns(options.languagesPage !== false, options.search === true),
      liveFeature({
        session: { active },
        player,
        ...(options.accounts === undefined ? {} : { accounts: options.accounts.live }),
        ...(options.copies === undefined ? {} : { copies: options.copies }),
      }),
      player,
    ],
    root: '/home',
    header: {
      account: {
        active: derived([active], ([account]) => headerView(account)),
      },
    },
    ...(options.accounts === undefined ? {} : { accounts: options.accounts.pages }),
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: {
      catalogue,
      playback,
      ...(options.languages === undefined ? {} : { languages: options.languages }),
      ...(library === undefined ? {} : { library }),
    },
    video: { element: document.createElement('video') },
  });
  sync(() => shell.mount(host));
  await settle();
  const buttons = (): HTMLButtonElement[] =>
    [
      ...document.querySelectorAll(
        'main button, [data-focus-id$="/slot"] button, [role="dialog"] button',
      ),
    ].filter((b): b is HTMLButtonElement => b instanceof HTMLButtonElement);
  let downAt = 0;
  const live: Live = {
    shell,
    engine,
    host,
    active,
    catalogue,
    playback,
    player,
    clock,
    library,
    store,
    writes,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        const at = clock.monotonic();
        if (phase === 'down') downAt = at;
        const event: InputEvent = { action, phase, heldMs: at - downAt, at, source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    async open(path) {
      sync(() => void shell.context.navigation.navigate(path));
      await settle();
    },
    button(text) {
      const found = buttons().find(
        (b) => b.textContent === text || b.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    row(text) {
      const found = buttons().find(
        (b) =>
          b.hasAttribute('data-focus-index') &&
          `${b.getAttribute('aria-label') ?? ''}\n${b.textContent ?? ''}`.includes(text),
      );
      if (found === undefined) throw new Error(`no row "${text}"`);
      return found;
    },
    rows: () => host.querySelectorAll('main [data-focus-index]:not([data-focus-id])').length,
    // The laptop's first heading is the wall's; the page's own names the category (UI-17).
    heading: () =>
      (
        host.querySelector('main [id$="/title"]') ?? host.querySelector('main h1')
      )?.textContent?.replace(/[\u2068\u2069]/g, ''),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    index: () => engine.focused.get()?.index,
    wall: () => host.querySelector('[data-stage="words"]')?.textContent ?? undefined,
    stop() {
      sync(() => shell.unmount());
      library?.dispose();
      host.remove();
    },
  };
  running.push(live);
  if (options.open !== null) await live.open(options.open ?? '/live');
  return live;
}
