// The LibraryService (CORE-11b) over CORE-08's salon-library on the in-memory storage, with the
// real ContentLanguageService (CORE-18b) for the visibility rule: the host's library read once,
// favourites in the order added, the O(1) badge index, paced progress writes, Continue watching,
// removals, the adult switch, failed reads and writes, and the page session. Placeholders only.
import { describe, expect, it, vi } from 'vitest';
import { failureOf, flush as settle } from '../../data/catalogue.test-support.ts';
import {
  fail,
  itemKeyOf,
  type Category,
  type ItemKey,
  type ItemSnapshot,
  type LastChannel,
  type LibraryKey,
  type LibrarySnapshot,
  type ProgressInput,
} from '../../domain/index.ts';
import {
  writable,
  type Lifecycle,
  type LifecycleEvent,
  type WritableStore,
} from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type {
  ActiveLibrary,
  ContentLanguageService,
  ContentLanguageState,
} from '../languages/types.ts';
import {
  LIBRARY,
  OTHER_LIBRARY,
  episodeAt,
  openTestLibrary,
  snapshotOf,
  type TestLibrary,
} from './library.test-support.ts';
import {
  CONTINUE_WATCHING_LIMIT,
  PROGRESS_WRITE_GAP_MS,
  createLibraryService,
} from './library-service.ts';
import type { LibraryService, LibraryServiceDeps } from './service-types.ts';

const filmKey = (id: string, libraryKey: LibraryKey = LIBRARY): ItemKey =>
  itemKeyOf(libraryKey, 'movie', id);

/** A film's progress at `positionSec` of `durationSec` (null: no duration known). */
function filmAt(
  id: string,
  positionSec: number,
  durationSec: number | null = 1000,
  libraryKey: LibraryKey = LIBRARY,
  snapshot: Partial<ItemSnapshot> = {},
): ProgressInput {
  return {
    itemKey: filmKey(id, libraryKey),
    libraryKey,
    kind: 'movie',
    positionSec,
    ...(durationSec === null ? {} : { durationSec }),
    snapshot: { title: `Example ${id}`, ...snapshot },
  };
}

/** A favourite's argument with extra snapshot fields. */
function favourite(
  kind: 'live' | 'movie' | 'series',
  id: string,
  snapshot: Partial<ItemSnapshot> = {},
  libraryKey: LibraryKey = LIBRARY,
): LibrarySnapshot {
  const base = snapshotOf(kind, id, libraryKey);
  return { ...base, snapshot: { ...base.snapshot, ...snapshot } };
}

interface FakeLifecycle extends Pick<Lifecycle, 'on'> {
  fire(event: LifecycleEvent): void;
  readonly count: () => number;
}

function fakeLifecycle(): FakeLifecycle {
  let listeners: { event: LifecycleEvent; fn: () => void }[] = [];
  return {
    on(event, fn) {
      const entry = { event, fn };
      listeners.push(entry);
      return () => {
        listeners = listeners.filter((l) => l !== entry);
      };
    },
    fire(event) {
      for (const l of listeners) if (l.event === event) l.fn();
    },
    count: () => listeners.length,
  };
}

interface Setup extends TestLibrary {
  readonly active: WritableStore<ActiveLibrary | null>;
  readonly languages: ContentLanguageService;
  readonly service: LibraryService;
  /** The channel watched last on the device. */
  readonly watched: WritableStore<LastChannel | null>;
  readonly lifecycle: FakeLifecycle;
  readonly saved: () => Promise<ProgressInput[]>;
}

interface SetupOptions {
  /** Records written before the service starts. */
  readonly seed?: (lib: TestLibrary) => Promise<void>;
  /** Replaces methods of the repository the service uses. */
  readonly library?: (lib: TestLibrary) => Partial<NonNullable<LibraryServiceDeps['library']>>;
  /** The page session: no `salon-library`. */
  readonly noLibrary?: boolean;
  /** Waits for the first read (default). */
  readonly ready?: boolean;
}

async function setup(o: SetupOptions = {}): Promise<Setup> {
  const lib = await openTestLibrary();
  await o.seed?.(lib);
  const active = writable<ActiveLibrary | null>({ libraryKey: LIBRARY });
  const languages = createContentLanguageService({
    active,
    library: lib.repo,
    catalogue: { categories: vi.fn() },
    clock: lib.clock,
    log: lib.log,
  });
  await languages.ready();
  const lifecycle = fakeLifecycle();
  const watched = writable<LastChannel | null>(null);
  const service = createLibraryService({
    active,
    lastChannel: watched,
    ...(o.noLibrary === true ? {} : { library: { ...lib.repo, ...o.library?.(lib) } }),
    languages,
    clock: lib.clock,
    log: lib.log,
    lifecycle,
  });
  if (o.ready !== false) await service.ready();
  const saved = (): Promise<ProgressInput[]> => lib.repo.progress(LIBRARY);
  return { ...lib, active, languages, service, watched, lifecycle, saved };
}

const titles = (rows: readonly { readonly snapshot: ItemSnapshot }[]): string[] =>
  rows.map((row) => row.snapshot.title);

