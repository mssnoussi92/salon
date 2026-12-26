// Test support for the film detail page's tests (US-27): the real shell, focus engine, Movies grid
// (US-26), detail page and player route (US-42), with a stand-in CatalogueService whose answers each
// test gives, a stand-in PlaybackController and a manual Clock (04 §6.2: tests never sleep); and
// US-43's real RouteSelector over the capability table for a made-up device (US-28's badge).
// Placeholders only: the films have made-up IDs, names and people. Imported by tests only.
import {
  createCardCopies,
  listWith,
  type AccountSearch,
  type AccountView,
  type SourceFinder,
  createRouteSelector,
  createTrackService,
  type CatalogueService,
  type LibraryService,
  type OneLibrary,
  type OtherSourcesMode,
  type PlayabilityService,
  type RouteSelectorHandle,
  type TrackService,
} from '@salon/core/app';
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ItemSummary,
  type LibraryKey,
  type MovieDetail,
} from '@salon/core/domain';
import {
  writable,
  type DeviceFamily,
  type DeviceInfo,
  type EngineId,
  type InputAction,
  type InputEvent,
  type Logger,
  type PlayerEngineFactory,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { pseudoCatalogue } from '../../i18n/pseudo.ts';
import type { listsByTitle } from '../../shell/by-title.test-support.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import wallStyles from '../../shell/stage/wall.module.css';
import { warmUp } from '../../shell/test-support.tsx';
import type {
  AccountPages,
  AcrossAccounts,
  PageAccount,
  TogetherLists,
} from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { moviesFeature } from '../browse/index.ts';
import {
  ACCOUNT,
  fakeCatalogue,
  settle,
  sync,
  type FakeCatalogue,
} from '../browse/test-support.tsx';
import type { FilmList } from '../browse/types.ts';
import { playerFeature } from '../player/index.ts';
import {
  fakePlayback,
  manualClock,
  type FakePlayback,
  type ManualClock,
} from '../player/test-support.tsx';
import { movieDetailFeature, type MovieDetailFeature } from './index.ts';
import type { SourceLists } from './types.ts';
import type { DetailAccount, MovieDetailDeps } from './types.ts';

export { ACCOUNT, cached, categories, deferred, films } from '../browse/test-support.tsx';
export { phone } from '../../shell/test-support.tsx';
export { settle, sync };

// The film page's chunk, with the grid's and the player's (registered by their supports), before
// the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./movie-detail-screen.tsx'),
  () => import('./tv-film.tsx'),
  () => import('./page-film.tsx'),
  () => import('../../shell/tv/tv-frame.tsx'),
);

export interface DetailCatalogue extends FakeCatalogue {
  readonly movieDetail: Mock<CatalogueService['movieDetail']>;
}

/** Browse's stand-in catalogue, whose `movieDetail` also waits until the test answers. */
export function detailCatalogue(): DetailCatalogue {
  return {
    ...fakeCatalogue(),
    movieDetail: vi.fn<CatalogueService['movieDetail']>(() => new Promise(() => undefined)),
  };
}

/** Another saved account, on another provider's host (US-69). */
export const OTHER: PageAccount = {
  id: accountIdFromBytes(new Array<number>(16).fill(7)),
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'other.example', port: 8080 }),
  ),
};

/** One saved account of `fakePages`. */
export interface SavedPage extends PageAccount {
  readonly nickname: string;
  readonly catalogue: CatalogueService;
  /** What its last check said, in epoch ms. */
  readonly expiresAt?: number;
}

