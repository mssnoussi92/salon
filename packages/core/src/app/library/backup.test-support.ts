// Helpers for the tests of Export and Import (US-41), imported by tests only. Placeholders only
// (AGENTS.md rule 2). A device is the real account services and `salon-library` on the in-memory
// storage, with the BackupService over them and two settings of its own.
import { itemKeyOf, type Favourite, type LibraryKey, type Progress } from '../../domain/index.ts';
import { setupAccounts, type TestAccounts } from '../accounts/accounts.test-support.ts';
import { createBackupService } from './backup.ts';
import type {
  BackupInput,
  BackupService,
  BackupServiceDeps,
  ImportOutcome,
  ImportReport,
} from './backup-types.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { LIBRARY } from './library.test-support.ts';

export const AUTOPLAY = 'playback.autoplayNext';
export const LANGUAGE = 'display.uiLanguage';

export interface BackupDevice extends TestAccounts {
  readonly backup: BackupService;
  /** The settings read again after an import, in order. */
  readonly read: string[];
  /** Every store's rows, as they are. */
  rows(): Readonly<Record<string, readonly unknown[]>>;
  /** Writes rows as a build of Salon left them. */
  seed(rows: Readonly<Record<string, readonly unknown[]>>): Promise<void>;
}

export async function openDevice(
  change: (deps: BackupServiceDeps) => Partial<BackupServiceDeps> = () => ({}),
): Promise<BackupDevice> {
  const t = await setupAccounts();
  const read: string[] = [];
  const setting = (key: string, type: 'boolean' | 'string') => ({
    key,
    read: (value: unknown) => (typeof value === type ? value : undefined),
    changed: () => {
      read.push(key);
      return Promise.resolve();
    },
  });
  let byte = 0x10;
  const deps: BackupServiceDeps = {
    db: t.db,
    library: t.repo,
    flush: () => Promise.resolve(),
    settings: [setting(AUTOPLAY, 'boolean'), setting(LANGUAGE, 'string')],
    accounts: t.accounts,
    session: t.session,
    account: t.account,
    secrets: t.secretStore,
    buildId: '20261223-1200-abcdef0',
    randomBytes: () => {
      byte += 1;
      return new Uint8Array(16).fill(byte);
    },
    clock: t.clock,
    log: t.log,
  };
  return {
    ...t,
    backup: createBackupService({ ...deps, ...change(deps) }),
    read,
    rows: () =>
      Object.fromEntries(
        Object.values(LIBRARY_STORES).map((store) => [
          store,
          t.storage.rows('salon-library', store),
        ]),
      ),
    seed: (rows) =>
      t.db.tx(Object.keys(rows), 'readwrite', async (tx) => {
        for (const [store, values] of Object.entries(rows)) {
          for (const value of values) await tx.put(store, value);
        }
      }),
  };
}

/** The bytes of `text` in UTF-8, counted another way than the export does. */
export const bytesOf = (text: string): number =>
  encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, '_').length;

/** A text as the file the person chose: its size is what UTF-8 takes. */
export function fileOf(content: unknown): BackupInput {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return { size: bytesOf(text), text: () => Promise.resolve(text) };
}

/** The report of an import that must work. */
export function reportOf(outcome: ImportOutcome): ImportReport {
  if (outcome.kind !== 'imported') throw new Error(`not imported: ${JSON.stringify(outcome)}`);
  return outcome.report;
}

/** An address as long as those of the poster servers providers point to. */
const pictureOf = (kind: string, n: number): string =>
  `http://img.example/t/p/w600_and_h900_bestv2/${kind}${String(n).padStart(28, '0')}.jpg`;

/** A whole household's library: `favourites` films and channels, `progress` films and episodes. */
export function fullLibrary(
  favourites: number,
  progress: number,
  now: number,
  libraryKey: LibraryKey = LIBRARY,
): { readonly favourites: readonly Favourite[]; readonly progress: readonly Progress[] } {
  const minute = 60_000;
  return {
    favourites: Array.from({ length: favourites }, (_, i): Favourite => {
      const kind = (['movie', 'series', 'live'] as const)[i % 3] ?? 'movie';
      const id = String(100_000 + i);
      const at = now - (favourites - i) * minute;
      return {
        itemKey: itemKeyOf(libraryKey, kind, id),
        libraryKey,
        kind,
        addedAt: at,
        updatedAt: at,
        snapshot: {
          title: `Example Title Number ${String(i)}`,
          name: `FR - Example Title Number ${String(i)} (2020) 4K`,
          image: pictureOf('f', i),
          ...(kind === 'live' ? { num: i } : { backdrop: pictureOf('fb', i), year: 2020 }),
          categoryIds: [String(i % 200)],
          langTags: ['fr'],
          ...(kind === 'movie' ? { container: 'mkv', durationSec: 6000 } : {}),
        },
      };
    }),
    progress: Array.from({ length: progress }, (_, i): Progress => {
      const id = String(500_000 + i);
      const episode = i % 2 === 0;
      const kind = episode ? 'episode' : 'movie';
      const watched = i % 5 === 0;
      return {
        itemKey: itemKeyOf(libraryKey, kind, id),
        libraryKey,
        kind,
        positionSec: watched ? 2990 : 1200,
        durationSec: 3000,
        ...(episode ? { seriesId: String(i % 300), season: 1, episode: (i % 20) + 1 } : {}),
        watched,
        updatedAt: now - (progress - i) * minute,
        snapshot: {
          title: `Example Episode Number ${String(i)}`,
          image: pictureOf('p', i),
          backdrop: pictureOf('pb', i),
          categoryIds: [String(i % 200)],
          langTags: ['fr'],
          container: 'mkv',
          durationSec: 3000,
        },
      };
    }),
  };
}