describe('the active host’s library (LIB-05, US-16 AC4)', () => {
  it('reads the favourites and the progress once, and keeps them in memory', async () => {
    const reads = { favourites: 0, progress: 0 };
    const { service } = await setup({
      seed: async ({ repo }) => {
        await repo.setFavourite(favourite('live', '1'), true);
        await repo.saveProgress(filmAt('2', 300));
      },
      library: ({ repo }) => ({
        favourites: (...args) => {
          reads.favourites += 1;
          return repo.favourites(...args);
        },
        progress: (...args) => {
          reads.progress += 1;
          return repo.progress(...args);
        },
      }),
    });
    expect(service.state.get()).toEqual({ libraryKey: LIBRARY, loaded: true });
    expect(titles(service.favourites.live.get())).toEqual(['Example 1']);
    expect(titles(service.continueWatching.get())).toEqual(['Example 2']);
    expect(service.isFavourite(itemKeyOf(LIBRARY, 'live', '1'))).toBe(true);
    expect(service.progressOf(filmKey('2'))?.positionSec).toBe(300);
    expect(reads).toEqual({ favourites: 1, progress: 1 });
  });

  it('another account on the same host keeps it; another host reads its own', async () => {
    const { service, active } = await setup({
      seed: async ({ repo }) => {
        await repo.setFavourite(favourite('movie', '1'), true);
        await repo.setFavourite(favourite('movie', '2', {}, OTHER_LIBRARY), true);
      },
    });
    active.set({ libraryKey: LIBRARY });
    expect(titles(service.favourites.movie.get())).toEqual(['Example 1']);
    active.set({ libraryKey: OTHER_LIBRARY });
    expect(service.state.get()).toEqual({ libraryKey: OTHER_LIBRARY, loaded: false });
    expect(service.favourites.movie.get()).toEqual([]);
    await service.ready();
    expect(titles(service.favourites.movie.get())).toEqual(['Example 2']);
    active.set(null);
    expect(service.state.get()).toEqual({ libraryKey: null, loaded: true });
    expect(service.favourites.movie.get()).toEqual([]);
    expect(service.badges.get().size).toBe(0);
  });

  it('a read for a host left before it ended is dropped', async () => {
    const { service, active } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.setFavourite(favourite('movie', '1'), true);
      },
    });
    active.set({ libraryKey: OTHER_LIBRARY });
    await service.ready();
    await settle();
    expect(service.state.get()).toEqual({ libraryKey: OTHER_LIBRARY, loaded: true });
    expect(service.favourites.movie.get()).toEqual([]);
  });

  it('a read that fails leaves an empty library and logs only a code', async () => {
    const lib = await openTestLibrary();
    await lib.repo.setFavourite(favourite('movie', '1'), true);
    lib.storage.failReads = true;
    const active = writable<ActiveLibrary | null>({ libraryKey: LIBRARY });
    const service = createLibraryService({
      active,
      library: lib.repo,
      languages: {
        state: writable(languageState()),
        isRecordVisible: () => true,
        setShowAdult: vi.fn(),
      },
      clock: lib.clock,
      log: lib.log,
    });
    await expect(service.ready()).resolves.toBeUndefined();
    expect(service.state.get().loaded).toBe(true);
    expect(service.favourites.movie.get()).toEqual([]);
    expect(lib.log.find('could not be read')).toEqual([
      expect.objectContaining({ level: 'warn', fields: { code: 'UNKNOWN' } }),
    ]);
  });

  it('the page session (no salon-library) keeps the library for the page', async () => {
    const { service } = await setup({ noLibrary: true });
    expect(service.state.get()).toEqual({ libraryKey: LIBRARY, loaded: true });
    await service.setFavourite(favourite('series', '1'), true);
    service.recordProgress(filmAt('2', 300));
    await service.flush();
    expect(titles(service.favourites.series.get())).toEqual(['Example 1']);
    expect(service.resumeAt(filmKey('2'))).toBe(300);
    await service.removeProgress(filmKey('2'));
    await service.clearProgress();
    expect(service.continueWatching.get()).toEqual([]);
  });
});

function languageState(): ContentLanguageState {
  return {
    libraryKey: LIBRARY,
    loaded: true,
    selection: null,
    showAdult: false,
    overrides: { live: [], movie: [], series: [] },
  };
}

