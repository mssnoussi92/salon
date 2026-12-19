// Helpers for the library tests (CORE-08), imported by tests only. Placeholders only (AGENTS.md
// rule 2). The core tests run on CORE-07b's in-memory StorageFactory, which honours the Db port the
// way the idb adapter (CORE-07a) does.
import { upgradeInSteps } from '../../data/index.ts';
import { RecordingLogger, testClock, type TestClock } from '../../data/catalogue.test-support.ts';
import { createMemoryStorage, type MemoryStorage } from '../../data/memory-storage.test-support.ts';
import {
  itemKeyOf,
  parseAccountId,
  parseLibraryKey,
  type AccountId,
  type ItemKind,
  type LibraryKey,
  type LibrarySnapshot,
  type ProgressInput,
} from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { LIBRARY_MIGRATIONS, LIBRARY_STORES, openLibraryDb } from './library-db.ts';
import { createLibraryRepository, type LibraryStore } from './library-repository.ts';

export { RecordingLogger, testClock };

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('bad placeholder');
  return value;
}

export const LIBRARY: LibraryKey = parsed(parseLibraryKey('xtream:http://provider.example:8080'));
export const OTHER_LIBRARY: LibraryKey = parsed(
  parseLibraryKey('xtream:http://other.provider.example:8080'),
);
export const ACCOUNT: AccountId = parsed(parseAccountId('0123456789abcdef0123456789abcdef'));

/** A favourite's argument: `Example <id>` of `kind` in `libraryKey`. */
export function snapshotOf(
  kind: ItemKind,
  id: string,
  libraryKey: LibraryKey = LIBRARY,
): LibrarySnapshot {
  return {
    itemKey: itemKeyOf(libraryKey, kind, id),
    libraryKey,
    kind,
    snapshot: { title: `Example ${id}` },
  };
}

/** An episode's progress at `positionSec` of 1,000 s. */
export function episodeAt(
  id: string,
  positionSec: number,
  libraryKey: LibraryKey = LIBRARY,
): ProgressInput {
  return {
    itemKey: itemKeyOf(libraryKey, 'episode', id),
    libraryKey,
    kind: 'episode',
    positionSec,
    durationSec: 1000,
    seriesId: '7',
    season: 1,
    episode: Number(id),
    snapshot: { title: `Example ${id}` },
  };
}

export interface TestLibrary {
  readonly storage: MemoryStorage;
  readonly db: Db;
  readonly clock: TestClock;
  readonly log: RecordingLogger;
  readonly repo: LibraryStore;
}

/** `salon-library` opened on a fresh in-memory storage, with its repository. */
export async function openTestLibrary(
  evictCache?: () => Promise<void>,
  storage: MemoryStorage = createMemoryStorage(),
): Promise<TestLibrary> {
  const clock = testClock();
  const log = new RecordingLogger();
  const db = await openLibraryDb({ storage, clock, log });
  const repo = createLibraryRepository({
    db,
    clock,
    log,
    ...(evictCache === undefined ? {} : { evictCache }),
  });
  return { storage, db, clock, log, repo };
}

/** One record per store, as version 1 writes them (03 §5.2). */
export const VERSION_1_ROWS: Readonly<Record<string, readonly unknown[]>> = {
  [LIBRARY_STORES.meta]: [{ key: 'installId', value: '00112233445566778899aabbccddeeff' }],
  [LIBRARY_STORES.accounts]: [
    {
      id: ACCOUNT,
      sourceType: 'xtream',
      nickname: 'Example',
      config: { baseUrl: 'http://provider.example:8080' },
      sourceKey: LIBRARY,
      libraryKey: LIBRARY,
      order: 0,
      isActive: true,
      status: { state: 'active', checkedAt: 1 },
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  [LIBRARY_STORES.secrets]: [
    { accountId: ACCOUNT, secrets: { username: 'USER', password: 'PASS' } },
  ],
  [LIBRARY_STORES.favourites]: [
    { ...snapshotOf('live', '1'), addedAt: 1, updatedAt: 1 },
    { ...snapshotOf('movie', '2'), addedAt: 2, updatedAt: 3, deletedAt: 3 },
  ],
  [LIBRARY_STORES.progress]: [{ ...episodeAt('3', 120), watched: false, updatedAt: 4 }],
  [LIBRARY_STORES.categoryPrefs]: [
    {
      libraryKey: LIBRARY,
      kind: 'movie',
      categoryId: '10',
      visibility: 'hide',
      nameSnapshot: 'example category',
      reason: 'user',
      updatedAt: 5,
    },
  ],
  [LIBRARY_STORES.sourcePrefs]: [
    {
      libraryKey: LIBRARY,
      contentLanguages: { fr: true, ar: true, en: false, sub: false },
      sort: { movie: 'a-z' },
      showAdult: false,
      updatedAt: 6,
    },
  ],
  [LIBRARY_STORES.itemPrefs]: [
    {
      itemKey: itemKeyOf(LIBRARY, 'movie', '2'),
      audioTrack: { index: 1, lang: 'fr' },
      updatedAt: 7,
    },
  ],
  [LIBRARY_STORES.settings]: [{ key: 'playback.autoplayNext', value: true, updatedAt: 8 }],
  [LIBRARY_STORES.capabilityMemo]: [
    {
      profileId: 'desktop-chromium',
      dataVersion: 1,
      container: 'mkv',
      video: '',
      audio: '',
      engine: 'html5',
      failedAt: 9,
    },
  ],
};

/**
 * The fixture database of version 1 (03 §5.7): built by the version-1 step alone, then filled with
 * {@link VERSION_1_ROWS}. The next migration is tested against it.
 */
export async function seedVersion1(storage: MemoryStorage): Promise<void> {
  const [step] = LIBRARY_MIGRATIONS;
  if (step === undefined) throw new Error('no version 1 step');
  const db = await storage.open('salon-library', 1, upgradeInSteps([step]));
  await db.tx(Object.keys(VERSION_1_ROWS), 'readwrite', async (t) => {
    for (const [store, rows] of Object.entries(VERSION_1_ROWS)) {
      for (const row of rows) await t.put(store, row);
    }
  });
  db.close();
}