/** The saved accounts as the root gives them to the pages (US-69), the first in use. */
export function fakePages(
  saved: readonly SavedPage[],
): AccountPages & { readonly together: WritableStore<boolean>; remove(id: AccountId): void } {
  const list = writable<ReturnType<AccountPages['list']['get']>>(
    saved.map(({ id, nickname, expiresAt }, i) => ({
      id,
      nickname,
      status: { state: 'active', checkedAt: 0, ...(expiresAt === undefined ? {} : { expiresAt }) },
      isActive: i === 0,
    })),
  );
  const known = (id: string): SavedPage | undefined =>
    list.get().some((each) => each.id === id) ? saved.find((each) => each.id === id) : undefined;
  return {
    list,
    together: writable(true),
    find: (id) => known(id) ?? null,
    catalogue(id) {
      const account = known(id);
      if (account === undefined) throw new Error('not saved');
      return account.catalogue;
    },
    replace: (id) => `/accounts/${id}/replace`,
    status: (id) => `/accounts/${id}`,
    remove: (id) => list.set(list.get().filter((each) => each.id !== id)),
  };
}

/**
 * What the accounts have together, as the root brings it (US-69b), for the pages: `other` is the
 * library of `OTHER`'s server. `byTitle`: the libraries by title (US-71), under All accounts. `works: false`: its chunk doesn't load.
 */
export function fakeAcross(
  other: OneLibrary,
  o: { works?: boolean; byTitle?: ReturnType<typeof listsByTitle> } = {},
) {
  const of = vi.fn((libraryKey: LibraryKey): OneLibrary => {
    if (libraryKey !== OTHER.libraryKey) throw new Error('not the other server');
    return other;
  });
  const lists = {
    byTitle: writable(false),
    library: { of },
    ...o.byTitle,
    languages: { of: () => ({}) },
  } as unknown as TogetherLists; // only what the pages read
  let loaded: TogetherLists | null = null;
  const across: AcrossAccounts = {
    load() {
      if (o.works !== false) loaded = lists;
      return Promise.resolve(loaded);
    },
    loaded: () => loaded,
    missing: () => loaded === null,
  };
  return { across, of };
}

/** The other sources' parts for the pages (US-71): the core's own list, over a finder a test answers. */
export function sourceLists(
  accounts: readonly SavedPage[],
  o: {
    readonly mode?: OtherSourcesMode;
    readonly versionInstead?: SourceLists['versionInstead'];
    readonly hasPlayed?: SourceLists['hasPlayed'];
  } = {},
) {
  const results = writable<readonly AccountSearch[]>([]);
  const find = vi.fn<SourceFinder['find']>(() => ({ results, done: new Promise(() => undefined) }));
  const views = writable(
    accounts.map(({ id, nickname }, order) => ({
      id,
      nickname,
      order,
      status: { state: 'active' },
      countdown: { band: 'none' },
    })) as unknown as readonly AccountView[], // only what the list reads
  );
  const mode = writable<OtherSourcesMode>(o.mode ?? 'auto');
  const lists: SourceLists = {
    mode,
    versionInstead: o.versionInstead ?? (() => null),
    hasPlayed: o.hasPlayed ?? (() => false),
    listWith,
    copies: (card, open) =>
      createCardCopies({ accounts: views, finder: { find } }, card, open, {
        accounts: accounts.map(({ id }) => id),
        languages: [],
      }),
  };
  return { results, find, mode, load: () => Promise.resolve(lists) };
}

/** A film's detail as `get_vod_info` gives it, with made-up words. */
export function detail(id: string, extra: Partial<MovieDetail> = {}): MovieDetail {
  return {
    id,
    plot: 'A made-up plot about an example family.',
    genre: 'Drama, Comedy',
    durationSec: 6120,
    cast: 'Example Person, Other Example Person',
    director: 'Example Director',
    tags: [],
    ...extra,
  };
}

/** A film the grid would hand over: a year and a rating. */
export function chosenFilm(id: string, extra: Partial<ItemSummary> = {}): ItemSummary {
  return {
    kind: 'movie',
    id,
    name: `Film ${id}`,
    title: `Film ${id}`,
    year: 2021,
    rating: 7.24,
    image: `http://images.example/poster/${id}.jpg`,
    categoryIds: ['100'],
    container: 'mp4',
    ...extra,
  };
}