describe('favourites (LIB-01; US-25 AC2, AC3; US-39 AC2)', () => {
  it('keep the order they were added in, per section; one removed and added again goes last', async () => {
    const { service, clock } = await setup();
    for (const id of ['1', '2', '3']) {
      await service.setFavourite(favourite('live', id), true);
      clock.advance(1);
    }
    await service.setFavourite(favourite('movie', '4'), true);
    expect(titles(service.favourites.live.get())).toEqual(['Example 1', 'Example 2', 'Example 3']);
    expect(titles(service.favourites.movie.get())).toEqual(['Example 4']);
    await service.setFavourite(favourite('live', '1'), false);
    clock.advance(1);
    await service.setFavourite(favourite('live', '1'), true);
    expect(titles(service.favourites.live.get())).toEqual(['Example 2', 'Example 3', 'Example 1']);
  });

  it('survive a restart: a new service reads them back (US-25 AC3)', async () => {
    const first = await setup();
    await first.service.setFavourite(
      favourite('series', '1', { image: 'http://img.example/1.jpg' }),
      true,
    );
    const again = createLibraryService({
      active: first.active,
      library: first.repo,
      languages: first.languages,
      clock: first.clock,
      log: first.log,
    });
    await again.ready();
    expect(again.favourites.series.get()).toEqual([
      expect.objectContaining({
        kind: 'series',
        snapshot: { title: 'Example 1', image: 'http://img.example/1.jpg' },
      }),
    ]);
  });

  it('starred again without its backdrop, it keeps the one a page wrote (CORE-11e)', async () => {
    const { service, repo } = await setup();
    const backdrop = 'http://img.example/wide/1.jpg';
    await service.setFavourite(favourite('movie', '1', { backdrop }), true);
    await service.setFavourite(favourite('movie', '1', { year: 2020 }), true);
    const snapshot = { title: 'Example 1', year: 2020, backdrop };
    expect(service.favourites.movie.get()[0]?.snapshot).toEqual(snapshot);
    expect((await repo.favourites(LIBRARY))[0]?.snapshot).toEqual(snapshot);
  });

  it('the star toggles, and resolves with the new state', async () => {
    const { service } = await setup();
    const item = favourite('live', '7');
    await expect(service.toggleFavourite(item)).resolves.toBe(true);
    expect(service.isFavourite(item.itemKey)).toBe(true);
    expect(service.badges.get().get(item.itemKey)).toEqual({ fav: true, progress: 'none' });
    await expect(service.toggleFavourite(item)).resolves.toBe(false);
    expect(service.isFavourite(item.itemKey)).toBe(false);
    expect(service.badges.get().get(item.itemKey)).toEqual({ fav: false, progress: 'none' });
  });

  it('a change applies at once; a write that fails puts the old value back', async () => {
    let release: (() => void) | undefined;
    const { service, log } = await setup({
      library: () => ({
        setFavourite: () =>
          new Promise<void>((_resolve, reject) => {
            release = () => reject(fail('STORAGE_FULL', 'save-library'));
          }),
      }),
    });
    const item = favourite('movie', '1');
    const pending = service.setFavourite(item, true);
    await settle();
    expect(service.isFavourite(item.itemKey)).toBe(true);
    release?.();
    expect(await failureOf(pending)).toMatchObject({ code: 'STORAGE_FULL', op: 'save-library' });
    expect(service.isFavourite(item.itemKey)).toBe(false);
    expect(log.find('favourite could not be saved')).toEqual([
      expect.objectContaining({ fields: { code: 'STORAGE_FULL', kind: 'movie' } }),
    ]);
  });

  it('a failed write keeps a newer change', async () => {
    const calls: ((ok: boolean) => void)[] = [];
    const { service } = await setup({
      library: () => ({
        setFavourite: () =>
          new Promise<void>((resolve, reject) => {
            calls.push((ok) => (ok ? resolve() : reject(fail('UNKNOWN', 'save-library'))));
          }),
      }),
    });
    const item = favourite('movie', '1');
    const first = service.setFavourite(item, true);
    await settle();
    const second = service.setFavourite(item, false);
    await settle();
    calls[0]?.(false);
    await expect(first).rejects.toBeDefined();
    expect(service.isFavourite(item.itemKey)).toBe(false);
    await settle();
    calls[1]?.(true);
    await second;
    expect(service.isFavourite(item.itemKey)).toBe(false);
  });

  it('refuses a record whose key names another host or kind', async () => {
    const { service } = await setup();
    const wrong = { ...favourite('movie', '1'), kind: 'series' as const };
    expect(await failureOf(service.setFavourite(wrong, true))).toMatchObject({
      code: 'UNKNOWN',
      op: 'save-library',
    });
    const noTitle = { ...favourite('movie', '1'), snapshot: {} as ItemSnapshot };
    await expect(service.setFavourite(noTitle, true)).rejects.toBeDefined();
    expect(service.favourites.movie.get()).toEqual([]);
  });

  it('an item of another host is stored there, not shown here', async () => {
    const { service, repo } = await setup();
    await service.setFavourite(favourite('movie', '1', {}, OTHER_LIBRARY), true);
    expect(service.favourites.movie.get()).toEqual([]);
    expect(titles(await repo.favourites(OTHER_LIBRARY))).toEqual(['Example 1']);
  });

  it('a change made while the host is read waits for the read', async () => {
    const { service } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.setFavourite(favourite('movie', '1'), true);
      },
    });
    await expect(service.toggleFavourite(favourite('movie', '1'))).resolves.toBe(false);
    expect(service.favourites.movie.get()).toEqual([]);
  });

  it('with no active account a favourite is stored for its host, and shown once it is active', async () => {
    const { service, active } = await setup();
    active.set(null);
    await expect(service.toggleFavourite(favourite('movie', '1'))).resolves.toBe(true);
    expect(service.isFavourite(filmKey('1'))).toBe(false);
    active.set({ libraryKey: LIBRARY });
    await service.ready();
    expect(service.isFavourite(filmKey('1'))).toBe(true);
  });
});

describe('the badge index (03 §3.5; US-31 AC1)', () => {
  it('gives the star, the bar with its share, the tick, or nothing', async () => {
    const { service } = await setup();
    service.recordProgress(filmAt('1', 250));
    service.recordProgress(filmAt('2', 960));
    service.recordProgress(filmAt('3', 60));
    service.recordProgress(filmAt('4', 600, null));
    await service.setFavourite(favourite('movie', '2'), true);
    const index = service.badges.get();
    expect(index.get(filmKey('1'))).toEqual({ fav: false, progress: 'inProgress', pct: 0.25 });
    expect(index.get(filmKey('2'))).toEqual({ fav: true, progress: 'watched' });
    expect(index.get(filmKey('3'))).toEqual({ fav: false, progress: 'none' });
    expect(index.get(filmKey('4'))).toEqual({ fav: false, progress: 'inProgress' });
    expect(index.get(filmKey('9'))).toEqual({ fav: false, progress: 'none' });
    expect(index.size).toBe(3);
  });

  it('the duration of the snapshot counts when the record has none', async () => {
    const { service } = await setup();
    service.recordProgress(filmAt('1', 500, null, LIBRARY, { durationSec: 2000 }));
    expect(service.badges.get().get(filmKey('1'))).toEqual({
      fav: false,
      progress: 'inProgress',
      pct: 0.25,
    });
  });

  it('changes only when a badge does, not at every position saved', async () => {
    const { service, clock } = await setup();
    const seen = vi.fn();
    service.badges.subscribe(seen);
    service.recordProgress(filmAt('1', 100, 10_000));
    expect(seen).toHaveBeenCalledTimes(1);
    clock.advance(PROGRESS_WRITE_GAP_MS);
    service.recordProgress(filmAt('1', 102, 10_000));
    expect(seen).toHaveBeenCalledTimes(1);
    service.recordProgress(filmAt('1', 200, 10_000));
    expect(seen).toHaveBeenCalledTimes(2);
    expect(service.badges.get().get(filmKey('1')).pct).toBe(0.02);
  });
});

