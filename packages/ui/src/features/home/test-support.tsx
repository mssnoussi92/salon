// Test support for Home's tests (US-16): records with made-up IDs and names on provider.example, a
// stand-in LibraryService whose stores each test writes, a stand-in launcher, and the real shell
// with the header (UI-07), the focus engine and Home on top, in a viewport of a set size (UI-04's
// stubs). Placeholders only. Imported by tests only.
import type {
  BadgeIndex,
  Cached,
  CatalogueService,
  LibraryBadge,
  LibraryService,
  LibraryState,
  LoadOpts,
  Revalidated,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  fail,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type Episode,
  type Favourite,
  type ItemKey,
  type ItemKind,
  type ItemSnapshot,
  type ItemSummary,
  type LastChannel,
  type Programme,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type InputAction,
  type InputEvent,
  type PlayContext,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { afterAll, vi, type Mock } from 'vitest';
import cardStyles from '../../components/cards.module.css';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type {
  AccountPages,
  AcrossAccounts,
  FeatureModule,
  HeaderAccountView,
  Navigation,
} from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import type { ExpiryLineSlot } from '../accounts/index.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import { seriesDetailFeature } from '../series-detail/index.ts';
import { homeFeature } from './index.ts';
import pageStyles from './page.module.css';
import type { HomeAccount, HomeAccounts, HomeDeps } from './types.ts';

// Home's chunk, and the header's stand-in for the sections these tests don't register, before the
// tests (CHORE-FLAKE-9). Its first test loaded Home cold, past settle()'s wait under load.
warmUp(
  () => import('./home-screen.tsx'),
  () => import('./tv-home.tsx'),
  () => import('./page-home.tsx'),
  () => import('../../shell/header/coming-soon.tsx'),
);

// Rows come in after a promise (Up next's series, the channels across the accounts), a render outside
// `sync`: Preact runs its effects up to 35 ms later, by when the last test's document may be gone
// ("cancelAnimationFrame is not defined"). So the file ends after them.
const PREACT_EFFECTS_MS = 50;
afterAll(() => new Promise<void>((resolve) => setTimeout(resolve, PREACT_EFFECTS_MS)));

/** Runs `fn` and flushes Preact's renders and effects. */
export const sync = (fn: () => void): void => void act(fn);

export const LIBRARY_KEY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
export const ACCOUNT: HomeAccount = { id: accountIdFromBytes(new Array<number>(16).fill(5)) };

const base = <K extends ItemKind>(kind: K, id: string, snapshot: ItemSnapshot) => ({
  itemKey: itemKeyOf(LIBRARY_KEY, kind, id),
  libraryKey: LIBRARY_KEY,
  kind,
  snapshot,
  updatedAt: 1,
});

/** A favourite: a channel, a film or a series, named after its ID. */
export function favourite(
  kind: 'live' | 'movie' | 'series',
  id: string,
  snapshot: Partial<ItemSnapshot> = {},
  addedAt = 1,
): Favourite {
  const title =
    kind === 'live' ? `Channel ${id}` : kind === 'movie' ? `Film ${id}` : `Series ${id}`;
  return { ...base(kind, id, { title, ...snapshot }), addedAt };
}

/** A film or an episode in progress: `positionSec` of `durationSec`. */
export function inProgress(
  kind: 'movie' | 'episode',
  id: string,
  extra: Partial<Omit<Progress, 'itemKey' | 'libraryKey' | 'kind'>> = {},
): Progress {
  const title = kind === 'movie' ? `Film ${id}` : `Episode ${id}`;
  return {
    ...base(kind, id, { title }),
    positionSec: 600,
    durationSec: 3000,
    watched: false,
    ...extra,
  };
}

/** The same record with no duration of its own (an old record, or a live-like stream). */
export function untimed(record: Progress): Progress {
  const copy: { -readonly [K in keyof Progress]?: Progress[K] } = { ...record };
  delete copy.durationSec;
  return copy as Progress;
}

/** The library's lists, as Home reads them; each test writes them. */
export interface FakeLibrary {
  readonly service: LibraryService;
  readonly state: WritableStore<LibraryState>;
  readonly continueWatching: WritableStore<readonly Progress[]>;
  /** The channel watched last on the device (CORE-11e). */
  readonly lastChannel: WritableStore<LastChannel | null>;
  /** Up next's source (US-34): per series, its episode played last. */
  readonly lastEpisodes: WritableStore<readonly Progress[]>;
  /** Every record by key: what `progressOf` answers (the series' other episodes). */
  readonly records: Map<ItemKey, Progress>;
  readonly live: WritableStore<readonly Favourite[]>;
  readonly movie: WritableStore<readonly Favourite[]>;
  readonly series: WritableStore<readonly Favourite[]>;
  /** The badge index (CORE-11b): the posters' watched tick and bar (US-31). */
  readonly badges: WritableStore<BadgeIndex>;
  readonly resumeAt: Mock<(itemKey: string) => number | undefined>;
  /** "Remove from Continue watching" (US-40): the record leaves the row, unless a test fails it. */
  readonly removeProgress: Mock<(itemKey: ItemKey) => Promise<void>>;
}

export interface LibraryContent {
  readonly loaded?: boolean;
  readonly continueWatching?: readonly Progress[];
  /** Up next's source; by default each series' newest record among `records`. */
  readonly lastEpisodes?: readonly Progress[];
  /** Every record `progressOf` knows, Continue watching's included. */
  readonly records?: readonly Progress[];
  readonly live?: readonly Favourite[];
  readonly movie?: readonly Favourite[];
  readonly series?: readonly Favourite[];
  readonly lastChannel?: LastChannel;
  /** The items with a star or a marker, by key; the rest have none. */
  readonly badges?: ReadonlyMap<ItemKey, LibraryBadge>;
}

const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

/** A badge index over `known` (the index's own lookup, O(1)). */
export function badgeIndex(known: ReadonlyMap<ItemKey, LibraryBadge> = new Map()): BadgeIndex {
  return { get: (key) => known.get(key) ?? NO_BADGE, size: known.size };
}

/** A stand-in LibraryService with the stores and the one call Home uses. */
export function fakeLibrary(content: LibraryContent = {}): FakeLibrary {
  const state = writable<LibraryState>({
    libraryKey: LIBRARY_KEY,
    loaded: content.loaded ?? true,
  });
  const continueWatching = writable<readonly Progress[]>(content.continueWatching ?? []);
  const records = new Map<ItemKey, Progress>();
  for (const record of [...(content.continueWatching ?? []), ...(content.records ?? [])]) {
    records.set(record.itemKey, record);
  }
  const lastEpisodes = writable<readonly Progress[]>(
    content.lastEpisodes ?? lastOfEachSeries([...records.values()]),
  );
  const live = writable<readonly Favourite[]>(content.live ?? []);
  const movie = writable<readonly Favourite[]>(content.movie ?? []);
  const series = writable<readonly Favourite[]>(content.series ?? []);
  const badges = writable(badgeIndex(content.badges));
  const lastChannel = writable<LastChannel | null>(content.lastChannel ?? null);
  const resumeAt = vi.fn(
    (itemKey: string) =>
      continueWatching.get().find((record) => record.itemKey === itemKey)?.positionSec,
  );
  const removeProgress = vi.fn((itemKey: ItemKey) => {
    records.delete(itemKey);
    continueWatching.set(continueWatching.get().filter((record) => record.itemKey !== itemKey));
    return Promise.resolve();
  });
  // Every record, by the row or by its key, as CORE-11b keeps them.
  const progress = derived([continueWatching, lastEpisodes], ([going]) => {
    const own = new Set(going.map(({ itemKey }) => itemKey));
    return [...going, ...[...records.values()].filter(({ itemKey }) => !own.has(itemKey))];
  });
  const service = {
    progress,
    records: derived([progress, movie, series], (all) => all.flat()),
    ready: () => Promise.resolve(),
    flush: () => Promise.resolve(),
    recordProgress: vi.fn(),
    setFavourite: vi.fn((item: Favourite, on: boolean) => {
      if (!on) live.set(live.get().filter(({ itemKey }) => itemKey !== item.itemKey));
      return Promise.resolve();
    }),
    isFavourite: (itemKey: ItemKey) =>
      [...movie.get(), ...series.get()].some((record) => record.itemKey === itemKey),
    state,
    continueWatching,
    lastChannel,
    lastEpisodes,
    favourites: { live, movie, series },
    badges,
    resumeAt,
    removeProgress,
    progressOf: (itemKey: ItemKey) => records.get(itemKey),
  } as unknown as LibraryService; // only what Home reads
  return {
    service,
    state,
    continueWatching,
    lastChannel,
    lastEpisodes,
    records,
    live,
    movie,
    series,
    badges,
    resumeAt,
    removeProgress,
  };
}

/** The channel watched last, as CORE-11e keeps it. */
export function lastChannel(id: string, snapshot: Partial<ItemSnapshot> = {}): LastChannel {
  return {
    itemKey: itemKeyOf(LIBRARY_KEY, 'live', id),
    libraryKey: LIBRARY_KEY,
    kind: 'live',
    snapshot: { title: `Channel ${id}`, ...snapshot },
    watchedAt: 1,
  };
}

/** Per series, its newest record: what CORE-11b's `lastEpisodes` gives, newest first. */
export function lastOfEachSeries(records: readonly Progress[]): readonly Progress[] {
  const last = new Map<string, Progress>();
  for (const record of records) {
    const seriesId = record.kind === 'episode' ? record.seriesId : undefined;
    if (seriesId === undefined) continue;
    const seen = last.get(seriesId);
    if (seen === undefined || record.updatedAt > seen.updatedAt) last.set(seriesId, record);
  }
  return [...last.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** An episode of a series' details: `S<season>E<number>`, its ID `<seriesId>-<season>x<number>`. */
export function episode(seriesId: string, season: number, number: number): Episode {
  return {
    id: `${seriesId}-${String(season)}x${String(number)}`,
    seriesId,
    season,
    number,
    container: 'mp4',
    durationSec: 3000,
  };
}

/** A series' details: `seasons` episodes per season, numbered from 1; the title "Series <id>". */
export function seriesDetail(id: string, seasons: readonly number[] = [3, 2]): SeriesDetail {
  const episodes = seasons.flatMap((count, i) =>
    Array.from({ length: count }, (_, n) => episode(id, i + 1, n + 1)),
  );
  return {
    id,
    summary: {
      kind: 'series',
      id,
      name: `Series ${id}`,
      title: `Series ${id}`,
      categoryIds: ['30'],
      image: `http://provider.example:8080/images/series-${id}.jpg`,
    },
    seasons: seasons.map((_, i) => ({ number: i + 1 })),
    episodes,
    fetchedAt: 1,
  };
}

/**
 * An episode's record as the series page plays it (US-33): "Series 40 · S01E02", the series' ID,
 * `positionSec` of 3000 s (watched at 95 %), updated at `updatedAt`.
 */
export function played(
  at: Episode,
  positionSec: number,
  updatedAt: number,
  snapshot: Partial<ItemSnapshot> = {},
): Progress {
  const code = `S${String(at.season).padStart(2, '0')}E${String(at.number).padStart(2, '0')}`;
  return {
    itemKey: itemKeyOf(LIBRARY_KEY, 'episode', at.id),
    libraryKey: LIBRARY_KEY,
    kind: 'episode',
    positionSec,
    durationSec: 3000,
    seriesId: at.seriesId,
    snapshot: {
      title: `Series ${at.seriesId} · ${code}`,
      seriesId: at.seriesId,
      categoryIds: ['30'],
      ...snapshot,
    },
    watched: positionSec >= 2850,
    updatedAt,
  };
}

/** A stand-in CatalogueService: the live categories Home warms, and Up next's series details. */
export interface FakeCatalogue {
  readonly service: CatalogueService;
  readonly categories: Mock<(...args: unknown[]) => Promise<Cached<readonly never[]>>>;
  /** Answers from `details` at once; a series it doesn't hold fails, as a removed title does. */
  readonly seriesDetail: Mock<(id: string, o?: LoadOpts) => Promise<Cached<SeriesDetail>>>;
  readonly details: Map<string, SeriesDetail>;
  /** What a channel shows, by its ID; the rest have no programme (US-23). */
  readonly programmes: Map<string, readonly Programme[]>;
  readonly nowNext: Mock<
    (items: readonly ItemSummary[]) => Promise<ReadonlyMap<string, readonly Programme[]>>
  >;
  /** Tells the listeners, as the repository does after a revalidation. */
  revalidated(event: Revalidated): void;
}

/** What the catalogue says of a source without a category. */
export const NO_CATEGORIES: Cached<readonly never[]> = {
  data: [],
  fetchedAt: 1,
  stale: false,
  origin: 'cache',
};

export function fakeCatalogue(details: readonly SeriesDetail[] = []): FakeCatalogue {
  const categories = vi.fn<(...args: unknown[]) => Promise<Cached<readonly never[]>>>(() =>
    Promise.resolve(NO_CATEGORIES),
  );
  const known = new Map(details.map((detail) => [detail.id, detail]));
  const seriesDetail = vi.fn((id: string) => {
    const found = known.get(id);
    return found === undefined
      ? Promise.reject(fail('TITLE_REMOVED', 'load-detail'))
      : Promise.resolve({ data: found, fetchedAt: 1, stale: false, origin: 'cache' as const });
  });
  const programmes = new Map<string, readonly Programme[]>();
  const nowNext = vi.fn((items: readonly ItemSummary[]) =>
    Promise.resolve(
      new Map(
        items.map(({ id }): [string, readonly Programme[]] => [id, programmes.get(id) ?? []]),
      ),
    ),
  );
  const listeners = new Set<(event: Revalidated) => void>();
  const onRevalidated = (listener: (event: Revalidated) => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    service: { categories, seriesDetail, nowNext, onRevalidated } as unknown as CatalogueService,
    categories,
    seriesDetail,
    details: known,
    programmes,
    nowNext,
    revalidated(event) {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

/** A stand-in launcher: records what Home plays, and opens nothing. */
export function fakePlayer(): {
  readonly play: Mock<(nav: Navigation, ctx: PlayContext) => boolean>;
} {
  return { play: vi.fn<(nav: Navigation, ctx: PlayContext) => boolean>(() => true) };
}

type FakeOpener = {
  readonly open: Mock<HomeDeps['details']['movie']['open']>;
};
type FakeDetails = Readonly<Record<'movie' | 'series', FakeOpener>>;

/** The pages of a film and of a series: each opens its route, as US-27's and UI-15's do. */
export function fakeDetails(): FakeDetails {
  const opener = (path: string) => ({
    open: vi.fn<HomeDeps['details']['movie']['open']>((navigation, { id }, account) => {
      const own = account === undefined || account === ACCOUNT.id;
      // eslint-disable-next-line compat/compat -- the app's own Navigation, not the browser's
      return navigation.navigate(
        `${path}/${encodeURIComponent(id)}${own ? '' : `?acc=${account}`}`,
      );
    }),
  });
  return { movie: opener('/movie'), series: opener('/show') };
}

const HEADER_ACCOUNT: HeaderAccountView = {
  nickname: 'Living room',
  maskedHost: 'http://pro•••:8080',
  status: { state: 'active', expiresAt: 400 * 24 * 3_600_000, checkedAt: 0 },
  countdown: { band: 'later', minutesLeft: 400 * 24 * 60 },
  checking: false,
};

/** A page with a heading, for the routes Home opens (a detail page, a section). */
function page(title: string) {
  return defineScreen({
    createModel: () => ({ dispose: () => undefined }),
    View: () => <h1>{title}</h1>,
  });
}

/** What several saved accounts bring to Home: household.test-support.ts makes one. */
interface HouseholdParts {
  readonly first: { readonly library: FakeLibrary; readonly catalogue: FakeCatalogue };
  readonly pages: AccountPages;
  readonly across: AcrossAccounts;
  readonly home: HomeAccounts;
}

/** happy-dom's own controls on its window: `setViewport` resizes it and its media queries follow. */
interface HappyDomWindow {
  readonly happyDOM?: {
    setViewport(viewport: { readonly width: number; readonly height: number }): void;
  };
}

/** The windows of the touch layouts (05 §3.1), and happy-dom's own. */
const WINDOWS = {
  phone: { width: 412, height: 915 },
  fold: { width: 884, height: 1104 },
  side: { width: 882, height: 344 },
  default: { width: 1024, height: 768 },
} as const;

function setWindow(name: keyof typeof WINDOWS): void {
  (window as unknown as HappyDomWindow).happyDOM?.setViewport(WINDOWS[name]);
}

export interface HomeOptions extends LibraryContent {
  readonly mode?: UiMode;
  /** The touch layout; by default a phone held upright. */
  readonly screen?: 'phone' | 'fold' | 'side';
  /** The device's clock when Home opens; by default the epoch. */
  readonly at?: number;
  /** Which rows are in sight; by default all of them. */
  readonly observer?: typeof IntersectionObserver;
  /** What the channels show, by their ID (US-23). */
  readonly programmes?: Readonly<Record<string, readonly Programme[]>>;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** No LibraryService in the app's services (it failed to open). */
  readonly noLibrary?: boolean;
  /** The series details the catalogue answers with (Up next, US-34). */
  readonly seriesDetails?: readonly SeriesDetail[];
  /** A series' own page behind `/show/:id`, instead of a stand-in: where the focus lands on it. */
  readonly seriesPage?: boolean;
  /** Several saved accounts (US-69b), the first in use; its library and catalogue are the app's. */
  readonly household?: HouseholdParts;
  /** What leaves Salon: the platform's exit. */
  readonly exit?: () => boolean;
  /** The expiry line at the top of Home (US-09), as the root hands it. */
  readonly expiry?: ExpiryLineSlot;
  /** In a real browser, which lays the page out: no stand-in for its boxes (page.browser.test.tsx). */
  readonly laidOut?: boolean;
  /** The viewport every rail measures, in CSS px. */
  readonly viewport?: { readonly inline: number; readonly block: number };
}

export interface HomeHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly clock: ManualClock;
  readonly dom: Dom;
  readonly library: FakeLibrary;
  readonly catalogue: FakeCatalogue;
  readonly player: ReturnType<typeof fakePlayer>;
  /** What a favourite film or series was opened with. */
  readonly details: FakeDetails;
  readonly host: HTMLElement;
  /** A key pressed and let go at once. */
  press(action: InputAction): void;
  /** A key held for `ms`, which repeats meanwhile, then let go. */
  hold(action: InputAction, ms: number): void;
  /** The focused node's ID, the screen's scope written `s/`. */
  focused(): string | undefined;
  path(): string;
  heading(): string | undefined;
  /** The rows' titles and the tiles' title, top to bottom. */
  titles(): string[];
  /** The cards' titles in a row (`continue`, `channels`, `movies`, `series`), as rendered. */
  cards(row: string): string[];
  /** The accessible names of a row's painted cards (the TV's), in order. */
  names(row: string): string[];
  /** A card's button, by its title. */
  card(title: string): HTMLButtonElement;
  /** A row's painted cards (the TV's), in order: their accessible names, and their buttons. */
  painted(row: string): { readonly name: string; readonly button: HTMLButtonElement }[];
  /** The tiles' labels. */
  tiles(): string[];
  /** The row on the TV's table; the others are not drawn. */
  onTable(): string | undefined;
  /** What the TV's wall says: its title, then its lines. */
  wall(): string[];
  stop(): void;
}

/** A card's name: the kit's cards', and the page's own (page-card.tsx, page-evening.tsx). */
const TITLES = [cardStyles.title, pageStyles.cardName, pageStyles.nowTitle]
  .map((name) => `.${name ?? 'none'}`)
  .join(', ');

/** The TV's painted cards say their words in their accessible name alone, the title first. */
const PAINTED = 'li:not([hidden]) > button[data-part="card"]';
const plain = (words: string | null | undefined): string =>
  (words ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');
const nameOf = (card: Element): string => plain(card.getAttribute('aria-label'));

const running: HomeHarness[] = [];

/** Unmounts every harness the test started: `afterEach(stopHome)`. */
export function stopHome(): void {
  for (const harness of running.splice(0)) harness.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
  setWindow('default');
  vi.unstubAllGlobals();
}

/** The shell with the header and Home at `/home`, as the root wires them. */
export async function startHome(options: HomeOptions = {}): Promise<HomeHarness> {
  const dom =
    options.laidOut === true
      ? null
      : installDom(options.viewport?.inline ?? 1824, options.viewport?.block ?? 300);
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const follow = (event: FocusEvent): void => {
    if (event.target instanceof Element) engine.followDom(event.target);
  };
  document.addEventListener('focusin', follow);
  const ui = createUiMode({ detected: options.mode ?? 'tv' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  setWindow(options.mode === 'touch' ? (options.screen ?? 'phone') : 'default');
  // Without one every row is in sight.
  if (dom !== null) vi.stubGlobal('IntersectionObserver', options.observer);
  const clock = manualClock();
  clock.advance(options.at ?? 0);
  const { household } = options;
  const library = household?.first.library ?? fakeLibrary(options);
  const catalogue = household?.first.catalogue ?? fakeCatalogue(options.seriesDetails);
  for (const [id, shown] of Object.entries(options.programmes ?? {})) {
    catalogue.programmes.set(id, shown);
  }
  const player = fakePlayer();
  const details = fakeDetails();
  const account = writable<HomeAccount | null>(ACCOUNT);
  const routes: FeatureModule = {
    id: 'stand-ins',
    routes: [
      { pattern: '/welcome', topLevel: true, load: () => Promise.resolve(page('Login')) },
      { pattern: '/movie/:id', load: () => Promise.resolve(page('Film page')) },
      ...(options.seriesPage === true
        ? []
        : [{ pattern: '/show/:id', load: () => Promise.resolve(page('Series page')) }]),
    ],
  };
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui,
    features: [
      routes,
      ...(options.seriesPage === true
        ? [
            seriesDetailFeature({
              session: { active: writable({ ...ACCOUNT, libraryKey: LIBRARY_KEY }) },
              player,
            }),
          ]
        : []),
      homeFeature({
        account,
        player,
        details,
        ...(household === undefined ? {} : { accounts: household.home }),
        ...(options.expiry === undefined ? {} : { expiry: options.expiry }),
      }),
    ],
    ...(household === undefined ? {} : { accounts: household.pages }),
    root: '/home',
    header: {
      account: { active: writable(HEADER_ACCOUNT) },
    },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...(options.exit === undefined ? {} : { exit: options.exit }),
    services: {
      catalogue: catalogue.service,
      ...(options.noLibrary === true ? {} : { library: library.service }),
      ...(household === undefined ? {} : { across: household.across }),
    },
  });
  sync(() => shell.mount(host));
  await settle();
  const main = (): HTMLElement => {
    const found = host.querySelector('main');
    if (found === null) throw new Error('no main');
    return found;
  };
  const send = (action: InputAction, phase: InputEvent['phase'], heldMs = 0): void =>
    sync(() => void shell.handle({ action, phase, heldMs, at: 0, source: 'keys' }));
  const harness: HomeHarness = {
    shell,
    engine,
    clock,
    get dom() {
      if (dom === null) throw new Error('the boxes are the browser’s own');
      return dom;
    },
    library,
    catalogue,
    player,
    details,
    host,
    press(action) {
      send(action, 'down');
      send(action, 'up');
    },
    hold(action, ms) {
      send(action, 'down');
      for (let heldMs = 50; heldMs <= ms; heldMs += 50) send(action, 'repeat', heldMs);
      send(action, 'up', ms);
    },
    focused: () => engine.focused.get()?.id.replace(/^s\d+\//, 's/'),
    path: () => shell.context.navigation.path.get(),
    heading: () =>
      plain((main().querySelector('h1') ?? host.querySelector('h1'))?.textContent) || undefined,
    titles: () => [...main().querySelectorAll('h2')].map((h) => h.textContent ?? ''),
    cards(row) {
      const zone = main().querySelector(`[data-focus-id$="/row.${row}"]`);
      const painted = harness.names(row);
      if (painted.length > 0) return painted.map((name) => name.split(', ')[0] ?? '');
      return [...(zone?.querySelectorAll(TITLES) ?? [])].map((title) => title.textContent ?? '');
    },
    names: (row) => harness.painted(row).map(({ name }) => name),
    painted(row) {
      const zone = main().querySelector(`[data-focus-id$="/row.${row}"]`);
      const index = (button: Element) => Number(button.getAttribute('data-focus-index'));
      return [...(zone?.querySelectorAll<HTMLButtonElement>(PAINTED) ?? [])]
        .sort((a, b) => index(a) - index(b))
        .map((button) => ({ name: nameOf(button), button }));
    },
    card(title) {
      const found = [...main().querySelectorAll(TITLES)].find(
        (element) => element.textContent === title,
      );
      const button =
        found?.closest('button') ??
        [...main().querySelectorAll<HTMLButtonElement>(PAINTED)].find(
          (card) => nameOf(card).split(', ')[0] === title,
        );
      if (button === null || button === undefined) throw new Error(`no "${title}" card`);
      return button;
    },
    tiles: () =>
      [...main().querySelectorAll('[data-focus-id*="/tile."]')].map((t) => t.textContent ?? ''),
    onTable: () =>
      main().querySelector('[data-row-id][data-on]')?.getAttribute('data-row-id') ?? undefined,
    wall() {
      const title = host.querySelector('[data-focus-id$="/wall/says"] h1');
      return [...(title?.parentElement?.children ?? [])].map((each) => plain(each.textContent));
    },
    stop() {
      sync(() => shell.unmount());
      document.removeEventListener('focusin', follow);
      host.remove();
      dom?.restore();
    },
  };
  running.push(harness);
  return harness;
}