/** The grid a film was chosen in, as it hands it over (US-70). */
export const listOf = (items: readonly ItemSummary[], index = 0): FilmList => ({
  listId: 'category-100',
  entries: items.map((item) => ({
    itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', item.id),
    item,
  })),
  index,
});

type Answer = '' | 'maybe' | 'probably';

/** What desktop Chromium answers `canPlayType` (US-43's measure): MP4 and Matroska yes, AVI no. */
export const CHROMIUM_SAYS: Readonly<Record<string, Answer>> = {
  'video/mp4': 'maybe',
  'video/x-matroska': 'maybe',
  'video/mp2t': '',
  'application/vnd.apple.mpegurl': 'maybe',
  'video/x-msvideo': '',
};

const SILENT: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/**
 * US-44a's TrackService for a device whose engine can't show the subtitle tracks of `gaps` (the
 * capability data's default is MKV everywhere, G0-18 UNVERIFIED).
 */
export function trackService(gaps: readonly string[] = ['mkv']): TrackService {
  return createTrackService({ clock: manualClock(), log: SILENT, subtitleGaps: gaps });
}

const engine = (id: EngineId): PlayerEngineFactory => ({
  id,
  presentation: 'embedded',
  isAvailable: () => true,
  create: () => Promise.reject(new Error('not in the page tests')),
});

/**
 * US-43's RouteSelector for a made-up device of `family` whose element answers `says`, over the
 * app's capability table, with both engines and no library (learned failures last for the test).
 */
export function routeSelector(
  family: DeviceFamily = 'desktop-chromium',
  says: Readonly<Record<string, Answer>> = CHROMIUM_SAYS,
): RouteSelectorHandle {
  const device: DeviceInfo = {
    family,
    engine: { name: family.startsWith('ios') ? 'webkit' : 'chromium', major: 120 },
    uiModeHint: 'desktop',
    screen: { w: 1920, h: 1080, dpr: 1 },
    secureContext: false,
    userAgent: 'test',
    canPlayType: (mime) => says[mime] ?? '',
  };
  return createRouteSelector({
    device,
    profile: capabilityProfileFor(device),
    dataVersion: CAPABILITY_TABLE.dataVersion,
    engines: [engine('html5'), engine('hlsjs')],
    clock: manualClock(),
    log: SILENT,
  });
}

export interface Detail {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly catalogue: DetailCatalogue;
  readonly playback: FakePlayback;
  readonly clock: ManualClock;
  readonly feature: MovieDetailFeature;
  readonly active: WritableStore<DetailAccount | null>;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** Opens `item`'s page as the grid does, with the list it was chosen in, and waits for it. */
  choose(item: ItemSummary, list?: FilmList): Promise<void>;
  /** Opens `path` and waits for its screen. */
  open(path: string): Promise<void>;
  /** A button anywhere on the page (dialogs included), by its words or accessible name. */
  button(text: string): HTMLButtonElement;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  index(): number | undefined;
  /** The screen's text and its frame's, without the dialogs'. */
  text(): string;
  /** The page's title: on the wall, or under the window on touch; null while it waits. */
  title(): string | null;
  /** Its line of facts, on touch the parts it is made of. */
  facts(): string;
  /** What stands on the wall, without the isolates. */
  wall(): string;
  /** Opens "About this film" by its plot, says its text and leaves it open. */
  about(): Promise<string>;
  /** How high the TV's table stands (05 §3.2). */
  table(): string | null | undefined;
  stop(): void;
}