describe('progress (LIB-02; US-40 AC1, AC5; 03 §4.6)', () => {
  it('the first position is stored at once; then at most one write per item per 5 s, the latest winning', async () => {
    const saveProgress = vi.fn<(input: ProgressInput) => Promise<void>>(() => Promise.resolve());
    const { service, clock } = await setup({ library: () => ({ saveProgress }) });
    service.recordProgress(filmAt('1', 100));
    service.recordProgress(filmAt('2', 100));
    await settle();
    expect(saveProgress).toHaveBeenCalledTimes(2);
    clock.advance(1000);
    service.recordProgress(filmAt('1', 110));
    service.recordProgress(filmAt('1', 120));
    await settle();
    expect(saveProgress).toHaveBeenCalledTimes(2);
    expect(service.resumeAt(filmKey('1'))).toBe(120);
    clock.advance(PROGRESS_WRITE_GAP_MS - 1000);
    await settle();
    expect(saveProgress).toHaveBeenCalledTimes(3);
    expect(saveProgress.mock.calls[2]?.[0]).toMatchObject({ positionSec: 120 });
    clock.advance(PROGRESS_WRITE_GAP_MS);
    await settle();
    expect(saveProgress).toHaveBeenCalledTimes(3);
    service.recordProgress(filmAt('1', 130));
    await settle();
    expect(saveProgress).toHaveBeenCalledTimes(4);
  });

  it('flush stores what waits at once (pause, Back, error, hidden), and resolves when stored', async () => {
    const { service, clock, saved } = await setup();
    service.recordProgress(filmAt('1', 100));
    clock.advance(1000);
    service.recordProgress(filmAt('1', 300));
    await service.flush();
    expect((await saved()).map((p) => p.positionSec)).toEqual([300]);
    clock.advance(PROGRESS_WRITE_GAP_MS);
    await settle();
    expect((await saved()).map((p) => p.positionSec)).toEqual([300]);
  });

  it('the page’s hidden and frozen flush too', async () => {
    const { service, clock, saved, lifecycle } = await setup();
    service.recordProgress(filmAt('1', 100));
    clock.advance(1000);
    service.recordProgress(filmAt('1', 200));
    lifecycle.fire('hidden');
    await settle();
    expect((await saved())[0]?.positionSec).toBe(200);
    clock.advance(1000);
    service.recordProgress(filmAt('1', 250));
    lifecycle.fire('frozen');
    await settle();
    expect((await saved())[0]?.positionSec).toBe(250);
    lifecycle.fire('visible');
    service.dispose();
    expect(lifecycle.count()).toBe(0);
  });

  it('an item played to the end is stored as watched, with or without a duration', async () => {
    const { service, saved } = await setup();
    service.recordProgress(filmAt('1', 900), { ended: true });
    service.recordProgress(filmAt('2', 1500, null), { ended: true });
    service.recordProgress(filmAt('3', 0, null), { ended: true });
    await service.flush();
    const byId = new Map((await saved()).map((p) => [p.itemKey, p]));
    expect(byId.get(filmKey('1'))).toMatchObject({ positionSec: 1000, watched: true });
    expect(byId.get(filmKey('2'))).toMatchObject({ positionSec: 1500, durationSec: 1500 });
    expect(byId.get(filmKey('2'))).toMatchObject({ watched: true });
    expect(byId.get(filmKey('3'))).toMatchObject({ watched: false });
    expect(service.badges.get().get(filmKey('1')).progress).toBe('watched');
  });

  it('live never creates progress; a broken record is refused; neither throws nor logs a title', async () => {
    const { service, saved, log } = await setup();
    const live = { ...filmAt('1', 100), kind: 'live' } as unknown as ProgressInput;
    expect(() => service.recordProgress(live)).not.toThrow();
    service.recordProgress({ ...filmAt('2', -1) });
    service.recordProgress({ ...filmAt('3', 100), libraryKey: OTHER_LIBRARY });
    service.recordProgress({ ...filmAt('4', 100), snapshot: {} as ItemSnapshot });
    service.recordProgress({ ...filmAt('5', 100), seriesId: 7 as unknown as string });
    service.recordProgress({ ...filmAt('6', 100), durationSec: 0 });
    service.recordProgress({ ...filmAt('7', 100), season: Number.NaN });
    service.recordProgress(null as unknown as ProgressInput);
    await service.flush();
    expect(await saved()).toEqual([]);
    expect(service.continueWatching.get()).toEqual([]);
    const refused = log.find('position was refused');
    expect(refused.map((line) => line.fields)).toEqual([
      { kind: 'live' },
      ...Array.from({ length: 6 }, () => ({ kind: 'movie' })),
      { kind: 'unknown' },
    ]);
    expect(JSON.stringify(log.lines)).not.toContain('Example');
  });

  it('a write that fails is logged with a code; the position stays for the page', async () => {
    const { service, log } = await setup({
      library: () => ({
        saveProgress: () => Promise.reject(fail('STORAGE_FULL', 'save-library')),
      }),
    });
    service.recordProgress(filmAt('1', 300));
    await expect(service.flush()).resolves.toBeUndefined();
    await settle();
    expect(service.resumeAt(filmKey('1'))).toBe(300);
    expect(log.find('position could not be saved')).toEqual([
      expect.objectContaining({ fields: { code: 'STORAGE_FULL', kind: 'movie' } }),
    ]);
  });

  it('a position of the host left during playback is stored there, not shown here', async () => {
    const { service, active, repo } = await setup();
    service.recordProgress(filmAt('1', 100));
    active.set({ libraryKey: OTHER_LIBRARY });
    await service.ready();
    service.recordProgress(filmAt('1', 400));
    await service.flush();
    expect(service.continueWatching.get()).toEqual([]);
    expect((await repo.progress(LIBRARY)).map((p) => p.positionSec)).toEqual([400]);
  });

  it('a position recorded while the host is read is kept, unless the read found a later one', async () => {
    const { service, clock } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.saveProgress(filmAt('1', 100));
      },
    });
    clock.advance(1);
    service.recordProgress(filmAt('2', 500));
    await service.ready();
    expect(titles(service.continueWatching.get())).toEqual(['Example 2', 'Example 1']);
    expect(service.resumeAt(filmKey('2'))).toBe(500);
  });

  it('a position that doesn’t say its episode’s place keeps the record’s, in memory too (CORE-20)', async () => {
    const { service, saved } = await setup();
    const { season, episode, ...unplaced } = episodeAt('4', 120);
    service.recordProgress(episodeAt('4', 100));
    service.recordProgress(unplaced);
    expect(service.progressOf(unplaced.itemKey)).toMatchObject({
      positionSec: 120,
      season,
      episode,
    });
    await service.flush();
    expect(await saved()).toMatchObject([{ positionSec: 120, season, episode }]);
  });

  it('a position and a star that don’t say adult keep the record’s mark, in memory too (CHORE-CARDS-20)', async () => {
    const { service, saved, repo } = await setup();
    const marked = filmAt('1', 100, 1000, LIBRARY, { adult: true });
    service.recordProgress(marked);
    service.recordProgress(filmAt('1', 200));
    expect(service.progressOf(filmKey('1'))?.snapshot.adult).toBe(true);
    await service.setFavourite(marked, true);
    await service.setFavourite(filmAt('1', 200), true);
    expect(service.records.get().map(({ snapshot }) => snapshot.adult)).toEqual([true, true]);
    // Hidden with the adult categories, as before the second one.
    expect(service.continueWatching.get()).toEqual([]);
    await service.flush();
    expect((await saved())[0]?.snapshot.adult).toBe(true);
    expect((await repo.favourites(LIBRARY))[0]?.snapshot.adult).toBe(true);
  });

  it('a position saved without a backdrop keeps the record’s, at every one the player saves (CORE-11e)', async () => {
    const backdrop = 'http://img.example/wide/1.jpg';
    const { service, clock, saved } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.saveProgress(filmAt('1', 100, 1000, LIBRARY, { backdrop }));
      },
    });
    const shown = (): (string | undefined)[] =>
      service.continueWatching.get().map(({ snapshot }) => snapshot.backdrop);
    clock.advance(1);
    // While the library is still being read, then after.
    service.recordProgress(filmAt('1', 200));
    await service.ready();
    expect(shown()).toEqual([backdrop]);
    clock.advance(PROGRESS_WRITE_GAP_MS);
    service.recordProgress(filmAt('1', 300));
    expect(shown()).toEqual([backdrop]);
    await service.flush();
    expect(await saved()).toMatchObject([
      { positionSec: 300, snapshot: { title: 'Example 1', backdrop } },
    ]);
    // Taken off the row and watched again: a new record, with what is known then.
    await service.removeProgress(filmKey('1'));
    clock.advance(PROGRESS_WRITE_GAP_MS);
    service.recordProgress(filmAt('1', 400));
    await service.flush();
    expect(shown()).toEqual([undefined]);
    expect((await saved())[0]?.snapshot).toEqual({ title: 'Example 1' });
  });

  it('dispose drops the paced writes', async () => {
    const saveProgress = vi.fn(() => Promise.resolve());
    const { service, clock } = await setup({ library: () => ({ saveProgress }) });
    service.recordProgress(filmAt('1', 100));
    clock.advance(1);
    service.recordProgress(filmAt('1', 200));
    service.dispose();
    clock.advance(PROGRESS_WRITE_GAP_MS);
    await service.flush();
    expect(saveProgress).toHaveBeenCalledTimes(1);
  });
});

