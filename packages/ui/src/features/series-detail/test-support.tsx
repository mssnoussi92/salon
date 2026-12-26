// Test support for the series page's tests (US-33): the real shell, focus engine, Series grid
// (US-32), series page and player route (US-42), with a stand-in CatalogueService whose answers each
// test gives, a stand-in library (CORE-11b: badges, progress, resume points), a stand-in
// PlaybackController and a manual Clock (04 §6.2: tests never sleep). Placeholders only: the series
// and episodes have made-up IDs and names. Imported by tests only.
import type {
  BadgeIndex,
  CatalogueService,
  LibraryBadge,
  LibraryService,
  PlayabilityService,
  TrackService,
} from '@salon/core/app';
import {
  progressShare,
  progressStateOf,
  type Episode,
  type EpisodeProgress,
  type ItemKey,
  type ItemSummary,
  type SeriesDetail,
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
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import wallStyles from '../../shell/stage/wall.module.css';
import { warmUp } from '../../shell/test-support.tsx';
import type { AccountPages, AcrossAccounts } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { loadRace } from '../../virtual/virtual-view.tsx';
import { seriesFeature } from '../browse/index.ts';
import {
  ACCOUNT,
  fakeCatalogue,
  settle,
  sync,
  type FakeCatalogue,
} from '../browse/test-support.tsx';
import type { DetailAccount } from '../movie-detail/types.ts';
import { playerFeature } from '../player/index.ts';
import {
  fakePlayback,
  manualClock,
  type FakePlayback,
  type ManualClock,
} from '../player/test-support.tsx';
import type { SeriesDetailDeps } from './types.ts';
import { seriesDetailFeature, type SeriesDetailFeature } from './index.ts';

export { ACCOUNT, cached, categories, deferred, seriesList } from '../browse/test-support.tsx';
export { phone } from '../../shell/test-support.tsx';
export { settle, sync };

// The series page's chunk, with the grid's and the player's (registered by their supports), before
// the tests (CHORE-FLAKE-9).
warmUp(
  () => import('./series-detail-screen.tsx'),
  () => import('./tv-series.tsx'),
  () => import('./page-series.tsx'),
  () => import('../../shell/tv/tv-frame.tsx'),
  loadRace,
);

export interface ShowCatalogue extends FakeCatalogue {
  readonly seriesDetail: Mock<CatalogueService['seriesDetail']>;
}

/** Browse's stand-in catalogue, whose `seriesDetail` also waits until the test answers. */
export function showCatalogue(): ShowCatalogue {
  return {
    ...fakeCatalogue(),
    seriesDetail: vi.fn<CatalogueService['seriesDetail']>(() => new Promise(() => undefined)),
  };
}

/** A made-up episode: "Episode Title 2.4", 40 minutes, a plot and a still. */
export function episode(season: number, number: number, extra: Partial<Episode> = {}): Episode {
  return {
    id: `${String(season)}0${String(number)}`,
    seriesId: '42',
    season,
    number,
    title: `Episode Title ${String(season)}.${String(number)}`,
    container: 'mkv',
    durationSec: 2400,
    plot: `A made-up plot for episode ${String(number)}.`,
    image: `http://images.example/still/${String(season)}-${String(number)}.jpg`,
    ...extra,
  };
}

/** `count` episodes of one season, numbered from 1. */
export function season(number: number, count: number): Episode[] {
  return Array.from({ length: count }, (_, i) => episode(number, i + 1));
}

/** A series' detail as `get_series_info` gives it: seasons from its episodes' keys. */
export function showDetail(
  id: string,
  episodes: readonly Episode[],
  extra: Partial<SeriesDetail> = {},
): SeriesDetail {
  const numbers = [...new Set(episodes.map((e) => e.season))].sort((a, b) => a - b);
  return {
    id,
    plot: 'A made-up plot about an example household.',
    seasons: numbers.map((number) => ({ number })),
    episodes,
    fetchedAt: 0,
    ...extra,
  };
}

/** A series the grid would hand over: a year and a rating. */
export function chosenShow(id: string, extra: Partial<ItemSummary> = {}): ItemSummary {
  return {
    kind: 'series',
    id,
    name: `Series ${id}`,
    title: `Series ${id}`,
    year: 2016,
    rating: 8.14,
    image: `http://images.example/poster/${id}.jpg`,
    categoryIds: ['100'],
    ...extra,
  };
}

/** One progress record the stand-in library holds. */
export type Played = EpisodeProgress;

export interface FakeShowLibrary {
  readonly service: LibraryService;
  /** By ItemKey; set a new map to change what the library knows. */
  readonly records: WritableStore<ReadonlyMap<ItemKey, Played>>;
  readonly loaded: WritableStore<boolean>;
  readonly resumeAt: Mock<(key: ItemKey) => number | undefined>;
}

const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

/** The library's badges, progress and resume points over `records` (CORE-09a's rules). */
export function fakeShowLibrary(
  records: ReadonlyMap<ItemKey, Played> = new Map(),
): FakeShowLibrary {
  const store = writable(records);
  const loaded = writable(true);
  const badges = derived([store], ([known]): BadgeIndex => {
    const get = (key: ItemKey): LibraryBadge => {
      const record = known.get(key);
      if (record === undefined) return NO_BADGE;
      const progress = progressStateOf(record);
      const pct = progressShare(record.positionSec, record.durationSec);
      return pct === undefined || progress !== 'inProgress'
        ? { fav: false, progress }
        : { fav: false, progress, pct };
    };
    return { get, size: known.size };
  });
  const state = derived([loaded], ([done]) => ({ libraryKey: ACCOUNT.libraryKey, loaded: done }));
  const resumeAt = vi.fn((key: ItemKey) => {
    const record = store.get().get(key);
    if (record === undefined || progressStateOf(record) !== 'inProgress') return undefined;
    return record.positionSec;
  });
  const service = {
    badges,
    state,
    favourites: { live: writable([]), movie: writable([]), series: writable([]) },
    // A Progress as the repository keeps it: the record and its saved details.
    progressOf: (key: ItemKey) => {
      const record = store.get().get(key);
      return record === undefined ? undefined : { ...record, snapshot: { title: 'Episode' } };
    },
    resumeAt,
  } as unknown as LibraryService; // only what the grid and the page read
  return { service, records: store, loaded, resumeAt };
}

export interface Show {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly catalogue: ShowCatalogue;
  readonly playback: FakePlayback;
  readonly clock: ManualClock;
  readonly feature: SeriesDetailFeature;
  readonly active: WritableStore<DetailAccount | null>;
  readonly writes: string[];
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** OK pressed and let go. */
  ok(): Promise<void>;
  /** Opens `item`'s page as the grid does, and waits for it. */
  choose(item: ItemSummary): Promise<void>;
  /** Opens `path` and waits for its screen. */
  open(path: string): Promise<void>;
  /** A button anywhere on the page (dialogs included), by its words or accessible name. */
  button(text: string): HTMLButtonElement;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  index(): number | undefined;
  /** The screen's text and its frame's, without the dialogs'. */
  text(): string;
  /** What stands on the TV's wall, without the isolates. */
  wall(): string;
  /** The page's title: on the wall, or under the window on touch. */
  title(): string;
  /** The wall's lines of facts; on touch the page's one, its chips first. */
  facts(): string[];
  /** Opens "About this series" by its plot, says its text and leaves it open. */
  about(): Promise<string>;
  /** How high the TV's table stands (05 §3.2). */
  table(): string | null | undefined;
  stop(): void;
}

/** An element's text without the isolates, its non-breaking spaces as plain ones. */
const plain = (el: Element | null): string =>
  (el?.textContent ?? '').replace(/[\u2068\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');

const running: Show[] = [];

/** Unmounts every shell the test started: `afterEach(stopShows)`. */
export function stopShows(): void {
  for (const page of running.splice(0)) page.stop();
  document.body.replaceChildren();
}

export interface ShowOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** Set before the shell starts (the first request is made at mount). */
  readonly catalogue?: ShowCatalogue;
  readonly library?: LibraryService;
  /** The playability answers (US-43; US-28's badge on episode rows); none by default. */
  readonly playability?: PlayabilityService;
  /** The device's track rules (US-44a: "Subtitles may not show", US-29a's pages); none by default. */
  readonly tracks?: TrackService;
  /** The first screen: `/series` by default. */
  readonly root?: string;
  /** The saved accounts (US-69): a route may name another than `ACCOUNT`; none by default. */
  readonly accounts?: AccountPages;
  /** What they have together (US-69b): another server's library; none by default. */
  readonly across?: AcrossAccounts;
  /** `SeriesDetailDeps.sources` (US-71): none by default. */
  readonly sources?: SeriesDetailDeps['sources'];
}

/** The shell with Series at `/series`, the series page it opens, and the player. No header. */
export async function startShow(options: ShowOptions = {}): Promise<Show> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const active = writable<DetailAccount | null>(ACCOUNT);
  const catalogue = options.catalogue ?? showCatalogue();
  const playback = fakePlayback();
  const clock = manualClock();
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const uiMode = options.uiMode ?? 'desktop';
  const player = playerFeature({ uiMode, session: { active } });
  const feature = seriesDetailFeature({
    session: { active },
    player,
    ...(options.sources === undefined ? {} : { sources: options.sources }),
  });
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: uiMode }),
    features: [seriesFeature({ session: { active }, player, details: feature }), feature, player],
    // The pages have their words and keys on the frame (wall, title line, slot): it comes with the header.
    header: { account: { active: writable(null) } },
    root: options.root ?? '/series',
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
  const page: Show = {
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
    async ok() {
      page.press('ok');
      page.press('ok', 'up');
      await settle();
    },
    async choose(item) {
      sync(() => void feature.open(shell.context.navigation, item));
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
    title: () => plain(host.querySelector('main h1, [data-focus-id$="/wall/says"] h1')),
    facts: () =>
      [
        ...host.querySelectorAll(
          `[data-focus-id$="/wall/says"] .${wallStyles['facts'] ?? 'none'}, [data-focus-id$="/page"] h1 + p`,
        ),
      ].map(plain),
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