/** An element's text without the isolates, its non-breaking spaces as plain ones. */
const plain = (el: Element | null): string =>
  (el?.textContent ?? '').replace(/[\u2068\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');

const running: Detail[] = [];

/** Unmounts every shell the test started: `afterEach(stopDetails)`. */
export function stopDetails(): void {
  for (const page of running.splice(0)) page.stop();
  document.body.replaceChildren();
}

export interface DetailOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** The pseudo-locale: every text 35 % longer (US-61 AC1). */
  readonly pseudo?: boolean;
  /** Set before the shell starts (the first request is made at mount). */
  readonly catalogue?: DetailCatalogue;
  /** The library (CORE-11b): the page's ☆ Favourite (US-39); none by default. */
  readonly library?: LibraryService;
  /** The playability answers (US-43; US-28's badge); none by default. */
  readonly playability?: PlayabilityService;
  /** The device's track rules (US-44a: "Subtitles may not show", US-29a's pages); none by default. */
  readonly tracks?: TrackService;
  /** The first screen: `/movies` by default. */
  readonly root?: string;
  /** The saved accounts (US-69): a route may name another than `ACCOUNT`; none by default. */
  readonly accounts?: AccountPages;
  /** What they have together (US-69b): another server's library; none by default. */
  readonly across?: AcrossAccounts;
  /** `MovieDetailDeps.sources` (US-71): none by default. */
  readonly sources?: MovieDetailDeps['sources'];
}

/** The shell with Movies at `/movies`, the film detail it opens, and the player. No header. */
export async function startDetail(options: DetailOptions = {}): Promise<Detail> {
  const i18n = await createI18n({
    deviceLanguage: options.locale ?? 'en-GB',
    ...(options.pseudo === true ? { pseudo: pseudoCatalogue } : {}),
  });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const active = writable<DetailAccount | null>(ACCOUNT);
  const catalogue = options.catalogue ?? detailCatalogue();
  const clock = manualClock();
  const playback = fakePlayback(clock);
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const uiMode = options.uiMode ?? 'desktop';
  const player = playerFeature({ uiMode, session: { active } });
  const feature = movieDetailFeature({
    session: { active },
    player,
    ...(options.sources === undefined ? {} : { sources: options.sources }),
  });
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: uiMode }),
    features: [moviesFeature({ session: { active }, player, details: feature }), feature, player],
    // The pages have their words and keys on the frame (wall, title line, slot): it comes with the header.
    header: { account: { active: writable(null) } },
    root: options.root ?? '/movies',
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: {
      catalogue,
      playback,
      ...(options.library === undefined ? {} : { library: options.library }),
      ...(options.across === undefined ? {} : { across: options.across }),
      ...(options.playability === undefined ? {} : { playability: options.playability }),
      ...(options.tracks === undefined ? {} : { tracks: options.tracks }),
    },
    video: { element: document.createElement('video') },
    ...(options.accounts === undefined ? {} : { accounts: options.accounts }),
  });
  sync(() => shell.mount(host));
  await settle();
  const page: Detail = {
    shell,
    engine,
    host,
    catalogue,
    playback,
    clock,
    feature,
    active,
    writes,
    press(action, phase = 'down') {
      sync(() => {
        shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
      });
    },
    async choose(item, list) {
      sync(() => void feature.open(shell.context.navigation, item, undefined, list));
      await settle();
    },
    async open(path) {
      sync(() => void shell.context.navigation.navigate(path));
      await settle();
    },
    button(text) {
      const found = [...document.querySelectorAll('button')].find(
        (button) =>
          button.textContent?.trim() === text || button.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    index: () => engine.focused.get()?.index,
    text: () => host.textContent ?? '',
    title: () => plain(host.querySelector('main h1, [data-focus-id$="/wall/says"] h1')) || null,
    facts: () =>
      plain(
        host.querySelector(
          `[data-focus-id$="/wall/says"] .${wallStyles['facts'] ?? 'none'}, [data-focus-id$="/page"] h1 + p`,
        ),
      ),
    async about() {
      sync(() => host.querySelector<HTMLElement>('[data-focus-id$="/plot"]')?.click());
      await settle();
      return plain(document.querySelector('[role="dialog"]'));
    },
    wall: () =>
      [...host.querySelectorAll('[data-focus-id$="/wall/says"] > *')]
        .map((part) => part.textContent ?? '')
        .join(' | ')
        .replace(/[\u2068\u2069]/g, ''),
    table: () => host.querySelector('[data-top]')?.getAttribute('data-top'),
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(page);
  return page;
}