describe('Continue watching (LIB-03; US-40 AC2, AC4; US-16 AC2)', () => {
  it('in progress only, newest first, at most 20; episodes too', async () => {
    const { service, clock } = await setup();
    for (let i = 1; i <= CONTINUE_WATCHING_LIMIT + 2; i += 1) {
      service.recordProgress(filmAt(String(i), 100));
      clock.advance(1);
    }
    service.recordProgress(filmAt('watched', 990));
    service.recordProgress(filmAt('barely', 30));
    clock.advance(1);
    service.recordProgress(episodeAt('5', 200));
    const rows = service.continueWatching.get();
    expect(rows).toHaveLength(CONTINUE_WATCHING_LIMIT);
    expect(titles(rows).slice(0, 3)).toEqual(['Example 5', 'Example 22', 'Example 21']);
    expect(titles(rows)).not.toContain('Example watched');
    expect(titles(rows)).not.toContain('Example barely');
    expect(service.resumeAt(filmKey('watched'))).toBeUndefined();
    expect(service.resumeAt(filmKey('barely'))).toBeUndefined();
    expect(service.resumeAt(filmKey('nothing'))).toBeUndefined();
  });

  it('`progress` has every record, watched or hardly begun too, newest first, with no limit', async () => {
    const { service, clock } = await setup();
    for (let i = 1; i <= CONTINUE_WATCHING_LIMIT; i += 1) {
      service.recordProgress(filmAt(String(i), 100));
      clock.advance(1);
    }
    service.recordProgress(filmAt('watched', 990));
    clock.advance(1);
    service.recordProgress(filmAt('barely', 30));
    const all = service.progress.get();
    expect(all).toHaveLength(CONTINUE_WATCHING_LIMIT + 2);
    expect(titles(all).slice(0, 3)).toEqual(['Example barely', 'Example watched', 'Example 20']);
    await service.setFavourite(favourite('movie', '1'), true);
    expect(service.progress.get()).toBe(all);
  });

  it('keeps its value while nothing it shows changed', async () => {
    const { service, clock } = await setup();
    service.recordProgress(filmAt('1', 100));
    const before = service.continueWatching.get();
    await service.setFavourite(favourite('live', '2'), true);
    expect(service.continueWatching.get()).toBe(before);
    clock.advance(PROGRESS_WRITE_GAP_MS);
    service.recordProgress(filmAt('1', 110));
    expect(service.continueWatching.get()).not.toBe(before);
  });

  it('an item can be removed from the row; what waited for it isn’t written back', async () => {
    const { service, clock, saved } = await setup();
    service.recordProgress(filmAt('1', 100));
    clock.advance(1);
    service.recordProgress(filmAt('1', 200));
    await service.removeProgress(filmKey('1'));
    clock.advance(PROGRESS_WRITE_GAP_MS);
    await service.flush();
    expect(service.continueWatching.get()).toEqual([]);
    expect(service.progressOf(filmKey('1'))).toBeUndefined();
    expect(await saved()).toEqual([]);
    await expect(service.removeProgress(filmKey('9'))).resolves.toBeUndefined();
    expect(await failureOf(service.removeProgress('nope' as ItemKey))).toMatchObject({
      op: 'clear-progress',
    });
  });

  it('a removal that fails puts the record back', async () => {
    const { service } = await setup({
      library: () => ({
        removeProgress: () => Promise.reject(fail('UNKNOWN', 'clear-progress')),
      }),
    });
    service.recordProgress(filmAt('1', 100));
    expect(await failureOf(service.removeProgress(filmKey('1')))).toMatchObject({
      op: 'clear-progress',
    });
    expect(titles(service.continueWatching.get())).toEqual(['Example 1']);
  });

  it('Clear watch progress empties this host (US-53); a failure puts it back', async () => {
    const { service, clock, saved, repo } = await setup({
      seed: async ({ repo: r }) => {
        await r.saveProgress(filmAt('1', 100, 1000, OTHER_LIBRARY));
      },
    });
    service.recordProgress(filmAt('1', 100));
    service.recordProgress(filmAt('2', 100));
    clock.advance(1);
    service.recordProgress(filmAt('2', 200));
    await service.clearProgress();
    await service.flush();
    expect(service.continueWatching.get()).toEqual([]);
    expect(service.badges.get().size).toBe(0);
    expect(await saved()).toEqual([]);
    expect(await repo.progress(OTHER_LIBRARY)).toHaveLength(1);

    const failing = await setup({
      library: () => ({ clearProgress: () => Promise.reject(fail('UNKNOWN', 'clear-progress')) }),
    });
    failing.service.recordProgress(filmAt('1', 100));
    expect(await failureOf(failing.service.clearProgress())).toMatchObject({
      op: 'clear-progress',
    });
    expect(titles(failing.service.continueWatching.get())).toEqual(['Example 1']);
  });

  it('with no active account removals reject', async () => {
    const { service, active } = await setup();
    active.set(null);
    expect(await failureOf(service.clearProgress())).toMatchObject({ op: 'clear-progress' });
  });
});

describe('Up next’s series (US-34 AC2)', () => {
  /** Episode `id` of series `seriesId` at `positionSec` of 1000 s. */
  const episodeOf = (seriesId: string, id: string, positionSec: number, adult = false) => ({
    ...episodeAt(id, positionSec),
    seriesId,
    snapshot: { title: `Example ${id}`, ...(adult ? { adult: true } : {}) },
  });

  it('per series, the episode played last, watched or not, newest first; films left out', async () => {
    const { service, clock } = await setup();
    service.recordProgress(episodeOf('7', '1', 990));
    clock.advance(1);
    service.recordProgress(episodeOf('8', '20', 300));
    clock.advance(1);
    service.recordProgress(episodeOf('7', '2', 30));
    clock.advance(1);
    service.recordProgress(filmAt('3', 300));
    expect(titles(service.lastEpisodes.get())).toEqual(['Example 2', 'Example 20']);
    // The series' own record moves it first; an older record of it changes nothing.
    clock.advance(1);
    service.recordProgress(episodeOf('8', '21', 990));
    expect(titles(service.lastEpisodes.get())).toEqual(['Example 21', 'Example 2']);
  });

  it('an episode without its series is left out; one removed leaves the one before', async () => {
    const { service, clock } = await setup();
    service.recordProgress({
      itemKey: itemKeyOf(LIBRARY, 'episode', '9'),
      libraryKey: LIBRARY,
      kind: 'episode',
      positionSec: 300,
      snapshot: { title: 'Example 9' },
    });
    service.recordProgress(episodeOf('7', '1', 990));
    clock.advance(1);
    service.recordProgress(episodeOf('7', '2', 300));
    await service.removeProgress(itemKeyOf(LIBRARY, 'episode', '2'));
    expect(titles(service.lastEpisodes.get())).toEqual(['Example 1']);
  });

  it('keeps its value while nothing it shows changed, and follows the adult switch', async () => {
    const { service, clock } = await setup();
    service.recordProgress(episodeOf('7', '1', 300));
    clock.advance(1);
    service.recordProgress(episodeOf('8', '2', 300, true));
    const before = service.lastEpisodes.get();
    expect(titles(before)).toEqual(['Example 1']);
    await service.setFavourite(favourite('live', '5'), true);
    expect(service.lastEpisodes.get()).toBe(before);
    await service.setShowAdult(true);
    expect(titles(service.lastEpisodes.get())).toEqual(['Example 2', 'Example 1']);
  });
});

describe('the rows follow the one visibility rule (US-16 AC5; US-49; CORE-18b)', () => {
  const category: Category = {
    kind: 'movie',
    id: '10',
    name: 'Example Films',
    order: 1,
    adult: false,
    langTags: ['fr'],
  };

  it('an unticked category takes its items off the rows; ticked again they come back', async () => {
    const { service, languages, clock } = await setup();
    await service.setFavourite(
      favourite('movie', '1', { categoryIds: ['10'], langTags: ['fr'] }),
      true,
    );
    service.recordProgress(filmAt('2', 300, 1000, LIBRARY, { categoryIds: ['10'] }));
    clock.advance(1);
    await service.setFavourite(favourite('movie', '3'), true);
    const seen = vi.fn();
    service.favourites.movie.subscribe(seen);
    await languages.setOverride('movie', category, 'hide');
    expect(titles(service.favourites.movie.get())).toEqual(['Example 3']);
    expect(service.continueWatching.get()).toEqual([]);
    expect(seen).toHaveBeenCalledTimes(1);
    await languages.setOverride('movie', category, null);
    expect(titles(service.favourites.movie.get())).toEqual(['Example 1', 'Example 3']);
    expect(titles(service.continueWatching.get())).toEqual(['Example 2']);
  });

  it('a language alone never takes a favourite or a film already begun away', async () => {
    const { service, languages } = await setup();
    const foreign: Category = { ...category, name: 'DE | Example Films', langTags: ['other'] };
    expect(languages.visibleCategories('movie', [foreign])).toEqual([]);
    const row = { categoryIds: ['10'], langTags: ['other'] as const };
    await service.setFavourite(favourite('movie', '1', row), true);
    service.recordProgress(filmAt('2', 300, 1000, LIBRARY, row));
    expect(titles(service.favourites.movie.get())).toEqual(['Example 1']);
    expect(titles(service.continueWatching.get())).toEqual(['Example 2']);
    await languages.setOverride('movie', foreign, 'hide');
    expect(service.favourites.movie.get()).toEqual([]);
    expect(service.continueWatching.get()).toEqual([]);
  });

  it('adult items stay hidden until "Show adult categories" is on (the adult switch)', async () => {
    const { service, languages, clock } = await setup();
    await service.setFavourite(favourite('live', '1', { adult: true }), true);
    clock.advance(1);
    await service.setFavourite(favourite('live', '2'), true);
    expect(service.showAdult.get()).toBe(false);
    expect(titles(service.favourites.live.get())).toEqual(['Example 2']);
    await service.setShowAdult(true);
    expect(service.showAdult.get()).toBe(true);
    expect(languages.state.get().showAdult).toBe(true);
    expect(titles(service.favourites.live.get())).toEqual(['Example 1', 'Example 2']);
    // The badge doesn't depend on visibility.
    expect(service.badges.get().get(itemKeyOf(LIBRARY, 'live', '1')).fav).toBe(true);
  });
});

describe('every record, whatever the rule hides (CORE-20)', () => {
  it('`records` has the stars and the positions, hidden ones too, and follows each change', async () => {
    const { service } = await setup();
    await service.setFavourite(favourite('movie', '1', { adult: true }), true);
    service.recordProgress(filmAt('2', 300, 1000, LIBRARY, { adult: true }));
    service.recordProgress(filmAt('3', 990));
    expect(service.progress.get()).toHaveLength(1);
    const seen = vi.fn();
    service.records.subscribe(seen);
    const kept = (): string[] =>
      service.records.get().map((one) => `${'positionSec' in one ? 'at' : 'star'} ${one.itemKey}`);
    expect(kept()).toEqual([`at ${filmKey('2')}`, `at ${filmKey('3')}`, `star ${filmKey('1')}`]);
    await service.removeProgress(filmKey('2'));
    await service.setFavourite(favourite('movie', '1'), false);
    expect(kept()).toEqual([`at ${filmKey('3')}`]);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe('the channel watched last (CORE-11e; 05 §4.5)', () => {
  const NEWS: Category = {
    kind: 'live',
    id: '10',
    name: 'Example News',
    order: 1,
    adult: false,
    langTags: ['fr'],
  };
  const channel = (
    snapshot: Partial<ItemSnapshot> = {},
    libraryKey: LibraryKey = LIBRARY,
  ): LastChannel => ({
    ...favourite('live', '5', snapshot, libraryKey),
    kind: 'live',
    watchedAt: 1_000,
  });

  it('is the device’s record when it is the active host’s, and none otherwise', async () => {
    const { service, watched, active } = await setup();
    expect(service.lastChannel.get()).toBeNull();
    const seen = vi.fn();
    service.lastChannel.subscribe(seen);
    watched.set(channel());
    expect(service.lastChannel.get()).toEqual(channel());
    expect(seen).toHaveBeenCalledTimes(1);
    active.set({ libraryKey: OTHER_LIBRARY });
    watched.set(channel({}, OTHER_LIBRARY));
    // Like the rows: nothing before the host's library is read.
    expect(service.lastChannel.get()).toBeNull();
    await service.ready();
    expect(service.lastChannel.get()).toEqual(channel({}, OTHER_LIBRARY));
    watched.set(channel());
    expect(service.lastChannel.get()).toBeNull();
    watched.set(channel({}, OTHER_LIBRARY));
    expect(service.lastChannel.get()).toEqual(channel({}, OTHER_LIBRARY));
    active.set(null);
    expect(service.lastChannel.get()).toBeNull();
  });

  it('is hidden with its category by hand, never by a language, and comes back with it', async () => {
    const { service, watched, languages } = await setup();
    watched.set(channel({ categoryIds: ['10'], langTags: ['fr'] }));
    await languages.setOverride('live', NEWS, 'hide');
    expect(service.lastChannel.get()).toBeNull();
    await languages.setOverride('live', NEWS, null);
    expect(service.lastChannel.get()).not.toBeNull();
    await languages.setSelection({ fr: false, ar: true, en: true, sub: false });
    expect(service.lastChannel.get()).not.toBeNull();
  });

  it('an adult channel is hidden until "Show adult categories" is on', async () => {
    const { service, watched } = await setup();
    watched.set(channel({ adult: true }));
    expect(service.lastChannel.get()).toBeNull();
    await service.setShowAdult(true);
    expect(service.lastChannel.get()).not.toBeNull();
  });

  it('is no progress record: no bar, no place to resume from (US-40 AC5)', async () => {
    const { service, watched } = await setup();
    watched.set(channel());
    expect(service.continueWatching.get()).toEqual([]);
    expect(service.progressOf(channel().itemKey)).toBeUndefined();
    expect(service.badges.get().size).toBe(0);
  });
});

describe('what is stored in its library (CORE-11c `onStored`)', () => {
  it('a record it writes keeps what was asked here last; then what was stored last shows, its own failure or not', async () => {
    const lib = await openTestLibrary();
    await lib.repo.setFavourite(favourite('movie', '1'), true);
    const { languages } = await setup();
    const answers: { ok: () => void; fails: () => void }[] = [];
    const service = createLibraryService({
      active: writable<ActiveLibrary | null>({ libraryKey: LIBRARY }),
      library: {
        ...lib.repo,
        setFavourite: (item, on) =>
          new Promise<void>((resolve, reject) => {
            answers.push({
              ok: () => void lib.repo.setFavourite(item, on).then(resolve, reject),
              fails: () => reject(fail('STORAGE_FULL', 'save-library')),
            });
          }),
      },
      onStored: (listener) => lib.repo.onStored(listener),
      languages,
      clock: lib.clock,
      log: lib.log,
    });
    await service.ready();
    const seen: boolean[] = [];
    service.badges.subscribe((index) => seen.push(index.get(filmKey('1')).fav));

    // Off, on, off: each is stored in its turn, and the memory never goes back through them.
    const writes = [false, true, false].map((on) =>
      service.setFavourite(favourite('movie', '1'), on),
    );
    for (let i = 0; i < 3; i += 1) {
      await settle();
      answers[i]?.ok();
    }
    await Promise.all(writes);
    await settle();
    expect(seen).toEqual([false, true, false]);
    expect(await lib.repo.favourites(LIBRARY)).toEqual([]);

    // Its own write fails, and somebody else's of that item was stored meanwhile: theirs.
    const failed = failureOf(service.setFavourite(favourite('movie', '2'), true));
    await settle();
    await lib.repo.setFavourite(favourite('movie', '2', { title: 'Example B' }), true);
    answers[3]?.fails();
    expect(await failed).toMatchObject({ code: 'STORAGE_FULL', op: 'save-library' });
    await settle();
    expect(service.favourites.movie.get()).toEqual(await lib.repo.favourites(LIBRARY));
    expect(service.favourites.movie.get()).toMatchObject([{ snapshot: { title: 'Example B' } }]);
  });

  it('its memory follows it, after its own read; another host’s, or one left meanwhile, is not its', async () => {
    const lib = await openTestLibrary();
    await lib.repo.saveProgress(filmAt('1', 300));
    const active = writable<ActiveLibrary | null>({ libraryKey: LIBRARY });
    const { languages } = await setup();
    const service = createLibraryService({
      active,
      library: lib.repo,
      onStored: (listener) => lib.repo.onStored(listener),
      languages,
      clock: lib.clock,
      log: lib.log,
    });
    // Stored before the read answered: the read may not have it, and must not undo it.
    lib.clock.advance(10);
    const early = lib.repo.saveProgress(filmAt('1', 400));
    await Promise.all([service.ready(), early]);
    await settle();
    expect(service.resumeAt(filmKey('1'))).toBe(400);

    await lib.repo.setFavourite(favourite('movie', '2'), true);
    await lib.repo.setFavourite(favourite('movie', '3', {}, OTHER_LIBRARY), true);
    await settle();
    expect(service.favourites.movie.get().map(({ itemKey }) => itemKey)).toEqual([filmKey('2')]);
    expect(service.badges.get().get(filmKey('2')).fav).toBe(true);
    await lib.repo.removeProgress(filmKey('1'));
    await settle();
    expect(service.progressOf(filmKey('1'))).toBeUndefined();

    // Stored as the host is left: the next one's memory never holds it.
    const stored = lib.repo.setFavourite(favourite('movie', '4'), true);
    active.set({ libraryKey: OTHER_LIBRARY });
    await stored;
    await settle();
    expect(service.badges.get().size).toBe(1);
    expect(service.isFavourite(filmKey('4'))).toBe(false);

    service.dispose();
    await lib.repo.setFavourite(favourite('movie', '5', {}, OTHER_LIBRARY), true);
    await settle();
    expect(service.badges.get().size).toBe(1);
  });
});
